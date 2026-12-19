import React, { useEffect, useRef, useState } from 'react';
import {
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  SlidersHorizontal,
  Undo2,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { buildProjectContextSummary, type LurgiaWorkspaceSnapshot } from '../agent/lurgiaActionBus';
import {
  useLurgiaVoice,
  type LurgiaProvider,
  type LurgiaThinkingLevel,
} from '../agent/useLurgiaVoice';
import { LurgiaDevControlCenter } from './LurgiaDevControlCenter';

const AVATAR_INSPECTING = '/assets/aistudio/image_95ea3e6b.png';
const AVATAR_SWATCHING = '/assets/aistudio/image_cd23f840.png';

const STATUS_LABELS: Record<string, string> = {
  idle: 'Lista para asistir',
  connecting: 'Conectando voz...',
  listening: 'Escuchando...',
  thinking: 'Calculando...',
  speaking: 'Hablando...',
  acting: 'Operando app...',
};

const QUICK_PROMPTS = [
  'Armame un Canal U 50×100×50',
  'Pasá a chapa galvanizada 1 mm y cotizá',
  'Sumalo al presupuesto y creá el pedido',
];

export const LurgiaCopilot: React.FC<{ snapshot: LurgiaWorkspaceSnapshot }> = ({ snapshot }) => {
  const voice = useLurgiaVoice(snapshot);
  const [open, setOpen] = useState(false);
  const [devCenterOpen, setDevCenterOpen] = useState(false);
  const [inputText, setInputText] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, voice.messages.length]);

  const avatarSrc = voice.mood === 'swatching' ? AVATAR_SWATCHING : AVATAR_INSPECTING;
  const ringClass =
    voice.status === 'listening'
      ? 'ring-2 ring-emerald-400 animate-pulse'
      : voice.status === 'speaking'
      ? 'ring-2 ring-sky-400'
      : voice.status === 'thinking' || voice.status === 'acting'
      ? 'ring-2 ring-amber-400 animate-pulse'
      : 'ring-1 ring-white/25';

  const handleSend = () => {
    if (!inputText.trim()) return;
    const msg = inputText;
    setInputText('');
    void voice.sendTextMessage(msg);
  };

  return (
    <>
      <LurgiaDevControlCenter
        open={devCenterOpen}
        onClose={() => setDevCenterOpen(false)}
        capabilities={voice.capabilities}
        provider={voice.provider}
        onChangeProvider={(p) => voice.setProvider(p)}
        thinkingLevel={voice.thinkingLevel}
        verbosity={voice.verbosity}
        micMode={voice.micMode}
        speechRate={voice.speechRate}
        autoSpeakChat={voice.autoSpeakChat}
        onToggleAutoSpeakChat={voice.setAutoSpeakChat}
        onApplyRuntimeOptions={voice.applyRuntimeOptions}
        contextSummary={buildProjectContextSummary(snapshot)}
      />

      <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2.5">
        {open && (
          <section
            aria-label="Asistente Lurgia"
            className="w-[calc(100vw-24px)] sm:w-[410px] max-h-[78vh] flex flex-col rounded-2xl border border-slate-700/80 bg-[#0B111A]/95 text-slate-100 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] backdrop-blur-xl overflow-hidden"
          >
            {/* Header with Lurgia Character Portrait & Live Controls */}
            <div className="px-3.5 py-2.5 border-b border-white/10 bg-gradient-to-r from-[#111926] via-[#0B111A] to-[#111926] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`relative w-11 h-11 rounded-full overflow-hidden shrink-0 bg-radial from-slate-200 via-slate-400 to-slate-800 ${ringClass}`}
                >
                  <img
                    src={avatarSrc}
                    alt="Lurgia"
                    className="w-full h-full object-cover object-top scale-105"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-white tracking-tight">Lurgia</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-sky-300">
                      {STATUS_LABELS[voice.status] || voice.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                    <span>
                      {voice.liveConnected ? 'LIVE 16/24k' : 'CHAT + VOZ'}
                    </span>
                    {voice.latencyMs !== null && (
                      <span className="text-emerald-400">⚡ {voice.latencyMs}ms</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {voice.capabilities.isLocalAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextDev = !voice.devMode;
                      voice.applyRuntimeOptions({ devMode: nextDev });
                      if (nextDev) setDevCenterOpen(true);
                    }}
                    title="Panel técnico DEV (solo localhost)"
                    className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition-colors ${
                      voice.devMode
                        ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                        : 'bg-white/5 border-white/15 text-slate-300 hover:text-white'
                    }`}
                  >
                    DEV
                  </button>
                )}
                {voice.capabilities.isLocalAdmin && voice.devMode && (
                  <button
                    type="button"
                    onClick={() => setDevCenterOpen(true)}
                    title="Abrir Centro de Control DEV"
                    className="p-1.5 rounded-md bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Minimizar Lurgia"
                  className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Inline Tactical HUD Bar (Provider, Effort, Speed, AutoSpeak) */}
            <div className="px-3 py-1.5 border-b border-white/10 bg-black/30 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono">
              <select
                aria-label="Modo de voz"
                value={voice.provider}
                onChange={(e) => voice.setProvider(e.target.value as LurgiaProvider)}
                className="rounded bg-white/10 border border-white/15 px-1.5 py-0.5 text-slate-200 outline-none"
              >
                <option value="gemini-live" className="bg-[#0B111A]">
                  Gemini Live
                </option>
                <option value="gemini-text-tts" className="bg-[#0B111A]">
                  Chat + TTS
                </option>
                {voice.capabilities.isLocalAdmin && (
                  <option value="haru-local" className="bg-[#0B111A]">
                    Haru Local
                  </option>
                )}
                <option value="native-speech" className="bg-[#0B111A]">
                  Navegador
                </option>
              </select>

              <div className="flex items-center gap-1">
                <span className="text-slate-400">Esfuerzo:</span>
                <select
                  aria-label="Nivel de esfuerzo"
                  value={voice.thinkingLevel}
                  onChange={(e) =>
                    voice.applyRuntimeOptions({
                      thinkingLevel: e.target.value as LurgiaThinkingLevel,
                    })
                  }
                  className="rounded bg-white/10 border border-white/15 px-1.5 py-0.5 text-slate-200 outline-none"
                >
                  <option value="MINIMAL" className="bg-[#0B111A]">
                    Min
                  </option>
                  <option value="LOW" className="bg-[#0B111A]">
                    Low
                  </option>
                  <option value="MEDIUM" className="bg-[#0B111A]">
                    Med
                  </option>
                  <option value="HIGH" className="bg-[#0B111A]">
                    High
                  </option>
                </select>
              </div>

              <select
                aria-label="Velocidad de voz"
                value={String(voice.speechRate)}
                onChange={(e) =>
                  voice.applyRuntimeOptions({ speechRate: Number(e.target.value) })
                }
                className="rounded bg-white/10 border border-white/15 px-1.5 py-0.5 text-slate-200 outline-none"
              >
                <option value="0.85" className="bg-[#0B111A]">
                  0.85×
                </option>
                <option value="1" className="bg-[#0B111A]">
                  1.0×
                </option>
                <option value="1.15" className="bg-[#0B111A]">
                  1.15×
                </option>
                <option value="1.3" className="bg-[#0B111A]">
                  1.3×
                </option>
              </select>

              <button
                type="button"
                onClick={() => voice.setAutoSpeakChat((v) => !v)}
                title={voice.autoSpeakChat ? 'Voz en chat activa' : 'Silenciar lectura chat'}
                className={`p-1 rounded border ${
                  voice.autoSpeakChat
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-300'
                    : 'border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {voice.autoSpeakChat ? (
                  <Volume2 className="w-3 h-3" />
                ) : (
                  <VolumeX className="w-3 h-3" />
                )}
              </button>
            </div>

            {voice.errorBanner && (
              <div className="px-3 py-1.5 bg-rose-950/70 border-b border-rose-500/40 text-rose-200 text-[11px] flex items-center justify-between gap-2">
                <span>{voice.errorBanner}</span>
                <button
                  type="button"
                  onClick={() => voice.setErrorBanner(null)}
                  className="text-rose-300 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Conversation + Tool Action Audit Stream */}
            <div
              ref={scrollRef}
              className="flex-1 overflow-y-auto thin-scroll p-3 space-y-2.5 text-xs min-h-[210px]"
            >
              {voice.messages.map((m) => {
                if (m.role === 'tool') {
                  return (
                    <div
                      key={m.id}
                      className={`px-2.5 py-2 rounded-lg border text-[11px] flex items-start justify-between gap-2 ${
                        m.ok === false
                          ? 'bg-rose-950/40 border-rose-500/30 text-rose-200'
                          : 'bg-emerald-950/35 border-emerald-500/30 text-emerald-100'
                      }`}
                    >
                      <div className="flex items-start gap-1.5 min-w-0">
                        <Wrench className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" />
                        <div className="min-w-0">
                          {m.toolName && (
                            <span className="font-mono text-[10px] text-emerald-300/90 block">
                              {m.toolName}
                            </span>
                          )}
                          <span className="leading-snug">{m.text}</span>
                        </div>
                      </div>
                      {m.canUndoAction && snapshot.canUndo && (
                        <button
                          type="button"
                          onClick={snapshot.undo}
                          className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-white"
                        >
                          <Undo2 className="w-3 h-3" />
                          Deshacer
                        </button>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${
                      m.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] px-3 py-2 rounded-xl leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-[#1D4ED8] text-white rounded-br-xs'
                          : 'bg-white/10 border border-white/10 text-slate-100 rounded-bl-xs'
                      }`}
                    >
                      {m.text}
                    </div>
                    <span className="text-[9px] text-slate-500 font-mono mt-0.5 px-1">
                      {m.ts}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Quick Suggestion Chips */}
            <div className="px-3 py-1.5 border-t border-white/10 bg-black/20 flex items-center gap-1.5 overflow-x-auto thin-scroll">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void voice.sendTextMessage(q)}
                  className="shrink-0 px-2 py-1 rounded-md bg-white/8 hover:bg-white/15 border border-white/10 text-[10px] text-slate-200 whitespace-nowrap"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Live Call + Mic + Barge-In + Text Composer */}
            <div className="p-2.5 border-t border-white/10 bg-[#0F172A] space-y-2">
              <div className="flex items-center justify-between gap-1.5">
                {!voice.liveConnected ? (
                  <button
                    type="button"
                    onClick={() => void voice.connectLiveCall()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Iniciar Voz en Vivo
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        voice.micActive ? voice.stopMicCapture() : void voice.startMicCapture()
                      }
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                        voice.micActive
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      {voice.micActive ? (
                        <>
                          <Mic className="w-3.5 h-3.5" />
                          Mic Activo
                        </>
                      ) : (
                        <>
                          <MicOff className="w-3.5 h-3.5" />
                          Activar Mic
                        </>
                      )}
                    </button>

                    {voice.status === 'speaking' && (
                      <button
                        type="button"
                        onClick={voice.sendBargeIn}
                        title="Interrumpir a Lurgia ahora"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold"
                      >
                        <Hand className="w-3.5 h-3.5" />
                        Pausar
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={voice.disconnectLiveCall}
                      title="Cortar llamada en vivo"
                      className="inline-flex items-center justify-center p-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white"
                    >
                      <PhoneOff className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    voice.togglePausedDictation((chunk) =>
                      setInputText((prev) => (prev ? `${prev} ${chunk}` : chunk))
                    )
                  }
                  title="Dictado por voz al campo de texto"
                  className={`p-2 rounded-lg border transition-colors ${
                    voice.dictating
                      ? 'bg-rose-500/25 border-rose-400 text-rose-200 animate-pulse'
                      : 'bg-white/5 border-white/15 text-slate-300 hover:text-white'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                </button>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Pedile a Lurgia: medidas, chapa, cotizar..."
                  className="flex-1 rounded-lg border border-white/15 bg-black/45 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-400 outline-none focus:border-[#3B82F6]"
                />
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!inputText.trim()}
                  aria-label="Enviar mensaje a Lurgia"
                  className="p-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Compact Floating Corner Orb Trigger */}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label="Abrir copiloto Lurgia"
          className="group relative flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full bg-[#0B111A]/95 border border-white/20 text-white shadow-[0_14px_34px_-6px_rgba(11,17,26,0.75)] backdrop-blur-md hover:border-[#3B82F6] transition-all"
        >
          <div
            className={`relative w-11 h-11 rounded-full overflow-hidden shrink-0 bg-radial from-slate-200 via-slate-400 to-slate-800 ${ringClass}`}
          >
            <img
              src={avatarSrc}
              alt="Lurgia"
              className="w-full h-full object-cover object-top scale-105 group-hover:scale-110 transition-transform duration-300"
            />
          </div>
          <div className="text-left pr-0.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold tracking-tight">Lurgia</span>
              {voice.liveConnected ? (
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              ) : (
                <MessageSquare className="w-3 h-3 text-sky-400" />
              )}
            </div>
            <span className="text-[10px] font-mono text-slate-300 block">
              {voice.liveConnected
                ? STATUS_LABELS[voice.status]
                : 'Voz y Control Total'}
            </span>
          </div>
        </button>
      </div>
    </>
  );
};
