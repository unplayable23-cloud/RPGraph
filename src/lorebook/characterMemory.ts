export const characterMemoryFormat = 'rpgraph-character-memory';
export const characterMemoryVersion = '1.0.0';

export type CharacterMemoryRecord = {
  /** Stable id (uuid-ish). */
  id: string;
  /** Storybook character id this memory belongs to. */
  characterId: string;
  /** Character name at capture time (renames keep the id association). */
  characterName: string;
  /** The memory text (one concise fact/event/belief). */
  text: string;
  /** ISO timestamp of creation. */
  createdAt: string;
  /** Last message id covered when this memory was captured. */
  sourceMessageId: number;
  /** 'user' = user-authored/edited (protected from auto-consolidation), 'auto' = extracted. */
  origin: 'user' | 'auto';
  /** Simple relevance keywords for retrieval (lowercase, derived from the text). */
  keywords: string[];
};

export type CharacterMemoryState = {
  /** Memories per Storybook character id. */
  memories: Record<string, CharacterMemoryRecord[]>;
};

export const defaultCharacterMemoryState: CharacterMemoryState = { memories: {} };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeCharacterMemoryRecord(value: unknown): CharacterMemoryRecord {
  const record = isRecord(value) ? value : {};
  const keywords = Array.isArray(record.keywords)
    ? record.keywords.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const text = typeof record.text === 'string' ? record.text : '';
  return {
    id: typeof record.id === 'string' && record.id ? record.id : `memory-${Math.random().toString(36).slice(2, 10)}`,
    characterId: typeof record.characterId === 'string' ? record.characterId : '',
    characterName: typeof record.characterName === 'string' ? record.characterName : '',
    text,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : '',
    sourceMessageId: typeof record.sourceMessageId === 'number' ? record.sourceMessageId : 0,
    origin: record.origin === 'user' ? 'user' : 'auto',
    keywords: keywords.length > 0 || !text ? keywords : memoryKeywords(text),
  };
}

export function normalizeCharacterMemoryState(value: unknown): CharacterMemoryState {
  const record = isRecord(value) ? value : {};
  const memories: Record<string, CharacterMemoryRecord[]> = {};
  if (isRecord(record.memories)) {
    for (const [characterId, list] of Object.entries(record.memories)) {
      if (Array.isArray(list)) {
        memories[characterId] = list.map((entry) => normalizeCharacterMemoryRecord(entry));
      }
    }
  }
  return { memories };
}

const stopWords = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'is', 'was', 'are', 'were',
  'be', 'been', 'has', 'had', 'have', 'do', 'does', 'did', 'will', 'would', 'can', 'could', 'she',
  'he', 'they', 'it', 'her', 'his', 'their', 'its', 'that', 'this', 'with', 'for', 'as', 'by',
]);

