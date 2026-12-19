import net from 'node:net';

const PRIVATE_IPV4_RANGES = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
];

function validateMcpTargetUrl(rawUrl, { allowLoopback = false } = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('MCP_INVALID_URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('MCP_UNSUPPORTED_PROTOCOL');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    throw new Error('MCP_BLOCKED_METADATA_HOST');
  }
  const isLoopbackHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (isLoopbackHost) {
    if (!allowLoopback) {
      throw new Error('MCP_BLOCKED_LOOPBACK');
    }
    return parsed;
  }
  if (net.isIPv4(host)) {
    for (const pattern of PRIVATE_IPV4_RANGES) {
      if (pattern.test(host)) {
        throw new Error('MCP_BLOCKED_PRIVATE_NETWORK');
      }
    }
  } else if (host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    throw new Error('MCP_BLOCKED_PRIVATE_NETWORK');
  }
  return parsed;
}

/**
 * Outbound JSON-RPC 2.0 HTTP MCP Client (Panelín §2.5).
 * Supports initialize, tools/list discovery, and tools/call invocation.
 */
export async function callMcpHttpEndpoint({
  endpointUrl,
  method,
  params = {},
  bearerToken,
  allowLoopback = false,
  timeoutMs = 6000,
}) {
  const target = validateMcpTargetUrl(endpointUrl, { allowLoopback });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    'content-type': 'application/json',
    accept: 'application/json',
  };
  if (bearerToken && typeof bearerToken === 'string' && bearerToken.trim().length > 0) {
    headers.authorization = `Bearer ${bearerToken.trim()}`;
  }

  try {
    const res = await fetch(target.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `mcp-${Date.now().toString(36)}`,
        method,
        params,
      }),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.error?.message || `MCP_HTTP_${res.status}`);
    }
    if (data?.error) {
      throw new Error(data.error.message || `MCP_RPC_ERROR_${data.error.code || -32000}`);
    }
    return data?.result ?? data;
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverMcpServer({ endpointUrl, bearerToken, allowLoopback = false }) {
  const init = await callMcpHttpEndpoint({
    endpointUrl,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      clientInfo: { name: 'lurgia-copilot', version: '1.0.0' },
      capabilities: {},
    },
    bearerToken,
    allowLoopback,
  });

  const listed = await callMcpHttpEndpoint({
    endpointUrl,
    method: 'tools/list',
    params: {},
    bearerToken,
    allowLoopback,
  });

  return {
    serverInfo: init?.serverInfo || { name: 'mcp-server', version: '1.0' },
    protocolVersion: init?.protocolVersion || '2025-03-26',
    tools: Array.isArray(listed?.tools) ? listed.tools : [],
  };
}
