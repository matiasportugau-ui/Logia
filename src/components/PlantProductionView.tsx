import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  Hammer,
  Scissors,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type {
  BendOperationData,
  CutOperationData,
  DeliveryRecord,
  QualityRecordData,
  RoleType,
  SalesOrder,
  StockLot,
  TechnicalReleaseData,
  TenantConfig,
} from '../domain/types';
import {
  generateBendOrderPdf,
  generateCutOrderPdf,
  generateQualityDeliveryPdf,
} from '../services/pdfGenerator';
import { TemplateThumbnailSvg } from './CadSection2DEditor';

type PlantStageTab = 'dashboard' | 'technical' | 'floor' | 'qa_delivery';

interface PlantProductionViewProps {
  tenant: TenantConfig;
  activeRole: RoleType;
  userUid: string;
  userEmail: string;
  orders: SalesOrder[];
  stockLots: StockLot[];
  onReleaseTechnical: (order: SalesOrder, release: TechnicalReleaseData) => Promise<void>;
  onPlanOrder: (order: SalesOrder, lotCode: string) => Promise<void>;
  onUpdateCut: (order: SalesOrder, cutOp: CutOperationData) => Promise<void>;
  onUpdateBend: (order: SalesOrder, bendOp: BendOperationData) => Promise<void>;
  onRecordQa: (order: SalesOrder, qa: QualityRecordData) => Promise<void>;
  onRecordDelivery: (order: SalesOrder, del: Omit<DeliveryRecord, 'id'>) => Promise<void>;
  onSupersedeOrder: (order: SalesOrder) => Promise<void>;
}

