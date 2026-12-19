export const VALID_MIC_MODES = Object.freeze(['ptt', 'handsfree']);
export const VALID_VERBOSITY = Object.freeze(['concise', 'balanced', 'technical']);
export const VALID_THINKING_LEVELS = Object.freeze(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH']);
export const VALID_PROVIDERS = Object.freeze([
  'gemini-live',
  'gemini-text-tts',
  'haru-local',
  'native-speech',
]);

export const TOOL_TIMEOUT_MS = 4000;
export const PROVIDER_COOLDOWN_MS = 60_000;

export function clampSpeechRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n)) return 1.0;
  return Math.max(0.75, Math.min(1.5, Math.round(n * 100) / 100));
}

export function createInitialBridgeState(options = {}) {
  const allowDevMode = Boolean(options.allowDevMode);
  return {
    vendorOpened: false,
    pageStarted: false,
    sessionSent: false,
    ready: false,
    inFlight: false,
    pendingCreate: false,
    epoch: 0,
    micMode: VALID_MIC_MODES.includes(options.micMode) ? options.micMode : 'ptt',
    verbosity: VALID_VERBOSITY.includes(options.verbosity) ? options.verbosity : 'balanced',
    thinkingLevel: VALID_THINKING_LEVELS.includes(options.thinkingLevel)
      ? options.thinkingLevel
      : 'LOW',
    speechRate: clampSpeechRate(options.speechRate ?? 1.0),
    devMode: Boolean(allowDevMode && options.devMode),
    allowDevMode,
    pendingCalls: {},
    lastError: null,
  };
}

/**
 * Pure reducer decoupling WebSocket I/O from Realtime Voice Bridge state transitions.
 * Returns { state, vendor: Array<object>, page: Array<object> }.
 */
