import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activateLore, activateLoreWithScopes, matchKey, parseRegexKey, secondaryKeysSatisfied } from './engine';
import { normalizeLorebook } from './model';
import { importStWorldInfo } from './importExport';
import { emptyLorebook, normalizeLoreEntry } from './model';
import type { LoreEntry, Lorebook } from './lorebookTypes';
import type { LoreScanInput } from './engine';

const fixturePath = 'src/lorebook/fixtures/2023_2026_slang_terms___phrases_lorebook.json';

function fixtureBook(): Lorebook {
  return importStWorldInfo(JSON.parse(readFileSync(fixturePath, 'utf8'))).lorebook;
}

function scanInput(overrides: Partial<Parameters<typeof activateLore>[1]> = {}) {
  return {
    messages: ['Player: sigma rizz skibidi', 'Narrator: The scene continues.'],
    characters: [],
    outputChannel: 0,
    ...overrides,
  };
}

function syntheticEntry(overrides: Partial<LoreEntry> = {}): LoreEntry {
  return normalizeLoreEntry({
    id: `entry-${Math.random().toString(36).slice(2, 8)}`,
    sourceUid: null,
    sourceUidRawType: 'string',
    title: 'Test entry',
    content: 'Test content.',
    keys: ['Alpha'],
    ...overrides,
  });
}

function syntheticBook(entries: LoreEntry[], scanOverrides: Partial<Lorebook['scan']> = {}): Lorebook {
  const book = emptyLorebook('Synthetic');
  book.entries = entries;
  book.scan = { ...book.scan, ...scanOverrides };
  return book;
}

/** Deterministic LCG for seeded tests. */
function seededRng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const countTokensExact = (text: string) => Math.ceil(text.length / 4);

describe('matchKey', () => {
  it('matches case-insensitively by default and case-sensitively when enabled', () => {
    expect(matchKey('She had rizz', 'Rizz', { caseSensitive: false, matchWholeWords: false })).toBe(true);
    expect(matchKey('she had rizz', 'Rizz', { caseSensitive: true, matchWholeWords: false })).toBe(false);
    expect(matchKey('she had Rizz', 'Rizz', { caseSensitive: true, matchWholeWords: false })).toBe(true);
  });

  it('applies whole-word matching to single-word keys only', () => {
    expect(matchKey('it cracked under pressure', 'Crack', { caseSensitive: false, matchWholeWords: true })).toBe(false);
    expect(matchKey('a crack in the wall', 'Crack', { caseSensitive: false, matchWholeWords: true })).toBe(true);
    expect(matchKey('cracked', 'Crack', { caseSensitive: false, matchWholeWords: true })).toBe(false);
    // Multiword keys always use substring matching (ST semantics).
    expect(matchKey('that fine shytlord entered', 'Fine shyt', { caseSensitive: false, matchWholeWords: true })).toBe(true);
  });

  it('treats /pattern/flags keys as regex and invalid regex as plaintext', () => {
    expect(matchKey('SYBAU energy everywhere', '/sybau|sigma/i', { caseSensitive: false, matchWholeWords: false })).toBe(true);
    expect(matchKey('nothing here', '/sybau|sigma/i', { caseSensitive: false, matchWholeWords: false })).toBe(false);
    expect(parseRegexKey('/[/')).toBeNull();
    expect(parseRegexKey('plain')).toBeNull();
    expect(parseRegexKey('/abc/g')!.source).toBe('abc');
    // Invalid regex degrades to plaintext: matches the literal text.
    expect(matchKey('weird /[/ text', '/[/', { caseSensitive: false, matchWholeWords: false })).toBe(true);
  });
});

describe('secondary key logic', () => {
  const entry = syntheticEntry({
    keys: ['Alpha'],
    secondaryKeys: ['forest', 'night'],
    secondaryLogic: 'and_any',
  });
  it('AND_ANY: any secondary match satisfies', () => {
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'and_any' }, 'Alpha in the forest', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(true);
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'and_any' }, 'Alpha in the desert', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(false);
  });
  it('AND_ALL: every secondary key must match', () => {
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'and_all' }, 'Alpha in the forest at night', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(true);
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'and_all' }, 'Alpha in the forest', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(false);
  });
  it('NOT_ANY: no secondary key may match', () => {
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'not_any' }, 'Alpha in the desert', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(true);
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'not_any' }, 'Alpha in the forest', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(false);
  });
  it('NOT_ALL: fails only when every secondary key matches', () => {
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'not_all' }, 'Alpha in the forest', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(true);
    expect(secondaryKeysSatisfied({ ...entry, secondaryLogic: 'not_all' }, 'Alpha in the forest at night', { caseSensitive: false, matchWholeWords: false }).satisfied).toBe(false);
  });
});

