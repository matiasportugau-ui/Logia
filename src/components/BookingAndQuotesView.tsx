import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FileDown,
  FileText,
  Send,
  Trash2,
} from 'lucide-react';
import { roundMoney2 } from '../domain/nestingAndPricing';
import type {
  CustomerCheckoutInfo,
  ProfileSpec,
  QuoteLineSnapshot,
  QuoteRecord,
  RoleType,
  StockLot,
  TenantConfig,
} from '../domain/types';
import { generateQuotePdf } from '../services/pdfGenerator';

function fmtUy(n: number, dec = 2): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

interface BookingAndQuotesViewProps {
  tenant: TenantConfig;
  activeRole: RoleType;
  userEmail: string;
  userName: string;
  projectLines: QuoteLineSnapshot[];
  quotes: QuoteRecord[];
  stockLots: StockLot[];
  onRemoveProjectLine: (lineId: string) => void;
  onCreateQuote: (projectName: string, customer: CustomerCheckoutInfo) => Promise<void>;
  onIssueQuote: (quoteId: string, markFirm: boolean) => Promise<void>;
  onAcceptQuote: (quote: QuoteRecord) => Promise<void>;
  onLoadLineToEditor: (name: string, templateId: string, spec: ProfileSpec) => void;
}

export const BookingAndQuotesView: React.FC<BookingAndQuotesViewProps> = ({
  tenant,
  activeRole,
  userEmail,
  userName,
  projectLines,
  quotes,
  stockLots,
  onRemoveProjectLine,
  onCreateQuote,
  onIssueQuote,
  onAcceptQuote,
  onLoadLineToEditor,
}) => {
  const [projectName, setProjectName] = useState('Obra Galpón Industrial — Lote 1');
  const [customer, setCustomer] = useState<CustomerCheckoutInfo>({
    name: userName || 'Cliente Demo',
    company: 'Constructora del Plata S.A. (DEMO)',
    email: userEmail || 'compras@demo.local',
    phone: '+598 99 000 000',
    deliveryMode: 'retiro',
    address: 'Ruta 1 Km 18',
    locality: 'Montevideo',
    requestedDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10),
    notes: 'Confirmar film protector en cara A.',
  });
  const [submitting, setSubmitting] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const projectTotal = roundMoney2(
    projectLines.reduce((sum, l) => sum + l.pricing.totalAmount, 0)
  );
  const projectAreaNet = projectLines.reduce((sum, l) => sum + l.netAreaTotalM2, 0);
  const projectCuts = projectLines.reduce((sum, l) => sum + l.pricing.billedCuts, 0);
  const projectBends = projectLines.reduce((sum, l) => sum + l.pricing.billedBends, 0);

  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (projectLines.length === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await onCreateQuote(projectName.trim() || 'Proyecto Plegados', customer);
      setFeedback({
        type: 'ok',
        text: 'Cotización versionada guardada en Firestore con snapshot inmutable de geometría y tarifas.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error creando la cotización.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAccept = async (q: QuoteRecord) => {
    setAcceptingId(q.id);
    setFeedback(null);
    try {
      await onAcceptQuote(q);
      setFeedback({
        type: 'ok',
        text: `Cotización ${q.quoteNumber} R${q.revision} aceptada. Se creó el pedido y se procesó la reserva transaccional de stock.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo aceptar la cotización.',
      });
    } finally {
      setAcceptingId(null);
    }
  };

  const filteredQuotes = quotes.filter((q) =>
    statusFilter === 'ALL' ? true : q.status === statusFilter
  );

  const isStaff = activeRole !== 'client';

  return (
    <div className="space-y-6">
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

      {/* Checkout / Booking Request Section */}
      <section className="wizard-step-enter bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h1 className="text-base font-semibold text-slate-900">
              Solicitud de Presupuesto y Reserva de Producción
            </h1>
            <p className="text-xs text-slate-500">
              Revisá los renglones configurados, completá los datos de contacto y entrega, y generá una cotización congelada.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            {projectLines.length} renglón(es) · Total {fmtUy(projectTotal, 2)} {tenant.currency}
          </span>
        </div>

        {projectLines.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md">
            Todavía no agregaste perfiles al proyecto. Volvé a <strong>Diseñar</strong> y presioná{' '}
            <em>Agregar renglón al proyecto</em>.
          </div>
        ) : (
          <form onSubmit={handleSubmitQuote} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Lines Table */}
            <div className="lg:col-span-7 space-y-3">
              <div className="overflow-x-auto border border-slate-200 rounded-md">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                    <tr>
                      <th className="py-2 px-3">Perfil / Material</th>
                      <th className="py-2 px-3 text-right">W_flat</th>
                      <th className="py-2 px-3 text-right">L × Q</th>
                      <th className="py-2 px-3">Screening</th>
                      <th className="py-2 px-3 text-right">Total ({tenant.currency})</th>
                      <th className="py-2 px-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projectLines.map((line) => (
                      <tr key={line.lineId}>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{line.profileName}</div>
                          <div className="text-[11px] text-slate-500">
                            {line.materialName} · Cara {line.spec.visibleFace} · Hash{' '}
                            <span className="font-mono">{line.canonicalHash}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {fmtUy(line.flatWidthMm, 2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {line.spec.lengthMm} × {line.spec.quantity}
                        </td>
                        <td className="py-2.5 px-3 font-semibold">
                          <span
                            className={
                              line.fabricabilityStatus === 'PASS'
                                ? 'text-[#15803D]'
                                : line.fabricabilityStatus === 'REVIEW'
                                ? 'text-[#B45309]'
                                : 'text-[#B91C1C]'
                            }
                          >
                            {line.fabricabilityStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {fmtUy(line.pricing.totalAmount, 2)}
                        </td>
                        <td className="py-2.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={() => onRemoveProjectLine(line.lineId)}
                            aria-label="Quitar renglón"
                            className="p-1 text-slate-400 hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                <span>
                  A_neta: {fmtUy(projectAreaNet, 3)} m² · {projectCuts} cortes · {projectBends} pliegues
                </span>
                <span className="font-semibold text-slate-900">
                  Total estimado: {fmtUy(projectTotal, 2)} {tenant.currency}
                </span>
              </div>
            </div>

            {/* Customer & Delivery Form */}
            <div className="lg:col-span-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Proyecto / Obra
                </label>
                <input
                  required
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nombre</label>
                  <input
                    required
                    type="text"
                    value={customer.name}
                    onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Empresa</label>
                  <input
                    type="text"
                    value={customer.company}
                    onChange={(e) => setCustomer({ ...customer, company: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Teléfono</label>
                  <input
                    required
                    type="text"
                    value={customer.phone}
                    onChange={(e) => setCustomer({ ...customer, phone: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    required
                    type="email"
                    value={customer.email}
                    onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Modalidad entrega
                  </label>
                  <select
                    value={customer.deliveryMode}
                    onChange={(e) =>
                      setCustomer({
                        ...customer,
                        deliveryMode: e.target.value as 'retiro' | 'envio',
                      })
                    }
                    className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs bg-white text-slate-900"
                  >
                    <option value="retiro">Retiro en planta</option>
                    <option value="envio">Envío a obra</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha deseada
                  </label>
                  <input
                    type="date"
                    value={customer.requestedDate}
                    onChange={(e) => setCustomer({ ...customer, requestedDate: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs font-mono text-slate-900"
                  />
                </div>
              </div>

              {customer.deliveryMode === 'envio' && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Dirección de entrega"
                    value={customer.address}
                    onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                  <input
                    type="text"
                    placeholder="Localidad"
                    value={customer.locality}
                    onChange={(e) => setCustomer({ ...customer, locality: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="ui-press w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-40"
              >
                <FileText className="w-4 h-4" />
                {submitting ? 'Congelando presupuesto...' : 'Emitir Cotización Versionada'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Persisted Versioned Quotes History */}
      <section className="wizard-step-enter bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Cotizaciones Versionadas ({tenant.name})
            </h2>
            <p className="text-xs text-slate-500">
              Cambios de tarifa posteriores no alteran presupuestos congelados. Aceptar una versión ISSUED crea una única orden y reserva stock.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs border border-slate-200">
            {['ALL', 'ISSUED', 'REVIEW_REQUIRED', 'ACCEPTED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`ui-press px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                  statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {st === 'ALL' ? 'Todas' : st}
              </button>
            ))}
          </div>
        </div>

        {filteredQuotes.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No hay cotizaciones registradas en este filtro para {tenant.name}.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredQuotes.map((q) => {
              const primaryLine = q.lines[0];
              const matchingLot = stockLots.find(
                (l) => l.skuId === primaryLine?.spec.materialSkuId && l.availableLengthMm > 0
              );

              return (
                <div
                  key={q.id}
                  className="border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono font-semibold text-slate-900">
                        {q.quoteNumber} R{q.revision}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-medium text-slate-800">{q.projectName}</span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-xs font-semibold ${
                          q.status === 'ACCEPTED'
                            ? 'text-[#15803D]'
                            : q.status === 'ISSUED'
                            ? 'text-[#1D4ED8]'
                            : 'text-[#B45309]'
                        }`}
                      >
                        {q.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span>{q.customer.name} ({q.customer.company || 'Particular'})</span>
                      <span>·</span>
                      <span>Vence {q.validUntil}</span>
                      <span>·</span>
                      <span>
                        Política: {q.billingAreaPolicy === 'gross_panel' ? 'Bruto' : 'Neto'}
                      </span>
                      <span>·</span>
                      <span>{q.isFirmPrice ? 'Precio firme' : 'Estimado'}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">
                        {q.lines.length} renglón(es) · Config v{q.configVersion}
                      </span>
                    </div>
                    {matchingLot && q.status === 'ISSUED' && (
                      <p className="text-[11px] font-mono text-slate-500">
                        Lote sugerido para reserva: {matchingLot.code} ({matchingLot.availableLengthMm} mm disp.)
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums text-base font-semibold text-slate-900 mr-2">
                      {fmtUy(q.totals.totalAmount, 2)} {q.currency}
                    </span>

                    <button
                      type="button"
                      onClick={() => generateQuotePdf(tenant, q, activeRole)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      PDF Vectorial
                    </button>

                    {primaryLine && (
                      <button
                        type="button"
                        onClick={() =>
                          onLoadLineToEditor(
                            `${primaryLine.profileName} (Copia)`,
                            primaryLine.templateId,
                            primaryLine.spec
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Repetir
                      </button>
                    )}

                    {isStaff && (q.status === 'REVIEW_REQUIRED' || q.status === 'DRAFT') && (
                      <button
                        type="button"
                        onClick={() => onIssueQuote(q.id, true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Emitir (ISSUED)
                      </button>
                    )}

                    {q.status === 'ISSUED' && (
                      <button
                        type="button"
                        disabled={acceptingId === q.id}
                        onClick={() => handleAccept(q)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#1D4ED8] text-white text-xs font-medium hover:bg-[#1E40AF] disabled:opacity-40 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {acceptingId === q.id ? 'Reservando...' : 'Aprobar y Reservar Stock'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
