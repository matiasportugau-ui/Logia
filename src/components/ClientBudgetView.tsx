import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileDown,
  FileText,
  Layers,
  Minus,
  Pencil,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { roundMoney2 } from '../domain/nestingAndPricing';
import type {
  CustomerCheckoutInfo,
  ProfileSpec,
  QuoteLineSnapshot,
  QuoteRecord,
  StockLot,
  TenantConfig,
} from '../domain/types';
import { generateQuotePdf } from '../services/pdfGenerator';
import { TemplateThumbnailSvg } from './CadSection2DEditor';

function fmtUy(n: number, dec = 2): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

const QUOTE_STATUS_CLIENT_META: Record<
  QuoteRecord['status'],
  { label: string; colorClass: string }
> = {
  DRAFT: { label: 'Borrador', colorClass: 'text-slate-600' },
  REVIEW_REQUIRED: { label: 'En revisión técnica', colorClass: 'text-[#B45309]' },
  ISSUED: { label: 'Listo para aprobar', colorClass: 'text-[#1D4ED8]' },
  ACCEPTED: { label: 'Aprobado · En fabricación', colorClass: 'text-[#15803D]' },
  REJECTED: { label: 'Rechazado', colorClass: 'text-[#B91C1C]' },
  EXPIRED: { label: 'Vencido', colorClass: 'text-slate-500' },
  SUPERSEDED: { label: 'Reemplazado', colorClass: 'text-slate-500' },
};

interface ClientBudgetViewProps {
  tenant: TenantConfig;
  userEmail: string;
  userName: string;
  projectLines: QuoteLineSnapshot[];
  quotes: QuoteRecord[];
  stockLots: StockLot[];
  onGoToDesigner: () => void;
  onUpdateLineQuantity: (lineId: string, nextQuantity: number) => void;
  onDuplicateLine: (line: QuoteLineSnapshot) => void;
  onRemoveProjectLine: (lineId: string) => void;
  onEditLineInDesigner: (name: string, templateId: string, spec: ProfileSpec) => void;
  onSubmitBudget: (
    projectName: string,
    customer: CustomerCheckoutInfo,
    autoAccept: boolean
  ) => Promise<{ quote: QuoteRecord; acceptedOrderCreated: boolean }>;
  onAcceptQuote: (quote: QuoteRecord) => Promise<void>;
  onGoToOrders: () => void;
}

