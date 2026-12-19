import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STUDIO_TOOL_NAMES,
  loadStudioToolsContract,
  toGeminiLiveFunctionDeclarations,
  toGeminiInteractionsTools,
  toMcpToolSchemas,
  parseFallbackMutatorIntent,
} from './lurgia-tools-contract.mjs';
import {
  createInitialBridgeState,
  reduceBridge,
  decideFork,
  createCircuitBreakerState,
  recordProviderFailure,
  isProviderInCooldown,
} from './realtime-voice-bridge.mjs';
import {
  isLocalAdminRequest,
  TelemetryRingBuffer,
  SessionSpendLedger,
} from './lurgia-security-gates.mjs';

test('Canonical tool contract validates strict ordered allowlist', () => {
  const contract = loadStudioToolsContract();
  assert.equal(contract.orderedToolNames.length, STUDIO_TOOL_NAMES.length);
  assert.deepEqual(contract.orderedToolNames, [...STUDIO_TOOL_NAMES]);

  const publicLiveTools = toGeminiLiveFunctionDeclarations({ includeDevTools: false, nonBlocking: true });
  assert.equal(publicLiveTools.some((t) => t.name === 'inspect_agent_telemetry'), false);
  assert.ok(publicLiveTools.every((t) => t.behavior === 'NON_BLOCKING'));

  const devMcpTools = toMcpToolSchemas({ includeDevTools: true });
  assert.equal(devMcpTools.some((t) => t.name === 'inspect_agent_telemetry'), true);

  const interactionTools = toGeminiInteractionsTools({ includeDevTools: false });
  assert.ok(interactionTools.every((t) => t.type === 'function'));
});

test('Bridge reducer enforces devMode fail-closed and single greeting guard on hot-updates', () => {
  const s0 = createInitialBridgeState({ allowDevMode: false, devMode: true });
  assert.equal(s0.devMode, false, 'Remote caller cannot spoof devMode');

  const r1 = reduceBridge(s0, { type: 'page_start', devMode: true, micMode: 'handsfree' }, { tools: [1, 2] });
  assert.equal(r1.state.devMode, false);
  assert.equal(r1.vendor.length, 0);

  const r2 = reduceBridge(r1.state, { type: 'vendor_open' }, { tools: [1, 2] });
  assert.equal(r2.vendor.length, 1);
  assert.equal(r2.vendor[0].type, 'session_update');

  // First session_updated triggers initial greeting
  const r3 = reduceBridge(r2.state, { type: 'session_updated' });
  assert.equal(r3.state.ready, true);
  assert.ok(r3.page.some((e) => e.type === 'greeting_requested'));

  // Mid-call runtime hot update must NOT trigger duplicate greeting
  const r4 = reduceBridge(r3.state, {
    type: 'set_runtime_options',
    speechRate: 1.3,
    verbosity: 'concise',
    thinkingLevel: 'MEDIUM',
  });
  assert.equal(r4.vendor[0].type, 'session_update');
  assert.equal(r4.vendor[0].speechRate, 1.3);

  const r5 = reduceBridge(r4.state, { type: 'session_updated' });
  assert.equal(r5.page.some((e) => e.type === 'greeting_requested'), false);
  assert.equal(r5.page[0].hotUpdated, true);
});

test('Bridge reducer isolates audio epochs on barge-in and enforces 4s tool call timeout', () => {
  let state = createInitialBridgeState({ allowDevMode: true, thinkingLevel: 'HIGH' });
  state = reduceBridge(state, { type: 'page_start', nowMs: 1000 }).state;
  state = reduceBridge(state, { type: 'vendor_open', nowMs: 1005 }).state;
  state = reduceBridge(state, { type: 'session_updated', nowMs: 1010 }).state;

  // Dispatch two tool calls
  const t1 = reduceBridge(state, {
    type: 'tool_call',
    callId: 'c1',
    name: 'get_live_quote_summary',
    args: {},
    nowMs: 2000,
  });
  const t2 = reduceBridge(t1.state, {
    type: 'tool_call',
    callId: 'c2',
    name: 'check_catalog_stock',
    args: {},
    nowMs: 2010,
  });

  // Resolve c1 immediately; c2 stays pending so vendor output waits
  const res1 = reduceBridge(t2.state, {
    type: 'tool_result',
    callId: 'c1',
    result: { ok: true, totalAmount: 7705.56 },
    nowMs: 2150,
  });
  assert.equal(res1.vendor.length, 0);

  // Trigger 4000ms timeout tick for c2
  const timedOut = reduceBridge(res1.state, {
    type: 'tool_timeout_tick',
    nowMs: 6020,
  });
  assert.equal(timedOut.vendor.length, 1);
  assert.equal(timedOut.vendor[0].type, 'function_call_output');
  assert.equal(timedOut.vendor[0].omitScheduling, true);
  assert.equal(timedOut.vendor[0].responses.length, 2);
  assert.equal(timedOut.vendor[0].responses[1].response.error, 'TOOL_TIMEOUT_4000MS');

  // Barge-in increments epoch and cancels in-flight response, dropping stale epoch chunks
  const barge = reduceBridge(timedOut.state, { type: 'barge_in', nowMs: 6100 });
  assert.equal(barge.state.epoch, 1);
  assert.ok(barge.page.some((p) => p.type === 'interrupted' && p.epoch === 1));
  assert.ok(barge.vendor.some((v) => v.type === 'cancel_response'));

  const staleChunk = reduceBridge(barge.state, { type: 'upstream_audio', data: 'AAA', epoch: 0 });
  assert.equal(staleChunk.page.length, 0, 'Stale audio epoch chunk must be dropped');
});

