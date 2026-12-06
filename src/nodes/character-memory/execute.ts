import type { WorkflowNode } from '../../types';
import { storyCharactersFromNodes } from '../../storybook/runtime';
import type { ExecuteContext } from '../types';
import {
  buildCharacterMemoryPrompt,
  memoryKeywords,
  normalizeCharacterMemoryState,
  parseCharacterMemoryResponse,
  retrieveCharacterMemories,
  type CharacterMemoryRecord,
  type CharacterMemoryState,
} from '../../lorebook/characterMemory';
import { formatAllCharactersDeviceStateForPrompt } from '../../devices/deviceInventory';
import { characterMemoryMemo } from '../runScratch';

export const defaultCharacterMemoryInterval = 20;
export const characterMemorySectionLabel = '[Character Memory]';

export function characterMemoryInterval(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(200, Math.floor(value))
    : defaultCharacterMemoryInterval;
}

type SceneCharacter = { id: string; name: string };

/**
 * Executes the Character Memory node.
 * - `formatted-text` output: relevant memories for the present characters,
 *   grouped per character, injected as labeled text. Each character's memories
 *   stay strictly within that character's section; no cross-character leakage.
 * - In the post-output phase with enough new messages, the node extracts new
 *   memories per Storybook character from the pending window (one focused LLM
 *   call per character, capped).
 * No required inputs: cannot form a graph cycle.
 */
export async function executeCharacterMemoryNode(node: WorkflowNode, context: ExecuteContext): Promise<string> {
  const state = normalizeCharacterMemoryState(node.data.characterMemoryState);
  const interval = characterMemoryInterval(node.data.characterMemoryInterval);
  const characters = sceneCharacters(context);

  if (context.phase === 'prepare-next-turn') {
    const pending = pendingSceneMessages(context);
    if (characters.length > 0 && pending.length >= interval && node.data.connectionId) {
      const sceneText = pending.map(formatSceneMessage).join('\n\n');
      const extracted: CharacterMemoryState['memories'] = { ...state.memories };
      const extractionNotes: string[] = [];
      for (const character of characters) {
        const existing = extracted[character.id] ?? [];
        const completion = await context.llm.complete({
          connectionId: node.data.connectionId,
          nodeId: node.id,
          label: `Character Memory: ${character.name}`,
          prompt: buildCharacterMemoryPrompt({
            characterName: character.name,
            existingMemories: existing.map((memory) => memory.text).join('\n'),
            sceneText,
          }),
          fastTask: true,
        });
        const texts = parseCharacterMemoryResponse(completion.text);
        if (texts.length > 0) {
          extracted[character.id] = [
            ...existing,
            ...texts.map((text): CharacterMemoryRecord => ({
              id: `memory-${Math.random().toString(36).slice(2, 10)}`,
              characterId: character.id,
              characterName: character.name,
              text,
              createdAt: new Date().toISOString(),
              sourceMessageId: Math.max(...pending.map((message) => message.id), 0),
              origin: 'auto',
              keywords: memoryKeywords(text),
            })),
          ];
          extractionNotes.push(`${character.name}: ${texts.length}`);
        }
      }
      context.updateRuntimeData(node.id, {
        characterMemoryState: { memories: extracted },
        characterMemoryStatus: extractionNotes.length > 0
          ? `Extracted memories — ${extractionNotes.join(', ')}`
          : 'No new memories extracted',
      });
    }
    return '';
  }

  // Response phase: retrieve relevant memories for present characters.
  const scanText = [context.visibleInput, ...recentHistoryText(context)].join('\n');
  const retrieved = retrieveCharacterMemories(state, characters, scanText);
  const sections: string[] = [];
  for (const character of characters) {
    const memories = retrieved[character.id];
    if (!memories || memories.length === 0) {
      continue;
    }
    sections.push([
      `${characterMemorySectionLabel} — ${character.name}`,
      ...memories.map((memory) => `- ${memory.text}`),
    ].join('\n'));
  }
  const deviceStateBlock = formatAllCharactersDeviceStateForPrompt(context.devicesByCharacter, characters);
  if (deviceStateBlock) {
    sections.push(deviceStateBlock);
  }
  const totalMemories = Object.values(state.memories).reduce((acc, list) => acc + list.length, 0);
  context.updateRuntimeData(node.id, {
    preview: sections.length > 0 ? `${Object.values(retrieved).flat().length} relevant memories` : 'No relevant memories',
    fullText: sections.join('\n\n'),
    characterMemoryStatus: sections.length > 0
      ? `${Object.values(retrieved).flat().length} of ${totalMemories} memories relevant this turn`
      : totalMemories === 0 ? 'No memories stored yet' : `${totalMemories} memories stored; none relevant this turn`,
  });
  return sections.join('\n\n');
}

function sceneCharacters(context: ExecuteContext): SceneCharacter[] {
  return storyCharactersFromNodes(context.nodes)
    .filter((character) => character.kind === 'character')
    .map((character) => ({ id: character.id, name: character.name || character.label }));
}

function pendingSceneMessages(context: ExecuteContext) {
  const state = normalizeCharacterMemoryState(context.nodes
    .find((node) => node.data.nodeType === 'character-memory')?.data.characterMemoryState);
  void state;
  // The pending window: the most recent `interval` eligible messages.
  return eligible(context).slice(-characterMemoryInterval(
    context.nodes.find((node) => node.data.nodeType === 'character-memory')?.data.characterMemoryInterval));
}

function eligible(context: ExecuteContext) {
  return context.historyMessages.filter((message) =>
    message.includeInHistory !== false && (message.role === 'user' || message.role === 'output'));
}

function formatSceneMessage(message: { speakerName?: string; originalText: string }): string {
  const speaker = message.speakerName?.trim();
  const text = (message.originalText || '').trim();
  return speaker ? `${speaker}: ${text}` : text;
}

function recentHistoryText(context: ExecuteContext): string[] {
  return eligible(context)
    .slice(-10)
    .map((message) => formatSceneMessage(message));
}

/** Memoized run entry. */
export async function runCharacterMemoryNode(node: WorkflowNode, context: ExecuteContext): Promise<string> {
  const memo = characterMemoryMemo(context);
  let promise = memo.get(node.id);
  if (!promise) {
    promise = executeCharacterMemoryNode(node, context);
    memo.set(node.id, promise);
  }
  return promise;
}
