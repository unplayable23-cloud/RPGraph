import { randomId } from '../utils/randomId';
import {
  cleanPromptMacros,
  findUnsupportedMacros,
  isReadOnlyMarker,
  sanitizePromptPresetSamplers,
  sanitizePromptRegexScripts,
  type PromptBlock,
  type PromptBlockMarker,
  type PromptBlockRole,
  type PromptPreset,
  type PromptPresetSamplers,
  type PromptRegexScript,
} from './promptPresets';
import { compileStRegex } from './regexEngine';

interface RawStPrompt {
  identifier?: unknown;
  name?: unknown;
  role?: unknown;
  content?: unknown;
  enabled?: unknown;
  marker?: unknown;
  system_prompt?: unknown;
  injection_position?: unknown;
  injection_depth?: unknown;
}

interface RawStOrderItem {
  identifier?: unknown;
  enabled?: unknown;
}

interface RawStOrderGroup {
  character_id?: unknown;
  order?: unknown;
}

export interface SillyTavernImportReport {
  presetName: string;
  importedCount: number;
  enabledCount: number;
  importedRegexCount: number;
  promptRegexCount: number;
  displayRegexCount: number;
  invalidRegexScripts: Array<{ name: string; error: string }>;
  unsupportedRegexPlacements: string[];
  depthInjectionBlocks: string[];
  skippedStorybookBlocks: string[];
  graphManagedMarkers: string[];
  nonSystemRoleBlocks: Array<{ name: string; role: 'user' | 'assistant' }>;
  unsupportedMacros: string[];
  detectedSamplers?: PromptPresetSamplers;
  lines: string[];
}

export interface SillyTavernImportResult {
  preset: PromptPreset;
  report: SillyTavernImportReport;
}

const SKIPPED_STORYBOOK_IDENTIFIERS = new Set([
  'charDescription',
  'charPersonality',
  'scenario',
  'personaDescription',
  'enhanceDefinitions',
  'worldInfoBefore',
  'nsfw',
]);

const MARKER_BY_IDENTIFIER: Record<string, PromptBlockMarker> = {
  chatHistory: 'chat-history',
  dialogueExamples: 'chat-examples',
  worldInfoAfter: 'lorebook-after',
  jailbreak: 'post-history-instructions',
};

const IDENTIFIER_BY_MARKER: Record<PromptBlockMarker, string> = {
  'chat-history': 'chatHistory',
  'chat-examples': 'dialogueExamples',
  'lorebook-after': 'worldInfoAfter',
  'post-history-instructions': 'jailbreak',
};

function normalizeRole(raw: unknown): PromptBlockRole {
  if (raw === 'user' || raw === 'assistant' || raw === 'system') {
    return raw;
  }
  return 'system';
}

