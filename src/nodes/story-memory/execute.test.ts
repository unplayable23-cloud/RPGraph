import { describe, expect, it } from 'vitest';
import type { MessageRecord, WorkflowNode } from '../../types';
import type { ExecuteContext } from '../types';
import { executeStoryMemoryNode, storyMemoryInterval, storyMemoryPromptText } from './execute';
import { defaultStoryMemoryState, normalizeStoryMemoryState } from '../../lorebook/storyMemory';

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

function storyMemoryNode(overrides: Partial<WorkflowNode['data']> = {}): WorkflowNode {
  return {
    id: 'story-memory-node',
    type: 'workflow',
    position: { x: 0, y: 0 },
    data: {
      nodeType: 'story-memory',
      label: 'Story Memory',
      description: 'Durable story summary',
      preview: 'No story memory yet',
      ...overrides,
    },
  } as WorkflowNode;
}

describe('story memory node', () => {
  it('emits the labeled summary in the response phase', async () => {
    const node = storyMemoryNode({
      storyMemoryState: { ...defaultStoryMemoryState, summaryText: 'Sam and Alex met at the harbor.' },
    });
    const output = await executeStoryMemoryNode(node, testContext());
    expect(output).toBe('[Story Memory]\nSam and Alex met at the harbor.');
  });

  it('emits empty output when no summary exists yet', async () => {
    const node = storyMemoryNode();
    const output = await executeStoryMemoryNode(node, testContext());
    expect(output).toBe('');
  });

  it('raw-summary handle bypasses the label', async () => {
    const node = storyMemoryNode({
      storyMemoryState: { ...defaultStoryMemoryState, summaryText: 'raw text' },
    });
    const output = await executeStoryMemoryNode(node, testContext({ sourceHandle: 'raw-summary' }));
    expect(output).toBe('raw text');
  });

  it('folds pending messages into the summary in the post-output phase', async () => {
    const completed: string[] = [];
    const node = storyMemoryNode({ connectionId: 'conn-1', storyMemoryInterval: 2 });
    const historyMessages = [
      historyMessage(1, 'user', 'We arrived at the island.'),
      historyMessage(2, 'output', 'The harbor master greeted you.', { speakerName: 'Sam', turnNumber: 1 }),
    ];
    const context = testContext({
      phase: 'prepare-next-turn',
      historyMessages,
      llm: {
        complete: async (request: { prompt: string }) => {
          completed.push(request.prompt);
          return { text: 'Sam and Alex arrived at the island; the harbor master greeted them.' } as never;
        },
      } as unknown as ExecuteContext['llm'],
    });
    const output = await executeStoryMemoryNode(node, context);
    void output;
    expect(completed).toHaveLength(1);
    expect(completed[0]).toContain('We arrived at the island.');
    expect(completed[0]).toContain('harbor master');
    const runtimePatch = (context.updateRuntimeData as unknown as (nodeId: string, patch: Record<string, unknown>) => void);
    // The update happened through updateRuntimeData — verify via a capturing context instead:
    const patches: Array<[string, Record<string, unknown>]> = [];
    const captureContext = testContext({
      phase: 'prepare-next-turn',
      historyMessages,
      llm: {
        complete: async () => ({ text: 'Sam and Alex arrived at the island.' } as never),
      } as unknown as ExecuteContext['llm'],
      updateRuntimeData: (nodeId: string, patch: Record<string, unknown>) => { patches.push([nodeId, patch]); },
    });
    await executeStoryMemoryNode(node, captureContext);
    const statePatch = patches.find(([, patch]) => patch.storyMemoryState !== undefined);
    expect(statePatch).toBeDefined();
    const nextState = normalizeStoryMemoryState(statePatch?.[1].storyMemoryState);
    expect(nextState.summaryText).toBe('Sam and Alex arrived at the island.');
    expect(nextState.lastCoveredMessageId).toBe(2);
    void runtimePatch;
  });

  it('never auto-updates in manual mode', async () => {
    const completed: string[] = [];
    const node = storyMemoryNode({
      connectionId: 'conn-1',
      storyMemoryState: { ...defaultStoryMemoryState, summaryText: 'User wrote this.', updateMode: 'manual' },
    });
    const context = testContext({
      phase: 'prepare-next-turn',
      historyMessages: [historyMessage(1, 'user', 'new message one'), historyMessage(2, 'user', 'new message two')],
      llm: {
        complete: async (request: { prompt: string }) => { completed.push(request.prompt); return { text: 'x' } as never; },
      } as unknown as ExecuteContext['llm'],
    });
    const output = await executeStoryMemoryNode(node, context);
    expect(completed).toHaveLength(0);
    expect(output).toBe('[Story Memory]\nUser wrote this.');
  });

  it('clamps the interval to a positive bounded number', () => {
    expect(storyMemoryInterval(undefined)).toBe(10);
    expect(storyMemoryInterval(0)).toBe(10);
    expect(storyMemoryInterval(-5)).toBe(10);
    expect(storyMemoryInterval(7.6)).toBe(7);
    expect(storyMemoryInterval(999)).toBe(200);
  });

  it('uses the custom prompt template when set', () => {
    const node = storyMemoryNode({
      storyMemoryPrompt: { mode: 'custom', customText: 'Custom template <existing_summary> and <new_events>.' },
    });
    expect(storyMemoryPromptText(node)).toContain('Custom template');
    expect(storyMemoryPromptText(storyMemoryNode())).toContain('durable story memory');
  });
});
