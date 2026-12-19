import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Building2,
  Check,
  ChevronDown,
  Clock,
  Factory,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  ShoppingBag,
  Store,
  Wrench,
} from 'lucide-react';
import {
  BRAND_CONFIGS,
  loadSavedBrandEdition,
  saveBrandEdition,
  type BrandEdition,
} from './domain/brand';
import { evaluateFabricability } from './domain/fabrication';
import { solveProfileGeometry } from './domain/geometry';
import { calculateProfilePrice, computeCutPlan, roundMoney2 } from './domain/nestingAndPricing';
import { PROFILE_TEMPLATES } from './domain/templates';
import type {
  AuditEventRecord,
  CustomerCheckoutInfo,
  ProfileSpec,
  QuoteLineSnapshot,
  QuoteRecord,
  RoleType,
  SalesOrder,
  StockLot,
  StockMovement,
  TenantConfig,
} from './domain/types';
import { BookingAndQuotesView } from './components/BookingAndQuotesView';
import { ClientBudgetView } from './components/ClientBudgetView';
import { ClientOrdersView } from './components/ClientOrdersView';
import { DesignStudioView } from './components/DesignStudioView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InventoryAndConfigView } from './components/InventoryAndConfigView';
import { LurgiaCopilot } from './components/LurgiaCopilot';
import { PlantProductionView } from './components/PlantProductionView';
import { ProjectWizardView } from './components/ProjectWizardView';
import { SteampunkBandoneonRadio } from './components/SteampunkBandoneonRadio';
import { auth, signInWithGoogle, signOutUser, testConnection } from './services/firebase';
import {
  acceptQuoteAtomically,
  adjustStockLot,
  createQuoteSnapshot,
  ensureUserProfile,
  issueQuote,
  listUserTenants,
  loadTenantWorkspaceData,
  planOrderOperations,
  publishTenantConfig,
  recordOrderDelivery,
  recordQualityInspection,
  releaseOrderTechnically,
  saveProfileRecord,
  seedDemoTenantsForUser,
  supersedeOrder,
  updateActiveTenantPreference,
  updateBendExecution,
  updateCutExecution,
} from './services/firestoreRepo';

type PortalView = 'client' | 'manufacturer';
type ClientNavTab = 'configure' | 'budget' | 'orders';
type ManufacturerNavTab = 'design' | 'quotes' | 'plant' | 'config';