export const ClientBudgetView: React.FC<ClientBudgetViewProps> = ({
  tenant,
  userEmail,
  userName,
  projectLines,
  quotes,
  stockLots,
  onGoToDesigner,
  onUpdateLineQuantity,
  onDuplicateLine,
  onRemoveProjectLine,
  onEditLineInDesigner,
  onSubmitBudget,
  onAcceptQuote,
  onGoToOrders,
}) => {
  const [projectName, setProjectName] = useState('Presupuesto de Obra — Plegados');
  const [customer, setCustomer] = useState<CustomerCheckoutInfo>({
    name: userName || 'Cliente',
    company: '',
    email: userEmail || '',
    phone: '+598 99 000 000',
    deliveryMode: 'retiro',
    address: '',
    locality: 'Montevideo',
    requestedDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10),
    notes: '',
  });

  const [submitting, setSubmitting] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ISSUED' | 'REVIEW_REQUIRED' | 'ACCEPTED'>('ALL');
  const [expandedQuoteId, setExpandedQuoteId] = useState<string | null>(quotes[0]?.id ?? null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    quote?: QuoteRecord;
    orderCreated?: boolean;
  } | null>(null);

  const totals = useMemo(() => {
    const subtotalExTax = roundMoney2(
      projectLines.reduce((sum, l) => sum + l.pricing.subtotalExTax, 0)
    );
    const taxAmount = roundMoney2(
      projectLines.reduce((sum, l) => sum + l.pricing.taxAmount, 0)
    );
    const totalAmount = roundMoney2(
      projectLines.reduce((sum, l) => sum + l.pricing.totalAmount, 0)
    );
    const totalUnits = projectLines.reduce((sum, l) => sum + l.spec.quantity, 0);
    const totalWeightKg = projectLines.reduce((sum, l) => {
      const m = tenant.materials.find((mat) => mat.id === l.spec.materialSkuId);
      const density = m?.densityKgM3 ?? 7850;
      const pieceWeight =
        (l.flatWidthMm / 1000) * (l.spec.lengthMm / 1000) * (l.spec.thicknessMm / 1000) * density;
      return sum + pieceWeight * l.spec.quantity;
    }, 0);

    return { subtotalExTax, taxAmount, totalAmount, totalUnits, totalWeightKg };
  }, [projectLines, tenant.materials]);

  const allLinesReadyForDirectConfirm =
    projectLines.length > 0 &&
    projectLines.every((l) => l.fabricabilityStatus === 'PASS' && l.pricing.isFirmPrice);

  const hasBlockedLine = projectLines.some((l) => l.fabricabilityStatus === 'BLOCK');

  const handleCreateOrConfirm = async (autoAccept: boolean) => {
    if (projectLines.length === 0) return;
    if (!customer.name.trim() || !customer.phone.trim()) {
      setFeedback({
        type: 'err',
        text: 'Completá tu nombre y teléfono de contacto para emitir el presupuesto.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await onSubmitBudget(
        projectName.trim() || 'Presupuesto de Plegados',
        customer,
        autoAccept
      );
      setExpandedQuoteId(res.quote.id);
      setFeedback({
        type: 'ok',
        text: res.acceptedOrderCreated
          ? `Presupuesto ${res.quote.quoteNumber} confirmado. Tu pedido ingresó a planta con reserva de chapa.`
          : res.quote.status === 'REVIEW_REQUIRED'
          ? `Solicitud ${res.quote.quoteNumber} enviada a Oficina Técnica del fabricante para validación.`
          : `Presupuesto ${res.quote.quoteNumber} guardado con vigencia hasta ${res.quote.validUntil}.`,
        quote: res.quote,
        orderCreated: res.acceptedOrderCreated,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo generar el presupuesto.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveExistingQuote = async (q: QuoteRecord) => {
    setAcceptingId(q.id);
    setFeedback(null);
    try {
      await onAcceptQuote(q);
      setFeedback({
        type: 'ok',
        text: `Presupuesto ${q.quoteNumber} R${q.revision} aprobado. Ya podés seguir el avance en Mis Pedidos.`,
        quote: q,
        orderCreated: true,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo aprobar el presupuesto.',
      });
    } finally {
      setAcceptingId(null);
    }
  };

  const filteredQuotes = quotes.filter((q) =>
    statusFilter === 'ALL' ? true : q.status === statusFilter
  );

  return (
    <div className="space-y-6">
      {/* Feedback Banner with Direct PDF & Tracking Route */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-green-50 border-green-200 text-green-950'
              : 'bg-red-50 border-red-200 text-red-950'
          }`}
        >
          <span className="font-medium">{feedback.text}</span>
          {feedback.type === 'ok' && (
            <div className="flex items-center gap-2">
              {feedback.quote && (
                <button
                  type="button"
                  onClick={() => generateQuotePdf(tenant, feedback.quote!, 'client')}
                  className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 font-medium hover:bg-slate-50"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Descargar PDF
                </button>
              )}
              {feedback.orderCreated && (
                <button
                  type="button"
                  onClick={onGoToOrders}
                  className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] text-white font-medium hover:bg-slate-800"
                >
                  Seguir en Mis Pedidos
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== SECTION 1: CURRENT ACTIVE BUDGET WORKSPACE ==================== */}
      <section className="wizard-step-enter bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              Tu Presupuesto de Plegados ({tenant.name})
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Revisá cantidades, medidas y chapas de tu proyecto antes de confirmar fabricación o descargar el presupuesto formal.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToDesigner}
            className="ui-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#1D4ED8]" />
            Agregar otro plegado
          </button>
        </div>

        {projectLines.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-slate-100 text-slate-600 mx-auto">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Tu presupuesto actual está vacío
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Configurá tus plegados en el visor interactivo y sumalos al presupuesto para comparar materiales, ajustar cantidades y confirmar tu pedido.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToDesigner}
              className="ui-press inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF]"
            >
              Configurar primer plegado
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* LEFT (7 cols): Interactive Itemized Budget Lines */}
            <div className="lg:col-span-7 p-5 space-y-3 border-b lg:border-b-0 lg:border-r border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
                <span>
                  {projectLines.length} {projectLines.length === 1 ? 'ítem configurado' : 'ítems configurados'} ·{' '}
                  {totals.totalUnits} {totals.totalUnits === 1 ? 'pieza total' : 'piezas totales'}
                </span>
                <span className="font-mono tabular-nums">
                  Peso est. {fmtUy(totals.totalWeightKg, 1)} kg
                </span>
              </div>

              <div className="space-y-2.5">
                {projectLines.map((line, index) => {
                  const unitPrice =
                    line.spec.quantity > 0
                      ? roundMoney2(line.pricing.totalAmount / line.spec.quantity)
                      : line.pricing.totalAmount;
                  const needsReview = line.fabricabilityStatus !== 'PASS';

                  return (
                    <div
                      key={line.lineId}
                      className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="p-1.5 rounded-lg bg-white border border-slate-200 shrink-0">
                            <TemplateThumbnailSvg spec={line.spec} className="w-14 h-10" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] text-slate-400">
                                #{index + 1}
                              </span>
                              <h3 className="text-sm font-semibold text-slate-900 truncate">
                                {line.profileName}
                              </h3>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  aria-hidden="true"
                                  className="inline-block w-2.5 h-2.5 rounded-sm border border-slate-300"
                                  style={{ backgroundColor: line.materialColorHex }}
                                />
                                {line.materialName}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono tabular-nums">
                                Largo {line.spec.lengthMm} mm
                              </span>
                              <span className="text-slate-300">·</span>
                              <span>Cara vista {line.spec.visibleFace}</span>
                            </div>
                            {needsReview && (
                              <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#B45309]">
                                <AlertTriangle className="w-3 h-3" />
                                {line.fabricabilityStatus === 'BLOCK'
                                  ? 'Medidas superan capacidad estándar (requiere validación de planta)'
                                  : 'Sujeto a revisión técnica de planta antes de confirmar'}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Line Price */}
                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <div className="text-sm font-bold text-slate-900">
                            {fmtUy(line.pricing.totalAmount, 2)} {line.pricing.currency}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {fmtUy(unitPrice, 0)} {line.pricing.currency} c/u
                          </div>
                        </div>
                      </div>

                      {/* Quantity Stepper & Clean Item Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-500">Cantidad:</span>
                          <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateLineQuantity(line.lineId, Math.max(1, line.spec.quantity - 1))
                              }
                              aria-label="Restar unidad"
                              className="px-2 py-1 text-slate-600 hover:bg-slate-100"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-2.5 py-1 font-mono tabular-nums text-xs font-semibold text-slate-900">
                              {line.spec.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateLineQuantity(line.lineId, line.spec.quantity + 1)}
                              aria-label="Sumar unidad"
                              className="px-2 py-1 text-slate-600 hover:bg-slate-100"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              onEditLineInDesigner(line.profileName, line.templateId, line.spec)
                            }
                            className="ui-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="w-3 h-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateLine(line)}
                            className="ui-press inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="w-3 h-3" />
                            Duplicar
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveProjectLine(line.lineId)}
                            className="ui-press inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-[#B91C1C]"
                            aria-label="Quitar ítem"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT (5 cols): Formal Commercial Breakdown + Delivery & Confirmation */}
            <div className="lg:col-span-5 p-5 bg-slate-50/50 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Datos de entrega y resumen económico
                </h2>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Referencia u Obra
                  </label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    maxLength={140}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Contacto *
                    </label>
                    <input
                      type="text"
                      value={customer.name}
                      onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Teléfono *
                    </label>
                    <input
                      type="text"
                      value={customer.phone}
                      onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Empresa / RUT (opcional)
                    </label>
                    <input
                      type="text"
                      value={customer.company}
                      onChange={(e) => setCustomer({ ...customer, company: e.target.value })}
                      placeholder="Consumidor final o empresa"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Fecha deseada
                    </label>
                    <input
                      type="date"
                      value={customer.requestedDate}
                      onChange={(e) => setCustomer({ ...customer, requestedDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Entrega
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                    {(['retiro', 'envio'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setCustomer({ ...customer, deliveryMode: mode })}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                          customer.deliveryMode === mode
                            ? 'bg-white text-slate-900 shadow-xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mode === 'retiro' ? 'Retiro en planta' : 'Envío a obra'}
                      </button>
                    ))}
                  </div>
                </div>

                {customer.deliveryMode === 'envio' && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Dirección de obra"
                      value={customer.address}
                      onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                    <input
                      type="text"
                      placeholder="Localidad"
                      value={customer.locality}
                      onChange={(e) => setCustomer({ ...customer, locality: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Observaciones para el taller
                  </label>
                  <input
                    type="text"
                    value={customer.notes}
                    onChange={(e) => setCustomer({ ...customer, notes: e.target.value })}
                    placeholder="Ej: Proteger cara vista, coordinar descarga"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>

              {/* Financial Total Box */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <span className="font-sans">Subtotal neto (chapa + corte + plegado)</span>
                    <span>
                      {fmtUy(totals.subtotalExTax, 2)} {tenant.currency}
                    </span>
                  </div>
                  {totals.taxAmount > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span className="font-sans">IVA ({tenant.tariff.taxRatePct}%)</span>
                      <span>
                        {fmtUy(totals.taxAmount, 2)} {tenant.currency}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-slate-900">
                    <span className="font-sans text-sm font-bold">Total Presupuesto</span>
                    <span className="text-xl font-bold text-[#1D4ED8]">
                      {fmtUy(totals.totalAmount, 2)} {tenant.currency}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  {allLinesReadyForDirectConfirm ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleCreateOrConfirm(true)}
                      className="ui-press w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {submitting ? 'Confirmando pedido...' : 'Confirmar Pedido y Reservar Chapa'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleCreateOrConfirm(false)}
                      className="ui-press w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#B45309] text-white text-xs font-semibold hover:bg-amber-800 disabled:opacity-40"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {submitting
                        ? 'Enviando...'
                        : hasBlockedLine
                        ? 'Solicitar Revisión Técnica de Planta'
                        : 'Enviar a Validación de Fabricante'}
                    </button>
                  )}

                  {allLinesReadyForDirectConfirm && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleCreateOrConfirm(false)}
                      className="ui-press w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Guardar como Presupuesto formal (sin reservar aún)
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 text-center">
                  Validez garantizada por {tenant.tariff.validityDays} días una vez emitido.
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ==================== SECTION 2: ISSUED CLIENT QUOTES (MINIMIZED UNTIL CLICKED) ==================== */}
      <section className="wizard-step-enter bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Mis Presupuestos Guardados
            </h2>
            <p className="text-xs text-slate-500">
              Consultá presupuestos emitidos, descargá tu comprobante en PDF o aprobalos para pasar directo a producción.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs border border-slate-200">
            {(
              [
                ['ALL', 'Todos'],
                ['ISSUED', 'Listos para aprobar'],
                ['REVIEW_REQUIRED', 'En revisión'],
                ['ACCEPTED', 'Aprobados'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`ui-press px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                  statusFilter === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredQuotes.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No tenés presupuestos en esta vista todavía.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {filteredQuotes.map((q) => {
              const isOpen = expandedQuoteId === q.id;
              const statusMeta = QUOTE_STATUS_CLIENT_META[q.status];
              const primaryLine = q.lines[0];
              const matchingLot = stockLots.find(
                (l) => l.skuId === primaryLine?.spec.materialSkuId && l.availableLengthMm > 0
              );

              return (
                <div key={q.id} className="bg-white">
                  {/* Minimized 1-line summary header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setExpandedQuoteId(isOpen ? null : q.id)}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-900">
                            {q.quoteNumber} R{q.revision}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-slate-800 truncate">
                            {q.projectName}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className={`font-semibold ${statusMeta.colorClass}`}>
                            {statusMeta.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {q.lines.length} {q.lines.length === 1 ? 'pieza' : 'piezas'} · Vence {q.validUntil} ·{' '}
                          {q.customer.deliveryMode === 'envio' ? 'Envío a obra' : 'Retiro en planta'}
                        </div>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-sm font-bold text-slate-900 mr-1">
                        {fmtUy(q.totals.totalAmount, 2)} {q.currency}
                      </span>

                      <button
                        type="button"
                        onClick={() => generateQuotePdf(tenant, q, 'client')}
                        className="ui-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        PDF
                      </button>

                      {q.status === 'ISSUED' && (
                        <button
                          type="button"
                          disabled={acceptingId === q.id}
                          onClick={() => handleApproveExistingQuote(q)}
                          className="ui-press inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-semibold hover:bg-[#1E40AF] disabled:opacity-40 whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {acceptingId === q.id ? 'Aprobando...' : 'Aprobar y Reservar'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded Detail only when clicked */}
                  {isOpen && (
                    <div className="px-4 pb-4 pt-2 bg-slate-50/70 border-t border-slate-200 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.lines.map((line) => (
                          <div
                            key={line.lineId}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <TemplateThumbnailSvg spec={line.spec} className="w-11 h-8 shrink-0" />
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate">
                                  {line.profileName}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                                  {line.materialName.split(' (')[0]} · {line.spec.lengthMm} mm ×{' '}
                                  {line.spec.quantity} uds
                                </div>
                              </div>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                              {fmtUy(line.pricing.totalAmount, 0)} {line.pricing.currency}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>
                          {matchingLot && q.status === 'ISSUED'
                            ? `Material disponible en planta (${tenant.plantName}) para inicio inmediato.`
                            : q.status === 'REVIEW_REQUIRED'
                            ? 'El equipo técnico de la planta está revisando estas medidas para emitir el precio firme.'
                            : 'Precio congelado al momento de emisión.'}
                        </span>

                        {primaryLine && (
                          <button
                            type="button"
                            onClick={() =>
                              onEditLineInDesigner(
                                `${primaryLine.profileName} (Nueva)`,
                                primaryLine.templateId,
                                primaryLine.spec
                              )
                            }
                            className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline"
                          >
                            <Layers className="w-3 h-3" />
                            Reutilizar pieza en configurador
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
