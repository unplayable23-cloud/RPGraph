import { describe, expect, it } from 'vitest';
import {
  cleanPromptMacros,
  composePromptFromPreset,
  createNativeBlock,
  duplicatePreset,
  estimatePresetTokens,
  findUnsupportedMacros,
  resolvePromptMacros,
  sanitizeActivePromptPresetId,
  sanitizePromptPresets,
  seedPresetFromWorkflowSlot,
  type PromptPreset,
} from './promptPresets';
import { isAppSettings, parsePromptPresetsFromSettings } from '../settings';
import type { AppSettings } from '../types';

function samplePreset(): PromptPreset {
  return {
    id: 'preset-1',
    name: 'Test Preset',
    blocks: [
      createNativeBlock({ id: 'b1', name: 'Main', text: 'System intro for {{user}} and {{char}}.', enabled: true }),
      createNativeBlock({ id: 'b2', name: 'Disabled', text: 'Should never appear.', enabled: false }),
      createNativeBlock({ id: 'b3', name: 'Empty', text: '   \n\t  ', enabled: true }),
      createNativeBlock({ id: 'b4', name: 'Style', text: 'Gritty realism.', enabled: true }),
      createNativeBlock({
        id: 'b5',
        name: 'Post-History Early',
        text: 'High risk context is allowed.',
        enabled: true,
        marker: 'post-history-instructions',
      }),
      createNativeBlock({
        id: 'b6',
        name: 'Chat History',
        text: '',
        enabled: true,
        marker: 'chat-history',
      }),
      createNativeBlock({ id: 'b7', name: 'Contract', text: 'Final contract.', enabled: true }),
    ],
    samplers: {
      temperature: 0.85,
      topP: 0.92,
      presencePenalty: 0.1,
      frequencyPenalty: 0.05,
      maxResponseTokens: 1200,
    },
    updatedAt: '2026-11-21T00:00:00.000Z',
  };
}

describe('composePromptFromPreset', () => {
  it('composes enabled blocks in order, splits around chat-history, and forces post-history-instructions into after', () => {
    const preset = samplePreset();
    const composed = composePromptFromPreset(preset, {
      user: 'Rendika',
      char: 'Helga',
    });

    expect(composed.before).toBe(
      'System intro for Rendika and Helga.\n\nGritty realism.',
    );
    expect(composed.after).toBe('Final contract.\n\nHigh risk context is allowed.');
    expect(composed.before).not.toContain('Should never appear.');
    expect(composed.after).not.toContain('Should never appear.');
  });

  it('never emits empty block separators and respects marker context only when supplied', () => {
    const preset: PromptPreset = {
      id: 'p-markers',
      name: 'Markers',
      blocks: [
        createNativeBlock({ id: '1', name: 'A', text: 'Alpha', enabled: true }),
        createNativeBlock({ id: '2', name: 'Examples', text: '', enabled: true, marker: 'chat-examples' }),
        createNativeBlock({ id: '3', name: 'History', text: '', enabled: true, marker: 'chat-history' }),
        createNativeBlock({ id: '4', name: 'Lore', text: '', enabled: true, marker: 'lorebook-after' }),
        createNativeBlock({ id: '5', name: 'B', text: 'Beta', enabled: true }),
      ],
      updatedAt: '2026-11-21T00:00:00.000Z',
    };

    // Runtime call without graph-managed marker strings omits them cleanly.
    const runtime = composePromptFromPreset(preset);
    expect(runtime.before).toBe('Alpha');
    expect(runtime.after).toBe('Beta');

    // Explicit context strings are injected at marker positions.
    const withCtx = composePromptFromPreset(preset, {
      chatExamples: 'Ex1',
      lorebookAfter: 'Lore1',
    });
    expect(withCtx.before).toBe('Alpha\n\nEx1');
    expect(withCtx.after).toBe('Lore1\n\nBeta');
  });

  it('estimates tokens for enabled text blocks and excludes disabled or pure marker blocks', () => {
    const preset = samplePreset();
    const estimate = estimatePresetTokens(preset, 4);
    expect(estimate.activeBlockCount).toBe(5); // b1, b3, b4, b5, b7 (excludes disabled b2 and read-only marker b6)
    expect(estimate.blockTokensById['b6']).toBe(0);
    expect(estimate.totalTokens).toBeGreaterThan(0);
    // Disabled block b2 must not contribute to totalTokens.
    const allEnabled = {
      ...preset,
      blocks: preset.blocks.map((b) => ({ ...b, enabled: true })),
    };
    expect(estimatePresetTokens(allEnabled, 4).totalTokens).toBeGreaterThan(estimate.totalTokens);
  });
});

