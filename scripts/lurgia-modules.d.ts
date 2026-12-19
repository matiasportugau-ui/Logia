declare module '../scripts/lurgia-tools-contract.mjs' {
  export const STUDIO_TOOL_NAMES: readonly string[];
  export function loadStudioToolsContract(contractPath?: string): {
    version: number;
    agentName: string;
    orderedToolNames: string[];
    tools: Array<{
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    }>;
  };
  export function getCanonicalToolDefinitions(opts?: { includeDevTools?: boolean }): Array<{
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  }>;
  export function toGeminiLiveFunctionDeclarations(opts?: {
    includeDevTools?: boolean;
    nonBlocking?: boolean;
  }): Array<Record<string, unknown>>;
  export function toGeminiInteractionsTools(opts?: {
    includeDevTools?: boolean;
  }): Array<Record<string, unknown>>;
  export function toMcpToolSchemas(opts?: {
    includeDevTools?: boolean;
  }): Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
  }>;
  export function parseFallbackMutatorIntent(
    rawText: string
  ): { name: string; args: Record<string, unknown> } | null;
}

declare module '../scripts/realtime-voice-bridge.mjs' {
  export const TOOL_TIMEOUT_MS: number;
  export const PROVIDER_COOLDOWN_MS: number;
  export function clampSpeechRate(rate: number): number;
  export function createInitialBridgeState(options?: Record<string, unknown>): Record<string, unknown>;
  export function reduceBridge(
    prevState: Record<string, unknown>,
    event: Record<string, unknown>,
    context?: Record<string, unknown>
  ): {
    state: Record<string, unknown>;
    vendor: Array<Record<string, unknown>>;
    page: Array<Record<string, unknown>>;
  };
  export function createCircuitBreakerState(): Record<string, number>;
  export function recordProviderFailure(
    breakerState: Record<string, number>,
    provider: string,
    nowMs?: number
  ): Record<string, number>;
  export function clearProviderFailure(
    breakerState: Record<string, number>,
    provider: string
  ): Record<string, number>;
  export function isProviderInCooldown(
    breakerState: Record<string, number>,
    provider: string,
    nowMs?: number
  ): boolean;
  export function decideFork(opts?: Record<string, unknown>): {
    ok: boolean;
    provider?: string;
    mode?: string;
    code?: string;
    fallbackProvider?: string;
    reason?: string;
  };
}

declare module '../scripts/lurgia-security-gates.mjs' {
  export function isLocalAdminRequest(reqLike?: {
    remoteAddress?: string;
    ip?: string;
    socket?: { remoteAddress?: string };
    headers?: Record<string, unknown>;
  }): boolean;
  export class TelemetryRingBuffer {
    constructor(capacity?: number);
    push(entry: Record<string, unknown>): Record<string, unknown>;
    recent(limit?: number): Array<Record<string, unknown>>;
    clear(): void;
  }
  export class SessionSpendLedger {
    constructor(maxPublicUnits?: number);
    consume(
      sessionKey: string,
      units?: number,
      opts?: { bypassSpendCap?: boolean }
    ): { allowed: boolean; remaining: number; bypassed: boolean };
    isExceeded(sessionKey: string, opts?: { bypassSpendCap?: boolean }): boolean;
  }
}

declare module '../scripts/mcp-http-client.mjs' {
  export function callMcpHttpEndpoint(opts: {
    endpointUrl: string;
    method: string;
    params?: Record<string, unknown>;
    bearerToken?: string;
    allowLoopback?: boolean;
    timeoutMs?: number;
  }): Promise<unknown>;
  export function discoverMcpServer(opts: {
    endpointUrl: string;
    bearerToken?: string;
    allowLoopback?: boolean;
  }): Promise<{
    serverInfo: { name: string; version: string };
    protocolVersion: string;
    tools: Array<Record<string, unknown>>;
  }>;
}
