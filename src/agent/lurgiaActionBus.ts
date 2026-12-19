import type { BrandEdition } from '../domain/brand';
import { evaluateFabricability } from '../domain/fabrication';
import {
  invertProfileSpec,
  mirrorProfileSpec,
  solveProfileGeometry,
} from '../domain/geometry';
import { calculateProfilePrice, computeCutPlan } from '../domain/nestingAndPricing';
import { PROFILE_TEMPLATES } from '../domain/templates';
import type {
  CustomerCheckoutInfo,
  MeasurementMode,
  ProfileSpec,
  QuoteLineSnapshot,
  QuoteRecord,
  SalesOrder,
  StockLot,
  TenantConfig,
} from '../domain/types';

export type LurgiaMood = 'inspecting' | 'swatching';

export interface LurgiaWorkspaceSnapshot {
  portalView: 'client' | 'manufacturer';
  clientNav: 'configure' | 'budget' | 'orders';
  manufacturerNav: 'design' | 'quotes' | 'plant' | 'config';
  brandEdition: BrandEdition;
  wizardStep: 1 | 2 | 3 | 4;
  previewTab: '2d' | '3d' | 'flat' | 'nesting';
  cadBenchViewMode: 'sidebar' | 'bench';
  tenant: TenantConfig | null;
  stockLots: StockLot[];
  quotes: QuoteRecord[];
  orders: SalesOrder[];
  userEmail: string;
  userName: string;
  profileName: string;
  templateId: string;
  spec: ProfileSpec;
  projectLines: QuoteLineSnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  // Actions
  setPortalView: (v: 'client' | 'manufacturer') => void;
  setClientNav: (t: 'configure' | 'budget' | 'orders') => void;
  setManufacturerNav: (t: 'design' | 'quotes' | 'plant' | 'config') => void;
  setBrandEdition: (b: BrandEdition) => void;
  setTemplate: (templateId: string, name: string, spec: ProfileSpec) => void;
  setSpec: (next: ProfileSpec, pushUndo?: boolean) => void;
  setProfileName: (name: string) => void;
  undo: () => void;
  redo: () => void;
  addLineToProject: (line: QuoteLineSnapshot) => void;
  submitProjectQuote: (
    projectName: string,
    customer: CustomerCheckoutInfo,
    autoAccept: boolean
  ) => Promise<{ quote: QuoteRecord; acceptedOrderCreated: boolean }>;
  acceptQuote: (quote: QuoteRecord) => Promise<void>;
  showToast: (msg: string) => void;
}

export interface LurgiaToolExecutionResult {
  ok: boolean;
  summary: string;
  mood: LurgiaMood;
  canUndoAction?: boolean;
  data: Record<string, unknown>;
}

