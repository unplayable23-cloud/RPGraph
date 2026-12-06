import { TextMetricsApi } from '../llm/tokenMetrics';
import { randomId } from '../utils/randomId';

export type PromptBlockRole = 'system' | 'user' | 'assistant';

export type PromptBlockMarker =
  | 'chat-history'
  | 'chat-examples'
  | 'lorebook-after'
  | 'post-history-instructions';

export interface PromptBlockImportedMeta {
  identifier: string;
  injectionPosition?: number;
  injectionDepth?: number;
}

export interface PromptBlock {
  /** Stable id minted with randomId() for plain-HTTP mobile compatibility. */
  id: string;
  /** Display name, emoji allowed: "👀Hybrid POV🥵🥶😣". */
  name: string;
  /** The prompt text itself. */
  text: string;
  role: PromptBlockRole;
  /** Toggle. Disabled blocks contribute nothing to the composed prompt. */
  enabled: boolean;
  /** Reserved markers act as positional anchors or special slots. */
  marker?: PromptBlockMarker;
  /** Provenance, for the import report and UI badges. */
  source: 'native' | 'imported';
  /** Preserved verbatim from an imported preset, for round-tripping later. */
  importedMeta?: PromptBlockImportedMeta;
}

export interface PromptPresetSamplers {
  temperature?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  maxResponseTokens?: number;
}

export interface PromptRegexScript {
  /** Stable id minted with randomId(). */
  id: string;
  scriptName: string;
  /** SillyTavern `/pattern/flags` string or raw regex pattern. */
  findRegex: string;
  replaceString: string;
  trimStrings: string[];
  /** SillyTavern placement codes: 1 = user input, 2 = AI output (others preserved for export). */
  placement: number[];
  disabled: boolean;
  markdownOnly: boolean;
  promptOnly: boolean;
  runOnEdit: boolean;
  /** 0 = none, 1 = raw macro substitution in findRegex, 2 = regex-escaped substitution. */
  substituteRegex: number;
  minDepth: number | null;
  maxDepth: number | null;
}

export interface PromptPreset {
  id: string;
  name: string;
  /** Ordered. Array order IS the composition order. */
  blocks: PromptBlock[];
  /** Ordered SillyTavern-compatible regex scripts bundled with this preset. */
  regexScripts?: PromptRegexScript[];
  /** Blank/undefined means "use the connection's value". Never defaults to a number. */
  samplers?: PromptPresetSamplers;
  updatedAt: string;
}

export interface ComposePromptContext {
  chatHistory?: string;
  chatExamples?: string;
  lorebookAfter?: string;
  user?: string;
  char?: string;
}

export interface ComposedPrompt {
  before: string;
  after: string;
}

const VALID_ROLES = new Set<PromptBlockRole>(['system', 'user', 'assistant']);
const VALID_MARKERS = new Set<PromptBlockMarker>([
  'chat-history',
  'chat-examples',
  'lorebook-after',
  'post-history-instructions',
]);

/**
 * Pure markers have no editable user prose of their own; `post-history-instructions`
 * (`jailbreak` in SillyTavern) carries real text and remains editable.
 */
export function isReadOnlyMarker(marker?: PromptBlockMarker): boolean {
  return (
    marker === 'chat-history' ||
    marker === 'chat-examples' ||
    marker === 'lorebook-after'
  );
}

/**
 * Remove SillyTavern author comments (`{{//...}}`, including multiline) and apply
 * `{{trim}}` (removing the token and surrounding whitespace/newlines).
 */
export function cleanPromptMacros(text: string): string {
  // Strip {{//...}} comments completely (non-greedy across newlines).
  let out = text.replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
  // Handle {{trim}} by removing surrounding whitespace and the token itself.
  out = out.replace(/[ \t\r\n]*\{\{\s*trim\s*\}\}[ \t\r\n]*/gi, '');
  return out.trim();
}

/**
 * Return unique unsupported `{{...}}` macro tokens left in text.
 * Known macros: `{{user}}`, `{{char}}`, `{{trim}}`, `{{//...}}`.
 */
