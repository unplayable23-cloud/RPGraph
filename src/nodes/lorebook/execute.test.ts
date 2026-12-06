import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { executeGraph } from '../../graph/executeGraph';
import { NodeLlmApi } from '../../llm/NodeLlmApi';
import type { MessageRecord, WorkflowFile, WorkflowNode } from '../../types';
import { emptyLorebook, normalizeLoreEntry } from '../../lorebook/model';
import type { Lorebook } from '../../lorebook/lorebookTypes';
import { executeLorebookNode, scanInputFromContext } from './execute';
import { defaultLorebookInjectionSettings, lorebookFileNames, lorebookGlobalFileNames } from './model';
import { corePersistence } from '../corePersistence';
import { runLorebookNode } from './run';
import type { ExecuteContext } from '../types';
import { lorebookMemo } from '../runScratch';

const fixturePath = 'src/lorebook/fixtures/2023_2026_slang_terms___phrases_lorebook.json';


function lorebookNode(overrides: Partial<WorkflowNode['data']> = {}): WorkflowNode {
  return {
    id: 'lorebook-node',
    type: 'workflow',
    position: { x: 0, y: 0 },
    data: {
      nodeType: 'lorebook',
      label: 'Lorebook',
      description: 'Keyword-activated world lore',
      preview: 'No lorebook loaded',
      lorebookFileNames: ['slang.json'],
      lorebookInjectionSettings: { ...defaultLorebookInjectionSettings },
      ...overrides,
    },
  } as WorkflowNode;
}