export function reduceBridge(prevState, event, context = {}) {
  const vendor = [];
  const page = [];
  const state = {
    ...prevState,
    pendingCalls: { ...(prevState.pendingCalls || {}) },
  };
  const nowMs = typeof event.nowMs === 'number' ? event.nowMs : Date.now();

  switch (event.type) {
    case 'page_start': {
      state.pageStarted = true;
      if (VALID_MIC_MODES.includes(event.micMode)) state.micMode = event.micMode;
      if (VALID_VERBOSITY.includes(event.verbosity)) state.verbosity = event.verbosity;
      if (VALID_THINKING_LEVELS.includes(event.thinkingLevel)) {
        state.thinkingLevel = event.thinkingLevel;
      }
      if (event.speechRate !== undefined) state.speechRate = clampSpeechRate(event.speechRate);
      // Fail-closed: remote callers cannot spoof devMode
      state.devMode = Boolean(state.allowDevMode && event.devMode);

      if (state.vendorOpened && !state.sessionSent) {
        state.sessionSent = true;
        vendor.push({
          type: 'session_update',
          reason: 'initial_setup',
          verbosity: state.verbosity,
          thinkingLevel: state.thinkingLevel,
          speechRate: state.speechRate,
          devMode: state.devMode,
          toolsCount: Array.isArray(context.tools) ? context.tools.length : 0,
        });
      }
      return { state, vendor, page };
    }

    case 'vendor_open': {
      state.vendorOpened = true;
      if (state.pageStarted && !state.sessionSent) {
        state.sessionSent = true;
        vendor.push({
          type: 'session_update',
          reason: 'initial_setup',
          verbosity: state.verbosity,
          thinkingLevel: state.thinkingLevel,
          speechRate: state.speechRate,
          devMode: state.devMode,
          toolsCount: Array.isArray(context.tools) ? context.tools.length : 0,
        });
      }
      return { state, vendor, page };
    }

    case 'session_updated': {
      const wasReady = prevState.ready;
      state.ready = true;
      page.push({
        type: 'session_ready',
        epoch: state.epoch,
        hotUpdated: wasReady,
        thinkingLevel: state.thinkingLevel,
        speechRate: state.speechRate,
        verbosity: state.verbosity,
        devMode: state.devMode,
      });
      // Guard: mid-call session.update MUST NEVER replay the initial greeting
      if (!wasReady) {
        page.push({ type: 'greeting_requested', epoch: state.epoch });
      }
      return { state, vendor, page };
    }

    case 'barge_in': {
      const nextEpoch = prevState.epoch + 1;
      state.epoch = nextEpoch;
      state.pendingCreate = false;
      page.push({ type: 'interrupted', epoch: nextEpoch });
      if (prevState.inFlight) {
        vendor.push({ type: 'cancel_response', epoch: nextEpoch });
        state.inFlight = false;
      }
      return { state, vendor, page };
    }

    case 'set_runtime_options': {
      if (VALID_MIC_MODES.includes(event.micMode)) state.micMode = event.micMode;
      if (VALID_VERBOSITY.includes(event.verbosity)) state.verbosity = event.verbosity;
      if (VALID_THINKING_LEVELS.includes(event.thinkingLevel)) {
        state.thinkingLevel = event.thinkingLevel;
      }
      if (event.speechRate !== undefined) {
        state.speechRate = clampSpeechRate(event.speechRate);
      }
      if (event.devMode !== undefined) {
        state.devMode = Boolean(state.allowDevMode && event.devMode);
      }
      if (state.vendorOpened) {
        vendor.push({
          type: 'session_update',
          reason: 'runtime_hot_update',
          verbosity: state.verbosity,
          thinkingLevel: state.thinkingLevel,
          speechRate: state.speechRate,
          devMode: state.devMode,
        });
      }
      page.push({
        type: 'runtime_options_applied',
        micMode: state.micMode,
        verbosity: state.verbosity,
        thinkingLevel: state.thinkingLevel,
        speechRate: state.speechRate,
        devMode: state.devMode,
      });
      return { state, vendor, page };
    }

    case 'set_verbosity': {
      return reduceBridge(
        prevState,
        { type: 'set_runtime_options', verbosity: event.verbosity, nowMs },
        context
      );
    }

    case 'tool_call': {
      const callId = String(event.callId || `call-${nowMs}`);
      const name = String(event.name || '');
      const args = event.args && typeof event.args === 'object' ? event.args : {};
      state.inFlight = true;
      state.pendingCalls[callId] = {
        callId,
        name,
        args,
        epoch: state.epoch,
        startedAtMs: nowMs,
        deadlineMs: nowMs + TOOL_TIMEOUT_MS,
        resolved: false,
        result: null,
      };
      page.push({
        type: 'tool_call',
        callId,
        name,
        args,
        epoch: state.epoch,
      });
      return { state, vendor, page };
    }

    case 'tool_result': {
      const callId = String(event.callId || '');
      const entry = state.pendingCalls[callId];
      if (!entry || entry.resolved) {
        return { state, vendor, page };
      }
      // Ignore stale results from a pre-barge-in epoch unless timeout handles them
      state.pendingCalls[callId] = {
        ...entry,
        resolved: true,
        result: event.result ?? { ok: true },
        durationMs: Math.max(0, nowMs - entry.startedAtMs),
      };
      return flushResolvedToolCalls(state, vendor, page);
    }

    case 'tool_timeout_tick': {
      let changed = false;
      for (const [callId, entry] of Object.entries(state.pendingCalls)) {
        if (!entry.resolved && nowMs >= entry.deadlineMs) {
          changed = true;
          state.pendingCalls[callId] = {
            ...entry,
            resolved: true,
            result: {
              ok: false,
              error: `TOOL_TIMEOUT_${TOOL_TIMEOUT_MS}MS`,
              tool: entry.name,
            },
            durationMs: Math.max(0, nowMs - entry.startedAtMs),
          };
          page.push({
            type: 'tool_timeout',
            callId,
            name: entry.name,
            epoch: state.epoch,
          });
        }
      }
      if (!changed) return { state, vendor, page };
      return flushResolvedToolCalls(state, vendor, page);
    }

    case 'upstream_audio': {
      const chunkEpoch = typeof event.epoch === 'number' ? event.epoch : state.epoch;
      if (chunkEpoch < state.epoch) {
        return { state, vendor, page };
      }
      state.inFlight = true;
      page.push({
        type: 'audio',
        data: event.data,
        epoch: state.epoch,
      });
      return { state, vendor, page };
    }

    case 'upstream_interrupted': {
      const nextEpoch = prevState.epoch + 1;
      state.epoch = nextEpoch;
      state.inFlight = false;
      state.pendingCreate = false;
      page.push({ type: 'interrupted', epoch: nextEpoch });
      return { state, vendor, page };
    }

    case 'upstream_interaction_status': {
      if (event.status === 'IN_PROGRESS') {
        state.inFlight = true;
      } else if (event.status === 'IDLE') {
        state.inFlight = false;
        state.pendingCreate = false;
      }
      page.push({
        type: 'interaction_status',
        status: event.status,
        epoch: state.epoch,
      });
      return { state, vendor, page };
    }

    default:
      return { state, vendor, page };
  }
}

