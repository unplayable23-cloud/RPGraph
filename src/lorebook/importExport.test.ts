import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectLorebookFormat, exportStWorldInfo, importCharacterBookV2, importLorebook, importStWorldInfo } from './importExport';
import { normalizeLorebook } from './model';
import type { LoreEntry } from './lorebookTypes';

const fixturePath = 'src/lorebook/fixtures/2023_2026_slang_terms___phrases_lorebook.json';

type StWorldInfoFile = {
  name: string;
  description: string;
  entries: Record<string, Record<string, unknown>>;
  extensions: Record<string, unknown>;
  meta: Record<string, unknown>;
};

function fixture(): StWorldInfoFile {
  return JSON.parse(readFileSync(fixturePath, 'utf8'));
}

function importedFixture() {
  return importStWorldInfo(fixture(), '2023_2026_slang_terms___phrases_lorebook.json');
}

describe('slang lorebook import (real fixture)', () => {
  it('imports exactly 65 entries with preserved sparse UIDs and raw UID JSON types', () => {
    const { lorebook } = importedFixture();
    expect(lorebook.entries).toHaveLength(65);
    const uids = lorebook.entries.map((entry) => entry.sourceUid);
    // Sparse keys 1..77 with gaps (verified from the original file).
    const expectedMissing = [30, 38, 46, 47, 48, 49, 51, 62, 63, 65, 66, 68];
    for (const missing of expectedMissing) {
      expect(uids).not.toContain(String(missing));
    }
    // Every present uid matches the original map keys.
    const originalKeys = Object.keys(fixture().entries);
    expect([...uids].sort((a, b) => Number(a) - Number(b))).toEqual([...originalKeys].sort((a, b) => Number(a) - Number(b)));
    // Raw uid JSON types: 27 number, 38 string (verified census).
    const numberTyped = lorebook.entries.filter((entry) => entry.sourceUidRawType === 'number');
    const stringTyped = lorebook.entries.filter((entry) => entry.sourceUidRawType === 'string');
    expect(numberTyped).toHaveLength(27);
    expect(stringTyped).toHaveLength(38);
    expect(numberTyped.map((entry) => entry.sourceUid)).toEqual(['9', '11', '12', '14', '16', '17', '20', '22', '24', '25', '31', '33', '35', '36', '56', '57', '59', '60', '69', '70', '71', '72', '73', '74', '75', '76', '77']);
  });

  it('preserves every entry content and keyword byte-identically', () => {
    const original = fixture().entries;
    const { lorebook } = importedFixture();
    for (const entry of lorebook.entries) {
      const raw = original[entry.sourceUid!];
      expect(raw, `entry ${entry.sourceUid} must exist in the fixture`).toBeTruthy();
      expect(entry.content).toBe(raw.content);
      expect(entry.keys).toEqual(raw.key);
      expect(entry.secondaryKeys).toEqual(raw.keysecondary);
      expect(entry.title).toBe(raw.comment);
      expect(entry.order).toBe(raw.order);
      expect(entry.positionRaw).toBe(raw.position);
      expect(entry.probability).toBe(raw.probability);
      expect(entry.useProbability).toBe(raw.useProbability);
      expect(entry.constant).toBe(raw.constant);
      expect(entry.disabled).toBe(raw.disable);
      expect(entry.ignoreBudget).toBe(raw.ignoreBudget);
      expect(entry.groupWeight).toBe(raw.groupWeight);
      expect(entry.groupOverride).toBe(raw.groupOverride);
      expect(entry.excludeRecursion).toBe(raw.excludeRecursion);
      expect(entry.preventRecursion).toBe(raw.preventRecursion);
      expect(entry.delayUntilRecursion).toBe(raw.delayUntilRecursion);
    }
  });

  it('applies book-level scan settings from the ST global extensions snapshot', () => {
    const { lorebook } = importedFixture();
    expect(lorebook.scan.scanDepth).toBe(2);
    expect(lorebook.scan.budgetTokens).toBe(2048);
    expect(lorebook.scan.caseSensitive).toBe(false);
    expect(lorebook.scan.matchWholeWords).toBe(false);
    expect(lorebook.scan.recursiveScanning).toBe(true);
  });

  it('preserves the Chub meta and extensions blobs and per-entry tool fields', () => {
    const original = fixture();
    const { lorebook } = importedFixture();
    expect(lorebook.sourceMeta).toEqual(original.meta);
    expect(lorebook.sourceExtensions).toEqual(original.extensions);
    // Chub per-entry fields land in preserved.
    const entry73 = lorebook.entries.find((entry) => entry.sourceUid === '73')!;
    expect(entry73.preserved['category']).toBe('rule');
    expect(entry73.preserved['keyMatchMode']).toBe('exact');
    expect(entry73.preserved['chapterId']).toBeNull();
    const entry75 = lorebook.entries.find((entry) => entry.sourceUid === '75')!;
    expect(entry75.preserved['instructions']).toBe('');
    expect(entry75.preserved['displayIndex']).toBe(75);
    // displayIndex preserved everywhere.
    for (const entry of lorebook.entries) {
      expect(entry.preserved['displayIndex']).toBeDefined();
    }
  });

  it('maps positions exactly: 60 before, key 73 after-context, keys 74/75/77 unsupported, key 76 at-depth', () => {
    const { lorebook } = importedFixture();
    const byPosition = (position: LoreEntry['position']) => lorebook.entries.filter((entry) => entry.position === position);
    expect(byPosition('before-context')).toHaveLength(60);
    expect(byPosition('after-context').map((entry) => entry.sourceUid)).toEqual(['73']);
    expect(byPosition('unsupported').map((entry) => entry.sourceUid).sort()).toEqual(['74', '75', '77']);
    expect(byPosition('at-depth').map((entry) => entry.sourceUid)).toEqual(['76']);
  });

  it('reports the exact expected compatibility warnings', () => {
    const { warnings } = importedFixture();
    const keyMatchModeRefs = warnings.filter((warning) => warning.message.includes('keyMatchMode'));
    // 6 entries carry keyMatchMode: 57, 73, 74, 75, 76, 77.
    expect(keyMatchModeRefs).toHaveLength(6);
    // Position warnings: unsupported for 74/75/77, deferred for 76.
    expect(warnings.filter((warning) => warning.message.includes('never injected'))).toHaveLength(3);
    expect(warnings.filter((warning) => warning.message.includes('not injected yet'))).toHaveLength(1);
    // Book-level no-effect warnings.
    expect(warnings.some((warning) => warning.message.includes('world_info_max_activations'))).toBe(true);
    expect(warnings.some((warning) => warning.message.includes('world_info_overflow_alert'))).toBe(true);
  });

  it('round-trips losslessly: export(import(fixture)) equals the original on every field the file contains', () => {
    const original = fixture();
    const { lorebook } = importedFixture();
    const exported = exportStWorldInfo(lorebook) as StWorldInfoFile & { entries: Record<string, Record<string, unknown>> };
    expect(Object.keys(exported.entries)).toHaveLength(65);
    for (const [mapKey, originalEntry] of Object.entries(original.entries)) {
      const exportedEntry = exported.entries[mapKey];
      expect(exportedEntry, `exported entry ${mapKey} must exist`).toBeTruthy();
      // Raw uid JSON type preserved.
      expect(typeof exportedEntry.uid).toBe(typeof originalEntry.uid);
      // Every field in the original entry survives the round trip with the same value.
      for (const [field, value] of Object.entries(originalEntry)) {
        expect(exportedEntry[field], `entry ${mapKey} field ${field}`).toEqual(value);
      }
    }
    // Top-level blobs survive.
    expect(exported.name).toBe(original.name);
    expect(exported.description).toBe(original.description);
    expect((exported as Record<string, unknown>).meta).toEqual(original.meta);
    expect(exported.extensions).toEqual(original.extensions);
  });

  it('re-import of the export is semantically equal to the first import', () => {
    const first = importedFixture().lorebook;
    const exported = exportStWorldInfo(first);
    const second = importStWorldInfo(exported).lorebook;
    expect(second.entries).toHaveLength(first.entries.length);
    for (const [index, entry] of first.entries.entries()) {
      const roundTripped = second.entries[index];
      expect(roundTripped.sourceUid).toBe(entry.sourceUid);
      expect(roundTripped.sourceUidRawType).toBe(entry.sourceUidRawType);
      expect(roundTripped.content).toBe(entry.content);
      expect(roundTripped.keys).toEqual(entry.keys);
      expect(roundTripped.position).toBe(entry.position);
      expect(roundTripped.positionRaw).toBe(entry.positionRaw);
      expect(roundTripped.preserved).toEqual(entry.preserved);
    }
    expect(second.scan).toEqual(first.scan);
    expect(second.sourceMeta).toEqual(first.sourceMeta);
    expect(second.sourceExtensions).toEqual(first.sourceExtensions);
  });
});

