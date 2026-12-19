import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  FileDown,
  FlipHorizontal2,
  Layers,
  Minus,
  Plus,
  Redo2,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { evaluateFabricability } from '../domain/fabrication';
import {
  invertProfileSpec,
  mirrorProfileSpec,
  solveProfileGeometry,
} from '../domain/geometry';
import { calculateProfilePrice, computeCutPlan, roundMoney2 } from '../domain/nestingAndPricing';
import { PROFILE_TEMPLATES } from '../domain/templates';
import type {
  CustomerCheckoutInfo,
  MeasurementMode,
  ProfileSpec,
  QuoteLineSnapshot,
  QuoteRecord,
  RoleType,
  StockLot,
  TenantConfig,
} from '../domain/types';
import { generateQuotePdf } from '../services/pdfGenerator';
import { AiCaptureModal } from './AiCaptureModal';
import {
  CadSection2DEditor,
  Template3DXRaySvg,
  TemplateThumbnailSvg,
} from './CadSection2DEditor';
import { CoilNestingView, FlatPatternView } from './FlatPatternAndNestingView';
import { Profile3DViewer } from './Profile3DViewer';

type WizardStep = 1 | 2 | 3 | 4;
type PreviewTab = '2d' | '3d' | 'flat' | 'nesting';

function fmtUy(n: number, dec = 2): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

const WIZARD_STEPS: Array<{
  id: WizardStep;
  shortLabel: string;
  title: string;
  subtitle: string;
}> = [
  {
    id: 1,
    shortLabel: 'Inicio',
    title: 'Comenzá desde alguna de estas opciones',
    subtitle: '',
  },
  {
    id: 2,
    shortLabel: 'Dibujo',
    title: 'Diseño del perfil en plano 2D',
    subtitle: '',
  },
  {
    id: 3,
    shortLabel: 'Chapa',
    title: 'Largo, cantidades y chapa',
    subtitle: '',
  },
  {
    id: 4,
    shortLabel: 'Confirmar',
    title: 'Confirmá la pieza o sumá más al proyecto',
    subtitle: '',
  },
];

const QUICK_ANGLES: Array<{ deg: number; label: string }> = [
  { deg: 90, label: '+90°' },
  { deg: -90, label: '-90°' },
  { deg: -45, label: '-45°' },
  { deg: 45, label: '+45°' },
  { deg: 135, label: '+135°' },
];

const LENGTH_SHORTCUTS = [1000, 2000, 2440, 3000];

const MODE_OPTIONS: Array<{
  value: MeasurementMode;
  title: string;
  desc: string;
}> = [
  {
    value: 'exterior',
    title: 'Medida Exterior',
    desc: 'Por fuera de la chapa (cinta / calibre).',
  },
  {
    value: 'tangent',
    title: 'Tangencial',
    desc: 'Tramo recto puro entre pliegues.',
  },
  {
    value: 'interior',
    title: 'Medida Interior',
    desc: 'Cara interna donde encaja otra pieza.',
  },
];

interface ProjectWizardViewProps {
  portalMode?: 'client' | 'manufacturer';
  tenant: TenantConfig;
  stockLots: StockLot[];
  activeRole: RoleType;
  userEmail: string;
  userName: string;
  profileName: string;
  templateId: string;
  spec: ProfileSpec;
  profileRevision: number;
  projectLines: QuoteLineSnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  savingDraft: boolean;
  onChangeName: (name: string) => void;
  onChangeTemplate: (templateId: string, name: string, spec: ProfileSpec) => void;
  onChangeSpec: (next: ProfileSpec, pushUndo?: boolean) => void;
  onPushUndo?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSaveDraft: (canonicalHash: string) => Promise<void>;
  onAddLineToProject: (line: QuoteLineSnapshot) => void;
  onRemoveProjectLine: (lineId: string) => void;
  onSubmitProjectQuote: (
    projectName: string,
    customer: CustomerCheckoutInfo,
    autoAccept: boolean
  ) => Promise<{ quote: QuoteRecord; acceptedOrderCreated: boolean }>;
  onGoToQuotes: () => void;
  onGoToPlant: () => void;
  onSwitchToExpert: () => void;
}

