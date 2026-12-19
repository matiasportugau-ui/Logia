import { useCallback, useEffect, useRef, useState } from 'react';

export type BandoneonEqMode = 'hifi' | 'vintage';
export type BandoneonDuckReason = 'listening' | 'speaking' | null;

export interface BandoneonMeterFrame {
  /** Normalized 0..1 envelope driving bellows expansion */
  bellows: number;
  /** Normalized 0..1 VU meter needle deflection */
  vu: number;
  /** Normalized 0..1 low-frequency warmth driving vacuum tube glow */
  glow: number;
  /** Accumulated clockwise brass gear angle in degrees */
  gearDeg: number;
  /** True while audio playback is actively producing signal */
  active: boolean;
}

export interface BandoneonRadioControlCommand {
  action?:
    | 'play'
    | 'pause'
    | 'toggle'
    | 'restart'
    | 'mute'
    | 'unmute'
    | 'volume_up'
    | 'volume_down'
    | 'status';
  volumePct?: number;
  eqMode?: BandoneonEqMode;
  loop?: boolean;
  expanded?: boolean;
  respond?: (snapshot: BandoneonRadioStatusSnapshot) => void;
}

export interface BandoneonRadioStatusSnapshot {
  trackTitle: string;
  isPlaying: boolean;
  volumePct: number;
  muted: boolean;
  loop: boolean;
  eqMode: BandoneonEqMode;
  isDucked: boolean;
  duckReason: BandoneonDuckReason;
  currentTimeSec: number;
  durationSec: number;
  autoplayBlocked: boolean;
}

export const BANDONEON_TRACK_URL = '/assets/aistudio/La_Jefa_del_Acero_b5c891a7.wav';
export const BANDONEON_TRACK_TITLE = 'La Jefa del Acero';
export const BANDONEON_TRACK_META = '48 kHz Estéreo';

const STORAGE_KEY = 'bmc_bandoneon_radio_prefs_v1';
const DUCK_TARGET_GAIN = 0.15;
const DUCK_ATTACK_SEC = 0.18;
const DUCK_HOLD_MS = 380;
const DUCK_RELEASE_SEC = 0.65;

interface PersistedPrefs {
  volume: number;
  muted: boolean;
  loop: boolean;
  eqMode: BandoneonEqMode;
}

function loadPrefs(): PersistedPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { volume: 0.68, muted: false, loop: true, eqMode: 'vintage' };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedPrefs>;
    return {
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : 0.68,
      muted: Boolean(parsed.muted),
      loop: typeof parsed.loop === 'boolean' ? parsed.loop : true,
      eqMode: parsed.eqMode === 'hifi' ? 'hifi' : 'vintage',
    };
  } catch {
    return { volume: 0.68, muted: false, loop: true, eqMode: 'vintage' };
  }
}

function savePrefs(prefs: PersistedPrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

/**
 * Generates a gentle vacuum-tube soft-saturation transfer curve for the vintage radio path.
 */
function buildWarmTubeCurve(drive = 2.4): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1;
    // Slight even-harmonic asymmetry for authentic warm valve character
    const biased = x + 0.04 * x * x;
    curve[i] = Math.tanh(biased * drive) / norm;
  }
  return curve;
}

interface WebAudioGraph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  hifiGain: GainNode;
  vintageGain: GainNode;
  userGain: GainNode;
  duckGain: GainNode;
  analyser: AnalyserNode;
}

