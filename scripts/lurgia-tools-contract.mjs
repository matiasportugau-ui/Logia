import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const STUDIO_TOOL_NAMES = Object.freeze([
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
  'control_bandoneon_radio',
  'inspect_agent_telemetry',
]);

const CONTRACT_PATH = path.resolve(__dirname, 'studio-tools.json');

export function loadStudioToolsContract(contractPath = CONTRACT_PATH) {
  const raw = fs.readFileSync(contractPath, 'utf8');
  const parsed = JSON.parse(raw);

  if (!parsed || !Array.isArray(parsed.orderedToolNames) || !Array.isArray(parsed.tools)) {
    throw new Error('STUDIO_TOOLS_INVALID_SCHEMA: missing orderedToolNames or tools array.');
  }

  if (parsed.orderedToolNames.length !== STUDIO_TOOL_NAMES.length) {
    throw new Error(
      `STUDIO_TOOLS_COUNT_MISMATCH: expected ${STUDIO_TOOL_NAMES.length}, got ${parsed.orderedToolNames.length}`
    );
  }

  for (let i = 0; i < STUDIO_TOOL_NAMES.length; i += 1) {
    if (parsed.orderedToolNames[i] !== STUDIO_TOOL_NAMES[i]) {
      throw new Error(
        `STUDIO_TOOLS_ORDER_DRIFT at index ${i}: expected "${STUDIO_TOOL_NAMES[i]}", got "${parsed.orderedToolNames[i]}"`
      );
    }
    const def = parsed.tools[i];
    if (!def || def.name !== STUDIO_TOOL_NAMES[i]) {
      throw new Error(
        `STUDIO_TOOLS_DEF_DRIFT at index ${i}: expected tool "${STUDIO_TOOL_NAMES[i]}", got "${def?.name}"`
      );
    }
    if (!def.description || typeof def.description !== 'string') {
      throw new Error(`STUDIO_TOOLS_MISSING_DESC for "${def.name}"`);
    }
    if (!def.parameters || def.parameters.type !== 'object') {
      throw new Error(`STUDIO_TOOLS_INVALID_PARAMS for "${def.name}"`);
    }
  }

  return parsed;
}

const VALIDATED_CONTRACT = loadStudioToolsContract();

export function getCanonicalToolDefinitions({ includeDevTools = false } = {}) {
  return VALIDATED_CONTRACT.tools.filter((tool) =>
    includeDevTools ? true : tool.name !== 'inspect_agent_telemetry'
  );
}

/**
 * Converts JSON Schema parameter trees to @google/genai Type enums without external deps.
 */
function toGenAiSchema(schema) {
  if (!schema || typeof schema !== 'object') {
    return { type: 'STRING' };
  }
  const typeMap = {
    object: 'OBJECT',
    array: 'ARRAY',
    string: 'STRING',
    number: 'NUMBER',
    integer: 'INTEGER',
    boolean: 'BOOLEAN',
  };
  const out = {
    type: typeMap[schema.type] || 'STRING',
  };
  if (schema.description) out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum.map((v) => String(v));
  if (schema.properties && typeof schema.properties === 'object') {
    out.properties = {};
    for (const [key, val] of Object.entries(schema.properties)) {
      out.properties[key] = toGenAiSchema(val);
    }
  }
  if (schema.items) {
    out.items = toGenAiSchema(schema.items);
  }
  if (Array.isArray(schema.required) && schema.required.length > 0) {
    out.required = [...schema.required];
  }
  return out;
}

/**
 * Gemini Live FunctionDeclarations.
 * In LOW/MEDIUM/HIGH thinking modes, every declaration MUST set behavior: "NON_BLOCKING".
 */
export function toGeminiLiveFunctionDeclarations({
  includeDevTools = false,
  nonBlocking = true,
} = {}) {
  return getCanonicalToolDefinitions({ includeDevTools }).map((tool) => ({
    name: tool.name,
    description: tool.description,
    ...(nonBlocking ? { behavior: 'NON_BLOCKING' } : {}),
    parameters: toGenAiSchema(tool.parameters),
  }));
}

/**
 * Gemini Interactions API (ai.interactions.create) function tool declarations.
 */
export function toGeminiInteractionsTools({ includeDevTools = false } = {}) {
  return getCanonicalToolDefinitions({ includeDevTools }).map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  }));
}

/**
 * Standard MCP JSON-RPC 2.0 tools/list shape.
 */
