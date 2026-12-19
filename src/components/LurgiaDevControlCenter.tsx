import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Plug,
  RefreshCw,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type {
  LurgiaCapabilities,
  LurgiaMicMode,
  LurgiaProvider,
  LurgiaThinkingLevel,
  LurgiaVerbosity,
} from '../agent/useLurgiaVoice';

type DevTab = 'modes' | 'models' | 'mcp' | 'persona' | 'telemetry';

interface LurgiaDevControlCenterProps {
  open: boolean;
  onClose: () => void;
  capabilities: LurgiaCapabilities;
  provider: LurgiaProvider;
  onChangeProvider: (p: LurgiaProvider) => void;
  thinkingLevel: LurgiaThinkingLevel;
  verbosity: LurgiaVerbosity;
  micMode: LurgiaMicMode;
  speechRate: number;
  autoSpeakChat: boolean;
  onToggleAutoSpeakChat: (v: boolean) => void;
  onApplyRuntimeOptions: (next: {
    thinkingLevel?: LurgiaThinkingLevel;
    verbosity?: LurgiaVerbosity;
    micMode?: LurgiaMicMode;
    speechRate?: number;
  }) => void;
  contextSummary: string;
}

export const LurgiaDevControlCenter: React.FC<LurgiaDevControlCenterProps> = ({
  open,
  onClose,
  capabilities,
  provider,
  onChangeProvider,
  thinkingLevel,
  verbosity,
  micMode,
  speechRate,
  autoSpeakChat,
  onToggleAutoSpeakChat,
  onApplyRuntimeOptions,
  contextSummary,
}) => {
  const [tab, setTab] = useState<DevTab>('modes');
  const [telemetry, setTelemetry] = useState<Array<Record<string, unknown>>>([]);
  const [breakers, setBreakers] = useState<Record<string, number>>({});
  const [loadingTel, setLoadingTel] = useState(false);

  const [mcpUrl, setMcpUrl] = useState(() => `${window.location.origin}/api/mcp`);
  const [mcpResult, setMcpResult] = useState<string | null>(null);
  const [mcpLoading, setMcpLoading] = useState(false);

  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    setLoadingTel(true);
    try {
      const res = await fetch('/api/admin/telemetry');
      const json = await res.json();
      if (res.ok && json?.ok) {
        setTelemetry(json.data.recent || []);
        setBreakers(json.data.circuitBreakers || {});
      }
    } catch {
      // Ignore
    } finally {
      setLoadingTel(false);
    }
  }, []);

  useEffect(() => {
    if (open && tab === 'telemetry') {
      void loadTelemetry();
    }
  }, [open, tab, loadTelemetry]);

  if (!open || !capabilities.isLocalAdmin) return null;

  const handleDiscoverMcp = async () => {
    setMcpLoading(true);
    setMcpResult(null);
    try {
      const res = await fetch('/api/admin/mcp/discover', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpointUrl: mcpUrl }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setMcpResult(`Error: ${json?.error?.message || res.statusText}`);
      } else {
        const toolsList = Array.isArray(json.data?.tools) ? json.data.tools : [];
        setMcpResult(
          `Conectado a ${json.data?.serverInfo?.name || 'MCP'} (${json.data?.protocolVersion}) · ${toolsList.length} herramientas: ${toolsList
            .map((t: { name?: string }) => t.name)
            .join(', ')}`
        );
      }
    } catch (err) {
      setMcpResult(err instanceof Error ? err.message : 'Fallo conectando a MCP.');
    } finally {
      setMcpLoading(false);
    }
  };

  const handleSaveFeedback = async () => {
    if (!feedbackNote.trim()) return;
    setFeedbackStatus(null);
    try {
      const res = await fetch('/api/admin/dev-feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ note: feedbackNote.trim(), category: 'lurgia-dev' }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setFeedbackNote('');
        setFeedbackStatus('Nota guardada en logs/lurgia-dev-feedback.jsonl');
      } else {
        setFeedbackStatus(json?.error?.message || 'Error guardando nota.');
      }
    } catch {
      setFeedbackStatus('Error de red al guardar nota DEV.');
    }
  };

  const TABS: Array<{ id: DevTab; label: string; icon: React.ReactNode }> = [
    { id: 'modes', label: 'Modos', icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'models', label: 'Modelos y Esfuerzo', icon: <Cpu className="w-3.5 h-3.5" /> },
    { id: 'mcp', label: 'Herramientas y MCP', icon: <Plug className="w-3.5 h-3.5" /> },
    { id: 'persona', label: 'Reglas y Planta', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'telemetry', label: 'Telemetría DEV', icon: <Activity className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#0B111A]/95 text-slate-100 shadow-2xl overflow-hidden backdrop-blur-xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-white/5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-300">
              <Wrench className="w-3.5 h-3.5" />
            </span>
            <div>
              <h3 className="text-sm font-bold tracking-tight text-white">
                Centro de Control DEV · Lurgia
              </h3>
              <p className="text-[11px] text-slate-400 font-mono">
                LOOPBACK LOCALHOST ACTIVO · FAIL-CLOSED GATE VERIFICADO
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Cerrar Centro DEV"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1 px-4 py-2 border-b border-white/10 bg-black/25">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'bg-[#1D4ED8] text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="p-4 max-h-[65vh] overflow-y-auto thin-scroll space-y-4 text-xs">
          {tab === 'modes' && (
            <div className="space-y-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5">
                  Modo de Micrófono
                </p>
                <div className="flex gap-2">
                  {(
                    [
                      ['ptt', 'Push-to-Talk (Pulsar para hablar)'],
                      ['handsfree', 'Manos Libres (Llamada continua)'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onApplyRuntimeOptions({ micMode: val })}
                      className={`px-3 py-2 rounded-md border text-xs font-medium ${
                        micMode === val
                          ? 'bg-[#1D4ED8]/25 border-[#3B82F6] text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5">
                  Verbosidad y Detalle Técnico
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['concise', 'Concisa (Taller rápido)'],
                      ['balanced', 'Equilibrada (es-UY)'],
                      ['technical', 'Técnica (K, OSSB, Rutas)'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onApplyRuntimeOptions({ verbosity: val })}
                      className={`px-3 py-1.5 rounded-md border text-xs font-medium ${
                        verbosity === val
                          ? 'bg-[#1D4ED8]/25 border-[#3B82F6] text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between p-3 rounded-lg border border-white/10 bg-white/5 cursor-pointer">
                <span>
                  <span className="font-semibold text-white block">
                    Locución automática en mensajes de Chat
                  </span>
                  <span className="text-slate-400 text-[11px]">
                    Narra las respuestas de texto con Gemini Flash TTS cuando no estás en llamada Live.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={autoSpeakChat}
                  onChange={(e) => onToggleAutoSpeakChat(e.target.checked)}
                  className="w-4 h-4 accent-[#3B82F6]"
                />
              </label>
            </div>
          )}

          {tab === 'models' && (
            <div className="space-y-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5">
                  Proveedor de Voz y Razonamiento
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['gemini-live', 'Gemini 4 Live (Bidireccional PCM)'],
                      ['gemini-text-tts', 'Gemini Hydrogen + Flash TTS'],
                      [
                        'haru-local',
                        `Haru Neural Local (${capabilities.haruAvailable ? 'Socket OK' : 'Offline'})`,
                      ],
                      ['native-speech', 'Dictado + Voz Navegador'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onChangeProvider(val)}
                      className={`p-2.5 rounded-md border text-left font-medium ${
                        provider === val
                          ? 'bg-[#1D4ED8]/25 border-[#3B82F6] text-white'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5">
                  Nivel de Pensamiento (Hot-Update en Vivo)
                </p>
                <div className="flex gap-2">
                  {(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => onApplyRuntimeOptions({ thinkingLevel: lvl })}
                      className={`px-3 py-1.5 rounded-md border font-mono text-xs ${
                        thinkingLevel === lvl
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'border-white/10 bg-white/5 text-slate-300'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5">
                  Velocidad de Salida de Voz
                </p>
                <div className="flex gap-2">
                  {[0.85, 1.0, 1.15, 1.3].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => onApplyRuntimeOptions({ speechRate: rate })}
                      className={`px-3 py-1.5 rounded-md border font-mono text-xs ${
                        Math.abs(speechRate - rate) < 0.01
                          ? 'bg-[#1D4ED8]/30 border-[#3B82F6] text-white'
                          : 'border-white/10 bg-white/5 text-slate-300'
                      }`}
                    >
                      {rate}×
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-lg border border-emerald-500/25 bg-emerald-950/25 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-[11px] text-emerald-100/90">
                  Credenciales protegidas en el servidor (`process.env`): Gemini{' '}
                  <strong>{capabilities.aiConfigured ? 'Configurado' : 'No configurado'}</strong>.
                  Nunca se solicitan ni exponen claves API en el navegador.
                </div>
              </div>
            </div>
          )}

          {tab === 'mcp' && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg border border-white/10 bg-white/5 space-y-2">
                <p className="font-semibold text-white">
                  Descubrimiento MCP Saliente (JSON-RPC 2.0)
                </p>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={mcpUrl}
                    onChange={(e) => setMcpUrl(e.target.value)}
                    className="flex-1 rounded-md border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs font-mono text-white"
                    placeholder="http://localhost:3000/api/mcp"
                  />
                  <button
                    type="button"
                    onClick={handleDiscoverMcp}
                    disabled={mcpLoading}
                    className="px-3 py-1.5 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold disabled:opacity-50"
                  >
                    {mcpLoading ? 'Probando...' : 'Probar / Descubrir'}
                  </button>
                </div>
                {mcpResult && (
                  <p className="text-[11px] font-mono text-emerald-300 bg-black/40 p-2 rounded border border-white/10">
                    {mcpResult}
                  </p>
                )}
              </div>

              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5">
                  Contrato Canónico Validado (13 Herramientas)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {[
                    'control_workspace_view',
                    'select_profile_template',
                    'configure_profile_geometry',
                    'configure_sheet_material',
                    'undo_last_change',
                    'redo_last_change',
                    'inspect_current_project',
                    'get_live_quote_summary',
                    'check_catalog_stock',
                    'add_line_to_budget',
                    'create_quote_snapshot',
                    'accept_quote_and_create_order',
                    'inspect_agent_telemetry (DEV)',
                  ].map((name) => (
                    <div
                      key={name}
                      className="px-2.5 py-1.5 rounded bg-white/5 border border-white/10 text-slate-200"
                    >
                      {name}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'persona' && (
            <div className="space-y-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Snapshot de Contexto Inyectado a Lurgia
              </p>
              <pre className="p-3 rounded-lg bg-black/50 border border-white/10 font-mono text-[11px] text-slate-200 whitespace-pre-wrap leading-relaxed">
                {contextSummary}
              </pre>
            </div>
          )}

          {tab === 'telemetry' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  Ring Buffer (Últimos 15 de 30 eventos)
                </p>
                <button
                  type="button"
                  onClick={loadTelemetry}
                  className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingTel ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
              </div>

              {Object.keys(breakers).length > 0 && (
                <div className="p-2 rounded border border-amber-500/30 bg-amber-500/10 text-amber-200 font-mono text-[11px]">
                  Disyuntores activos: {JSON.stringify(breakers)}
                </div>
              )}

              <div className="space-y-1.5 max-h-48 overflow-y-auto thin-scroll">
                {telemetry.length === 0 ? (
                  <p className="text-slate-400 text-[11px]">Sin ejecuciones registradas aún.</p>
                ) : (
                  telemetry.map((ev, i) => (
                    <div
                      key={String(ev.id || i)}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded bg-white/5 border border-white/10 font-mono text-[11px]"
                    >
                      <span className="text-slate-200">
                        [{String(ev.source || 'tool')}] {String(ev.tool || 'chat')}
                      </span>
                      <span className={ev.ok === false ? 'text-rose-400' : 'text-emerald-400'}>
                        {ev.durationMs !== undefined ? `${ev.durationMs}ms` : 'ok'}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="pt-2 border-t border-white/10 space-y-2">
                <p className="text-[11px] font-semibold text-slate-300">
                  Registrar Nota de Diagnóstico DEV
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={feedbackNote}
                    onChange={(e) => setFeedbackNote(e.target.value)}
                    placeholder="Ej. Verificar respuesta con chapa Prepintado Grafito..."
                    className="flex-1 rounded-md border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveFeedback}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#1D4ED8] text-white font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Guardar
                  </button>
                </div>
                {feedbackStatus && (
                  <p className="text-[11px] text-emerald-300 font-mono">{feedbackStatus}</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
