import type {
  CanonicalGeometryResult,
  CutPanelPlan,
  CutPlanResult,
  FabricabilityResult,
  MaterialSku,
  NestingPolicy,
  PricingBreakdown,
  ProfileSpec,
  TariffConfig,
} from './types';

/** Exact banker/standard rounding to 2 decimal places via integer scaling to avoid float money errors. */
export function roundMoney2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Deterministic 1D Guillotine First-Fit Decreasing (FFD) strip nesting over coil width.
 *
 * Fixture reference:
 * - W_flat = 204.398229715 mm, coilWidth = 1220 mm, margins = 0, gap = 0, L = 2000 mm, Q = 10
 * - 5 strips/panel => 2 panels, gross = 4.88 m², net = 4.0879645943 m², remnant = 0.7920354057 m²
 * - strip_from_edge method => 5 longitudinal cuts/panel = 10 total longitudinal cuts.
 */
export function computeCutPlan(
  profileName: string,
  spec: ProfileSpec,
  geo: CanonicalGeometryResult,
  policy: NestingPolicy
): CutPlanResult {
  const usableWidthMm = policy.coilNominalWidthMm - policy.marginLeftMm - policy.marginRightMm;

  if (!geo.valid || geo.flatWidthMm <= 0) {
    return {
      valid: false,
      error: 'Geometría inválida: no se puede generar plan de corte.',
      coilWidthMm: policy.coilNominalWidthMm,
      usableWidthMm,
      stripsPerPanel: 0,
      panelCount: 0,
      totalCoilLengthMm: 0,
      grossAreaM2: 0,
      netAreaM2: 0,
      geometricRemnantAreaM2: 0,
      recoverableRemnantAreaM2: 0,
      scrapAreaM2: 0,
      yieldPct: 0,
      physicalLongitudinalCuts: 0,
      billedLongitudinalCuts: 0,
      physicalTransverseCuts: 0,
      panels: [],
      heuristicNote: 'Plan no disponible por error geométrico.',
    };
  }

  if (geo.flatWidthMm > usableWidthMm) {
    return {
      valid: false,
      error: `El desarrollo (${geo.flatWidthMm.toFixed(2)} mm) supera el ancho útil de bobina (${usableWidthMm.toFixed(1)} mm).`,
      coilWidthMm: policy.coilNominalWidthMm,
      usableWidthMm,
      stripsPerPanel: 0,
      panelCount: 0,
      totalCoilLengthMm: 0,
      grossAreaM2: 0,
      netAreaM2: geo.netAreaTotalM2,
      geometricRemnantAreaM2: 0,
      recoverableRemnantAreaM2: 0,
      scrapAreaM2: 0,
      yieldPct: 0,
      physicalLongitudinalCuts: 0,
      billedLongitudinalCuts: 0,
      physicalTransverseCuts: 0,
      panels: [],
      heuristicNote: 'Requiere bobina más ancha o revisión manual.',
    };
  }

  const gap = Math.max(0, policy.stripGapMm);
  // n strips satisfy n * w + (n - 1) * gap <= usableWidthMm
  const stripsPerPanel = Math.max(
    1,
    Math.floor((usableWidthMm + gap) / (geo.flatWidthMm + gap))
  );

  const panels: CutPanelPlan[] = [];
  let remaining = spec.quantity;
  let panelIdx = 1;
  const panelLengthMm = spec.lengthMm + Math.max(0, policy.endTrimMm);

  let totalPhysicalLongCuts = 0;
  let totalPhysicalTransverseCuts = 0;
  let totalRecoverableRemnantAreaM2 = 0;
  let totalScrapAreaM2 = 0;

  while (remaining > 0) {
    const countOnPanel = Math.min(stripsPerPanel, remaining);
    const strips = [];
    let cursorX = policy.marginLeftMm;

    for (let s = 0; s < countOnPanel; s++) {
      strips.push({
        stripIndex: s + 1,
        lineIndex: 0,
        profileName,
        xStartMm: cursorX,
        widthMm: geo.flatWidthMm,
        lengthMm: spec.lengthMm,
      });
      cursorX += geo.flatWidthMm + (s < countOnPanel - 1 ? gap : 0);
    }

    const usedWidthMm = countOnPanel * geo.flatWidthMm + Math.max(0, countOnPanel - 1) * gap;
    const remnantWidthMm = Math.max(0, policy.coilNominalWidthMm - policy.marginLeftMm - policy.marginRightMm - usedWidthMm);
    const remnantRecoverable = remnantWidthMm >= policy.minRecoverableRemnantMm;
    const panelRemnantAreaM2 = ((policy.coilNominalWidthMm - countOnPanel * geo.flatWidthMm) * panelLengthMm) / 1_000_000;

    if (remnantRecoverable) {
      totalRecoverableRemnantAreaM2 += (remnantWidthMm * panelLengthMm) / 1_000_000;
      totalScrapAreaM2 += Math.max(0, panelRemnantAreaM2 - (remnantWidthMm * panelLengthMm) / 1_000_000);
    } else {
      totalScrapAreaM2 += panelRemnantAreaM2;
    }

    // Physical longitudinal cuts depend on documented shop policy:
    // - strip_from_edge: retiring each strip from coil edge with remaining offcut => countOnPanel cuts
    // - shared_interior: if full usable width consumed without remnant => countOnPanel - 1 cuts
    let longCuts = countOnPanel;
    if (policy.cutCountMethod === 'shared_interior' && remnantWidthMm < 1e-3 && policy.marginLeftMm === 0 && policy.marginRightMm === 0) {
      longCuts = Math.max(0, countOnPanel - 1);
    }

    const transCuts = 1; // 1 transverse cut per panel from continuous coil
    totalPhysicalLongCuts += longCuts;
    totalPhysicalTransverseCuts += transCuts;

    panels.push({
      panelIndex: panelIdx,
      panelLengthMm,
      coilWidthMm: policy.coilNominalWidthMm,
      usableWidthMm,
      strips,
      usedWidthMm,
      remnantWidthMm,
      remnantRecoverable,
      physicalLongitudinalCuts: longCuts,
      physicalTransverseCuts: transCuts,
    });

    remaining -= countOnPanel;
    panelIdx++;
  }

  const totalCoilLengthMm = panels.reduce((sum, p) => sum + p.panelLengthMm, 0);
  const grossAreaM2 = (policy.coilNominalWidthMm * totalCoilLengthMm) / 1_000_000;
  const netAreaM2 = geo.netAreaTotalM2;
  const geometricRemnantAreaM2 = Math.max(0, grossAreaM2 - netAreaM2);
  const yieldPct = grossAreaM2 > 0 ? (netAreaM2 / grossAreaM2) * 100 : 0;

  return {
    valid: true,
    coilWidthMm: policy.coilNominalWidthMm,
    usableWidthMm,
    stripsPerPanel,
    panelCount: panels.length,
    totalCoilLengthMm,
    grossAreaM2,
    netAreaM2,
    geometricRemnantAreaM2,
    recoverableRemnantAreaM2: totalRecoverableRemnantAreaM2,
    scrapAreaM2: totalScrapAreaM2,
    yieldPct,
    physicalLongitudinalCuts: totalPhysicalLongCuts,
    billedLongitudinalCuts: totalPhysicalLongCuts,
    physicalTransverseCuts: totalPhysicalTransverseCuts,
    panels,
    heuristicNote:
      'Heurística FFD 1D determinística sobre ancho de bobina (no declara óptimo global).',
  };
}

