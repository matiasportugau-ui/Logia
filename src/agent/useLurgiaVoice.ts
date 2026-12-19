import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildProjectContextSummary,
  executeLurgiaTool,
  type LurgiaMood,
  type LurgiaWorkspaceSnapshot,
} from './lurgiaActionBus';

export type LurgiaProvider = 'gemini-live' | 'gemini-text-tts' | 'haru-local' | 'native-speech';
export type LurgiaThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
export type LurgiaVerbosity = 'concise' | 'balanced' | 'technical';
export type LurgiaMicMode = 'ptt' | 'handsfree';
export type LurgiaVoiceStatus = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'acting';

export interface LurgiaTranscriptItem {
  id: string;
  role: 'user' | 'lurgia' | 'tool';
  text: string;
  ts: string;
  toolName?: string;
  canUndoAction?: boolean;
  ok?: boolean;
}

export interface LurgiaCapabilities {
  aiConfigured: boolean;
  liveVoiceModel: string;
  textModel: string;
  ttsModel: string;
  isLocalAdmin: boolean;
  haruAvailable: boolean;
}

function pcmFloatToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const len = Math.floor(bytes.byteLength / 2);
  const float32: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(len * 4));
  for (let i = 0; i < len; i += 1) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function useLurgiaVoice(snapshot: LurgiaWorkspaceSnapshot) {
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const [capabilities, setCapabilities] = useState<LurgiaCapabilities>({
    aiConfigured: true,
    liveVoiceModel: 'gemini-4-live',
    textModel: 'gemini-4-hydrogen',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    isLocalAdmin: false,
    haruAvailable: false,
  });

  const [provider, setProvider] = useState<LurgiaProvider>('gemini-live');
  const [thinkingLevel, setThinkingLevel] = useState<LurgiaThinkingLevel>('LOW');
  const [verbosity, setVerbosity] = useState<LurgiaVerbosity>('balanced');
  const [micMode, setMicMode] = useState<LurgiaMicMode>('ptt');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [devMode, setDevMode] = useState<boolean>(false);
  const [autoSpeakChat, setAutoSpeakChat] = useState<boolean>(false);

  const [status, setStatus] = useState<LurgiaVoiceStatus>('idle');
  const [mood, setMood] = useState<LurgiaMood>('inspecting');
  const [liveConnected, setLiveConnected] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [messages, setMessages] = useState<LurgiaTranscriptItem[]>([
    {
      id: 'lurgia-welcome',
      role: 'lurgia',
      text: 'Hola, soy Lurgia. Puedo armarte el perfil en 2D, elegir chapa, cotizar con cálculo real y generar el pedido. Hablame o escribime lo que necesitás.',
      ts: new Date().toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  // Refs for audio callbacks & WebSocket to avoid stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const clientEpochRef = useRef<number>(0);
  const speechRateRef = useRef<number>(speechRate);
  speechRateRef.current = speechRate;
  const micActiveRef = useRef<boolean>(micActive);
  micActiveRef.current = micActive;
  const interactionIdRef = useRef<string | undefined>(undefined);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const liveOutputTextAccRef = useRef<string>('');
  const liveInputTextAccRef = useRef<string>('');

  const appendMessage = useCallback(
    (item: Omit<LurgiaTranscriptItem, 'id' | 'ts'>) => {
      const ts = new Date().toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' });
      setMessages((prev) => [
        ...prev.slice(-60),
        {
          id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          ts,
          ...item,
        },
      ]);
    },
    []
  );

  // Fetch capabilities safely on mount
  useEffect(() => {
    fetch('/api/lurgia/capabilities')
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && json.data) {
          setCapabilities(json.data);
          if (!json.data.isLocalAdmin) {
            setDevMode(false);
          }
        }
      })
      .catch(() => undefined);
  }, []);

  const stopAllPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const playPcmChunk24k = useCallback(async (base64Pcm: string) => {
    if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
      outputAudioCtxRef.current = new AudioContext({ sampleRate: 24000 });
    }
    const ctx = outputAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const float32 = base64PcmToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = speechRateRef.current;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration / Math.max(0.75, speechRateRef.current);
    activeSourcesRef.current.push(src);

    src.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
      if (activeSourcesRef.current.length === 0) {
        setStatus((prev) => (prev === 'speaking' ? (micActiveRef.current ? 'listening' : 'idle') : prev));
      }
    };
    setStatus('speaking');
  }, []);

  const speakFallbackText = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      try {
        const res = await fetch('/api/lurgia/tts', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: text.slice(0, 1200) }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.ok && json?.data?.audioBase64) {
            await playPcmChunk24k(json.data.audioBase64);
            return;
          }
        }
      } catch {
        // Fallback to Web Speech API
      }

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text);
        utt.lang = 'es-UY';
        utt.rate = speechRateRef.current;
        utt.onstart = () => setStatus('speaking');
        utt.onend = () => setStatus('idle');
        window.speechSynthesis.speak(utt);
      }
    },
    [playPcmChunk24k]
  );

  const stopMicCapture = useCallback(() => {
    setMicActive(false);
    micActiveRef.current = false;
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  const disconnectLiveCall = useCallback(() => {
    stopMicCapture();
    stopAllPlayback();
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    setLiveConnected(false);
    setStatus('idle');
  }, [stopMicCapture, stopAllPlayback]);

  const startMicCapture = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorBanner('Este navegador no habilita captura de micrófono.');
      return;
    }
    try {
      if (!inputAudioCtxRef.current || inputAudioCtxRef.current.state === 'closed') {
        inputAudioCtxRef.current = new AudioContext({ sampleRate: 16000 });
      }
      const ctx = inputAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true },
      });
      mediaStreamRef.current = stream;
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      source.connect(processor);
      processor.connect(ctx.destination);
      processorRef.current = processor;

      setMicActive(true);
      micActiveRef.current = true;
      setStatus('listening');

      processor.onaudioprocess = (e) => {
        if (!micActiveRef.current) return;
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        const pcmBase64 = pcmFloatToBase64(e.inputBuffer.getChannelData(0));
        ws.send(JSON.stringify({ type: 'audio', audio: pcmBase64 }));
      };
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? `Permiso de micrófono: ${err.message}` : 'No se pudo activar el micrófono.'
      );
      setMicActive(false);
    }
  }, []);

  const connectLiveCall = useCallback(async () => {
    if (liveConnected && wsRef.current?.readyState === WebSocket.OPEN) return;
    setErrorBanner(null);
    setStatus('connecting');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({
      agent: provider,
      thinkingLevel,
      verbosity,
      micMode,
      speechRate: String(speechRate),
      devMode: capabilities.isLocalAdmin && devMode ? '1' : '0',
    });

    const wsPath = provider === 'haru-local' ? '/api/local-voice' : '/api/live-voice';
    const ws = new WebSocket(`${proto}//${window.location.host}${wsPath}?${params.toString()}`);
    wsRef.current = ws;

    ws.onopen = () => {
      setLiveConnected(true);
      // Sync live project state immediately
      ws.send(
        JSON.stringify({
          type: 'context_sync',
          summary: buildProjectContextSummary(snapshotRef.current),
        })
      );
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data as string) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'session_ready') {
        setLiveConnected(true);
        setStatus(micActiveRef.current ? 'listening' : 'idle');
        if (!msg.hotUpdated && micMode === 'handsfree' && !micActiveRef.current) {
          void startMicCapture();
        }
        return;
      }

      if (type === 'audio' && typeof msg.data === 'string') {
        const chunkEpoch = typeof msg.epoch === 'number' ? msg.epoch : 0;
        if (chunkEpoch < clientEpochRef.current) return;
        await playPcmChunk24k(msg.data);
        return;
      }

      if (type === 'interrupted') {
        if (typeof msg.epoch === 'number') {
          clientEpochRef.current = Math.max(clientEpochRef.current, msg.epoch);
        }
        stopAllPlayback();
        setStatus(micActiveRef.current ? 'listening' : 'idle');
        return;
      }

      if (type === 'input_transcript' && typeof msg.text === 'string') {
        liveInputTextAccRef.current += msg.text;
        return;
      }

      if (type === 'output_transcript' && typeof msg.text === 'string') {
        liveOutputTextAccRef.current += msg.text;
        return;
      }

      if (type === 'interaction_status') {
        if (msg.status === 'IN_PROGRESS') {
          setStatus((prev) => (prev === 'speaking' ? prev : 'thinking'));
        } else if (msg.status === 'IDLE') {
          if (liveInputTextAccRef.current.trim()) {
            appendMessage({ role: 'user', text: liveInputTextAccRef.current.trim() });
            liveInputTextAccRef.current = '';
          }
          if (liveOutputTextAccRef.current.trim()) {
            appendMessage({ role: 'lurgia', text: liveOutputTextAccRef.current.trim() });
            liveOutputTextAccRef.current = '';
          }
          setStatus(micActiveRef.current ? 'listening' : 'idle');
        }
        return;
      }

      if (type === 'tool_call') {
        const callId = String(msg.callId || '');
        const toolName = String(msg.name || '');
        const args = (msg.args && typeof msg.args === 'object' ? msg.args : {}) as Record<
          string,
          unknown
        >;
        setStatus('acting');
        const t0 = performance.now();
        const result = await executeLurgiaTool(toolName, args, snapshotRef.current);
        const dur = Math.round(performance.now() - t0);
        setLatencyMs(dur);
        setMood(result.mood);
        appendMessage({
          role: 'tool',
          toolName,
          text: result.summary,
          ok: result.ok,
          canUndoAction: result.canUndoAction,
        });
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'tool_result',
              callId,
              toolName,
              durationMs: dur,
              result: {
                ok: result.ok,
                summary: result.summary,
                ...result.data,
              },
            })
          );
        }
        return;
      }

      if (type === 'bridge_error') {
        const errText = String(msg.message || 'Error en sesión de voz.');
        setErrorBanner(errText);
        if (msg.fallbackProvider === 'gemini-text-tts') {
          setProvider('gemini-text-tts');
        }
      }
    };

    ws.onclose = () => {
      setLiveConnected(false);
      stopMicCapture();
      setStatus('idle');
    };
  }, [
    appendMessage,
    capabilities.isLocalAdmin,
    devMode,
    liveConnected,
    micMode,
    playPcmChunk24k,
    provider,
    speechRate,
    startMicCapture,
    stopAllPlayback,
    stopMicCapture,
    thinkingLevel,
    verbosity,
  ]);

  const sendBargeIn = useCallback(() => {
    clientEpochRef.current += 1;
    stopAllPlayback();
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'barge_in' }));
    }
    setStatus(micActiveRef.current ? 'listening' : 'idle');
  }, [stopAllPlayback]);

  // Mid-call hot updates without dropping active live call
  const applyRuntimeOptions = useCallback(
    (next: {
      thinkingLevel?: LurgiaThinkingLevel;
      verbosity?: LurgiaVerbosity;
      micMode?: LurgiaMicMode;
      speechRate?: number;
      devMode?: boolean;
    }) => {
      if (next.thinkingLevel) setThinkingLevel(next.thinkingLevel);
      if (next.verbosity) setVerbosity(next.verbosity);
      if (next.micMode) setMicMode(next.micMode);
      if (typeof next.speechRate === 'number') setSpeechRate(next.speechRate);
      if (typeof next.devMode === 'boolean') {
        setDevMode(capabilities.isLocalAdmin ? next.devMode : false);
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'set_runtime_options',
            thinkingLevel: next.thinkingLevel ?? thinkingLevel,
            verbosity: next.verbosity ?? verbosity,
            micMode: next.micMode ?? micMode,
            speechRate: next.speechRate ?? speechRate,
            devMode: capabilities.isLocalAdmin ? next.devMode ?? devMode : false,
          })
        );
      }
    },
    [capabilities.isLocalAdmin, devMode, micMode, speechRate, thinkingLevel, verbosity]
  );

  // Text Chat + Multi-Turn Tool Execution Loop
  const sendTextMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      setErrorBanner(null);
      appendMessage({ role: 'user', text });

      // If connected in Gemini Live call, inject text directly into the live audio/tool session
      if (liveConnected && wsRef.current?.readyState === WebSocket.OPEN && provider === 'gemini-live') {
        setStatus('thinking');
        wsRef.current.send(JSON.stringify({ type: 'text', text }));
        return;
      }

      setStatus('thinking');
      const t0 = performance.now();
      try {
        const res = await fetch('/api/lurgia/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            message: text,
            previousInteractionId: interactionIdRef.current,
            thinkingLevel,
            verbosity,
            devMode: capabilities.isLocalAdmin && devMode,
            projectContextSummary: buildProjectContextSummary(snapshotRef.current),
          }),
        });
        const json = await res.json();
        if (!res.ok || !json?.ok) {
          throw new Error(json?.error?.message || 'Error procesando consulta.');
        }

        let current = json.data as {
          interactionId?: string;
          text: string;
          pendingToolCalls: Array<{
            callId: string;
            name: string;
            args: Record<string, unknown>;
          }>;
          fallbackIntent: { name: string; args: Record<string, unknown> } | null;
          latencyMs: number;
        };
        interactionIdRef.current = current.interactionId;
        setLatencyMs(Math.round(performance.now() - t0));

        // Execute multi-turn tool calls deterministically
        let safetyRounds = 0;
        while (current.pendingToolCalls.length > 0 && safetyRounds < 4) {
          safetyRounds += 1;
          setStatus('acting');
          const toolResults = [];
          for (const call of current.pendingToolCalls) {
            const exec = await executeLurgiaTool(call.name, call.args, snapshotRef.current);
            setMood(exec.mood);
            appendMessage({
              role: 'tool',
              toolName: call.name,
              text: exec.summary,
              ok: exec.ok,
              canUndoAction: exec.canUndoAction,
            });
            toolResults.push({
              callId: call.callId,
              name: call.name,
              result: { ok: exec.ok, summary: exec.summary, ...exec.data },
            });
          }

          setStatus('thinking');
          const contRes = await fetch('/api/lurgia/chat', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              previousInteractionId: current.interactionId,
              thinkingLevel,
              verbosity,
              devMode: capabilities.isLocalAdmin && devMode,
              projectContextSummary: buildProjectContextSummary(snapshotRef.current),
              toolResults,
            }),
          });
          const contJson = await contRes.json();
          if (!contRes.ok || !contJson?.ok) {
            throw new Error(contJson?.error?.message || 'Error continuando herramientas.');
          }
          current = contJson.data;
          interactionIdRef.current = current.interactionId;
        }

        // Deterministic safety-net fallback mutator if model omitted tool call
        if (safetyRounds === 0 && current.fallbackIntent) {
          setStatus('acting');
          const fb = await executeLurgiaTool(
            current.fallbackIntent.name,
            current.fallbackIntent.args,
            snapshotRef.current
          );
          setMood(fb.mood);
          appendMessage({
            role: 'tool',
            toolName: current.fallbackIntent.name,
            text: fb.summary,
            ok: fb.ok,
            canUndoAction: fb.canUndoAction,
          });
        }

        if (current.text) {
          appendMessage({ role: 'lurgia', text: current.text });
          if (autoSpeakChat || provider === 'gemini-text-tts') {
            await speakFallbackText(current.text);
          } else {
            setStatus('idle');
          }
        } else {
          setStatus('idle');
        }
      } catch (err) {
        setStatus('idle');
        const msg = err instanceof Error ? err.message : 'No pude completar la orden.';
        setErrorBanner(msg);
        appendMessage({ role: 'lurgia', text: msg, ok: false });
      }
    },
    [
      appendMessage,
      autoSpeakChat,
      capabilities.isLocalAdmin,
      devMode,
      liveConnected,
      provider,
      speakFallbackText,
      thinkingLevel,
      verbosity,
    ]
  );

  // Parallel Paused Speech Dictation Controller (Panelín §2.3)
  const togglePausedDictation = useCallback(
    (onTranscriptAppend: (chunk: string) => void) => {
      if (dictating && recognitionRef.current) {
        recognitionRef.current.stop();
        setDictating(false);
        return;
      }
      const win = window as unknown as {
        SpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
          onend: () => void;
          onerror: () => void;
          start: () => void;
          stop: () => void;
        };
        webkitSpeechRecognition?: new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
          onend: () => void;
          onerror: () => void;
          start: () => void;
          stop: () => void;
        };
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechRec) {
        setErrorBanner('Dictado por navegador no disponible; usá el botón Llamada en Vivo o escribí.');
        return;
      }
      const rec = new SpeechRec();
      rec.lang = 'es-UY';
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (event) => {
        for (let i = 0; i < event.results.length; i += 1) {
          const item = event.results[i];
          if (item?.isFinal && item[0]?.transcript) {
            onTranscriptAppend(item[0].transcript.trim());
          }
        }
      };
      rec.onend = () => setDictating(false);
      rec.onerror = () => setDictating(false);
      recognitionRef.current = rec;
      setDictating(true);
      rec.start();
    },
    [dictating]
  );

  // Broadcast live voice/mic activity for smart audio ducking (Steampunk Bandoneon Radio)
  useEffect(() => {
    const isSpeaking = status === 'speaking';
    const isListening = micActive || dictating || status === 'listening';
    const active = isSpeaking || isListening;
    const reason = isListening ? 'listening' : isSpeaking ? 'speaking' : 'idle';
    window.dispatchEvent(
      new CustomEvent('lurgia:voice-activity', {
        detail: { active, reason },
      })
    );
  }, [status, micActive, dictating]);

  // Sync cleanup on unmount
  useEffect(() => {
    return () => {
      window.dispatchEvent(
        new CustomEvent('lurgia:voice-activity', {
          detail: { active: false, reason: 'idle' },
        })
      );
      disconnectLiveCall();
    };
  }, [disconnectLiveCall]);

  return {
    capabilities,
    provider,
    setProvider,
    thinkingLevel,
    verbosity,
    micMode,
    speechRate,
    devMode,
    autoSpeakChat,
    setAutoSpeakChat,
    status,
    mood,
    liveConnected,
    micActive,
    dictating,
    latencyMs,
    errorBanner,
    setErrorBanner,
    messages,
    connectLiveCall,
    disconnectLiveCall,
    startMicCapture,
    stopMicCapture,
    sendBargeIn,
    applyRuntimeOptions,
    sendTextMessage,
    togglePausedDictation,
  };
}
