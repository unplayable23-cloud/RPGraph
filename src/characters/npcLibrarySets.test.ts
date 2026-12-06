import { describe, expect, it } from 'vitest';
import type { Character } from './character';
import type { NpcLibraryEntry, NpcLibrarySnapshot } from './npcLibrary';
import {
  DEFAULT_NPC_SET_ID,
  defaultStorybookNpcSetSelection,
  filterNpcLibrarySnapshotForSelection,
  isNpcSetSelectionByStorybook,
  normalizeStorybookNpcSetSelection,
  parseNpcSetSelectionByStorybook,
  storybookNpcSetDisplayName,
  storybookNpcSetKey,
} from './npcLibrarySets';
import type { WorkflowNode } from '../types';

function makeCharacter(id: string, name: string): Character {
  return {
    id,
    name,
    description: '',
    personality: '',
    speechStyle: '',
    role: '',
    playable: false,
    images: [],
    apps: {},
  } as unknown as Character;
}

function makeSnapshot(): NpcLibrarySnapshot {
  const entries: NpcLibraryEntry[] = [
    { tier: 'bundled', source: 'bundled:felix.json', fileName: 'felix.json', character: makeCharacter('felix', 'Felix Miller') },
    { tier: 'saved-storybook', source: 'saved-storybook:other.json#ext', fileName: 'other.json#ext', character: makeCharacter('ext', 'External NPC') },
    { tier: 'user', source: 'user:velasquez.json', fileName: 'velasquez.json', setId: 'default', character: makeCharacter('velasquez', 'Officer Velasquez') },
    { tier: 'user', source: 'user:sets/youngstown/byron.json', fileName: 'sets/youngstown/byron.json', setId: 'youngstown', character: makeCharacter('byron', 'Byron Castella') },
    { tier: 'user', source: 'user:sets/fantasy/elara.json', fileName: 'sets/fantasy/elara.json', setId: 'fantasy', character: makeCharacter('elara', 'Elara Vance') },
  ];
  return {
    roots: { bundled: '/bundled', user: '/user' },
    entries,
    files: entries.map((entry) => ({
      tier: entry.tier,
      fileName: entry.fileName,
      setId: entry.setId,
      name: entry.character.name,
      updatedAt: '',
      type: 'character-card',
      protection: 'plain',
      compatible: true,
    })),
    diagnostics: [],
    skipped: 0,
    sets: [
      { id: 'default', name: 'Default', characterCount: 1, builtin: true },
      { id: 'fantasy', name: 'Fantasy', characterCount: 1 },
      { id: 'youngstown', name: 'Youngstown', characterCount: 1 },
    ],
  };
}

describe('filterNpcLibrarySnapshotForSelection', () => {
  it('isolates a Storybook to only its chosen custom set when built-in and external Storybooks are off', () => {
    const filtered = filterNpcLibrarySnapshotForSelection(makeSnapshot(), {
      includedSetIds: ['youngstown'],
      includeBundled: false,
      includeExternalStorybooks: false,
      saveTargetSetId: 'youngstown',
    });

    expect(filtered?.entries.map((entry) => entry.character.name)).toEqual(['Byron Castella']);
    expect(filtered?.files.map((file) => file.name)).toEqual(['Byron Castella']);
    // Available sets list is preserved for the selector UI.
    expect(filtered?.sets?.map((set) => set.id)).toEqual(['default', 'fantasy', 'youngstown']);
  });

  it('supports combining multiple user sets with optional built-in characters', () => {
    const filtered = filterNpcLibrarySnapshotForSelection(makeSnapshot(), {
      includedSetIds: ['default', 'youngstown'],
      includeBundled: true,
      includeExternalStorybooks: false,
      saveTargetSetId: 'youngstown',
    });

    expect(filtered?.entries.map((entry) => entry.character.name)).toEqual([
      'Felix Miller',
      'Officer Velasquez',
      'Byron Castella',
    ]);
  });

  it('defaults to including Default, Built-in, and External Storybooks (backward compatible)', () => {
    const filtered = filterNpcLibrarySnapshotForSelection(
      makeSnapshot(),
      defaultStorybookNpcSetSelection(),
    );
    expect(filtered?.entries.map((entry) => entry.character.name)).toEqual([
      'Felix Miller',
      'External NPC',
      'Officer Velasquez',
    ]);
  });

  it('handles partial snapshots missing files or entries arrays without throwing', () => {
    const partial = { roots: { bundled: '/b', user: '/u' }, entries: [], diagnostics: [], skipped: 0 } as unknown as NpcLibrarySnapshot;
    const filtered = filterNpcLibrarySnapshotForSelection(partial, defaultStorybookNpcSetSelection());
    expect(filtered?.entries).toEqual([]);
    expect(filtered?.files).toEqual([]);
  });
});

describe('normalizeStorybookNpcSetSelection & persistence helpers', () => {
  it('prunes deleted sets and falls back saveTargetSetId cleanly', () => {
    const available = [
      { id: 'default', name: 'Default', characterCount: 1, builtin: true },
      { id: 'youngstown', name: 'Youngstown', characterCount: 2 },
    ];
    const normalized = normalizeStorybookNpcSetSelection(
      {
        includedSetIds: ['deleted-set', 'youngstown'],
        includeBundled: false,
        includeExternalStorybooks: false,
        saveTargetSetId: 'deleted-set',
      },
      available,
    );
    expect(normalized).toEqual({
      includedSetIds: ['youngstown'],
      includeBundled: false,
      includeExternalStorybooks: false,
      saveTargetSetId: 'youngstown',
    });
  });

  it('validates and round-trips npcSetSelectionByStorybook maps', () => {
    const map = {
      'file:fucked-up-life.json': {
        includedSetIds: ['youngstown'],
        includeBundled: false,
        includeExternalStorybooks: false,
        saveTargetSetId: 'youngstown',
      },
    };
    expect(isNpcSetSelectionByStorybook(map)).toBe(true);
    expect(isNpcSetSelectionByStorybook({ bad: { includedSetIds: 123 } })).toBe(false);
    expect(parseNpcSetSelectionByStorybook(map)).toEqual(map);
  });
});

describe('storybookNpcSetKey & storybookNpcSetDisplayName', () => {
  const storybookNode = (title: string): WorkflowNode =>
    ({
      id: 'sb-1',
      type: 'rp-storybook',
      position: { x: 0, y: 0 },
      data: { label: 'Storybook', nodeType: 'rp-storybook', storybookJson: JSON.stringify({ name: title }) },
    }) as unknown as WorkflowNode;

  it('prefers Storybook file names for stable keys and Storybook titles for display', () => {
    const nodes = [storybookNode('Fucked Up Life')];
    expect(storybookNpcSetKey(['FuckedUpLife.json'], nodes)).toBe('file:fuckedupLife.json'.toLowerCase());
    expect(storybookNpcSetDisplayName(['FuckedUpLife.json'], nodes)).toBe('Fucked Up Life');
  });

  it('falls back to Storybook title when unsaved and default when no Storybook is loaded', () => {
    expect(storybookNpcSetKey([], [storybookNode('Neon City')])).toBe('title:neon city');
    expect(storybookNpcSetKey([], [])).toBe(DEFAULT_NPC_SET_ID);
  });
});
