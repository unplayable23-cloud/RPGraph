import { describe, expect, it, vi } from 'vitest';
import { executeLlmPromptSwitchNode } from '../nodes/llm-prompt-switch/execute';
import { TextMetricsApi } from '../llm/tokenMetrics';
import type { ExecuteContext } from '../nodes/types';
import type { WorkflowNode } from '../types';
import { createNativeBlock, type PromptPreset } from './promptPresets';

function makeSwitchNode(): WorkflowNode {
  return {
    id: 'prompt-switch-1',
    type: 'workflow',
    position: { x: 0, y: 0 },
    data: {
      nodeType: 'llm-prompt-switch',
      label: 'LLM Prompt Switch',
      connectionId: 'conn-1',
      llmPromptSwitchOutputTitles: ['Normal RP', 'WhatsUp'],
      llmPromptSwitchPromptTitlesByOutput: [
        ['Empty', 'RP Prompt Normal', 'RP AutoTurn'],
        ['WhatsUp Normal'],
      ],
      llmPromptSwitchPromptBeforesByOutput: [
        ['', 'WORKFLOW_BEFORE', 'AUTOTURN_BEFORE'],
        ['WHATSUP_BEFORE'],
      ],
      llmPromptSwitchPromptAftersByOutput: [
        ['', 'WORKFLOW_AFTER', 'AUTOTURN_AFTER'],
        ['WHATSUP_AFTER'],
      ],
    },
  } as WorkflowNode;
}

function makePreset(): PromptPreset {
  return {
    id: 'preset-runtime',
    name: 'Runtime Preset',
    blocks: [
      createNativeBlock({
        id: 'b1',
        name: 'System',
        text: 'Player is {{user}}. NPC is {{char}}. Limit: <Response Length>.',
        enabled: true,
      }),
      createNativeBlock({ id: 'b2', name: 'Off', text: 'HIDDEN_BLOCK', enabled: false }),
      createNativeBlock({ id: 'b3', name: 'History', text: '', enabled: true, marker: 'chat-history' }),
      createNativeBlock({ id: 'b4', name: 'After', text: 'PRESET_AFTER_CONTRACT', enabled: true }),
    ],
    samplers: {
      temperature: 0.65,
      topP: 0.88,
      presencePenalty: 0.15,
      frequencyPenalty: 0.05,
      maxResponseTokens: 750,
    },
    updatedAt: '2026-11-21T00:00:00.000Z',
  };
}

function runSwitchCase(params: {
  outputChannel: string;
  promptSlot: string;
  activePromptPreset?: PromptPreset;
}) {
  const node = makeSwitchNode();
  const complete = vi.fn(async () => ({
    text: 'Model response',
    stats: {},
    connection: {
      id: 'conn-1',
      label: 'Conn',
      baseUrl: 'http://localhost',
      apiKey: '',
      model: 'mock',
    },
  }));

  const context: ExecuteContext = {
    phase: 'response',
    nodes: [node],
    edges: [
      { id: 'e1', source: 'in-text', target: node.id, targetHandle: 'text' },
      { id: 'e2', source: 'in-ch', target: node.id, targetHandle: 'output-channel' },
      { id: 'e3', source: 'in-slot', target: node.id, targetHandle: 'prompt-slot' },
    ],
    originalInput: 'Hello',
    visibleInput: 'Hello',
    lastRpOutput: '',
    inputImages: [],
    phoneMessage: false,
    promptSlot: Number(params.promptSlot),
    originalHistory: '',
    translatedHistory: '',
    historyMessages: [],
    recentTurns: [],
    userControlledCharacterId: 'char-player',
    appCharacters: [
      {
        id: 'char-player',
        storybookNodeId: 'sb-1',
        kind: 'character',
        sourceId: 's1',
        name: 'Rendika',
        label: 'Rendika',
        profile: { name: 'Rendika', description: '', personality: '', speechStyle: '', role: '' },
        phoneSettings: {} as never,
        banking: {} as never,
        social: {} as never,
      },
      {
        id: 'char-npc',
        storybookNodeId: 'sb-1',
        kind: 'character',
        sourceId: 's2',
        name: 'Helga',
        label: 'Helga',
        profile: { name: 'Helga', description: '', personality: '', speechStyle: '', role: '' },
        phoneSettings: {} as never,
        banking: {} as never,
        social: {} as never,
      },
    ],
    outputNodeId: 'out-1',
    sourceHandle: `output-${params.outputChannel}`,
    llm: {
      supportsVision: vi.fn(async () => false),
      complete,
    } as never,
    textMetrics: new TextMetricsApi(4),
    settingsValues: { response_length: '500' },
    settingsValueDefinitions: [
      {
        key: 'response_length',
        label: 'Response Length',
        enabled: true,
        valueKind: 'number',
        used: true,
        usedAsNumber: true,
      },
    ],
    promptActionSettings: {},
    activePromptPreset: params.activePromptPreset,
    rpDateTimeFormat: 'eu',
    rpWeekdayLanguage: 'system',
    referenceImages: { enabled: false, turnLookback: 0, maxImages: 0 },
    retryFormatErrorsEnabled: false,
    runScratch: new Map(),
    executeInput: async (sourceId) => {
      if (sourceId === 'in-text') return 'UPSTREAM_CHAT_HISTORY';
      if (sourceId === 'in-ch') return params.outputChannel;
      if (sourceId === 'in-slot') return params.promptSlot;
      return '';
    },
    updateHistoryMessageTimes: vi.fn(),
    updateRuntimeData: vi.fn(),
    updateEventEntities: vi.fn(),
    updateRuntimePortValue: vi.fn(),
    setWorkflowVariables: vi.fn(),
    reportWarning: vi.fn(),
    reportFormatResult: vi.fn(),
    blockPostOutput: (() => {
      throw new Error('blocked');
    }) as never,
  };

  return { node, context, complete };
}