function finiteNum(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function extractDetectedSamplers(root: Record<string, unknown>): PromptPresetSamplers | undefined {
  return sanitizePromptPresetSamplers({
    temperature: finiteNum(root.temperature),
    topP: finiteNum(root.top_p),
    presencePenalty: finiteNum(root.presence_penalty),
    frequencyPenalty: finiteNum(root.frequency_penalty),
    maxResponseTokens: finiteNum(root.openai_max_tokens),
  });
}

function stripJsonExtension(name: string): string {
  return name.replace(/\.json$/i, '').trim();
}

/**
 * Import a SillyTavern Chat Completion preset JSON as native RPGraph blocks
 * (text + metadata only) alongside a plain-English import report describing
 * every construct that could not be honoured 1:1.
 */
export function importSillyTavernPreset(
  json: unknown,
  fallbackName = 'Imported SillyTavern Preset',
): SillyTavernImportResult {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('Expected a SillyTavern preset JSON object.');
  }
  const root = json as Record<string, unknown>;
  if (!Array.isArray(root.prompts)) {
    throw new Error('Not a valid SillyTavern Chat Completion preset: missing "prompts" array.');
  }

  const rawName =
    typeof root.name === 'string' && root.name.trim()
      ? root.name.trim()
      : stripJsonExtension(fallbackName) || 'Imported SillyTavern Preset';

  // Index prompts by identifier.
  const promptById = new Map<string, RawStPrompt>();
  const fallbackOrder: Array<{ identifier: string; enabled: boolean }> = [];
  for (const item of root.prompts) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const prompt = item as RawStPrompt;
    if (typeof prompt.identifier !== 'string' || !prompt.identifier.trim()) continue;
    promptById.set(prompt.identifier, prompt);
    fallbackOrder.push({
      identifier: prompt.identifier,
      enabled: typeof prompt.enabled === 'boolean' ? prompt.enabled : true,
    });
  }

  // Use the last prompt_order entry if several exist.
  let sequence: Array<{ identifier: string; enabled: boolean }> = fallbackOrder;
  if (Array.isArray(root.prompt_order) && root.prompt_order.length > 0) {
    const validGroups = root.prompt_order.filter(
      (entry): entry is RawStOrderGroup =>
        !!entry && typeof entry === 'object' && !Array.isArray(entry) && Array.isArray((entry as RawStOrderGroup).order),
    );
    const chosenGroup = validGroups[validGroups.length - 1];
    if (chosenGroup && Array.isArray(chosenGroup.order)) {
      sequence = [];
      for (const orderItem of chosenGroup.order) {
        if (!orderItem || typeof orderItem !== 'object' || Array.isArray(orderItem)) continue;
        const item = orderItem as RawStOrderItem;
        if (typeof item.identifier !== 'string' || !item.identifier.trim()) continue;
        sequence.push({
          identifier: item.identifier,
          enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
        });
      }
    }
  }

  const blocks: PromptBlock[] = [];
  const depthInjectionBlocks: string[] = [];
  const skippedStorybookBlocks: string[] = [];
  const graphManagedMarkers: string[] = [];
  const nonSystemRoleBlocks: Array<{ name: string; role: 'user' | 'assistant' }> = [];
  const unsupportedMacrosSet = new Set<string>();
  const seenIdentifiers = new Set<string>();

  for (const entry of sequence) {
    const identifier = entry.identifier;
    if (seenIdentifiers.has(identifier)) continue;
    seenIdentifiers.add(identifier);

    const rawPrompt = promptById.get(identifier);
    const displayName =
      typeof rawPrompt?.name === 'string' && rawPrompt.name.trim()
        ? rawPrompt.name.trim()
        : identifier;

    if (SKIPPED_STORYBOOK_IDENTIFIERS.has(identifier)) {
      if (entry.enabled) {
        skippedStorybookBlocks.push(displayName);
      }
      continue;
    }

    const mappedMarker = MARKER_BY_IDENTIFIER[identifier];
    const role = normalizeRole(rawPrompt?.role);
    const injectionPosition = finiteNum(rawPrompt?.injection_position);
    const injectionDepth = finiteNum(rawPrompt?.injection_depth);
    const rawContent = typeof rawPrompt?.content === 'string' ? rawPrompt.content : '';

    // Clean comments & {{trim}}, while keeping {{user}} / {{char}} for runtime resolution.
    const cleanedText = isReadOnlyMarker(mappedMarker) ? '' : cleanPromptMacros(rawContent);

    // Check unsupported macros on active & inactive text blocks so nothing is silently hidden.
    if (!isReadOnlyMarker(mappedMarker) && cleanedText) {
      for (const token of findUnsupportedMacros(cleanedText)) {
        unsupportedMacrosSet.add(token);
      }
    }

    // In SillyTavern, injection_position === 1 is in-chat depth injection (0 is relative order).
    if (injectionPosition === 1) {
      depthInjectionBlocks.push(displayName);
    }

    if (mappedMarker === 'chat-examples' || mappedMarker === 'lorebook-after') {
      if (entry.enabled) {
        graphManagedMarkers.push(displayName);
      }
    }

    if (!isReadOnlyMarker(mappedMarker) && (role === 'user' || role === 'assistant')) {
      nonSystemRoleBlocks.push({ name: displayName, role });
    }

    blocks.push({
      id: randomId(),
      name: displayName,
      text: cleanedText,
      role,
      enabled: entry.enabled,
      ...(mappedMarker ? { marker: mappedMarker } : {}),
      source: 'imported',
      importedMeta: {
        identifier,
        ...(injectionPosition !== undefined ? { injectionPosition } : {}),
        ...(injectionDepth !== undefined ? { injectionDepth } : {}),
      },
    });
  }

  const detectedSamplers = extractDetectedSamplers(root);
  const unsupportedMacros = Array.from(unsupportedMacrosSet);
  const enabledCount = blocks.filter((block) => block.enabled).length;

  // Extract SillyTavern extensions.regex_scripts if bundled with the preset.
  const rawExtensions =
    root.extensions && typeof root.extensions === 'object' && !Array.isArray(root.extensions)
      ? (root.extensions as Record<string, unknown>)
      : undefined;
  const regexScripts: PromptRegexScript[] | undefined = sanitizePromptRegexScripts(
    rawExtensions?.regex_scripts,
  );
  const importedRegexCount = regexScripts?.length ?? 0;
  let promptRegexCount = 0;
  let displayRegexCount = 0;
  const invalidRegexScripts: Array<{ name: string; error: string }> = [];
  const unsupportedRegexPlacements: string[] = [];

  if (regexScripts) {
    for (const script of regexScripts) {
      if (script.promptOnly) promptRegexCount += 1;
      if (script.markdownOnly) displayRegexCount += 1;
      const compiled = compileStRegex(script.findRegex, {
        substituteRegex: script.substituteRegex,
      });
      if (!compiled.regex) {
        invalidRegexScripts.push({
          name: script.scriptName,
          error: compiled.error ?? 'Invalid pattern',
        });
      }
      if (script.placement.some((code) => code !== 1 && code !== 2)) {
        unsupportedRegexPlacements.push(script.scriptName);
      }
    }
  }

  const lines: string[] = [
    `Imported ${blocks.length} block${blocks.length === 1 ? '' : 's'} (${enabledCount} enabled) from "${rawName}".`,
  ];

  if (importedRegexCount > 0) {
    lines.push(
      `Imported ${importedRegexCount} regex script${importedRegexCount === 1 ? '' : 's'} (${promptRegexCount} prompt-side, ${displayRegexCount} display-side).`,
    );
  }

  if (invalidRegexScripts.length > 0) {
    const names = invalidRegexScripts.map((entry) => `${entry.name} (${entry.error})`).join(', ');
    lines.push(
      `${invalidRegexScripts.length} regex script${invalidRegexScripts.length === 1 ? '' : 's'} failed to compile and will be skipped until fixed: ${names}.`,
    );
  }

  if (unsupportedRegexPlacements.length > 0) {
    lines.push(
      `${unsupportedRegexPlacements.length} regex script${unsupportedRegexPlacements.length === 1 ? '' : 's'} included placements outside User/AI messages (preserved for export): ${unsupportedRegexPlacements.join(', ')}.`,
    );
  }

  if (depthInjectionBlocks.length > 0) {
    lines.push(
      `${depthInjectionBlocks.length} block${depthInjectionBlocks.length === 1 ? '' : 's'} used chat-depth injection and ${depthInjectionBlocks.length === 1 ? 'was' : 'were'} placed in list order instead: ${depthInjectionBlocks.join(', ')}.`,
    );
  }

  if (skippedStorybookBlocks.length > 0) {
    lines.push(
      `${skippedStorybookBlocks.length} block${skippedStorybookBlocks.length === 1 ? '' : 's'} ${skippedStorybookBlocks.length === 1 ? 'was' : 'were'} skipped because RPGraph takes this from the Storybook or Lorebook nodes: ${skippedStorybookBlocks.join(', ')}.`,
    );
  }

  if (graphManagedMarkers.length > 0) {
    lines.push(
      `${graphManagedMarkers.length} marker${graphManagedMarkers.length === 1 ? '' : 's'} (${graphManagedMarkers.join(', ')}) ${graphManagedMarkers.length === 1 ? 'is' : 'are'} managed by the RPGraph workflow graph and will not be duplicated.`,
    );
  }

  if (nonSystemRoleBlocks.length > 0) {
    const names = nonSystemRoleBlocks.map((item) => `${item.name} (${item.role})`).join(', ');
    lines.push(
      `${nonSystemRoleBlocks.length} block${nonSystemRoleBlocks.length === 1 ? '' : 's'} specified a non-system role (${names}); RPGraph composes a unified prompt so per-block role turns are not sent separately.`,
    );
  }

  if (unsupportedMacros.length > 0) {
    lines.push(
      `${unsupportedMacros.length} unsupported macro${unsupportedMacros.length === 1 ? '' : 's'} ${unsupportedMacros.length === 1 ? 'was' : 'were'} left as literal text: ${unsupportedMacros.join(', ')}.`,
    );
  }

  if (detectedSamplers) {
    const fields = Object.entries(detectedSamplers)
      .map(([key, val]) => `${key}=${val}`)
      .join(', ');
    lines.push(
      `Detected sampler settings (${fields}); left off by default so your connection settings stay active unless you apply them.`,
    );
  }

  const preset: PromptPreset = {
    id: randomId(),
    name: rawName,
    blocks,
    ...(regexScripts ? { regexScripts } : {}),
    // Samplers are offered as overrides, off by default (§7).
    updatedAt: new Date().toISOString(),
  };

  return {
    preset,
    report: {
      presetName: rawName,
      importedCount: blocks.length,
      enabledCount,
      importedRegexCount,
      promptRegexCount,
      displayRegexCount,
      invalidRegexScripts,
      unsupportedRegexPlacements,
      depthInjectionBlocks,
      skippedStorybookBlocks,
      graphManagedMarkers,
      nonSystemRoleBlocks,
      unsupportedMacros,
      detectedSamplers,
      lines,
    },
  };
}