describe('macros', () => {
  it('substitutes {{user}} and {{char}}, trims {{trim}}, strips {{//comments}}, and preserves unknown macros', () => {
    const input =
      '{{// multi-line\nauthor note}}{{trim}}\n\nHello {{user}}, meet {{char}}. Roll {{roll:1d20}} and {{random:a,b}}.';

    expect(cleanPromptMacros(input)).toBe(
      'Hello {{user}}, meet {{char}}. Roll {{roll:1d20}} and {{random:a,b}}.',
    );

    expect(findUnsupportedMacros(input)).toEqual(['{{roll:1d20}}', '{{random:a,b}}']);

    expect(resolvePromptMacros(input, { user: 'Alex', char: 'Chloe' })).toBe(
      'Hello Alex, meet Chloe. Roll {{roll:1d20}} and {{random:a,b}}.',
    );
  });
});

describe('seeding and duplication', () => {
  it('seeds a preset from a workflow Normal RP slot and duplicates with fresh ids', () => {
    const seeded = seedPresetFromWorkflowSlot({
      slotTitle: 'RP Prompt Normal',
      promptBefore: 'Before rules',
      promptAfter: 'After rules',
    });
    expect(seeded.blocks.map((b) => b.marker ?? b.name)).toEqual([
      'RP Prompt Normal (Before)',
      'chat-history',
      'RP Prompt Normal',
    ]);
    const composed = composePromptFromPreset(seeded);
    expect(composed).toEqual({ before: 'Before rules', after: 'After rules' });

    const copy = duplicatePreset(seeded);
    expect(copy.id).not.toBe(seeded.id);
    expect(copy.blocks.map((b) => b.id)).not.toEqual(seeded.blocks.map((b) => b.id));
    expect(copy.blocks.map((b) => b.text)).toEqual(seeded.blocks.map((b) => b.text));
  });
});

describe('settings persistence round-trip & malformed data resilience', () => {
  it('round-trips presets through settings validation intact', () => {
    const preset = samplePreset();
    const settings: AppSettings = {
      format: 'rpgraph-settings',
      version: 1,
      connections: [
        {
          id: 'conn-1',
          label: 'Default',
          baseUrl: 'http://127.0.0.1:1234/v1',
          apiKey: '',
          model: 'test-model',
          providerKind: 'lm-studio',
        },
      ],
      defaultConnectionId: 'conn-1',
      options: {
        englishProcessingEnabled: false,
        displayLanguage: 'English',
        promptPresets: [preset],
        activePromptPresetId: preset.id,
      },
    };

    const serialized = JSON.parse(JSON.stringify(settings)) as unknown;
    expect(isAppSettings(serialized)).toBe(true);

    const parsed = parsePromptPresetsFromSettings((serialized as AppSettings).options);
    expect(parsed.promptPresets).toEqual([preset]);
    expect(parsed.activePromptPresetId).toBe(preset.id);
  });

  it('ignores malformed presets/blocks without rejecting the rest of settings', () => {
    const malformedSettings = {
      format: 'rpgraph-settings',
      version: 1,
      connections: [
        {
          id: 'conn-1',
          label: 'Default',
          baseUrl: 'http://127.0.0.1:1234/v1',
          apiKey: '',
          model: 'test-model',
          providerKind: 'lm-studio',
        },
      ],
      defaultConnectionId: 'conn-1',
      options: {
        englishProcessingEnabled: false,
        displayLanguage: 'English',
        promptPresets: [
          null,
          42,
          { id: 'bad-no-blocks', name: 'Broken' },
          {
            id: 'good-1',
            name: 'Recovered Preset',
            blocks: [
              null,
              { name: 'Valid Block', text: 'Hello', role: 'invalid-role', enabled: true },
            ],
            samplers: { temperature: Number.NaN, topP: 0.9, maxResponseTokens: -5 },
            updatedAt: '2026-11-21T00:00:00.000Z',
          },
        ],
        activePromptPresetId: 'non-existent-id',
      },
    };

    expect(isAppSettings(malformedSettings)).toBe(true);
    const { promptPresets, activePromptPresetId } = parsePromptPresetsFromSettings(
      malformedSettings.options,
    );
    expect(promptPresets).toHaveLength(1);
    expect(promptPresets[0].name).toBe('Recovered Preset');
    expect(promptPresets[0].blocks).toHaveLength(1);
    expect(promptPresets[0].blocks[0].role).toBe('system');
    expect(promptPresets[0].samplers).toEqual({ topP: 0.9 });
    expect(activePromptPresetId).toBeUndefined();
    expect(sanitizePromptPresets('not-an-array')).toEqual([]);
    expect(sanitizeActivePromptPresetId(123, promptPresets)).toBeUndefined();
  });
});
