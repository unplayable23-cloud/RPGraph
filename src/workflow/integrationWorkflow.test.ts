import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { builtInWorkflowVariables, resolveWorkflowVariables } from './variables';
import { executeGraph } from '../graph/executeGraph';
import type { NodeLlmApi } from '../llm/NodeLlmApi';
import type { WorkflowNode } from '../types';
import type { Edge } from '@xyflow/react';
import { getRegisteredCoreNode, registerNode } from '../nodes/registry';
import { isWorkflowFile } from './validation';

type ParsedPromptSwitchWorkflow = {
  nodes: Array<{
    data: {
      nodeType: string;
      llmPromptSwitchPromptTitlesByOutput: string[][];
      llmPromptSwitchPromptAftersByOutput: string[][];
      llmPromptSwitchPromptBeforesByOutput: string[][];
      settingsValueEntries?: Array<{ optionKey: string; label: string }>;
    };
  }>;
};

const OUT = 'D:/Games/Silly/WorkFolders/RPGraph-Lorebook-Memory/default_normal_v43_memory_lorebook.json';

void getRegisteredCoreNode;
void registerNode;

describe('integrated workflow copy', () => {
  it('passes the application workflow file validator', () => {
    const parsed = JSON.parse(readFileSync(OUT, 'utf8'));
    const result = isWorkflowFile(parsed);
    expect(result, JSON.stringify(parsed).length > 0 ? 'validator rejected the file' : '').toBe(true);
  });

  it('preserves the four output branches and their prompt-switch edges', () => {
    const wf = JSON.parse(readFileSync(OUT, 'utf8')) as { edges: Array<{ source: string; target: string; targetHandle?: string | null }> };
    const edges = wf.edges;
    const targets = edges.map((edge) => `${edge.target}#${edge.targetHandle ?? ''}`);
    for (const expected of ['rp-output#', 'rp-output#phone-message', 'rp-output#social-media', 'rp-output#autoplay']) {
      expect(targets, `missing ${expected}`).toContain(expected);
    }
    // The four channels come from the prompt switch.
    const psEdges = edges.filter((edge) => edge.source.startsWith('llm-prompt-switch'));
    expect(psEdges.length).toBe(4);
  });

  it('wires lorebook into combiner A input-c and both memories into combiner B input-c/input-d', () => {
    const wf = JSON.parse(readFileSync(OUT, 'utf8')) as { nodes: WorkflowNode[]; edges: Array<{ source: string; sourceHandle?: string | null; target: string; targetHandle?: string | null }> };
    const combA = wf.nodes.find((node) => node.id === 'text-combiner-1779617525442-2')!;
    const combB = wf.nodes.find((node) => node.id === 'combiner-copy-1780172796312-18')!;
    expect(combA.data.combinerInputCount).toBe(3);
    expect(combB.data.combinerInputCount).toBe(4);
    const loreEdge = wf.edges.find((edge) => edge.target === combA.id && edge.targetHandle === 'input-c');
    expect(loreEdge?.sourceHandle).toBe('formatted-text');
    expect(wf.edges.find((edge) => edge.target === combB.id && edge.targetHandle === 'input-c')?.source.startsWith('story-memory')).toBe(true);
    expect(wf.edges.find((edge) => edge.target === combB.id && edge.targetHandle === 'input-d')?.source.startsWith('character-memory')).toBe(true);
  });

  it('contains the complete Visual Storytelling contract in the Normal RP prompt, uninterpreted', () => {
    const wf = JSON.parse(readFileSync(OUT, 'utf8')) as unknown as ParsedPromptSwitchWorkflow;
    const ps = wf.nodes.find((node) => node.data.nodeType === 'llm-prompt-switch')!;
    const titles = ps.data.llmPromptSwitchPromptTitlesByOutput;
    expect(titles[0][1]).toBe('RP Prompt Normal');
    const prompt = ps.data.llmPromptSwitchPromptAftersByOutput[0][1];
    expect(prompt).toContain('<VISUAL_STORYTELLING_CONTRACT>');
    expect(prompt).toContain('</VISUAL_STORYTELLING_CONTRACT>');
    expect(prompt).toContain('include one small story-relevant HTML/CSS composition inside <visuals></visuals>');
    expect(prompt).toContain('No JavaScript, iframe, remote assets, autoplay, Markdown fences, or generic decorative panels.');
    expect(prompt).toContain('Visual Storytelling (HTML) {{trim}}');
    expect(prompt).toContain('<SCENE_HEADER_CONTRACT>');
    expect(prompt).toContain('</SCENE_HEADER_CONTRACT>');
    expect(prompt).toContain('📍 <Location - Specific Setting/Room> | <WeatherEmoji> <Weather>, <Temp °C>');
    expect(prompt).toContain('Scene: <1-2 concise sentences summarizing what the scene is about');
    expect(prompt).toContain('<user_autonomy>');
    expect(prompt).toContain('Never repeat, rephrase, summarize, or quote {{user}}\'s dialogue, actions, or thoughts');
    expect(prompt).toContain('React immediately to {{user}}');
    expect(prompt).toContain('<PROSE_FORMATTING_CONTRACT>');
    expect(prompt).toContain('*Italic narration, actions, memories, descriptions, and inner prose.*');
    expect(prompt).toContain('Dynamic Paragraphs & Situation-Adaptive Word Count');
    expect(prompt).toContain('Do NOT use any font color or HTML tags');
    // Only the Normal RP slot got the contract.
    expect(ps.data.llmPromptSwitchPromptAftersByOutput[0][2]).not.toContain('VISUAL_STORYTELLING_CONTRACT');
    // Phone / social / autoplay channels untouched.
    expect(ps.data.llmPromptSwitchPromptAftersByOutput[1].every((text) => !text.includes('VISUAL_STORYTELLING_CONTRACT'))).toBe(true);
    expect(ps.data.llmPromptSwitchPromptAftersByOutput[2].every((text) => !text.includes('VISUAL_STORYTELLING_CONTRACT'))).toBe(true);
    expect(ps.data.llmPromptSwitchPromptAftersByOutput[3].every((text) => !text.includes('VISUAL_STORYTELLING_CONTRACT'))).toBe(true);
  });

  it('resolves workflow variables without touching the contract: <visuals> is not substituted', () => {
    const wf = JSON.parse(readFileSync(OUT, 'utf8')) as unknown as ParsedPromptSwitchWorkflow;
    const ps = wf.nodes.find((node) => node.data.nodeType === 'llm-prompt-switch')!;
    const prompt = ps.data.llmPromptSwitchPromptAftersByOutput[0][1];
    const sv = wf.nodes.find((node) => node.data.nodeType === 'settings-value')!;
    const defs = [...builtInWorkflowVariables, ...(sv.data.settingsValueEntries ?? []).map((entry) => ({
      key: entry.optionKey, label: entry.label, enabled: true, builtIn: false,
      valueKind: 'number', used: true, usedAsNumber: true,
    }))];
    const resolved = resolveWorkflowVariables(prompt, defs, { 'context-length-max': '3000', 'response-length': '700' });
    expect(resolved).toContain('<VISUAL_STORYTELLING_CONTRACT>');
    expect(resolved).toContain('inside <visuals></visuals>');
    expect(resolved).toContain('{{trim}}');
    // Existing variables still resolve in the same prompt (the value replaces the alias).
    expect(resolved).toContain('700');
    expect(resolved).not.toContain('<Response Length>');
  });

  it('executes end-to-end: lore + story memory + character memory reach all four output channels without cycles', async () => {
    const wf = JSON.parse(readFileSync(OUT, 'utf8')) as { nodes: WorkflowNode[]; edges: Edge[] };
    const nodes: WorkflowNode[] = (wf.nodes as WorkflowNode[]).map((node: WorkflowNode) => {
      if (node.data.nodeType === 'story-memory') {
        return { ...node, data: { ...node.data, storyMemoryState: {
          summaryText: 'Sam and Alex met at the harbor; a storm is approaching the island.',
          lastCoveredMessageId: 0, lastUpdatedTurn: 1,
          lastUpdatedAt: '2026-10-17T00:00:00.000Z', updateMode: 'auto',
        } } };
      }
      return node;
    });
    const edges = wf.edges;
    const files: Record<string, string> = {
      '2023-2026_Slang_Terms_-_Phrases.json': readFileSync('src/lorebook/fixtures/2023_2026_slang_terms___phrases_lorebook.json', 'utf8'),
    };
    (globalThis as { window?: { rpgraph?: Record<string, unknown> } }).window = {
      ...((globalThis as { window?: { rpgraph?: Record<string, unknown> } }).window),
      rpgraph: {
        ...((globalThis as { window?: { rpgraph?: Record<string, unknown> } }).window?.rpgraph ?? {}),
        loadFile: async (fileName: string) => ({
          fileName,
          name: fileName,
          filePath: fileName,
          type: 'lorebook',
          protection: 'plain',
          value: JSON.parse(files[fileName]),
        }),
      },
    };
    const channelPrompts: Array<{ channel: number; prompt: string }> = [];
    const llm = {
      withCalibrationSamples: () => llm,
      withCallLifecycle: () => llm,
      withAbortSignal: () => llm,
      withRequestObserver: () => llm,
      supportsVision: async () => false,
      complete: async (request: { prompt: string; label?: string }) => {
        const label = typeof request.label === 'string' ? request.label : '';
        if (label.startsWith('Story Memory Update')) {
          return { text: 'Sam and Alex met at the harbor; the storm is coming.', connection: { label: 'Stub' } };
        }
        if (label.startsWith('Character Memory')) {
          return { text: 'NO_NEW_MEMORIES', connection: { label: 'Stub' } };
        }
        const channel = label.startsWith('Normal RP') ? 0
          : label.startsWith('WhatsUp') ? 1
          : label.startsWith('Social Media') ? 2
          : label.startsWith('Autoplay') ? 3
          : -1;
        channelPrompts.push({ channel, prompt: request.prompt });
        return { text: 'Stub reply.', connection: { label: 'Stub' } };
      },
    };
    const promptSwitch = nodes.find((node) => node.data.nodeType === 'llm-prompt-switch')!;
    for (const messageFormat of [0, 1, 2, 3]) {
      const historyMessages = [
        { id: 1, role: 'user' as const, originalText: 'sigma rizz energy', speakerName: 'Player' },
      ];
      const output = await executeGraph({
        outputNodeId: promptSwitch.id,
        outputSourceHandle: `output-channel-${messageFormat}`,
        nodes,
        edges,
        originalInput: 'Player: sigma rizz energy',
        visibleInput: 'Player: sigma rizz energy',
        messageFormat,
        promptSlot: 1,
        originalHistory: '',
        translatedHistory: '',
        historyMessages,
        settingsValues: { 'context-length-max': '3000' },
        settingsValueDefinitions: [],
        llm: llm as unknown as NodeLlmApi,
        textMetrics: { bytesPerToken: 4, measure: (text: string) => ({ tokens: Math.ceil(text.length / 4) }) } as never,
        updateRuntimeNode: () => {},
      });
      expect(String(output)).toBe('Stub reply.');
    }
    // Every channel made exactly one generation call with the shared context.
    expect(channelPrompts.filter((entry) => entry.channel >= 0).length).toBe(4);
    const channels = new Set(channelPrompts.map((entry) => entry.channel));
    expect(channels).toEqual(new Set([0, 1, 2, 3]));
    // Lore reaches all four channels exactly once each (no duplication beyond before/after blocks).
    const loreByChannel = channelPrompts.filter((entry) => entry.prompt.includes('[World Lore]'));
    expect(loreByChannel.length).toBe(4);
    // The Normal RP channel prompt carries the Visual Storytelling contract and the story memory label.
    const normal = channelPrompts.find((entry) => entry.channel === 0)!.prompt;
    expect(normal).toContain('<VISUAL_STORYTELLING_CONTRACT>');
    expect(normal).toContain('inside <visuals></visuals>');
    // Story memory is present in the shared context (combiner B) for the normal channel.
    expect(normal).toContain('[Story Memory]');
    // The specialized channels keep their own prompts, but they also receive the shared lore context.
    for (const entry of channelPrompts) {
      expect(entry.prompt.match(/\[World Lore\]/g)?.length ?? 0).toBeLessThanOrEqual(2);
    }
  }, 60000);

  it('injects [Physical Inventory & Device State] into prompt context when devicesByCharacter is established (P1-8)', async () => {
    const wf = JSON.parse(readFileSync(OUT, 'utf8')) as { nodes: WorkflowNode[]; edges: Edge[] };
    const nodes = wf.nodes;
    const edges = wf.edges;
    const storybookNode = nodes.find((node) => node.data.nodeType === 'rp-storybook');
    expect(storybookNode).toBeDefined();

    // Find the first character id in the workflow's storybook node, or attach a test character
    const { storyCharactersFromNodes } = await import('../storybook/runtime');
    const { applyDeviceTransition, emptyCharacterDevices } = await import('../devices/deviceInventory');
    let chars = storyCharactersFromNodes(nodes).filter((c) => c.kind === 'character');
    let runNodes = nodes;
    if (chars.length === 0 && storybookNode) {
      runNodes = nodes.map((n) =>
        n.id === storybookNode.id
          ? {
              ...n,
              data: {
                ...n.data,
                storybookJson: JSON.stringify({
                  format: 'rpgraph-storybook',
                  version: '3.0.0',
                  characters: [{ id: 'sam-1', name: 'Sam', kind: 'character', role: 'Protagonist', images: [] }],
                }),
              },
            }
          : n,
      );
      chars = storyCharactersFromNodes(runNodes).filter((c) => c.kind === 'character');
    }
    const targetChar = chars[0]!;
    let dev = emptyCharacterDevices();
    dev = applyDeviceTransition(dev, { type: 'set-device-display', device: 'phone', display: 'cracked' }).state;
    dev = applyDeviceTransition(dev, { type: 'receive-cash', currency: 'USD', amount: 120 }).state;
    dev = applyDeviceTransition(dev, { type: 'add-item', name: 'Vault Keycard', kind: 'credential' }).state;

    let capturedPrompt = '';
    const llm = {
      withCalibrationSamples: () => llm,
      withCallLifecycle: () => llm,
      withAbortSignal: () => llm,
      withRequestObserver: () => llm,
      supportsVision: async () => false,
      complete: async (request: { prompt: string; label?: string }) => {
        if ((request.label ?? '').startsWith('Normal RP')) {
          capturedPrompt = request.prompt;
        }
        return { text: 'Stub reply.', connection: { label: 'Stub' } };
      },
    };
    const promptSwitch = runNodes.find((node) => node.data.nodeType === 'llm-prompt-switch')!;
    await executeGraph({
      outputNodeId: promptSwitch.id,
      outputSourceHandle: 'output-channel-0',
      nodes: runNodes,
      edges,
      originalInput: `${targetChar.name}: checks phone`,
      visibleInput: `${targetChar.name}: checks phone`,
      messageFormat: 0,
      promptSlot: 1,
      originalHistory: '',
      translatedHistory: '',
      historyMessages: [{ id: 1, role: 'user', originalText: 'checks phone', speakerName: targetChar.name }],
      devicesByCharacter: { [targetChar.id]: dev },
      settingsValues: { 'context-length-max': '3000' },
      settingsValueDefinitions: [],
      llm: llm as unknown as NodeLlmApi,
      textMetrics: { bytesPerToken: 4, measure: (text: string) => ({ tokens: Math.ceil(text.length / 4) }) } as never,
      updateRuntimeNode: () => {},
    });

    expect(capturedPrompt).toContain(`[Physical Inventory & Device State] — ${targetChar.name}`);
    expect(capturedPrompt).toContain('screen condition: CRACKED');
    expect(capturedPrompt).toContain('120 USD');
    expect(capturedPrompt).toContain('Vault Keycard');
  });

});