/**
 * Export an RPGraph PromptPreset to SillyTavern Chat Completion preset JSON.
 */
export function exportSillyTavernPreset(preset: PromptPreset): Record<string, unknown> {
  const usedIdentifiers = new Set<string>();
  const prompts: Array<Record<string, unknown>> = [];
  const order: Array<{ identifier: string; enabled: boolean }> = [];

  for (const block of preset.blocks) {
    let identifier =
      block.importedMeta?.identifier ||
      (block.marker ? IDENTIFIER_BY_MARKER[block.marker] : block.id);
    while (usedIdentifiers.has(identifier)) {
      identifier = `${identifier}-${randomId().slice(0, 6)}`;
    }
    usedIdentifiers.add(identifier);

    const isPureMarker = isReadOnlyMarker(block.marker);
    prompts.push({
      identifier,
      name: block.name,
      role: block.role,
      content: isPureMarker ? '' : block.text,
      system_prompt: isPureMarker || block.marker === 'post-history-instructions',
      marker: isPureMarker,
      injection_position: block.importedMeta?.injectionPosition ?? 0,
      injection_depth: block.importedMeta?.injectionDepth ?? 4,
    });
    order.push({
      identifier,
      enabled: block.enabled,
    });
  }

  const output: Record<string, unknown> = {
    name: preset.name,
    prompts,
    prompt_order: [
      {
        character_id: 100001,
        order,
      },
    ],
  };

  if (preset.samplers) {
    if (preset.samplers.temperature !== undefined) {
      output.temperature = preset.samplers.temperature;
    }
    if (preset.samplers.topP !== undefined) {
      output.top_p = preset.samplers.topP;
    }
    if (preset.samplers.presencePenalty !== undefined) {
      output.presence_penalty = preset.samplers.presencePenalty;
    }
    if (preset.samplers.frequencyPenalty !== undefined) {
      output.frequency_penalty = preset.samplers.frequencyPenalty;
    }
    if (preset.samplers.maxResponseTokens !== undefined) {
      output.openai_max_tokens = preset.samplers.maxResponseTokens;
    }
  }

  if (preset.regexScripts && preset.regexScripts.length > 0) {
    output.extensions = {
      regex_scripts: preset.regexScripts.map((script) => ({
        id: script.id,
        scriptName: script.scriptName,
        findRegex: script.findRegex,
        replaceString: script.replaceString,
        trimStrings: script.trimStrings.filter((line) => line.length > 0),
        placement: [...script.placement],
        disabled: script.disabled,
        markdownOnly: script.markdownOnly,
        promptOnly: script.promptOnly,
        runOnEdit: script.runOnEdit,
        substituteRegex: script.substituteRegex,
        minDepth: script.minDepth,
        maxDepth: script.maxDepth,
      })),
    };
  }

  return output;
}
