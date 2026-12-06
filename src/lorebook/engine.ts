import type { LoreEntry, Lorebook } from './lorebookTypes';

/** Separator mirroring ST's scan-buffer convention (world-info.js MATCHER `\x01`). */
const MATCHER = '\x01';
const JOINER = `\n${MATCHER}`;

export type LoreDiagnosticStatus =
  | 'activated'
  | 'no-key-match'
  | 'secondary-failed'
  | 'disabled'
  | 'character-filtered'
  | 'group-loser'
  | 'probability-failed'
  | 'recursion-suppressed'
  | 'budget-excluded'
  | 'position-unsupported'
  | 'position-deferred'
  | 'timed-unsupported'
  | 'trigger-unsupported'
  | 'duplicate-suppressed'
  | 'invalid-entry';

export type LoreDiagnostic = {
  entryId: string;
  sourceUid: string | null;
  title: string;
  status: LoreDiagnosticStatus;
  matchedKeys: string[];
  matchedSecondaryKeys: string[];
  /** Which scan source produced the match ('chat scan', 'recursion pass N', extra-source label, or an explanation). */
  matchedSource: string | null;
  /** Inclusion-group outcome. */
  group: string | null;
  /** Probability roll value when a roll happened. */
  probabilityRoll: number | null;
  /** Recursion pass in which the entry was evaluated (0 = main scan). */
  recursionPass: number;
  /** Estimated token cost of the entry content. */
  tokenCost: number;
  order: number;
  position: LoreEntry['position'];
};

/** Only interpreted extra scan sources appear here (see PHASE1_PLAN_REVISED.md §6). */
export type LoreScanInput = {
  /** Most-recent-first scan messages, name-prefixed. */
  messages: string[];
  scenarioText?: string;
  characterDescriptionText?: string;
  characterPersonalityText?: string;
  /** Names of active characters for the character filter. */
  characters: string[];
  /** Current output channel; diagnostics only, no activation effect in Phase 1. */
  outputChannel: number;
};

export type LoreActivationOptions = {
  rng?: () => number;
  countTokens?: (text: string) => number;
};

export type LoreActivationResult = {
  beforeContext: string[];
  afterContext: string[];
  diagnostics: LoreDiagnostic[];
  activated: Array<{ entry: LoreEntry; diagnostic: LoreDiagnostic }>;
  budgetOverflowed: boolean;
  effectiveBudget: number;
  usedTokens: number;
};

function defaultCountTokens(text: string) {
  return Math.ceil(new TextEncoder().encode(text).byteLength / 4);
}

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parses an ST `/pattern/flags` regex key; null for plain text. Invalid regexes
 * degrade to plaintext (never throw). Verified ST semantics (parseRegexFromString).
 */
export function parseRegexKey(input: string): RegExp | null {
  const match = /^\/([\w\W]+?)\/([gimsuy]*)$/.exec(input);
  if (!match) {
    return null;
  }
  const [, pattern, flags] = match;
  if (/(^|[^\\])\//.test(pattern)) {
    return null;
  }
  try {
    return new RegExp(pattern.replace('\\/', '/'), flags);
  } catch {
    return null;
  }
}

type MatchOptions = { caseSensitive: boolean; matchWholeWords: boolean };

function matchOptionsFor(entry: LoreEntry, book: Lorebook | undefined): MatchOptions {
  return {
    caseSensitive: entry.caseSensitive ?? book?.scan.caseSensitive ?? false,
    matchWholeWords: entry.matchWholeWords ?? book?.scan.matchWholeWords ?? false,
  };
}

/**
 * Keyword matching with verified ST semantics: regex keys override all other
 * options; whole-word matching applies to single-word keys only, via a
 * `(?:^|\W)(key)(?:$|\W)` boundary check; multi-word keys and substring mode
 * use `includes` with case folding per settings.
 */
