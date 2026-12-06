import type { Lorebook, LoreEntry } from './lorebookTypes';

export const currentLorebookVersion = '1.0.0';
export const lorebookFormatName = 'rpgraph-lorebook';

export const defaultLorebookScanSettings = {
  scanDepth: 2,
  caseSensitive: false,
  matchWholeWords: false,
  recursiveScanning: false,
  budgetTokens: 2048,
  budgetCapTokens: 0,
  maxRecursionSteps: 0,
  useGroupScoring: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function optionalStringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
    ? [...value]
    : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function secondaryLogicValue(value: unknown): LoreEntry['secondaryLogic'] | undefined {
  return value === 'and_any' || value === 'and_all' || value === 'not_any' || value === 'not_all'
    ? value
    : undefined;
}

function positionValue(value: unknown): LoreEntry['position'] | undefined {
  return value === 'before-context' || value === 'after-context' || value === 'at-depth' || value === 'unsupported'
    ? value
    : undefined;
}

function rawTypeValue(value: unknown): 'string' | 'number' | undefined {
  return value === 'string' || value === 'number' ? value : undefined;
}

function optionalCharacterFilter(value: unknown): LoreEntry['characterFilter'] | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  const names = optionalStringArray(value.names);
  const tags = optionalStringArray(value.tags);
  const isExclude = optionalBoolean(value.isExclude);
  if (names === undefined || tags === undefined || isExclude === undefined) {
    return undefined;
  }
  return { names, tags, isExclude };
}

function preservedRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

/** Normalizes one entry; unknown fields are never dropped. */
export function normalizeLoreEntry(value: unknown): LoreEntry {
  const record = isRecord(value) ? value : {};
  const knownKeys = new Set([
    'id', 'sourceUid', 'sourceUidRawType', 'title', 'content', 'keys', 'secondaryKeys',
    'secondaryLogic', 'constant', 'disabled', 'order', 'position', 'positionRaw',
    'depth', 'role', 'probability', 'useProbability', 'scanDepth', 'caseSensitive',
    'matchWholeWords', 'group', 'groupOverride', 'groupWeight', 'useGroupScoring',
    'excludeRecursion', 'preventRecursion', 'delayUntilRecursion', 'ignoreBudget',
    'characterFilter', 'outletName', 'preserved',
  ]);
  const preserved: Record<string, unknown> = isRecord(record.preserved) ? { ...record.preserved } : {};
  for (const key of Object.keys(record)) {
    if (!knownKeys.has(key) && !(key in preserved)) {
      preserved[key] = record[key];
    }
  }
  return {
    id: optionalString(record.id) ?? '',
    sourceUid: record.sourceUid === null ? null : (optionalString(record.sourceUid) ?? null),
    sourceUidRawType: rawTypeValue(record.sourceUidRawType) ?? 'string',
    title: optionalString(record.title) ?? '',
    content: optionalString(record.content) ?? '',
    keys: optionalStringArray(record.keys) ?? [],
    secondaryKeys: optionalStringArray(record.secondaryKeys) ?? [],
    secondaryLogic: secondaryLogicValue(record.secondaryLogic) ?? 'and_any',
    constant: optionalBoolean(record.constant) ?? false,
    disabled: optionalBoolean(record.disabled) ?? false,
    order: optionalNumber(record.order) ?? 100,
    position: positionValue(record.position) ?? 'before-context',
    positionRaw: record.positionRaw === null ? null : (optionalNumber(record.positionRaw) ?? null),
    depth: record.depth === null ? null : (optionalNumber(record.depth) ?? null),
    role: record.role === null ? null : (optionalNumber(record.role) ?? null),
    probability: optionalNumber(record.probability) ?? 100,
    useProbability: optionalBoolean(record.useProbability) ?? true,
    scanDepth: record.scanDepth === null ? null : (optionalNumber(record.scanDepth) ?? null),
    caseSensitive: record.caseSensitive === null ? null : (optionalBoolean(record.caseSensitive) ?? null),
    matchWholeWords: record.matchWholeWords === null ? null : (optionalBoolean(record.matchWholeWords) ?? null),
    group: optionalString(record.group) ?? '',
    groupOverride: optionalBoolean(record.groupOverride) ?? false,
    groupWeight: optionalNumber(record.groupWeight) ?? 100,
    useGroupScoring: record.useGroupScoring === null ? null : (optionalBoolean(record.useGroupScoring) ?? null),
    excludeRecursion: optionalBoolean(record.excludeRecursion) ?? false,
    preventRecursion: optionalBoolean(record.preventRecursion) ?? false,
    delayUntilRecursion: optionalNumber(record.delayUntilRecursion) ?? 0,
    ignoreBudget: optionalBoolean(record.ignoreBudget) ?? false,
    characterFilter: optionalCharacterFilter(record.characterFilter) ?? null,
    outletName: optionalString(record.outletName) ?? '',
    preserved,
  };
}