const STAFF_ROLE_LABELS: Record<Exclude<RoleType, 'client'>, string> = {
  tenant_admin: 'Admin de Empresa',
  sales: 'Ventas',
  technician: 'Oficina Técnica',
  planner: 'Planificador',
  cutter: 'Operario Corte',
  bender: 'Operario Plegado',
  qa_dispatch: 'Calidad y Despacho',
};

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [tenants, setTenants] = useState<TenantConfig[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);

  // Brand Identity Edition Switcher: preserves original 'bmc' + new 'galpones-del-este'
  const [brandEdition, setBrandEdition] = useState<BrandEdition>(() => loadSavedBrandEdition());
  const brand = BRAND_CONFIGS[brandEdition];
  const isGalpones = brandEdition === 'galpones-del-este';

  useEffect(() => {
    document.documentElement.setAttribute('data-brand', brandEdition);
    document.title = BRAND_CONFIGS[brandEdition].documentTitle;
    saveBrandEdition(brandEdition);
  }, [brandEdition]);

  // Separated Portal Architecture: Default to Customer View ('client') with instant linked switch to Manufacturer View ('manufacturer')
  const [portalView, setPortalView] = useState<PortalView>('client');
  const [clientNav, setClientNav] = useState<ClientNavTab>('configure');
  const [manufacturerNav, setManufacturerNav] = useState<ManufacturerNavTab>('quotes');
  const [staffRole, setStaffRole] = useState<Exclude<RoleType, 'client'>>('tenant_admin');
  const [studioMode, setStudioMode] = useState<'wizard' | 'expert'>('expert');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);

  // Tenant-scoped persisted collections shared & interlinked across portals
  const [stockLots, setStockLots] = useState<StockLot[]>([]);
  const [quotes, setQuotes] = useState<QuoteRecord[]>([]);
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);

  // Active editor state + local Undo/Redo stack
  const defaultTemplate = PROFILE_TEMPLATES[0];
  const [profileId, setProfileId] = useState<string | undefined>(undefined);
  const [profileRevision, setProfileRevision] = useState<number>(1);
  const [profileName, setProfileName] = useState<string>(defaultTemplate.name);
  const [templateId, setTemplateId] = useState<string>(defaultTemplate.id);
  const [spec, setSpec] = useState<ProfileSpec>(defaultTemplate.spec);
  const [undoStack, setUndoStack] = useState<ProfileSpec[]>([]);
  const [redoStack, setRedoStack] = useState<ProfileSpec[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Shared Project Budget lines (interlinked between Configurator, Client Budget, and Manufacturer Quotes)
  const [projectLines, setProjectLines] = useState<QuoteLineSnapshot[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [wizardStepMirror, setWizardStepMirror] = useState<1 | 2 | 3 | 4>(1);
  const [previewTabMirror, setPreviewTabMirror] = useState<'2d' | '3d' | 'flat' | 'nesting'>('3d');
  const [cadBenchMirror, setCadBenchMirror] = useState<'sidebar' | 'bench'>(() => {
    try {
      return window.localStorage.getItem('bmc_cad_view_mode') === 'bench' ? 'bench' : 'sidebar';
    } catch {
      return 'sidebar';
    }
  });

  useEffect(() => {
    const onWiz = (ev: Event) => {
      const d = (ev as CustomEvent<{ step?: 1 | 2 | 3 | 4; previewTab?: '2d' | '3d' | 'flat' | 'nesting' }>).detail;
      if (d?.step) setWizardStepMirror(d.step);
      if (d?.previewTab) setPreviewTabMirror(d.previewTab);
    };
    const onCad = (ev: Event) => {
      const d = (ev as CustomEvent<{ mode?: 'sidebar' | 'bench' }>).detail;
      if (d?.mode) setCadBenchMirror(d.mode);
    };
    window.addEventListener('lurgia:wizard-state', onWiz);
    window.addEventListener('lurgia:cad-mode-changed', onCad);
    return () => {
      window.removeEventListener('lurgia:wizard-state', onWiz);
      window.removeEventListener('lurgia:cad-mode-changed', onCad);
    };
  }, []);

  const effectiveRole: RoleType = portalView === 'client' ? 'client' : staffRole;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 4500);
  };

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadTenantsForUser = useCallback(async (u: User) => {
    setLoadingWorkspace(true);
    try {
      const profile = await ensureUserProfile(u);
      const userTenants = await listUserTenants(u);
      setTenants(userTenants);
      if (userTenants.length > 0) {
        const preferred =
          userTenants.find((t) => t.id === profile.activeTenantId)?.id ?? userTenants[0].id;
        setActiveTenantId(preferred);
      } else {
        setActiveTenantId(null);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error cargando empresas.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && user) {
      loadTenantsForUser(user);
    } else if (authReady && !user) {
      setTenants([]);
      setActiveTenantId(null);
    }
  }, [authReady, user, loadTenantsForUser]);

  const refreshActiveTenantData = useCallback(
    async (tenantId: string, includeStaffLogs = portalView === 'manufacturer') => {
      setLoadingWorkspace(true);
      try {
        const data = await loadTenantWorkspaceData(tenantId, includeStaffLogs);
        setStockLots(data.stockLots);
        setQuotes(data.quotes);
        setOrders(data.orders);
        setAuditEvents(data.auditEvents);
        setStockMovements(data.stockMovements);
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [portalView]
  );

  useEffect(() => {
    if (activeTenantId && user) {
      refreshActiveTenantData(activeTenantId, portalView === 'manufacturer');
      setProjectLines([]);
    }
  }, [activeTenantId, user, refreshActiveTenantData]);

  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? null;

  const handleSwitchPortal = (nextPortal: PortalView) => {
    setMobileNavOpen(false);
    setPortalView(nextPortal);
    if (activeTenant) {
      refreshActiveTenantData(activeTenant.id, nextPortal === 'manufacturer');
    }
  };

  const handleSpecChange = (next: ProfileSpec, pushUndo = true) => {
    if (pushUndo) {
      setUndoStack((prev) => [...prev.slice(-24), spec]);
      setRedoStack([]);
    }
    setSpec(next);
  };

  const handlePushUndo = () => {
    setUndoStack((prev) => [...prev.slice(-24), spec]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, spec]);
    setSpec(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, spec]);
    setSpec(next);
  };

  const handleSeedDemo = async () => {
    if (!user) return;
    setSeedingDemo(true);
    setAuthError(null);
    try {
      const seeded = await seedDemoTenantsForUser(user);
      setTenants(seeded);
      setActiveTenantId(seeded[0].id);
      showToast('Entorno DEMO inicializado con Metalúrgica Norte y Aceros del Sur.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error inicializando datos DEMO.');
    } finally {
      setSeedingDemo(false);
    }
  };

  // Recomputes geometry, nesting, and decimal pricing when customer updates quantity directly inside ClientBudgetView
  const handleUpdateProjectLineQuantity = (lineId: string, nextQuantity: number) => {
    if (!activeTenant) return;
    const safeQty = Math.max(1, Math.min(10000, Math.round(nextQuantity)));
    setProjectLines((prev) =>
      prev.map((line) => {
        if (line.lineId !== lineId) return line;
        const nextSpec: ProfileSpec = { ...line.spec, quantity: safeQty };
        const mat = activeTenant.materials.find((m) => m.id === nextSpec.materialSkuId);
        const stockAvailableMm = stockLots
          .filter((l) => l.skuId === nextSpec.materialSkuId && l.status !== 'QUARANTINE')
          .reduce((acc, l) => acc + l.availableLengthMm, 0);
        const geo = solveProfileGeometry(nextSpec, mat, activeTenant.calibrations);
        const fab = evaluateFabricability(nextSpec, geo, activeTenant, mat);
        const cutPlan = computeCutPlan(line.profileName, nextSpec, geo, activeTenant.nestingPolicy);
        const pricing = calculateProfilePrice(
          nextSpec,
          geo,
          cutPlan,
          fab,
          activeTenant.tariff,
          mat,
          stockAvailableMm
        );
        return {
          ...line,
          spec: nextSpec,
          netAreaTotalM2: geo.netAreaTotalM2,
          fabricabilityStatus: fab.status,
          cutPlan,
          pricing,
        };
      })
    );
  };

  const handleDuplicateProjectLine = (line: QuoteLineSnapshot) => {
    const clone: QuoteLineSnapshot = {
      ...line,
      lineId: `ln-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      profileName: `${line.profileName} (Copia)`,
      spec: { ...line.spec },
    };
    setProjectLines((prev) => [...prev, clone]);
    showToast(`"${line.profileName}" duplicado en el presupuesto.`);
  };

  const handleSubmitProjectQuote = async (
    projName: string,
    customerInfo: CustomerCheckoutInfo,
    autoAccept = false
  ): Promise<{ quote: QuoteRecord; acceptedOrderCreated: boolean }> => {
    if (!activeTenant || !user) {
      throw new Error('Seleccioná una planta e iniciá sesión antes de cotizar.');
    }
    if (projectLines.length === 0) {
      throw new Error('Agregá al menos una pieza al presupuesto.');
    }
    const hasReviewOrBlock = projectLines.some(
      (l) => !l.pricing.isFirmPrice || l.fabricabilityStatus !== 'PASS'
    );
    const totals = {
      netAreaM2: projectLines.reduce((s, l) => s + l.netAreaTotalM2, 0),
      grossAreaM2: projectLines.reduce((s, l) => s + l.cutPlan.grossAreaM2, 0),
      billedCuts: projectLines.reduce((s, l) => s + l.pricing.billedCuts, 0),
      billedBends: projectLines.reduce((s, l) => s + l.pricing.billedBends, 0),
      subtotalExTax: roundMoney2(
        projectLines.reduce((s, l) => s + l.pricing.subtotalExTax, 0)
      ),
      taxAmount: roundMoney2(projectLines.reduce((s, l) => s + l.pricing.taxAmount, 0)),
      totalAmount: roundMoney2(projectLines.reduce((s, l) => s + l.pricing.totalAmount, 0)),
    };

    const validUntil = new Date(
      Date.now() + activeTenant.tariff.validityDays * 86400_000
    )
      .toISOString()
      .slice(0, 10);

    const quoteNum = `COT-${new Date().getFullYear()}-${String(
      Math.floor(1000 + Math.random() * 9000)
    )}`;

    const createdQuote = await createQuoteSnapshot(activeTenant, user, effectiveRole, {
      quoteNumber: quoteNum,
      revision: 1,
      status: hasReviewOrBlock ? 'REVIEW_REQUIRED' : 'ISSUED',
      projectName: projName,
      customer: customerInfo,
      currency: activeTenant.currency,
      billingAreaPolicy: activeTenant.tariff.billingAreaPolicy,
      isFirmPrice: !hasReviewOrBlock,
      validUntil,
      lines: projectLines,
      totals,
      configVersion: activeTenant.configVersion,
    });

    let acceptedOrderCreated = false;
    if (autoAccept && !hasReviewOrBlock) {
      const skuId = createdQuote.lines[0]?.spec.materialSkuId;
      const candidateLot = stockLots.find(
        (l) => l.skuId === skuId && l.availableLengthMm > 0
      );
      await acceptQuoteAtomically(
        activeTenant.id,
        user,
        effectiveRole,
        createdQuote.id,
        `idem-${createdQuote.id}-r${createdQuote.revision}`,
        candidateLot?.id
      );
      acceptedOrderCreated = true;
    }

    setProjectLines([]);
    await refreshActiveTenantData(activeTenant.id, portalView === 'manufacturer');
    return { quote: createdQuote, acceptedOrderCreated };
  };

  // Auth Loading Gate
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-sm text-slate-600">
        Conectando con Firebase Auth...
      </div>
    );
  }

  const renderBrandLockup = (size: 'sm' | 'md' = 'md', onDark = false) =>
    isGalpones ? (
      <span
        className={`inline-flex items-center gap-2 shrink-0 ${
          onDark ? 'bg-white/95 rounded px-2 py-0.5 shadow-xs' : ''
        }`}
      >
        <img
          src={brand.logoFullUrl}
          alt="Galpones del Este"
          className={`${
            size === 'md' ? 'h-8 sm:h-9' : 'h-6 sm:h-7'
          } w-auto object-contain select-none`}
        />
      </span>
    ) : (
      <span className="inline-flex items-center gap-2 whitespace-nowrap shrink-0">
        <span
          className={`inline-block w-1.5 h-5 rounded-xs ${
            onDark ? 'bg-[#3B82F6]' : 'bg-[#1D4ED8]'
          }`}
          aria-hidden="true"
        />
        <span
          className={`text-sm sm:text-base font-bold tracking-tight ${
            onDark ? 'text-white' : 'text-[#0B111A]'
          }`}
        >
          BMC Plegados
        </span>
      </span>
    );

  const renderBrandSwitcher = (onDark = false) => (
    <div
      className={`inline-flex items-center p-0.5 rounded-md border ${
        onDark
          ? 'bg-white/5 border-white/15'
          : 'bg-white border-slate-300 shadow-2xs'
      }`}
      role="group"
      aria-label="Seleccionar versión de identidad"
    >
      <button
        type="button"
        onClick={() => setBrandEdition('bmc')}
        className={`ui-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
          brandEdition === 'bmc'
            ? 'bg-[#1D4ED8] text-white'
            : onDark
            ? 'text-slate-300 hover:text-white'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        BMC Actual
      </button>
      <button
        type="button"
        onClick={() => setBrandEdition('galpones-del-este')}
        className={`ui-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
          brandEdition === 'galpones-del-este'
            ? 'bg-[#EA7619] text-white'
            : onDark
            ? 'text-slate-300 hover:text-white'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <img
          src={BRAND_CONFIGS['galpones-del-este'].logoMarkUrl}
          alt=""
          aria-hidden="true"
          className="w-3.5 h-3.5 object-contain rounded-xs bg-white/95 p-0.5"
        />
        Galpones del Este
      </button>
    </div>
  );

  // Unauthenticated Sign-In Screen
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col bg-[#EAEEF3]">
        {isGalpones && <div className="h-1 w-full galpones-brand-bar shrink-0" />}
        <header className="flex flex-wrap items-center justify-between gap-4 px-4 sm:px-6 py-3 bg-[#0B111A] text-white border-b border-white/10">
          {renderBrandLockup('md', true)}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
            <span>Configurador Visual</span>
            <span>Presupuestos al Instante</span>
            <span>Seguimiento en Planta</span>
          </nav>
          <div className="flex items-center gap-2.5 shrink-0">
            {renderBrandSwitcher(true)}
            <button
              type="button"
              onClick={async () => {
                setAuthError(null);
                try {
                  await signInWithGoogle();
                } catch (err) {
                  setAuthError(err instanceof Error ? err.message : 'Inicio de sesión cancelado.');
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF] whitespace-nowrap shrink-0 shadow-sm"
            >
              <LogIn className="w-3.5 h-3.5" />
              Ingresar con Google
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            <div className="md:col-span-7 space-y-4">
              {isGalpones ? (
                <div className="space-y-2.5">
                  <img
                    src={brand.logoFullUrl}
                    alt="Galpones del Este"
                    className="h-12 sm:h-14 w-auto object-contain"
                  />
                  <div className="inline-flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.14em] uppercase text-[#0B1F3A]">
                    <span className="w-7 h-0.5 bg-[#EA7619] rounded-full" />
                    <span>{brand.tagline}</span>
                    <span className="w-7 h-0.5 bg-[#EA7619] rounded-full" />
                  </div>
                </div>
              ) : (
                <p className="text-xs font-mono font-semibold uppercase tracking-[0.12em] text-[#1D4ED8]">
                  {brand.tagline}
                </p>
              )}
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#0B111A]">
                Diseñá tus plegados, compará chapas y presupuestá al instante
              </h1>
              <p className="text-sm text-slate-700 leading-relaxed">
                Armá tus perfiles en el visor interactivo 2D y 3D, compará precios en tiempo real entre Alucín, Negro y Galvanizado, emití tu presupuesto formal y seguí la fabricación en planta sin redibujar nada.
              </p>
              {authError && (
                <p className="text-xs text-[#B91C1C] bg-red-50 border border-red-200 rounded p-2.5">
                  {authError}
                </p>
              )}
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    setAuthError(null);
                    try {
                      await signInWithGoogle();
                    } catch (err) {
                      setAuthError(
                        err instanceof Error ? err.message : 'No se pudo iniciar sesión.'
                      );
                    }
                  }}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-md bg-[#0B111A] text-white text-sm font-semibold hover:bg-slate-800 shadow-md"
                >
                  <LogIn className="w-4 h-4" />
                  Ingresar con Google
                </button>
              </div>
            </div>

            <div className="md:col-span-5 machined-panel rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-bold text-[#0B111A] border-b border-slate-200 pb-2">
                Dos portales intervinculados
              </h2>
              <ul className="space-y-2.5 text-slate-700">
                <li>01. Vista Cliente: configurador guiado, presupuesto interactivo y seguimiento de pedidos.</li>
                <li>02. Vista Fabricante: estudio técnico 2D/3D, emisión de cotizaciones y terminal de planta.</li>
                <li>03. Motor compartido: desarrollo plano con factor K y reserva exacta de bobinas.</li>
              </ul>
              {isGalpones && brand.hoursLabel && (
                <div className="pt-3 mt-2 border-t border-slate-200 flex items-start gap-2.5">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-[#0B1F3A] text-white shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                  </span>
                  <div className="leading-snug">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[#0B1F3A]">
                      Horario de atención
                    </div>
                    <div className="text-xs font-semibold text-[#D4630B] mt-0.5">
                      {brand.hoursLabel}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Authenticated Onboarding Gate
  if (!loadingWorkspace && tenants.length === 0) {
    return (
      <div className="min-h-screen flex flex-col bg-[#EAEEF3]">
        {isGalpones && <div className="h-1 w-full galpones-brand-bar shrink-0" />}
        <header className="flex flex-wrap items-center justify-between gap-4 px-6 py-3 bg-[#0B111A] text-white border-b border-white/10">
          {renderBrandLockup('sm', true)}
          <div className="flex items-center gap-3">
            {renderBrandSwitcher(true)}
            <div className="hidden sm:block text-xs text-slate-300">{user.email}</div>
            <button
              type="button"
              onClick={signOutUser}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/20 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Salir
            </button>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-xl w-full machined-panel rounded-lg p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#1D4ED8]">
              <Factory className="w-5 h-5" />
              <span className="text-xs font-semibold">Onboarding de Entorno Multi-Tenant</span>
            </div>
            <h1 className="text-xl font-bold text-[#0B111A]">
              Inicializá tus dos plantas DEMO en Firestore
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Se crearán dos metalúrgicas completamente aisladas bajo tu cuenta para probar la Vista Cliente y la Vista Fabricante de punta a punta:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 border border-slate-300 rounded-md bg-slate-50">
                <p className="font-semibold text-slate-900">Metalúrgica Norte</p>
                <p className="text-slate-600 mt-1">
                  Bobina 1220 mm · Plegadora 2440 mm · UYU 1.200/m² (área neta).
                </p>
              </div>
              <div className="p-3 border border-slate-300 rounded-md bg-slate-50">
                <p className="font-semibold text-slate-900">Aceros del Sur</p>
                <p className="text-slate-600 mt-1">
                  Bobina 1500 mm · Plegadora 3000 mm · UYU 1.450/m² (área bruta).
                </p>
              </div>
            </div>
            {authError && (
              <p className="text-xs text-[#B91C1C] bg-red-50 border border-red-200 rounded p-2.5">
                {authError}
              </p>
            )}
            <button
              type="button"
              disabled={seedingDemo}
              onClick={handleSeedDemo}
              className="w-full py-2.5 rounded-md bg-[#0B111A] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              {seedingDemo ? 'Creando plantas DEMO en Firestore...' : 'Inicializar 2 Plantas DEMO'}
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#EAEEF3]">
      {isGalpones && <div className="h-1 w-full galpones-brand-bar shrink-0" />}
      {/* Flagship Machined Obsidian Top Bar (Strict 3-Zone Contract) */}
      <header className="bg-[#0B111A] text-white border-b border-white/10 px-3 sm:px-6 py-2 flex items-center justify-between gap-3 sm:gap-6 relative z-30 shadow-sm">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setMobileNavOpen(false);
            if (portalView === 'client') setClientNav('configure');
            else setManufacturerNav('design');
          }}
          className="inline-flex items-center gap-2 shrink-0"
          title={brand.tagline}
        >
          {renderBrandLockup('sm', true)}
        </a>

        {/* Compact Dropdown Menu (< lg) */}
        {(() => {
          const clientItems: [ClientNavTab, string][] = [
            ['configure', 'Configurar Plegado'],
            [
              'budget',
              `Mi Presupuesto (${
                projectLines.length + quotes.filter((q) => q.status === 'ISSUED').length
              })`,
            ],
            ['orders', `Mis Pedidos (${orders.length})`],
          ];
          const mfgItems: [ManufacturerNavTab, string][] = [
            ['design', 'Estudio Técnico'],
            ['quotes', `Cotizaciones (${quotes.length})`],
            ['plant', `Planta (${orders.length})`],
            ['config', 'Inventario y Config'],
          ];
          const currentLabel =
            portalView === 'client'
              ? clientItems.find(([id]) => id === clientNav)?.[1] ?? 'Menú'
              : mfgItems.find(([id]) => id === manufacturerNav)?.[1] ?? 'Menú';

          return (
            <>
              <div className="lg:hidden relative min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen((o) => !o)}
                  aria-expanded={mobileNavOpen}
                  aria-haspopup="menu"
                  className="ui-press inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-white/15 bg-white/8 hover:bg-white/12 text-xs font-semibold text-white whitespace-nowrap max-w-full"
                >
                  <Menu className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
                  <span className="max-w-[96px] sm:max-w-[160px] truncate">{currentLabel}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-300 shrink-0 transition-transform ${
                      mobileNavOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {mobileNavOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setMobileNavOpen(false)}
                    />
                    <div
                      role="menu"
                      className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-50 w-56 bg-[#0F172A] text-white border border-white/15 rounded-lg shadow-2xl py-1.5 text-xs"
                    >
                      {portalView === 'client'
                        ? clientItems.map(([id, label]) => {
                            const active = clientNav === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setClientNav(id);
                                  setMobileNavOpen(false);
                                }}
                                className={`w-full flex items-center justify-between px-3.5 py-2 text-left transition-colors ${
                                  active
                                    ? 'bg-white/10 text-white font-semibold'
                                    : 'text-slate-300 hover:bg-white/5'
                                }`}
                              >
                                <span>{label}</span>
                                {active && <Check className="w-3.5 h-3.5 text-[#60A5FA]" />}
                              </button>
                            );
                          })
                        : mfgItems.map(([id, label]) => {
                            const active = manufacturerNav === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setManufacturerNav(id);
                                  setMobileNavOpen(false);
                                }}
                                className={`w-full flex items-center justify-between px-3.5 py-2 text-left transition-colors ${
                                  active
                                    ? 'bg-white/10 text-white font-semibold'
                                    : 'text-slate-300 hover:bg-white/5'
                                }`}
                              >
                                <span>{label}</span>
                                {active && <Check className="w-3.5 h-3.5 text-[#60A5FA]" />}
                              </button>
                            );
                          })}
                    </div>
                  </>
                )}
              </div>

              {/* Desktop Horizontal Tabs (lg+) */}
              {portalView === 'client' ? (
                <nav className="hidden lg:flex items-center gap-8 text-sm font-medium text-slate-300">
                  {clientItems.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setClientNav(id)}
                      className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                        clientNav === id
                          ? 'border-[#3B82F6] text-white font-semibold'
                          : 'border-transparent hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
              ) : (
                <nav className="hidden lg:flex items-center gap-8 text-sm font-medium text-slate-300">
                  {mfgItems.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setManufacturerNav(id)}
                      className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                        manufacturerNav === id
                          ? 'border-[#3B82F6] text-white font-semibold'
                          : 'border-transparent hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
              )}
            </>
          );
        })()}

        <div className="flex items-center gap-2 shrink-0">
          {portalView === 'client' ? (
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                setClientNav('budget');
              }}
              title="Abrir Mi Presupuesto"
              className="ui-press inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 rounded-md bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF] whitespace-nowrap shrink-0 shadow-xs"
            >
              <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
              <span>
                <span className="hidden sm:inline">Presupuesto: </span>
                <span className="font-mono tabular-nums">{projectLines.length}</span>
              </span>
              {projectLines.length > 0 && activeTenant && (
                <>
                  <span className="opacity-60">·</span>
                  <span className="font-mono tabular-nums">
                    {new Intl.NumberFormat('es-UY', { maximumFractionDigits: 0 }).format(
                      roundMoney2(projectLines.reduce((s, l) => s + l.pricing.totalAmount, 0))
                    )}{' '}
                    {activeTenant.currency}
                  </span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={signOutUser}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/20 text-xs font-medium text-slate-200 hover:bg-white/10 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Salir
            </button>
          )}
        </div>
      </header>

      {/* Machined Gunmetal Contextual Bar */}
      {activeTenant && (
        <div className="bg-[#151D28] text-slate-200 border-b border-slate-800 px-4 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Interlinked Portal Segmented Switcher */}
            <div className="inline-flex items-center p-0.5 bg-white/6 rounded-md border border-white/12">
              <button
                type="button"
                onClick={() => handleSwitchPortal('client')}
                className={`ui-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                  portalView === 'client'
                    ? 'bg-[#1D4ED8] text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Store className="w-3.5 h-3.5" />
                Vista Cliente
              </button>
              <button
                type="button"
                onClick={() => handleSwitchPortal('manufacturer')}
                className={`ui-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold whitespace-nowrap ${
                  portalView === 'manufacturer'
                    ? 'bg-white text-[#0B111A] shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                Vista Fabricante
              </button>
            </div>

            {/* Brand Identity Switcher: BMC Actual <-> Galpones del Este */}
            {renderBrandSwitcher(true)}

            {portalView === 'manufacturer' && (
              <>
                <label className="inline-flex items-center gap-1.5 text-slate-300">
                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-medium">Empresa:</span>
                  <select
                    value={activeTenant.id}
                    onChange={(e) => {
                      setActiveTenantId(e.target.value);
                      if (user) updateActiveTenantPreference(user.uid, e.target.value);
                    }}
                    className="rounded border border-white/15 bg-[#0B111A] px-2 py-1 text-xs font-medium text-white"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="font-medium">Rol planta:</span>
                  <select
                    value={staffRole}
                    onChange={(e) =>
                      setStaffRole(e.target.value as Exclude<RoleType, 'client'>)
                    }
                    className="rounded border border-white/15 bg-[#0B111A] px-2 py-1 text-xs font-medium text-white"
                  >
                    {(Object.keys(STAFF_ROLE_LABELS) as Exclude<RoleType, 'client'>[]).map((r) => (
                      <option key={r} value={r}>
                        {STAFF_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => refreshActiveTenantData(activeTenant.id, true)}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                  title="Actualizar datos desde Firestore"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`} />
                  Sincronizar
                </button>
              </>
            )}
          </div>

          {portalView === 'manufacturer' ? (
            <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
              <span className="text-amber-300/90 font-medium">
                ENTORNO DEMO · Bobina {activeTenant.nestingPolicy.coilNominalWidthMm} mm
              </span>
            </div>
          ) : (
            isGalpones &&
            brand.hoursLabel && (
              <div className="hidden xl:inline-flex items-center gap-2 text-[11px] text-slate-200">
                <span className="font-semibold uppercase tracking-wider text-[10px] text-[#FDBA74]">
                  {brand.tagline}
                </span>
                <span className="text-white/25">·</span>
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <Clock className="w-3 h-3 text-[#EA7619]" />
                  {brand.hoursLabel}
                </span>
              </div>
            )
          )}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 right-4 z-50 bg-[#0B111A] border border-white/15 text-white text-xs px-4 py-2.5 rounded-md shadow-xl max-w-sm">
          {toast}
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-5 py-3">
        {!activeTenant ? (
          <div className="py-12 text-center text-sm text-slate-600">
            Cargando entorno de planta...
          </div>
        ) : portalView === 'client' ? (
          /* ==================== VISTA CLIENTE (MODULOS SEPARADOS E INTERVINCULADOS) ==================== */
          <>
            {clientNav === 'configure' && (
              <ProjectWizardView
                portalMode="client"
                tenant={activeTenant}
                stockLots={stockLots}
                activeRole="client"
                userEmail={user.email || ''}
                userName={user.displayName || ''}
                profileName={profileName}
                templateId={templateId}
                spec={spec}
                profileRevision={profileRevision}
                projectLines={projectLines}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                savingDraft={savingDraft}
                onChangeName={setProfileName}
                onChangeTemplate={(id, name, nextSpec) => {
                  setTemplateId(id);
                  setProfileName(name);
                  setProfileId(undefined);
                  setProfileRevision(1);
                  handleSpecChange(nextSpec, true);
                }}
                onChangeSpec={handleSpecChange}
                onPushUndo={handlePushUndo}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onSaveDraft={async (canonicalHash) => {
                  setSavingDraft(true);
                  try {
                    const saved = await saveProfileRecord(activeTenant.id, user, {
                      id: profileId,
                      name: profileName,
                      templateId,
                      spec,
                      canonicalHash,
                      expectedRevision: profileId ? profileRevision : undefined,
                      status: 'READY_FOR_QUOTE',
                    });
                    setProfileId(saved.id);
                    setProfileRevision(saved.revision);
                    showToast(`Perfil guardado (Revisión R${saved.revision}).`);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Error guardando borrador.');
                  } finally {
                    setSavingDraft(false);
                  }
                }}
                onAddLineToProject={(line) => {
                  setProjectLines((prev) => [...prev, line]);
                  showToast(
                    `"${line.profileName}" sumado a Mi Presupuesto (${projectLines.length + 1} piezas).`
                  );
                }}
                onRemoveProjectLine={(lineId) =>
                  setProjectLines((prev) => prev.filter((l) => l.lineId !== lineId))
                }
                onSubmitProjectQuote={(projName, customerInfo, autoAccept) =>
                  handleSubmitProjectQuote(projName, customerInfo, autoAccept)
                }
                onGoToQuotes={() => setClientNav('budget')}
                onGoToPlant={() => setClientNav('orders')}
                onSwitchToExpert={() => undefined}
              />
            )}

            {clientNav === 'budget' && (
              <ClientBudgetView
                tenant={activeTenant}
                userEmail={user.email || ''}
                userName={user.displayName || ''}
                projectLines={projectLines}
                quotes={quotes}
                stockLots={stockLots}
                onGoToDesigner={() => setClientNav('configure')}
                onUpdateLineQuantity={handleUpdateProjectLineQuantity}
                onDuplicateLine={handleDuplicateProjectLine}
                onRemoveProjectLine={(lineId) =>
                  setProjectLines((prev) => prev.filter((l) => l.lineId !== lineId))
                }
                onEditLineInDesigner={(name, tplId, nextSpec) => {
                  setProfileName(name);
                  setTemplateId(tplId);
                  setProfileId(undefined);
                  setProfileRevision(1);
                  handleSpecChange(nextSpec, true);
                  setClientNav('configure');
                }}
                onSubmitBudget={(projName, customerInfo, autoAccept) =>
                  handleSubmitProjectQuote(projName, customerInfo, autoAccept)
                }
                onAcceptQuote={async (quote) => {
                  const skuId = quote.lines[0]?.spec.materialSkuId;
                  const candidateLot = stockLots.find(
                    (l) => l.skuId === skuId && l.availableLengthMm > 0
                  );
                  await acceptQuoteAtomically(
                    activeTenant.id,
                    user,
                    'client',
                    quote.id,
                    `idem-${quote.id}-r${quote.revision}`,
                    candidateLot?.id
                  );
                  await refreshActiveTenantData(activeTenant.id, false);
                }}
                onGoToOrders={() => setClientNav('orders')}
              />
            )}

            {clientNav === 'orders' && (
              <ClientOrdersView
                tenant={activeTenant}
                orders={orders}
                onGoToBudget={() => setClientNav('budget')}
              />
            )}
          </>
        ) : (
          /* ==================== VISTA FABRICANTE / EMPRESA (BACKOFFICE DE PLANTA) ==================== */
          <>
            {manufacturerNav === 'design' && studioMode === 'wizard' && (
              <ProjectWizardView
                portalMode="manufacturer"
                tenant={activeTenant}
                stockLots={stockLots}
                activeRole={staffRole}
                userEmail={user.email || ''}
                userName={user.displayName || ''}
                profileName={profileName}
                templateId={templateId}
                spec={spec}
                profileRevision={profileRevision}
                projectLines={projectLines}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                savingDraft={savingDraft}
                onChangeName={setProfileName}
                onChangeTemplate={(id, name, nextSpec) => {
                  setTemplateId(id);
                  setProfileName(name);
                  setProfileId(undefined);
                  setProfileRevision(1);
                  handleSpecChange(nextSpec, true);
                }}
                onChangeSpec={handleSpecChange}
                onPushUndo={handlePushUndo}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onSaveDraft={async (canonicalHash) => {
                  setSavingDraft(true);
                  try {
                    const saved = await saveProfileRecord(activeTenant.id, user, {
                      id: profileId,
                      name: profileName,
                      templateId,
                      spec,
                      canonicalHash,
                      expectedRevision: profileId ? profileRevision : undefined,
                      status: 'READY_FOR_QUOTE',
                    });
                    setProfileId(saved.id);
                    setProfileRevision(saved.revision);
                    showToast(`Perfil guardado en Firestore (Revisión R${saved.revision}).`);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Error guardando borrador.');
                  } finally {
                    setSavingDraft(false);
                  }
                }}
                onAddLineToProject={(line) => {
                  setProjectLines((prev) => [...prev, line]);
                  showToast(
                    `"${line.profileName}" agregado a Cotización (${projectLines.length + 1} piezas).`
                  );
                }}
                onRemoveProjectLine={(lineId) =>
                  setProjectLines((prev) => prev.filter((l) => l.lineId !== lineId))
                }
                onSubmitProjectQuote={(projName, customerInfo, autoAccept) =>
                  handleSubmitProjectQuote(projName, customerInfo, autoAccept)
                }
                onGoToQuotes={() => setManufacturerNav('quotes')}
                onGoToPlant={() => setManufacturerNav('plant')}
                onSwitchToExpert={() => setStudioMode('expert')}
              />
            )}

            {manufacturerNav === 'design' && studioMode === 'expert' && (
              <DesignStudioView
                tenant={activeTenant}
                stockLots={stockLots}
                activeRole={staffRole}
                profileName={profileName}
                templateId={templateId}
                spec={spec}
                profileRevision={profileRevision}
                onChangeName={setProfileName}
                onChangeTemplate={(id, name, nextSpec) => {
                  setTemplateId(id);
                  setProfileName(name);
                  setProfileId(undefined);
                  setProfileRevision(1);
                  handleSpecChange(nextSpec, true);
                }}
                onChangeSpec={handleSpecChange}
                onPushUndo={handlePushUndo}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                savingDraft={savingDraft}
                onSwitchToWizard={() => setStudioMode('wizard')}
                onSaveDraft={async (canonicalHash) => {
                  setSavingDraft(true);
                  try {
                    const saved = await saveProfileRecord(activeTenant.id, user, {
                      id: profileId,
                      name: profileName,
                      templateId,
                      spec,
                      canonicalHash,
                      expectedRevision: profileId ? profileRevision : undefined,
                      status: 'READY_FOR_QUOTE',
                    });
                    setProfileId(saved.id);
                    setProfileRevision(saved.revision);
                    showToast(`Perfil guardado en Firestore (Revisión R${saved.revision}).`);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Error guardando borrador.');
                  } finally {
                    setSavingDraft(false);
                  }
                }}
                onAddLineToProject={(line) => {
                  setProjectLines((prev) => [...prev, line]);
                  showToast(
                    `"${line.profileName}" agregado a Solicitud (${projectLines.length + 1} renglones).`
                  );
                }}
              />
            )}

            {manufacturerNav === 'quotes' && (
              <BookingAndQuotesView
                tenant={activeTenant}
                activeRole={staffRole}
                userEmail={user.email || ''}
                userName={user.displayName || ''}
                projectLines={projectLines}
                quotes={quotes}
                stockLots={stockLots}
                onRemoveProjectLine={(lineId) =>
                  setProjectLines((prev) => prev.filter((l) => l.lineId !== lineId))
                }
                onCreateQuote={async (projName, customerInfo) => {
                  await handleSubmitProjectQuote(projName, customerInfo, false);
                }}
                onIssueQuote={async (quoteId, markFirm) => {
                  await issueQuote(activeTenant.id, user, staffRole, quoteId, markFirm);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onAcceptQuote={async (quote) => {
                  const skuId = quote.lines[0]?.spec.materialSkuId;
                  const candidateLot = stockLots.find(
                    (l) => l.skuId === skuId && l.availableLengthMm > 0
                  );
                  await acceptQuoteAtomically(
                    activeTenant.id,
                    user,
                    staffRole,
                    quote.id,
                    `idem-${quote.id}-r${quote.revision}`,
                    candidateLot?.id
                  );
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onLoadLineToEditor={(name, tplId, nextSpec) => {
                  setProfileName(name);
                  setTemplateId(tplId);
                  setProfileId(undefined);
                  setProfileRevision(1);
                  handleSpecChange(nextSpec, true);
                  setManufacturerNav('design');
                }}
              />
            )}

            {manufacturerNav === 'plant' && (
              <PlantProductionView
                tenant={activeTenant}
                activeRole={staffRole}
                userUid={user.uid}
                userEmail={user.email || ''}
                orders={orders}
                stockLots={stockLots}
                onReleaseTechnical={async (order, rel) => {
                  await releaseOrderTechnically(activeTenant.id, user, staffRole, order, rel);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onPlanOrder={async (order, lotCode) => {
                  await planOrderOperations(activeTenant.id, user, staffRole, order, lotCode);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onUpdateCut={async (order, cutOp) => {
                  await updateCutExecution(activeTenant.id, user, staffRole, order, cutOp);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onUpdateBend={async (order, bendOp) => {
                  await updateBendExecution(activeTenant.id, user, staffRole, order, bendOp);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onRecordQa={async (order, qa) => {
                  await recordQualityInspection(activeTenant.id, user, staffRole, order, qa);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onRecordDelivery={async (order, del) => {
                  await recordOrderDelivery(activeTenant.id, user, staffRole, order, del);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onSupersedeOrder={async (order) => {
                  await supersedeOrder(activeTenant.id, user, staffRole, order);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
              />
            )}

            {manufacturerNav === 'config' && (
              <InventoryAndConfigView
                tenant={activeTenant}
                activeRole={staffRole}
                stockLots={stockLots}
                stockMovements={stockMovements}
                auditEvents={auditEvents}
                onAdjustStock={async (lot, delta, type, reason) => {
                  await adjustStockLot(activeTenant.id, user, staffRole, lot, delta, type, reason);
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
                onPublishTenantConfig={async (nextTenant) => {
                  const published = await publishTenantConfig(nextTenant, user, staffRole);
                  setTenants((prev) =>
                    prev.map((t) => (t.id === published.id ? published : t))
                  );
                  await refreshActiveTenantData(activeTenant.id, true);
                }}
              />
            )}
          </>
        )}
      </main>

      {activeTenant && (
        <LurgiaCopilot
          snapshot={{
            portalView,
            clientNav,
            manufacturerNav,
            brandEdition,
            wizardStep: wizardStepMirror,
            previewTab: previewTabMirror,
            cadBenchViewMode: cadBenchMirror,
            tenant: activeTenant,
            stockLots,
            quotes,
            orders,
            userEmail: user.email || '',
            userName: user.displayName || '',
            profileName,
            templateId,
            spec,
            projectLines,
            canUndo: undoStack.length > 0,
            canRedo: redoStack.length > 0,
            setPortalView: handleSwitchPortal,
            setClientNav,
            setManufacturerNav,
            setBrandEdition,
            setTemplate: (id, name, nextSpec) => {
              setTemplateId(id);
              setProfileName(name);
              setProfileId(undefined);
              setProfileRevision(1);
              handleSpecChange(nextSpec, true);
            },
            setSpec: handleSpecChange,
            setProfileName,
            undo: handleUndo,
            redo: handleRedo,
            addLineToProject: (line) => {
              setProjectLines((prev) => [...prev, line]);
              showToast(`"${line.profileName}" sumado al presupuesto (${projectLines.length + 1} piezas).`);
            },
            submitProjectQuote: handleSubmitProjectQuote,
            acceptQuote: async (quote) => {
              const skuId = quote.lines[0]?.spec.materialSkuId;
              const candidateLot = stockLots.find(
                (l) => l.skuId === skuId && l.availableLengthMm > 0
              );
              await acceptQuoteAtomically(
                activeTenant.id,
                user,
                effectiveRole,
                quote.id,
                `idem-${quote.id}-r${quote.revision}`,
                candidateLot?.id
              );
              await refreshActiveTenantData(activeTenant.id, portalView === 'manufacturer');
            },
            showToast,
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
      <SteampunkBandoneonRadio />
    </ErrorBoundary>
  );
}