export function findUnsupportedMacros(text: string): string[] {
  const found = new Set<string>();
  const pattern = /\{\{([\s\S]*?)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const raw = match[0];
    const inner = match[1].trim();
    if (inner.startsWith('//')) continue;
    const lower = inner.toLowerCase();
    if (lower === 'user' || lower === 'char' || lower === 'trim') continue;
    found.add(raw);
  }
  return Array.from(found);
}

/**
 * Resolve runtime prompt macros: strip `{{//...}}`, apply `{{trim}}`,
 * and substitute `{{user}}` / `{{char}}` when names are supplied.
 * Any other `{{...}}` token survives verbatim as literal text.
 */
export function resolvePromptMacros(
  text: string,
  vars?: { user?: string; char?: string },
): string {
  let out = text.replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
  out = out.replace(/[ \t\r\n]*\{\{\s*trim\s*\}\}[ \t\r\n]*/gi, '');
  if (vars?.user !== undefined && vars.user.trim()) {
    const userName = vars.user.trim();
    out = out.replace(/\{\{\s*user\s*\}\}/gi, () => userName);
  }
  if (vars?.char !== undefined && vars.char.trim()) {
    const charName = vars.char.trim();
    out = out.replace(/\{\{\s*char\s*\}\}/gi, () => charName);
  }
  return out.trim();
}

/**
 * Compose a preset's enabled blocks into RPGraph's before/after prompt slots.
 *
 * Rules:
 * - Walk `blocks` in array order; skip `enabled === false`.
 * - `chat-history` splits `before` and `after` around the prompt switch's upstream inputValue.
 * - `chat-examples` and `lorebook-after` contribute `context.chatExamples` / `context.lorebookAfter`
 *   when provided (omitted at RPGraph runtime so upstream graph outputs are never duplicated).
 * - `post-history-instructions` always lands in `after`, regardless of list position, using its text.
 * - Join with `\n\n`, trim trailing whitespace, and never emit an empty block's separator.
 */
export function composePromptFromPreset(
  preset: PromptPreset,
  context: ComposePromptContext = {},
): ComposedPrompt {
  const beforeParts: string[] = [];
  const afterParts: string[] = [];
  const postHistoryParts: string[] = [];
  let seenChatHistory = false;

  const pushPart = (target: string[], raw: string | undefined) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (trimmed) target.push(trimmed);
  };

  for (const block of preset.blocks) {
    if (!block.enabled) continue;

    if (block.marker === 'chat-history') {
      seenChatHistory = true;
      continue;
    }

    if (block.marker === 'chat-examples') {
      const value = context.chatExamples
        ? resolvePromptMacros(context.chatExamples, context)
        : '';
      pushPart(seenChatHistory ? afterParts : beforeParts, value);
      continue;
    }

    if (block.marker === 'lorebook-after') {
      const value = context.lorebookAfter
        ? resolvePromptMacros(context.lorebookAfter, context)
        : '';
      pushPart(seenChatHistory ? afterParts : beforeParts, value);
      continue;
    }

    if (block.marker === 'post-history-instructions') {
      const resolved = resolvePromptMacros(block.text, context);
      pushPart(postHistoryParts, resolved);
      continue;
    }

    const resolved = resolvePromptMacros(block.text, context);
    pushPart(seenChatHistory ? afterParts : beforeParts, resolved);
  }

  // `post-history-instructions` always lands in `after`.
  const allAfter = [...afterParts, ...postHistoryParts];

  return {
    before: beforeParts.join('\n\n').trimEnd(),
    after: allAfter.join('\n\n').trimEnd(),
  };
}

export interface PresetTokenEstimate {
  totalTokens: number;
  activeBlockCount: number;
  totalBlockCount: number;
  blockTokensById: Record<string, number>;
}

export function estimatePresetTokens(
  preset: PromptPreset,
  bytesPerToken?: number,
): PresetTokenEstimate {
  const metrics = new TextMetricsApi(bytesPerToken);
  const blockTokensById: Record<string, number> = {};
  let totalTokens = 0;
  let activeBlockCount = 0;

  for (const block of preset.blocks) {
    const tokens = isReadOnlyMarker(block.marker)
      ? 0
      : block.text.trim()
        ? metrics.measure(block.text).tokens
        : 0;
    blockTokensById[block.id] = tokens;
    if (block.enabled) {
      if (!isReadOnlyMarker(block.marker)) {
        activeBlockCount += 1;
      }
      totalTokens += tokens;
    }
  }

  return {
    totalTokens,
    activeBlockCount,
    totalBlockCount: preset.blocks.length,
    blockTokensById,
  };
}