describe('format detection', () => {
  it('detects the real fixture as SillyTavern World Info', () => {
    expect(detectLorebookFormat(fixture()).format).toBe('st-world-info');
  });

  it('detects Character Book V2 arrays and wrappers', () => {
    const v2 = { entries: [{ keys: ['Alpha'], content: 'Alpha rules the north.', enabled: true, insertion_order: 100 }] };
    expect(detectLorebookFormat(v2).format).toBe('character-book-v2');
    expect(detectLorebookFormat({ character_book: v2 }).format).toBe('character-book-v2');
    expect(detectLorebookFormat({ data: { character_book: v2 } }).format).toBe('character-book-v2');
  });

  it('rejects malformed structures with explicit reasons', () => {
    expect(detectLorebookFormat({}).format).toBe('unknown');
    expect(detectLorebookFormat('string').format).toBe('unknown');
    expect(detectLorebookFormat({ entries: 'not-an-object-or-array' }).format).toBe('unknown');
    // ST field names inside an ARRAY (misplaced V2 shape) is explicitly unknown.
    expect(detectLorebookFormat({ entries: [{ key: ['x'], content: 'y' }] }).format).toBe('unknown');
  });
});

describe('Character Book V2 import', () => {
  const v2Card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: 'Test Character',
      character_book: {
        name: 'Test Book',
        description: 'A test book',
        scan_depth: 4,
        token_budget: 1024,
        recursive_scanning: true,
        entries: [
          { keys: ['Alpha'], content: 'Alpha rules the north.', enabled: true, insertion_order: 100, case_sensitive: false },
          { keys: ['Beta'], content: 'Beta hides in the woods.', enabled: false, insertion_order: 90, selective: true, secondary_keys: ['forest'], position: 'after_char', priority: 40 },
        ],
      },
    },
  };

  it('imports entries with V2 field mapping', () => {
    const { lorebook, warnings } = importCharacterBookV2(v2Card, 'card.json');
    expect(lorebook.name).toBe('Test Book');
    expect(lorebook.scan.scanDepth).toBe(4);
    expect(lorebook.scan.budgetTokens).toBe(1024);
    expect(lorebook.scan.recursiveScanning).toBe(true);
    expect(lorebook.entries).toHaveLength(2);
    const alpha = lorebook.entries[0];
    expect(alpha.keys).toEqual(['Alpha']);
    expect(alpha.content).toBe('Alpha rules the north.');
    expect(alpha.order).toBe(100);
    expect(alpha.disabled).toBe(false);
    expect(alpha.caseSensitive).toBe(false);
    const beta = lorebook.entries[1];
    expect(beta.disabled).toBe(true);
    expect(beta.secondaryKeys).toEqual(['forest']);
    expect(beta.position).toBe('after-context');
    // V2 priority is preserved with a warning.
    expect(beta.preserved['priority']).toBe(40);
    expect(warnings.some((warning) => warning.message.includes('priority'))).toBe(true);
  });

  it('fails with a clear error for a missing entries array', () => {
    expect(() => importCharacterBookV2({})).toThrow('Character Book V2 import failed');
    expect(() => importLorebook({ entries: [] })).toThrow('Unrecognized lorebook JSON');
  });
});