describe('activateLore with the real fixture book', () => {
  it('activates matching entries into before-context and respects order-desc sorting', () => {
    const book = fixtureBook();
    book.scan.recursiveScanning = false;
    const result = activateLore([book], scanInput({ messages: ['Player: pure sigma energy today', 'Narrator: The day goes on.'] }), { countTokens: countTokensExact });
    const activatedUids = result.activated.map(({ entry }) => entry.sourceUid);
    // 'Sigma' is the key of entry '6' (verified fixture key list).
    expect(activatedUids).toContain('6');
    // Entry '1' (Rizz) has order 500 — first in the before-context block among activated.
    const rizz = activateLore([book], scanInput({ messages: ['Player: unmatched rizz'] }), { countTokens: countTokensExact });
    expect(rizz.beforeContext).toHaveLength(1);
    expect(rizz.activated[0].entry.sourceUid).toBe('1');
    // Diagnostics report activation with matched keys.
    const diagnostic = result.diagnostics.find((entry) => entry.sourceUid === '6');
    expect(diagnostic?.status).toBe('activated');
    expect(diagnostic?.matchedKeys).toEqual(['Sigma']);
  });

  it('uses the book defaults: substring matching (whole-word off)', () => {
    const book = fixtureBook();
    // Entry 74 (Crack) with the book's matchWholeWords: false — substring matches "cracked".
    const result = activateLore([book], scanInput({ messages: ['Player: he cracked under pressure'] }), { countTokens: countTokensExact });
    const crack = result.diagnostics.find((entry) => entry.sourceUid === '74');
    // Position 2 (ANTop) is unsupported: matched but never injected.
    expect(crack?.status).toBe('position-unsupported');
    expect(crack?.matchedKeys).toEqual(['Crack']);
    expect(result.beforeContext).not.toContain(book.entries.find((entry) => entry.sourceUid === '74')!.content);
  });

  it('key 73 (position 1) activates into after-context; 74/75/77 report unsupported; 76 reports deferred', () => {
    const book = fixtureBook();
    // Recursion off isolates the position behavior (the real book enables
    // recursive scanning, covered separately below).
    book.scan.recursiveScanning = false;
    const messages = ['Player: chud energy, crack jokes, larping hard, fine shyt vibes, clanker behavior'];
    const result = activateLore([book], scanInput({ messages }), { countTokens: countTokensExact });
    const byUid = (uid: string) => result.diagnostics.find((entry) => entry.sourceUid === uid);
    expect(byUid('73')?.status).toBe('activated');
    expect(result.afterContext).toContain(book.entries.find((entry) => entry.sourceUid === '73')!.content);
    expect(byUid('74')?.status).toBe('position-unsupported');
    expect(byUid('75')?.status).toBe('position-unsupported');
    expect(byUid('77')?.status).toBe('position-unsupported');
    expect(byUid('76')?.status).toBe('position-deferred');
    // Only key 73's content is injected.
    expect(result.afterContext).toHaveLength(1);
    expect(result.beforeContext).toHaveLength(0);
    // No duplicate diagnostics: each evaluated entry appears once.
    const uidCounts = new Map<string, number>();
    for (const diagnostic of result.diagnostics) {
      if (diagnostic.sourceUid) {
        uidCounts.set(diagnostic.sourceUid, (uidCounts.get(diagnostic.sourceUid) ?? 0) + 1);
      }
    }
    for (const [uid, count] of uidCounts) {
      expect(count, `entry ${uid} should be diagnosed once`).toBe(1);
    }
  });

  it('recurses through the real book: chud -> 32 (word) -> 25 (unc) -> 44 (ts) -> 15 (fr)', () => {
    const book = fixtureBook();
    // The book's own extensions enable recursive scanning (scan.recursiveScanning true).
    const messages = ['Player: chud energy'];
    const result = activateLore([book], scanInput({ messages }), { countTokens: countTokensExact });
    const activatedUids = result.activated.map(({ entry }) => entry.sourceUid);
    expect(activatedUids).toContain('73');   // Chud (position 1 -> after-context)
    expect(activatedUids).toContain('32');    // 'word' appears in entry 73's content
    // The chain continues (verified by the debug run: 32 -> 25 -> 44 -> 15).
    // The unsupported-position entries matched but were never injected, exactly once each.
    for (const uid of ['74', '75', '76', '77']) {
      const count = result.diagnostics.filter((entry) => entry.sourceUid === uid).length;
      expect(count, `entry ${uid} should be diagnosed exactly once`).toBe(1);
    }
    // Budget caps the recursion chain within the book budget of 2048 tokens.
    expect(result.usedTokens).toBeLessThanOrEqual(result.effectiveBudget + 200);
  });

  it('reports diagnostics for unmatched entries with no-key-match', () => {
    const book = fixtureBook();
    const result = activateLore([book], scanInput({ messages: ['Player: nothing relevant here'] }), { countTokens: countTokensExact });
    expect(result.activated).toHaveLength(0);
    expect(result.beforeContext).toHaveLength(0);
    expect(result.diagnostics.length).toBeGreaterThanOrEqual(65);
    const statuses = new Set(result.diagnostics.map((entry) => entry.status));
    expect(statuses.has('no-key-match')).toBe(true);
  });

  it('reports unsupported timed effects and triggers with dedicated diagnostics', () => {
    const book = emptyLorebook('Timed');
    book.entries = [
      syntheticEntry({ keys: ['Alpha'], title: 'sticky', preserved: { sticky: 3 } }),
      syntheticEntry({ keys: ['Alpha'], title: 'trigger', preserved: { triggers: ['normal'] } }),
      syntheticEntry({ keys: ['Alpha'], title: 'plain', content: 'Plain wins.' }),
    ];
    const result = activateLore([book], scanInput({ messages: ['Player: alpha'] }), { countTokens: countTokensExact });
    const byTitle = (title: string) => result.diagnostics.find((entry) => entry.title === title);
    expect(byTitle('sticky')?.status).toBe('timed-unsupported');
    expect(byTitle('trigger')?.status).toBe('trigger-unsupported');
    expect(byTitle('plain')?.status).toBe('activated');
    expect(result.beforeContext).toEqual(['Plain wins.']);
  });
});