export function toMcpToolSchemas({ includeDevTools = false } = {}) {
  return getCanonicalToolDefinitions({ includeDevTools }).map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters,
  }));
}

/**
 * Deterministic fallback intent parser when a text/voice model replies with plain text
 * describing an explicit mutator command without emitting a function_call.
 */
export function parseFallbackMutatorIntent(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const text = rawText.trim().toLowerCase();
  if (!text) return null;

  if (/\b(deshacer|undo|volver atrás|volvé atrás)\b/.test(text)) {
    return { name: 'undo_last_change', args: {} };
  }
  if (/\b(rehacer|redo)\b/.test(text)) {
    return { name: 'redo_last_change', args: {} };
  }

  // Step navigation
  const stepMatch = text.match(/\b(?:paso|step)\s*([1-4])\b/);
  if (stepMatch) {
    return {
      name: 'control_workspace_view',
      args: { wizardStep: Number(stepMatch[1]) },
    };
  }

  // Explicit template switches
  if (/\b(canal\s*u|perfil\s*u)\b/.test(text) && !/\d+\s*[x×]\s*\d+/.test(text)) {
    return {
      name: 'select_profile_template',
      args: { templateQuery: 'tpl-u-channel', goToStep: 2 },
    };
  }
  if (/\b([aá]ngulo\s*l|esquinero\s*l)\b/.test(text) && !/\d+\s*[x×]\s*\d+/.test(text)) {
    return {
      name: 'select_profile_template',
      args: { templateQuery: 'tpl-l-angle', goToStep: 2 },
    };
  }
  if (/\b(perfil\s*c|correa\s*c)\b/.test(text) && !/\d+\s*[x×]\s*\d+/.test(text)) {
    return {
      name: 'select_profile_template',
      args: { templateQuery: 'tpl-c-purlin', goToStep: 2 },
    };
  }

  // Explicit numeric profile dimensions e.g. "50x100x50"
  const dimsMatch = text.match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?/);
  if (dimsMatch) {
    const nums = [dimsMatch[1], dimsMatch[2], dimsMatch[3]]
      .filter(Boolean)
      .map((s) => Number(s.replace(',', '.')));
    if (nums.every((n) => Number.isFinite(n) && n > 0 && n <= 3000)) {
      const bends = nums.slice(1).map(() => ({ turnDeg: 90 }));
      return {
        name: 'configure_profile_geometry',
        args: { segmentsMm: nums, bends },
      };
    }
  }

  // Explicit budget addition
  if (/\b(agregar|sumar|sumá)\b.*\b(presupuesto|proyecto)\b/.test(text)) {
    return {
      name: 'add_line_to_budget',
      args: { goToBudgetStep: false },
    };
  }

  // Steampunk Bandoneon Radio backing track voice/text commands
  if (/\b(bandone[oó]n|radio|m[uú]sica|backing\s*track|la\s*jefa\s*del\s*acero|canci[oó]n)\b/.test(text)) {
    if (/\b(paus[aáe]|par[aáe]|fren[aáe]|deten[eé]|apag[aáe])\b/.test(text)) {
      return { name: 'control_bandoneon_radio', args: { action: 'pause' } };
    }
    if (/\b(silenci[aáe]|mute|call[aáe])\b/.test(text)) {
      return { name: 'control_bandoneon_radio', args: { action: 'mute' } };
    }
    if (/\b(vintage|valvular|antigu[ao])\b/.test(text)) {
      return { name: 'control_bandoneon_radio', args: { eqMode: 'vintage', expanded: true } };
    }
    if (/\b(hi[-\s]?fi|directo|estudio|normal)\b/.test(text)) {
      return { name: 'control_bandoneon_radio', args: { eqMode: 'hifi', expanded: true } };
    }
    if (/\b(sub[ií]|m[aá]s\s+fuerte|m[aá]s\s+alto)\b/.test(text)) {
      return { name: 'control_bandoneon_radio', args: { action: 'volume_up' } };
    }
    if (/\b(baj[aá]|m[aá]s\s+bajo|despacio|suave)\b/.test(text)) {
      return { name: 'control_bandoneon_radio', args: { action: 'volume_down' } };
    }
    if (/\b(pon[eé]|reproduc[ií]|prend[eé]|encend[eé]|play|toc[aá]|son[aá])\b/.test(text)) {
      return { name: 'control_bandoneon_radio', args: { action: 'play', expanded: true } };
    }
  }

  return null;
}
