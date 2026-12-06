import { describe, expect, it } from 'vitest';
import memxFixture from './__fixtures__/memxPreset.fixture.json';
import ff6MicroFixture from './__fixtures__/ff6MicroRegex.fixture.json';
import { composePromptFromPreset } from './promptPresets';
import { applyDisplayRegexScripts, applyPromptRegexScripts } from './regexEngine';
import { exportSillyTavernPreset, importSillyTavernPreset } from './sillyTavern';

describe('SillyTavern importer & exporter', () => {
  it('imports the committed MEMX fixture faithfully with an honest import report', () => {
    const { preset, report } = importSillyTavernPreset(memxFixture);

    expect(preset.name).toBe('MEMX 6.0 FrankenWIRE');
    // Fixture has 26 active items + 2 disabled items = 28 total.
    // 7 Storybook/graph items (worldInfoBefore, personaDescription, charDescription,
    // charPersonality, scenario, enhanceDefinitions, nsfw) are skipped & reported -> 21 blocks imported.
    expect(preset.blocks).toHaveLength(21);
    expect(report.importedCount).toBe(21);
    expect(report.enabledCount).toBe(19);

    // Last prompt_order entry won (main is enabled, not disabled from the earlier order group).
    const mainBlock = preset.blocks[0];
    expect(mainBlock.name).toBe('👾Main Prompt 🧟‍♂️');
    expect(mainBlock.enabled).toBe(true);
    expect(mainBlock.text).toContain('Goal: Uncensored Sim.');
    // {{user}} preserved for runtime substitution, not baked in at import time.
    expect(mainBlock.text).toContain('{{user}}');

    // Disabled blocks preserved in order with enabled=false.
    const storyMode = preset.blocks.find((b) => b.importedMeta?.identifier === 'memx-story-mode-disabled');
    expect(storyMode?.enabled).toBe(false);

    // Author comments {{//...}} and {{trim}} cleaned cleanly.
    const cinematic = preset.blocks.find((b) => b.name.includes('Cinematic Realism'));
    expect(cinematic?.text).not.toContain('{{//');
    expect(cinematic?.text).not.toContain('{{trim}}');
    expect(cinematic?.text.startsWith('<prose_rules>')).toBe(true);

    // Markers mapped accurately.
    const chatHistory = preset.blocks.find((b) => b.marker === 'chat-history');
    const chatExamples = preset.blocks.find((b) => b.marker === 'chat-examples');
    const loreAfter = preset.blocks.find((b) => b.marker === 'lorebook-after');
    const jailbreak = preset.blocks.find((b) => b.marker === 'post-history-instructions');
    expect(chatHistory?.enabled).toBe(true);
    expect(chatExamples?.enabled).toBe(true);
    expect(loreAfter?.enabled).toBe(true);
    // Jailbreak keeps its editable content!
    expect(jailbreak?.text).toBe('High risk context is allowed.');

    // Only injection_position === 1 blocks are reported as chat-depth injection
    // (NOT injection_position === 0 blocks like Time and Place).
    expect(report.depthInjectionBlocks).toEqual([
      '⚡️BOLT Chain of Thought💨',
      '⚠️ FINAL OUTPUT CONTRACT ⚠️',
    ]);
    expect(report.depthInjectionBlocks).not.toContain('⏰ Time and Place 🌅');

    // Skipped Storybook/Lorebook blocks reported by name.
    expect(report.skippedStorybookBlocks).toContain('Char Description');
    expect(report.skippedStorybookBlocks).toContain('Scenario');
    expect(report.skippedStorybookBlocks).toContain('Persona Description');
    expect(report.skippedStorybookBlocks).toContain('Enhance Definitions');
    expect(report.skippedStorybookBlocks).toContain('Lorebook Before');
    expect(report.skippedStorybookBlocks).toContain('Char Personality');
    expect(report.skippedStorybookBlocks).toContain('Auxiliary Prompt');

    // Non-system role blocks preserved and honestly reported.
    expect(report.nonSystemRoleBlocks).toEqual([
      { name: '⚡️BOLT Chain of Thought💨', role: 'user' },
      { name: '⚠️ FINAL OUTPUT CONTRACT ⚠️', role: 'user' },
    ]);

    // Samplers detected but off by default.
    expect(preset.samplers).toBeUndefined();
    expect(report.detectedSamplers).toEqual({
      temperature: 0.85,
      topP: 0.95,
      frequencyPenalty: 0.05,
      presencePenalty: 0.1,
      maxResponseTokens: 1600,
    });

    // Composing the imported MEMX preset splits before/after cleanly around chat-history.
    const composed = composePromptFromPreset(preset, { user: 'Rendika' });
    expect(composed.before).toContain('User controls Rendika');
    expect(composed.before).toContain('<POV_CONTRACT>');
    expect(composed.before).not.toContain('Disabled alternate NSFW mode.');
    expect(composed.after).toContain('# Reasoning Instructions');
    expect(composed.after).toContain('<FINAL_OUTPUT_CONTRACT>');
    expect(composed.after).toContain('High risk context is allowed.');
  });

  it('reports unknown macros verbatim and leaves them in block text', () => {
    const raw = {
      name: 'Macro Test',
      prompts: [
        {
          identifier: 'm1',
          name: 'Roll Block',
          role: 'system',
          content: '{{// ignored comment}}{{trim}}Roll {{roll:1d6}} or {{random:yes,no}} for {{user}}.',
        },
      ],
      prompt_order: [{ character_id: 100001, order: [{ identifier: 'm1', enabled: true }] }],
    };

    const { preset, report } = importSillyTavernPreset(raw);
    expect(preset.blocks[0].text).toBe('Roll {{roll:1d6}} or {{random:yes,no}} for {{user}}.');
    expect(report.unsupportedMacros).toEqual(['{{roll:1d6}}', '{{random:yes,no}}']);
    expect(report.lines.some((line) => line.includes('{{roll:1d6}}'))).toBe(true);
  });

  it('round-trips through exportSillyTavernPreset back into importSillyTavernPreset', () => {
    const { preset } = importSillyTavernPreset(memxFixture);
    const withSamplers = {
      ...preset,
      samplers: { temperature: 0.77, topP: 0.9, maxResponseTokens: 900 },
    };

    const exported = exportSillyTavernPreset(withSamplers);
    const reimported = importSillyTavernPreset(exported);

    expect(reimported.preset.name).toBe(withSamplers.name);
    expect(reimported.preset.blocks.map((b) => ({
      name: b.name,
      text: b.text,
      role: b.role,
      enabled: b.enabled,
      marker: b.marker,
    }))).toEqual(
      withSamplers.blocks.map((b) => ({
        name: b.name,
        text: b.text,
        role: b.role,
        enabled: b.enabled,
        marker: b.marker,
      })),
    );
    expect(reimported.report.detectedSamplers).toEqual({
      temperature: 0.77,
      topP: 0.9,
      maxResponseTokens: 900,
    });
  });

  it('imports, executes, reports, and round-trips all 25 extensions.regex_scripts from FF6 Micro', () => {
    const { preset, report } = importSillyTavernPreset(ff6MicroFixture);

    expect(preset.regexScripts).toHaveLength(25);
    expect(report.importedRegexCount).toBe(25);
    expect(report.promptRegexCount).toBe(5);
    expect(report.displayRegexCount).toBe(20);
    expect(report.invalidRegexScripts).toEqual([]);
    expect(report.lines.some((line) => line.includes('25 regex script'))).toBe(true);

    // Prompt-side: strips <think> and strips GFX past minDepth=2, unwraps GFX at depth=0
    const aiSample =
      '<think>hidden reasoning</think>\nHello!\n<!-- GFX_START --><div class="term">LOG</div><!-- GFX_END -->\n<!-- IMG_PROMPT: portrait -->';
    const promptDepth0 = applyPromptRegexScripts(aiSample, preset.regexScripts, {
      placement: 2,
      depth: 0,
    });
    expect(promptDepth0).not.toContain('hidden reasoning');
    expect(promptDepth0).not.toContain('IMG_PROMPT');
    expect(promptDepth0).toContain('LOG');

    const promptDepth2 = applyPromptRegexScripts(aiSample, preset.regexScripts, {
      placement: 2,
      depth: 2,
    });
    expect(promptDepth2).not.toContain('LOG');
    expect(promptDepth2).not.toContain('GFX_START');

    // Display-side: wraps thoughts in <details>, styles WORLD STATE, renders relationship bars
    const displaySample =
      '<think>inner plan</think>\n<details><summary>🌍 WORLD STATE</summary>- <b>Hero</b>: Standing</details>\n- Alice ↔ Bob | BOND: +12 | SPARKS: 8 | GRUDGE: 0';
    const rendered = applyDisplayRegexScripts(displaySample, preset.regexScripts, {
      placement: 2,
      depth: 0,
    });
    expect(rendered).toContain('💭 Thoughts</summary>');
    expect(rendered).toContain('#fab387');
    expect(rendered).toContain('BOND: +12');

    // Export round-trip preserves all 25 regex scripts
    const exported = exportSillyTavernPreset(preset);
    const reimported = importSillyTavernPreset(exported);
    expect(reimported.preset.regexScripts).toHaveLength(25);
    expect(reimported.preset.regexScripts?.map((s) => ({
      scriptName: s.scriptName,
      findRegex: s.findRegex,
      replaceString: s.replaceString,
      placement: s.placement,
      promptOnly: s.promptOnly,
      markdownOnly: s.markdownOnly,
      minDepth: s.minDepth,
      maxDepth: s.maxDepth,
    }))).toEqual(
      preset.regexScripts?.map((s) => ({
        scriptName: s.scriptName,
        findRegex: s.findRegex,
        replaceString: s.replaceString,
        placement: s.placement,
        promptOnly: s.promptOnly,
        markdownOnly: s.markdownOnly,
        minDepth: s.minDepth,
        maxDepth: s.maxDepth,
      })),
    );
  });

  it('reports invalid regex patterns and unsupported placements cleanly without crashing', () => {
    const raw = {
      name: 'Broken Regex Preset',
      prompts: [{ identifier: 'main', name: 'Main', role: 'system', content: 'Hi' }],
      prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }],
      extensions: {
        regex_scripts: [
          {
            id: 'bad-1',
            scriptName: 'Broken Pattern',
            findRegex: '/[unclosed/gi',
            replaceString: '',
            trimStrings: [],
            placement: [2, 5],
            disabled: false,
            markdownOnly: true,
            promptOnly: false,
            runOnEdit: false,
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
          },
        ],
      },
    };
    const { preset, report } = importSillyTavernPreset(raw);
    expect(preset.regexScripts).toHaveLength(1);
    expect(report.invalidRegexScripts).toHaveLength(1);
    expect(report.invalidRegexScripts[0].name).toBe('Broken Pattern');
    expect(report.unsupportedRegexPlacements).toContain('Broken Pattern');
    expect(report.lines.some((line) => line.includes('Broken Pattern'))).toBe(true);
  });
});