describe('native round-trip', () => {
  it('normalizes and re-exports native lorebooks without data loss', () => {
    const native = {
      format: 'rpgraph-lorebook',
      version: '1.0.0',
      id: 'book-1',
      name: 'Native',
      description: '',
      scan: { scanDepth: 3, caseSensitive: true, matchWholeWords: true, recursiveScanning: false, budgetTokens: 512, budgetCapTokens: 0, maxRecursionSteps: 0, useGroupScoring: true },
      entries: [
        {
          id: 'native-1', sourceUid: null, sourceUidRawType: 'string', title: 'Tower', content: 'The tower is tall.',
          keys: ['Tower'], secondaryKeys: [], secondaryLogic: 'and_any', constant: false, disabled: false,
          order: 100, position: 'before-context', positionRaw: null, depth: null, role: null, probability: 100,
          useProbability: true, scanDepth: null, caseSensitive: null, matchWholeWords: null, group: '', groupOverride: false,
          groupWeight: 100, useGroupScoring: null, excludeRecursion: false, preventRecursion: false,
          delayUntilRecursion: 0, ignoreBudget: false, characterFilter: null, outletName: '', preserved: {},
        },
      ],
      source: { format: 'rpgraph' },
      sourceMeta: null,
      sourceExtensions: null,
    };
    expect(detectLorebookFormat(native).format).toBe('rpgraph');
    const book = normalizeLorebook(native);
    expect(book.entries).toHaveLength(1);
    expect(book.entries[0].title).toBe('Tower');
    const exported = exportStWorldInfo(book) as { entries: Record<string, Record<string, unknown>> };
    // Native entries export under their native id as the uid key.
    expect(exported.entries['native-1'].content).toBe('The tower is tall.');
    expect(exported.entries['native-1'].uid).toBe('native-1');
    // Reimport keeps semantics.
    const reimported = importStWorldInfo(exported).lorebook;
    expect(reimported.entries[0].content).toBe('The tower is tall.');
    expect(reimported.entries[0].keys).toEqual(['Tower']);
    expect(reimported.scan.caseSensitive).toBe(true);
    expect(reimported.scan.scanDepth).toBe(3);
  });
});
