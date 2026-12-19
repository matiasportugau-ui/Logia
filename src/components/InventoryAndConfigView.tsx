import React, { useEffect, useState } from 'react';
import { PackagePlus, Save, ShieldCheck } from 'lucide-react';
import type {
  AuditEventRecord,
  BillingAreaPolicy,
  RoleType,
  StockLot,
  StockMovement,
  TenantConfig,
} from '../domain/types';
import { verifyCrossTenantIsolationLive } from '../services/firestoreRepo';

interface InventoryAndConfigViewProps {
  tenant: TenantConfig;
  activeRole: RoleType;
  stockLots: StockLot[];
  stockMovements: StockMovement[];
  auditEvents: AuditEventRecord[];
  onAdjustStock: (
    lot: StockLot,
    deltaMm: number,
    type: StockMovement['type'],
    reason: string
  ) => Promise<void>;
  onPublishTenantConfig: (nextTenant: TenantConfig) => Promise<void>;
}

export const InventoryAndConfigView: React.FC<InventoryAndConfigViewProps> = ({
  tenant,
  activeRole,
  stockLots,
  stockMovements,
  auditEvents,
  onAdjustStock,
  onPublishTenantConfig,
}) => {
  const [subTab, setSubTab] = useState<'inventory' | 'config' | 'audit'>('inventory');
  const [draftConfig, setDraftConfig] = useState<TenantConfig>(tenant);
  const [selectedLotId, setSelectedLotId] = useState<string>(stockLots[0]?.id || '');
  const [adjustDelta, setAdjustDelta] = useState<number>(10000);
  const [adjustReason, setAdjustReason] = useState<string>('Ingreso de bobina reposición DEMO');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isolationResult, setIsolationResult] = useState<{
    blocked: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    setDraftConfig(tenant);
  }, [tenant]);

  useEffect(() => {
    if (!stockLots.some((l) => l.id === selectedLotId) && stockLots[0]) {
      setSelectedLotId(stockLots[0].id);
    }
  }, [stockLots, selectedLotId]);

  const canEditConfig = activeRole === 'tenant_admin';

  const handleSaveConfig = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onPublishTenantConfig(draftConfig);
      setFeedback(
        `Configuración v${draftConfig.configVersion + 1} publicada en Firestore para ${draftConfig.name}. Las cotizaciones y órdenes anteriores conservan su snapshot intacto.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error guardando configuración.');
    } finally {
      setSaving(false);
    }
  };

  const handleStockReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const lot = stockLots.find((l) => l.id === selectedLotId);
    if (!lot) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onAdjustStock(
        lot,
        adjustDelta,
        adjustDelta >= 0 ? 'receipt' : 'adjustment',
        adjustReason
      );
      setFeedback(`Movimiento registrado en libro mayor para ${lot.code}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error ajustando inventario.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg text-xs">
          {(
            [
              ['inventory', 'Inventario Finito'],
              ['config', 'Configuración de Planta y Tarifas'],
              ['audit', 'Auditoría y Aislamiento'],
            ] as ['inventory' | 'config' | 'audit', string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`ui-press px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                subTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="text-xs font-mono text-slate-500">
          {tenant.name} · Config v{tenant.configVersion}
        </span>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg border border-blue-200 bg-blue-50 text-xs text-blue-950">
          {feedback}
        </div>
      )}

      {/* INVENTORY TAB */}
      {subTab === 'inventory' && (
        <div className="wizard-step-enter grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Lotes Finitos de Bobina, Chapa y Retazos ({tenant.name})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                  <tr>
                    <th className="py-2 px-3">Lote / Tipo</th>
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3 text-right">Ancho (mm)</th>
                    <th className="py-2 px-3 text-right">Disponible (mm)</th>
                    <th className="py-2 px-3 text-right">Reservado (mm)</th>
                    <th className="py-2 px-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {stockLots.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{l.code}</div>
                        <div className="font-sans text-[11px] text-slate-500">
                          {l.lotType} · {l.location}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-sans text-slate-700">{l.skuId}</td>
                      <td className="py-2.5 px-3 text-right">{l.widthMm}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                        {l.availableLengthMm}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[#1D4ED8]">
                        {l.reservedLengthMm}
                      </td>
                      <td className="py-2.5 px-3 font-sans font-semibold">
                        <span
                          className={
                            l.status === 'AVAILABLE'
                              ? 'text-[#15803D]'
                              : l.status === 'LOW'
                              ? 'text-[#B45309]'
                              : 'text-[#B91C1C]'
                          }
                        >
                          {l.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-4">
            <form
              onSubmit={handleStockReceipt}
              className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs"
            >
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <PackagePlus className="w-4 h-4 text-[#1D4ED8]" />
                Ingreso / Ajuste de Lote
              </h3>
              <label className="block">
                <span className="text-slate-600">Lote</span>
                <select
                  value={selectedLotId}
                  onChange={(e) => setSelectedLotId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 bg-white font-mono"
                >
                  {stockLots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} ({l.availableLengthMm} mm)
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-slate-600">Variación de largo (+ ingreso / - ajuste mm)</span>
                <input
                  type="number"
                  step={1000}
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">Motivo auditable</span>
                <input
                  required
                  type="text"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                />
              </label>
              <button
                type="submit"
                disabled={saving || activeRole === 'client'}
                className="w-full py-2 rounded-md bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-40"
              >
                Registrar Movimiento Append-Only
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Últimos movimientos de stock ({stockMovements.length})
              </h3>
              <div className="space-y-1.5 max-h-56 overflow-y-auto text-[11px]">
                {stockMovements.length === 0 ? (
                  <p className="text-slate-500">Sin movimientos registrados aún.</p>
                ) : (
                  stockMovements.map((m) => (
                    <div key={m.id} className="border-b border-slate-100 pb-1.5">
                      <div className="flex justify-between font-mono">
                        <span className="font-semibold text-slate-800">{m.type.toUpperCase()}</span>
                        <span className={m.deltaLengthMm >= 0 ? 'text-[#15803D]' : 'text-[#B45309]'}>
                          {m.deltaLengthMm >= 0 ? '+' : ''}
                          {m.deltaLengthMm} mm
                        </span>
                      </div>
                      <p className="text-slate-500">{m.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TENANT CONFIGURATION TAB */}
      {subTab === 'config' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Configuración Versionada de Máquinas, Bobina y Tarifario ({draftConfig.name})
              </h2>
              <p className="text-slate-500">
                Modificá largos útiles (ej. 2440 vs 3000 mm), ancho de bobina o tarifas UYU/USD y publicá una nueva versión para ver el recálculo inmediato sin alterar pedidos históricos.
              </p>
            </div>
            <button
              type="button"
              disabled={!canEditConfig || saving}
              onClick={handleSaveConfig}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1D4ED8] text-white font-medium hover:bg-[#1E40AF] disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Publicando...' : `Publicar Configuración v${draftConfig.configVersion + 1}`}
            </button>
          </div>

          {!canEditConfig && (
            <p className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
              Solo el rol <strong>Admin de Empresa</strong> puede publicar cambios de configuración. Cambiá el rol en la barra superior para editar.
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Machines */}
            <div className="space-y-3">
              <h3 className="font-semibold text-slate-900">Maquinaria (Largos útiles en mm)</h3>
              {draftConfig.machines.map((m, idx) => (
                <div key={m.id} className="p-3 border border-slate-200 rounded-md space-y-2">
                  <div className="font-semibold text-slate-800">{m.name}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-slate-500">Largo máx. (mm)</span>
                      <input
                        type="number"
                        value={m.maxLengthMm}
                        onChange={(e) => {
                          const next = [...draftConfig.machines];
                          next[idx] = { ...m, maxLengthMm: Number(e.target.value) || 0 };
                          setDraftConfig({ ...draftConfig, machines: next });
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-500">Espesor máx. (mm)</span>
                      <input
                        type="number"
                        step="0.1"
                        value={m.maxThicknessMm}
                        onChange={(e) => {
                          const next = [...draftConfig.machines];
                          next[idx] = { ...m, maxThicknessMm: Number(e.target.value) || 0 };
                          setDraftConfig({ ...draftConfig, machines: next });
                        }}
                        className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                      />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.hasCertifiedLoadTable}
                      onChange={(e) => {
                        const next = [...draftConfig.machines];
                        next[idx] = { ...m, hasCertifiedLoadTable: e.target.checked };
                        setDraftConfig({ ...draftConfig, machines: next });
                      }}
                    />
                    Tabla de carga del fabricante homologada (si falta → REVIEW)
                  </label>
                </div>
              ))}
            </div>

            {/* Nesting & Coil */}
            <div className="space-y-3">
              <h3 className="font-semibold text-slate-900">Bobina y Política de Corte FFD</h3>
              <div className="p-3 border border-slate-200 rounded-md space-y-2.5">
                <label className="block">
                  <span className="text-slate-500">Ancho nominal bobina (mm)</span>
                  <input
                    type="number"
                    value={draftConfig.nestingPolicy.coilNominalWidthMm}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        nestingPolicy: {
                          ...draftConfig.nestingPolicy,
                          coilNominalWidthMm: Number(e.target.value) || 1220,
                        },
                      })
                    }
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-slate-500">Margen izq. (mm)</span>
                    <input
                      type="number"
                      value={draftConfig.nestingPolicy.marginLeftMm}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          nestingPolicy: {
                            ...draftConfig.nestingPolicy,
                            marginLeftMm: Number(e.target.value) || 0,
                          },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-500">Margen der. (mm)</span>
                    <input
                      type="number"
                      value={draftConfig.nestingPolicy.marginRightMm}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          nestingPolicy: {
                            ...draftConfig.nestingPolicy,
                            marginRightMm: Number(e.target.value) || 0,
                          },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="text-slate-500">Retazo mínimo recuperable (mm)</span>
                  <input
                    type="number"
                    value={draftConfig.nestingPolicy.minRecoverableRemnantMm}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        nestingPolicy: {
                          ...draftConfig.nestingPolicy,
                          minRecoverableRemnantMm: Number(e.target.value) || 0,
                        },
                      })
                    }
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1.5 font-mono"
                  />
                </label>
              </div>
            </div>

            {/* Tariffs */}
            <div className="space-y-3">
              <h3 className="font-semibold text-slate-900">Tarifario ({draftConfig.tariff.currency})</h3>
              <div className="p-3 border border-slate-200 rounded-md space-y-2.5">
                <label className="block">
                  <span className="text-slate-500">Política de área facturable</span>
                  <select
                    value={draftConfig.tariff.billingAreaPolicy}
                    onChange={(e) =>
                      setDraftConfig({
                        ...draftConfig,
                        tariff: {
                          ...draftConfig.tariff,
                          billingAreaPolicy: e.target.value as BillingAreaPolicy,
                        },
                      })
                    }
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1.5 bg-white"
                  >
                    <option value="net">Área neta desarrollada (m²)</option>
                    <option value="gross_panel">Área bruta de panel consumido (m²)</option>
                    <option value="net_with_waste">Área neta × factor merma</option>
                  </select>
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="block">
                    <span className="text-slate-500">Tarifa / m²</span>
                    <input
                      type="number"
                      value={draftConfig.tariff.ratePerM2}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          tariff: { ...draftConfig.tariff, ratePerM2: Number(e.target.value) || 0 },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-500">Tarifa / corte</span>
                    <input
                      type="number"
                      value={draftConfig.tariff.ratePerCut}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          tariff: { ...draftConfig.tariff, ratePerCut: Number(e.target.value) || 0 },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-500">Tarifa / pliegue</span>
                    <input
                      type="number"
                      value={draftConfig.tariff.ratePerBend}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          tariff: {
                            ...draftConfig.tariff,
                            ratePerBend: Number(e.target.value) || 0,
                          },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-slate-500">Preparación fija</span>
                    <input
                      type="number"
                      value={draftConfig.tariff.setupFee}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          tariff: { ...draftConfig.tariff, setupFee: Number(e.target.value) || 0 },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-500">Impuesto (%)</span>
                    <input
                      type="number"
                      value={draftConfig.tariff.taxRatePct}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          tariff: { ...draftConfig.tariff, taxRatePct: Number(e.target.value) || 0 },
                        })
                      }
                      className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AUDIT & TENANT ISOLATION TAB */}
      {subTab === 'audit' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Verificación en Vivo de Aislamiento Multi-Tenant (Firestore Rules)
              </h2>
              <p className="text-xs text-slate-500">
                Ejecuta un intento de lectura real contra un tenant ajeno no autorizado para comprobar bloqueo PERMISSION_DENIED en servidor.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await verifyCrossTenantIsolationLive();
                setIsolationResult(res);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
            >
              <ShieldCheck className="w-4 h-4" />
              Probar Aislamiento Cross-Tenant
            </button>
          </div>

          {isolationResult && (
            <div
              className={`p-3 rounded-md border text-xs font-mono ${
                isolationResult.blocked
                  ? 'bg-green-50 border-green-200 text-green-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {isolationResult.blocked ? 'PASS (BLOQUEADO): ' : 'FAIL: '}
              {isolationResult.message}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Registro de Auditoría Inmutable ({auditEvents.length} eventos)
              </h3>
            </div>
            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {auditEvents.map((ev) => (
                <div key={ev.id} className="px-4 py-2.5 text-xs flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{ev.action}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-700">{ev.summary}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {ev.actorEmail} ({ev.actorRole})
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