function normalizeStr(v: string): string {
  return v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function findMaterialMatch(tenant: TenantConfig, rawQuery?: string) {
  const available = tenant.materials.filter((m) => m.available);
  if (!rawQuery || !rawQuery.trim()) {
    return available[0] ?? tenant.materials[0] ?? null;
  }
  const q = normalizeStr(rawQuery);
  const exact = tenant.materials.find((m) => m.id === rawQuery || normalizeStr(m.code) === q);
  if (exact) return exact;

  const tokens = q.split(/\s+/).filter(Boolean);
  let best = null as (typeof tenant.materials)[number] | null;
  let bestScore = -1;
  for (const m of tenant.materials) {
    const hay = normalizeStr(`${m.name} ${m.family} ${m.colorName} ${m.thicknessMm}mm ${m.code}`);
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 2;
    }
    if (m.available) score += 0.5;
    if (score > bestScore && score >= 2) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

function findTemplateMatch(rawQuery: string) {
  const q = normalizeStr(rawQuery);
  const exact = PROFILE_TEMPLATES.find((t) => t.id === rawQuery);
  if (exact) return exact;

  // Specific shorthand matches
  if (/\b(canal\s*u|perfil\s*u|\bu\b)\b/.test(q)) {
    return PROFILE_TEMPLATES.find((t) => t.id === 'tpl-u-channel') ?? PROFILE_TEMPLATES[0];
  }
  if (/\b(angulo\s*l|esquinero|\bl\b)\b/.test(q)) {
    return PROFILE_TEMPLATES.find((t) => t.id === 'tpl-l-angle') ?? PROFILE_TEMPLATES[1];
  }
  if (/\b(perfil\s*z|escalon|\bz\b)\b/.test(q)) {
    return PROFILE_TEMPLATES.find((t) => t.id === 'tpl-z-profile') ?? PROFILE_TEMPLATES[2];
  }
  if (/\b(perfil\s*c|correa|\bc\b)\b/.test(q)) {
    return PROFILE_TEMPLATES.find((t) => t.id === 'tpl-c-purlin') ?? PROFILE_TEMPLATES[3];
  }

  return (
    PROFILE_TEMPLATES.find((t) =>
      normalizeStr(`${t.name} ${t.category} ${t.description}`).includes(q)
    ) ?? PROFILE_TEMPLATES[0]
  );
}

export function buildProjectContextSummary(ctx: LurgiaWorkspaceSnapshot): string {
  const tenant = ctx.tenant;
  const mat = tenant?.materials.find((m) => m.id === ctx.spec.materialSkuId);
  const geo = solveProfileGeometry(ctx.spec, mat, tenant?.calibrations || []);
  const segmentsStr = ctx.spec.segments.map((s) => `${s.lengthMm}mm`).join(' · ');
  const bendsStr = ctx.spec.bends.map((b) => `${b.turnDeg > 0 ? '+' : ''}${b.turnDeg}°`).join(', ');
  return [
    `Portal: ${ctx.portalView} | Paso Wizard: ${ctx.wizardStep}/4 | Vista: ${ctx.previewTab} | Modo CAD: ${ctx.cadBenchViewMode}`,
    `Planta: ${tenant?.name || 'Sin planta'} (${tenant?.currency || 'UYU'})`,
    `Pieza activa: "${ctx.profileName}" | Ref: ${ctx.spec.measurementMode} | Tramos: [${segmentsStr}] | Pliegues: [${bendsStr}]`,
    `Chapa: ${mat?.name || ctx.spec.materialSkuId} (${ctx.spec.thicknessMm} mm) | Cara vista: ${ctx.spec.visibleFace} | Largo: ${ctx.spec.lengthMm} mm | Cantidad: ${ctx.spec.quantity}`,
    `Desarrollo W_flat: ${geo.valid ? `${geo.flatWidthMm.toFixed(1)} mm` : 'inválido'}`,
    `Presupuesto actual: ${ctx.projectLines.length} renglones | Cotizaciones guardadas: ${ctx.quotes.length} | Órdenes: ${ctx.orders.length}`,
  ].join('\n');
}

export async function executeLurgiaTool(
  name: string,
  args: Record<string, unknown>,
  ctx: LurgiaWorkspaceSnapshot
): Promise<LurgiaToolExecutionResult> {
  const tenant = ctx.tenant;

  switch (name) {
    case 'control_workspace_view': {
      const changes: string[] = [];
      if (args.portalView === 'client' || args.portalView === 'manufacturer') {
        ctx.setPortalView(args.portalView);
        changes.push(`portal ${args.portalView === 'client' ? 'Cliente' : 'Fabricante'}`);
      }
      if (args.clientTab === 'configure' || args.clientTab === 'budget' || args.clientTab === 'orders') {
        ctx.setPortalView('client');
        ctx.setClientNav(args.clientTab);
        changes.push(`pestaña ${args.clientTab}`);
      }
      if (
        args.manufacturerTab === 'design' ||
        args.manufacturerTab === 'quotes' ||
        args.manufacturerTab === 'plant' ||
        args.manufacturerTab === 'config'
      ) {
        ctx.setPortalView('manufacturer');
        ctx.setManufacturerNav(args.manufacturerTab);
        changes.push(`planta ${args.manufacturerTab}`);
      }
      if (args.brandEdition === 'bmc' || args.brandEdition === 'galpones-del-este') {
        ctx.setBrandEdition(args.brandEdition);
        changes.push(`marca ${args.brandEdition}`);
      }
      if (args.wizardStep || args.previewTab) {
        window.dispatchEvent(
          new CustomEvent('lurgia:wizard-nav', {
            detail: {
              step: args.wizardStep ? Number(args.wizardStep) : undefined,
              previewTab: args.previewTab,
            },
          })
        );
        if (args.wizardStep) changes.push(`paso ${args.wizardStep}`);
        if (args.previewTab) changes.push(`vista ${String(args.previewTab).toUpperCase()}`);
      }
      if (args.cadBenchViewMode === 'sidebar' || args.cadBenchViewMode === 'bench') {
        window.dispatchEvent(
          new CustomEvent('lurgia:set-cad-view-mode', { detail: { mode: args.cadBenchViewMode } })
        );
        changes.push(
          args.cadBenchViewMode === 'sidebar' ? 'barra izquierda' : 'mesa de dibujo'
        );
      }

      const summary =
        changes.length > 0
          ? `Vista actualizada: ${changes.join(', ')}.`
          : 'Vista inspeccionada sin cambios.';
      ctx.showToast(`Lurgia · ${summary}`);
      return { ok: true, summary, mood: 'inspecting', data: { applied: changes } };
    }

    case 'select_profile_template': {
      const q = String(args.templateQuery || 'tpl-u-channel');
      const tpl = findTemplateMatch(q);
      const customName = typeof args.profileName === 'string' && args.profileName.trim()
        ? args.profileName.trim()
        : tpl.name;
      ctx.setTemplate(tpl.id, customName, { ...tpl.spec });
      const targetStep = Number(args.goToStep || 2);
      ctx.setPortalView('client');
      ctx.setClientNav('configure');
      window.dispatchEvent(
        new CustomEvent('lurgia:wizard-nav', {
          detail: { step: Math.min(4, Math.max(1, targetStep)), previewTab: targetStep === 2 ? '2d' : '3d' },
        })
      );
      const summary = `Plantilla "${customName}" cargada en el paso ${targetStep}.`;
      ctx.showToast(`Lurgia · ${summary}`);
      return {
        ok: true,
        summary,
        mood: 'inspecting',
        canUndoAction: true,
        data: { templateId: tpl.id, profileName: customName, spec: tpl.spec },
      };
    }

    case 'configure_profile_geometry': {
      let nextSpec: ProfileSpec = { ...ctx.spec };
      let nextName = ctx.profileName;

      if (typeof args.profileName === 'string' && args.profileName.trim()) {
        nextName = args.profileName.trim();
        ctx.setProfileName(nextName);
      }
      if (
        args.measurementMode === 'exterior' ||
        args.measurementMode === 'tangent' ||
        args.measurementMode === 'interior'
      ) {
        nextSpec.measurementMode = args.measurementMode as MeasurementMode;
      }
      if (typeof args.startHeadingDeg === 'number' && Number.isFinite(args.startHeadingDeg)) {
        nextSpec.startHeadingDeg = args.startHeadingDeg;
      }

      if (Array.isArray(args.segmentsMm) && args.segmentsMm.length > 0) {
        const cleanSegs = args.segmentsMm
          .map((n) => Number(n))
          .filter((n) => Number.isFinite(n) && n > 0 && n <= 3000)
          .slice(0, 20);
        if (cleanSegs.length === 0) {
          return {
            ok: false,
            mood: 'inspecting',
            summary: 'Las longitudes de alas deben ser mayores a 0 mm.',
            data: { error: 'INVALID_SEGMENTS' },
          };
        }
        nextSpec.segments = cleanSegs.map((lengthMm, idx) => ({ id: `s${idx + 1}`, lengthMm }));
        const rawBends = Array.isArray(args.bends) ? args.bends : [];
        const expectedBends = Math.max(0, nextSpec.segments.length - 1);
        nextSpec.bends = Array.from({ length: expectedBends }, (_, idx) => {
          const b = rawBends[idx] as { turnDeg?: number; innerRadiusMm?: number } | undefined;
          const prevB = ctx.spec.bends[idx];
          const turnDeg =
            typeof b?.turnDeg === 'number' && Number.isFinite(b.turnDeg) && Math.abs(b.turnDeg) >= 1
              ? Math.max(-175, Math.min(175, b.turnDeg))
              : prevB?.turnDeg ?? 90;
          const innerRadiusMm =
            typeof b?.innerRadiusMm === 'number' && Number.isFinite(b.innerRadiusMm) && b.innerRadiusMm >= 0
              ? b.innerRadiusMm
              : prevB?.innerRadiusMm ?? Math.max(1, nextSpec.thicknessMm);
          return { id: `b${idx + 1}`, turnDeg, innerRadiusMm };
        });
      } else if (Array.isArray(args.bends) && args.bends.length > 0) {
        const incomingBends = args.bends as Array<{
          turnDeg?: number;
          innerRadiusMm?: number;
        }>;
        nextSpec.bends = nextSpec.bends.map((existing, idx) => {
          const b = incomingBends[idx];
          if (!b) return existing;
          return {
            ...existing,
            turnDeg:
              typeof b.turnDeg === 'number' && Number.isFinite(b.turnDeg) && Math.abs(b.turnDeg) >= 1
                ? Math.max(-175, Math.min(175, b.turnDeg))
                : existing.turnDeg,
            innerRadiusMm:
              typeof b.innerRadiusMm === 'number' && Number.isFinite(b.innerRadiusMm) && b.innerRadiusMm >= 0
                ? b.innerRadiusMm
                : existing.innerRadiusMm,
          };
        });
      }

      if (args.transform === 'mirror') {
        nextSpec = mirrorProfileSpec(nextSpec);
      } else if (args.transform === 'invert') {
        nextSpec = invertProfileSpec(nextSpec);
      }

      const mat = tenant?.materials.find((m) => m.id === nextSpec.materialSkuId);
      const geo = solveProfileGeometry(nextSpec, mat, tenant?.calibrations || []);
      if (!geo.valid) {
        return {
          ok: false,
          mood: 'inspecting',
          summary: `La geometría propuesta tiene un problema: ${geo.issues.map((i) => i.message).join(' ')}`,
          data: { valid: false, issues: geo.issues },
        };
      }

      ctx.setSpec(nextSpec, true);
      const fab = tenant ? evaluateFabricability(nextSpec, geo, tenant, mat) : null;
      const summary = `Perfil "${nextName}" actualizado (${nextSpec.segments
        .map((s) => s.lengthMm)
        .join('×')} mm, W_flat ${geo.flatWidthMm.toFixed(1)} mm${
        fab ? `, planta: ${fab.status}` : ''
      }).`;
      ctx.showToast(`Lurgia · ${summary}`);

      return {
        ok: true,
        summary,
        mood: 'inspecting',
        canUndoAction: true,
        data: {
          profileName: nextName,
          measurementMode: nextSpec.measurementMode,
          segmentsMm: nextSpec.segments.map((s) => s.lengthMm),
          bendsDeg: nextSpec.bends.map((b) => b.turnDeg),
          flatWidthMm: Number(geo.flatWidthMm.toFixed(2)),
          fabricabilityStatus: fab?.status ?? 'PASS',
          fabricabilityIssues: fab?.issues ?? [],
        },
      };
    }

    case 'configure_sheet_material': {
      if (!tenant) {
        return { ok: false, mood: 'swatching', summary: 'No hay planta seleccionada.', data: {} };
      }
      const nextSpec: ProfileSpec = { ...ctx.spec };
      let mat = tenant.materials.find((m) => m.id === nextSpec.materialSkuId);

      if (typeof args.materialQuery === 'string' && args.materialQuery.trim()) {
        const matched = findMaterialMatch(tenant, args.materialQuery);
        if (!matched) {
          return {
            ok: false,
            mood: 'swatching',
            summary: `No encontré material coincidente con "${args.materialQuery}".`,
            data: { availableMaterials: tenant.materials.map((m) => ({ id: m.id, name: m.name })) },
          };
        }
        mat = matched;
        nextSpec.materialSkuId = matched.id;
        nextSpec.thicknessMm = matched.thicknessMm;
      }

      if (typeof args.thicknessMm === 'number' && Number.isFinite(args.thicknessMm) && args.thicknessMm > 0) {
        nextSpec.thicknessMm = args.thicknessMm;
      }
      if (args.visibleFace === 'A' || args.visibleFace === 'B') {
        nextSpec.visibleFace = args.visibleFace;
      }
      if (
        args.grainDirection === 'lengthwise' ||
        args.grainDirection === 'crosswise' ||
        args.grainDirection === 'any'
      ) {
        nextSpec.grainDirection = args.grainDirection;
      }
      if (typeof args.lengthMm === 'number' && Number.isFinite(args.lengthMm) && args.lengthMm > 0) {
        nextSpec.lengthMm = Math.round(args.lengthMm);
      }
      if (typeof args.quantity === 'number' && Number.isFinite(args.quantity) && args.quantity > 0) {
        nextSpec.quantity = Math.max(1, Math.min(10000, Math.round(args.quantity)));
      }

      ctx.setSpec(nextSpec, true);
      const geo = solveProfileGeometry(nextSpec, mat, tenant.calibrations);
      const fab = evaluateFabricability(nextSpec, geo, tenant, mat);

      const summary = `Chapa ${mat?.name || nextSpec.materialSkuId} (${nextSpec.thicknessMm} mm, cara ${nextSpec.visibleFace}), largo ${nextSpec.lengthMm} mm × ${nextSpec.quantity} u.`;
      ctx.showToast(`Lurgia · ${summary}`);

      return {
        ok: true,
        summary,
        mood: 'swatching',
        canUndoAction: true,
        data: {
          materialName: mat?.name ?? nextSpec.materialSkuId,
          thicknessMm: nextSpec.thicknessMm,
          visibleFace: nextSpec.visibleFace,
          lengthMm: nextSpec.lengthMm,
          quantity: nextSpec.quantity,
          fabricabilityStatus: fab.status,
          fabricabilityIssues: fab.issues,
        },
      };
    }

    case 'undo_last_change': {
      if (!ctx.canUndo) {
        return {
          ok: false,
          mood: 'inspecting',
          summary: 'No hay cambios previos para deshacer.',
          data: { canUndo: false },
        };
      }
      ctx.undo();
      ctx.showToast('Lurgia · Último cambio deshecho.');
      return {
        ok: true,
        mood: 'inspecting',
        summary: 'Último cambio geométrico deshecho.',
        data: { undone: true },
      };
    }

    case 'redo_last_change': {
      if (!ctx.canRedo) {
        return {
          ok: false,
          mood: 'inspecting',
          summary: 'No hay cambios para rehacer.',
          data: { canRedo: false },
        };
      }
      ctx.redo();
      ctx.showToast('Lurgia · Cambio reestablecido.');
      return {
        ok: true,
        mood: 'inspecting',
        summary: 'Cambio reestablecido.',
        data: { redone: true },
      };
    }

    case 'inspect_current_project': {
      const tenantSafe = tenant;
      const mat = tenantSafe?.materials.find((m) => m.id === ctx.spec.materialSkuId);
      const geo = solveProfileGeometry(ctx.spec, mat, tenantSafe?.calibrations || []);
      const fab = tenantSafe ? evaluateFabricability(ctx.spec, geo, tenantSafe, mat) : null;
      return {
        ok: true,
        mood: 'inspecting',
        summary: `Pieza "${ctx.profileName}": ${ctx.spec.segments.map((s) => s.lengthMm).join('×')} mm, W_flat ${geo.flatWidthMm.toFixed(1)} mm, ${ctx.projectLines.length} renglones en presupuesto.`,
        data: {
          portalView: ctx.portalView,
          wizardStep: ctx.wizardStep,
          previewTab: ctx.previewTab,
          profileName: ctx.profileName,
          templateId: ctx.templateId,
          spec: ctx.spec,
          materialName: mat?.name ?? ctx.spec.materialSkuId,
          flatWidthMm: Number(geo.flatWidthMm.toFixed(2)),
          estimatedWeightKg: geo.estimatedWeightKg,
          fabricabilityStatus: fab?.status ?? 'PASS',
          fabricabilityIssues: fab?.issues ?? [],
          selectedRoute: fab?.selectedRoute ?? null,
          budgetLinesCount: ctx.projectLines.length,
          budgetLines: ctx.projectLines.map((l) => ({
            lineId: l.lineId,
            profileName: l.profileName,
            qty: l.spec.quantity,
            totalAmount: l.pricing.totalAmount,
          })),
          ...(args.includeQuotesAndOrders
            ? {
                recentQuotes: ctx.quotes.slice(0, 5).map((q) => ({
                  id: q.id,
                  quoteNumber: q.quoteNumber,
                  status: q.status,
                  totalAmount: q.totals.totalAmount,
                })),
                recentOrders: ctx.orders.slice(0, 5).map((o) => ({
                  id: o.id,
                  orderNumber: o.orderNumber,
                  status: o.status,
                })),
              }
            : {}),
        },
      };
    }

    case 'get_live_quote_summary': {
      if (!tenant) {
        return { ok: false, mood: 'swatching', summary: 'Planta no inicializada.', data: {} };
      }
      const mat = tenant.materials.find((m) => m.id === ctx.spec.materialSkuId);
      const stockAvailableMm = ctx.stockLots
        .filter((l) => l.skuId === ctx.spec.materialSkuId && l.status !== 'QUARANTINE')
        .reduce((acc, l) => acc + l.availableLengthMm, 0);

      if (args.useServerEvaluation) {
        try {
          const resp = await fetch('/api/v1/quotes/evaluate', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              profileName: ctx.profileName,
              spec: ctx.spec,
              tenant,
              stockAvailableLengthMm: stockAvailableMm,
            }),
          });
          if (resp.ok) {
            const json = await resp.json();
            if (json?.ok && json?.data) {
              const { geometry, fabricability, cutPlan, pricing } = json.data;
              return {
                ok: true,
                mood: 'swatching',
                summary: `Cotización servidor (${pricing.currency}): Subtotal ${pricing.subtotalExTax}, IVA ${pricing.taxAmount}, Total ${pricing.totalAmount} (W_flat ${geometry.flatWidthMm.toFixed(1)} mm, ${fabricability.status}).`,
                data: {
                  authoritativeServer: true,
                  flatWidthMm: Number(geometry.flatWidthMm.toFixed(2)),
                  estimatedWeightKg: geometry.estimatedWeightKg,
                  fabricabilityStatus: fabricability.status,
                  issues: fabricability.issues,
                  yieldPct: Number(cutPlan.yieldPct.toFixed(1)),
                  pricing,
                },
              };
            }
          }
        } catch {
          // Fall back gracefully to pure deterministic domain engine
        }
      }

      const geo = solveProfileGeometry(ctx.spec, mat, tenant.calibrations);
      const fab = evaluateFabricability(ctx.spec, geo, tenant, mat);
      const cutPlan = computeCutPlan(ctx.profileName, ctx.spec, geo, tenant.nestingPolicy);
      const pricing = calculateProfilePrice(
        ctx.spec,
        geo,
        cutPlan,
        fab,
        tenant.tariff,
        mat,
        stockAvailableMm
      );

      return {
        ok: true,
        mood: 'swatching',
        summary: `Cotización exacta (${pricing.currency}): Total ${pricing.totalAmount} (Subtotal ${pricing.subtotalExTax}, IVA ${pricing.taxAmount}), desarrollo ${geo.flatWidthMm.toFixed(1)} mm, aprovechamiento ${cutPlan.yieldPct.toFixed(1)}%, estado ${fab.status}.`,
        data: {
          authoritativeEngine: true,
          profileName: ctx.profileName,
          materialName: mat?.name ?? ctx.spec.materialSkuId,
          flatWidthMm: Number(geo.flatWidthMm.toFixed(2)),
          estimatedWeightKg: geo.estimatedWeightKg,
          fabricabilityStatus: fab.status,
          fabricabilityIssues: fab.issues,
          yieldPct: Number(cutPlan.yieldPct.toFixed(1)),
          billedCuts: pricing.billedCuts,
          billedBends: pricing.billedBends,
          subtotalExTax: pricing.subtotalExTax,
          taxAmount: pricing.taxAmount,
          totalAmount: pricing.totalAmount,
          currency: pricing.currency,
          isFirmPrice: pricing.isFirmPrice,
          priceStatusReason: pricing.priceStatusReason,
        },
      };
    }

    case 'check_catalog_stock': {
      if (!tenant) {
        return { ok: false, mood: 'swatching', summary: 'Planta no inicializada.', data: {} };
      }
      const queryStr = typeof args.materialQuery === 'string' ? normalizeStr(args.materialQuery) : '';
      const lots = ctx.stockLots.filter((lot) => {
        if (!queryStr) return true;
        const mat = tenant.materials.find((m) => m.id === lot.skuId);
        return normalizeStr(`${lot.code} ${lot.skuId} ${mat?.name || ''} ${lot.lotType}`).includes(
          queryStr
        );
      });

      const currentDemand = computeCutPlan(
        ctx.profileName,
        ctx.spec,
        solveProfileGeometry(
          ctx.spec,
          tenant.materials.find((m) => m.id === ctx.spec.materialSkuId),
          tenant.calibrations
        ),
        tenant.nestingPolicy
      ).totalCoilLengthMm;

      return {
        ok: true,
        mood: 'swatching',
        summary: `Encontrados ${lots.length} lotes de stock en ${tenant.name}. Demanda estimada actual: ${currentDemand} mm.`,
        data: {
          currentDemandLengthMm: currentDemand,
          materials: tenant.materials.map((m) => ({
            id: m.id,
            name: m.name,
            thicknessMm: m.thicknessMm,
            available: m.available,
          })),
          lots: lots.map((l) => ({
            id: l.id,
            code: l.code,
            skuId: l.skuId,
            lotType: l.lotType,
            availableLengthMm: l.availableLengthMm,
            reservedLengthMm: l.reservedLengthMm,
            status: l.status,
            location: l.location,
          })),
        },
      };
    }

    case 'add_line_to_budget': {
      if (!tenant) {
        return { ok: false, mood: 'swatching', summary: 'Planta no inicializada.', data: {} };
      }
      const mat = tenant.materials.find((m) => m.id === ctx.spec.materialSkuId);
      const geo = solveProfileGeometry(ctx.spec, mat, tenant.calibrations);
      if (!geo.valid) {
        return {
          ok: false,
          mood: 'inspecting',
          summary: `No pude agregar la pieza porque la geometría es inválida: ${geo.issues.map((i) => i.message).join(' ')}`,
          data: { issues: geo.issues },
        };
      }
      const fab = evaluateFabricability(ctx.spec, geo, tenant, mat);
      const cutPlan = computeCutPlan(ctx.profileName, ctx.spec, geo, tenant.nestingPolicy);
      const stockAvailableMm = ctx.stockLots
        .filter((l) => l.skuId === ctx.spec.materialSkuId && l.status !== 'QUARANTINE')
        .reduce((acc, l) => acc + l.availableLengthMm, 0);
      const pricing = calculateProfilePrice(
        ctx.spec,
        geo,
        cutPlan,
        fab,
        tenant.tariff,
        mat,
        stockAvailableMm
      );

      const line: QuoteLineSnapshot = {
        lineId: `ln-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        profileName: ctx.profileName,
        templateId: ctx.templateId,
        revision: 1,
        canonicalHash: geo.canonicalHash,
        spec: { ...ctx.spec },
        materialName: mat?.name ?? ctx.spec.materialSkuId,
        materialColorHex: mat?.colorHex ?? '#94A3B8',
        flatWidthMm: geo.flatWidthMm,
        netAreaTotalM2: geo.netAreaTotalM2,
        fabricabilityStatus: fab.status,
        cutPlan,
        pricing,
      };
      ctx.addLineToProject(line);
      if (args.goToBudgetStep) {
        ctx.setPortalView('client');
        ctx.setClientNav('budget');
      }
      return {
        ok: true,
        mood: 'swatching',
        summary: `Pieza "${ctx.profileName}" agregada al presupuesto (${pricing.totalAmount} ${pricing.currency}).`,
        data: {
          lineId: line.lineId,
          totalAmount: pricing.totalAmount,
          currency: pricing.currency,
          budgetLinesCount: ctx.projectLines.length + 1,
        },
      };
    }

    case 'create_quote_snapshot': {
      if (!tenant) {
        return { ok: false, mood: 'swatching', summary: 'Planta no inicializada.', data: {} };
      }
      if (ctx.projectLines.length === 0) {
        const added = await executeLurgiaTool('add_line_to_budget', { goToBudgetStep: false }, ctx);
        if (!added.ok) return added;
      }

      const projectName =
        typeof args.projectName === 'string' && args.projectName.trim()
          ? args.projectName.trim()
          : `Obra ${ctx.profileName}`;
      const customerInfo: CustomerCheckoutInfo = {
        name:
          typeof args.customerName === 'string' && args.customerName.trim()
            ? args.customerName.trim()
            : ctx.userName || 'Cliente Portal',
        company:
          typeof args.company === 'string' && args.company.trim()
            ? args.company.trim()
            : 'Obra / Empresa',
        email: ctx.userEmail || 'cliente@empresa.local',
        phone:
          typeof args.phone === 'string' && args.phone.trim()
            ? args.phone.trim()
            : '+598 99 000 000',
        deliveryMode: args.deliveryMode === 'envio' ? 'envio' : 'retiro',
        address: typeof args.address === 'string' ? args.address.trim() : '',
        locality: 'Uruguay',
        requestedDate: new Date(Date.now() + 4 * 86400_000).toISOString().slice(0, 10),
        notes:
          typeof args.notes === 'string' && args.notes.trim()
            ? args.notes.trim()
            : 'Cotizado y validado mediante Lurgia.',
      };

      try {
        const res = await ctx.submitProjectQuote(
          projectName,
          customerInfo,
          Boolean(args.autoAcceptOrder)
        );
        ctx.setPortalView('client');
        ctx.setClientNav(res.acceptedOrderCreated ? 'orders' : 'budget');
        const msg = res.acceptedOrderCreated
          ? `Cotización ${res.quote.quoteNumber} emitida y convertida en Orden de Producción (${res.quote.totals.totalAmount} ${res.quote.currency}).`
          : `Cotización ${res.quote.quoteNumber} generada (${res.quote.status}, Total ${res.quote.totals.totalAmount} ${res.quote.currency}).`;
        ctx.showToast(`Lurgia · ${msg}`);
        return {
          ok: true,
          mood: 'swatching',
          summary: msg,
          data: {
            quoteId: res.quote.id,
            quoteNumber: res.quote.quoteNumber,
            status: res.quote.status,
            totalAmount: res.quote.totals.totalAmount,
            currency: res.quote.currency,
            acceptedOrderCreated: res.acceptedOrderCreated,
          },
        };
      } catch (err) {
        return {
          ok: false,
          mood: 'swatching',
          summary: err instanceof Error ? err.message : 'No se pudo emitir la cotización.',
          data: { error: err instanceof Error ? err.message : 'QUOTE_CREATE_FAILED' },
        };
      }
    }

    case 'accept_quote_and_create_order': {
      const targetQuery = typeof args.quoteIdOrNumber === 'string' ? args.quoteIdOrNumber.trim() : '';
      const candidate = targetQuery
        ? ctx.quotes.find((q) => q.id === targetQuery || q.quoteNumber === targetQuery)
        : ctx.quotes.find((q) => q.status === 'ISSUED' || q.status === 'DRAFT');

      if (!candidate) {
        return {
          ok: false,
          mood: 'swatching',
          summary: 'No hay ninguna cotización emitida pendiente de aceptación.',
          data: { error: 'QUOTE_NOT_FOUND' },
        };
      }

      try {
        await ctx.acceptQuote(candidate);
        ctx.setPortalView('client');
        ctx.setClientNav('orders');
        const summary = `Cotización ${candidate.quoteNumber} aceptada. Orden de producción creada con reserva de bobina.`;
        ctx.showToast(`Lurgia · ${summary}`);
        return {
          ok: true,
          mood: 'swatching',
          summary,
          data: { quoteId: candidate.id, quoteNumber: candidate.quoteNumber },
        };
      } catch (err) {
        return {
          ok: false,
          mood: 'swatching',
          summary: err instanceof Error ? err.message : 'Error aceptando la cotización.',
          data: { error: err instanceof Error ? err.message : 'ACCEPT_QUOTE_FAILED' },
        };
      }
    }

    case 'control_bandoneon_radio': {
      const validActions = new Set([
        'play',
        'pause',
        'toggle',
        'restart',
        'mute',
        'unmute',
        'volume_up',
        'volume_down',
        'status',
      ]);
      const action =
        typeof args.action === 'string' && validActions.has(args.action)
          ? (args.action as
              | 'play'
              | 'pause'
              | 'toggle'
              | 'restart'
              | 'mute'
              | 'unmute'
              | 'volume_up'
              | 'volume_down'
              | 'status')
          : undefined;
      const volumePct =
        typeof args.volumePct === 'number' && Number.isFinite(args.volumePct)
          ? Math.max(0, Math.min(100, Math.round(args.volumePct)))
          : undefined;
      const eqMode =
        args.eqMode === 'hifi' || args.eqMode === 'vintage' ? args.eqMode : undefined;
      const loop = typeof args.loop === 'boolean' ? args.loop : undefined;
      const expanded = typeof args.expanded === 'boolean' ? args.expanded : undefined;

      const snapshot = await new Promise<Record<string, unknown>>((resolve) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve({ dispatched: true });
          }
        }, 650);

        window.dispatchEvent(
          new CustomEvent('lurgia:radio-control', {
            detail: {
              action,
              volumePct,
              eqMode,
              loop,
              expanded,
              respond: (statusObj: Record<string, unknown>) => {
                if (!settled) {
                  settled = true;
                  window.clearTimeout(timer);
                  resolve(statusObj);
                }
              },
            },
          })
        );
      });

      const autoplayBlocked = Boolean(snapshot.autoplayBlocked);
      const isPlaying = Boolean(snapshot.isPlaying);
      const eqLabel = snapshot.eqMode === 'hifi' ? 'Hi-Fi' : 'Radio Vintage';
      const volText =
        typeof snapshot.volumePct === 'number' ? `${snapshot.volumePct}%` : 'ajustado';

      const summary = autoplayBlocked
        ? 'Abrí la Radio Bandoneón ("La Jefa del Acero"), pero el navegador pide un clic en "Activar audio" para habilitar el sonido.'
        : `Radio Bandoneón ("La Jefa del Acero"): ${
            isPlaying ? 'reproduciendo' : 'en pausa'
          } · volumen ${volText}${snapshot.muted ? ' (silenciada)' : ''} · modo ${eqLabel}.`;

      ctx.showToast(`Lurgia · ${summary}`);
      return {
        ok: true,
        mood: 'inspecting',
        summary,
        data: snapshot,
      };
    }

    default:
      return {
        ok: false,
        mood: 'inspecting',
        summary: `Herramienta desconocida: ${name}`,
        data: { error: 'UNKNOWN_TOOL' },
      };
  }
}