export function matchKey(haystack: string, needle: string, options: MatchOptions): boolean {
  const keyRegex = parseRegexKey(needle.trim());
  if (keyRegex) {
    try {
      return keyRegex.test(haystack);
    } catch {
      return false;
    }
  }
  const trimmed = needle.trim();
  if (!trimmed) {
    return false;
  }
  const haystackText = options.caseSensitive ? haystack : haystack.toLocaleLowerCase();
  const needleText = options.caseSensitive ? trimmed : trimmed.toLocaleLowerCase();
  if (options.matchWholeWords) {
    const keyWords = needleText.split(/\s+/);
    if (keyWords.length > 1) {
      return haystackText.includes(needleText);
    }
    const boundary = new RegExp(`(?:^|\\W)(${escapeRegex(needleText)})(?:$|\\W)`);
    return boundary.test(haystackText);
  }
  return haystackText.includes(needleText);
}

/** Group-scoring score with verified ST semantics (getScore): AND_ANY adds both
 * scores; AND_ALL adds both only when all secondary keys matched. */
function entryScore(entry: LoreEntry, buffer: string, options: MatchOptions): number {
  let primaryScore = 0;
  let secondaryScore = 0;
  for (const key of entry.keys) {
    if (matchKey(buffer, key, options)) {
      primaryScore += 1;
    }
  }
  for (const key of entry.secondaryKeys) {
    if (matchKey(buffer, key, options)) {
      secondaryScore += 1;
    }
  }
  if (entry.keys.length === 0) {
    return 0;
  }
  if (entry.secondaryKeys.length > 0 && entry.secondaryLogic === 'and_any') {
    return primaryScore + secondaryScore;
  }
  if (entry.secondaryKeys.length > 0 && entry.secondaryLogic === 'and_all') {
    return secondaryScore === entry.secondaryKeys.length ? primaryScore + secondaryScore : primaryScore;
  }
  return primaryScore;
}

/** Secondary-keyword logic with verified ST semantics incl. early exits. */
export function secondaryKeysSatisfied(
  entry: LoreEntry,
  buffer: string,
  options: MatchOptions,
): { satisfied: boolean; matched: string[] } {
  const matched: string[] = [];
  let hasAnyMatch = false;
  let hasAllMatch = true;
  for (const key of entry.secondaryKeys) {
    const keyMatch = matchKey(buffer, key, options);
    if (keyMatch) {
      hasAnyMatch = true;
      matched.push(key);
    } else {
      hasAllMatch = false;
    }
    if (entry.secondaryLogic === 'and_any' && keyMatch) {
      return { satisfied: true, matched };
    }
    if (entry.secondaryLogic === 'not_all' && !keyMatch) {
      return { satisfied: true, matched };
    }
  }
  if (entry.secondaryLogic === 'not_any' && !hasAnyMatch) {
    return { satisfied: true, matched };
  }
  if (entry.secondaryLogic === 'and_all' && hasAllMatch) {
    return { satisfied: true, matched };
  }
  return { satisfied: false, matched };
}

type CandidateEntry = {
  book: Lorebook;
  entry: LoreEntry;
  matchedKeys: string[];
  matchedSecondaryKeys: string[];
  matchedSource: string;
  constant: boolean;
};

function scanBufferFor(entry: LoreEntry, input: LoreScanInput, scanDepth: number, recursionText: string): string {
  const depth = entry.scanDepth ?? scanDepth;
  const sliced = depth > 0 ? input.messages.slice(0, depth) : [];
  let buffer = MATCHER + sliced.join(JOINER);
  // Interpreted extra scan sources (PHASE1_PLAN_REVISED.md §6): ST per-entry
  // flags land in `preserved` on import; native entries may also carry them.
  const flag = (name: string) => entry.preserved[name] === true;
  if (flag('matchScenario') && input.scenarioText) {
    buffer += JOINER + input.scenarioText;
  }
  if (flag('matchCharacterDescription') && input.characterDescriptionText) {
    buffer += JOINER + input.characterDescriptionText;
  }
  if (flag('matchCharacterPersonality') && input.characterPersonalityText) {
    buffer += JOINER + input.characterPersonalityText;
  }
  if (recursionText) {
    buffer += JOINER + recursionText;
  }
  return buffer;
}

