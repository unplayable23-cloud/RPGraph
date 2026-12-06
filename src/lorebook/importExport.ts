import type { LoreEntry, Lorebook } from './lorebookTypes';
import { currentLorebookVersion, emptyLorebook, normalizeLoreEntry } from './model';

export type LorebookCompatWarning = {
  /** Human-readable warning text. */
  message: string;
  /** Affected source uids/setting keys, when applicable. */
  refs?: string[];
};

export type DetectedLorebookFormat =
  | { format: 'st-world-info' }
  | { format: 'character-book-v2' }
  | { format: 'rpgraph' }
  | { format: 'unknown'; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string') ? [...value] : [];
}

function numberValue(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** ST selectiveLogic enum -> RPGraph logic (verified world-info.js world_info_logic). */
const ST_LOGIC = ['and_any', 'not_all', 'not_any', 'and_all'] as const;

/** ST position enum -> RPGraph position (verified world-info.js world_info_position). */
function positionFromSt(position: number): { position: LoreEntry['position']; positionRaw: number } {
  // 0 before, 1 after, 2 ANTop, 3 ANBottom, 4 atDepth, 5 EMTop, 6 EMBottom, 7 outlet
  if (position === 0) {
    return { position: 'before-context', positionRaw: position };
  }
  if (position === 1) {
    return { position: 'after-context', positionRaw: position };
  }
  if (position === 4) {
    return { position: 'at-depth', positionRaw: position };
  }
  return { position: 'unsupported', positionRaw: position };
}

/** RPGraph position -> ST position enum for export. */
function positionToSt(position: LoreEntry['position'], positionRaw: number | null): number {
  if (position === 'before-context') return 0;
  if (position === 'after-context') return 1;
  if (position === 'at-depth') return 4;
  return positionRaw ?? 2;
}

function characterFilterFromSt(value: unknown): LoreEntry['characterFilter'] {
  if (!isRecord(value)) {
    return { names: [], tags: [], isExclude: false };
  }
  return {
    names: stringArray(value.names),
    tags: stringArray(value.tags),
    isExclude: booleanValue(value.isExclude, false),
  };
}

/**
 * Structure-based format detection (no filename reliance).
 * - ST World Info: object with `entries` as a UID-keyed object whose entries use
 *   ST field names (`key`, `keysecondary`, ...).
 * - Character Book V2: object with `entries` as an array whose entries use V2
 *   field names (`keys`, `insertion_order`, ...), optionally wrapped in
 *   `character_book` or a V2 card's `data.character_book`.
 */
export function detectLorebookFormat(value: unknown): DetectedLorebookFormat {
  if (!isRecord(value)) {
    return { format: 'unknown', reason: 'The file is not a JSON object.' };
  }
  const book = isRecord(value.character_book)
    ? value.character_book
    : isRecord(value.data) && isRecord(value.data.character_book)
      ? value.data.character_book
      : value;
  if (isRecord(book) && book.format === 'rpgraph-lorebook') {
    return { format: 'rpgraph' };
  }
  if (isRecord(book) && isRecord(book.entries)) {
    const entries = Object.values(book.entries).slice(0, 5);
    const stScore = entries.filter(isRecord).filter((entry) => 'key' in entry && 'content' in entry).length;
    if (stScore > 0 || Object.keys(book.entries).length === 0) {
      return { format: 'st-world-info' };
    }
    return { format: 'unknown', reason: 'An entries object was found, but its entries do not use SillyTavern World Info field names (expected `key` and `content` fields).' };
  }
  if (isRecord(book) && Array.isArray(book.entries)) {
    const entries = book.entries.slice(0, 5);
    const v2Score = entries.filter(isRecord).filter((entry) => 'keys' in entry && 'content' in entry).length;
    if (v2Score > 0) {
      return { format: 'character-book-v2' };
    }
    return { format: 'unknown', reason: 'An entries array was found, but its entries do not use Character Book V2 field names (expected `keys` and `content` fields).' };
  }
  return { format: 'unknown', reason: 'No `entries` object or array was found.' };
}

/** Compatibility warnings shared by both importers. */
function entryCompatWarnings(entry: LoreEntry): LorebookCompatWarning[] {
  const warnings: LorebookCompatWarning[] = [];
  const preserved = entry.preserved;
  const uidLabel = entry.sourceUid ?? entry.title ?? entry.id;
  if (preserved['keyMatchMode'] !== undefined) {
    warnings.push({
      message: `Entry ${uidLabel}: "keyMatchMode" is a tool-specific field RPGraph does not interpret (whole-word matching is controlled by matchWholeWords); stored unchanged.`,
      refs: [String(preserved['keyMatchMode'])],
    });
  }
  if (entry.position === 'unsupported') {
    warnings.push({
      message: `Entry ${uidLabel}: SillyTavern position ${entry.positionRaw} (Author's Note / Example Messages / Emergency Menu / Outlet) is not supported; the entry is preserved and exported intact but never injected.`,
    });
  }
  if (entry.position === 'at-depth') {
    warnings.push({
      message: `Entry ${uidLabel}: depth insertion (position 4) is planned for a later phase; the entry is preserved and exported intact but not injected yet.`,
    });
  }
  if (preserved['sticky'] !== null && preserved['sticky'] !== undefined
    || preserved['cooldown'] !== null && preserved['cooldown'] !== undefined
    || preserved['delay'] !== null && preserved['delay'] !== undefined) {
    warnings.push({
      message: `Entry ${uidLabel}: sticky/cooldown/delay timed activation is not supported yet; values are stored and exported intact but have no effect.`,
    });
  }
  if (Array.isArray(preserved['triggers']) && (preserved['triggers'] as unknown[]).length > 0) {
    warnings.push({
      message: `Entry ${uidLabel}: generation-type triggers are not supported yet; values are stored and exported intact but have no effect.`,
    });
  }
  if (preserved['vectorized'] === true) {
    warnings.push({
      message: `Entry ${uidLabel}: "vectorized" (SillyTavern Vector Storage) has no RPGraph equivalent; the flag is stored unchanged and has no effect.`,
    });
  }
  if (typeof entry.content === 'string' && entry.content.includes('{{')) {
    warnings.push({
      message: `Entry ${uidLabel}: content contains SillyTavern macros ({{...}}); RPGraph does not substitute them, so the literal text is injected as-is.`,
    });
  }
  if (isRecord(entry.characterFilter) && entry.characterFilter.tags.length > 0) {
    warnings.push({
      message: `Entry ${uidLabel}: character-filter tags are stored but RPGraph has no character tags; only names are applied.`,
    });
  }
  return warnings;
}

function bookCompatWarnings(sourceExtensions: Record<string, unknown> | null): LorebookCompatWarning[] {
  const warnings: LorebookCompatWarning[] = [];
  if (!sourceExtensions) {
    return warnings;
  }
  if (sourceExtensions['world_info_max_activations'] !== undefined) {
    warnings.push({
      message: '"world_info_max_activations" is not a SillyTavern core setting; no activation-count limit is applied. The value is stored and exported unchanged.',
      refs: ['world_info_max_activations'],
    });
  }
  if (sourceExtensions['world_info_overflow_alert'] !== undefined) {
    warnings.push({
      message: 'Budget status is always reported in the activation inspector; "world_info_overflow_alert" is stored and exported unchanged but not applied.',
      refs: ['world_info_overflow_alert'],
    });
  }
  if (sourceExtensions['world_info_min_activations'] !== undefined
    && numberValue(sourceExtensions['world_info_min_activations'], 0) > 0) {
    warnings.push({
      message: 'Minimum-activations depth widening is not supported yet; the value is stored and exported unchanged but has no effect.',
      refs: ['world_info_min_activations'],
    });
  }
  return warnings;
}

/** Maps ST global `extensions` keys into scan settings (known keys only). */
function scanFromStExtensions(extensions: Record<string, unknown> | null) {
  if (!extensions) {
    return {};
  }
  const scan: Partial<Lorebook['scan']> = {};
  if (typeof extensions['world_info_depth'] === 'number' && Number.isFinite(extensions['world_info_depth'])) {
    scan.scanDepth = Math.max(0, Math.floor(extensions['world_info_depth']));
  }
  if (typeof extensions['world_info_budget'] === 'number' && Number.isFinite(extensions['world_info_budget'])) {
    scan.budgetTokens = Math.max(0, Math.floor(extensions['world_info_budget']));
  }
  if (typeof extensions['world_info_case_sensitive'] === 'boolean') {
    scan.caseSensitive = extensions['world_info_case_sensitive'];
  }
  if (typeof extensions['world_info_match_whole_words'] === 'boolean') {
    scan.matchWholeWords = extensions['world_info_match_whole_words'];
  }
  if (typeof extensions['world_info_recursive_scanning'] === 'boolean') {
    scan.recursiveScanning = extensions['world_info_recursive_scanning'];
  }
  return scan;
}

/**
 * Imports standard SillyTavern World Info JSON (UID-keyed `entries` object).
 * Preserves sparse UIDs, raw uid JSON types, unknown fields, `meta`, and `extensions`.
 */
export function importStWorldInfo(value: unknown, fileName?: string): { lorebook: Lorebook; warnings: LorebookCompatWarning[] } {
  if (!isRecord(value)) {
    throw new Error('SillyTavern World Info import failed: the file is not a JSON object.');
  }
  const entriesRecord = value.entries;
  if (!isRecord(entriesRecord)) {
    throw new Error('SillyTavern World Info import failed: "entries" must be an object keyed by entry UID.');
  }
  const book = emptyLorebook(typeof value.name === 'string' ? value.name : fileName ?? 'Imported lorebook');
  book.source = { format: 'st-world-info', name: fileName };
  book.description = typeof value.description === 'string' ? value.description : '';
  book.scan = {
    ...book.scan,
    ...scanFromStExtensions(isRecord(value.extensions) ? value.extensions : null),
  };
  book.sourceMeta = isRecord(value.meta) ? value.meta : null;
  book.sourceExtensions = isRecord(value.extensions) ? value.extensions : null;

  const warnings: LorebookCompatWarning[] = [...bookCompatWarnings(book.sourceExtensions)];

  for (const [mapKey, rawEntry] of Object.entries(entriesRecord)) {
    if (!isRecord(rawEntry)) {
      warnings.push({ message: `Entry key ${mapKey}: not an object; skipped.`, refs: [mapKey] });
      continue;
    }
    const rawUid = rawEntry.uid ?? mapKey;
    const sourceUid = String(rawUid);
    const sourceUidRawType: 'string' | 'number' = typeof rawUid === 'number' ? 'number' : 'string';
    const positionRaw = optionalNumber(rawEntry.position);
    const mappedPosition = positionRaw === null
      ? { position: 'before-context' as const, positionRaw: null }
      : positionFromSt(positionRaw);
    // Unknown/extra fields preserved verbatim.
    const preserved: Record<string, unknown> = {};
    for (const [field, fieldValue] of Object.entries(rawEntry)) {
      if (field === 'uid' || field === 'key' || field === 'keysecondary' || field === 'comment'
        || field === 'content' || field === 'constant' || field === 'selective' || field === 'selectiveLogic'
        || field === 'order' || field === 'position' || field === 'disable' || field === 'probability'
        || field === 'useProbability' || field === 'depth' || field === 'group' || field === 'groupOverride'
        || field === 'groupWeight' || field === 'scanDepth' || field === 'caseSensitive'
        || field === 'matchWholeWords' || field === 'useGroupScoring' || field === 'excludeRecursion'
        || field === 'preventRecursion' || field === 'delayUntilRecursion' || field === 'ignoreBudget'
        || field === 'characterFilter') {
        continue;
      }
      preserved[field] = fieldValue;
    }
    const entry: LoreEntry = normalizeLoreEntry({
      id: `lore-${sourceUid}-${Math.random().toString(36).slice(2, 8)}`,
      sourceUid,
      sourceUidRawType,
      title: typeof rawEntry.comment === 'string' ? rawEntry.comment : '',
      content: typeof rawEntry.content === 'string' ? rawEntry.content : '',
      keys: stringArray(rawEntry.key),
      secondaryKeys: stringArray(rawEntry.keysecondary),
      secondaryLogic: ST_LOGIC[numberValue(rawEntry.selectiveLogic, 0)] ?? 'and_any',
      constant: booleanValue(rawEntry.constant, false),
      disabled: booleanValue(rawEntry.disable, false),
      order: numberValue(rawEntry.order, 100),
      ...mappedPosition,
      depth: optionalNumber(rawEntry.depth),
      role: rawEntry.role === null || rawEntry.role === undefined ? null : optionalNumber(rawEntry.role),
      probability: Math.min(100, Math.max(0, numberValue(rawEntry.probability, 100))),
      useProbability: booleanValue(rawEntry.useProbability, true),
      scanDepth: optionalNumber(rawEntry.scanDepth),
      // ST null means "inherit the book default" — keep null distinct from false.
      caseSensitive: rawEntry.caseSensitive === undefined || rawEntry.caseSensitive === null ? null : booleanValue(rawEntry.caseSensitive, false),
      matchWholeWords: rawEntry.matchWholeWords === undefined || rawEntry.matchWholeWords === null ? null : booleanValue(rawEntry.matchWholeWords, false),
      group: typeof rawEntry.group === 'string' ? rawEntry.group : '',
      groupOverride: booleanValue(rawEntry.groupOverride, false),
      groupWeight: numberValue(rawEntry.groupWeight, 100),
      // ST null means "inherit the book default" — keep null distinct from false.
      useGroupScoring: rawEntry.useGroupScoring === undefined || rawEntry.useGroupScoring === null ? null : booleanValue(rawEntry.useGroupScoring, false),
      excludeRecursion: booleanValue(rawEntry.excludeRecursion, false),
      preventRecursion: booleanValue(rawEntry.preventRecursion, false),
      delayUntilRecursion: numberValue(rawEntry.delayUntilRecursion, 0),
      ignoreBudget: booleanValue(rawEntry.ignoreBudget, false),
      characterFilter: characterFilterFromSt(rawEntry.characterFilter),
      outletName: typeof rawEntry.outletName === 'string' ? rawEntry.outletName : '',
      preserved,
    });
    book.entries.push(entry);
    warnings.push(...entryCompatWarnings(entry));
  }
  return { lorebook: book, warnings };
}

/** position mapping for V2 ('before_char' | 'after_char' — spec_v2.md). */
function positionFromV2(position: unknown): { position: LoreEntry['position']; positionRaw: number | null } {
  if (position === 'before_char' || position === 0) {
    return { position: 'before-context', positionRaw: 0 };
  }
  if (position === 'after_char' || position === 1) {
    return { position: 'after-context', positionRaw: 1 };
  }
  return { position: 'unsupported', positionRaw: typeof position === 'number' ? position : null };
}

/**
 * Imports Character Book V2 data (`entries` array with V2 field names),
 * including the `character_book` wrapper and V2 card `data.character_book`.
 * Book-level `scan_depth`, `token_budget`, and `recursive_scanning` are applied.
 */
export function importCharacterBookV2(value: unknown, fileName?: string): { lorebook: Lorebook; warnings: LorebookCompatWarning[] } {
  if (!isRecord(value)) {
    throw new Error('Character Book V2 import failed: the file is not a JSON object.');
  }
  const book = isRecord(value.character_book)
    ? value.character_book
    : isRecord(value.data) && isRecord(value.data.character_book)
      ? value.data.character_book
      : value;
  if (!isRecord(book) || !Array.isArray(book.entries)) {
    throw new Error('Character Book V2 import failed: no entries array found (expected data.character_book.entries or entries).');
  }
  const name = typeof book.name === 'string' && book.name
    ? book.name
    : typeof value.name === 'string' && value.name
      ? value.name
      : fileName ?? 'Imported character book';
  const lorebook = emptyLorebook(name);
  lorebook.source = { format: 'character-book-v2', name: fileName };
  lorebook.description = typeof book.description === 'string' ? book.description : '';
  lorebook.scan = {
    ...lorebook.scan,
    ...(typeof book.scan_depth === 'number' && Number.isFinite(book.scan_depth) ? { scanDepth: Math.max(0, Math.floor(book.scan_depth)) } : {}),
    ...(typeof book.token_budget === 'number' && Number.isFinite(book.token_budget) ? { budgetTokens: Math.max(0, Math.floor(book.token_budget)) } : {}),
    ...(typeof book.recursive_scanning === 'boolean' ? { recursiveScanning: book.recursive_scanning } : {}),
  };
  // Preserve the whole V2 book object's non-entry fields.
  const sourceExtensions: Record<string, unknown> = {};
  for (const [field, fieldValue] of Object.entries(book)) {
    if (field !== 'entries') {
      sourceExtensions[field] = fieldValue;
    }
  }
  lorebook.sourceExtensions = sourceExtensions;

  const warnings: LorebookCompatWarning[] = [];
  book.entries.forEach((rawEntry: unknown, index: number) => {
    if (!isRecord(rawEntry)) {
      warnings.push({ message: `Character Book entry ${index}: not an object; skipped.`, refs: [String(index)] });
      return;
    }
    const rawId = rawEntry.id ?? index;
    const sourceUid = String(rawId);
    const preserved: Record<string, unknown> = {};
    for (const [field, fieldValue] of Object.entries(rawEntry)) {
      if (field === 'keys' || field === 'secondary_keys' || field === 'content' || field === 'enabled'
        || field === 'insertion_order' || field === 'case_sensitive' || field === 'selective'
        || field === 'constant' || field === 'position' || field === 'id'
        || field === 'name' || field === 'comment') {
        continue;
      }
      preserved[field] = fieldValue;
    }
    const entry: LoreEntry = normalizeLoreEntry({
      id: `lore-${sourceUid}-${Math.random().toString(36).slice(2, 8)}`,
      sourceUid,
      sourceUidRawType: typeof rawId === 'number' ? 'number' : 'string',
      title: typeof rawEntry.comment === 'string' ? rawEntry.comment : (typeof rawEntry.name === 'string' ? rawEntry.name : ''),
      content: typeof rawEntry.content === 'string' ? rawEntry.content : '',
      keys: stringArray(rawEntry.keys),
      secondaryKeys: rawEntry.selective === true ? stringArray(rawEntry.secondary_keys) : [],
      secondaryLogic: 'and_any',
      constant: booleanValue(rawEntry.constant, false),
      disabled: rawEntry.enabled === false,
      order: numberValue(rawEntry.insertion_order, 100),
      ...positionFromV2(rawEntry.position),
      probability: 100,
      useProbability: true,
      caseSensitive: rawEntry.case_sensitive === undefined ? null : booleanValue(rawEntry.case_sensitive, false),
      preserved,
    });
    lorebook.entries.push(entry);
    warnings.push(...entryCompatWarnings(entry));
    if (typeof rawEntry.priority === 'number') {
      warnings.push({
        message: `Entry ${sourceUid}: Character Book V2 "priority" (budget discard order) is stored unchanged; RPGraph uses its own token budget.`,
      });
    }
  });
  return { lorebook, warnings };
}

/** Unified import: detects the format and dispatches. */
export function importLorebook(value: unknown, fileName?: string): { lorebook: Lorebook; warnings: LorebookCompatWarning[]; format: string } {
  const detected = detectLorebookFormat(value);
  if (detected.format === 'st-world-info') {
    const result = importStWorldInfo(value, fileName);
    return { ...result, format: detected.format };
  }
  if (detected.format === 'character-book-v2') {
    const result = importCharacterBookV2(value, fileName);
    return { ...result, format: detected.format };
  }
  if (detected.format === 'rpgraph') {
    return { lorebook: normalizeRpgraphLorebook(value), warnings: [], format: detected.format };
  }
  throw new Error(`Unrecognized lorebook JSON: ${detected.reason}`);
}

/** Tolerant native load. */
export function normalizeRpgraphLorebook(value: unknown): Lorebook {
  const book = value as Lorebook;
  if (!isRecord(book) || book.format !== 'rpgraph-lorebook') {
    throw new Error('The file is not an RPGraph lorebook.');
  }
  const entries = Array.isArray(book.entries) ? book.entries : [];
  return {
    ...book,
    version: currentLorebookVersion,
    entries: entries.map((entry) => normalizeLoreEntry(entry)),
  };
}

function uidForExport(entry: LoreEntry): string | number {
  if (entry.sourceUid === null) {
    return entry.id;
  }
  return entry.sourceUidRawType === 'number' ? Number(entry.sourceUid) : entry.sourceUid;
}

function characterFilterToSt(filter: LoreEntry['characterFilter']): Record<string, unknown> {
  if (!filter) {
    return { names: [], tags: [], isExclude: false };
  }
  return { names: filter.names, tags: filter.tags, isExclude: filter.isExclude };
}

const ST_LOGIC_TO_NUMBER: Record<LoreEntry['secondaryLogic'], number> = {
  and_any: 0,
  not_all: 1,
  not_any: 2,
  and_all: 3,
};

/**
 * Exports back to SillyTavern World Info JSON: UID-keyed entries map with the
 * original uid JSON types, original position enum values, and all preserved
 * fields reattached — a lossless round-trip for interpreted + preserved data.
 */
export function exportStWorldInfo(lorebook: Lorebook): Record<string, unknown> {
  const entries: Record<string, unknown> = {};
  for (const entry of lorebook.entries) {
    const exported: Record<string, unknown> = {
      ...entry.preserved,
      uid: uidForExport(entry),
      key: entry.keys,
      keysecondary: entry.secondaryKeys,
      comment: entry.title,
      content: entry.content,
      constant: entry.constant,
      selective: entry.secondaryKeys.length > 0,
      vectorized: entry.preserved['vectorized'] ?? false,
      selectiveLogic: ST_LOGIC_TO_NUMBER[entry.secondaryLogic],
      addMemo: entry.preserved['addMemo'] ?? false,
      order: entry.order,
      position: positionToSt(entry.position, entry.positionRaw),
      disable: entry.disabled,
      ignoreBudget: entry.ignoreBudget,
      excludeRecursion: entry.excludeRecursion,
      preventRecursion: entry.preventRecursion,
      delayUntilRecursion: entry.delayUntilRecursion,
      probability: entry.probability,
      useProbability: entry.useProbability,
      depth: entry.depth ?? 4,
      outletName: entry.outletName,
      group: entry.group,
      groupOverride: entry.groupOverride,
      groupWeight: entry.groupWeight,
      scanDepth: entry.scanDepth,
      caseSensitive: entry.caseSensitive,
      matchWholeWords: entry.matchWholeWords,
      useGroupScoring: entry.useGroupScoring,
      automationId: entry.preserved['automationId'] ?? '',
      role: entry.role,
      sticky: entry.preserved['sticky'] ?? null,
      cooldown: entry.preserved['cooldown'] ?? null,
      delay: entry.preserved['delay'] ?? null,
      triggers: entry.preserved['triggers'] ?? [],
      characterFilter: characterFilterToSt(entry.characterFilter),
    };
    const key = entry.sourceUid === null ? entry.id : String(entry.sourceUid);
    entries[key] = exported;
  }
  const result: Record<string, unknown> = {
    name: lorebook.name,
    description: lorebook.description,
    entries,
    extensions: lorebook.sourceExtensions ?? extensionsFromScan(lorebook),
  };
  if (lorebook.sourceMeta) {
    result['meta'] = lorebook.sourceMeta;
  }
  return result;
}

/** Reconstructed ST global extensions for natively created books. */
function extensionsFromScan(lorebook: Lorebook): Record<string, unknown> {
  return {
    world_info_depth: lorebook.scan.scanDepth,
    world_info_budget: lorebook.scan.budgetTokens,
    world_info_min_activations: 0,
    world_info_max_activations: 100,
    world_info_recursive_scanning: lorebook.scan.recursiveScanning,
    world_info_overflow_alert: true,
    world_info_case_sensitive: lorebook.scan.caseSensitive,
    world_info_match_whole_words: lorebook.scan.matchWholeWords,
  };
}
