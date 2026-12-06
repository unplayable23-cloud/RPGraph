export type LoreSecondaryLogic = 'and_any' | 'and_all' | 'not_any' | 'not_all';

/**
 * RPGraph lore positions. ST mapping (verified against world-info.js enum):
 * 0 before -> 'before-context' (injected in the before-context lore block)
 * 1 after  -> 'after-context'  (injected in the after-context lore block)
 * 4 atDepth -> 'at-depth' (PRESERVED but NOT injected in Phase 1; reported as position-deferred)
 * 2 ANTop, 3 ANBottom, 5 EMTop, 6 EMBottom, 7 outlet -> 'unsupported' (preserved, position-unsupported)
 */
export type LorePosition = 'before-context' | 'after-context' | 'at-depth' | 'unsupported';

export type LoreEntry = {
  /** RPGraph-native stable id (never reused). */
  id: string;
  /** Imported ST entry uid (string form), preserved for export identity; null for native entries. */
  sourceUid: string | null;
  /** Original JSON type of the imported `uid` field ('string' | 'number'), preserved for exact re-export. */
  sourceUidRawType: 'string' | 'number';
  /** Entry title (ST `comment`). May be empty. */
  title: string;
  /** Text injected into the prompt when activated. */
  content: string;
  /** Primary keywords (ST `key`). */
  keys: string[];
  /** Secondary keywords (ST `keysecondary`). */
  secondaryKeys: string[];
  /** Secondary-keyword combination logic (ST `selectiveLogic` 0-3). */
  secondaryLogic: LoreSecondaryLogic;
  /** Always-active entry (ST `constant`). */
  constant: boolean;
  /** Disabled entry (ST `disable`). */
  disabled: boolean;
  /** Insertion priority; higher order inserts first (ST semantics). */
  order: number;
  position: LorePosition;
  /** Original ST position enum value, preserved for exact re-export. */
  positionRaw: number | null;
  /** Depth for atDepth entries (ST `depth`); preserved. */
  depth: number | null;
  /** Role for atDepth entries (ST `role` 0/1/2); preserved. */
  role: number | null;
  /** Activation probability percent (ST `probability`). */
  probability: number;
  /** Whether the probability roll applies (ST `useProbability`). */
  useProbability: boolean;
  /** Per-entry scan depth override (ST `scanDepth`); null inherits the book default. */
  scanDepth: number | null;
  /** Per-entry case-sensitivity override (ST `caseSensitive`); null inherits. */
  caseSensitive: boolean | null;
  /** Per-entry whole-word matching override (ST `matchWholeWords`); null inherits. */
  matchWholeWords: boolean | null;
  /** Inclusion-group name (ST `group`); empty string = no group. */
  group: string;
  /** Inclusion-group override winner (ST `groupOverride`). */
  groupOverride: boolean;
  /** Inclusion-group lottery weight (ST `groupWeight`). */
  groupWeight: number;
  /** Per-entry group-scoring override (ST `useGroupScoring`); null inherits. */
  useGroupScoring: boolean | null;
  /** Cannot be activated by recursion (ST `excludeRecursion`). */
  excludeRecursion: boolean;
  /** Once active, its content does not trigger other entries (ST `preventRecursion`). */
  preventRecursion: boolean;
  /** Only activatable in recursion passes at the given level (ST `delayUntilRecursion`); 0 = off. */
  delayUntilRecursion: number;
  /** Exempt from the token budget (ST `ignoreBudget`). */
  ignoreBudget: boolean;
  /** Character include/exclude filter (ST `characterFilter`); names interpreted, tags preserved. */
  characterFilter: { isExclude: boolean; names: string[]; tags: string[] } | null;
  /** Outlet name for outlet positions (ST `outletName`); preserved. */
  outletName: string;
  /**
   * Fields RPGraph does not interpret, kept verbatim so import/export round-trips
   * never drop data (Chub `category`/`keyMatchMode`/`chapterId`/`instructions`,
   * ST `displayIndex`/`addMemo`/`automationId`/`vectorized`/`triggers`, ...).
   */
  preserved: Record<string, unknown>;
};

export type LorebookScanSettings = {
  /** Number of most-recent messages scanned (ST `world_info_depth`). */
  scanDepth: number;
  /** Default case-sensitive matching (ST `world_info_case_sensitive`). */
  caseSensitive: boolean;
  /** Default whole-word matching for single-word keys (ST `world_info_match_whole_words`). */
  matchWholeWords: boolean;
  /** Enables recursion passes (ST `world_info_recursive_scanning`). */
  recursiveScanning: boolean;
  /** Absolute token budget for activated lore (ST Chub `world_info_budget` units). */
  budgetTokens: number;
  /** Hard cap over the budget (ST `world_info_budget_cap`); 0 = off. */
  budgetCapTokens: number;
  /** Maximum recursion passes; 0 = unbounded by steps, bounded by budget (ST `world_info_max_recursion_steps`). */
  maxRecursionSteps: number;
  /** Default group scoring (ST `world_info_use_group_scoring`). */
  useGroupScoring: boolean;
};

export type Lorebook = {
  format: 'rpgraph-lorebook';
  version: string;
  id: string;
  name: string;
  description: string;
  scan: LorebookScanSettings;
  entries: LoreEntry[];
  /** Import provenance. */
  source: {
    format: 'st-world-info' | 'character-book-v2' | 'rpgraph' | null;
    name?: string;
  };
  /** Chub-style top-level `meta` blob, preserved verbatim. */
  sourceMeta: Record<string, unknown> | null;
  /** ST/Chub top-level `extensions` blob, preserved verbatim (known keys also interpreted into scan). */
  sourceExtensions: Record<string, unknown> | null;
};
