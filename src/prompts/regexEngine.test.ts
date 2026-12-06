import { describe, expect, it } from 'vitest';
import {
  createNativeRegexScript,
  duplicatePreset,
  sanitizePromptPresets,
  type PromptPreset,
  type PromptRegexScript,
} from './promptPresets';
import {
  applyDisplayRegexScripts,
  applyPromptRegexScripts,
  compileStRegex,
} from './regexEngine';

function makeScript(overrides: Partial<PromptRegexScript> = {}): PromptRegexScript {
  return createNativeRegexScript({
    id: 'rx-1',
    scriptName: 'Test Script',
    findRegex: '/foo/gi',
    replaceString: 'bar',
    placement: [2],
    markdownOnly: false,
    promptOnly: true,
    ...overrides,
  });
}

describe('compileStRegex', () => {
  it('parses /pattern/flags including escaped slashes and falls back to plain pattern', () => {
    const slash = compileStRegex('/<\\/details>\\s+<details/gi');
    expect(slash.regex).toBeInstanceOf(RegExp);
    expect(slash.regex?.flags).toContain('g');
    expect(slash.regex?.flags).toContain('i');
    expect('</details>  <details'.replace(slash.regex!, '</details><details')).toBe(
      '</details><details',
    );

    const plain = compileStRegex('hello\\s+world');
    expect(plain.regex).toBeInstanceOf(RegExp);
    expect(plain.regex?.test('hello   world')).toBe(true);
  });

  it('returns an error without throwing on invalid patterns', () => {
    const bad = compileStRegex('/[unclosed/gi');
    expect(bad.regex).toBeNull();
    expect(bad.error).toBeTruthy();

    const empty = compileStRegex('');
    expect(empty.regex).toBeNull();

    const emptyLiteral = compileStRegex('//gi');
    expect(emptyLiteral.regex).toBeNull();
    expect(emptyLiteral.error).toBeTruthy();
  });

  it('handles substituteRegex modes 0 (none), 1 (raw), and 2 (escaped)', () => {
    const none = compileStRegex('/{{user}}/g', { substituteRegex: 0, user: 'Dr. (A)' });
    expect(none.regex?.test('{{user}}')).toBe(true);
    expect(none.regex?.test('Dr. (A)')).toBe(false);

    const raw = compileStRegex('/{{user}}/g', { substituteRegex: 1, user: 'A|B' });
    expect(raw.regex?.test('B')).toBe(true);

    const escaped = compileStRegex('/{{user}}/g', { substituteRegex: 2, user: 'Dr. (A)' });
    expect(escaped.regex?.test('Dr. (A)')).toBe(true);
    expect(escaped.regex?.test('DrX A')).toBe(false);
  });
});