export const PlantProductionView: React.FC<PlantProductionViewProps> = ({
  tenant,
  activeRole,
  userUid,
  userEmail,
  orders,
  stockLots,
  onReleaseTechnical,
  onPlanOrder,
  onUpdateCut,
  onUpdateBend,
  onRecordQa,
  onRecordDelivery,
  onSupersedeOrder,
}) => {
  const [stageTab, setStageTab] = useState<PlantStageTab>('dashboard');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(orders[0]?.id ?? null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Selected order fallback to first available
  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null,
    [orders, selectedOrderId]
  );

  // Local form state for Technical Release
  const [relGuillotine, setRelGuillotine] = useState(
    tenant.machines.find((m) => m.type === 'guillotine')?.name || 'Guillotina DEMO'
  );
  const [relBrake, setRelBrake] = useState(
    tenant.machines.find((m) => m.type === 'press_brake')?.name || 'Plegadora DEMO'
  );
  const [relTool, setRelTool] = useState(tenant.tools[0]?.name || 'Matriz V8 DEMO');
  const [relNotes, setRelNotes] = useState(
    'Secuencia revisada por Oficina Técnica. Verificar film protector en cara A.'
  );

  // Local form state for Cut & Bend Shop Floor
  const [cutConsumedMm, setCutConsumedMm] = useState(4000);
  const [cutLongCuts, setCutLongCuts] = useState(10);
  const [cutConforming, setCutConforming] = useState(10);
  const [cutRejected, setCutRejected] = useState(0);
  const [cutRemnantLoc, setCutRemnantLoc] = useState('Rack Retazos R-1');

  const [bendFirstPiece, setBendFirstPiece] = useState(true);
  const [bendAngle, setBendAngle] = useState(90);
  const [bendConforming, setBendConforming] = useState(10);
  const [bendRework, setBendRework] = useState(0);
  const [bendRejected, setBendRejected] = useState(0);

  // Local form state for QA & Delivery
  const [qaApproved, setQaApproved] = useState(10);
  const [qaRejected, setQaRejected] = useState(0);
  const [qaDisposition, setQaDisposition] = useState('Aprobado para despacho según plano R1.');
  const [delQty, setDelQty] = useState(10);
  const [delReceiver, setDelReceiver] = useState('Encargado de Obra');
  const [delNotes, setDelNotes] = useState('Bulto zunchado y verificado.');

  const stats = useMemo(() => {
    const pendingTech = orders.filter((o) => o.status === 'PENDING_TECHNICAL' && !o.superseded).length;
    const inProd = orders.filter((o) => ['RELEASED', 'PLANNED', 'IN_PRODUCTION'].includes(o.status) && !o.superseded).length;
    const readyOrPartial = orders.filter((o) => ['READY', 'PARTIAL_READY', 'PARTIAL_DELIVERED'].includes(o.status)).length;
    const delivered = orders.filter((o) => o.status === 'DELIVERED').length;
    const lowStock = stockLots.filter((l) => l.status === 'LOW' || l.status === 'DEPLETED').length;
    return { pendingTech, inProd, readyOrPartial, delivered, lowStock };
  }, [orders, stockLots]);

  const runAction = async (fn: () => Promise<void>, okText: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: 'ok', text: okText });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Operación rechazada.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (activeRole === 'client') {
    return (
      <div className="wizard-step-enter bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h1 className="text-base font-semibold text-slate-900">
          Seguimiento de Mis Pedidos ({tenant.name})
        </h1>
        <p className="text-xs text-slate-500">
          Vista de cliente: los costos internos y controles de planta están ocultos por permisos RBAC. Cambiá el rol en la barra superior para operar el taller.
        </p>
        {orders.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">Aún no tenés pedidos aprobados.</p>
        ) : (
          <div className="space-y-2">
            {orders.map((o) => {
              const orderedQty = o.lines.reduce((s, l) => s + l.spec.quantity, 0);
              const deliveredQty = (o.deliveries || []).reduce((s, d) => s + d.qtyDelivered, 0);
              return (
                <div
                  key={o.id}
                  className="border border-slate-200 rounded-md p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-slate-900">
                      {o.orderNumber} R{o.revision}
                    </span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-700">{o.projectName}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="font-semibold text-[#1D4ED8]">{o.status}</span>
                    <span className="text-slate-500">
                      Entregadas {deliveredQty}/{orderedQty}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Stage Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 text-xs">
          {(
            [
              ['dashboard', 'Dashboard Planta'],
              ['technical', 'Oficina Técnica'],
              ['floor', 'Terminal Corte y Plegado'],
              ['qa_delivery', 'Calidad y Entregas'],
            ] as [PlantStageTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStageTab(id)}
              className={`ui-press px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                stageTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {orders.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-500 font-medium">Orden activa:</label>
            <select
              value={selectedOrder?.id || ''}
              onChange={(e) => {
                const next = orders.find((o) => o.id === e.target.value);
                setSelectedOrderId(e.target.value);
                if (next) {
                  const totalQ = next.lines.reduce((s, l) => s + l.spec.quantity, 0);
                  setCutConsumedMm(next.reservedLengthMm || next.cutOp?.plannedLengthMm || 4000);
                  setCutLongCuts(next.lines[0]?.cutPlan.physicalLongitudinalCuts || 10);
                  setCutConforming(totalQ);
                  setBendConforming(totalQ);
                  setQaApproved(totalQ);
                  setDelQty(totalQ);
                }
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
            >
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} R{o.revision} · {o.status} {o.superseded ? '(OBSOLETA)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs ${
            feedback.type === 'ok'
              ? 'bg-green-50 border-green-200 text-green-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* DASHBOARD TAB */}
      {stageTab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'Pend. Lib. Técnica', value: stats.pendingTech, tone: 'text-[#B45309]' },
              { label: 'En Producción', value: stats.inProd, tone: 'text-[#1D4ED8]' },
              { label: 'Listas / Parciales', value: stats.readyOrPartial, tone: 'text-slate-900' },
              { label: 'Entregadas', value: stats.delivered, tone: 'text-[#15803D]' },
              { label: 'Lotes Stock Bajo', value: stats.lowStock, tone: 'text-[#B91C1C]' },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
                <span className="block text-xs text-slate-500">{kpi.label}</span>
                <span className={`block mt-1 text-2xl font-mono font-semibold tabular-nums ${kpi.tone}`}>
                  {kpi.value}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Cola de Órdenes de Producción ({tenant.plantName})
              </h2>
              <span className="text-xs text-slate-500">Datos en vivo desde Firestore</span>
            </div>
            {orders.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No hay pedidos en planta. Creá y aprobá una cotización en la pestaña <strong>Cotizaciones</strong> para generar la primera orden trazable.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <tr>
                      <th className="py-2.5 px-4">Pedido / Rev</th>
                      <th className="py-2.5 px-4">Proyecto / Cliente</th>
                      <th className="py-2.5 px-4">Estado</th>
                      <th className="py-2.5 px-4">Lib. Técnica</th>
                      <th className="py-2.5 px-4">Corte</th>
                      <th className="py-2.5 px-4">Plegado</th>
                      <th className="py-2.5 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                          {o.orderNumber} R{o.revision}
                          {o.superseded && (
                            <span className="block text-[10px] text-[#B91C1C]">OBSOLETA</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{o.projectName}</div>
                          <div className="text-slate-500">{o.customer.name}</div>
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#1D4ED8]">
                          {o.status}
                        </td>
                        <td className="py-2.5 px-4">
                          {o.technicalRelease ? (
                            <span className="text-[#15803D] font-medium">Liberada</span>
                          ) : (
                            <span className="text-[#B45309] font-medium">Pendiente</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono">{o.cutOp?.status || 'QUEUED'}</td>
                        <td className="py-2.5 px-4 font-mono">{o.bendOp?.status || 'QUEUED'}</td>
                        <td className="py-2.5 px-4 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedOrderId(o.id);
                              setStageTab(o.technicalRelease ? 'floor' : 'technical');
                            }}
                            className="text-xs font-medium text-[#1D4ED8] hover:underline"
                          >
                            Gestionar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TECHNICAL RELEASE TAB */}
      {stageTab === 'technical' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          {!selectedOrder ? (
            <p className="text-sm text-slate-500">Seleccioná o creá un pedido para realizar liberación técnica.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="flex items-start gap-4">
                  {selectedOrder.lines[0] && (
                    <div className="p-2 border border-slate-200 rounded bg-slate-50">
                      <TemplateThumbnailSvg spec={selectedOrder.lines[0].spec} className="w-20 h-14" />
                    </div>
                  )}
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Oficina Técnica — {selectedOrder.orderNumber} R{selectedOrder.revision}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Hash canónico: <span className="font-mono">{selectedOrder.canonicalHash}</span> · Estado:{' '}
                      <strong className="text-slate-900">{selectedOrder.status}</strong>
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      Nota de seguridad: los IDs geométricos (B1..Bn) no constituyen secuencia CNC; la tabla inferior define la secuencia aprobada por técnico.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => generateBendOrderPdf(tenant, selectedOrder)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF Plegado
                  </button>
                  {!selectedOrder.superseded && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () => onSupersedeOrder(selectedOrder),
                          `Orden ${selectedOrder.orderNumber} R${selectedOrder.revision} marcada como OBSOLETA (SUPERSEDED).`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-300 text-[#B91C1C] text-xs font-medium hover:bg-red-50"
                    >
                      <AlertOctagon className="w-3.5 h-3.5" />
                      Marcar Obsoleta (Superseded)
                    </button>
                  )}
                </div>
              </div>

              {selectedOrder.superseded ? (
                <div className="p-4 rounded-md bg-red-50 border border-red-200 text-sm text-red-900 font-medium">
                  Esta orden está marcada como REVISIÓN OBSOLETA (SUPERSEDED). La ejecución en planta está bloqueada; requiere nueva revisión y aprobación del cliente.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Guillotina aprobada
                      </label>
                      <select
                        value={relGuillotine}
                        onChange={(e) => setRelGuillotine(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      >
                        {tenant.machines
                          .filter((m) => m.type === 'guillotine')
                          .map((m) => (
                            <option key={m.id} value={m.name}>
                              {m.name} (máx. {m.maxLengthMm} mm)
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Plegadora aprobada
                      </label>
                      <select
                        value={relBrake}
                        onChange={(e) => setRelBrake(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      >
                        {tenant.machines
                          .filter((m) => m.type === 'press_brake')
                          .map((m) => (
                            <option key={m.id} value={m.name}>
                              {m.name} (máx. {m.maxLengthMm} mm)
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Utillaje (Punzón / Matriz V)
                      </label>
                      <select
                        value={relTool}
                        onChange={(e) => setRelTool(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      >
                        {tenant.tools.map((t) => (
                          <option key={t.id} value={t.name}>
                            {t.name} (V{t.vOpeningMm} · R{t.punchRadiusMm})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Notas técnicas de liberación
                      </label>
                      <textarea
                        rows={2}
                        value={relNotes}
                        onChange={(e) => setRelNotes(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Secuencia de Plegado Validada (Generada desde B1..Bn)
                    </h3>
                    <div className="border border-slate-200 rounded-md overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                          <tr>
                            <th className="py-2 px-3">Paso</th>
                            <th className="py-2 px-3">ID Geom.</th>
                            <th className="py-2 px-3">Ángulo</th>
                            <th className="py-2 px-3">Orientación</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono">
                          {(selectedOrder.lines[0]?.spec.bends || []).map((b, idx) => (
                            <tr key={b.id}>
                              <td className="py-2 px-3 font-semibold">#{idx + 1}</td>
                              <td className="py-2 px-3">B{idx + 1}</td>
                              <td className="py-2 px-3">
                                {b.turnDeg > 0 ? '+' : ''}
                                {b.turnDeg}°
                              </td>
                              <td className="py-2 px-3 font-sans text-slate-600">
                                Cara {selectedOrder.lines[0].spec.visibleFace} hacia {b.turnDeg > 0 ? 'matriz' : 'punzón'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const bends = selectedOrder.lines[0]?.spec.bends || [];
                          const release: TechnicalReleaseData = {
                            approvedByUid: userUid,
                            approvedByEmail: userEmail,
                            approvedAtIso: new Date().toISOString(),
                            guillotineName: relGuillotine,
                            pressBrakeName: relBrake,
                            toolName: relTool,
                            calibrationNote: 'Verificado con tabla de taller DEMO',
                            bendSequence: bends.map((b, idx) => ({
                              step: idx + 1,
                              bendId: `B${idx + 1}`,
                              orientation: `Cara ${selectedOrder.lines[0].spec.visibleFace} (${b.turnDeg > 0 ? '+' : ''}${b.turnDeg}°)`,
                              toolNote: relTool,
                            })),
                            notes: relNotes,
                          };
                          runAction(
                            () => onReleaseTechnical(selectedOrder, release),
                            `Liberación técnica firmada para ${selectedOrder.orderNumber}. Ya puede planificarse.`
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-[#15803D] text-white text-xs font-medium hover:bg-green-800 disabled:opacity-40"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Firmar Liberación Técnica
                      </button>

                      {selectedOrder.technicalRelease && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(
                              () =>
                                onPlanOrder(
                                  selectedOrder,
                                  selectedOrder.cutOp?.assignedLotCode || stockLots[0]?.code || 'BOB-DEMO-01'
                                ),
                              `Orden ${selectedOrder.orderNumber} planificada: operación de Corte habilitada (READY).`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-[#1D4ED8] text-white text-xs font-medium hover:bg-[#1E40AF] disabled:opacity-40"
                        >
                          Planificar y Habilitar Corte
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* FLOOR TERMINAL TAB (CUTTING & BENDING) */}
      {stageTab === 'floor' && (
        <div className="space-y-4">
          {!selectedOrder ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
              No hay órdenes seleccionadas para planta.
            </div>
          ) : selectedOrder.superseded ? (
            <div className="bg-red-50 border border-red-300 rounded-lg p-6 text-sm text-red-900 font-semibold">
              BLOQUEO DE REVISIÓN: La orden {selectedOrder.orderNumber} R{selectedOrder.revision} fue reemplazada (SUPERSEDED). Detené la operación y escaneá la revisión vigente.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* CUTTING STATION */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <Scissors className="w-4 h-4 text-[#1D4ED8]" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      Estación Guillotina — OC-{selectedOrder.orderNumber}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => generateCutOrderPdf(tenant, selectedOrder)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF Corte
                  </button>
                </div>

                {!selectedOrder.technicalRelease ? (
                  <p className="text-xs text-[#B91C1C] bg-red-50 border border-red-200 rounded p-3">
                    Bloqueado: no se puede iniciar corte sin Liberación Técnica firmada.
                  </p>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono tabular-nums space-y-1">
                      <div>Lote: {selectedOrder.cutOp?.assignedLotCode || 'PENDIENTE'}</div>
                      <div>
                        Plan: {selectedOrder.lines[0]?.cutPlan.panelCount} paneles ×{' '}
                        {selectedOrder.lines[0]?.cutPlan.stripsPerPanel} tiras · W_flat{' '}
                        {selectedOrder.lines[0]?.flatWidthMm.toFixed(2)} mm × L{' '}
                        {selectedOrder.lines[0]?.spec.lengthMm} mm
                      </div>
                      <div>Estado actual: {selectedOrder.cutOp?.status || 'QUEUED'}</div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-slate-600">Largo bobina consumido (mm)</span>
                        <input
                          type="number"
                          value={cutConsumedMm}
                          onChange={(e) => setCutConsumedMm(Number(e.target.value) || 0)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600">Cortes long. reales</span>
                        <input
                          type="number"
                          value={cutLongCuts}
                          onChange={(e) => setCutLongCuts(Number(e.target.value) || 0)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600">Blanks conformes</span>
                        <input
                          type="number"
                          value={cutConforming}
                          onChange={(e) => setCutConforming(Number(e.target.value) || 0)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600">Blanks rechazados</span>
                        <input
                          type="number"
                          value={cutRejected}
                          onChange={(e) => setCutRejected(Number(e.target.value) || 0)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-slate-600">Ubicación de retazo recuperable</span>
                      <input
                        type="text"
                        value={cutRemnantLoc}
                        onChange={(e) => setCutRemnantLoc(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs"
                      />
                    </label>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            onUpdateCut(selectedOrder, {
                              status: 'DONE',
                              assignedLotCode: selectedOrder.cutOp?.assignedLotCode || 'BOB-DEMO-01',
                              plannedLengthMm: selectedOrder.cutOp?.plannedLengthMm || cutConsumedMm,
                              actualLengthConsumedMm: cutConsumedMm,
                              actualLongitudinalCuts: cutLongCuts,
                              actualTransverseCuts: selectedOrder.lines[0]?.cutPlan.physicalTransverseCuts || 2,
                              conformingQty: cutConforming,
                              rejectedQty: cutRejected,
                              remnantWidthMm: selectedOrder.lines[0]?.cutPlan.panels[0]?.remnantWidthMm || 0,
                              remnantLocation: cutRemnantLoc,
                              operatorEmail: userEmail,
                              notes: 'Corte registrado desde terminal de planta.',
                              completedAtIso: new Date().toISOString(),
                            }),
                          'Corte completado (DONE). Operación de Plegado habilitada (READY).'
                        )
                      }
                      className="w-full py-3 rounded-md bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-40"
                    >
                      Confirmar Corte Terminado (Habilitar Plegado)
                    </button>
                  </div>
                )}
              </div>

              {/* BENDING STATION */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <Hammer className="w-4 h-4 text-[#B45309]" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      Estación Plegadora — OP-{selectedOrder.orderNumber}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => generateBendOrderPdf(tenant, selectedOrder)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF Plegado
                  </button>
                </div>

                {selectedOrder.cutOp?.status !== 'DONE' ? (
                  <p className="text-xs text-[#B45309] bg-amber-50 border border-amber-200 rounded p-3">
                    Bloqueado por dependencia: el plegado no puede iniciarse hasta que la estación de Corte registre estado DONE.
                  </p>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-1">
                      <div className="font-semibold text-slate-900">
                        Utillaje: {selectedOrder.technicalRelease?.toolName}
                      </div>
                      <div className="font-mono text-slate-600">
                        Estado plegado: {selectedOrder.bendOp?.status || 'READY'}
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer py-1">
                      <input
                        type="checkbox"
                        checked={bendFirstPiece}
                        onChange={(e) => setBendFirstPiece(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-[#1D4ED8]"
                      />
                      Primera pieza controlada y dentro de tolerancia
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-slate-600">Ángulo medido (°)</span>
                        <input
                          type="number"
                          step="0.5"
                          value={bendAngle}
                          onChange={(e) => setBendAngle(Number(e.target.value) || 90)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600">Conformes</span>
                        <input
                          type="number"
                          value={bendConforming}
                          onChange={(e) => setBendConforming(Number(e.target.value) || 0)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600">Retrabajo</span>
                        <input
                          type="number"
                          value={bendRework}
                          onChange={(e) => setBendRework(Number(e.target.value) || 0)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="text-slate-600">Rechazo</span>
                        <input
                          type="number"
                          value={bendRejected}
                          onChange={(e) => setBendRejected(Number(e.target.value) || 0)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                        />
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            onUpdateBend(selectedOrder, {
                              status: bendRework > 0 ? 'REWORK' : 'DONE',
                              firstPieceVerified: bendFirstPiece,
                              measuredAngleDeg: bendAngle,
                              conformingQty: bendConforming,
                              reworkQty: bendRework,
                              rejectedQty: bendRejected,
                              operatorEmail: userEmail,
                              notes: 'Plegado registrado. Pasa a Control de Calidad.',
                              completedAtIso: new Date().toISOString(),
                            }),
                          'Plegado registrado. Recordá que Calidad debe inspeccionar antes de habilitar entregas.'
                        )
                      }
                      className="w-full py-3 rounded-md bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] disabled:opacity-40"
                    >
                      Confirmar Plegado (Derivar a Calidad)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* QA & DELIVERY TAB */}
      {stageTab === 'qa_delivery' && (
        <div className="space-y-4">
          {!selectedOrder ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
              No hay órdenes seleccionadas para calidad y entregas.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* QUALITY INSPECTION */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-[#15803D]" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      Control de Calidad — {selectedOrder.orderNumber}
                    </h2>
                  </div>
                  <span className="font-mono font-semibold text-slate-700">
                    QA: {selectedOrder.qaRecord?.status || 'PENDING'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-slate-600">Piezas aprobadas</span>
                    <input
                      type="number"
                      min={0}
                      value={qaApproved}
                      onChange={(e) => setQaApproved(Number(e.target.value) || 0)}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600">Piezas rechazadas (no entregables)</span>
                    <input
                      type="number"
                      min={0}
                      value={qaRejected}
                      onChange={(e) => setQaRejected(Number(e.target.value) || 0)}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                    />
                  </label>
                </div>

                <label className="block">
                  <span className="text-slate-600">Disposición / Observaciones QA</span>
                  <input
                    type="text"
                    value={qaDisposition}
                    onChange={(e) => setQaDisposition(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </label>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const totalOrd = selectedOrder.lines.reduce((s, l) => s + l.spec.quantity, 0);
                    const status =
                      qaApproved >= totalOrd
                        ? 'APPROVED'
                        : qaApproved > 0
                        ? 'PARTIAL'
                        : 'REJECTED';
                    runAction(
                      () =>
                        onRecordQa(selectedOrder, {
                          status,
                          inspectedQty: qaApproved + qaRejected,
                          approvedQty: qaApproved,
                          rejectedQty: qaRejected,
                          colorFaceVerified: true,
                          lengthVerified: true,
                          toleranceVerified: qaRejected === 0,
                          disposition: qaDisposition,
                          inspectorEmail: userEmail,
                          checkedAtIso: new Date().toISOString(),
                        }),
                      `Inspección registrada: ${qaApproved} aprobadas / ${qaRejected} rechazadas.`
                    );
                  }}
                  className="w-full py-2.5 rounded-md bg-[#15803D] text-white text-sm font-semibold hover:bg-green-800 disabled:opacity-40"
                >
                  Registrar Inspección de Calidad
                </button>
              </div>

              {/* DISPATCH & PARTIAL/FULL DELIVERY */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <Truck className="w-4 h-4 text-[#1D4ED8]" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      Despacho y Remito ({selectedOrder.customer.deliveryMode})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => generateQualityDeliveryPdf(tenant, selectedOrder)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF Remito
                  </button>
                </div>

                {(() => {
                  const totalOrdered = selectedOrder.lines.reduce((s, l) => s + l.spec.quantity, 0);
                  const approved = selectedOrder.qaRecord?.approvedQty ?? 0;
                  const delivered = (selectedOrder.deliveries || []).reduce(
                    (s, d) => s + d.qtyDelivered,
                    0
                  );
                  return (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded font-mono tabular-nums flex flex-wrap justify-between gap-2">
                      <span>Pedido: {totalOrdered}</span>
                      <span>Aprobadas QA: {approved}</span>
                      <span>Entregadas: {delivered}</span>
                      <span>Pendientes: {Math.max(0, totalOrdered - delivered)}</span>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-slate-600">Cantidad a entregar ahora</span>
                    <input
                      type="number"
                      min={1}
                      value={delQty}
                      onChange={(e) => setDelQty(Number(e.target.value) || 0)}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 font-mono text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600">Recibe / Conforme</span>
                    <input
                      type="text"
                      value={delReceiver}
                      onChange={(e) => setDelReceiver(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </label>
                </div>

                <label className="block">
                  <span className="text-slate-600">Observaciones de entrega</span>
                  <input
                    type="text"
                    value={delNotes}
                    onChange={(e) => setDelNotes(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </label>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () =>
                        onRecordDelivery(selectedOrder, {
                          dispatchedAtIso: new Date().toISOString(),
                          qtyDelivered: delQty,
                          deliveryMode: selectedOrder.customer.deliveryMode,
                          receiverName: delReceiver,
                          notes: delNotes,
                          status: 'CONFIRMED',
                        }),
                      `Entrega registrada (+${delQty} uds). Remito actualizado.`
                    )
                  }
                  className="w-full py-2.5 rounded-md bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-40"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Confirmar Entrega (Parcial o Total)
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
