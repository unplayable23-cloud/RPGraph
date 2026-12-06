import { describe, expect, it } from 'vitest';
import type { CharacterMemoryRecord } from './characterMemory';
import {
  buildCharacterMemoryPrompt,
  dedupeCharacterMemories,
  memoryKeywords,
  memoryRelevance,
  normalizeCharacterMemoryRecord,
  normalizeCharacterMemoryState,
  parseCharacterMemoryResponse,
  removeCharacterMemories,
  renameCharacterInMemories,
  retrieveCharacterMemories,
} from './characterMemory';

function record(overrides: Partial<CharacterMemoryRecord> = {}): CharacterMemoryRecord {
  return normalizeCharacterMemoryRecord({
    id: 'm1',
    characterId: 'sam',
    characterName: 'Sam',
    text: 'Sam promised Alex to return the boat key.',
    createdAt: '2026-10-17T01:00:00.000Z',
    sourceMessageId: 4,
    origin: 'auto',
    ...overrides,
  });
}

describe('character memory normalization', () => {
  it('normalizes records with defaults', () => {
    const memory = normalizeCharacterMemoryRecord({});
    expect(memory.characterId).toBe('');
    expect(memory.origin).toBe('auto');
    expect(memory.keywords).toEqual([]);
    const state = normalizeCharacterMemoryState({ memories: { sam: [{ id: 'a', characterId: 'sam', text: 'hi' }] } });
    expect(state.memories['sam']).toHaveLength(1);
    expect(normalizeCharacterMemoryState(undefined).memories).toEqual({});
  });
});

describe('retrieval relevance and isolation', () => {
  it('retrieves only the requested characters\' own memories', () => {
    const state = normalizeCharacterMemoryState({
      memories: {
        sam: [record({ id: 'sam-1', text: 'Sam promised Alex to return the boat key.' })],
        alex: [record({ id: 'alex-1', characterId: 'alex', characterName: 'Alex', text: 'Alex keeps a spare key under the mat.' })],
      },
    });
    const retrieved = retrieveCharacterMemories(
      state,
      [{ id: 'sam', name: 'Sam' }],
      'the boat key and the harbor promise',
    );
    expect(Object.keys(retrieved)).toEqual(['sam']);
    expect(retrieved['sam']?.[0].id).toBe('sam-1');
    // Alex's private memory never crosses into Sam's retrieval.
    expect(JSON.stringify(retrieved)).not.toContain('spare key under the mat');
  });

  it('scores relevance via keyword overlap and applies the minimum threshold', () => {
    const memory = record({ keywords: memoryKeywords('Sam promised Alex to return the boat key.') });
    expect(memoryRelevance(memory, 'the boat key is missing')).toBeGreaterThan(0.3);
    expect(memoryRelevance(memory, 'completely unrelated weather patterns')).toBeLessThan(0.15);
  });

  it('limits memories per character and ranks by score', () => {
    const state = normalizeCharacterMemoryState({
      memories: {
        sam: [
          record({ id: 's1', text: 'Sam loves the harbor', keywords: ['harbor', 'sam', 'loves'] }),
          record({ id: 's2', text: 'Sam keeps the harbor charts', keywords: ['harbor', 'sam', 'charts', 'keeps'] }),
          record({ id: 's3', text: 'Sam dislikes coffee', keywords: ['sam', 'dislikes', 'coffee'] }),
        ],
      },
    });
    const retrieved = retrieveCharacterMemories(state, [{ id: 'sam', name: 'Sam' }], 'at the harbor again', { limitPerCharacter: 2 });
    expect(retrieved['sam']).toHaveLength(2);
    expect(retrieved['sam']?.map((memory) => memory.id)).not.toContain('s3');
  });
});

describe('extraction prompt and parsing', () => {
  it('builds the extraction prompt', () => {
    const prompt = buildCharacterMemoryPrompt({
      characterName: 'Sam',
      existingMemories: 'Sam owns a boat.',
      sceneText: 'Sam gave Alex the key.',
    });
    expect(prompt).toContain('Sam');
    expect(prompt).toContain('Sam owns a boat.');
    expect(prompt).toContain('Sam gave Alex the key.');
    expect(prompt).toContain('NO_NEW_MEMORIES');
  });

  it('parses memory lines and honors NO_NEW_MEMORIES', () => {
    expect(parseCharacterMemoryResponse('NO_NEW_MEMORIES')).toEqual([]);
    expect(parseCharacterMemoryResponse('  ')).toEqual([]);
    const lines = parseCharacterMemoryResponse('- Sam promised Alex the key.\n- Sam hid the charts.');
    expect(lines).toEqual(['Sam promised Alex the key.', 'Sam hid the charts.']);
  });

  it('caps and filters absurd lines', () => {
    const many = Array.from({ length: 20 }, (_, index) => `Memory number ${index}.`).join('\n');
    expect(parseCharacterMemoryResponse(many)).toHaveLength(12);
    expect(parseCharacterMemoryResponse('ok')).toEqual(['ok']);
  });
});

describe('memory lifecycle', () => {
  it('renames keep character-id association', () => {
    const state = normalizeCharacterMemoryState({ memories: { sam: [record()] } });
    const renamed = renameCharacterInMemories(state, 'sam', 'Samantha');
    expect(renamed.memories['sam']?.[0].characterName).toBe('Samantha');
    expect(renamed.memories['sam']?.[0].characterId).toBe('sam');
  });

  it('removes a character\'s memories entirely', () => {
    const state = normalizeCharacterMemoryState({ memories: { sam: [record()], alex: [record({ characterId: 'alex' })] } });
    const next = removeCharacterMemories(state, 'sam');
    expect(next.memories['sam']).toBeUndefined();
    expect(next.memories['alex']).toHaveLength(1);
  });

  it('dedupes identical auto memories but preserves user-authored ones', () => {
    const state = normalizeCharacterMemoryState({
      memories: {
        sam: [
          record({ id: 'a', text: 'Sam promised Alex the key.' }),
          record({ id: 'b', text: 'sam promised alex the key. ' }),
          record({ id: 'c', text: 'Sam promised Alex the key.', origin: 'user' }),
        ],
      },
    });
    const deduped = dedupeCharacterMemories(state);
    // Two auto duplicates collapse to one; the user copy survives (different origin key).
    expect(deduped.memories['sam']).toHaveLength(2);
    expect(deduped.memories['sam']?.some((memory) => memory.origin === 'user')).toBe(true);
  });

  it('derives lowercase keywords without stop words', () => {
    const keywords = memoryKeywords('The boat key was hidden under the mat');
    expect(keywords).toContain('boat');
    expect(keywords).toContain('hidden');
    expect(keywords).not.toContain('the');
    expect(keywords.every((word) => word === word.toLocaleLowerCase())).toBe(true);
  });
});