export function useBandoneonRadio() {
  const initialPrefs = useRef<PersistedPrefs | null>(null);
  if (!initialPrefs.current) {
    initialPrefs.current = loadPrefs();
  }

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(initialPrefs.current.volume);
  const [muted, setMutedState] = useState(initialPrefs.current.muted);
  const [loop, setLoopState] = useState(initialPrefs.current.loop);
  const [eqMode, setEqModeState] = useState<BandoneonEqMode>(initialPrefs.current.eqMode);
  const [expanded, setExpanded] = useState(false);
  const [isDucked, setIsDucked] = useState(false);
  const [duckReason, setDuckReason] = useState<BandoneonDuckReason>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const graphRef = useRef<WebAudioGraph | null>(null);
  const graphFailedRef = useRef(false);
  const duckReleaseTimerRef = useRef<number | null>(null);
  const meterListenersRef = useRef<Set<(frame: BandoneonMeterFrame) => void>>(new Set());
  const rafIdRef = useRef<number | null>(null);

  // Refs mirroring latest state for event handlers & rAF without stale closures
  const stateRef = useRef({
    isPlaying,
    volume,
    muted,
    loop,
    eqMode,
    isDucked,
    duckReason,
    currentTime,
    duration,
    autoplayBlocked,
  });
  stateRef.current = {
    isPlaying,
    volume,
    muted,
    loop,
    eqMode,
    isDucked,
    duckReason,
    currentTime,
    duration,
    autoplayBlocked,
  };

  // Persist user preferences whenever they change
  useEffect(() => {
    savePrefs({ volume, muted, loop, eqMode });
  }, [volume, muted, loop, eqMode]);

  const applyVolumeToOutput = useCallback(
    (vol: number, isMuted: boolean, ducked: boolean) => {
      const effectiveUser = isMuted ? 0 : Math.max(0, Math.min(1, vol));
      const graph = graphRef.current;
      if (graph) {
        const now = graph.ctx.currentTime;
        graph.userGain.gain.cancelScheduledValues(now);
        graph.userGain.gain.setValueAtTime(graph.userGain.gain.value, now);
        graph.userGain.gain.linearRampToValueAtTime(effectiveUser, now + 0.045);
      } else if (audioElRef.current) {
        audioElRef.current.volume = effectiveUser * (ducked ? DUCK_TARGET_GAIN : 1);
      }
    },
    []
  );

  const applyEqToGraph = useCallback((mode: BandoneonEqMode, immediate = false) => {
    const graph = graphRef.current;
    if (!graph) return;
    const now = graph.ctx.currentTime;
    const ramp = immediate ? 0.01 : 0.12;
    const hifiTarget = mode === 'hifi' ? 1 : 0;
    const vintageTarget = mode === 'vintage' ? 1 : 0;

    graph.hifiGain.gain.cancelScheduledValues(now);
    graph.hifiGain.gain.setValueAtTime(graph.hifiGain.gain.value, now);
    graph.hifiGain.gain.linearRampToValueAtTime(hifiTarget, now + ramp);

    graph.vintageGain.gain.cancelScheduledValues(now);
    graph.vintageGain.gain.setValueAtTime(graph.vintageGain.gain.value, now);
    graph.vintageGain.gain.linearRampToValueAtTime(vintageTarget, now + ramp);
  }, []);

  const ensureAudioGraph = useCallback(async (): Promise<WebAudioGraph | null> => {
    const el = audioElRef.current;
    if (!el || graphFailedRef.current) return null;

    if (graphRef.current) {
      if (graphRef.current.ctx.state === 'suspended') {
        await graphRef.current.ctx.resume();
      }
      return graphRef.current;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        graphFailedRef.current = true;
        return null;
      }

      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(el);

      // Branch A: Pure Hi-Fi studio path
      const hifiGain = ctx.createGain();

      // Branch B: Warm Vintage Steampunk Valve Radio path
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 250;
      hpf.Q.value = 0.85;

      const midPeak = ctx.createBiquadFilter();
      midPeak.type = 'peaking';
      midPeak.frequency.value = 1350;
      midPeak.gain.value = 4.6;
      midPeak.Q.value = 1.1;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 3500;
      lpf.Q.value = 0.75;

      const tubeShaper = ctx.createWaveShaper();
      tubeShaper.curve = buildWarmTubeCurve(2.2);
      tubeShaper.oversample = '2x';

      const vintageTrim = ctx.createGain();
      vintageTrim.gain.value = 1.12;

      const vintageGain = ctx.createGain();

      // Sum & Master controls
      const userGain = ctx.createGain();
      const duckGain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;

      // Wire Hi-Fi branch
      source.connect(hifiGain);
      hifiGain.connect(userGain);

      // Wire Vintage Radio branch
      source.connect(hpf);
      hpf.connect(midPeak);
      midPeak.connect(lpf);
      lpf.connect(tubeShaper);
      tubeShaper.connect(vintageTrim);
      vintageTrim.connect(vintageGain);
      vintageGain.connect(userGain);

      // Wire master -> duck -> analyser -> output
      userGain.connect(duckGain);
      duckGain.connect(analyser);
      analyser.connect(ctx.destination);

      const s = stateRef.current;
      hifiGain.gain.value = s.eqMode === 'hifi' ? 1 : 0;
      vintageGain.gain.value = s.eqMode === 'vintage' ? 1 : 0;
      userGain.gain.value = s.muted ? 0 : s.volume;
      duckGain.gain.value = s.isDucked ? DUCK_TARGET_GAIN : 1;

      // Keep native element at unity once Web Audio controls gain
      el.volume = 1;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const graph: WebAudioGraph = {
        ctx,
        source,
        hifiGain,
        vintageGain,
        userGain,
        duckGain,
        analyser,
      };
      graphRef.current = graph;
      return graph;
    } catch {
      graphFailedRef.current = true;
      return null;
    }
  }, []);

  // Create persistent detached <audio> element once on mount so navigation never interrupts playback
  useEffect(() => {
    const el = new Audio();
    el.src = BANDONEON_TRACK_URL;
    el.preload = 'metadata';
    el.loop = stateRef.current.loop;
    el.crossOrigin = 'anonymous';
    el.volume = stateRef.current.muted ? 0 : stateRef.current.volume;
    audioElRef.current = el;

    const onLoadedMetadata = () => {
      setDuration(Number.isFinite(el.duration) ? el.duration : 0);
      setIsReady(true);
      setIsLoading(false);
    };
    const onCanPlay = () => {
      setIsReady(true);
      setIsLoading(false);
    };
    const onWaiting = () => setIsLoading(true);
    const onPlaying = () => {
      setIsPlaying(true);
      setIsLoading(false);
      setAutoplayBlocked(false);
      setErrorMessage(null);
    };
    const onPause = () => {
      setIsPlaying(false);
      setIsLoading(false);
    };
    const onEnded = () => {
      if (!el.loop) {
        setIsPlaying(false);
      }
    };
    const onTimeUpdate = () => {
      setCurrentTime(el.currentTime || 0);
    };
    const onError = () => {
      setIsLoading(false);
      setIsPlaying(false);
      setErrorMessage('No se pudo cargar "La Jefa del Acero". Probá reintentar.');
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('canplay', onCanPlay);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('error', onError);

    return () => {
      el.pause();
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('canplay', onCanPlay);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('error', onError);
      if (duckReleaseTimerRef.current) {
        window.clearTimeout(duckReleaseTimerRef.current);
      }
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
      if (graphRef.current && graphRef.current.ctx.state !== 'closed') {
        void graphRef.current.ctx.close();
      }
      graphRef.current = null;
      audioElRef.current = null;
    };
  }, []);

  // Sync loop property to audio element
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.loop = loop;
    }
  }, [loop]);

  // Sync volume/mute to output
  useEffect(() => {
    applyVolumeToOutput(volume, muted, isDucked);
  }, [volume, muted, isDucked, applyVolumeToOutput]);

  // Sync EQ mode to Web Audio crossfade
  useEffect(() => {
    applyEqToGraph(eqMode, false);
  }, [eqMode, applyEqToGraph]);

  // Auto-ducking listener from Lurgia Voice (listening / speaking / idle)
  useEffect(() => {
    const setDuckGain = (target: number, rampSec: number) => {
      const graph = graphRef.current;
      if (graph) {
        const now = graph.ctx.currentTime;
        graph.duckGain.gain.cancelScheduledValues(now);
        graph.duckGain.gain.setValueAtTime(graph.duckGain.gain.value, now);
        graph.duckGain.gain.linearRampToValueAtTime(target, now + rampSec);
      } else if (audioElRef.current) {
        const s = stateRef.current;
        audioElRef.current.volume = (s.muted ? 0 : s.volume) * target;
      }
    };

    const onVoiceActivity = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ active?: boolean; reason?: 'listening' | 'speaking' | 'idle' }>
      ).detail;
      const active = Boolean(detail?.active);
      const reason =
        active && (detail?.reason === 'listening' || detail?.reason === 'speaking')
          ? detail.reason
          : null;

      if (duckReleaseTimerRef.current) {
        window.clearTimeout(duckReleaseTimerRef.current);
        duckReleaseTimerRef.current = null;
      }

      if (active) {
        setIsDucked(true);
        setDuckReason(reason);
        setDuckGain(DUCK_TARGET_GAIN, DUCK_ATTACK_SEC);
      } else {
        duckReleaseTimerRef.current = window.setTimeout(() => {
          setIsDucked(false);
          setDuckReason(null);
          setDuckGain(1.0, DUCK_RELEASE_SEC);
          duckReleaseTimerRef.current = null;
        }, DUCK_HOLD_MS);
      }
    };

    window.addEventListener('lurgia:voice-activity', onVoiceActivity);
    return () => {
      window.removeEventListener('lurgia:voice-activity', onVoiceActivity);
      if (duckReleaseTimerRef.current) {
        window.clearTimeout(duckReleaseTimerRef.current);
      }
    };
  }, []);

  const play = useCallback(async (): Promise<boolean> => {
    const el = audioElRef.current;
    if (!el) return false;
    setErrorMessage(null);
    setIsLoading(true);
    try {
      await ensureAudioGraph();
      await el.play();
      setAutoplayBlocked(false);
      setIsPlaying(true);
      setIsLoading(false);
      return true;
    } catch (err) {
      setIsLoading(false);
      setIsPlaying(false);
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setAutoplayBlocked(true);
        setExpanded(true);
        return false;
      }
      setErrorMessage('No se pudo iniciar la reproducción. Hacé clic para reintentar.');
      return false;
    }
  }, [ensureAudioGraph]);

  const pause = useCallback(() => {
    audioElRef.current?.pause();
    setIsPlaying(false);
  }, []);

  const togglePlay = useCallback(async () => {
    if (stateRef.current.isPlaying) {
      pause();
      return false;
    }
    return play();
  }, [pause, play]);

  const restart = useCallback(async () => {
    const el = audioElRef.current;
    if (!el) return;
    el.currentTime = 0;
    setCurrentTime(0);
    await play();
  }, [play]);

  const seek = useCallback((nextTimeSec: number) => {
    const el = audioElRef.current;
    if (!el) return;
    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : stateRef.current.duration;
    const clamped = Math.max(0, Math.min(maxDur || 0, nextTimeSec));
    el.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const setVolume = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    setVolumeState(clamped);
    if (clamped > 0 && stateRef.current.muted) {
      setMutedState(false);
    }
  }, []);

  const toggleMute = useCallback(() => {
    setMutedState((m) => !m);
  }, []);

  const setLoop = useCallback((next: boolean) => {
    setLoopState(next);
  }, []);

  const toggleLoop = useCallback(() => {
    setLoopState((l) => !l);
  }, []);

  const setEqMode = useCallback((mode: BandoneonEqMode) => {
    setEqModeState(mode);
  }, []);

  const getStatusSnapshot = useCallback((): BandoneonRadioStatusSnapshot => {
    const s = stateRef.current;
    return {
      trackTitle: BANDONEON_TRACK_TITLE,
      isPlaying: s.isPlaying,
      volumePct: Math.round(s.volume * 100),
      muted: s.muted,
      loop: s.loop,
      eqMode: s.eqMode,
      isDucked: s.isDucked,
      duckReason: s.duckReason,
      currentTimeSec: Math.round(s.currentTime),
      durationSec: Math.round(s.duration),
      autoplayBlocked: s.autoplayBlocked,
    };
  }, []);

  // Listen to voice commands dispatched by Lurgia's action bus
  useEffect(() => {
    const onRadioControl = async (ev: Event) => {
      const cmd = (ev as CustomEvent<BandoneonRadioControlCommand>).detail;
      if (!cmd) return;

      let nextPlaying = stateRef.current.isPlaying;
      let nextVol = stateRef.current.volume;
      let nextMuted = stateRef.current.muted;
      let nextLoop = stateRef.current.loop;
      let nextEq = stateRef.current.eqMode;
      let nextAutoplayBlocked = stateRef.current.autoplayBlocked;

      if (typeof cmd.expanded === 'boolean') {
        setExpanded(cmd.expanded);
      }
      if (cmd.eqMode === 'hifi' || cmd.eqMode === 'vintage') {
        nextEq = cmd.eqMode;
        setEqModeState(cmd.eqMode);
      }
      if (typeof cmd.loop === 'boolean') {
        nextLoop = cmd.loop;
        setLoopState(cmd.loop);
      }
      if (typeof cmd.volumePct === 'number' && Number.isFinite(cmd.volumePct)) {
        nextVol = Math.max(0, Math.min(1, cmd.volumePct / 100));
        setVolumeState(nextVol);
        if (nextVol > 0) {
          nextMuted = false;
          setMutedState(false);
        }
      }

      switch (cmd.action) {
        case 'play': {
          const started = await play();
          nextPlaying = started;
          nextAutoplayBlocked = !started;
          break;
        }
        case 'pause': {
          pause();
          nextPlaying = false;
          break;
        }
        case 'toggle': {
          const started = await togglePlay();
          nextPlaying = started;
          break;
        }
        case 'restart': {
          await restart();
          nextPlaying = true;
          break;
        }
        case 'mute': {
          nextMuted = true;
          setMutedState(true);
          break;
        }
        case 'unmute': {
          nextMuted = false;
          setMutedState(false);
          break;
        }
        case 'volume_up': {
          nextVol = Math.min(1, Math.round((stateRef.current.volume + 0.15) * 100) / 100);
          nextMuted = false;
          setVolumeState(nextVol);
          setMutedState(false);
          break;
        }
        case 'volume_down': {
          nextVol = Math.max(0.05, Math.round((stateRef.current.volume - 0.15) * 100) / 100);
          setVolumeState(nextVol);
          break;
        }
        default:
          break;
      }

      if (typeof cmd.respond === 'function') {
        cmd.respond({
          trackTitle: BANDONEON_TRACK_TITLE,
          isPlaying: nextPlaying,
          volumePct: Math.round(nextVol * 100),
          muted: nextMuted,
          loop: nextLoop,
          eqMode: nextEq,
          isDucked: stateRef.current.isDucked,
          duckReason: stateRef.current.duckReason,
          currentTimeSec: Math.round(stateRef.current.currentTime),
          durationSec: Math.round(stateRef.current.duration),
          autoplayBlocked: nextAutoplayBlocked,
        });
      }
    };

    window.addEventListener('lurgia:radio-control', onRadioControl);
    return () => window.removeEventListener('lurgia:radio-control', onRadioControl);
  }, [play, pause, togglePlay, restart]);

  // Real-time 60fps Audio-Reactive Meter Bus (runs ONLY while playing, 0% CPU when paused)
  useEffect(() => {
    const notify = (frame: BandoneonMeterFrame) => {
      for (const listener of meterListenersRef.current) {
        listener(frame);
      }
    };

    if (!isPlaying) {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      notify({ bellows: 0, vu: 0, glow: 0, gearDeg: 0, active: false });
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      notify({ bellows: 0.2, vu: 0.35, glow: 0.75, gearDeg: 0, active: true });
      return;
    }

    const freqData = new Uint8Array(128);
    const timeData = new Uint8Array(128);
    let smoothBellows = 0;
    let smoothVu = 0;
    let smoothGlow = 0.35;
    let gearDeg = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      let targetBellows = 0.25 + 0.15 * Math.sin(now * 0.003);
      let targetVu = 0.3;
      let targetGlow = 0.55;

      const analyser = graphRef.current?.analyser;
      if (analyser) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        // Low-mid band energy for expressive bandoneon bellows breathing
        let lowMidSum = 0;
        for (let i = 1; i < 24; i += 1) {
          lowMidSum += freqData[i];
        }
        const lowMidAvg = lowMidSum / (23 * 255);

        // RMS loudness from time-domain waveform for crisp analog VU needle
        let sqSum = 0;
        for (let i = 0; i < timeData.length; i += 1) {
          const centered = (timeData[i] - 128) / 128;
          sqSum += centered * centered;
        }
        const rms = Math.sqrt(sqSum / timeData.length);

        const breathWave = 0.5 + 0.5 * Math.sin(now * 0.0022);
        targetBellows = Math.min(1, lowMidAvg * 1.45 + breathWave * 0.18);
        targetVu = Math.min(1, rms * 2.9 + lowMidAvg * 0.35);
        targetGlow = Math.min(1, 0.38 + lowMidAvg * 0.95);
      }

      // Smooth spring-like ballistics for authentic mechanical feel
      smoothBellows += (targetBellows - smoothBellows) * 0.14;
      smoothVu += (targetVu - smoothVu) * (targetVu > smoothVu ? 0.32 : 0.12);
      smoothGlow += (targetGlow - smoothGlow) * 0.1;
      gearDeg = (gearDeg + dt * (18 + smoothBellows * 34)) % 360;

      notify({
        bellows: smoothBellows,
        vu: smoothVu,
        glow: smoothGlow,
        gearDeg,
        active: true,
      });

      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [isPlaying]);

  const subscribeMeter = useCallback((listener: (frame: BandoneonMeterFrame) => void) => {
    meterListenersRef.current.add(listener);
    return () => {
      meterListenersRef.current.delete(listener);
    };
  }, []);

  return {
    trackTitle: BANDONEON_TRACK_TITLE,
    trackMeta: BANDONEON_TRACK_META,
    isPlaying,
    isLoading,
    isReady,
    currentTime,
    duration,
    volume,
    muted,
    loop,
    eqMode,
    expanded,
    isDucked,
    duckReason,
    autoplayBlocked,
    errorMessage,
    setExpanded,
    play,
    pause,
    togglePlay,
    restart,
    seek,
    setVolume,
    toggleMute,
    setLoop,
    toggleLoop,
    setEqMode,
    subscribeMeter,
    getStatusSnapshot,
  };
}