/** Derives lowercase retrieval keywords from a memory text. */
export function memoryKeywords(text: string): string[] {
  return [...new Set(
    text.toLocaleLowerCase()
      .split(/[^a-z0-9']+/)
      .filter((word) => word.length >= 3 && !stopWords.has(word)),
  )].slice(0, 24);
}

/** Keyword-overlap retrieval score between a memory and the scan text. */
export function memoryRelevance(memory: CharacterMemoryRecord, scanText: string): number {
  if (memory.keywords.length === 0) {
    return 0;
  }
  const lower = scanText.toLocaleLowerCase();
  let hits = 0;
  for (const keyword of memory.keywords) {
    if (lower.includes(keyword)) {
      hits += 1;
    }
  }
  return hits / memory.keywords.length;
}

export type MemoryRetrievalOptions = {
  /** Memories with relevance above this pass. */
  minRelevance?: number;
  /** Maximum memories returned per character. */
  limitPerCharacter?: number;
};

/**
 * Retrieves relevant memories for the given characters. Only each character's
 * OWN memories are retrieved — one character's private memory is never
 * injected into another character's context.
 */
export function retrieveCharacterMemories(
  state: CharacterMemoryState,
  characters: Array<{ id: string; name: string }>,
  scanText: string,
  options: MemoryRetrievalOptions = {},
): Record<string, CharacterMemoryRecord[]> {
  const minRelevance = options.minRelevance ?? 0.15;
  const limitPerCharacter = options.limitPerCharacter ?? 8;
  const result: Record<string, CharacterMemoryRecord[]> = {};
  for (const character of characters) {
    const memories = state.memories[character.id] ?? [];
    const scored = memories
      .map((memory) => ({ memory, score: memoryRelevance(memory, scanText) }))
      .filter((entry) => entry.score >= minRelevance)
      .sort((left, right) => right.score - left.score || right.memory.createdAt.localeCompare(left.memory.createdAt))
      .slice(0, limitPerCharacter)
      .map((entry) => entry.memory);
    if (scored.length > 0) {
      result[character.id] = scored;
    }
  }
  return result;
}

/** Default extraction prompt (CharMemory-inspired concept; original wording). */
export const defaultCharacterMemoryPromptText = [
  'You extract character memories from a roleplay scene.',
  'Character: <character_name>',
  '',
  'Known memories for this character (do not repeat them):',
  '<existing_memories>',
  '',
  'Recent scene (oldest first):',
  '<scene_text>',
  '',
  'Extract ONLY new long-term facts about <character_name> that they would remember weeks later:',
  'personal experiences, witnessed events, learned information, beliefs, promises made or received, relationship changes, significant possessions or injuries.',
  'Rules:',
  '- Write one memory per line, as a single concise sentence in third person.',
  '- Only memories the character PERSONALLY experienced, witnessed, or was told in the scene.',
  '- Never invent facts. If nothing new, output exactly NO_NEW_MEMORIES.',
  '- Do not extract: scene descriptions, other characters\' private actions the character did not witness, temporary states, or story narration the character did not hear.',
].join('\n');

export function buildCharacterMemoryPrompt(options: {
  characterName: string;
  existingMemories: string;
  sceneText: string;
  promptText?: string;
}): string {
  const template = options.promptText?.trim() || defaultCharacterMemoryPromptText;
  return template
    .replace(/<character_name>/g, options.characterName)
    .replace('<existing_memories>', options.existingMemories.trim() || '(none yet)')
    .replace('<scene_text>', options.sceneText.trim() || '(none)');
}

/** Parses the extraction response into memory texts; NO_NEW_MEMORIES yields none. */
export function parseCharacterMemoryResponse(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned || /^NO_NEW_MEMORIES$/i.test(cleaned)) {
    return [];
  }
  return cleaned
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*\s]+/, '').trim())
    .filter((line) => line.length > 0 && line.length <= 400)
    .slice(0, 12);
}

/** Applies a rename: keeps character-id association, updates display names. */
export function renameCharacterInMemories(
  state: CharacterMemoryState,
  characterId: string,
  newName: string,
): CharacterMemoryState {
  const memories = state.memories[characterId]?.map((memory) => ({ ...memory, characterName: newName }));
  if (!memories) {
    return state;
  }
  return { memories: { ...state.memories, [characterId]: memories } };
}

/** Removes one character's memories entirely (character deleted). */
export function removeCharacterMemories(state: CharacterMemoryState, characterId: string): CharacterMemoryState {
  if (!(characterId in state.memories)) {
    return state;
  }
  const memories = { ...state.memories };
  delete memories[characterId];
  return { memories };
}

/** Deduplicates near-identical auto memories (same character, same normalized text). */
export function dedupeCharacterMemories(state: CharacterMemoryState): CharacterMemoryState {
  const memories: Record<string, CharacterMemoryRecord[]> = {};
  for (const [characterId, list] of Object.entries(state.memories)) {
    const seen = new Set<string>();
    memories[characterId] = list.filter((memory) => {
      const key = `${memory.origin}:${memory.text.trim().toLocaleLowerCase()}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }
  return { memories };
}