describe('LLM Prompt Switch active preset integration', () => {
  it('applies active preset composition, runtime macros, workflow variables, and sampler overrides on Normal RP slot 1', async () => {
    const { node, context, complete } = runSwitchCase({
      outputChannel: '0',
      promptSlot: '1',
      activePromptPreset: makePreset(),
    });

    await executeLlmPromptSwitchNode(node, context);

    expect(complete).toHaveBeenCalledTimes(1);
    const req = (complete.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(req.prompt).toBe(
      'Player is Rendika. NPC is Helga. Limit: 500.\n\nUPSTREAM_CHAT_HISTORY\n\nPRESET_AFTER_CONTRACT',
    );
    expect(req.prompt).not.toContain('HIDDEN_BLOCK');
    expect(req.prompt).not.toContain('WORKFLOW_BEFORE');
    expect(req.temperature).toBe(0.65);
    expect(req.topP).toBe(0.88);
    expect(req.presencePenalty).toBe(0.15);
    expect(req.frequencyPenalty).toBe(0.05);
    expect(req.maxTokens).toBe(750);
  });

  it('does NOT override channel 0 AutoTurn (slot 2) or channel 1 WhatsUp', async () => {
    const autoTurn = runSwitchCase({
      outputChannel: '0',
      promptSlot: '2',
      activePromptPreset: makePreset(),
    });
    await executeLlmPromptSwitchNode(autoTurn.node, autoTurn.context);
    const autoReq = (autoTurn.complete.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(autoReq.prompt).toBe('AUTOTURN_BEFORE\n\nUPSTREAM_CHAT_HISTORY\n\nAUTOTURN_AFTER');
    expect(autoReq.temperature).toBeUndefined();

    const whatsUp = runSwitchCase({
      outputChannel: '1',
      promptSlot: '0',
      activePromptPreset: makePreset(),
    });
    await executeLlmPromptSwitchNode(whatsUp.node, whatsUp.context);
    const wuReq = (whatsUp.complete.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(wuReq.prompt).toBe('WHATSUP_BEFORE\n\nUPSTREAM_CHAT_HISTORY\n\nWHATSUP_AFTER');
    expect(wuReq.temperature).toBeUndefined();
  });

  it('preserves workflow whatsUpApp JSON and @command/@action protocol when a SillyTavern preset overrides Normal RP', async () => {
    const { node, context, complete } = runSwitchCase({
      outputChannel: '0',
      promptSlot: '1',
      activePromptPreset: makePreset(),
    });
    node.data.llmPromptSwitchPromptAftersByOutput = [
      [
        '',
        [
          'This is the Normal RP prompt.',
          'The example below uses whatsUpApp (WhatsUp).',
          '{"whatsUpApp":[{"from":"@whatsup:A","to":"@whatsup:B","message":"hi"}]}',
          'Commands:',
          '@command: Create_Note',
          'Final reminder: output raw JSON directly.',
          'Roleplay Prose & Dialogue Formatting {{trim}}',
          'WORKFLOW_STYLE_ONLY',
        ].join('\n'),
        'AUTOTURN_AFTER',
      ],
      ['WHATSUP_AFTER'],
    ];

    await executeLlmPromptSwitchNode(node, context);

    const req = (complete.mock.calls as unknown[][])[0][0] as Record<string, unknown>;
    expect(req.prompt).toContain('Player is Rendika.');
    expect(req.prompt).toContain('PRESET_AFTER_CONTRACT');
    expect(req.prompt).toContain('"whatsUpApp"');
    expect(req.prompt).toContain('RPGraph Native Phone & App Protocol');
    expect(req.prompt).not.toContain('WORKFLOW_STYLE_ONLY');
  });
});