export const ProjectWizardView: React.FC<ProjectWizardViewProps> = ({
  portalMode = 'client',
  tenant,
  stockLots,
  activeRole,
  userEmail,
  userName,
  profileName,
  templateId,
  spec,
  profileRevision,
  projectLines,
  canUndo,
  canRedo,
  savingDraft,
  onChangeName,
  onChangeTemplate,
  onChangeSpec,
  onPushUndo,
  onUndo,
  onRedo,
  onSaveDraft,
  onAddLineToProject,
  onRemoveProjectLine,
  onSubmitProjectQuote,
  onGoToQuotes,
  onGoToPlant,
  onSwitchToExpert,
}) => {
  const [step, setStep] = useState<WizardStep>(1);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('3d');
  const [hoveredTemplateId, setHoveredTemplateId] = useState<string | null>(null);
  const [launchingTemplate, setLaunchingTemplate] = useState<{
    id: string;
    shortTitle: string;
    spec: ProfileSpec;
  } | null>(null);
  const [launchPhase, setLaunchPhase] = useState<0 | 1 | 2 | 3>(0);
  const launchingTemplateId = launchingTemplate?.id ?? null;
  const launchTokenRef = useRef(0);
  const launchPhaseTimersRef = useRef<number[]>([]);

  const clearLaunchTimers = () => {
    for (const id of launchPhaseTimersRef.current) {
      window.clearTimeout(id);
    }
    launchPhaseTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      launchTokenRef.current += 1;
      clearLaunchTimers();
    };
  }, []);

  // Minimized-by-default: nothing expanded until the user clicks/selects an item
  const [selectedSegIdx, setSelectedSegIdx] = useState<number | null>(null);
  const [selectedBendIdx, setSelectedBendIdx] = useState<number | null>(null);
  const [showSegmentList, setShowSegmentList] = useState(false);
  const [expandedProjectLineId, setExpandedProjectLineId] = useState<string | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [clientConfirmedSpecs, setClientConfirmedSpecs] = useState(false);

  const goToStep = (nextStep: WizardStep) => {
    launchTokenRef.current += 1;
    clearLaunchTimers();
    setLaunchingTemplate(null);
    setLaunchPhase(0);
    setStep(nextStep);
    if (nextStep === 1) {
      setPreviewTab('3d');
    } else if (nextStep === 2) {
      setPreviewTab('2d');
      setHoveredTemplateId(null);
    } else if (nextStep === 3) {
      setPreviewTab('3d');
    } else if (nextStep === 4) {
      setClientConfirmedSpecs(false);
    }
  };

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('lurgia:wizard-state', { detail: { step, previewTab } })
    );
  }, [step, previewTab]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ step?: WizardStep; previewTab?: PreviewTab }>).detail;
      if (!detail) return;
      if (detail.step && [1, 2, 3, 4].includes(detail.step)) {
        goToStep(detail.step);
      }
      if (detail.previewTab && ['2d', '3d', 'flat', 'nesting'].includes(detail.previewTab)) {
        setPreviewTab(detail.previewTab);
      }
    };
    window.addEventListener('lurgia:wizard-nav', handler);
    return () => window.removeEventListener('lurgia:wizard-nav', handler);
  }, []);

  const preloadNextStage = (shortTitle: string, nextSpec: ProfileSpec): Promise<void> =>
    new Promise((resolve) => {
      window.requestAnimationFrame(() => {
        try {
          const mat =
            tenant.materials.find((m) => m.id === nextSpec.materialSkuId) ??
            tenant.materials[0];
          const solved = solveProfileGeometry(nextSpec, mat, tenant.calibrations);
          evaluateFabricability(nextSpec, solved, tenant, mat);
          computeCutPlan(shortTitle, nextSpec, solved, tenant.nestingPolicy);
        } catch {
          // Non-fatal preload warmup
        }

        const fontsReady =
          typeof document !== 'undefined' && document.fonts?.ready
            ? document.fonts.ready.catch(() => undefined)
            : Promise.resolve();

        void fontsReady.then(() => {
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => resolve());
          });
        });
      });
    });

  const handleSelectTemplate = (
    tpl: (typeof PROFILE_TEMPLATES)[number],
    shortTitle: string
  ) => {
    if (launchingTemplate !== null) return;
    onChangeTemplate(tpl.id, shortTitle, tpl.spec);
    setSelectedSegIdx(null);
    setSelectedBendIdx(null);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      void preloadNextStage(shortTitle, tpl.spec).then(() => goToStep(2));
      return;
    }

    const token = ++launchTokenRef.current;
    clearLaunchTimers();
    setLaunchingTemplate({ id: tpl.id, shortTitle, spec: tpl.spec });
    setLaunchPhase(0);

    // Progressive calm preload captions; extends naturally if preload takes > 1.9s
    launchPhaseTimersRef.current = [
      window.setTimeout(() => {
        if (launchTokenRef.current === token) setLaunchPhase(1);
      }, 650),
      window.setTimeout(() => {
        if (launchTokenRef.current === token) setLaunchPhase(2);
      }, 1300),
      window.setTimeout(() => {
        if (launchTokenRef.current === token) setLaunchPhase(3);
      }, 2050),
    ];

    const MIN_STEP1_LOADER_MS = 1900;
    const minDurationPromise = new Promise<void>((resolve) => {
      const tId = window.setTimeout(resolve, MIN_STEP1_LOADER_MS);
      launchPhaseTimersRef.current.push(tId);
    });

    void Promise.all([minDurationPromise, preloadNextStage(shortTitle, tpl.spec)]).then(() => {
      if (launchTokenRef.current !== token) return;
      clearLaunchTimers();
      setLaunchingTemplate(null);
      setLaunchPhase(0);
      goToStep(2);
    });
  };

  const [verifyingServer, setVerifyingServer] = useState(false);
  const [submittingQuote, setSubmittingQuote] = useState(false);
  const [stepFeedback, setStepFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<{
    quote: QuoteRecord;
    acceptedOrderCreated: boolean;
  } | null>(null);

  const [projectName, setProjectName] = useState('Proyecto de Plegados — Obra Nueva');
  const [customer, setCustomer] = useState<CustomerCheckoutInfo>({
    name: userName || 'Cliente Portal',
    company: 'Obra / Empresa Cliente',
    email: userEmail || 'cliente@empresa.local',
    phone: '+598 99 000 000',
    deliveryMode: 'retiro',
    address: 'Retiro en planta',
    locality: 'Montevideo',
    requestedDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10),
    notes: 'Verificar cara vista protegida.',
  });

  const selectedMaterial = useMemo(
    () => tenant.materials.find((m) => m.id === spec.materialSkuId) ?? tenant.materials[0],
    [tenant.materials, spec.materialSkuId]
  );

  const stockBySku = useMemo(() => {
    const map = new Map<string, number>();
    for (const lot of stockLots) {
      if (lot.status === 'QUARANTINE') continue;
      map.set(lot.skuId, (map.get(lot.skuId) ?? 0) + lot.availableLengthMm);
    }
    return map;
  }, [stockLots]);

  const availableStockMm = stockBySku.get(spec.materialSkuId) ?? 0;

  const geo = useMemo(
    () => solveProfileGeometry(spec, selectedMaterial, tenant.calibrations),
    [spec, selectedMaterial, tenant.calibrations]
  );

  // Read-only hover preview in Step 1 so hovering any card shows its 3D X-Ray shape live
  const step1HoveredTpl = useMemo(
    () =>
      step === 1 && hoveredTemplateId
        ? PROFILE_TEMPLATES.find((t) => t.id === hoveredTemplateId) ?? null
        : null,
    [step, hoveredTemplateId]
  );
  const step1PreviewSpec = launchingTemplate
    ? launchingTemplate.spec
    : step1HoveredTpl
    ? step1HoveredTpl.spec
    : spec;
  const step1PreviewGeo = useMemo(
    () =>
      launchingTemplate
        ? solveProfileGeometry(launchingTemplate.spec, selectedMaterial, tenant.calibrations)
        : step1HoveredTpl
        ? solveProfileGeometry(step1HoveredTpl.spec, selectedMaterial, tenant.calibrations)
        : geo,
    [launchingTemplate, step1HoveredTpl, selectedMaterial, tenant.calibrations, geo]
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

  // Live instant selling price across ALL materials & thicknesses so Step 3 shows PIM-PUM-PAM comparison
  const materialQuotes = useMemo(() => {
    return tenant.materials.map((mat) => {
      const candidateSpec: ProfileSpec = {
        ...spec,
        materialSkuId: mat.id,
        thicknessMm: mat.thicknessMm,
      };
      const cGeo = solveProfileGeometry(candidateSpec, mat, tenant.calibrations);
      const cFab = evaluateFabricability(candidateSpec, cGeo, tenant, mat);
      const cCut = computeCutPlan(profileName, candidateSpec, cGeo, tenant.nestingPolicy);
      const skuStock = stockBySku.get(mat.id) ?? 0;
      const cPrice = calculateProfilePrice(
        candidateSpec,
        cGeo,
        cCut,
        cFab,
        tenant.tariff,
        mat,
        skuStock
      );
      return {
        material: mat,
        stockMm: skuStock,
        status: cFab.status,
        totalAmount: cPrice.totalAmount,
        unitAmount:
          candidateSpec.quantity > 0 ? roundMoney2(cPrice.totalAmount / candidateSpec.quantity) : cPrice.totalAmount,
        currency: cPrice.currency,
        isFirmPrice: cPrice.isFirmPrice,
      };
    });
  }, [tenant, spec, profileName, stockBySku]);

  const projectTotal = useMemo(
    () => roundMoney2(projectLines.reduce((sum, l) => sum + l.pricing.totalAmount, 0)),
    [projectLines]
  );

  const canAutoReserveProject =
    projectLines.length > 0 &&
    projectLines.every((l) => l.fabricabilityStatus === 'PASS' && l.pricing.isFirmPrice);

  const canSeeInternalCost =
    portalMode === 'manufacturer' && (activeRole === 'tenant_admin' || activeRole === 'sales');
  const currentStepMeta = WIZARD_STEPS[step - 1];

  const updateSegmentLength = (idx: number, raw: string) => {
    const normalized = Number(raw.replace(',', '.'));
    if (Number.isNaN(normalized)) return;
    const nextSegs = spec.segments.map((s, i) =>
      i === idx ? { ...s, lengthMm: normalized } : s
    );
    onChangeSpec({ ...spec, segments: nextSegs }, true);
  };

  const updateBend = (
    idx: number,
    patch: Partial<{ turnDeg: number; innerRadiusMm: number }>
  ) => {
    const nextBends = spec.bends.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    onChangeSpec({ ...spec, bends: nextBends }, true);
  };

  const addSegment = (lengthMm = 50, turnDeg = 90) => {
    if (spec.segments.length >= 20) return;
    const nextIdx = spec.segments.length + 1;
    const nextSegs = [...spec.segments, { id: `s${nextIdx}`, lengthMm }];
    const nextBends = [
      ...spec.bends,
      {
        id: `b${spec.bends.length + 1}`,
        turnDeg,
        innerRadiusMm: Math.max(1, spec.thicknessMm),
      },
    ];
    onChangeSpec({ ...spec, segments: nextSegs, bends: nextBends }, true);
    setSelectedSegIdx(nextIdx - 1);
    setSelectedBendIdx(null);
  };

  const removeLastSegment = () => {
    if (spec.segments.length <= 1) return;
    const nextSegs = spec.segments.slice(0, -1);
    onChangeSpec(
      {
        ...spec,
        segments: nextSegs,
        bends: spec.bends.slice(0, -1),
        ...(spec.lockedVertexIndices
          ? {
              lockedVertexIndices: spec.lockedVertexIndices.filter(
                (v) => v <= nextSegs.length
              ),
            }
          : {}),
      },
      true
    );
    setSelectedSegIdx(null);
    setSelectedBendIdx(null);
  };

  const evaluateAndAddCurrentPiece = async (): Promise<boolean> => {
    setVerifyingServer(true);
    setStepFeedback(null);
    setLastSubmitted(null);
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
        setStepFeedback({
          type: 'err',
          text: json?.error?.message || 'No se pudo validar la pieza en el servidor.',
        });
        return false;
      }

      const { geometry: srvGeo, fabricability: srvFab, cutPlan: srvCut, pricing: srvPrice } =
        json.data;

      const snapshot: QuoteLineSnapshot = {
        lineId: `ln-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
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
      setStepFeedback({
        type: 'ok',
        text: `Pieza "${profileName}" agregada (${fmtUy(srvPrice.totalAmount, 2)} ${srvPrice.currency}).`,
      });
      return true;
    } catch {
      setStepFeedback({
        type: 'err',
        text: 'No se pudo contactar al servidor para certificar el precio.',
      });
      return false;
    } finally {
      setVerifyingServer(false);
    }
  };

  const handleLoadAnotherPiece = () => {
    const nextTpl = PROFILE_TEMPLATES[0];
    onChangeTemplate(
      nextTpl.id,
      `Pieza ${projectLines.length + 1} — ${nextTpl.name.split(' (')[0]}`,
      nextTpl.spec
    );
    setSelectedSegIdx(null);
    setSelectedBendIdx(null);
    setStepFeedback(null);
    setLastSubmitted(null);
    goToStep(1);
  };

  const handleSaveAndLoadAnother = async () => {
    const ok = await evaluateAndAddCurrentPiece();
    if (ok) {
      const nextTpl = PROFILE_TEMPLATES[0];
      onChangeTemplate(
        nextTpl.id,
        `Pieza ${projectLines.length + 2} — ${nextTpl.name.split(' (')[0]}`,
        nextTpl.spec
      );
      setSelectedSegIdx(null);
      setSelectedBendIdx(null);
      goToStep(1);
    }
  };

  const handleFinishProject = async (autoAccept: boolean) => {
    if (projectLines.length === 0) return;
    setSubmittingQuote(true);
    setStepFeedback(null);
    try {
      const res = await onSubmitProjectQuote(
        projectName.trim() || 'Proyecto de Plegados',
        customer,
        autoAccept
      );
      setLastSubmitted(res);
      setStepFeedback({
        type: 'ok',
        text: res.acceptedOrderCreated
          ? `Pedido confirmado y stock reservado sobre ${res.quote.quoteNumber} R${res.quote.revision}.`
          : `Cotización ${res.quote.quoteNumber} R${res.quote.revision} registrada en Firestore.`,
      });
    } catch (err) {
      setStepFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo emitir la cotización del proyecto.',
      });
    } finally {
      setSubmittingQuote(false);
    }
  };

  const fabStatusLabel =
    fab.status === 'PASS'
      ? 'Apta'
      : fab.status === 'REVIEW'
      ? 'Revisión'
      : 'Excede planta';

  const fabStatusColor =
    fab.status === 'PASS'
      ? 'text-[#15803D]'
      : fab.status === 'REVIEW'
      ? 'text-[#B45309]'
      : 'text-[#B91C1C]';

  return (
    <div
      className={`flex flex-col gap-2.5 lg:h-[calc(100dvh-122px)] lg:min-h-[580px] lg:overflow-hidden ${
        step === 1 ? 'h-[calc(100dvh-122px)] overflow-hidden' : ''
      }`}
    >
      {/* Top Wizard Stepper & Mode Switcher Rail — Machined Architectural Rail */}
      <div className="machined-panel rounded-lg px-3.5 py-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          {/* 4-Step Linear Progress */}
          <nav
            aria-label="Pasos del asistente"
            className={`flex items-center gap-1.5 min-w-0 ${
              portalMode === 'client' ? 'w-full justify-between sm:justify-start' : ''
            }`}
          >
            {WIZARD_STEPS.map((s, idx) => {
              const isCurrent = step === s.id;
              const isDone = step > s.id;
              return (
                <React.Fragment key={s.id}>
                  <button
                    type="button"
                    onClick={() => goToStep(s.id)}
                    className={`ui-press inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      isCurrent
                        ? 'bg-[#0B111A] text-white shadow-xs'
                        : isDone
                        ? 'bg-slate-100 text-[#0B111A] border border-slate-300 hover:bg-slate-200/70'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B111A]'
                    }`}
                  >
                    <span
                      className={`inline-flex items-center justify-center w-4 h-4 rounded-xs font-mono text-[10px] font-bold ${
                        isCurrent
                          ? 'bg-[#1D4ED8] text-white'
                          : isDone
                          ? 'bg-[#1D4ED8] text-white'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {isDone ? <Check className="w-2.5 h-2.5" /> : s.id}
                    </span>
                    <span>{s.shortLabel}</span>
                  </button>
                  {idx < WIZARD_STEPS.length - 1 && (
                    <div
                      aria-hidden="true"
                      className={`w-2.5 sm:w-5 h-[1.5px] shrink-0 transition-colors ${
                        step > s.id ? 'bg-[#1D4ED8]' : 'bg-slate-300'
                      }`}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </nav>

          {/* Manufacturer Backoffice Counter + Expert Toggle */}
          {portalMode === 'manufacturer' && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => goToStep(4)}
                className="ui-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-[#0B111A] whitespace-nowrap shrink-0"
                title="Ver resumen y lista de piezas del proyecto"
              >
                <ShoppingBag className="w-3 h-3 text-[#1D4ED8]" />
                <span className="hidden sm:inline">Proyecto:</span>
                <span className="font-mono tabular-nums font-bold">
                  {projectLines.length}
                </span>
                {projectLines.length > 0 && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                      {fmtUy(projectTotal, 0)} {tenant.currency}
                    </span>
                  </>
                )}
              </button>

              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded border border-slate-300">
                <span className="px-2 py-0.5 rounded-xs bg-[#0B111A] text-white text-[11px] font-semibold whitespace-nowrap">
                  Asistente
                </span>
                <button
                  type="button"
                  onClick={onSwitchToExpert}
                  className="ui-press inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[11px] font-semibold text-slate-600 hover:text-[#0B111A] whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  Experto
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Precision Step Rail Indicator */}
        <div className="mt-2 h-[2px] w-full bg-slate-200 overflow-hidden">
          <div
            className="h-full bg-[#1D4ED8] origin-left transition-transform duration-200 ease-out"
            style={{ transform: `scaleX(${step / 4})` }}
          />
        </div>
      </div>

      {/* Main Visual-First Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* CONTROLS / GUIDED PANEL */}
        <section
          className={`${
            step === 2
              ? 'order-2 lg:order-1 lg:col-span-4'
              : step === 3
              ? 'order-2 lg:order-1 lg:col-span-5'
              : 'order-1 lg:col-span-5'
          } flex flex-col min-h-0 machined-panel rounded-lg overflow-hidden`}
        >
          {/* Step Context Header */}
          <div className="px-4 py-3 border-b border-slate-200 bg-white shrink-0">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 mb-0.5">
              <span className="uppercase tracking-[0.08em] font-semibold text-slate-600">
                Paso 0{step} / 04
              </span>
              {step > 1 && (
                <span className="tabular-nums font-semibold text-[#0B111A] truncate max-w-[220px]">
                  {profileName}
                </span>
              )}
            </div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#0B111A]">
              {currentStepMeta.title}
            </h1>
            {currentStepMeta.subtitle && (
              <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                {currentStepMeta.subtitle}
              </p>
            )}
          </div>

          {/* Bounded Step Body */}
          <div
            key={step}
            className={`wizard-step-enter flex-1 min-h-0 ${
              step === 1
                ? 'overflow-hidden p-3 flex flex-col justify-center bg-[#F6F8FB]'
                : 'overflow-y-auto thin-scroll px-4 py-3.5 bg-white'
            }`}
          >
            {/* ==================== STEP 1: INICIO (Precision Architectural Catalog Cards) ==================== */}
            {step === 1 && (
              <div className="relative h-full">
              <div className="grid grid-cols-2 gap-2.5 h-full content-stretch">
                {PROFILE_TEMPLATES.map((tpl, tplIdx) => {
                  const isSelected = templateId === tpl.id;
                  const isHovered = hoveredTemplateId === tpl.id;
                  const isLaunching = launchingTemplateId === tpl.id;
                  const isOtherLaunching =
                    launchingTemplateId !== null && launchingTemplateId !== tpl.id;
                  const shortTitle =
                    tpl.id === 'libre' || tpl.id === 'tpl-freehand'
                      ? 'Referencia Libre'
                      : tpl.name.split(' (')[0];
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={launchingTemplateId !== null && !isLaunching}
                      onMouseEnter={() => {
                        if (launchingTemplateId === null) setHoveredTemplateId(tpl.id);
                      }}
                      onMouseLeave={() => {
                        if (launchingTemplateId === null) setHoveredTemplateId(null);
                      }}
                      onClick={() => handleSelectTemplate(tpl, shortTitle)}
                      className={`group relative flex flex-col justify-between p-2.5 rounded-lg border text-left transition-all ${
                        isLaunching
                          ? 'template-card-launch z-20 overflow-visible border-[#1D4ED8] bg-white ring-2 ring-[#1D4ED8]/60 shadow-xl'
                          : isOtherLaunching
                          ? 'template-card-dim pointer-events-none overflow-hidden border-slate-200 bg-white/80'
                          : isSelected
                          ? 'ui-press overflow-hidden border-[#0B111A] bg-white ring-1 ring-[#0B111A] shadow-sm'
                          : 'ui-press overflow-hidden border-slate-300/90 bg-white hover:border-[#0B111A]/65 hover:shadow-md'
                      }`}
                    >
                      <div className="w-full flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                        <span className="font-semibold text-slate-500">
                          {String(tplIdx + 1).padStart(2, '0')}
                        </span>
                        <span>{tpl.spec.segments.length}L</span>
                      </div>

                      {/* Centered, Expanded Level 3D Liquid Glass Profile */}
                      <div
                        className={`flex-1 min-h-[50px] w-full flex items-center justify-center px-1 transition-transform duration-200 ${
                          isLaunching
                            ? 'template-profile-orbit'
                            : 'group-hover:scale-[1.05]'
                        }`}
                      >
                        <Template3DXRaySvg
                          spec={tpl.spec}
                          active={isSelected || isHovered || isLaunching}
                          className="w-full h-full max-h-[76px] max-w-[148px]"
                        />
                      </div>

                      <div className="w-full flex items-center justify-between gap-1 pt-1.5 border-t border-slate-200/80">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0B111A] leading-tight truncate">
                            {shortTitle}
                          </div>
                          <div className="text-[10px] font-mono tabular-nums text-slate-500 leading-tight">
                            {tpl.spec.bends.length}{' '}
                            {tpl.spec.bends.length === 1 ? 'pliegue' : 'pliegues'}
                          </div>
                        </div>
                        <ArrowRight
                          className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                            isLaunching
                              ? 'text-[#1D4ED8] translate-x-1'
                              : 'text-slate-400 group-hover:text-[#0B111A] group-hover:translate-x-0.5'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}

                {/* 8th Symmetrical Card: Flagship Obsidian Upload / AI Capture */}
                <button
                  type="button"
                  disabled={launchingTemplateId !== null}
                  onClick={() => setAiModalOpen(true)}
                  className={`ui-press group flex flex-col justify-between p-3 rounded-lg border border-[#0B111A] bg-[#0B111A] text-white hover:bg-[#141E2E] text-left shadow-sm ${
                    launchingTemplateId !== null
                      ? 'template-card-dim pointer-events-none'
                      : ''
                  }`}
                >
                  <div className="w-full flex items-center justify-between gap-1">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded bg-[#1D4ED8] text-white shadow-xs">
                      <Upload className="w-3.5 h-3.5" />
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-slate-300">
                      <Sparkles className="w-3 h-3 text-[#60A5FA]" />
                      IA / Plano
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between w-full pt-2 border-t border-white/10">
                    <div className="min-w-0 pr-1">
                      <div className="text-xs font-bold text-white leading-tight truncate">
                        Subir diseño / foto
                      </div>
                      <div className="text-[10px] text-slate-300 leading-tight truncate">
                        Croquis, PNG o plano técnico
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[#60A5FA] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </button>
              </div>

              {/* Precision Preload Stage */}
              {launchingTemplate && (
                <div
                  role="status"
                  aria-live="polite"
                  className="loader-stage-enter absolute inset-0 z-30 flex flex-col items-center justify-center rounded-lg bg-[#0B111A]/94 backdrop-blur-md border border-white/15 shadow-2xl px-6 text-center text-white"
                >
                  <div className="w-full max-w-[230px] h-[142px] flex items-center justify-center template-profile-orbit">
                    <Template3DXRaySvg
                      spec={launchingTemplate.spec}
                      active
                      className="w-full h-full max-h-[132px] max-w-[220px]"
                    />
                  </div>

                  <div className="mt-3 text-base font-bold tracking-tight text-white">
                    {launchingTemplate.shortTitle}
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                    {launchingTemplate.spec.bends.length}{' '}
                    {launchingTemplate.spec.bends.length === 1 ? 'pliegue' : 'pliegues'} ·{' '}
                    {launchingTemplate.spec.segments.length} lados
                  </div>

                  <div className="mt-4 w-44 h-1 rounded-full bg-white/15 overflow-hidden">
                    <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#3B82F6] via-white to-[#3B82F6] liquid-progress-sweep" />
                  </div>

                  <p className="mt-2.5 text-xs font-medium text-slate-300">
                    {launchPhase === 0
                      ? 'Preparando perfil en espacio 3D...'
                      : launchPhase === 1
                      ? 'Calculando desarrollo y radios de plegado...'
                      : launchPhase === 2
                      ? 'Abriendo tablero técnico de trabajo...'
                      : 'Finalizando calibración geométrica...'}
                  </p>
                </div>
              )}
              </div>
            )}

            {/* ==================== STEP 2: GEOMETRÍA (Clean Hairline Spec Table + Canvas First) ==================== */}
            {step === 2 && (
              <div className="space-y-3">
                {/* Live Technical Readout Strip (unboxed, tabular-nums) */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2.5 border-b border-slate-200 text-[11px] font-mono tabular-nums text-slate-600">
                  <div className="flex items-center gap-2">
                    <span>
                      DES <strong className="text-[#0B111A]">{fmtUy(geo.flatWidthMm, 1)} mm</strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>
                      {spec.segments.length}L / {spec.bends.length}P
                    </span>
                  </div>
                  <span
                    className={`font-semibold ${
                      spec.visibleFace === 'A' ? 'text-[#1D4ED8]' : 'text-[#C2410C]'
                    }`}
                  >
                    Cara {spec.visibleFace} protegida
                  </span>
                </div>

                {/* Compact Geometry Action Bar + Measurement Mode */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 pb-2.5 border-b border-slate-200">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onUndo}
                      disabled={!canUndo}
                      title="Deshacer"
                      className="ui-press inline-flex items-center justify-center min-h-[34px] min-w-[34px] px-2 rounded-md border border-slate-300/90 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={onRedo}
                      disabled={!canRedo}
                      title="Rehacer"
                      className="ui-press inline-flex items-center justify-center min-h-[34px] min-w-[34px] px-2 rounded-md border border-slate-300/90 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
                    >
                      <Redo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeSpec(mirrorProfileSpec(spec), true)}
                      title="Espejar perfil"
                      className="ui-press inline-flex items-center justify-center min-h-[34px] min-w-[34px] px-2 rounded-md border border-slate-300/90 bg-white text-slate-700 hover:bg-slate-50"
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeSpec(invertProfileSpec(spec), true)}
                      title="Invertir A↔B"
                      className="ui-press inline-flex items-center justify-center min-h-[34px] min-w-[34px] px-2 rounded-md border border-slate-300/90 bg-white text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="inline-flex items-center p-0.5 bg-[#EEF2F6] rounded-md border border-slate-300/80 text-[11px]">
                    {MODE_OPTIONS.map((opt) => {
                      const active = spec.measurementMode === opt.value;
                      const short =
                        opt.value === 'exterior'
                          ? 'Ext'
                          : opt.value === 'tangent'
                          ? 'Tang'
                          : 'Int';
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          title={opt.title}
                          onClick={() =>
                            onChangeSpec({ ...spec, measurementMode: opt.value }, true)
                          }
                          className={`px-2 py-1 rounded-xs font-medium whitespace-nowrap transition-colors ${
                            active
                              ? 'bg-[#0B111A] text-white font-semibold shadow-2xs'
                              : 'text-slate-600 hover:text-[#0B111A]'
                          }`}
                        >
                          {short}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => addSegment(50, 90)}
                      className="ui-press inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 rounded-md bg-[#0B111A] text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Agregar lado
                    </button>
                    <button
                      type="button"
                      onClick={removeLastSegment}
                      disabled={spec.segments.length <= 1}
                      title="Quitar último lado"
                      className="ui-press inline-flex items-center justify-center min-h-[34px] min-w-[34px] p-1.5 rounded-md border border-slate-300/90 bg-white text-slate-600 hover:text-[#B91C1C] hover:border-red-300 disabled:opacity-35"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Geometry Validation Alert */}
                {!geo.valid && (
                  <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-[#B91C1C] space-y-1">
                    <p className="font-semibold">Revisá las medidas marcadas:</p>
                    {geo.issues
                      .filter((i) => i.severity === 'ERROR')
                      .map((issue, idx) => (
                        <p key={idx}>· {issue.message}</p>
                      ))}
                  </div>
                )}

                {/* Flat Hairline Segment & Bend Table — Zero Nested Cards */}
                <div className="border border-slate-300/85 rounded-lg overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setShowSegmentList((v) => !v)}
                    className="w-full flex items-center justify-between px-3 py-2.5 bg-[#F8FAFC] hover:bg-slate-100 text-xs font-semibold text-[#0B111A]"
                  >
                    <span>
                      Tabla de lados y pliegues ({spec.segments.length}L · {spec.bends.length}P)
                    </span>
                    {showSegmentList ? (
                      <ChevronDown className="w-4 h-4 text-slate-500" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-500" />
                    )}
                  </button>

                  {showSegmentList && (
                    <div className="divide-y divide-slate-200 border-t border-slate-200 bg-white">
                      {spec.segments.map((seg, idx) => {
                        const bend = spec.bends[idx];
                        const isSegExpanded = selectedSegIdx === idx;
                        const isBendExpanded = selectedBendIdx === idx;

                        return (
                          <React.Fragment key={seg.id}>
                            {/* Segment Row */}
                            <div className={isSegExpanded ? 'bg-blue-50/40' : 'bg-white'}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedBendIdx(null);
                                  setSelectedSegIdx(isSegExpanded ? null : idx);
                                }}
                                className="w-full flex items-center justify-between px-3 py-2.5 text-xs text-left hover:bg-slate-50/80"
                              >
                                <div className="flex items-center gap-2">
                                  {isSegExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-[#1D4ED8]" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                  <span className="font-mono font-bold text-[#0B111A]">
                                    Lado {idx + 1} · {seg.id}
                                  </span>
                                </div>
                                <span className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                                  {fmtUy(seg.lengthMm, 1)} mm{' '}
                                  <span className="font-normal text-slate-500">
                                    ({fmtUy(seg.lengthMm / 10, 2)} cm)
                                  </span>
                                </span>
                              </button>

                              {isSegExpanded && (
                                <div className="px-3 pb-3 pt-1 flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSegmentLength(idx, String(Math.max(5, seg.lengthMm - 5)))
                                    }
                                    className="ui-press min-h-[34px] px-2.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-700 hover:bg-slate-50"
                                    title="Restar 0,5 cm"
                                  >
                                    -5
                                  </button>
                                  <input
                                    type="number"
                                    step="0.5"
                                    value={seg.lengthMm}
                                    onChange={(e) => updateSegmentLength(idx, e.target.value)}
                                    aria-label={`Medida del lado ${idx + 1} en mm`}
                                    className="flex-1 min-w-0 min-h-[34px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-right font-mono tabular-nums text-sm font-bold text-[#0B111A] focus:border-[#1D4ED8] focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => updateSegmentLength(idx, String(seg.lengthMm + 5))}
                                    className="ui-press min-h-[34px] px-2.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-700 hover:bg-slate-50"
                                    title="Sumar 0,5 cm"
                                  >
                                    +5
                                  </button>
                                  <span className="text-xs font-mono text-slate-500">mm</span>
                                </div>
                              )}
                            </div>

                            {/* Bend Row */}
                            {bend && (
                              <div
                                className={
                                  isBendExpanded ? 'bg-amber-50/55' : 'bg-[#FAFBFC]'
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedSegIdx(null);
                                    setSelectedBendIdx(isBendExpanded ? null : idx);
                                  }}
                                  className="w-full flex items-center justify-between pl-6 pr-3 py-2 text-xs text-left hover:bg-slate-100/70"
                                >
                                  <div className="flex items-center gap-2">
                                    {isBendExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-[#B45309]" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                    )}
                                    <span className="font-mono font-semibold text-[#B45309]">
                                      Pliegue B{idx + 1}
                                    </span>
                                  </div>
                                  <span className="font-mono tabular-nums text-slate-700 font-semibold">
                                    {bend.turnDeg > 0 ? '+' : ''}
                                    {bend.turnDeg}° · Ri {bend.innerRadiusMm} mm
                                  </span>
                                </button>

                                {isBendExpanded && (
                                  <div className="pl-6 pr-3 pb-3 pt-1.5 space-y-2 border-t border-amber-200/60">
                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                      <label className="space-y-1 text-[11px] text-slate-600">
                                        <span>Ángulo de giro (°)</span>
                                        <input
                                          type="number"
                                          step="5"
                                          min={-175}
                                          max={175}
                                          value={bend.turnDeg}
                                          onChange={(e) =>
                                            updateBend(idx, { turnDeg: Number(e.target.value) })
                                          }
                                          className="w-full min-h-[32px] rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono tabular-nums font-semibold text-[#0B111A]"
                                        />
                                      </label>
                                      <label className="space-y-1 text-[11px] text-slate-600">
                                        <span>Radio interior (mm)</span>
                                        <input
                                          type="number"
                                          step="0.5"
                                          min={0}
                                          max={30}
                                          value={bend.innerRadiusMm}
                                          onChange={(e) =>
                                            updateBend(idx, { innerRadiusMm: Number(e.target.value) })
                                          }
                                          className="w-full min-h-[32px] rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono tabular-nums text-[#0B111A]"
                                        />
                                      </label>
                                    </div>

                                    <div className="flex flex-wrap gap-1">
                                      {QUICK_ANGLES.map((qa) => (
                                        <button
                                          key={qa.deg}
                                          type="button"
                                          onClick={() => updateBend(idx, { turnDeg: qa.deg })}
                                          className={`ui-press flex-1 py-1 rounded-xs text-[11px] font-mono border ${
                                            bend.turnDeg === qa.deg
                                              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white font-semibold'
                                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          {qa.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ==================== STEP 3: LARGO, CANTIDADES Y CHAPA (3D Live First) ==================== */}
            {step === 3 && (
              <div className="space-y-3">
                {/* 1. PRIMERO: Largo y Cantidades (mirando el perfil 3D en vivo) */}
                <div className="grid grid-cols-2 gap-2.5 pb-2.5 border-b border-slate-200">
                  <div className="space-y-1">
                    <label
                      htmlFor="wizard-length-input"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Largo pieza (mm)
                    </label>
                    <input
                      id="wizard-length-input"
                      type="number"
                      min={50}
                      max={12000}
                      step={10}
                      value={spec.lengthMm}
                      onChange={(e) =>
                        onChangeSpec({ ...spec, lengthMm: Number(e.target.value) || 0 }, true)
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono tabular-nums font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-1">
                      {LENGTH_SHORTCUTS.map((len) => (
                        <button
                          key={len}
                          type="button"
                          onClick={() => onChangeSpec({ ...spec, lengthMm: len }, true)}
                          className={`ui-press px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border ${
                            spec.lengthMm === len
                              ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] font-semibold'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {len}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="wizard-qty-input"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Cantidad
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSpec(
                            { ...spec, quantity: Math.max(1, spec.quantity - 1) },
                            true
                          )
                        }
                        aria-label="Disminuir cantidad"
                        className="ui-press p-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        id="wizard-qty-input"
                        type="number"
                        min={1}
                        max={10000}
                        step={1}
                        value={spec.quantity}
                        onChange={(e) =>
                          onChangeSpec(
                            {
                              ...spec,
                              quantity: Math.max(1, Math.round(Number(e.target.value) || 1)),
                            },
                            true
                          )
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-sm font-mono tabular-nums font-semibold text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSpec({ ...spec, quantity: spec.quantity + 1 }, true)
                        }
                        aria-label="Aumentar cantidad"
                        className="ui-press p-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-[10px] text-slate-500 pt-0.5">
                      Total pedido: <strong className="font-mono text-slate-800">{spec.quantity}</strong>{' '}
                      {spec.quantity === 1 ? 'pieza' : 'piezas'} de{' '}
                      <strong className="font-mono text-slate-800">{spec.lengthMm} mm</strong>
                    </div>
                  </div>
                </div>

                {/* 2. CARA A PROTEGER (Placas de inspección Cara A / Cara B) */}
                <div className="rounded-lg border border-slate-300 bg-[#F8FAFC] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                      <span className="text-xs font-bold text-[#0B111A]">
                        Cara a proteger (vista sin marcas)
                      </span>
                    </div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                      Ref. 2D / 3D
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          face: 'A' as const,
                          dotClass: 'bg-[#1D4ED8]',
                          activeCard: 'border-[#1D4ED8] bg-white ring-1 ring-[#1D4ED8] shadow-xs',
                          badgeClass: 'bg-[#1D4ED8] text-white',
                          hint: 'Lado azul marcado en el plano',
                        },
                        {
                          face: 'B' as const,
                          dotClass: 'bg-[#EA580C]',
                          activeCard: 'border-[#EA580C] bg-white ring-1 ring-[#EA580C] shadow-xs',
                          badgeClass: 'bg-[#EA580C] text-white',
                          hint: 'Lado naranja opuesto en el plano',
                        },
                      ] as const
                    ).map((opt) => {
                      const isActive = spec.visibleFace === opt.face;
                      return (
                        <button
                          key={opt.face}
                          type="button"
                          onClick={() => onChangeSpec({ ...spec, visibleFace: opt.face }, true)}
                          className={`ui-press flex flex-col items-start gap-1 p-2.5 rounded-md border text-left transition-all ${
                            isActive
                              ? opt.activeCard
                              : 'border-slate-300/80 bg-white/70 hover:border-slate-400'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B111A]">
                              <span className={`w-2.5 h-2.5 rounded-xs ${opt.dotClass}`} />
                              Cara {opt.face}
                            </span>
                            {isActive && (
                              <span
                                className={`px-1.5 py-0.5 rounded-xs font-mono text-[9px] font-bold uppercase tracking-wider ${opt.badgeClass}`}
                              >
                                Protegida ✓
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-600 leading-tight">
                            {opt.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. CHEQUEO VISUAL DEL DESARROLLO (Certificación de corte real) */}
                {geo.valid && geo.flatWidthMm > 0 && (
                  <div className="rounded-lg border border-slate-300 bg-white overflow-hidden shadow-xs">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B111A] text-white">
                      <span className="text-[11px] font-bold tracking-tight">
                        Verificación de desarrollo · Corte real
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewTab(previewTab === 'flat' ? '3d' : 'flat')}
                        className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-[#93C5FD] hover:text-white hover:underline whitespace-nowrap"
                      >
                        <Eye className="w-3 h-3" />
                        {previewTab === 'flat' ? 'Volver al 3D' : 'Ampliar plano'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                      {/* Left: Folded Section with explicit Cara A (Blue), Cara B (Orange) & Side Measures */}
                      <div className="p-2 flex flex-col justify-between gap-1 bg-slate-50/40">
                        <div className="flex items-center justify-between text-[10px] text-slate-600">
                          <span className="font-semibold text-slate-800">1. Pieza plegada</span>
                          <span className="font-mono tabular-nums">
                            {fmtUy(geo.bounds.width, 0)}×{fmtUy(geo.bounds.height, 0)} mm
                          </span>
                        </div>
                        {(() => {
                          const pad = Math.max(22, Math.max(geo.bounds.width, geo.bounds.height) * 0.28);
                          const minX = geo.bounds.minX - pad;
                          const minY = -geo.bounds.maxY - pad;
                          const vw = geo.bounds.width + pad * 2;
                          const vh = geo.bounds.height + pad * 2;
                          const span = Math.max(vw, vh, 40);
                          const fs = Math.max(5.5, span * 0.068);
                          const sw = Math.max(1.2, span * 0.012);

                          const refSeg = geo.segments.reduce(
                            (best, s) => (s.tangentLengthMm > best.tangentLengthMm ? s : best),
                            geo.segments[0]
                          );
                          const refRad = (refSeg.headingDeg * Math.PI) / 180;
                          const nxA = -Math.sin(refRad);
                          const nyA = -Math.cos(refRad);
                          const tagDist = Math.max(10, span * 0.14);

                          const ax = (refSeg.startPoint.x + refSeg.endPoint.x) * 0.35 + nxA * tagDist;
                          const ay = -(refSeg.startPoint.y + refSeg.endPoint.y) * 0.35 + nyA * tagDist;
                          const bx = (refSeg.startPoint.x + refSeg.endPoint.x) * 0.65 - nxA * tagDist;
                          const by = -(refSeg.startPoint.y + refSeg.endPoint.y) * 0.65 - nyA * tagDist;

                          return (
                            <svg
                              viewBox={`${minX} ${minY} ${vw} ${vh}`}
                              className="w-full h-24"
                              aria-label="Sección plegada con Cara A, Cara B y medidas"
                            >
                              <polygon
                                points={geo.closedOutline
                                  .map((p) => `${p.x.toFixed(1)},${(-p.y).toFixed(1)}`)
                                  .join(' ')}
                                fill={selectedMaterial?.colorHex || '#CBD5E1'}
                                fillOpacity={0.65}
                                stroke="#0F172A"
                                strokeWidth={sw * 0.8}
                              />
                              <polyline
                                points={geo.faceA
                                  .map((p) => `${p.x.toFixed(1)},${(-p.y).toFixed(1)}`)
                                  .join(' ')}
                                fill="none"
                                stroke="#1D4ED8"
                                strokeWidth={spec.visibleFace === 'A' ? sw * 1.9 : sw * 1.1}
                              />
                              <polyline
                                points={geo.faceB
                                  .map((p) => `${p.x.toFixed(1)},${(-p.y).toFixed(1)}`)
                                  .join(' ')}
                                fill="none"
                                stroke="#EA580C"
                                strokeWidth={spec.visibleFace === 'B' ? sw * 1.9 : sw * 1.1}
                              />

                              {/* Segment lengths */}
                              {geo.segments.map((seg, i) => {
                                const mx = (seg.startPoint.x + seg.endPoint.x) / 2;
                                const my = -(seg.startPoint.y + seg.endPoint.y) / 2;
                                const r = (seg.headingDeg * Math.PI) / 180;
                                const off = Math.max(7, span * 0.085);
                                return (
                                  <text
                                    key={seg.id}
                                    x={mx - Math.sin(r) * off}
                                    y={my - Math.cos(r) * off}
                                    textAnchor="middle"
                                    dominantBaseline="middle"
                                    fontSize={fs * 0.9}
                                    fontFamily="IBM Plex Mono, monospace"
                                    fontWeight={700}
                                    fill="#0F172A"
                                  >
                                    L{i + 1}:{Math.round(seg.inputLengthMm)}
                                  </text>
                                );
                              })}

                              {/* Explicit A and B badges */}
                              <circle
                                cx={ax}
                                cy={ay}
                                r={fs * 0.88}
                                fill={spec.visibleFace === 'A' ? '#1D4ED8' : '#EFF6FF'}
                                stroke="#1D4ED8"
                                strokeWidth={sw * 0.7}
                              />
                              <text
                                x={ax}
                                y={ay}
                                textAnchor="middle"
                                dominantBaseline="middle"
                                fontSize={fs * 0.95}
                                fontFamily="IBM Plex Mono, monospace"
                                fontWeight={800}
                                fill={spec.visibleFace === 'A' ? '#FFFFFF' : '#1D4ED8'}
                              >
                                A
                              </text>

                              <circle
                                cx={bx}
                                cy={by}
                                r={fs * 0.88}
                                fill={spec.visibleFace === 'B' ? '#EA580C' : '#FFF7ED'}
                                stroke="#EA580C"
                                strokeWidth={sw * 0.7}
                              />
                              <text
                                x={bx}
                                y={by}
                                textAnchor="middle"
                                dominantBaseline="middle"
                                fontSize={fs * 0.95}
                                fontFamily="IBM Plex Mono, monospace"
                                fontWeight={800}
                                fill={spec.visibleFace === 'B' ? '#FFFFFF' : '#EA580C'}
                              >
                                B
                              </text>
                            </svg>
                          );
                        })()}
                      </div>

                      {/* Right: Unfolded Strip Showing Each Leg & Total Flat Sheet Cut */}
                      <div className="p-2 flex flex-col justify-between gap-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-600">
                          <span className="font-semibold text-slate-800">2. Chapa sin plegar</span>
                          <span className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                            {fmtUy(geo.flatWidthMm, 1)} mm
                          </span>
                        </div>
                        <svg
                          viewBox="0 0 210 92"
                          className="w-full h-24"
                          aria-label="Desarrollo de la chapa estirada con cada lado y líneas de doblez"
                        >
                          {/* Top protective film indicator bar */}
                          <rect
                            x="12"
                            y="15"
                            width="186"
                            height="5"
                            rx="2"
                            fill={spec.visibleFace === 'A' ? '#1D4ED8' : '#EA580C'}
                          />
                          <text
                            x="105"
                            y="10"
                            textAnchor="middle"
                            fontSize="7.5"
                            fontWeight="700"
                            fill={spec.visibleFace === 'A' ? '#1D4ED8' : '#C2410C'}
                            fontFamily="Public Sans, sans-serif"
                          >
                            Cara {spec.visibleFace} protegida arriba
                          </text>

                          {/* Unfolded strip */}
                          <rect
                            x="12"
                            y="20"
                            width="186"
                            height="38"
                            rx="2"
                            fill={selectedMaterial?.colorHex || '#CBD5E1'}
                            fillOpacity="0.45"
                            stroke="#0F172A"
                            strokeWidth="1.2"
                          />

                          {(() => {
                            let accMm = 0;
                            const totalW = Math.max(1, geo.flatWidthMm);
                            return geo.segments.map((seg, i) => {
                              const x0 = 12 + (accMm / totalW) * 186;
                              const wSeg = (seg.tangentLengthMm / totalW) * 186;
                              accMm += seg.tangentLengthMm;
                              const b = geo.bends[i];
                              const bxPos = b ? 12 + (b.flatCenterMm / totalW) * 186 : 0;
                              if (b) accMm += b.bendAllowanceMm;

                              return (
                                <g key={seg.id}>
                                  {wSeg > 22 && (
                                    <text
                                      x={x0 + wSeg / 2}
                                      y="41"
                                      textAnchor="middle"
                                      fontSize="7.5"
                                      fontFamily="IBM Plex Mono, monospace"
                                      fontWeight="700"
                                      fill="#0F172A"
                                    >
                                      {Math.round(seg.inputLengthMm)}
                                    </text>
                                  )}
                                  {b && (
                                    <>
                                      <line
                                        x1={bxPos}
                                        y1="19"
                                        x2={bxPos}
                                        y2="61"
                                        stroke="#B45309"
                                        strokeWidth="1.2"
                                        strokeDasharray="3 2"
                                      />
                                      <text
                                        x={bxPos}
                                        y="69"
                                        textAnchor="middle"
                                        fontSize="6.5"
                                        fontFamily="IBM Plex Mono, monospace"
                                        fontWeight="700"
                                        fill="#B45309"
                                      >
                                        D{i + 1}
                                      </text>
                                    </>
                                  )}
                                </g>
                              );
                            });
                          })()}

                          {/* Total flat cut width dimension */}
                          <line x1="12" y1="78" x2="198" y2="78" stroke="#1D4ED8" strokeWidth="1.2" />
                          <line x1="12" y1="74" x2="12" y2="82" stroke="#1D4ED8" strokeWidth="1.2" />
                          <line x1="198" y1="74" x2="198" y2="82" stroke="#1D4ED8" strokeWidth="1.2" />
                          <text
                            x="105"
                            y="89"
                            textAnchor="middle"
                            fontSize="8"
                            fontWeight="700"
                            fill="#1D4ED8"
                            fontFamily="IBM Plex Mono, monospace"
                          >
                            Total chapa: {fmtUy(geo.flatWidthMm, 1)} × {spec.lengthMm} mm
                          </text>
                        </svg>
                      </div>
                    </div>

                    {/* Plain-Language Verification Formula */}
                    <div className="px-3 py-2 bg-[#F8FAFC] border-t border-slate-200 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-1">
                      <span>
                        Tus lados:{' '}
                        <strong className="font-mono text-[#0B111A]">
                          {spec.segments.map((s) => Math.round(s.lengthMm)).join(' + ')} ={' '}
                          {fmtUy(
                            spec.segments.reduce((sum, s) => sum + s.lengthMm, 0),
                            0
                          )}{' '}
                          mm
                        </strong>
                      </span>
                      <span className="font-mono font-bold text-[#1D4ED8]">
                        Corte real: {fmtUy(geo.flatWidthMm, 1)} mm
                      </span>
                    </div>
                  </div>
                )}

                {/* 2. DESPUÉS: Chapa, Color y Espesor (actualiza el perfil 3D y precio al instante) */}
                <div>
                  <div className="flex items-baseline justify-between mb-1.5">
                    <h2 className="text-xs font-semibold text-slate-900">
                      Chapa, color y espesor
                    </h2>
                    <span className="text-[11px] font-mono text-slate-500">
                      {spec.quantity} {spec.quantity === 1 ? 'pieza' : 'piezas'} · {spec.lengthMm} mm
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {materialQuotes.map((mq) => {
                      const mat = mq.material;
                      const isSel = mat.id === spec.materialSkuId;
                      const metallicSheen =
                        mat.family === 'inoxidable' ||
                        mat.family === 'galvanizado' ||
                        mat.family === 'aluminio'
                          ? `linear-gradient(135deg, ${mat.colorHex} 0%, #FFFFFF 48%, ${mat.faceBHex} 100%)`
                          : `linear-gradient(135deg, ${mat.colorHex} 0%, ${mat.faceBHex} 100%)`;

                      return (
                        <button
                          key={mat.id}
                          type="button"
                          onClick={() =>
                            onChangeSpec(
                              {
                                ...spec,
                                materialSkuId: mat.id,
                                thicknessMm: mat.thicknessMm,
                              },
                              true
                            )
                          }
                          className={`ui-press w-full flex items-center justify-between gap-2.5 p-2.5 rounded-lg border text-left transition-all ${
                            isSel
                              ? 'border-[#0B111A] bg-[#F8FAFC] ring-1 ring-[#0B111A] shadow-xs'
                              : 'border-slate-300/85 bg-white hover:border-slate-400'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-9 h-7 rounded border border-slate-400/70 shadow-inner shrink-0"
                              style={{ background: metallicSheen }}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#0B111A] truncate">
                                {mat.name}
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-600">
                                <span>{mat.thicknessMm.toFixed(2)} mm</span>
                                <span>·</span>
                                <span
                                  className={
                                    mq.stockMm > 0
                                      ? 'text-[#15803D] font-semibold'
                                      : 'text-[#B45309] font-semibold'
                                  }
                                >
                                  {mq.stockMm > 0 ? 'En stock' : 'A pedido'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0 font-mono tabular-nums">
                            <div
                              className={`text-xs font-bold ${
                                isSel ? 'text-[#1D4ED8]' : 'text-[#0B111A]'
                              }`}
                            >
                              {fmtUy(mq.totalAmount, 0)} {mq.currency}
                            </div>
                            {spec.quantity > 1 && (
                              <div className="text-[10px] text-slate-500">
                                {fmtUy(mq.unitAmount, 0)} c/u
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Compact Piece Name */}
                <div className="pt-1 border-t border-slate-200">
                  <label
                    htmlFor="wizard-step3-name"
                    className="block text-[11px] font-semibold text-slate-700 mb-1"
                  >
                    Nombre del plegado
                  </label>
                  <input
                    id="wizard-step3-name"
                    type="text"
                    value={profileName}
                    onChange={(e) => onChangeName(e.target.value)}
                    maxLength={120}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                {fab.status !== 'PASS' && (
                  <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2">
                    {fab.status === 'BLOCK' ? (
                      <ShieldAlert className="w-4 h-4 shrink-0 text-[#B91C1C]" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 text-[#B45309]" />
                    )}
                    <span>{fab.issues[0]?.explanation || fabStatusLabel}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!geo.valid || verifyingServer}
                  onClick={handleSaveAndLoadAnother}
                  className="ui-press w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {verifyingServer ? 'Guardando...' : 'Guardar pieza y cargar otro perfil'}
                </button>
              </div>
            )}

            {/* ==================== STEP 4: FICHA VISUAL DE CONFIRMACIÓN ==================== */}
            {step === 4 && (
              <div className="space-y-3">
                {stepFeedback && (
                  <div
                    className={`p-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                      stepFeedback.type === 'ok'
                        ? 'bg-green-50 border-green-200 text-green-950'
                        : 'bg-red-50 border-red-200 text-red-950'
                    }`}
                  >
                    <span>{stepFeedback.text}</span>
                    <div className="flex items-center gap-1.5">
                      {lastSubmitted && (
                        <button
                          type="button"
                          onClick={() =>
                            generateQuotePdf(tenant, lastSubmitted.quote, activeRole)
                          }
                          className="ui-press inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-300 text-slate-800 font-medium hover:bg-slate-50"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          PDF
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={
                          lastSubmitted?.acceptedOrderCreated ? onGoToPlant : onGoToQuotes
                        }
                        className="ui-press inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1D4ED8] text-white font-semibold hover:bg-[#1E40AF]"
                      >
                        {lastSubmitted?.acceptedOrderCreated
                          ? portalMode === 'client'
                            ? 'Mis Pedidos'
                            : 'Planta'
                          : portalMode === 'client'
                          ? 'Ver Mi Presupuesto'
                          : 'Cotizaciones'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Visual Technical Confirmation Card: Folded Profile + Unfolded Flat Pattern + Color + Boxed Specs */}
                <div className="rounded-lg border border-slate-300/90 bg-white overflow-hidden shadow-xs">
                  <div className="flex items-center justify-between px-3 py-2 bg-[#0B111A] text-white">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em]">
                      Ficha Técnica Certificada
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-300">
                      ISO · CORTE {fmtUy(geo.flatWidthMm, 1)} × {spec.lengthMm} MM
                    </span>
                  </div>
                  {/* Visual Dual-Drawing Strip: Perfil Plegado en su Color + Desarrollo Plano W_flat */}
                  <div className="grid grid-cols-2 divide-x divide-slate-200 bg-[#F8FAFC] border-b border-slate-200">
                    {/* Left: Folded Cross-Section with Material Color */}
                    <div className="p-2.5 flex flex-col items-center justify-between gap-1">
                      <div className="w-full flex items-center justify-between text-[10px] text-slate-500">
                        <span className="font-semibold text-slate-700">Perfil plegado</span>
                        <span
                          className="inline-flex items-center gap-1 font-medium text-slate-700"
                          title={selectedMaterial?.name}
                        >
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-sm border border-slate-400 inline-block"
                            style={{ backgroundColor: selectedMaterial?.colorHex || '#B8C4CE' }}
                          />
                          {selectedMaterial?.thicknessMm.toFixed(2)} mm
                        </span>
                      </div>
                      <TemplateThumbnailSvg
                        spec={spec}
                        strokeColor={selectedMaterial?.colorHex || '#1D4ED8'}
                        className="w-24 h-14"
                      />
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {spec.segments.length} lados · {spec.bends.length} pliegues
                      </span>
                    </div>

                    {/* Right: Visual Unfolded Flat Pattern Strip */}
                    <div className="p-2.5 flex flex-col items-center justify-between gap-1">
                      <div className="w-full flex items-center justify-between text-[10px] text-slate-500">
                        <span className="font-semibold text-slate-700">Desarrollo plano</span>
                        <span className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                          {fmtUy(geo.flatWidthMm, 1)} mm
                        </span>
                      </div>
                      <svg viewBox="0 0 180 56" className="w-full h-14" aria-label="Desarrollo plano del perfil">
                        <rect
                          x="10"
                          y="14"
                          width="160"
                          height="22"
                          rx="2"
                          fill={selectedMaterial?.colorHex || '#CBD5E1'}
                          fillOpacity="0.65"
                          stroke="#0F172A"
                          strokeWidth="1.2"
                        />
                        {geo.bends.map((bend, i) => {
                          const total = Math.max(1, geo.flatWidthMm);
                          const xPos = 10 + (bend.flatCenterMm / total) * 160;
                          return (
                            <g key={bend.id}>
                              <line
                                x1={xPos}
                                y1={12}
                                x2={xPos}
                                y2={38}
                                stroke="#B45309"
                                strokeWidth="1.2"
                                strokeDasharray="3 2"
                              />
                              <text
                                x={xPos}
                                y={10}
                                textAnchor="middle"
                                fontSize="7"
                                fill="#B45309"
                                fontFamily="monospace"
                              >
                                B{i + 1}
                              </text>
                            </g>
                          );
                        })}
                        <line x1="10" y1="45" x2="170" y2="45" stroke="#1D4ED8" strokeWidth="1" />
                        <text
                          x="90"
                          y="53"
                          textAnchor="middle"
                          fontSize="8"
                          fontWeight="700"
                          fill="#1D4ED8"
                          fontFamily="monospace"
                        >
                          W = {fmtUy(geo.flatWidthMm, 1)} mm
                        </text>
                      </svg>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        Largo corte: {spec.lengthMm} mm
                      </span>
                    </div>
                  </div>

                  {/* Boxed Concise Specs Grid ("todos los detalles bien concisos en un cuadradito") */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 divide-x divide-y divide-slate-200 border-b border-slate-200 text-[11px]">
                    <div className="p-2">
                      <div className="text-[10px] text-slate-500">Perfil</div>
                      <div className="font-semibold text-slate-900 truncate" title={profileName}>
                        {profileName}
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="text-[10px] text-slate-500">Chapa y color</div>
                      <div className="font-semibold text-slate-900 truncate flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-sm border border-slate-400 shrink-0"
                          style={{ backgroundColor: selectedMaterial?.colorHex || '#B8C4CE' }}
                        />
                        <span className="truncate">{selectedMaterial?.name}</span>
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="text-[10px] text-slate-500">Espesor</div>
                      <div className="font-mono tabular-nums font-semibold text-slate-900">
                        {spec.thicknessMm.toFixed(2)} mm
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="text-[10px] text-slate-500">Largo × Cantidad</div>
                      <div className="font-mono tabular-nums font-semibold text-slate-900">
                        {spec.lengthMm} mm × {spec.quantity} uds
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="text-[10px] text-slate-500">Acotación · Cara vista</div>
                      <div className="font-semibold text-slate-900">
                        {spec.measurementMode === 'exterior'
                          ? 'Exterior'
                          : spec.measurementMode === 'tangent'
                          ? 'Tangencial'
                          : 'Interior'}{' '}
                        · Cara {spec.visibleFace}
                      </div>
                    </div>
                    <div className="p-2 bg-blue-50/40">
                      <div className="text-[10px] text-slate-500">Total pieza</div>
                      <div className="font-mono tabular-nums font-bold text-[#1D4ED8]">
                        {fmtUy(pricing.totalAmount, 2)} {pricing.currency}
                      </div>
                    </div>
                  </div>

                  {/* Customer Technical Responsibility Acceptance + Confirm Actions */}
                  <div className="p-3 space-y-2.5">
                    {canSeeInternalCost && (
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 flex justify-between">
                        <span className="font-sans">Costo interno ref. ({activeRole})</span>
                        <span>
                          {fmtUy(pricing.internalEstimatedCost, 2)} {pricing.currency}
                        </span>
                      </div>
                    )}

                    <label className="flex items-start gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50/80 cursor-pointer text-[11px] text-slate-700 leading-snug">
                      <input
                        type="checkbox"
                        checked={clientConfirmedSpecs}
                        onChange={(e) => setClientConfirmedSpecs(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-[#1D4ED8]"
                      />
                      <span>
                        Confirmo y acepto las medidas, el desarrollo plano (
                        <strong className="font-mono">{fmtUy(geo.flatWidthMm, 1)} mm</strong>), la
                        chapa, el color y el espesor indicados para este plegado a medida.
                      </span>
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!geo.valid || verifyingServer || !clientConfirmedSpecs}
                        onClick={evaluateAndAddCurrentPiece}
                        className="ui-press flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF] disabled:opacity-40 whitespace-nowrap shadow-xs"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        {verifyingServer
                          ? 'Validando...'
                          : 'Confirmar y sumar al Presupuesto'}
                      </button>
                      <button
                        type="button"
                        disabled={savingDraft || !geo.valid}
                        onClick={() => onSaveDraft(geo.canonicalHash)}
                        className="ui-press inline-flex items-center gap-1 px-2.5 py-2 rounded-md border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                        title="Guardar borrador"
                      >
                        <Save className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Minimized-by-default Project Lines + Checkout */}
                <div className="pt-2 border-t border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-slate-900">
                      Piezas en el presupuesto ({projectLines.length})
                    </h2>
                    <button
                      type="button"
                      onClick={handleLoadAnotherPiece}
                      className="ui-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Otro perfil
                    </button>
                  </div>

                  {projectLines.length === 0 ? (
                    <p className="text-xs text-slate-500 py-3 px-3 rounded-lg border border-dashed border-slate-300 text-center">
                      Presioná <strong>Sumar al proyecto</strong> arriba para incorporar esta pieza al pedido.
                    </p>
                  ) : (
                    <>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                        {projectLines.map((line) => {
                          const isExp = expandedProjectLineId === line.lineId;
                          return (
                            <div key={line.lineId} className="text-xs">
                              <div className="flex items-center justify-between gap-2 px-3 py-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedProjectLineId(isExp ? null : line.lineId)
                                  }
                                  className="flex items-center gap-1.5 min-w-0 text-left flex-1"
                                >
                                  {isExp ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  )}
                                  <span className="font-semibold text-slate-900 truncate">
                                    {line.profileName}
                                  </span>
                                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                                    ×{line.spec.quantity}
                                  </span>
                                </button>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                                    {fmtUy(line.pricing.totalAmount, 0)} {line.pricing.currency}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onRemoveProjectLine(line.lineId)}
                                    aria-label="Quitar pieza del proyecto"
                                    className="p-0.5 text-slate-400 hover:text-[#B91C1C]"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              {isExp && (
                                <div className="px-8 pb-2 text-[11px] font-mono text-slate-600 bg-slate-50/70">
                                  {line.materialName} · Largo {line.spec.lengthMm} mm · W_flat{' '}
                                  {fmtUy(line.flatWidthMm, 1)} mm · {line.fabricabilityStatus}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={projectName}
                          onChange={(e) => setProjectName(e.target.value)}
                          placeholder="Nombre de obra / proyecto"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                        />
                        <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                          {(['retiro', 'envio'] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setCustomer({ ...customer, deliveryMode: mode })}
                              className={`py-1 text-xs font-medium rounded-md ${
                                customer.deliveryMode === mode
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600'
                              }`}
                            >
                              {mode === 'retiro' ? 'Retiro' : 'Envío'}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={submittingQuote}
                          onClick={() => handleFinishProject(false)}
                          className="ui-press flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          {submittingQuote ? 'Procesando...' : 'Emitir cotización'}
                        </button>
                        {canAutoReserveProject && (
                          <button
                            type="button"
                            disabled={submittingQuote}
                            onClick={() => handleFinishProject(true)}
                            className="ui-press flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirmar y reservar
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sticky Step Navigation Footer (Hidden on Step 1 for clean 1-screen launcher) */}
          {step > 1 && (
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-300/80 bg-[#F8FAFC] shrink-0">
              <button
                type="button"
                onClick={() => goToStep((step > 1 ? step - 1 : step) as WizardStep)}
                className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Anterior
              </button>

              <span className="hidden sm:inline text-xs font-mono tabular-nums font-bold text-[#0B111A]">
                {geo.valid
                  ? `${fmtUy(pricing.totalAmount, 0)} ${pricing.currency}`
                  : 'Revisar medidas'}
              </span>

              {step < 4 ? (
                <button
                  type="button"
                  onClick={() => goToStep((step < 4 ? step + 1 : step) as WizardStep)}
                  className="ui-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF] whitespace-nowrap shadow-xs"
                >
                  <span>Siguiente: {WIZARD_STEPS[step].shortLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoToQuotes}
                  className="ui-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#0B111A] text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap shadow-xs"
                >
                  {portalMode === 'client' ? 'Ir a Mi Presupuesto' : 'Ver cotizaciones'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </section>

        {/* RIGHT / FOREGROUND VISUALIZER: Dominant Live 2D (Step 2) / 3D (Step 3) / Flat / Nesting */}
        <aside
          className={`${
            step === 1
              ? 'hidden lg:flex lg:col-span-7'
              : step === 2
              ? 'order-1 lg:order-2 flex lg:col-span-8 min-h-[430px] sm:min-h-[480px] md:min-h-[540px]'
              : step === 3
              ? 'order-1 lg:order-2 flex lg:col-span-7 min-h-[300px] sm:min-h-[340px]'
              : 'order-2 flex lg:col-span-7 min-h-[340px]'
          } flex-col lg:min-h-0 machined-panel rounded-lg overflow-hidden`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-800 bg-[#121924] text-slate-200 shrink-0">
            <div className="inline-flex items-center gap-1 p-0.5 bg-white/6 rounded border border-white/10">
              {(
                [
                  ['2d', 'Visor 2D Interactivo', '2D'],
                  ['3d', '3D Real', '3D'],
                  ['flat', 'Desarrollo', 'Desarrollo'],
                  ['nesting', 'Bobina', 'Bobina'],
                ] as [PreviewTab, string, string][]
              ).map(([tabId, label, shortLabel]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setPreviewTab(tabId)}
                  className={`ui-press px-2.5 sm:px-3 py-1 rounded-xs text-xs font-medium whitespace-nowrap ${
                    previewTab === tabId
                      ? 'bg-white text-[#0B111A] shadow-xs font-bold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">{shortLabel}</span>
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            <div className="text-xs font-mono tabular-nums text-slate-300">
              {spec.segments.length} lados · {spec.bends.length} pliegues ·{' '}
              <span className="text-white font-semibold">
                {geo.estimatedWeightKg !== null ? `${fmtUy(geo.estimatedWeightKg, 1)} kg` : '—'}
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-[350px] sm:min-h-[360px] lg:min-h-0 bg-[#171C23]">
            {previewTab === '2d' && (
              <CadSection2DEditor
                spec={spec}
                geo={geo}
                materialColorHex={selectedMaterial?.colorHex || '#B8C4CE'}
                profileName={profileName}
                selectedSegmentIdx={selectedSegIdx}
                selectedBendIdx={selectedBendIdx}
                onSelectSegment={(idx) => {
                  setSelectedSegIdx(idx);
                  if (idx !== null && step === 1) setStep(2);
                }}
                onSelectBend={(idx) => {
                  setSelectedBendIdx(idx);
                  if (idx !== null && step === 1) setStep(2);
                }}
                onAddSegmentByPoint={(len, deg) => {
                  addSegment(len, deg);
                  if (step === 1) setStep(2);
                }}
                onUpdateSpec={onChangeSpec}
                onPushUndo={onPushUndo}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={onUndo}
                onRedo={onRedo}
                onRemoveLast={removeLastSegment}
                onApproveAndNext={step <= 2 ? () => goToStep(3) : undefined}
              />
            )}
            {previewTab === '3d' && (
              <div
                className={`w-full h-full ${
                  step === 1 && launchingTemplateId !== null
                    ? 'visualizer-launch-zoom'
                    : step === 3
                    ? 'step3-arrive-right'
                    : ''
                }`}
              >
                <Profile3DViewer
                  spec={step === 1 ? step1PreviewSpec : spec}
                  geo={step === 1 ? step1PreviewGeo : geo}
                  material={selectedMaterial}
                  xrayDefault={step === 1}
                  autoRotateDefault={
                    step === 3 || (step === 1 && launchingTemplateId !== null)
                  }
                />
              </div>
            )}
            {previewTab === 'flat' && <FlatPatternView spec={spec} geo={geo} />}
            {previewTab === 'nesting' && <CoilNestingView cutPlan={cutPlan} />}
          </div>

          {/* Machined Obsidian Live Telemetry Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-white/10 border-t border-slate-800 bg-[#0B111A] text-white text-xs shrink-0">
            <div className="px-3.5 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Desarrollo chapa
              </div>
              <div className="font-mono tabular-nums font-bold text-white mt-0.5">
                {fmtUy(geo.flatWidthMm, 1)} mm
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Chapa ({selectedMaterial?.thicknessMm} mm)
              </div>
              <div className="font-semibold text-white truncate mt-0.5">
                {selectedMaterial?.name.split(' (')[0]}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Planta
              </div>
              <div
                className={`font-semibold truncate mt-0.5 ${
                  fab.status === 'PASS'
                    ? 'text-emerald-400'
                    : fab.status === 'REVIEW'
                    ? 'text-amber-300'
                    : 'text-rose-400'
                }`}
              >
                {fabStatusLabel}
              </div>
            </div>
            <div className="px-3.5 py-2.5 bg-white/4">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Precio venta ({pricing.currency})
              </div>
              <div className="font-mono tabular-nums font-bold text-[#60A5FA] text-sm mt-0.5">
                {fmtUy(pricing.totalAmount, 2)}
              </div>
            </div>
          </div>
        </aside>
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
          setSelectedSegIdx(null);
          setSelectedBendIdx(null);
          goToStep(2);
        }}
      />
    </div>
  );
};
