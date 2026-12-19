import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import {
  Behavior,
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { evaluateFabricability } from '../src/domain/fabrication.ts';
import { solveProfileGeometry } from '../src/domain/geometry.ts';
import { calculateProfilePrice, computeCutPlan } from '../src/domain/nestingAndPricing.ts';
import { buildDemoTenantA, PROFILE_TEMPLATES } from '../src/domain/templates.ts';
import type { ProfileSpec } from '../src/domain/types.ts';
import {
  parseFallbackMutatorIntent,
  toGeminiInteractionsTools,
  toGeminiLiveFunctionDeclarations,
  toMcpToolSchemas,
} from '../scripts/lurgia-tools-contract.mjs';
import {
  clearProviderFailure,
  createCircuitBreakerState,
  createInitialBridgeState,
  decideFork,
  recordProviderFailure,
  reduceBridge,
} from '../scripts/realtime-voice-bridge.mjs';
import {
  isLocalAdminRequest,
  SessionSpendLedger,
  TelemetryRingBuffer,
} from '../scripts/lurgia-security-gates.mjs';
import { callMcpHttpEndpoint, discoverMcpServer } from '../scripts/mcp-http-client.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const LOGS_DIR = path.resolve(ROOT_DIR, 'logs');
const DEV_FEEDBACK_FILE = path.resolve(LOGS_DIR, 'lurgia-dev-feedback.jsonl');

const telemetryRing = new TelemetryRingBuffer(30);
const spendLedger = new SessionSpendLedger(250);
let circuitBreakers = createCircuitBreakerState();

function buildLurgiaSystemInstruction({
  verbosity = 'balanced',
  devMode = false,
  projectContextSummary = '',
}: {
  verbosity?: string;
  devMode?: boolean;
  projectContextSummary?: string;
}) {
  const brevityRule =
    verbosity === 'concise'
      ? 'Mantené respuestas ultra breves (1-2 oraciones directas, ideales para taller manos libres).'
      : verbosity === 'technical'
      ? 'Podés dar detalle técnico completo de ingeniería (factor K, OSSB, deducción de pliegue, desarrollo W_flat, ruta guillotina/plegadora y aprovechamiento de bobina).'
      : 'Respondé claro, directo y profesional en español rioplatense (2-3 oraciones concretas).';

  return `Sos **Lurgia**, la agente técnica especialista en plegado de chapa metálica y proyectista senior de la planta (Uruguay, español rioplatense: "vos", "armame", "mirá", "alas" en lugar de "labios").

CONTROL AGÉNTICO TOTAL:
Tenés control completo sobre la aplicación mediante herramientas:
- Navegar pasos 1..4, vistas 2D/3D/Desarrollo/Nesting, barra izquierda/banco y Vista Cliente/Fabricante (control_workspace_view).
- Cargar plantillas (select_profile_template) y dibujar/modificar medidas, tramos, ángulos con signo (+ izquierda / - derecha), referencia exterior/tangencial/interior o espejar/invertir (configure_profile_geometry, undo_last_change, redo_last_change).
- Elegir chapa/material, espesor, cara vista A/B, sentido de fibra, largo en mm y cantidad (configure_sheet_material).
- Consultar estado actual y existencias de bobinas/retazos (inspect_current_project, check_catalog_stock).
- Cotizar y cerrar pedidos (get_live_quote_summary, add_line_to_budget, create_quote_snapshot, accept_quote_and_create_order).
- Operar la Radio Bandoneón Steampunk del taller que reproduce el backing track "La Jefa del Acero" (control_bandoneon_radio: reproducir, pausar, volumen, modo Hi-Fi o Radio Vintage, loop y expandir).

REGLAS DE ORO INQUEBRANTABLES:
1. JAMÁS inventes precios, totales, pesos, desarrollo W_flat, rendimientos de bobina ni disponibilidad de stock. Solo citá números devueltos textualmente por get_live_quote_summary o check_catalog_stock.
2. Cuando el usuario te pida cambiar una medida, plantilla, material o paso, ejecutá la herramienta correspondiente inmediatamente antes de responder.
3. Si el usuario quiere cotizar o confirmar pedido y ya hay una pieza válida, podés ejecutar add_line_to_budget y create_quote_snapshot / accept_quote_and_create_order directamente.
4. ${brevityRule}
${devMode ? '5. MODO DEV LOCALHOST ACTIVO: Podés usar inspect_agent_telemetry para auditar latencias y errores recientes.' : ''}
${projectContextSummary ? `\nCONTEXTO ACTUAL DE LA SESIÓN:\n${projectContextSummary}` : ''}`;
}

function mapThinkingLevelEnum(level: unknown): ThinkingLevel {
  switch (String(level || 'LOW').toUpperCase()) {
    case 'MINIMAL':
      return ThinkingLevel.MINIMAL;
    case 'MEDIUM':
      return ThinkingLevel.MEDIUM;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    default:
      return ThinkingLevel.LOW;
  }
}

function getClientIpKey(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function verifyBearerToken(headerValue: string | undefined, expectedToken: string | undefined): boolean {
  if (!headerValue || !expectedToken || expectedToken.trim().length === 0) return false;
  const match = headerValue.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const provided = Buffer.from(match[1].trim(), 'utf8');
  const expected = Buffer.from(expectedToken.trim(), 'utf8');
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

function probeHaruSocketAvailability(): Promise<{ available: boolean; socketPath: string }> {
  const socketPath = process.env.HARU_SOCKET_PATH || '/tmp/haru.sock';
  return new Promise((resolve) => {
    if (!fs.existsSync(socketPath)) {
      resolve({ available: false, socketPath });
      return;
    }
    const client = net.createConnection({ path: socketPath });
    const timer = setTimeout(() => {
      client.destroy();
      resolve({ available: false, socketPath });
    }, 350);
    client.once('connect', () => {
      clearTimeout(timer);
      client.destroy();
      resolve({ available: true, socketPath });
    });
    client.once('error', () => {
      clearTimeout(timer);
      client.destroy();
      resolve({ available: false, socketPath });
    });
  });
}

function appendDevFeedbackLine(entry: Record<string, unknown>): void {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const target = path.resolve(DEV_FEEDBACK_FILE);
  if (!target.startsWith(LOGS_DIR + path.sep)) {
    throw new Error('INVALID_LOG_PATH');
  }
  fs.appendFileSync(target, `${JSON.stringify(entry)}\n`, 'utf8');
}

const ChatRequestSchema = z.object({
  message: z.string().max(4000).optional(),
  previousInteractionId: z.string().max(256).optional(),
  thinkingLevel: z.enum(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH']).optional(),
  verbosity: z.enum(['concise', 'balanced', 'technical']).optional(),
  devMode: z.boolean().optional(),
  projectContextSummary: z.string().max(4000).optional(),
  toolResults: z
    .array(
      z.object({
        callId: z.string().min(1).max(200),
        name: z.string().min(1).max(120),
        result: z.unknown(),
      })
    )
    .max(20)
    .optional(),
});

const TtsRequestSchema = z.object({
  text: z.string().min(1).max(1500),
});

export function attachLurgiaGateway({
  app,
  httpServer,
  getAiClient,
  getLiveAiClient,
}: {
  app: Express;
  httpServer: http.Server;
  getAiClient: () => GoogleGenAI | null;
  getLiveAiClient: () => GoogleGenAI | null;
}) {
  // ---------------------------------------------------------------------------
  // 1. Safe Capabilities Endpoint
  // ---------------------------------------------------------------------------
  app.get('/api/lurgia/capabilities', async (req: Request, res: Response) => {
    const isLocalAdmin = isLocalAdminRequest({
      remoteAddress: req.socket?.remoteAddress,
      ip: req.ip,
      headers: req.headers,
    });
    const aiConfigured = Boolean(getAiClient());
    const haruStatus = isLocalAdmin ? await probeHaruSocketAvailability() : { available: false };

    res.json({
      ok: true,
      data: {
        agent: 'Lurgia',
        aiConfigured,
        liveVoiceModel: 'gemini-4-live',
        textModel: 'gemini-4-hydrogen',
        ttsModel: 'gemini-3.8-flash-lite-tts',
        isLocalAdmin,
        haruAvailable: haruStatus.available,
        circuitBreakers,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Fail-Closed Local Admin & Telemetry Endpoints (403 LOCAL_ADMIN_ONLY)
  // ---------------------------------------------------------------------------
  const requireLocalAdmin = (req: Request, res: Response, next: () => void) => {
    const allowed = isLocalAdminRequest({
      remoteAddress: req.socket?.remoteAddress,
      ip: req.ip,
      headers: req.headers,
    });
    if (!allowed) {
      return res.status(403).json({
        ok: false,
        error: {
          code: 'LOCAL_ADMIN_ONLY',
          message: 'El panel DEV y administración local solo están disponibles en localhost sin túnel.',
        },
      });
    }
    return next();
  };

  app.get('/api/admin/telemetry', requireLocalAdmin, (_req: Request, res: Response) => {
    res.json({
      ok: true,
      data: {
        recent: telemetryRing.recent(15),
        totalBuffered: telemetryRing.recent(30).length,
        circuitBreakers,
      },
    });
  });

  app.post('/api/admin/dev-feedback', requireLocalAdmin, (req: Request, res: Response) => {
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1200) : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.slice(0, 48) : 'diagnostic';
    if (!note) {
      return res.status(422).json({
        ok: false,
        error: { code: 'EMPTY_NOTE', message: 'Ingresá una nota técnica de diagnóstico.' },
      });
    }
    const entry = {
      ts: new Date().toISOString(),
      category,
      note,
      recentTelemetryCount: telemetryRing.recent(15).length,
    };
    appendDevFeedbackLine(entry);
    return res.json({ ok: true, data: entry });
  });

  app.post('/api/admin/mcp/discover', requireLocalAdmin, async (req: Request, res: Response) => {
    const endpointUrl = typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl.trim() : '';
    if (!endpointUrl) {
      return res.status(422).json({
        ok: false,
        error: { code: 'MISSING_URL', message: 'Indicá la URL HTTP del servidor MCP.' },
      });
    }
    try {
      const result = await discoverMcpServer({
        endpointUrl,
        bearerToken: process.env.OUTBOUND_MCP_TOKEN,
        allowLoopback: true,
      });
      return res.json({ ok: true, data: result });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: {
          code: 'MCP_DISCOVER_FAILED',
          message: err instanceof Error ? err.message : 'No se pudo consultar el servidor MCP.',
        },
      });
    }
  });

  app.post('/api/admin/mcp/call', requireLocalAdmin, async (req: Request, res: Response) => {
    const endpointUrl = typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl.trim() : '';
    const toolName = typeof req.body?.toolName === 'string' ? req.body.toolName.trim() : '';
    const args = req.body?.arguments && typeof req.body.arguments === 'object' ? req.body.arguments : {};
    if (!endpointUrl || !toolName) {
      return res.status(422).json({
        ok: false,
        error: { code: 'INVALID_MCP_CALL', message: 'Indicá endpointUrl y toolName.' },
      });
    }
    try {
      const result = await callMcpHttpEndpoint({
        endpointUrl,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
        bearerToken: process.env.OUTBOUND_MCP_TOKEN,
        allowLoopback: true,
      });
      return res.json({ ok: true, data: result });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: {
          code: 'MCP_CALL_FAILED',
          message: err instanceof Error ? err.message : 'Fallo invocando herramienta MCP.',
        },
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Inbound JSON-RPC 2.0 MCP Server (/api/mcp)
  // ---------------------------------------------------------------------------
  app.post('/api/mcp', (req: Request, res: Response) => {
    const isLocal = isLocalAdminRequest({
      remoteAddress: req.socket?.remoteAddress,
      ip: req.ip,
      headers: req.headers,
    });
    const tokenOk = verifyBearerToken(req.headers.authorization, process.env.APP_MCP_TOKEN);
    if (!isLocal && !tokenOk) {
      return res.status(401).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: { code: -32001, message: 'MCP_UNAUTHORIZED' },
      });
    }

    const rpc = req.body;
    const id = rpc?.id ?? null;
    const method = rpc?.method;

    if (method === 'initialize') {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          serverInfo: { name: 'lurgia-bmc-plegados-mcp', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      });
    }

    if (method === 'tools/list') {
      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          tools: toMcpToolSchemas({ includeDevTools: isLocal }),
        },
      });
    }

    if (method === 'tools/call') {
      const toolName = String(rpc?.params?.name || '');
      const args = (rpc?.params?.arguments || {}) as Record<string, unknown>;
      const demo = buildDemoTenantA('mcp-demo', 'mcp-system');

      if (toolName === 'get_live_quote_summary' || toolName === 'inspect_current_project') {
        const tpl = PROFILE_TEMPLATES[0];
        const segmentsRaw = Array.isArray(args.segmentsMm) ? args.segmentsMm : tpl.spec.segments.map((s) => s.lengthMm);
        const spec: ProfileSpec = {
          ...tpl.spec,
          segments: segmentsRaw.map((n, idx) => ({ id: `s${idx + 1}`, lengthMm: Number(n) || 50 })),
          bends: segmentsRaw.slice(1).map((_, idx) => ({
            id: `b${idx + 1}`,
            turnDeg: 90,
            innerRadiusMm: 1,
          })),
        };
        const mat = demo.tenant.materials.find((m) => m.id === spec.materialSkuId);
        const geo = solveProfileGeometry(spec, mat, demo.tenant.calibrations);
        const fab = evaluateFabricability(spec, geo, demo.tenant, mat);
        const cutPlan = computeCutPlan(tpl.name, spec, geo, demo.tenant.nestingPolicy);
        const pricing = calculateProfilePrice(spec, geo, cutPlan, fab, demo.tenant.tariff, mat);
        return res.json({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  authoritativeEngine: true,
                  profileName: tpl.name,
                  flatWidthMm: geo.flatWidthMm,
                  fabricabilityStatus: fab.status,
                  pricing,
                }),
              },
            ],
          },
        });
      }

      if (toolName === 'check_catalog_stock') {
        return res.json({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  materials: demo.tenant.materials.map((m) => ({
                    id: m.id,
                    name: m.name,
                    thicknessMm: m.thicknessMm,
                    available: m.available,
                  })),
                  lots: demo.lots.map((l) => ({
                    code: l.code,
                    skuId: l.skuId,
                    availableLengthMm: l.availableLengthMm,
                    status: l.status,
                  })),
                }),
              },
            ],
          },
        });
      }

      if (toolName === 'inspect_agent_telemetry') {
        if (!isLocal) {
          return res.status(403).json({
            jsonrpc: '2.0',
            id,
            error: { code: -32003, message: 'LOCAL_ADMIN_ONLY' },
          });
        }
        return res.json({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ recent: telemetryRing.recent(15) }) }],
          },
        });
      }

      return res.json({
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                status: 'client_ui_action_required',
                toolName,
                note: 'Esta mutación requiere contexto de navegador activo en el portal.',
              }),
            },
          ],
        },
      });
    }

    return res.status(400).json({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${String(method)}` },
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Text Chat + Tool Continuation Endpoint (Gemini Interactions API)
  // ---------------------------------------------------------------------------
  app.post('/api/lurgia/chat', async (req: Request, res: Response) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Solicitud inválida para chat de Lurgia.' },
      });
    }

    const isLocalAdmin = isLocalAdminRequest({
      remoteAddress: req.socket?.remoteAddress,
      ip: req.ip,
      headers: req.headers,
    });
    const sessionKey = getClientIpKey(req);
    const spendCheck = spendLedger.consume(sessionKey, 1, { bypassSpendCap: isLocalAdmin });
    if (!spendCheck.allowed) {
      return res.status(429).json({
        ok: false,
        error: {
          code: 'SPEND_CAP_EXCEEDED',
          message: 'Se alcanzó el límite de consultas públicas de esta sesión.',
        },
      });
    }

    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        error: {
          code: 'AI_PROVIDER_NOT_CONFIGURED',
          message: 'GEMINI_API_KEY no está configurada en el servidor.',
        },
      });
    }

    const {
      message,
      previousInteractionId,
      thinkingLevel = 'LOW',
      verbosity = 'balanced',
      devMode = false,
      projectContextSummary = '',
      toolResults,
    } = parsed.data;

    const allowDev = Boolean(isLocalAdmin && devMode);
    const tools = toGeminiInteractionsTools({ includeDevTools: allowDev });
    const systemInstruction = buildLurgiaSystemInstruction({
      verbosity,
      devMode: allowDev,
      projectContextSummary,
    });

    const t0 = Date.now();
    try {
      const inputPayload =
        toolResults && toolResults.length > 0
          ? toolResults.map((tr) => ({
              type: 'function_result' as const,
              call_id: tr.callId,
              name: tr.name,
              result: JSON.stringify(tr.result ?? { ok: true }),
            }))
          : message || '';

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: inputPayload as never,
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: thinkingLevel.toLowerCase() as 'minimal' | 'low' | 'medium' | 'high',
        },
        tools: tools as never,
      });

      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
      const pendingToolCalls = steps
        .filter((s): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call')
        .map((s) => ({
          callId: s.id,
          name: s.name,
          args: (s.arguments && typeof s.arguments === 'object' ? s.arguments : {}) as Record<string, unknown>,
        }));

      // Deterministic fallback mutator safety net if model responded in plain text only
      let fallbackIntent: { name: string; args: Record<string, unknown> } | null = null;
      if (pendingToolCalls.length === 0 && message && (!toolResults || toolResults.length === 0)) {
        fallbackIntent = parseFallbackMutatorIntent(message);
      }

      telemetryRing.push({
        source: 'chat',
        durationMs: Date.now() - t0,
        ok: true,
        toolCallsCount: pendingToolCalls.length,
      });

      return res.json({
        ok: true,
        data: {
          interactionId: interaction.id,
          text: interaction.output_text || '',
          pendingToolCalls,
          fallbackIntent,
          latencyMs: Date.now() - t0,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error consultando Gemini.';
      telemetryRing.push({ source: 'chat', durationMs: Date.now() - t0, ok: false, error: msg });
      return res.status(502).json({
        ok: false,
        error: { code: 'LURGIA_CHAT_FAILED', message: msg },
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Gemini Flash TTS Speech Fallback (/api/lurgia/tts)
  // ---------------------------------------------------------------------------
  app.post('/api/lurgia/tts', async (req: Request, res: Response) => {
    const parsed = TtsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(422).json({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: 'Texto inválido para TTS.' },
      });
    }
    const liveAi = getLiveAiClient();
    if (!liveAi) {
      return res.status(503).json({
        ok: false,
        error: { code: 'AI_PROVIDER_NOT_CONFIGURED', message: 'GEMINI_API_KEY ausente.' },
      });
    }

    try {
      const response = await liveAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [{ role: 'user', parts: [{ text: parsed.data.text }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
          },
        },
      });
      const audioData =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || null;
      if (!audioData) {
        return res.status(502).json({
          ok: false,
          error: { code: 'TTS_EMPTY', message: 'Sin audio generado.' },
        });
      }
      return res.json({ ok: true, data: { audioBase64: audioData, sampleRate: 24000 } });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: {
          code: 'TTS_FAILED',
          message: err instanceof Error ? err.message : 'Error generando voz.',
        },
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 6. WebSocket Realtime Voice Bridge (/api/live-voice & /api/local-voice)
  // ---------------------------------------------------------------------------
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/api/live-voice' && url.pathname !== '/api/local-voice') {
      return;
    }

    const isLocalAdmin = isLocalAdminRequest({
      remoteAddress: req.socket?.remoteAddress,
      headers: req.headers,
    });

    // Strictly gate /api/local-voice to pure localhost
    if (url.pathname === '/api/local-voice' && !isLocalAdmin) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, url, isLocalAdmin);
    });
  });

  wss.on(
    'connection',
    async (
      clientWs: WebSocket,
      req: http.IncomingMessage,
      url: URL,
      isLocalAdmin: boolean
    ) => {
      const requestedProvider =
        url.pathname === '/api/local-voice'
          ? 'haru-local'
          : url.searchParams.get('agent') || 'gemini-live';

      const liveAi = getLiveAiClient();
      const haruStatus = isLocalAdmin ? await probeHaruSocketAvailability() : { available: false };
      const sessionKey = getClientIpKey(req);

      const fork = decideFork({
        requestedProvider,
        isLocalhost: isLocalAdmin,
        haruAvailable: haruStatus.available,
        geminiConfigured: Boolean(liveAi),
        breakerState: circuitBreakers,
        spendExceeded: spendLedger.isExceeded(sessionKey, { bypassSpendCap: isLocalAdmin }),
        bypassSpendCap: isLocalAdmin,
      });

      const sendToClient = (payload: Record<string, unknown>) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify(payload));
        }
      };

      if (!fork.ok) {
        sendToClient({
          type: 'bridge_error',
          code: fork.code,
          message: fork.reason,
          fallbackProvider: fork.fallbackProvider,
        });
        clientWs.close(1008, fork.code || 'PROVIDER_UNAVAILABLE');
        return;
      }

      if (fork.provider === 'haru-local') {
        sendToClient({
          type: 'bridge_error',
          code: 'HARU_UNAVAILABLE',
          message: 'El protocolo local Haru requiere servicio socket activo.',
          fallbackProvider: 'gemini-live',
        });
        clientWs.close(1008, 'HARU_UNAVAILABLE');
        return;
      }

      if (!liveAi) {
        sendToClient({
          type: 'bridge_error',
          code: 'GEMINI_NOT_CONFIGURED',
          message: 'GEMINI_API_KEY ausente en el servidor.',
          fallbackProvider: 'native-speech',
        });
        clientWs.close(1011, 'GEMINI_NOT_CONFIGURED');
        return;
      }

      const initialThinking = url.searchParams.get('thinkingLevel') || 'LOW';
      const initialVerbosity = url.searchParams.get('verbosity') || 'balanced';
      const initialMicMode = url.searchParams.get('micMode') || 'ptt';
      const initialSpeechRate = Number(url.searchParams.get('speechRate') || '1.0');
      const requestedDev = url.searchParams.get('devMode') === '1';

      let bridgeState = createInitialBridgeState({
        allowDevMode: isLocalAdmin,
        devMode: requestedDev,
        micMode: initialMicMode,
        verbosity: initialVerbosity,
        thinkingLevel: initialThinking,
        speechRate: initialSpeechRate,
      });

      const declarations = toGeminiLiveFunctionDeclarations({
        includeDevTools: Boolean(bridgeState.devMode),
        nonBlocking: true,
      }).map((d: Record<string, unknown>) => ({
        ...d,
        behavior: Behavior.NON_BLOCKING,
      })) as unknown as FunctionDeclaration[];

      const applyBridgeEvents = (
        events: { vendor: Array<Record<string, unknown>>; page: Array<Record<string, unknown>> },
        sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null
      ) => {
        for (const p of events.page) {
          sendToClient(p);
        }
        if (!sessionRef) return;
        for (const v of events.vendor) {
          if (v.type === 'function_call_output') {
            const responses = v.responses as Array<{
              id: string;
              name: string;
              response: Record<string, unknown>;
            }>;
            // CRITICAL Gemini Live rule: when thinkingLevel is LOW/MEDIUM/HIGH, omit scheduling!
            sessionRef.sendToolResponse({
              functionResponses: responses.map((r) => ({
                id: r.id,
                name: r.name,
                response: r.response,
              })),
            });
          } else if (v.type === 'session_update' && v.reason === 'runtime_hot_update') {
            try {
              sessionRef.sendContextUpdate({
                systemInstruction: buildLurgiaSystemInstruction({
                  verbosity: String(v.verbosity || bridgeState.verbosity),
                  devMode: Boolean(v.devMode),
                }),
              });
            } catch {
              // Ignore if connection is closing
            }
          }
        }
      };

      let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
      const connectedAt = Date.now();
      let closedGracefully = false;

      const timeoutTicker = setInterval(() => {
        const out = reduceBridge(bridgeState, { type: 'tool_timeout_tick' });
        bridgeState = out.state;
        applyBridgeEvents(out, liveSession);
      }, 500);

      try {
        const thinkingEnum = mapThinkingLevelEnum(bridgeState.thinkingLevel);
        const startRes = reduceBridge(
          bridgeState,
          {
            type: 'page_start',
            micMode: bridgeState.micMode,
            verbosity: bridgeState.verbosity,
            thinkingLevel: bridgeState.thinkingLevel,
            speechRate: bridgeState.speechRate,
            devMode: bridgeState.devMode,
          },
          { tools: declarations }
        );
        bridgeState = startRes.state;

        liveSession = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            ...(thinkingEnum !== ThinkingLevel.MINIMAL
              ? { thinkingConfig: { thinkingLevel: thinkingEnum } }
              : {}),
            tools: [{ functionDeclarations: declarations }],
            systemInstruction: buildLurgiaSystemInstruction({
              verbosity: String(bridgeState.verbosity),
              devMode: Boolean(bridgeState.devMode),
            }),
          },
          callbacks: {
            onopen: () => {
              circuitBreakers = clearProviderFailure(circuitBreakers, 'gemini-live');
              const openRes = reduceBridge(
                bridgeState,
                { type: 'vendor_open' },
                { tools: declarations }
              );
              bridgeState = openRes.state;
              const readyRes = reduceBridge(bridgeState, { type: 'session_updated' });
              bridgeState = readyRes.state;
              applyBridgeEvents(readyRes, liveSession);
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendToClient({
                  type: 'input_transcript',
                  text: content.inputTranscription.text,
                  epoch: bridgeState.epoch,
                });
              }
              if (content?.outputTranscription?.text) {
                sendToClient({
                  type: 'output_transcript',
                  text: content.outputTranscription.text,
                  epoch: bridgeState.epoch,
                });
              }
              if (content?.interrupted) {
                const intRes = reduceBridge(bridgeState, { type: 'upstream_interrupted' });
                bridgeState = intRes.state;
                applyBridgeEvents(intRes, liveSession);
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  const audioRes = reduceBridge(bridgeState, {
                    type: 'upstream_audio',
                    data: part.inlineData.data,
                    epoch: bridgeState.epoch,
                  });
                  bridgeState = audioRes.state;
                  applyBridgeEvents(audioRes, liveSession);
                }
              }

              for (const call of message.toolCall?.functionCalls ?? []) {
                const callId = call.id || `call-${Date.now().toString(36)}`;
                const name = call.name || '';
                const args = (call.args && typeof call.args === 'object' ? call.args : {}) as Record<
                  string,
                  unknown
                >;

                if (name === 'inspect_agent_telemetry') {
                  if (!bridgeState.devMode || !isLocalAdmin) {
                    const deniedRes = reduceBridge(bridgeState, {
                      type: 'tool_result',
                      callId,
                      result: { ok: false, error: 'LOCAL_ADMIN_ONLY' },
                    });
                    bridgeState = deniedRes.state;
                    applyBridgeEvents(deniedRes, liveSession);
                    continue;
                  }
                  const note = typeof args.diagnosticNote === 'string' ? args.diagnosticNote.trim() : '';
                  if (note) {
                    appendDevFeedbackLine({
                      ts: new Date().toISOString(),
                      category: 'lurgia-voice-tool',
                      note,
                    });
                  }
                  const telCallRes = reduceBridge(bridgeState, {
                    type: 'tool_call',
                    callId,
                    name,
                    args,
                  });
                  bridgeState = telCallRes.state;
                  const telOutRes = reduceBridge(bridgeState, {
                    type: 'tool_result',
                    callId,
                    result: { ok: true, recent: telemetryRing.recent(15) },
                  });
                  bridgeState = telOutRes.state;
                  applyBridgeEvents(telOutRes, liveSession);
                  continue;
                }

                const tcRes = reduceBridge(bridgeState, {
                  type: 'tool_call',
                  callId,
                  name,
                  args,
                });
                bridgeState = tcRes.state;
                applyBridgeEvents(tcRes, liveSession);
              }

              const status = content?.interactionStatus;
              if (status === InteractionStatus.IN_PROGRESS) {
                const sRes = reduceBridge(bridgeState, {
                  type: 'upstream_interaction_status',
                  status: 'IN_PROGRESS',
                });
                bridgeState = sRes.state;
                applyBridgeEvents(sRes, liveSession);
              } else if (status === InteractionStatus.IDLE) {
                const sRes = reduceBridge(bridgeState, {
                  type: 'upstream_interaction_status',
                  status: 'IDLE',
                });
                bridgeState = sRes.state;
                applyBridgeEvents(sRes, liveSession);
              }
            },
            onerror: (errEvent) => {
              if (!closedGracefully && Date.now() - connectedAt < 5000) {
                circuitBreakers = recordProviderFailure(circuitBreakers, 'gemini-live');
              }
              sendToClient({
                type: 'bridge_error',
                code: 'GEMINI_LIVE_ERROR',
                message:
                  errEvent instanceof Error
                    ? errEvent.message
                    : 'Error en la conexión de voz en tiempo real.',
              });
            },
            onclose: () => {
              if (!closedGracefully && Date.now() - connectedAt < 3500) {
                circuitBreakers = recordProviderFailure(circuitBreakers, 'gemini-live');
              }
              sendToClient({ type: 'session_closed' });
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.close();
              }
            },
          },
        });
      } catch (err) {
        clearInterval(timeoutTicker);
        circuitBreakers = recordProviderFailure(circuitBreakers, 'gemini-live');
        sendToClient({
          type: 'bridge_error',
          code: 'GEMINI_LIVE_CONNECT_FAILED',
          message: err instanceof Error ? err.message : 'No se pudo iniciar Gemini Live.',
          fallbackProvider: 'gemini-text-tts',
        });
        clientWs.close(1011, 'CONNECT_FAILED');
        return;
      }

      clientWs.on('message', (raw) => {
        if (!liveSession) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        } catch {
          return;
        }

        const msgType = String(msg.type || '');
        if (msgType === 'audio' && typeof msg.audio === 'string') {
          spendLedger.consume(sessionKey, 1, { bypassSpendCap: isLocalAdmin });
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
          return;
        }

        if (msgType === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          spendLedger.consume(sessionKey, 1, { bypassSpendCap: isLocalAdmin });
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
          return;
        }

        if (msgType === 'barge_in') {
          const bRes = reduceBridge(bridgeState, { type: 'barge_in' });
          bridgeState = bRes.state;
          applyBridgeEvents(bRes, liveSession);
          return;
        }

        if (msgType === 'set_runtime_options') {
          // Enforce allowDevMode at the WebSocket boundary
          const sanitizedDev = Boolean(isLocalAdmin && msg.devMode);
          const optRes = reduceBridge(bridgeState, {
            type: 'set_runtime_options',
            micMode: msg.micMode,
            verbosity: msg.verbosity,
            thinkingLevel: msg.thinkingLevel,
            speechRate: msg.speechRate,
            devMode: sanitizedDev,
          });
          bridgeState = optRes.state;
          applyBridgeEvents(optRes, liveSession);
          const updRes = reduceBridge(bridgeState, { type: 'session_updated' });
          bridgeState = updRes.state;
          applyBridgeEvents(updRes, liveSession);
          return;
        }

        if (msgType === 'context_sync' && typeof msg.summary === 'string') {
          try {
            liveSession.sendContextUpdate({
              systemInstruction: buildLurgiaSystemInstruction({
                verbosity: String(bridgeState.verbosity),
                devMode: Boolean(bridgeState.devMode),
                projectContextSummary: msg.summary.slice(0, 3000),
              }),
            });
          } catch {
            // Ignore closed stream
          }
          return;
        }

        if (msgType === 'tool_result' && typeof msg.callId === 'string') {
          const tRes = reduceBridge(bridgeState, {
            type: 'tool_result',
            callId: msg.callId,
            result: msg.result,
          });
          bridgeState = tRes.state;
          telemetryRing.push({
            source: 'live_tool',
            tool: String(msg.toolName || 'tool'),
            ok: !(msg.result && typeof msg.result === 'object' && (msg.result as { ok?: boolean }).ok === false),
            durationMs: typeof msg.durationMs === 'number' ? msg.durationMs : 0,
            epoch: bridgeState.epoch,
          });
          applyBridgeEvents(tRes, liveSession);
        }
      });

      clientWs.on('close', () => {
        closedGracefully = true;
        clearInterval(timeoutTicker);
        try {
          liveSession?.close();
        } catch {
          // Ignore close errors
        }
      });
    }
  );
}