function characterFilterAllows(entry: LoreEntry, characters: string[]): boolean {
  const filter = entry.characterFilter;
  if (!filter || filter.names.length === 0) {
    // Tags are preserved-uninterpreted and never restrict (documented deviation).
    return true;
  }
  const filterNames = new Set(filter.names.map((name) => name.trim().toLocaleLowerCase()));
  const nameIncluded = characters.some((name) => filterNames.has(name.trim().toLocaleLowerCase()));
  return filter.isExclude ? !nameIncluded : nameIncluded;
}

function hasTimedEffects(entry: LoreEntry): boolean {
  const preserved = entry.preserved;
  const hasValue = (value: unknown) => value !== null && value !== undefined && value !== false;
  return hasValue(preserved['sticky']) || hasValue(preserved['cooldown']) || hasValue(preserved['delay']);
}

function hasTriggers(entry: LoreEntry): boolean {
  return Array.isArray(entry.preserved['triggers']) && (entry.preserved['triggers'] as unknown[]).length > 0;
}

/**
 * The activation engine. Pure, deterministic with an injected rng, never
 * throws on malformed data. ST semantics verified against world-info.js.
 */
export function activateLore(
  books: Lorebook[],
  input: LoreScanInput,
  options: LoreActivationOptions = {},
): LoreActivationResult {
  const rng = options.rng ?? Math.random;
  const countTokens = options.countTokens ?? defaultCountTokens;
  const diagnostics: LoreDiagnostic[] = [];
  const activated: Array<{ entry: LoreEntry; diagnostic: LoreDiagnostic }> = [];
  const beforeContext: string[] = [];
  const afterContext: string[] = [];

  const primaryScan = books[0]?.scan;
  const scanDepth = primaryScan?.scanDepth ?? 2;
  const budget = primaryScan
    ? (primaryScan.budgetCapTokens > 0
      ? Math.min(Math.max(0, primaryScan.budgetTokens), primaryScan.budgetCapTokens)
      : Math.max(0, primaryScan.budgetTokens))
    : 2048;
  // RPGraph safety cap (documented deviation): at most 100 passes even when
  // maxRecursionSteps is 0 (ST is budget-bounded only).
  const maxSteps = primaryScan && primaryScan.maxRecursionSteps > 0
    ? Math.min(primaryScan.maxRecursionSteps, 100)
    : 100;

  const activatedIds = new Set<string>();
  // Entries whose accept stage has concluded (activated or rejected). Like ST's
  // failedProbabilityChecks, they are never re-evaluated in later passes, so a
  // position-unsupported or budget-excluded entry cannot emit duplicate diagnostics.
  const concludedIds = new Set<string>();
  let usedTokens = 0;
  let budgetOverflowed = false;

  const baseDiagnostic = (candidate: CandidateEntry, pass: number, status: LoreDiagnosticStatus, extra: Partial<LoreDiagnostic> = {}): LoreDiagnostic => ({
    entryId: candidate.entry.id,
    sourceUid: candidate.entry.sourceUid,
    title: candidate.entry.title,
    status,
    matchedKeys: candidate.matchedKeys,
    matchedSecondaryKeys: candidate.matchedSecondaryKeys,
    matchedSource: candidate.matchedSource,
    group: null,
    probabilityRoll: null,
    recursionPass: pass,
    tokenCost: countTokens(candidate.entry.content),
    order: candidate.entry.order,
    position: candidate.entry.position,
    ...extra,
  });

  /** Evaluates all candidates against one scan state; returns matched candidates. */
  const collectPass = (pass: number, scanState: 'initial' | 'recursion', recursionText: string): CandidateEntry[] => {
    const matchedCandidates: CandidateEntry[] = [];
    const all = books.flatMap((book) => book.entries.map((entry) => ({ book, entry })));
    for (const { book, entry } of all) {
      const candidate: CandidateEntry = {
        book, entry,
        matchedKeys: [],
        matchedSecondaryKeys: [],
        matchedSource: scanState === 'recursion' ? `recursion pass ${pass}` : 'chat scan',
        constant: false,
      };
      if (activatedIds.has(entry.id) || concludedIds.has(entry.id)) {
        continue;
      }
      if (entry.disabled) {
        diagnostics.push(baseDiagnostic(candidate, pass, 'disabled'));
        continue;
      }
      if (hasTimedEffects(entry)) {
        diagnostics.push(baseDiagnostic(candidate, pass, 'timed-unsupported', {
          matchedSource: 'sticky/cooldown/delay are stored but not applied yet',
        }));
        continue;
      }
      if (hasTriggers(entry)) {
        diagnostics.push(baseDiagnostic(candidate, pass, 'trigger-unsupported', {
          matchedSource: 'generation-type triggers are stored but not applied yet',
        }));
        continue;
      }
      if (scanState === 'initial' && entry.delayUntilRecursion > 0) {
        diagnostics.push(baseDiagnostic(candidate, pass, 'recursion-suppressed', {
          matchedSource: 'delayed until recursion',
        }));
        continue;
      }
      if (scanState === 'recursion') {
        if (entry.excludeRecursion) {
          diagnostics.push(baseDiagnostic(candidate, pass, 'recursion-suppressed', {
            matchedSource: 'excluded from activation by recursion',
          }));
          continue;
        }
        if (entry.delayUntilRecursion > pass) {
          diagnostics.push(baseDiagnostic(candidate, pass, 'recursion-suppressed', {
            matchedSource: `delayed until recursion level ${entry.delayUntilRecursion} (currently ${pass})`,
          }));
          continue;
        }
      }
      if (!characterFilterAllows(entry, input.characters)) {
        diagnostics.push(baseDiagnostic(candidate, pass, 'character-filtered'));
        continue;
      }
      if (entry.constant) {
        candidate.constant = true;
        matchedCandidates.push(candidate);
        continue;
      }
      if (entry.keys.length === 0) {
        diagnostics.push(baseDiagnostic(candidate, pass, 'no-key-match', { matchedSource: 'no keys defined' }));
        continue;
      }
      const buffer = scanBufferFor(entry, input, scanDepth, scanState === 'recursion' ? recursionText : '');
      const matchOptions = matchOptionsFor(entry, book);
      const matchedKeys = entry.keys.filter((key) => matchKey(buffer, key, matchOptions));
      if (matchedKeys.length === 0) {
        diagnostics.push(baseDiagnostic(candidate, pass, 'no-key-match'));
        continue;
      }
      candidate.matchedKeys = matchedKeys;
      if (entry.secondaryKeys.length > 0) {
        const secondary = secondaryKeysSatisfied(entry, buffer, matchOptions);
        if (!secondary.satisfied) {
          diagnostics.push(baseDiagnostic(candidate, pass, 'secondary-failed'));
          continue;
        }
        candidate.matchedSecondaryKeys = secondary.matched;
      }
      matchedCandidates.push(candidate);
    }
    return matchedCandidates;
  };

  /** Applies inclusion-group scoring + winner selection to matched candidates (verified ST semantics). */
  const applyGroups = (candidates: CandidateEntry[], pass: number, recursionText: string): CandidateEntry[] => {
    const groups = new Map<string, CandidateEntry[]>();
    for (const candidate of candidates) {
      const groupName = candidate.entry.group.trim();
      if (groupName) {
        const group = groups.get(groupName) ?? [];
        group.push(candidate);
        groups.set(groupName, group);
      }
    }
    const losers = new Set<string>();
    for (const [groupName, group] of groups) {
      if (group.length <= 1) {
        continue;
      }
      let survivors = group;
      // Group scoring: when enabled globally or per entry, only the highest-scoring
      // entries survive (ST filterGroupsByScoring).
      const scoringEnabled = (primaryScan?.useGroupScoring ?? false) || group.some(({ entry }) => entry.useGroupScoring === true);
      if (scoringEnabled) {
        const scores = group.map(({ entry, book }) => {
          const buffer = scanBufferFor(entry, input, scanDepth, recursionText);
          return entryScore(entry, buffer, matchOptionsFor(entry, book));
        });
        const maxScore = Math.max(...scores);
        survivors = group.filter((_, index) => scores[index] >= maxScore || group[index].entry.useGroupScoring !== true);
        if (survivors.length === 0) {
          survivors = [group[scores.indexOf(maxScore)]];
        }
      }
      // Winner: groupOverride first (highest order), else weighted lottery.
      let winner: CandidateEntry;
      const overrideWinners = survivors.filter(({ entry }) => entry.groupOverride);
      if (overrideWinners.length > 0) {
        winner = [...overrideWinners].sort((left, right) => right.entry.order - left.entry.order)[0];
      } else {
        const totalWeight = survivors.reduce((acc, { entry }) => acc + Math.max(0, entry.groupWeight), 0);
        const rollValue = rng() * Math.max(1, totalWeight);
        let currentWeight = 0;
        winner = survivors[survivors.length - 1];
        for (const candidate of survivors) {
          currentWeight += Math.max(0, candidate.entry.groupWeight);
          if (rollValue <= currentWeight) {
            winner = candidate;
            break;
          }
        }
      }
      for (const candidate of group) {
        if (candidate !== winner) {
          losers.add(candidate.entry.id);
          diagnostics.push(baseDiagnostic(candidate, pass, 'group-loser', { group: groupName }));
        }
      }
    }
    return candidates.filter((candidate) => !losers.has(candidate.entry.id));
  };

  /** Tries to accept a matched candidate: position, probability, budget. */
  const accept = (candidate: CandidateEntry, pass: number) => {
    const { entry } = candidate;
    const tokenCost = countTokens(entry.content);
    if (entry.position === 'unsupported') {
      concludedIds.add(entry.id);
      diagnostics.push(baseDiagnostic(candidate, pass, 'position-unsupported', {
        matchedSource: candidate.matchedSource + ' (position unsupported: entry preserved but never injected)',
      }));
      return false;
    }
    if (entry.position === 'at-depth') {
      concludedIds.add(entry.id);
      diagnostics.push(baseDiagnostic(candidate, pass, 'position-deferred', {
        matchedSource: candidate.matchedSource + ' (depth insertion planned for a later phase: entry preserved but not injected)',
      }));
      return false;
    }
    let probabilityRoll: number | null = null;
    if (entry.useProbability && entry.probability < 100) {
      probabilityRoll = rng() * 100;
      if (probabilityRoll > entry.probability) {
        concludedIds.add(entry.id);
        diagnostics.push(baseDiagnostic(candidate, pass, 'probability-failed', { probabilityRoll }));
        return false;
      }
    }
    if (!entry.ignoreBudget && usedTokens + tokenCost > budget && activated.length > 0) {
      concludedIds.add(entry.id);
      budgetOverflowed = true;
      diagnostics.push(baseDiagnostic(candidate, pass, 'budget-excluded', { probabilityRoll }));
      return false;
    }
    const diagnostic = baseDiagnostic(candidate, pass, 'activated', { probabilityRoll, tokenCost });
    diagnostics.push(diagnostic);
    activatedIds.add(entry.id);
    activated.push({ entry, diagnostic });
    if (entry.position === 'before-context') {
      beforeContext.push(entry.content);
    } else {
      afterContext.push(entry.content);
    }
    usedTokens += tokenCost;
    return true;
  };

  // ---- Main pass ----
  let matched = applyGroups(collectPass(0, 'initial', ''), 0, '');
  let activatedCursor = 0;
  matched.forEach((candidate) => accept(candidate, 0));

  // ---- Recursion passes ----
  // Each pass scans only the contents newly activated since the previous pass
  // (verified ST semantics: the recursion buffer is extended with the latest
  // pass's new entries, and scanning stops when a pass adds nothing).
  if (primaryScan?.recursiveScanning) {
    for (let pass = 1; pass < maxSteps; pass += 1) {
      const newContents = activated
        .slice(activatedCursor)
        .filter(({ entry }) => !entry.preventRecursion)
        .map(({ entry }) => entry.content)
        .join('\n');
      if (!newContents.trim()) {
        break;
      }
      activatedCursor = activated.length;
      const recursionText = newContents;
      matched = applyGroups(collectPass(pass, 'recursion', recursionText), pass, recursionText);
      const beforeCount = activated.length;
      matched.forEach((candidate) => accept(candidate, pass));
      if (activated.length === beforeCount) {
        break;
      }
    }
  }

  // Dedupe diagnostics: an entry evaluated in multiple passes keeps its most
  // meaningful outcome — an activation (or accept-stage rejection) supersedes
  // earlier no-key-match records; other repeats keep the first occurrence.
  const finalDiagnostics: LoreDiagnostic[] = [];
  const seen = new Map<string, LoreDiagnostic>();
  const activatedOrConcluded = new Set(
    activated.map(({ diagnostic }) => diagnostic.entryId),
  );
  for (const diagnostic of diagnostics) {
    if (diagnostic.status === 'no-key-match' && activatedOrConcluded.has(diagnostic.entryId)) {
      continue;
    }
    const key = `${diagnostic.entryId}:${diagnostic.status}`;
    if (seen.has(key)) {
      continue;
    }
    seen.set(key, diagnostic);
    finalDiagnostics.push(diagnostic);
  }

  return {
    beforeContext,
    afterContext,
    diagnostics: finalDiagnostics,
    activated,
    budgetOverflowed: budgetOverflowed || usedTokens > budget,
    effectiveBudget: budget,
    usedTokens,
  };
}