test('Fail-closed isLocalAdminRequest blocks tunneled/proxied traffic and allows pure loopback', () => {
  assert.equal(
    isLocalAdminRequest({
      remoteAddress: '127.0.0.1',
      headers: { host: 'localhost:3000' },
    }),
    true
  );
  assert.equal(
    isLocalAdminRequest({
      remoteAddress: '::1',
      headers: { host: '[::1]:3000' },
    }),
    true
  );
  // Any proxy header must fail closed
  for (const h of ['x-forwarded-for', 'cf-connecting-ip', 'x-forwarded-host', 'forwarded', 'via']) {
    assert.equal(
      isLocalAdminRequest({
        remoteAddress: '127.0.0.1',
        headers: { host: 'localhost:3000', [h]: '203.0.113.10' },
      }),
      false,
      `Proxy header ${h} must fail closed`
    );
  }
  // Remote IP fails closed
  assert.equal(
    isLocalAdminRequest({
      remoteAddress: '10.0.0.15',
      headers: { host: 'localhost:3000' },
    }),
    false
  );
});

test('decideFork routes providers with 60s circuit breaker and never auto-loads Haru offline', () => {
  let breaker = createCircuitBreakerState();
  const haruRemote = decideFork({ requestedProvider: 'haru-local', isLocalhost: false, haruAvailable: true });
  assert.equal(haruRemote.ok, false);
  assert.equal(haruRemote.code, 'LOCAL_ADMIN_ONLY');

  const haruOffline = decideFork({ requestedProvider: 'haru-local', isLocalhost: true, haruAvailable: false });
  assert.equal(haruOffline.ok, false);
  assert.equal(haruOffline.code, 'HARU_UNAVAILABLE');

  breaker = recordProviderFailure(breaker, 'gemini-live', 10_000);
  assert.equal(isProviderInCooldown(breaker, 'gemini-live', 25_000), true);
  assert.equal(isProviderInCooldown(breaker, 'gemini-live', 75_000), false);

  const fallback = decideFork({
    requestedProvider: 'gemini-live',
    geminiConfigured: true,
    breakerState: breaker,
    nowMs: 25_000,
  });
  assert.equal(fallback.ok, false);
  assert.equal(fallback.code, 'PROVIDER_COOLDOWN');
  assert.equal(fallback.fallbackProvider, 'gemini-text-tts');
});

test('TelemetryRingBuffer keeps 30 entries and spend ledger allows local bypass', () => {
  const ring = new TelemetryRingBuffer(30);
  for (let i = 0; i < 35; i += 1) {
    ring.push({ tool: `t-${i}`, ok: true, durationMs: i });
  }
  const latest15 = ring.recent(15);
  assert.equal(latest15.length, 15);
  assert.equal(latest15[0].tool, 't-34');

  const ledger = new SessionSpendLedger(2);
  assert.equal(ledger.consume('remote-1', 1).allowed, true);
  assert.equal(ledger.consume('remote-1', 1).allowed, true);
  assert.equal(ledger.consume('remote-1', 1).allowed, false);
  assert.equal(ledger.consume('local-dev', 999, { bypassSpendCap: true }).allowed, true);
});

test('Fallback parser extracts explicit mutator commands cleanly', () => {
  assert.deepEqual(parseFallbackMutatorIntent('deshacer el último cambio'), {
    name: 'undo_last_change',
    args: {},
  });
  assert.deepEqual(parseFallbackMutatorIntent('armame una chapa 50x120x50'), {
    name: 'configure_profile_geometry',
    args: {
      segmentsMm: [50, 120, 50],
      bends: [{ turnDeg: 90 }, { turnDeg: 90 }],
    },
  });
});