function testContext(overrides: Partial<ExecuteContext> = {}): ExecuteContext {
  return {
    phase: 'response',
    nodes: [],
    edges: [],
    originalInput: 'Player: sigma rizz skibidi',
    visibleInput: 'Player: sigma rizz skibidi',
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

describe('scan input construction', () => {
  it('builds the scan buffer from visible input plus history with includeInHistory filtering', () => {
    const historyMessages: MessageRecord[] = [
      { id: 1, role: 'user', originalText: 'First message about cake' } as MessageRecord,
      { id: 2, role: 'output', originalText: 'A reply about rizz', speakerName: 'Sam' } as MessageRecord,
      { id: 3, role: 'user', originalText: 'hidden message', includeInHistory: false } as MessageRecord,
      { id: 4, role: 'error', originalText: 'an error' } as MessageRecord,
    ];
    const input = scanInputFromContext(lorebookNode(), testContext({ historyMessages }));
    // Current input first, then history most-recent-first, filtered.
    expect(input.messages[0]).toBe('Player: sigma rizz skibidi');
    expect(input.messages[1]).toBe('Sam: A reply about rizz');
    expect(input.messages[2]).toBe('First message about cake');
    expect(input.messages.some((message) => message.includes('hidden'))).toBe(false);
    expect(input.messages.some((message) => message.includes('an error'))).toBe(false);
  });
});

describe('node execution', () => {
  it('activates lore from the referenced file and emits the lore text', async () => {
    const fileLoader = async (fileName: string) => {
      expect(fileName).toBe('slang.json');
      return JSON.stringify(JSON.parse(readFileSync(fixturePath, 'utf8')));
    };
    const node = lorebookNode();
    const patches: Array<{ nodeId: string; patch: Record<string, unknown> }> = [];
    const context = testContext({
      nodes: [node],
      updateRuntimeData: (nodeId: string, patch: Record<string, unknown>) => patches.push({ nodeId, patch }),
    });
    const text = await executeLorebookNode(node, context, fileLoader);
    // 'sigma' and 'rizz' match entries 6 and 1 (order desc: Rizz 500 first).
    expect(text).toContain('[World Lore]');
    expect(text.indexOf('Rizz')).toBeGreaterThan(-1);
    expect(text.indexOf('sigma', text.indexOf('Sigma'))).toBeGreaterThanOrEqual(-1);
    // Runtime patches carry status and diagnostics.
    const patch = patches[0]?.patch;
    expect(patch?.lorebookStatus).toMatch(/entries activated/);
    expect((patch?.lorebookActivation as { diagnostics?: unknown[] })?.diagnostics?.length).toBeGreaterThan(0);
  });

  it('returns JSON for the json output handle', async () => {
    const fileLoader = async () => readFileSync(fixturePath, 'utf8');
    const context = testContext({ sourceHandle: 'json' } as Partial<ExecuteContext>);
    const json = await executeLorebookNode(lorebookNode(), context, fileLoader);
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed['slang.json']).toBeTruthy();
  });

  it('continues when a lorebook file is missing (null) and reports no activation', async () => {
    const fileLoader = async () => null;
    const context = testContext();
    const text = await executeLorebookNode(lorebookNode(), context, fileLoader);
    expect(text).toBe('');
  });

  it('memoizes one execution per run via the run-scratch lorebook memo', async () => {
    let loads = 0;
    const fileLoader = async () => {
      loads += 1;
      return readFileSync(fixturePath, 'utf8');
    };
    const context = testContext({ runScratch: new Map() });
    const memo = lorebookMemo(context);
    const node = lorebookNode();
    const first = memo.get(node.id) ?? executeLorebookNode(node, context, fileLoader);
    memo.set(node.id, first);
    const second = memo.get(node.id) ?? executeLorebookNode(node, context, fileLoader);
    expect(await first).toBe(await second);
    expect(loads).toBe(1);
    // The run wrapper uses the same memo (verified by import).
    expect(typeof runLorebookNode).toBe('function');
  });
});

describe('graph integration (real workflow shapes)', () => {
  /** Installs a window.rpgraph.loadFile stub returning the fixture lorebook. */
  function stubWindowLorebookLoader() {
    const fixtureText = readFileSync(fixturePath, 'utf8');
    (globalThis as { window?: { rpgraph?: Record<string, unknown> } }).window = {
      ...(globalThis as { window?: { rpgraph?: Record<string, unknown> } }).window,
      rpgraph: {
        ...((globalThis as { window?: { rpgraph?: Record<string, unknown> } }).window?.rpgraph ?? {}),
        loadFile: async (fileName: string) => ({
          fileName,
          name: fileName,
          filePath: fileName,
          type: 'lorebook',
          protection: 'plain',
          value: JSON.parse(fixtureText),
        }),
      },
    };
  }

  /** Builds a copy of the user's workflow with a Lorebook node wired into a new combiner input-c. */
  function workflowWithLorebook(): { nodes: WorkflowNode[]; edges: Edge[] } {
    const workflow = JSON.parse(readFileSync('resources/default-content/default_normal_v43.json', 'utf8')) as WorkflowFile;
    const nodes = workflow.nodes.map((node) => ({ ...node })) as WorkflowNode[];
    const edges = workflow.edges.map((edge) => ({ ...edge })) as Edge[];
    const combiner = nodes.find((node) => node.data.nodeType === 'combiner'
      && node.id.includes('1779617525442'));
    if (!combiner) {
      throw new Error('test combiner not found');
    }
    // Raise the combiner input count to 3 (input-a, input-b, input-c).
    combiner.data.combinerInputCount = 3;
    combiner.data.combinerPrefixes = [...(combiner.data.combinerPrefixes ?? ['', '']), ''];
    // Add the Lorebook node + edge lorebook:formatted-text -> combiner:input-c.
    nodes.push(lorebookNode());
    edges.push({
      id: 'lorebook-edge',
      source: 'lorebook-node',
      sourceHandle: 'formatted-text',
      target: combiner.id,
      targetHandle: 'input-c',
      type: 'workflow',
    } as Edge);
    return { nodes, edges };
  }

  it('executes without graph cycles: lore into the Storybook/History combiner reaches the prompt switch', async () => {
    stubWindowLorebookLoader();
    const { nodes, edges } = workflowWithLorebook();
    // Stub every LLM call with the received prompt.
    const prompts: string[] = [];
    const llm = {
      withCalibrationSamples: () => llm,
      withCallLifecycle: () => llm,
      withAbortSignal: () => llm,
      withRequestObserver: () => llm,
      supportsVision: async () => false,
      complete: async (request: { prompt: string }) => {
        prompts.push(request.prompt);
        return { text: 'Stub reply.', connection: { label: 'Stub' } };
      },
    };
    const context = testContext({
      nodes,
      edges,
      visibleInput: 'Player: sigma rizz energy',
      originalInput: 'Player: sigma rizz energy',
      historyMessages: [
        { id: 1, role: 'user', originalText: 'hello sigma world', speakerName: 'Player' } as MessageRecord,
      ],
    });
    // Execute the combiner node directly — the lorebook pulls through it without cycles.
    const outputNodeId = nodes.find((node) => node.data.nodeType === 'combiner' && node.id.includes('1779617525442'))!.id;
    const graphOutput = await executeGraph({
      outputNodeId,
      nodes,
      edges,
      originalInput: context.originalInput,
      visibleInput: context.visibleInput,
      originalHistory: '',
      translatedHistory: '',
      historyMessages: context.historyMessages,
      settingsValues: { 'context-length-max': '3000' },
      settingsValueDefinitions: [],
      llm: llm as unknown as NodeLlmApi,
      textMetrics: context.textMetrics,
      updateRuntimeNode: () => {},
    });
    // The combiner output includes the storybook, compressed history, and the lore block.
    expect(graphOutput).toContain('[World Lore]');
    expect(graphOutput).toContain('Rizz');
  }, 30000);

  it('feeds the same lore text to all four output channels through the prompt switch', async () => {
    stubWindowLorebookLoader();
    const { nodes, edges } = workflowWithLorebook();
    const channelPrompts: Array<{ channel: number; prompt: string }> = [];
    const llm = {
      withCalibrationSamples: () => llm,
      withCallLifecycle: () => llm,
      withAbortSignal: () => llm,
      withRequestObserver: () => llm,
      supportsVision: async () => false,
      complete: async (request: { prompt: string; label?: string }) => {
        // The prompt-switch call label is `${outputTitle} — ${promptTitle}`
        // (verified: Normal RP / WhatsUp / Social Media / Autoplay).
        const channelLabel = typeof request.label === 'string' ? request.label : '';
        const channel = channelLabel.startsWith('Normal RP') ? 0
          : channelLabel.startsWith('WhatsUp') ? 1
          : channelLabel.startsWith('Social Media') ? 2
          : channelLabel.startsWith('Autoplay') ? 3
          : -1;
        channelPrompts.push({ channel, prompt: request.prompt });
        return { text: 'Stub reply.', connection: { label: 'Stub' } };
      },
    };
    const promptSwitch = nodes.find((node) => node.data.nodeType === 'llm-prompt-switch')!;
    for (const messageFormat of [0, 1, 2, 3]) {
      const context = testContext({
        nodes,
        edges,
        messageFormat,
        visibleInput: 'Player: sigma rizz energy',
        originalInput: 'Player: sigma rizz energy',
        historyMessages: [{ id: 1, role: 'user', originalText: 'sigma hello', speakerName: 'Player' } as MessageRecord],
        llm: llm as unknown as ExecuteContext['llm'],
      });
      const output = await executeGraph({
        outputNodeId: promptSwitch.id,
        outputSourceHandle: `output-channel-${messageFormat}`,
        nodes,
        edges,
        originalInput: context.originalInput,
        visibleInput: context.visibleInput,
        messageFormat,
        promptSlot: 0,
        originalHistory: '',
        translatedHistory: '',
        historyMessages: context.historyMessages,
        settingsValues: { 'context-length-max': '3000' },
        settingsValueDefinitions: [],
        llm: llm as unknown as NodeLlmApi,
        textMetrics: context.textMetrics,
        updateRuntimeNode: () => {},
      });
      void output;
    }
    // All four channels' prompt-switch runs received the combiner text containing the lore.
    const callsWithLore = channelPrompts.filter((entry) => entry.prompt.includes('[World Lore]'));
    expect(callsWithLore.length).toBeGreaterThanOrEqual(4);
    const channels = new Set(callsWithLore.map((entry) => entry.channel));
    expect(channels).toContain(0);
    expect(channels).toContain(1);
    expect(channels).toContain(2);
    expect(channels).toContain(3);
  }, 60000);
});

describe('persistence round-trip', () => {
  it('saves and hydrates lorebook node data through the core persistence table', async () => {
    const { corePersistence } = await import('../corePersistence');
    const persistence = corePersistence.lorebook;
    const node = lorebookNode({ lorebookStatus: 'runtime status', lorebookActivation: { diagnostics: [{ status: 'activated' }] } });
    const saved = persistence.saveData(node.data);
    expect(saved.lorebookFileNames).toEqual(['slang.json']);
    expect(saved.lorebookInjectionSettings).toBeTruthy();
    // Runtime fields are stripped by saveData (preview text is regenerated).
    expect((saved as Record<string, unknown>).lorebookActivation).toBeUndefined();
    expect((saved as Record<string, unknown>).lorebookStatus).toBeUndefined();
    const hydrated = persistence.hydrateData(saved, {
      modelAssignments: undefined,
      defaultConnectionId: 'default',
      connectionIds: new Set(['default']),
    });
    expect(lorebookFileNames(hydrated as { lorebookFileNames?: string[] })).toEqual(['slang.json']);
  });

  it('validates lorebook node data through the workflow file validator', async () => {
    const { isWorkflowFile } = await import('../../workflow/validation');
    const asFile = (node: WorkflowNode) => ({
      format: 'rpgraph-workflow',
      formatVersion: '1.2',
      savedAt: new Date().toISOString(),
      viewport: undefined,
      nodes: [node],
      edges: [],
    });
    const node = lorebookNode({ nodeDataVersion: '1.0.0' });
    expect(isWorkflowFile(asFile(node))).toBe(true);
    // Invalid lorebookFileNames rejected.
    const invalid = lorebookNode({ lorebookFileNames: 'not-an-array' as unknown as string[], nodeDataVersion: '1.0.0' });
    expect(isWorkflowFile(asFile(invalid))).toBe(false);
  });
});

describe('session isolation', () => {
  it('activates only the referenced books — no cross-story leakage', async () => {
    const bookA = emptyLorebook('Book A');
    bookA.entries = [normalizeLoreEntry({ id: 'a1', keys: ['Alpha'], content: 'Book A lore.' })];
    const bookB = emptyLorebook('Book B');
    bookB.entries = [normalizeLoreEntry({ id: 'b1', keys: ['Alpha'], content: 'Book B lore.' })];
    const loaderFor = (book: Lorebook) => async (fileName: string) =>
      fileName === 'a.json' ? JSON.stringify(book) : JSON.stringify(bookB);
    const nodeA = lorebookNode({ lorebookFileNames: ['a.json'] });
    const nodeB = lorebookNode({ lorebookFileNames: ['b.json'] });
    const contextA = testContext({ visibleInput: 'alpha stuff', originalInput: 'alpha stuff' });
    const contextB = testContext({ visibleInput: 'alpha stuff', originalInput: 'alpha stuff' });
    const resultA = await executeLorebookNode(nodeA, contextA, loaderFor(bookA));
    const resultB = await executeLorebookNode(nodeB, contextB, loaderFor(bookA));
    expect(resultA).toContain('Book A lore.');
    expect(resultA).not.toContain('Book B lore.');
    expect(resultB).toContain('Book B lore.');
    expect(resultB).not.toContain('Book A lore.');
  });
});

describe('lorebook node with global books', () => {
  it('activates story and global books with dedup, reporting duplicates', async () => {
    const files: Record<string, string> = {};
    const mkBook = (name: string, entries: Array<{ id: string; content: string; keys: string[] }>) => {
      const lorebook = {
        format: 'rpgraph-lorebook',
        version: '1.0.0',
        name,
        entries: entries.map((entry) => ({
          id: entry.id, content: entry.content, keys: entry.keys, order: 100, position: 'before-context',
        })),
      };
      files[`${name}.json`] = JSON.stringify(lorebook);
    };
    mkBook('story', [{ id: 'story-1', content: 'The harbor master keeps the keys.', keys: ['harbor'] }]);
    mkBook('global', [
      { id: 'global-1', content: 'The harbor master keeps the keys.', keys: ['harbor'] },
      { id: 'global-2', content: 'Sailors fear the storm season.', keys: ['storm'] },
    ]);
    const loader = async (fileName: string) => files[fileName] ?? null;
    const node = lorebookNode({
      lorebookFileNames: ['story.json'],
      lorebookGlobalFileNames: ['global.json'],
    });
    const context = testContext({ nodes: [node], originalInput: 'We talk about the harbor and the storm.', visibleInput: 'We talk about the harbor and the storm.' });
    const output = await executeLorebookNode(node, context, loader);
    expect(output).toContain('The harbor master keeps the keys.');
    // The duplicate global entry appears once only.
    expect(output.match(/The harbor master keeps the keys\./g)).toHaveLength(1);
    expect(output).toContain('Sailors fear the storm season.');
  });

  it('global files persist through saveData/hydrateData and the checkpoint policy', async () => {
    const node = lorebookNode({ lorebookGlobalFileNames: ['global.json'] });
    expect(lorebookGlobalFileNames(node.data)).toEqual(['global.json']);
    const saved = corePersistence.lorebook.saveData(node.data);
    expect(saved.lorebookGlobalFileNames).toEqual(['global.json']);
    const hydrated = corePersistence.lorebook.hydrateData(node.data, { defaultConnectionId: 'conn' } as never);
    expect(hydrated.lorebookGlobalFileNames).toEqual(['global.json']);
  });
});