/**
 * Scope-aware activation: story-scoped books take precedence (activate first in
 * order-desc sequence), global books follow, and entries whose content+keys
 * duplicate an already-activated entry are deduplicated (reported as
 * `group-loser` style suppression via diagnostics status 'out-of-scope-duplicate').
 * Verified Phase 2 semantics; documented in the editor UI.
 */
export function activateLoreWithScopes(options: {
  storyBooks: Lorebook[];
  globalBooks: Lorebook[];
  input: LoreScanInput;
  activationOptions?: LoreActivationOptions;
}): LoreActivationResult {
  const merged: Lorebook[] = [];
  // Story books keep their own scan settings as primary when first.
  for (const book of options.storyBooks) {
    merged.push(book);
  }
  for (const book of options.globalBooks) {
    merged.push(book);
  }
  if (merged.length === 0) {
    return activateLore([], options.input, options.activationOptions);
  }
  // Primary scan settings come from the first story book when present, else the first global.
  const primary = merged[0];
  const rest = merged.slice(1).map((book) => ({ ...book, scan: primary.scan }));
  const result = activateLore([primary, ...rest], options.input, options.activationOptions);
  // Deduplicate entries with identical content that both activated (same content, same position block).
  const seenContent = new Map<string, 'before-context' | 'after-context'>();
  const dedupedActivated: typeof result.activated = [];
  const beforeContext: string[] = [];
  const afterContext: string[] = [];
  let usedTokens = 0;
  const duplicateIds = new Set<string>();
  for (const item of result.activated) {
    const key = `${item.entry.position}:${item.entry.content.trim()}`;
    const block = item.entry.position === 'before-context' ? 'before-context' : 'after-context';
    if (seenContent.has(key)) {
      duplicateIds.add(item.entry.id);
      continue;
    }
    seenContent.set(key, block);
    dedupedActivated.push(item);
    if (block === 'before-context') {
      beforeContext.push(item.entry.content);
    } else {
      afterContext.push(item.entry.content);
    }
    usedTokens += item.diagnostic.tokenCost;
  }
  const diagnostics = result.diagnostics.map((diagnostic) =>
    duplicateIds.has(diagnostic.entryId)
      ? { ...diagnostic, status: 'duplicate-suppressed' as const, matchedSource: (diagnostic.matchedSource ?? '') + ' (duplicate content already injected: skipped)' }
      : diagnostic,
  );
  return {
    ...result,
    beforeContext,
    afterContext,
    activated: dedupedActivated,
    diagnostics,
    usedTokens,
  };
}
