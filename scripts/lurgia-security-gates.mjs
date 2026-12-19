const PROXY_HEADERS = Object.freeze([
  'cf-connecting-ip',
  'x-forwarded-for',
  'x-forwarded-host',
  'forwarded',
  'via',
]);

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function normalizeHeaderKeys(headers = {}) {
  const map = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      map[k.toLowerCase()] = String(v).trim();
    }
  }
  return map;
}

/**
 * Fail-closed local admin security gate (Panelín §2.1).
 * Allows ONLY pure loopback (127.0.0.1, ::1, localhost) with ZERO proxy/tunnel headers.
 */
export function isLocalAdminRequest(reqLike = {}) {
  const headers = normalizeHeaderKeys(reqLike.headers || {});
  for (const h of PROXY_HEADERS) {
    if (headers[h]) {
      return false;
    }
  }

  const remote = String(
    reqLike.remoteAddress || reqLike.socket?.remoteAddress || reqLike.ip || ''
  ).trim();
  if (!LOOPBACK_IPS.has(remote)) {
    return false;
  }

  const hostHeader = headers.host || '';
  if (hostHeader) {
    const bracketedMatch = hostHeader.match(/^\[([^\]]+)\](?::\d+)?$/);
    const hostname = (
      bracketedMatch ? bracketedMatch[1] : hostHeader.split(':')[0]
    ).toLowerCase();
    if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
      return false;
    }
  }

  return true;
}

/**
 * In-memory bounded ring buffer (default 30 events) for DEV telemetry inspection.
 */
export class TelemetryRingBuffer {
  constructor(capacity = 30) {
    this.capacity = Math.max(1, capacity);
    this.entries = [];
  }

  push(entry) {
    const record = {
      id: `tel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      ts: new Date().toISOString(),
      ...entry,
    };
    this.entries.push(record);
    if (this.entries.length > this.capacity) {
      this.entries.splice(0, this.entries.length - this.capacity);
    }
    return record;
  }

  recent(limit = 15) {
    const n = Math.max(1, Math.min(this.capacity, limit));
    return this.entries.slice(-n).reverse();
  }

  clear() {
    this.entries = [];
  }
}

/**
 * Public/tunneled spend ledger gate. Loopback local sessions can set bypassSpendCap: true.
 */
export class SessionSpendLedger {
  constructor(maxPublicUnits = 200) {
    this.maxPublicUnits = maxPublicUnits;
    this.sessions = new Map();
  }

  consume(sessionKey, units = 1, { bypassSpendCap = false } = {}) {
    if (bypassSpendCap) {
      return { allowed: true, remaining: Infinity, bypassed: true };
    }
    const used = (this.sessions.get(sessionKey) || 0) + units;
    this.sessions.set(sessionKey, used);
    if (used > this.maxPublicUnits) {
      return { allowed: false, remaining: 0, bypassed: false };
    }
    return { allowed: true, remaining: this.maxPublicUnits - used, bypassed: false };
  }

  isExceeded(sessionKey, { bypassSpendCap = false } = {}) {
    if (bypassSpendCap) return false;
    return (this.sessions.get(sessionKey) || 0) >= this.maxPublicUnits;
  }
}