export function formatEstimatedTokens(tokens: number): string {
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1)}k`;
  }
  return String(tokens);
}

export function createNativeBlock(
  partial: Partial<PromptBlock> & { name: string; text?: string },
): PromptBlock {
  return {
    id: partial.id ?? randomId(),
    name: partial.name,
    text: partial.text ?? '',
    role: partial.role ?? 'system',
    enabled: partial.enabled ?? true,
    ...(partial.marker ? { marker: partial.marker } : {}),
    source: partial.source ?? 'native',
    ...(partial.importedMeta ? { importedMeta: partial.importedMeta } : {}),
  };
}

export function createEmptyPreset(name = 'New Prompt Preset'): PromptPreset {
  return {
    id: randomId(),
    name,
    blocks: [
      createNativeBlock({
        name: 'System Instructions',
        text: '',
        role: 'system',
        enabled: true,
      }),
      createNativeBlock({
        name: 'Chat History',
        text: '',
        role: 'system',
        enabled: true,
        marker: 'chat-history',
      }),
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function seedPresetFromWorkflowSlot(params: {
  name?: string;
  slotTitle?: string;
  promptBefore: string;
  promptAfter: string;
}): PromptPreset {
  const blocks: PromptBlock[] = [];
  const trimmedBefore = params.promptBefore.trim();
  const trimmedAfter = params.promptAfter.trim();
  const slotTitle = params.slotTitle?.trim() || 'RP Prompt Normal';

  if (trimmedBefore) {
    blocks.push(
      createNativeBlock({
        name: `${slotTitle} (Before)`,
        text: trimmedBefore,
        role: 'system',
        enabled: true,
      }),
    );
  }

  blocks.push(
    createNativeBlock({
      name: 'Chat History',
      text: '',
      role: 'system',
      enabled: true,
      marker: 'chat-history',
    }),
  );

  if (trimmedAfter) {
    blocks.push(
      createNativeBlock({
        name: slotTitle,
        text: trimmedAfter,
        role: 'system',
        enabled: true,
      }),
    );
  }

  return {
    id: randomId(),
    name: params.name?.trim() || 'Workflow Normal RP',
    blocks,
    updatedAt: new Date().toISOString(),
  };
}

export function createNativeRegexScript(
  partial: Partial<PromptRegexScript> = {},
): PromptRegexScript {
  return {
    id: partial.id ?? randomId(),
    scriptName: partial.scriptName ?? 'New Regex Script',
    findRegex: partial.findRegex ?? '',
    replaceString: partial.replaceString ?? '',
    trimStrings: partial.trimStrings ? [...partial.trimStrings] : [],
    placement: partial.placement ? [...partial.placement] : [2],
    disabled: partial.disabled ?? false,
    markdownOnly: partial.markdownOnly ?? true,
    promptOnly: partial.promptOnly ?? false,
    runOnEdit: partial.runOnEdit ?? false,
    substituteRegex: partial.substituteRegex ?? 0,
    minDepth: partial.minDepth ?? null,
    maxDepth: partial.maxDepth ?? null,
  };
}

export function duplicatePreset(preset: PromptPreset, copyName?: string): PromptPreset {
  return {
    id: randomId(),
    name: copyName?.trim() || `${preset.name} (Copy)`,
    blocks: preset.blocks.map((block) => ({
      ...block,
      id: randomId(),
      ...(block.importedMeta ? { importedMeta: { ...block.importedMeta } } : {}),
    })),
    ...(preset.regexScripts?.length
      ? {
          regexScripts: preset.regexScripts.map((script) => ({
            ...script,
            id: randomId(),
            trimStrings: [...script.trimStrings],
            placement: [...script.placement],
          })),
        }
      : {}),
    ...(preset.samplers ? { samplers: { ...preset.samplers } } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function finiteNumberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function positiveIntOrUndefined(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return Math.trunc(value);
}

export function sanitizePromptPresetSamplers(value: unknown): PromptPresetSamplers | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const temperature = finiteNumberOrUndefined(raw.temperature);
  const topP = finiteNumberOrUndefined(raw.topP);
  const presencePenalty = finiteNumberOrUndefined(raw.presencePenalty);
  const frequencyPenalty = finiteNumberOrUndefined(raw.frequencyPenalty);
  const maxResponseTokens = positiveIntOrUndefined(raw.maxResponseTokens);

  const result: PromptPresetSamplers = {};
  if (temperature !== undefined) result.temperature = temperature;
  if (topP !== undefined) result.topP = topP;
  if (presencePenalty !== undefined) result.presencePenalty = presencePenalty;
  if (frequencyPenalty !== undefined) result.frequencyPenalty = frequencyPenalty;
  if (maxResponseTokens !== undefined) result.maxResponseTokens = maxResponseTokens;

  return Object.keys(result).length > 0 ? result : undefined;
}

function sanitizeImportedMeta(value: unknown): PromptBlockImportedMeta | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.identifier !== 'string' || !raw.identifier.trim()) {
    return undefined;
  }
  const injectionPosition = finiteNumberOrUndefined(raw.injectionPosition);
  const injectionDepth = finiteNumberOrUndefined(raw.injectionDepth);
  return {
    identifier: raw.identifier,
    ...(injectionPosition !== undefined ? { injectionPosition } : {}),
    ...(injectionDepth !== undefined ? { injectionDepth } : {}),
  };
}

function sanitizePromptBlock(value: unknown): PromptBlock | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.name !== 'string') {
    return undefined;
  }
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : randomId();
  const text = typeof raw.text === 'string' ? raw.text : '';
  const role: PromptBlockRole =
    typeof raw.role === 'string' && VALID_ROLES.has(raw.role as PromptBlockRole)
      ? (raw.role as PromptBlockRole)
      : 'system';
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : true;
  const marker: PromptBlockMarker | undefined =
    typeof raw.marker === 'string' && VALID_MARKERS.has(raw.marker as PromptBlockMarker)
      ? (raw.marker as PromptBlockMarker)
      : undefined;
  const source: 'native' | 'imported' = raw.source === 'imported' ? 'imported' : 'native';
  const importedMeta = sanitizeImportedMeta(raw.importedMeta);

  return {
    id,
    name: raw.name,
    text,
    role,
    enabled,
    ...(marker ? { marker } : {}),
    source,
    ...(importedMeta ? { importedMeta } : {}),
  };
}

function depthOrNull(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.trunc(value);
}

export function sanitizePromptRegexScript(value: unknown): PromptRegexScript | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.findRegex !== 'string') {
    return undefined;
  }
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : randomId();
  const scriptName =
    typeof raw.scriptName === 'string' && raw.scriptName.trim()
      ? raw.scriptName.trim()
      : 'Unnamed Regex';
  const replaceString = typeof raw.replaceString === 'string' ? raw.replaceString : '';
  const trimStrings = Array.isArray(raw.trimStrings)
    ? raw.trimStrings.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const placement = Array.isArray(raw.placement)
    ? raw.placement
        .filter((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry))
        .map((entry) => Math.trunc(entry))
    : [2];
  const substituteRegex =
    typeof raw.substituteRegex === 'number' && Number.isFinite(raw.substituteRegex)
      ? Math.trunc(raw.substituteRegex)
      : 0;

  return {
    id,
    scriptName,
    findRegex: raw.findRegex,
    replaceString,
    trimStrings,
    placement,
    disabled: typeof raw.disabled === 'boolean' ? raw.disabled : false,
    markdownOnly: typeof raw.markdownOnly === 'boolean' ? raw.markdownOnly : false,
    promptOnly: typeof raw.promptOnly === 'boolean' ? raw.promptOnly : false,
    runOnEdit: typeof raw.runOnEdit === 'boolean' ? raw.runOnEdit : false,
    substituteRegex,
    minDepth: depthOrNull(raw.minDepth),
    maxDepth: depthOrNull(raw.maxDepth),
  };
}

export function sanitizePromptRegexScripts(value: unknown): PromptRegexScript[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const seenIds = new Set<string>();
  const scripts: PromptRegexScript[] = [];
  for (const rawEntry of value) {
    const sanitized = sanitizePromptRegexScript(rawEntry);
    if (!sanitized) continue;
    let scriptId = sanitized.id;
    while (seenIds.has(scriptId)) {
      scriptId = randomId();
    }
    seenIds.add(scriptId);
    scripts.push({ ...sanitized, id: scriptId });
  }
  return scripts.length > 0 ? scripts : undefined;
}

/**
 * Permissively sanitize persisted presets. Malformed presets or blocks are dropped
 * individually rather than rejecting the rest of settings.json.
 */
export function sanitizePromptPresets(value: unknown): PromptPreset[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seenIds = new Set<string>();
  const presets: PromptPreset[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const raw = entry as Record<string, unknown>;
    if (typeof raw.name !== 'string' || !raw.name.trim() || !Array.isArray(raw.blocks)) {
      continue;
    }
    let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : randomId();
    while (seenIds.has(id)) {
      id = randomId();
    }
    seenIds.add(id);

    const blocks: PromptBlock[] = [];
    const seenBlockIds = new Set<string>();
    for (const rawBlock of raw.blocks) {
      const sanitized = sanitizePromptBlock(rawBlock);
      if (!sanitized) continue;
      let blockId = sanitized.id;
      while (seenBlockIds.has(blockId)) {
        blockId = randomId();
      }
      seenBlockIds.add(blockId);
      blocks.push({ ...sanitized, id: blockId });
    }

    const regexScripts = sanitizePromptRegexScripts(raw.regexScripts);
    const samplers = sanitizePromptPresetSamplers(raw.samplers);
    const updatedAt =
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt
        : new Date().toISOString();

    presets.push({
      id,
      name: raw.name.trim(),
      blocks,
      ...(regexScripts ? { regexScripts } : {}),
      ...(samplers ? { samplers } : {}),
      updatedAt,
    });
  }
  return presets;
}

export function sanitizeActivePromptPresetId(
  value: unknown,
  presets: PromptPreset[],
): string | undefined {
  if (typeof value !== 'string' || !value.trim()) {
    return undefined;
  }
  return presets.some((preset) => preset.id === value) ? value : undefined;
}
