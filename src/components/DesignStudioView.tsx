import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  FlipHorizontal2,
  Plus,
  Redo2,
  Save,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import { evaluateFabricability } from '../domain/fabrication';
import {
  invertProfileSpec,
  mirrorProfileSpec,
  solveProfileGeometry,
} from '../domain/geometry';
import { calculateProfilePrice, computeCutPlan } from '../domain/nestingAndPricing';
import { PROFILE_TEMPLATES } from '../domain/templates';
import type {
  MeasurementMode,
  ProfileSpec,
  QuoteLineSnapshot,
  RoleType,
  StockLot,
  TenantConfig,
} from '../domain/types';
import { AiCaptureModal } from './AiCaptureModal';
import { CadSection2DEditor, TemplateThumbnailSvg } from './CadSection2DEditor';
import { CoilNestingView, FlatPatternView } from './FlatPatternAndNestingView';
import { Profile3DViewer } from './Profile3DViewer';

function fmtUy(n: number, dec = 2): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

type CanvasTab = '2d' | '3d' | 'flat' | 'nesting';

interface DesignStudioViewProps {
  tenant: TenantConfig;
  stockLots: StockLot[];
  activeRole: RoleType;
  profileName: string;
  templateId: string;
  spec: ProfileSpec;
  profileRevision: number;
  onChangeName: (name: string) => void;
  onChangeTemplate: (templateId: string, name: string, spec: ProfileSpec) => void;
  onChangeSpec: (next: ProfileSpec, pushUndo?: boolean) => void;
  onPushUndo?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveDraft: (canonicalHash: string) => Promise<void>;
  onAddLineToProject: (line: QuoteLineSnapshot) => void;
  savingDraft: boolean;
  onSwitchToWizard?: () => void;
}