function normalizeScanSettings(value: unknown): Lorebook['scan'] {
  const record = isRecord(value) ? value : {};
  return {
    scanDepth: optionalNumber(record.scanDepth) ?? defaultLorebookScanSettings.scanDepth,
    caseSensitive: optionalBoolean(record.caseSensitive) ?? defaultLorebookScanSettings.caseSensitive,
    matchWholeWords: optionalBoolean(record.matchWholeWords) ?? defaultLorebookScanSettings.matchWholeWords,
    recursiveScanning: optionalBoolean(record.recursiveScanning) ?? defaultLorebookScanSettings.recursiveScanning,
    budgetTokens: optionalNumber(record.budgetTokens) ?? defaultLorebookScanSettings.budgetTokens,
    budgetCapTokens: optionalNumber(record.budgetCapTokens) ?? defaultLorebookScanSettings.budgetCapTokens,
    maxRecursionSteps: optionalNumber(record.maxRecursionSteps) ?? defaultLorebookScanSettings.maxRecursionSteps,
    useGroupScoring: optionalBoolean(record.useGroupScoring) ?? defaultLorebookScanSettings.useGroupScoring,
  };
}

/** Tolerant load: never throws; unknown fields survive into `preserved`/`sourceMeta`. */
export function normalizeLorebook(value: unknown): Lorebook {
  const record = isRecord(value) ? value : {};
  return {
    format: lorebookFormatName,
    version: currentLorebookVersion,
    id: optionalString(record.id) ?? '',
    name: optionalString(record.name) ?? '',
    description: optionalString(record.description) ?? '',
    scan: normalizeScanSettings(record.scan),
    entries: Array.isArray(record.entries)
      ? record.entries.map((entry) => normalizeLoreEntry(entry))
      : [],
    source: isRecord(record.source)
      ? {
        format: record.source.format === 'st-world-info' || record.source.format === 'character-book-v2' || record.source.format === 'rpgraph'
          ? record.source.format
          : null,
        name: optionalString(record.source.name),
      }
      : { format: null, name: undefined },
    sourceMeta: preservedRecord(record.sourceMeta) ?? null,
    sourceExtensions: preservedRecord(record.sourceExtensions) ?? null,
  };
}

export function isLorebook(value: unknown): value is Lorebook {
  const record = isRecord(value) ? value : {};
  return record.format === lorebookFormatName
    && typeof record.version === 'string'
    && Array.isArray(record.entries);
}

export function emptyLorebook(name = ''): Lorebook {
  return {
    format: lorebookFormatName,
    version: currentLorebookVersion,
    id: `lorebook-${Math.random().toString(36).slice(2, 10)}`,
    name,
    description: '',
    scan: { ...defaultLorebookScanSettings },
    entries: [],
    source: { format: null, name: undefined },
    sourceMeta: null,
    sourceExtensions: null,
  };
}

export function lorebookEntryCount(book: Lorebook): { total: number; enabled: number; constant: number } {
  const enabled = book.entries.filter((entry) => !entry.disabled).length;
  const constant = book.entries.filter((entry) => entry.constant && !entry.disabled).length;
  return { total: book.entries.length, enabled, constant };
}
