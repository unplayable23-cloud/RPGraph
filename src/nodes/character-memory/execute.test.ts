import { describe, expect, it } from 'vitest';
import type { MessageRecord, WorkflowNode } from '../../types';
import { normalizeRpStorybook, rpStorybookJsonText } from '../../nodes/rp-storybook/model';
import type { ExecuteContext } from '../types';
import { executeCharacterMemoryNode } from './execute';
import { normalizeCharacterMemoryState } from '../../lorebook/characterMemory';

function historyMessage(id: number, role: 'user' | 'output', text: string, options: Partial<MessageRecord> = {}): MessageRecord {
  return { id, role, originalText: text, ...options } as MessageRecord;
}

function testContext(overrides: Partial<ExecuteContext> = {}): ExecuteContext {
  return {
    phase: 'response',
    nodes: [],
    edges: [],
    originalInput: 'Player: hello',
    visibleInput: 'Player: hello',
    lastRpOutput: '',
    inputImages: [],
    phoneMessage: false,
    promptSlot: 0,
    originalHistory: '',
    translatedHistory: '',
    historyMessages: [],
    recentTurns: [],
    llm: {} as ExecuteContext['llm'],
    textMetrics: { bytesPerToken: 4, measure: (text: string) => ({ tokens: Math.ceil(text.length / 4) }) } as unknown as ExecuteContext['textMetrics'],
    settingsValues: {},
    settingsValueDefinitions: [],
    promptActionSettings: {},
    rpDateTimeFormat: 'eu',
    rpWeekdayLanguage: 'system',
    referenceImages: { enabled: false, turnLookback: 0, maxImages: 0 },
    retryFormatErrorsEnabled: true,
    runScratch: new Map(),
    executeInput: async () => '',
    updateHistoryMessageTimes: () => {},
    updateRuntimeData: () => {},
    updateEventEntities: () => {},
    updateRuntimePortValue: () => {},
    setWorkflowVariables: () => {},
    reportWarning: () => {},
    reportFormatResult: () => {},
    blockPostOutput: () => { throw new Error('blocked'); },
    ...overrides,
  } as unknown as ExecuteContext;
}

function characterMemoryNode(overrides: Partial<WorkflowNode['data']> = {}): WorkflowNode {
  return {
    id: 'character-memory-node',
    type: 'workflow',
    position: { x: 0, y: 0 },
    data: {
      nodeType: 'character-memory',
      label: 'Character Memory',
      description: 'Per-character memories',
      preview: 'No memories stored yet',
      ...overrides,
    },
  } as WorkflowNode;
}

/** Storybook-source node with a character, so storyCharactersFromNodes finds it. */
function storybookNode(): WorkflowNode {
  return {
    id: 'storybook-node',
    type: 'workflow',
    position: { x: 0, y: 0 },
    data: {
      nodeType: 'rp-storybook',
      label: 'Storybook',
      description: 'Story source',
      storybookJson: rpStorybookJsonText(
        normalizeRpStorybook({ characters: [{ id: 'sam', name: 'Sam' }] }),
      ),
    },
  } as WorkflowNode;
}

describe('character memory node', () => {
  it('injects relevant memories per character in the response phase', async () => {
    const node = characterMemoryNode({
      characterMemoryState: normalizeCharacterMemoryState({
        memories: {
          'storybook-node:character:sam': [
            {
              id: 'sam-1',
              characterId: 'storybook-node:character:sam',
              characterName: 'Sam',
              text: 'Sam promised to return the boat key to the harbor master.',
              createdAt: '2026-10-17T01:00:00.000Z',
              sourceMessageId: 4,
              origin: 'auto',
            },
          ],
        },
      }),
    });
    const patches: Array<[string, Record<string, unknown>]> = [];
    const context = testContext({
      nodes: [storybookNode()],
      originalInput: 'Where is the boat key?',
      visibleInput: 'Where is the boat key?',
      updateRuntimeData: (nodeId: string, patch: Record<string, unknown>) => { patches.push([nodeId, patch]); },
    });
    const output = await executeCharacterMemoryNode(node, context);
    expect(output).toContain('[Character Memory] — Sam');
    expect(output).toContain('boat key');
    expect(output).not.toContain('[Story Memory]');
    const statusPatch = patches.find(([, patch]) => patch.characterMemoryStatus !== undefined);
    expect(statusPatch?.[1].characterMemoryStatus).toContain('1 of 1 memories relevant');
  });

  it('injects nothing when no memories are relevant', async () => {
    const node = characterMemoryNode({
      characterMemoryState: normalizeCharacterMemoryState({
        memories: {
          'storybook-node:character:sam': [
            {
              id: 'sam-1',
              characterId: 'storybook-node:character:sam',
              characterName: 'Sam',
              text: 'Sam dislikes coffee and keeps a goat named Pip.',
              createdAt: '2026-10-17T01:00:00.000Z',
              sourceMessageId: 4,
              origin: 'auto',
            },
          ],
        },
      }),
    });
    const context = testContext({ nodes: [storybookNode()] });
    const output = await executeCharacterMemoryNode(node, context);
    expect(output).toBe('');
  });

  it('extracts new memories in the post-output phase without crossing characters', async () => {
    const prompts: string[] = [];
    const node = characterMemoryNode({ connectionId: 'conn-1', characterMemoryInterval: 2 });
    const historyMessages = [
      historyMessage(1, 'user', 'Sam gave Alex the harbor charts.'),
      historyMessage(2, 'output', 'Alex thanked Sam warmly.', { speakerName: 'Alex', turnNumber: 1 }),
    ];
    const patches: Array<[string, Record<string, unknown>]> = [];
    const context = testContext({
      phase: 'prepare-next-turn',
      nodes: [node, storybookNode()],
      historyMessages,
      llm: {
        complete: async (request: { prompt: string }) => {
          prompts.push(request.prompt);
          return { text: 'Sam gave Alex the harbor charts.' } as never;
        },
      } as unknown as ExecuteContext['llm'],
      updateRuntimeData: (nodeId: string, patch: Record<string, unknown>) => { patches.push([nodeId, patch]); },
    });
    const output = await executeCharacterMemoryNode(node, context);
    expect(output).toBe('');
    expect(prompts).toHaveLength(1);
    // The prompt targets the scene character Sam only.
    expect(prompts[0]).toContain('Sam');
    const statePatch = patches.find(([, patch]) => patch.characterMemoryState !== undefined);
    expect(statePatch).toBeDefined();
    const state = normalizeCharacterMemoryState(statePatch?.[1].characterMemoryState);
    // Only the parsed line (NO_NEW_MEMORIES yields nothing) is stored.
    expect(state.memories['storybook-node:character:sam']).toHaveLength(1);
    expect(state.memories['storybook-node:character:sam']?.[0].text).toBe('Sam gave Alex the harbor charts.');
    expect(state.memories['storybook-node:character:sam']?.[0].origin).toBe('auto');
  });
});