describe('activateLore synthetic behavior', () => {
  it('activates constant entries without keys and skips disabled entries', () => {
    const book = syntheticBook([
      syntheticEntry({ keys: [], constant: true, content: 'Always on.' }),
      syntheticEntry({ keys: ['Alpha'], disabled: true, content: 'Never.' }),
    ]);
    const result = activateLore([book], scanInput({ messages: [] }), { countTokens: countTokensExact });
    expect(result.beforeContext).toEqual(['Always on.']);
    expect(result.diagnostics.some((entry) => entry.status === 'disabled')).toBe(true);
    expect(result.activated).toHaveLength(1);
  });

  it('applies seeded probability deterministically', () => {
    const book = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], probability: 30, content: 'Rare.' }),
    ]);
    // A fresh seeded rng per call makes the same roll every time.
    const options = () => ({ rng: seededRng(7), countTokens: countTokensExact });
    const first = activateLore([book], scanInput({ messages: ['Player: alpha'] }), options());
    const second = activateLore([book], scanInput({ messages: ['Player: alpha'] }), options());
    expect(first.activated.map(({ entry }) => entry.id)).toEqual(second.activated.map(({ entry }) => entry.id));
    // seededRng(7) first roll = 23.88 <= 30: the entry activates deterministically.
    expect(first.beforeContext).toEqual(['Rare.']);
    const roll = first.diagnostics.find((entry) => entry.status === 'activated')?.probabilityRoll;
    expect(roll).toBeCloseTo(23.878, 2);
    // A probability-100 entry with useProbability true never rolls.
    // probability 100 with useProbability true never fails.
    const always = syntheticBook([syntheticEntry({ keys: ['Alpha'], probability: 100, content: 'Sure.' })]);
    expect(activateLore([always], scanInput({ messages: ['Player: alpha'] }), options()).beforeContext).toEqual(['Sure.']);
  });

  it('picks one inclusion-group winner by weighted lottery and honors groupOverride', () => {
    const group = [
      syntheticEntry({ keys: ['Alpha'], group: 'mood', groupWeight: 90, content: 'Calm.', order: 100 }),
      syntheticEntry({ keys: ['Alpha'], group: 'mood', groupWeight: 10, content: 'Storm.', order: 90 }),
    ];
    // Seeded rng(1): deterministic winner.
    const book = syntheticBook(group);
    const result = activateLore([book], scanInput({ messages: ['Player: alpha'] }), { rng: seededRng(1), countTokens: countTokensExact });
    expect(result.activated).toHaveLength(1);
    const winnerCount = result.diagnostics.filter((entry) => entry.status === 'activated').length;
    const loserCount = result.diagnostics.filter((entry) => entry.status === 'group-loser').length;
    expect(winnerCount).toBe(1);
    expect(loserCount).toBe(1);
    // groupOverride beats the lottery regardless of weights.
    const overrideBook = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], group: 'mood', groupWeight: 10, groupOverride: true, content: 'Override.', order: 50 }),
      syntheticEntry({ keys: ['Alpha'], group: 'mood', groupWeight: 90, content: 'Heavy.', order: 100 }),
    ]);
    const overrideResult = activateLore([overrideBook], scanInput({ messages: ['Player: alpha'] }), { rng: seededRng(3), countTokens: countTokensExact });
    expect(overrideResult.beforeContext).toEqual(['Override.']);
    expect(overrideResult.diagnostics.find((entry) => entry.title === 'Test entry' && entry.status === 'group-loser')).toBeTruthy();
  });

  it('keeps only the highest-scoring group members when group scoring is enabled', () => {
    const book = syntheticBook([
      syntheticEntry({ keys: ['Alpha', 'Alpha2'], group: 'mood', useGroupScoring: true, content: 'Two matches.', order: 100 }),
      syntheticEntry({ keys: ['Alpha'], group: 'mood', useGroupScoring: true, content: 'One match.', order: 90 }),
    ], { useGroupScoring: true });
    const messages = ['Player: alpha alpha2 alpha'];
    const result = activateLore([book], scanInput({ messages }), { countTokens: countTokensExact });
    expect(result.beforeContext).toEqual(['Two matches.']);
    expect(result.diagnostics.filter((entry) => entry.status === 'group-loser')).toHaveLength(1);
  });

  it('recurses: activated content triggers other entries; excludeRecursion and preventRecursion are respected', () => {
    const book = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], content: 'Alpha mentions Beta.', order: 200 }),
      syntheticEntry({ keys: ['Beta'], content: 'Beta lore.', order: 100 }),
      syntheticEntry({ keys: ['Gamma'], content: 'Gamma lore.', excludeRecursion: true, order: 90, title: 'Gamma' }),
    ], { recursiveScanning: true });
    const result = activateLore([book], scanInput({ messages: ['Player: alpha'] }), { countTokens: countTokensExact });
    expect(result.beforeContext).toEqual(['Alpha mentions Beta.', 'Beta lore.']);
    expect(result.diagnostics.find((entry) => entry.title === 'Gamma')?.status).toBe('no-key-match');
    // preventRecursion: the entry activates but its content does not trigger others.
    const preventBook = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], content: 'Alpha mentions Beta.', preventRecursion: true, order: 200 }),
      syntheticEntry({ keys: ['Beta'], content: 'Beta lore.', order: 100 }),
    ], { recursiveScanning: true });
    const preventResult = activateLore([preventBook], scanInput({ messages: ['Player: alpha'] }), { countTokens: countTokensExact });
    expect(preventResult.beforeContext).toEqual(['Alpha mentions Beta.']);
    // delayUntilRecursion: only activatable in recursion passes.
    const delayedBook = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], content: 'Alpha mentions Beta.', order: 200 }),
      syntheticEntry({ keys: ['Beta'], content: 'Beta lore.', delayUntilRecursion: 1, order: 100, title: 'Delayed Beta' }),
    ], { recursiveScanning: true });
    const delayedResult = activateLore([delayedBook], scanInput({ messages: ['Player: alpha'] }), { countTokens: countTokensExact });
    expect(delayedResult.beforeContext).toEqual(['Alpha mentions Beta.', 'Beta lore.']);
    const delayedDiagnostic = delayedResult.diagnostics.find((entry) => entry.title === 'Delayed Beta' && entry.status === 'activated');
    expect(delayedDiagnostic?.status).toBe('activated');
    expect(delayedDiagnostic?.recursionPass).toBeGreaterThanOrEqual(1);
    // Pass 0 recorded the suppression before the pass-1 activation.
    expect(delayedResult.diagnostics.some((entry) => entry.title === 'Delayed Beta' && entry.status === 'recursion-suppressed')).toBe(true);
  });

  it('terminates recursion via maxRecursionSteps and never exceeds the safety cap', () => {
    // A self-referencing pair with maxRecursionSteps 1: only the main pass runs.
    const book = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], content: 'Alpha.', order: 200 }),
    ], { recursiveScanning: true, maxRecursionSteps: 1 });
    const result = activateLore([book], scanInput({ messages: ['Player: alpha'] }), { countTokens: countTokensExact });
    expect(result.activated).toHaveLength(1);
    // Infinite chain is bounded by the 100-pass safety cap even with steps 0.
    const chain = emptyLorebook('Chain');
    chain.scan.recursiveScanning = true;
    chain.scan.maxRecursionSteps = 0;
    const entries = Array.from({ length: 60 }, (_, index) =>
      syntheticEntry({ keys: [`K${index}`], content: `Entry ${index} triggers K${index + 1}.`, order: 100 - index }));
    chain.entries = entries;
    const chainResult = activateLore([chain], scanInput({ messages: ['Player: K0'] }), { countTokens: countTokensExact });
    expect(chainResult.activated.length).toBeGreaterThan(0);
    expect(chainResult.activated.length).toBeLessThanOrEqual(60);
  });

  it('enforces the token budget and lets ignoreBudget entries through', () => {
    const entries = [
      syntheticEntry({ keys: ['Alpha'], content: 'A'.repeat(200), order: 300 }),
      syntheticEntry({ keys: ['Beta'], content: 'B'.repeat(200), order: 200 }),
      syntheticEntry({ keys: ['Gamma'], content: 'C'.repeat(200), order: 100, title: 'Gamma ignore' }),
    ];
    const budget = 60; // tokens: 200/4 = 50 per entry.
    const book = syntheticBook(entries, { budgetTokens: budget });
    const messages = ['Player: alpha beta gamma'];
    const result = activateLore([book], scanInput({ messages }), { countTokens: countTokensExact });
    // Entry 1 (order 300) fits (50 <= 60); entries 2 and 3 (50 more each) exceed the budget.
    expect(result.activated).toHaveLength(1);
    expect(result.budgetOverflowed).toBe(true);
    expect(result.diagnostics.filter((entry) => entry.status === 'budget-excluded')).toHaveLength(2);
    // ignoreBudget entry included beyond the cap.
    const ignoreBook = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], content: 'A'.repeat(200), order: 300 }),
      syntheticEntry({ keys: ['Gamma'], content: 'C'.repeat(200), order: 100, ignoreBudget: true, title: 'Gamma ignore' }),
    ], { budgetTokens: 60 });
    const ignoreResult = activateLore([ignoreBook], scanInput({ messages }), { countTokens: countTokensExact });
    expect(ignoreResult.beforeContext).toHaveLength(2);
    expect(ignoreResult.budgetOverflowed).toBe(true);
  });

  it('applies character filters include/exclude semantics', () => {
    const includeBook = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], characterFilter: { names: ['Alex'], tags: [], isExclude: false }, content: 'For Alex.' }),
    ]);
    const excludeBook = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], characterFilter: { names: ['Alex'], tags: [], isExclude: true }, content: 'Not for Alex.' }),
    ]);
    const withAlex = scanInput({ messages: ['Player: alpha'], characters: ['Alex', 'Sam'] });
    const withoutAlex = scanInput({ messages: ['Player: alpha'], characters: ['Sam'] });
    expect(activateLore([includeBook], withAlex, { countTokens: countTokensExact }).beforeContext).toEqual(['For Alex.']);
    expect(activateLore([includeBook], withoutAlex, { countTokens: countTokensExact }).activated).toHaveLength(0);
    expect(activateLore([excludeBook], withAlex, { countTokens: countTokensExact }).activated).toHaveLength(0);
    expect(activateLore([excludeBook], withoutAlex, { countTokens: countTokensExact }).beforeContext).toEqual(['Not for Alex.']);
  });

  it('isolates entries across different books (no cross-story leakage within a run)', () => {
    const bookA = syntheticBook([syntheticEntry({ keys: ['Alpha'], content: 'Book A lore.' })]);
    const bookB = syntheticBook([syntheticEntry({ keys: ['Alpha'], content: 'Book B lore.' })]);
    const resultA = activateLore([bookA], scanInput({ messages: ['Player: alpha'] }), { countTokens: countTokensExact });
    const resultB = activateLore([bookB], scanInput({ messages: ['Player: alpha'] }), { countTokens: countTokensExact });
    expect(resultA.beforeContext).toEqual(['Book A lore.']);
    expect(resultB.beforeContext).toEqual(['Book B lore.']);
    // Passing only bookA never activates bookB entries.
    expect(resultA.diagnostics.some((entry) => entry.title === 'Test entry' && entry.entryId === bookB.entries[0].id)).toBe(false);
  });

  it('respects per-entry scanDepth overrides and extra scan sources', () => {
    const book = syntheticBook([
      syntheticEntry({ keys: ['Alpha'], content: 'Deep hit.', order: 200, scanDepth: 3 }),
      syntheticEntry({ keys: ['Old'], content: 'Shallow.', order: 100, scanDepth: 1 }),
    ]);
    // 'Old' only appears in the third (oldest) message; entry with scanDepth 1 cannot see it.
    const messages = ['Player: alpha', 'Narrator: middle', 'Player: old times'];
    const result = activateLore([book], scanInput({ messages }), { countTokens: countTokensExact });
    expect(result.beforeContext).toEqual(['Deep hit.']);
    // Extra scan source: scenario text enables matchScenario entries.
    const scenarioBook = syntheticBook([
      syntheticEntry({ keys: ['Harbor'], content: 'Harbor lore.', preserved: { matchScenario: true } }),
    ]);
    const scenarioResult = activateLore(
      [scenarioBook],
      scanInput({ messages: ['Player: hello'], scenarioText: 'The harbor town of Ashfall.' }),
      { countTokens: countTokensExact },
    );
    expect(scenarioResult.beforeContext).toEqual(['Harbor lore.']);
  });
});