export const DesignStudioView: React.FC<DesignStudioViewProps> = ({
  tenant,
  stockLots,
  activeRole,
  profileName,
  templateId,
  spec,
  profileRevision,
  onChangeName,
  onChangeTemplate,
  onChangeSpec,
  onPushUndo,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSaveDraft,
  onAddLineToProject,
  savingDraft,
  onSwitchToWizard,
}) => {
  const [canvasTab, setCanvasTab] = useState<CanvasTab>('2d');
  const [selectedSegIdx, setSelectedSegIdx] = useState<number | null>(null);
  const [selectedBendIdx, setSelectedBendIdx] = useState<number | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [verifyingServer, setVerifyingServer] = useState(false);
  const [serverFeedback, setServerFeedback] = useState<string | null>(null);

  const selectedMaterial = useMemo(
    () => tenant.materials.find((m) => m.id === spec.materialSkuId) ?? tenant.materials[0],
    [tenant.materials, spec.materialSkuId]
  );

  const availableStockMm = useMemo(() => {
    return stockLots
      .filter((l) => l.skuId === spec.materialSkuId && l.status !== 'QUARANTINE')
      .reduce((acc, l) => acc + l.availableLengthMm, 0);
  }, [stockLots, spec.materialSkuId]);

  const geo = useMemo(
    () => solveProfileGeometry(spec, selectedMaterial, tenant.calibrations),
    [spec, selectedMaterial, tenant.calibrations]
  );

  const fab = useMemo(
    () => evaluateFabricability(spec, geo, tenant, selectedMaterial),
    [spec, geo, tenant, selectedMaterial]
  );

  const cutPlan = useMemo(
    () => computeCutPlan(profileName, spec, geo, tenant.nestingPolicy),
    [profileName, spec, geo, tenant.nestingPolicy]
  );

  const pricing = useMemo(
    () =>
      calculateProfilePrice(
        spec,
        geo,
        cutPlan,
        fab,
        tenant.tariff,
        selectedMaterial,
        availableStockMm
      ),
    [spec, geo, cutPlan, fab, tenant.tariff, selectedMaterial, availableStockMm]
  );

  const updateSegmentLength = (idx: number, raw: string) => {
    const normalized = Number(raw.replace(',', '.'));
    if (Number.isNaN(normalized)) return;
    const nextSegs = spec.segments.map((s, i) =>
      i === idx ? { ...s, lengthMm: normalized } : s
    );
    onChangeSpec({ ...spec, segments: nextSegs }, true);
  };

  const updateBend = (idx: number, patch: Partial<{ turnDeg: number; innerRadiusMm: number }>) => {
    const nextBends = spec.bends.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    onChangeSpec({ ...spec, bends: nextBends }, true);
  };

  const addSegment = (lengthMm = 50, turnDeg = 90) => {
    if (spec.segments.length >= 20) return;
    const nextIdx = spec.segments.length + 1;
    const nextSegs = [...spec.segments, { id: `s${nextIdx}`, lengthMm }];
    const nextBends = [
      ...spec.bends,
      { id: `b${spec.bends.length + 1}`, turnDeg, innerRadiusMm: Math.max(1, spec.thicknessMm) },
    ];
    onChangeSpec({ ...spec, segments: nextSegs, bends: nextBends }, true);
  };

  const removeLastSegment = () => {
    if (spec.segments.length <= 1) return;
    onChangeSpec(
      {
        ...spec,
        segments: spec.segments.slice(0, -1),
        bends: spec.bends.slice(0, -1),
      },
      true
    );
  };

  const handleServerVerifyAndAdd = async () => {
    setVerifyingServer(true);
    setServerFeedback(null);
    try {
      const resp = await fetch('/api/v1/quotes/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileName,
          spec,
          tenant,
          stockAvailableLengthMm: availableStockMm,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setServerFeedback(json?.error?.message || 'Error en recálculo del servidor.');
        return;
      }
      const { geometry: srvGeo, fabricability: srvFab, cutPlan: srvCut, pricing: srvPrice } =
        json.data;

      const snapshot: QuoteLineSnapshot = {
        lineId: `ln-${Date.now().toString(36)}`,
        profileName,
        templateId,
        revision: profileRevision,
        canonicalHash: srvGeo.canonicalHash,
        spec: { ...spec },
        materialName: selectedMaterial?.name || spec.materialSkuId,
        materialColorHex: selectedMaterial?.colorHex || '#B8C4CE',
        flatWidthMm: srvGeo.flatWidthMm,
        netAreaTotalM2: srvGeo.netAreaTotalM2,
        fabricabilityStatus: srvFab.status,
        cutPlan: srvCut,
        pricing: srvPrice,
      };
      onAddLineToProject(snapshot);
      setServerFeedback(
        `Renglón recalculado en servidor (Hash ${srvGeo.canonicalHash}) y agregado al proyecto.`
      );
    } catch {
      setServerFeedback('No se pudo contactar la API para validar el renglón.');
    } finally {
      setVerifyingServer(false);
    }
  };

  const canSeeInternalCost = activeRole === 'tenant_admin' || activeRole === 'sales';

  return (
    <div className="space-y-4">
      {/* Template Strip + Action Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h1 className="text-base font-semibold text-slate-900">
              Estudio Experto de Plegados 2D / 3D y Desarrollo
            </h1>
            <p className="text-xs text-slate-500">
              Elegí una plantilla, dibujá en 2D, subí un croquis o ajustá medidas en la tabla. Revisión actual R{profileRevision}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSwitchToWizard && (
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={onSwitchToWizard}
                  className="ui-press px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                >
                  Asistente
                </button>
                <span className="px-2.5 py-1 rounded-md bg-white text-slate-900 shadow-xs text-xs font-semibold whitespace-nowrap">
                  Modo Experto
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1D4ED8] text-[#1D4ED8] bg-blue-50/50 text-xs font-medium hover:bg-blue-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Subir plano / Describir con IA
            </button>
            <button
              type="button"
              onClick={() => onSaveDraft(geo.canonicalHash)}
              disabled={savingDraft || !geo.valid}
              className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-medium hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {savingDraft ? 'Guardando...' : 'Guardar borrador'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {PROFILE_TEMPLATES.map((tpl) => {
            const isSelected = templateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onChangeTemplate(tpl.id, tpl.name, tpl.spec)}
                className={`flex flex-col items-center p-2 rounded-md border text-left transition-colors ${
                  isSelected
                    ? 'border-[#1D4ED8] bg-blue-50/40'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <TemplateThumbnailSvg spec={tpl.spec} className="w-16 h-10 mb-1" />
                <span className="text-[11px] font-semibold text-slate-900 text-center leading-tight line-clamp-1">
                  {tpl.name.split(' (')[0]}
                </span>
                <span className="text-[10px] text-slate-500">{tpl.category}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 3-Column Engineering Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Parameters & Exact Numeric Dimension Table */}
        <div className="xl:col-span-3 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nombre de pieza
              </label>
              <input
                type="text"
                value={profileName}
                onChange={(e) => onChangeName(e.target.value)}
                maxLength={120}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Material / Espesor (Stock {tenant.name})
              </label>
              <select
                value={spec.materialSkuId}
                onChange={(e) => {
                  const mat = tenant.materials.find((m) => m.id === e.target.value);
                  onChangeSpec(
                    {
                      ...spec,
                      materialSkuId: e.target.value,
                      thicknessMm: mat ? mat.thicknessMm : spec.thicknessMm,
                    },
                    true
                  );
                }}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 bg-white focus:border-[#1D4ED8] focus:outline-none"
              >
                {tenant.materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} — {m.colorName}
                  </option>
                ))}
              </select>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                <span>Color ilustrativo sujeto a muestra física</span>
                <span className="font-mono tabular-nums">
                  {availableStockMm > 0 ? 'Disponible' : 'Sin stock'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Largo pieza (mm)
                </label>
                <input
                  type="number"
                  min={50}
                  max={12000}
                  step={10}
                  value={spec.lengthMm}
                  onChange={(e) =>
                    onChangeSpec({ ...spec, lengthMm: Number(e.target.value) || 0 }, true)
                  }
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Cantidad (uds)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  value={spec.quantity}
                  onChange={(e) =>
                    onChangeSpec(
                      { ...spec, quantity: Math.max(1, Math.round(Number(e.target.value) || 1)) },
                      true
                    )
                  }
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Modo de cota
                </label>
                <select
                  value={spec.measurementMode}
                  onChange={(e) =>
                    onChangeSpec(
                      { ...spec, measurementMode: e.target.value as MeasurementMode },
                      true
                    )
                  }
                  className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-900 bg-white focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="tangent">Tangencial</option>
                  <option value="exterior">Exterior virtual</option>
                  <option value="interior">Interior virtual</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Cara vista / color
                </label>
                <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-md">
                  {(['A', 'B'] as const).map((face) => (
                    <button
                      key={face}
                      type="button"
                      onClick={() => onChangeSpec({ ...spec, visibleFace: face }, true)}
                      className={`py-1 text-xs font-medium rounded transition-colors ${
                        spec.visibleFace === face
                          ? 'bg-white text-[#1D4ED8] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Cara {face}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Geometry Utility Actions */}
          <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Deshacer"
              className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-35"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Rehacer"
              className="p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-35"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeSpec(mirrorProfileSpec(spec), true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
              Espejar
            </button>
            <button
              type="button"
              onClick={() => onChangeSpec(invertProfileSpec(spec), true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Invertir A↔B
            </button>
          </div>

          {/* Exact Numeric Segments & Bends Table */}
          <div className="space-y-2 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">
                Tramos y Pliegues (mm / °)
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => addSegment(50, 90)}
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-slate-900 text-white text-[11px] font-medium hover:bg-slate-800"
                >
                  <Plus className="w-3 h-3" />
                  Tramo
                </button>
                <button
                  type="button"
                  onClick={removeLastSegment}
                  disabled={spec.segments.length <= 1}
                  title="Eliminar último tramo"
                  className="p-1 rounded border border-slate-200 text-slate-600 hover:text-[#B91C1C] disabled:opacity-35"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5 max-h-[290px] overflow-y-auto pr-1">
              {spec.segments.map((seg, idx) => {
                const bend = spec.bends[idx];
                return (
                  <div key={seg.id} className="space-y-1">
                    <div
                      onClick={() => {
                        setSelectedBendIdx(null);
                        setSelectedSegIdx(idx);
                      }}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded border text-xs ${
                        selectedSegIdx === idx
                          ? 'border-[#1D4ED8] bg-blue-50/40'
                          : 'border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <span className="font-mono font-semibold text-slate-700 w-8">{seg.id}</span>
                      <div className="flex items-center gap-1 flex-1 justify-end">
                        <input
                          type="number"
                          step="0.5"
                          value={seg.lengthMm}
                          onChange={(e) => updateSegmentLength(idx, e.target.value)}
                          aria-label={`Longitud tramo ${seg.id} en mm`}
                          className="w-24 rounded border border-slate-300 bg-white px-2 py-0.5 text-right font-mono tabular-nums text-xs text-slate-900"
                        />
                        <span className="text-[11px] text-slate-500">mm</span>
                      </div>
                    </div>

                    {bend && (
                      <div
                        onClick={() => {
                          setSelectedSegIdx(null);
                          setSelectedBendIdx(idx);
                        }}
                        className={`flex items-center justify-between gap-1.5 pl-4 pr-2 py-1 rounded border text-[11px] ${
                          selectedBendIdx === idx
                            ? 'border-amber-500 bg-amber-50'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <span className="font-mono font-semibold text-[#B45309]">B{idx + 1}</span>
                        <label className="flex items-center gap-1 text-slate-600">
                          Giro
                          <input
                            type="number"
                            step="5"
                            min={-175}
                            max={175}
                            value={bend.turnDeg}
                            onChange={(e) =>
                              updateBend(idx, { turnDeg: Number(e.target.value) })
                            }
                            className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-right font-mono tabular-nums text-slate-900"
                          />
                          °
                        </label>
                        <label className="flex items-center gap-1 text-slate-600">
                          Ri
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={30}
                            value={bend.innerRadiusMm}
                            onChange={(e) =>
                              updateBend(idx, { innerRadiusMm: Number(e.target.value) })
                            }
                            className="w-14 rounded border border-slate-300 px-1.5 py-0.5 text-right font-mono tabular-nums text-slate-900"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* CENTER COLUMN: Interactive 2D / 3D / Flat Pattern / Nesting Viewport */}
        <div className="xl:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(
                [
                  ['2d', 'Sección 2D'],
                  ['3d', 'Vista 3D'],
                  ['flat', 'Desarrollo Plano'],
                  ['nesting', 'Plan de Corte'],
                ] as [CanvasTab, string][]
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setCanvasTab(tabId)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    canvasTab === tabId
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="text-xs font-mono tabular-nums text-slate-600">
              {spec.segments.length} tramos · {spec.bends.length} pliegues ·{' '}
              {geo.estimatedWeightKg !== null ? `${fmtUy(geo.estimatedWeightKg, 1)} kg est.` : ''}
            </div>
          </div>

          <div className="h-[520px]">
            {canvasTab === '2d' && (
              <CadSection2DEditor
                spec={spec}
                geo={geo}
                materialColorHex={selectedMaterial?.colorHex || '#B8C4CE'}
                selectedSegmentIdx={selectedSegIdx}
                selectedBendIdx={selectedBendIdx}
                onSelectSegment={setSelectedSegIdx}
                onSelectBend={setSelectedBendIdx}
                onAddSegmentByPoint={(len, deg) => addSegment(len, deg)}
                onUpdateSpec={onChangeSpec}
                onPushUndo={onPushUndo}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={onUndo}
                onRedo={onRedo}
                onRemoveLast={removeLastSegment}
              />
            )}
            {canvasTab === '3d' && (
              <Profile3DViewer spec={spec} geo={geo} material={selectedMaterial} />
            )}
            {canvasTab === 'flat' && <FlatPatternView spec={spec} geo={geo} />}
            {canvasTab === 'nesting' && <CoilNestingView cutPlan={cutPlan} />}
          </div>
        </div>

        {/* RIGHT COLUMN: Fabricability Screening & Decimal Price Breakdown */}
        <div className="xl:col-span-3 space-y-4">
          {/* Fabricability Screening Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h2 className="text-xs font-semibold text-slate-900">
                Screening de Fabricabilidad
              </h2>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  fab.status === 'PASS'
                    ? 'text-[#15803D]'
                    : fab.status === 'REVIEW'
                    ? 'text-[#B45309]'
                    : 'text-[#B91C1C]'
                }`}
              >
                {fab.status === 'PASS' && <CheckCircle2 className="w-3.5 h-3.5" />}
                {fab.status === 'REVIEW' && <AlertTriangle className="w-3.5 h-3.5" />}
                {fab.status === 'BLOCK' && <ShieldAlert className="w-3.5 h-3.5" />}
                {fab.status === 'PASS'
                  ? 'PASS (Screening)'
                  : fab.status === 'REVIEW'
                  ? 'REVISIÓN TÉCNICA'
                  : 'BLOQUEADO'}
              </span>
            </div>

            {fab.selectedRoute && (
              <div className="text-xs space-y-1 text-slate-700">
                <p>
                  <span className="text-slate-500">Guillotina:</span>{' '}
                  <span className="font-medium text-slate-900">
                    {fab.selectedRoute.guillotineName}
                  </span>
                </p>
                <p>
                  <span className="text-slate-500">Plegadora:</span>{' '}
                  <span className="font-medium text-slate-900">
                    {fab.selectedRoute.pressBrakeName}
                  </span>
                </p>
                <p>
                  <span className="text-slate-500">Utillaje:</span>{' '}
                  <span className="font-medium text-slate-900">{fab.selectedRoute.toolName}</span>
                </p>
              </div>
            )}

            {fab.issues.length > 0 ? (
              <ul className="space-y-1.5 text-xs">
                {fab.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${idx}`}
                    className={`p-2 rounded border ${
                      issue.severity === 'BLOCK'
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <p className="font-semibold">{issue.explanation}</p>
                    <p className="text-[11px] opacity-90 mt-0.5">{issue.requiredAction}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#15803D]">
                Cumple las reglas configuradas en {tenant.name}. Requiere liberación técnica humana antes de cortar.
              </p>
            )}
          </div>

          {/* Decimal Pricing Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-baseline justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h2 className="text-xs font-semibold text-slate-900">
                  Cotización ({pricing.currency})
                </h2>
                <p className="text-[11px] text-slate-500">
                  {pricing.isFirmPrice ? 'Precio firme DEMO' : 'Precio estimado (en revisión)'}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                Tarifa v{pricing.tariffVersion}
              </span>
            </div>

            <div className="space-y-1.5 text-xs font-mono tabular-nums">
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">
                  Chapa ({fmtUy(pricing.billableAreaM2, 3)} m²{' '}
                  {pricing.billingAreaPolicy === 'gross_panel' ? 'bruto' : 'neto'} ×{' '}
                  {fmtUy(pricing.ratePerM2, 0)})
                </span>
                <span>{fmtUy(pricing.materialAmount, 2)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">
                  Cortes long. ({pricing.billedCuts} × {fmtUy(pricing.ratePerCut, 0)})
                </span>
                <span>{fmtUy(pricing.cutsAmount, 2)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">
                  Pliegues ({pricing.billedBends} × {fmtUy(pricing.ratePerBend, 0)})
                </span>
                <span>{fmtUy(pricing.bendsAmount, 2)}</span>
              </div>
              {pricing.extrasAmount > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span className="font-sans">Preparación / Adicionales</span>
                  <span>{fmtUy(pricing.extrasAmount, 2)}</span>
                </div>
              )}
              {pricing.taxAmount > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span className="font-sans">Impuestos ({tenant.tariff.taxRatePct}%)</span>
                  <span>{fmtUy(pricing.taxAmount, 2)}</span>
                </div>
              )}

              <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-slate-900">
                <span className="font-sans font-semibold text-sm">Total renglón</span>
                <span className="text-lg font-semibold">
                  {fmtUy(pricing.totalAmount, 2)} {pricing.currency}
                </span>
              </div>
            </div>

            {canSeeInternalCost && (
              <div className="text-[11px] font-mono tabular-nums text-slate-500 pt-1 border-t border-slate-100 flex justify-between">
                <span className="font-sans">Costo interno ref. ({activeRole}):</span>
                <span>
                  {fmtUy(pricing.internalEstimatedCost, 2)} {pricing.currency}
                </span>
              </div>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">
              {pricing.priceStatusReason}
            </p>

            <button
              type="button"
              disabled={!geo.valid || verifyingServer}
              onClick={handleServerVerifyAndAdd}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#1D4ED8] text-white text-sm font-medium hover:bg-[#1E40AF] disabled:opacity-40 transition-colors"
            >
              <ShoppingBag className="w-4 h-4" />
              {verifyingServer ? 'Recalculando en servidor...' : 'Agregar renglón al proyecto'}
            </button>

            {serverFeedback && (
              <p className="text-xs text-[#15803D] bg-green-50 border border-green-200 rounded p-2">
                {serverFeedback}
              </p>
            )}
          </div>
        </div>
      </div>

      <AiCaptureModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        onApplyProposal={(partial) => {
          if (partial.profileName) onChangeName(partial.profileName);
          const nextSpec: ProfileSpec = {
            ...spec,
            ...(partial.segments ? { segments: partial.segments } : {}),
            ...(partial.bends ? { bends: partial.bends } : {}),
            ...(partial.thicknessMm ? { thicknessMm: partial.thicknessMm } : {}),
            ...(partial.lengthMm ? { lengthMm: partial.lengthMm } : {}),
            ...(partial.quantity ? { quantity: partial.quantity } : {}),
            ...(partial.measurementMode ? { measurementMode: partial.measurementMode } : {}),
            ...(partial.visibleFace ? { visibleFace: partial.visibleFace } : {}),
          };
          onChangeSpec(nextSpec, true);
        }}
      />
    </div>
  );
};