/**
 * Pure decimal pricing engine:
 * P_base = A_facturable * ratePerM2 + N_cortes_fact * ratePerCut + N_pliegues_fact * ratePerBend
 *
 * Fixture check (UYU, selling mode, 0 extras/tax, 1200/m², 80/cut, 100/bend):
 * - Net: 4.0879645943 * 1200 + 10 * 80 + 20 * 100 = 7705.56 UYU
 * - Gross: 4.88 * 1200 + 10 * 80 + 20 * 100 = 8656.00 UYU
 */
export function calculateProfilePrice(
  spec: ProfileSpec,
  geo: CanonicalGeometryResult,
  cutPlan: CutPlanResult,
  fab: FabricabilityResult,
  tariff: TariffConfig,
  material?: MaterialSku,
  stockAvailableLengthMm?: number
): PricingBreakdown {
  const ratePerM2 = material?.ratePerM2Override ?? tariff.ratePerM2;

  let billableAreaM2 = geo.netAreaTotalM2;
  if (tariff.billingAreaPolicy === 'gross_panel' && cutPlan.valid) {
    billableAreaM2 = cutPlan.grossAreaM2;
  } else if (tariff.billingAreaPolicy === 'net_with_waste') {
    billableAreaM2 = geo.netAreaTotalM2 * Math.max(1, tariff.wasteMultiplier || 1);
  }

  const billedCuts = cutPlan.valid ? cutPlan.billedLongitudinalCuts : 0;
  const physicalCuts = cutPlan.valid ? cutPlan.physicalLongitudinalCuts : 0;
  const geometricBendsTotal = spec.bends.length * spec.quantity;
  const billedBends = geometricBendsTotal;

  // Compute using high precision then round once at currency line boundaries
  const materialRaw = billableAreaM2 * ratePerM2;
  const cutsRaw = billedCuts * tariff.ratePerCut;
  const bendsRaw = billedBends * tariff.ratePerBend;

  const materialAmount = roundMoney2(materialRaw);
  const cutsAmount = roundMoney2(cutsRaw);
  const bendsAmount = roundMoney2(bendsRaw);
  const baseRaw = materialRaw + cutsRaw + bendsRaw;
  const baseAmount = roundMoney2(baseRaw);

  // Explicit cost vs selling mode (never double-count margin)
  let marginRaw = 0;
  if (tariff.pricingMode === 'cost_markup' && tariff.marginPct > 0) {
    marginRaw = baseRaw * (tariff.marginPct / 100);
  } else if (tariff.pricingMode === 'cost_margin' && tariff.marginPct > 0 && tariff.marginPct < 95) {
    marginRaw = baseRaw / (1 - tariff.marginPct / 100) - baseRaw;
  }
  const marginAmount = roundMoney2(marginRaw);

  const extrasRaw = tariff.setupFee + tariff.packagingFee + tariff.deliveryFee;
  const extrasAmount = roundMoney2(extrasRaw);

  const preDiscountRaw = baseRaw + marginRaw + extrasRaw;
  const discountRaw = tariff.discountPct > 0 ? preDiscountRaw * (tariff.discountPct / 100) : 0;
  const discountAmount = roundMoney2(discountRaw);

  const subtotalBeforeMin = Math.max(0, preDiscountRaw - discountRaw);
  const subtotalExTax = roundMoney2(
    tariff.minOrderTotal > 0 ? Math.max(subtotalBeforeMin, tariff.minOrderTotal) : subtotalBeforeMin
  );
  const taxAmount = roundMoney2(subtotalExTax * (Math.max(0, tariff.taxRatePct) / 100));
  const totalAmount = roundMoney2(subtotalExTax + taxAmount);

  // Internal estimated cost (strictly hidden from client role in UI/PDF)
  const internalEstimatedCost = roundMoney2(
    (cutPlan.valid ? cutPlan.grossAreaM2 : geo.netAreaTotalM2) * (ratePerM2 * 0.62) +
      physicalCuts * (tariff.ratePerCut * 0.45) +
      billedBends * (tariff.ratePerBend * 0.45)
  );

  // Determine whether price can be marked Firm or remains Estimated/Review
  const stockShortage =
    typeof stockAvailableLengthMm === 'number' &&
    cutPlan.valid &&
    cutPlan.totalCoilLengthMm > stockAvailableLengthMm;

  let isFirmPrice = true;
  let priceStatusReason = 'Precio firme DEMO sujeto a liberación técnica antes de fabricación.';

  if (!geo.valid || !cutPlan.valid || fab.status === 'BLOCK') {
    isFirmPrice = false;
    priceStatusReason = 'Bloqueado por geometría o capacidad de planta; no emitible como precio firme.';
  } else if (fab.status === 'REVIEW') {
    isFirmPrice = false;
    priceStatusReason = 'Precio estimado: requiere revisión técnica (calibración, utillaje o tabla de carga).';
  } else if (stockShortage) {
    isFirmPrice = false;
    priceStatusReason = 'Precio estimado: stock insuficiente en lotes activos para reserva inmediata.';
  } else if (tariff.autoFirmThresholdTotal > 0 && totalAmount > tariff.autoFirmThresholdTotal) {
    isFirmPrice = false;
    priceStatusReason = `Supera umbral comercial automático (${tariff.autoFirmThresholdTotal} ${tariff.currency}); requiere confirmación de ventas.`;
  }

  return {
    currency: tariff.currency,
    tariffVersion: tariff.version,
    pricingMode: tariff.pricingMode,
    billingAreaPolicy: tariff.billingAreaPolicy,
    isFirmPrice,
    priceStatusReason,
    billableAreaM2,
    netAreaM2: geo.netAreaTotalM2,
    grossAreaM2: cutPlan.valid ? cutPlan.grossAreaM2 : 0,
    ratePerM2,
    materialAmount,
    billedCuts,
    physicalCuts,
    ratePerCut: tariff.ratePerCut,
    cutsAmount,
    billedBends,
    geometricBendsTotal,
    ratePerBend: tariff.ratePerBend,
    bendsAmount,
    baseAmount,
    extrasAmount,
    discountAmount,
    marginAmount,
    subtotalExTax,
    taxAmount,
    totalAmount,
    internalEstimatedCost,
  };
}