describe('applyPromptRegexScripts & applyDisplayRegexScripts', () => {
  it('routes promptOnly vs markdownOnly vs both-false scripts and skips disabled or mismatched placement', () => {
    const promptScript = makeScript({
      id: 'p1',
      findRegex: '/SECRET/g',
      replaceString: '',
      promptOnly: true,
      markdownOnly: false,
      placement: [2],
    });
    const displayScript = makeScript({
      id: 'd1',
      findRegex: '/HELLO/g',
      replaceString: '<b>HELLO</b>',
      promptOnly: false,
      markdownOnly: true,
      placement: [2],
    });
    const bothScript = makeScript({
      id: 'b1',
      findRegex: '/BOTH/g',
      replaceString: 'OK',
      promptOnly: false,
      markdownOnly: false,
      placement: [2],
    });
    const disabledScript = makeScript({
      id: 'x1',
      findRegex: '/KEEP/g',
      replaceString: 'GONE',
      disabled: true,
      promptOnly: true,
      placement: [2],
    });

    const scripts = [promptScript, displayScript, bothScript, disabledScript];
    const input = 'SECRET HELLO BOTH KEEP';

    expect(applyPromptRegexScripts(input, scripts, { placement: 2, depth: 0 })).toBe(
      ' HELLO OK KEEP',
    );
    expect(applyDisplayRegexScripts(input, scripts, { placement: 2, depth: 0 })).toBe(
      'SECRET <b>HELLO</b> OK KEEP',
    );
    // Placement 1 (user input) does not match placement [2].
    expect(applyPromptRegexScripts(input, scripts, { placement: 1, depth: 0 })).toBe(input);
  });

  it('respects minDepth and maxDepth bounds (0 = newest message)', () => {
    const contextSaver = makeScript({
      findRegex: '/<!-- GFX_START -->[\\s\\S]*?<!-- GFX_END -->/gi',
      replaceString: '',
      minDepth: 2,
      maxDepth: null,
      promptOnly: true,
      placement: [2],
    });
    const recentOnly = makeScript({
      findRegex: '/RECENT/g',
      replaceString: 'HIT',
      minDepth: 0,
      maxDepth: 1,
      promptOnly: true,
      placement: [2],
    });
    const sample = 'Hi <!-- GFX_START --><div>art</div><!-- GFX_END --> RECENT';

    // depth 0 and 1: keep GFX, apply recentOnly
    expect(applyPromptRegexScripts(sample, [contextSaver, recentOnly], { placement: 2, depth: 0 })).toBe(
      'Hi <!-- GFX_START --><div>art</div><!-- GFX_END --> HIT',
    );
    expect(applyPromptRegexScripts(sample, [contextSaver, recentOnly], { placement: 2, depth: 1 })).toBe(
      'Hi <!-- GFX_START --><div>art</div><!-- GFX_END --> HIT',
    );
    // depth 2: strip GFX, skip recentOnly
    expect(applyPromptRegexScripts(sample, [contextSaver, recentOnly], { placement: 2, depth: 2 })).toBe(
      'Hi  RECENT',
    );
  });

  it('applies trimStrings and {{match}} substitution cleanly', () => {
    const script = makeScript({
      findRegex: '/\\[NOTE:[^\\]]+\\]/g',
      replaceString: '<note>{{match}}</note>',
      trimStrings: ['[NOTE:', ']'],
      markdownOnly: true,
      promptOnly: false,
      placement: [2],
    });
    expect(applyDisplayRegexScripts('A [NOTE:hello] B', [script], { placement: 2, depth: 0 })).toBe(
      'A <note>hello</note> B',
    );
  });

  it('supports spaced/uppercase {{ MATCH }} without trimStrings and does not corrupt $1 inside matched text', () => {
    const spaced = makeScript({
      findRegex: '/hello/gi',
      replaceString: '<b>{{ MATCH }}</b>',
      trimStrings: [],
      markdownOnly: true,
      promptOnly: false,
      placement: [2],
    });
    expect(applyDisplayRegexScripts('say Hello', [spaced], { placement: 2, depth: 0 })).toBe(
      'say <b>Hello</b>',
    );

    const dollarInMatch = makeScript({
      findRegex: '/(Cost): (.*)/g',
      replaceString: '<div>{{match}}</div>',
      trimStrings: [],
      markdownOnly: true,
      promptOnly: false,
      placement: [2],
    });
    expect(applyDisplayRegexScripts('Cost: $1', [dollarInMatch], { placement: 2, depth: 0 })).toBe(
      '<div>Cost: $1</div>',
    );
  });
});

describe('PromptPreset regexScripts sanitization & duplication', () => {
  it('sanitizes valid regexScripts, drops malformed entries, and clones fresh ids on duplicate', () => {
    const raw = [
      {
        id: 'preset-rx',
        name: 'With Regex',
        blocks: [],
        regexScripts: [
          null,
          { scriptName: 'Missing findRegex' },
          {
            id: 's1',
            scriptName: 'Good Script',
            findRegex: '/abc/g',
            replaceString: 'xyz',
            trimStrings: ['a', 123],
            placement: [2, 'bad', 1],
            disabled: false,
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: false,
            substituteRegex: 2,
            minDepth: 2,
            maxDepth: null,
          },
        ],
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
    ];

    const sanitized = sanitizePromptPresets(raw);
    expect(sanitized).toHaveLength(1);
    expect(sanitized[0].regexScripts).toHaveLength(1);
    expect(sanitized[0].regexScripts?.[0]).toEqual({
      id: 's1',
      scriptName: 'Good Script',
      findRegex: '/abc/g',
      replaceString: 'xyz',
      trimStrings: ['a'],
      placement: [2, 1],
      disabled: false,
      markdownOnly: true,
      promptOnly: false,
      runOnEdit: false,
      substituteRegex: 2,
      minDepth: 2,
      maxDepth: null,
    });

    const copy: PromptPreset = duplicatePreset(sanitized[0]);
    expect(copy.regexScripts).toHaveLength(1);
    expect(copy.regexScripts?.[0].id).not.toBe('s1');
    expect(copy.regexScripts?.[0].scriptName).toBe('Good Script');
  });
});