function flushResolvedToolCalls(state, vendor, page) {
  const entries = Object.values(state.pendingCalls);
  if (entries.length === 0) return { state, vendor, page };
  const allResolved = entries.every((e) => e.resolved);
  if (!allResolved) return { state, vendor, page };

  const functionResponses = entries.map((e) => ({
    id: e.callId,
    name: e.name,
    response: e.result,
  }));

  state.pendingCalls = {};
  state.pendingCreate = state.thinkingLevel === 'MINIMAL';

  // Critical Gemini Live rule: when thinkingLevel is LOW/MEDIUM/HIGH, DO NOT pass scheduling
  vendor.push({
    type: 'function_call_output',
    responses: functionResponses,
    omitScheduling: state.thinkingLevel !== 'MINIMAL',
    requestFollowUp: state.thinkingLevel === 'MINIMAL',
    verbosity: state.verbosity,
  });

  page.push({
    type: 'tools_flushed',
    count: functionResponses.length,
    epoch: state.epoch,
  });

  return { state, vendor, page };
}

/**
 * Pure per-provider 60s circuit breaker tracker.
 */
export function createCircuitBreakerState() {
  return {};
}

export function recordProviderFailure(breakerState, provider, nowMs = Date.now()) {
  return {
    ...breakerState,
    [provider]: nowMs + PROVIDER_COOLDOWN_MS,
  };
}

export function clearProviderFailure(breakerState, provider) {
  const next = { ...breakerState };
  delete next[provider];
  return next;
}

export function isProviderInCooldown(breakerState, provider, nowMs = Date.now()) {
  const until = breakerState?.[provider] || 0;
  return until > nowMs;
}

/**
 * Pure runtime provider routing decision (Panelín §2.3 decideFork).
 * Never auto-loads local Haru model weights into RAM.
 */
export function decideFork({
  requestedProvider = 'gemini-live',
  isLocalhost = false,
  haruAvailable = false,
  geminiConfigured = true,
  breakerState = {},
  spendExceeded = false,
  bypassSpendCap = false,
  nowMs = Date.now(),
} = {}) {
  const provider = VALID_PROVIDERS.includes(requestedProvider)
    ? requestedProvider
    : 'gemini-live';

  if (spendExceeded && !bypassSpendCap) {
    return {
      ok: false,
      code: 'SPEND_CAP_EXCEEDED',
      fallbackProvider: 'native-speech',
      reason: 'Cuota de sesión pública alcanzada; podés continuar por dictado local o reiniciar.',
    };
  }

  if (provider === 'haru-local') {
    if (!isLocalhost) {
      return {
        ok: false,
        code: 'LOCAL_ADMIN_ONLY',
        fallbackProvider: 'gemini-live',
        reason: 'La ruta de voz neural local (Haru) está restringida exclusivamente a localhost.',
      };
    }
    if (!haruAvailable) {
      return {
        ok: false,
        code: 'HARU_UNAVAILABLE',
        fallbackProvider: geminiConfigured ? 'gemini-live' : 'native-speech',
        reason: 'Socket local Haru inactivo; no se cargan pesos locales automáticamente en RAM.',
      };
    }
    if (isProviderInCooldown(breakerState, 'haru-local', nowMs)) {
      return {
        ok: false,
        code: 'PROVIDER_COOLDOWN',
        fallbackProvider: geminiConfigured ? 'gemini-live' : 'native-speech',
        reason: 'Haru local en enfriamiento de 60s tras corte previo.',
      };
    }
    return { ok: true, provider: 'haru-local', mode: 'local-neural' };
  }

  if (provider === 'gemini-live' || provider === 'gemini-text-tts') {
    if (!geminiConfigured) {
      return {
        ok: false,
        code: 'GEMINI_NOT_CONFIGURED',
        fallbackProvider: 'native-speech',
        reason: 'GEMINI_API_KEY ausente en el servidor.',
      };
    }
    if (isProviderInCooldown(breakerState, provider, nowMs)) {
      return {
        ok: false,
        code: 'PROVIDER_COOLDOWN',
        fallbackProvider: provider === 'gemini-live' ? 'gemini-text-tts' : 'native-speech',
        reason: `Proveedor ${provider} en enfriamiento de 60s.`,
      };
    }
    return {
      ok: true,
      provider,
      mode: provider === 'gemini-live' ? 'realtime-bidi' : 'text-tts',
    };
  }

  return { ok: true, provider: 'native-speech', mode: 'browser-native' };
}