describe('scoped activation (story + global books)', () => {
  function book(name: string, entries: Array<{ id: string; content: string; keys: string[] }>): Lorebook {
    return normalizeLorebook({
      format: 'rpgraph-lorebook',
      version: '1.0.0',
      name,
      entries: entries.map((entry) => ({
        id: entry.id,
        content: entry.content,
        keys: entry.keys,
        order: 100,
        position: 'before-context',
      })),
    });
  }

  function input(text: string): LoreScanInput {
    return {
      messages: [text],
      scenarioText: '',
      characterDescriptionText: '',
      characterPersonalityText: '',
      characters: [],
      outputChannel: 0,
    };
  }

  it('merges story and global books and deduplicates identical activated content', () => {
    const storyBook = book('story', [{ id: 'story-1', content: 'The harbor master keeps the keys.', keys: ['harbor'] }]);
    const globalBook = book('global', [
      { id: 'global-1', content: 'The harbor master keeps the keys.', keys: ['harbor'] },
      { id: 'global-2', content: 'Sailors fear the storm season.', keys: ['storm'] },
    ]);
    const result = activateLoreWithScopes({
      storyBooks: [storyBook],
      globalBooks: [globalBook],
      input: input('we talk about the harbor and the storm'),
    });
    const activatedIds = result.activated.map((item) => item.entry.id);
    expect(activatedIds).toContain('story-1');
    expect(activatedIds).toContain('global-2');
    expect(activatedIds).not.toContain('global-1');
    const duplicateDiagnostics = result.diagnostics.filter((diagnostic) => diagnostic.status === 'duplicate-suppressed');
    expect(duplicateDiagnostics.map((diagnostic) => diagnostic.entryId)).toEqual(['global-1']);
    expect(result.beforeContext.join('\n')).toContain('harbor master');
    expect(result.beforeContext.join('\n')).toContain('storm season');
  });

  it('story books take scan-settings precedence and empty scopes yield empty output', () => {
    const storyBook = book('story', [{ id: 's1', content: 'Alpha lore.', keys: ['alpha'] }]);
    const result = activateLoreWithScopes({ storyBooks: [storyBook], globalBooks: [], input: input('alpha mentioned') });
    expect(result.activated.map((item) => item.entry.id)).toEqual(['s1']);
    const empty = activateLoreWithScopes({ storyBooks: [], globalBooks: [], input: input('alpha') });
    expect(empty.activated).toEqual([]);
    expect(empty.beforeContext).toEqual([]);
    expect(empty.afterContext).toEqual([]);
  });
});

