import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileDown,
  PackageCheck,
  Truck,
} from 'lucide-react';
import type { SalesOrder, TenantConfig } from '../domain/types';
import { generateQualityDeliveryPdf } from '../services/pdfGenerator';
import { TemplateThumbnailSvg } from './CadSection2DEditor';

function fmtUy(n: number, dec = 0): string {
  return new Intl.NumberFormat('es-UY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  }).format(n);
}

function getClientStageIndex(order: SalesOrder): number {
  if (order.status === 'DELIVERED' || order.status === 'PARTIAL_DELIVERED') return 5;
  if (order.status === 'READY' || order.status === 'PARTIAL_READY') return 4;
  if (order.cutOp?.status === 'DONE' || order.bendOp?.status === 'DONE') return 3;
  if (order.technicalRelease) return 2;
  return 1;
}

function getClientStatusLabel(order: SalesOrder): { label: string; tone: string } {
  if (order.superseded) return { label: 'Revisión reemplazada', tone: 'text-[#B91C1C]' };
  switch (order.status) {
    case 'DELIVERED':
      return { label: 'Entregado completo', tone: 'text-[#15803D]' };
    case 'PARTIAL_DELIVERED':
      return { label: 'Entrega parcial realizada', tone: 'text-[#15803D]' };
    case 'READY':
    case 'PARTIAL_READY':
      return { label: 'Listo para retiro / envío', tone: 'text-[#15803D]' };
    case 'IN_PRODUCTION':
      return {
        label: order.cutOp?.status === 'DONE' ? 'En plegadora y calidad' : 'En corte de guillotina',
        tone: 'text-[#1D4ED8]',
      };
    case 'PLANNED':
    case 'RELEASED':
      return { label: 'Programado en planta', tone: 'text-[#1D4ED8]' };
    case 'PENDING_STOCK':
      return { label: 'Confirmando disponibilidad de chapa', tone: 'text-[#B45309]' };
    default:
      return { label: 'Confirmado · En revisión técnica', tone: 'text-slate-700' };
  }
}

const CLIENT_STAGES = [
  { step: 1, label: 'Confirmado' },
  { step: 2, label: 'Técnica' },
  { step: 3, label: 'Corte y Plegado' },
  { step: 4, label: 'Calidad OK' },
  { step: 5, label: 'Entregado' },
];

interface ClientOrdersViewProps {
  tenant: TenantConfig;
  orders: SalesOrder[];
  onGoToBudget: () => void;
}

export const ClientOrdersView: React.FC<ClientOrdersViewProps> = ({
  tenant,
  orders,
  onGoToBudget,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(orders[0]?.id ?? null);

  return (
    <div className="wizard-step-enter bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Mis Pedidos en Fabricación ({tenant.name})
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Seguimiento en tiempo real del estado de tus piezas en planta, entregas parciales y remitos.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToBudget}
          className="ui-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          <PackageCheck className="w-3.5 h-3.5 text-[#1D4ED8]" />
          Ir a Mis Presupuestos
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="py-10 text-center space-y-3">
          <Truck className="w-8 h-8 text-slate-300 mx-auto" />
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Aún no tenés pedidos en producción
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Cuando apruebes un presupuesto en <strong>Mi Presupuesto</strong>, vas a poder seguir paso a paso su avance acá.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const isOpen = expandedId === order.id;
            const stageIdx = getClientStageIndex(order);
            const statusMeta = getClientStatusLabel(order);
            const totalQty = order.lines.reduce((s, l) => s + l.spec.quantity, 0);
            const deliveredQty = (order.deliveries || []).reduce((s, d) => s + d.qtyDelivered, 0);

            return (
              <div
                key={order.id}
                className="border border-slate-200 rounded-xl overflow-hidden bg-white"
              >
                {/* Minimized 1-line summary header */}
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : order.id)}
                  className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900">
                          {order.orderNumber} R{order.revision}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-slate-800 truncate">
                          {order.projectName}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className={`font-semibold ${statusMeta.tone}`}>
                          {statusMeta.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                        {order.lines.length} {order.lines.length === 1 ? 'ítem' : 'ítems'} ·{' '}
                        {deliveredQty}/{totalQty} piezas entregadas ·{' '}
                        {order.customer.deliveryMode === 'envio' ? 'Envío a obra' : 'Retiro en planta'}
                      </div>
                    </div>
                  </div>

                  <span className="text-xs font-mono text-slate-500 shrink-0">
                    Presupuesto {order.quoteNumber}
                  </span>
                </button>

                {/* Expanded Milestone Stepper + Pieces + Delivery Receipts */}
                {isOpen && (
                  <div className="px-4 pb-4 pt-3 border-t border-slate-200 bg-slate-50/60 space-y-4">
                    {/* Customer 5-Stage Progress Bar */}
                    <div className="grid grid-cols-5 gap-1.5">
                      {CLIENT_STAGES.map((st) => {
                        const completed = stageIdx >= st.step;
                        return (
                          <div key={st.step} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                completed ? 'bg-[#1D4ED8]' : 'bg-slate-200'
                              }`}
                            />
                            <div className="flex items-center gap-1 text-[11px]">
                              {completed && <Check className="w-3 h-3 text-[#1D4ED8] shrink-0" />}
                              <span
                                className={`truncate ${
                                  completed ? 'font-semibold text-slate-900' : 'text-slate-400'
                                }`}
                              >
                                {st.label}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Pieces in Order */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {order.lines.map((line) => (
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

                    {/* Deliveries & Downloadable Receipt */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-slate-600">
                        {order.deliveries && order.deliveries.length > 0
                          ? `Último remito: ${order.deliveries[order.deliveries.length - 1].qtyDelivered} uds recibidas por ${order.deliveries[order.deliveries.length - 1].receiverName}.`
                          : 'Aún sin remitos emitidos — coordinaremos entrega al finalizar calidad.'}
                      </span>
                      {(order.qaRecord || (order.deliveries && order.deliveries.length > 0)) && (
                        <button
                          type="button"
                          onClick={() => generateQualityDeliveryPdf(tenant, order)}
                          className="ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium hover:bg-slate-50"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          Descargar Remito / Calidad PDF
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
    </div>
  );
};
