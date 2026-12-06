import { activateLore, activateLoreWithScopes, type LoreActivationResult, type LoreScanInput } from '../../lorebook/engine';
import { importStWorldInfo } from '../../lorebook/importExport';
import { normalizeLorebook } from '../../lorebook/model';
import type { Lorebook } from '../../lorebook/lorebookTypes';
import { isStorybookSourceNode, storyCharactersFromNodes } from '../../storybook/runtime';
import { parseNodeStorybookJson } from '../../nodes/rp-storybook/model';
import type { MessageRecord, WorkflowNode } from '../../types';
import type { ExecuteContext } from '../types';
import { lorebookActivationSummary, lorebookFileNames, lorebookGlobalFileNames, lorebookInjectionSettings, lorebookInjectionText } from './model';

/** Per-run lorebook-file cache so multiple pulls load each file once. */
const fileCache = new Map<string, Lorebook>();

export function resetLorebookFileCache() {
  fileCache.clear();
}

/** Loads a lorebook JSON payload (native or ST World Info) with caching. */
export function loadLorebookFromText(text: string, fileName: string): Lorebook {
  const cached = fileCache.get(`${fileName}:${text.length}`);
  if (cached) {
    return cached;
  }
  const parsed = JSON.parse(text) as unknown;
  const lorebook = parsed && typeof parsed === 'object' && (parsed as { format?: string }).format === 'rpgraph-lorebook'
    ? normalizeLorebook(parsed)
    : importStWorldInfo(parsed, fileName).lorebook;
  fileCache.set(`${fileName}:${text.length}`, lorebook);
  return lorebook;
}

type LorebookFileLoader = (fileName: string) => Promise<string | null>;

/**
 * Executes the Lorebook node: builds the scan input from the ExecuteContext,
 * activates the referenced lorebooks, and emits the lore text.
 * No required input ports — the node is a pure source, so it can never form a
 * graph cycle with the context combiner it feeds.
 */
export async function executeLorebookNode(
  node: WorkflowNode,
  context: ExecuteContext,
  loadLorebookFile?: LorebookFileLoader,
): Promise<string> {
  if (context.sourceHandle === 'json') {
    return lorebookJsonText(node, context, loadLorebookFile);
  }
  const result = await activationFor(node, context, loadLorebookFile);
  const settings = lorebookInjectionSettings(node.data.lorebookInjectionSettings);
  const text = lorebookInjectionText(result, settings);
  context.updateRuntimeData(node.id, {
    preview: result.summary,
    fullText: text,
    lorebookStatus: result.summary,
    lorebookActivation: { diagnostics: result.diagnostics.slice(0, 500), usedTokens: result.usedTokens, budget: result.effectiveBudget },
    displayTokenBytesPerToken: context.textMetrics.bytesPerToken,
  });
  return text;
}

async function activationFor(
  node: WorkflowNode,
  context: ExecuteContext,
  loadLorebookFile?: LorebookFileLoader,
): Promise<LoreActivationResult & { summary: string }> {
  const storyFileNames = lorebookFileNames(node.data);
  const globalFileNames = lorebookGlobalFileNames(node.data);
  const storyBooks: Lorebook[] = [];
  const globalBooks: Lorebook[] = [];
  if (loadLorebookFile) {
    for (const fileName of storyFileNames) {
      try {
        const text = await loadLorebookFile(fileName);
        if (text !== null) {
          storyBooks.push(loadLorebookFromText(text, fileName));
        }
      } catch {
        // A missing or unreadable lorebook file is reported, never fatal.
      }
    }
    for (const fileName of globalFileNames) {
      try {
        const text = await loadLorebookFile(fileName);
        if (text !== null) {
          globalBooks.push(loadLorebookFromText(text, fileName));
        }
      } catch {
        // Global books are additive; a missing file never blocks the run.
      }
    }
  }
  const books = [...storyBooks, ...globalBooks];
  const scanInput = scanInputFromContext(node, context);
  const result = globalBooks.length > 0
    ? activateLoreWithScopes({
      storyBooks,
      globalBooks,
      input: scanInput,
      activationOptions: { countTokens: (text: string) => context.textMetrics.measure(text).tokens },
    })
    : activateLore(storyBooks, scanInput, {
      countTokens: (text) => context.textMetrics.measure(text).tokens,
    });
  return { ...result, summary: lorebookActivationSummary(books, result.diagnostics, result.usedTokens, result.effectiveBudget) };
}

async function lorebookJsonText(
  node: WorkflowNode,
  _context: ExecuteContext,
  loadLorebookFile?: LorebookFileLoader,
): Promise<string> {
  const fileNames = [...lorebookFileNames(node.data), ...lorebookGlobalFileNames(node.data)];
  const payload: Record<string, unknown> = {};
  if (loadLorebookFile) {
    for (const fileName of fileNames) {
      try {
        const text = await loadLorebookFile(fileName);
        if (text !== null) {
          payload[fileName] = JSON.parse(text);
        }
      } catch {
        // Reported by the runtime status; the JSON output keeps going.
      }
    }
  }
  return JSON.stringify(payload, null, 2);
}

/**
 * Builds the LoreScanInput from the ExecuteContext: the current visible input
 * first, then the most recent history messages (includeInHistory-filtered),
 * each name-prefixed like ST's scan buffer convention. Extra scan sources come
 * from the active Storybook when entries request them.
 */
export function scanInputFromContext(_node: WorkflowNode, context: ExecuteContext): LoreScanInput {
  const messages: string[] = [];
  if (context.visibleInput.trim()) {
    messages.push(context.visibleInput.trim());
  }
  const historyMessages = [...context.historyMessages]
    .reverse()
    .filter((message) => historyEligible(message));
  const seenCurrent = context.visibleInput.trim().length > 0;
  for (const message of historyMessages) {
    const text = (message.originalText || '').trim();
    if (!text) {
      continue;
    }
    // The current input already appears as the newest message when it was sent;
    // avoid duplicating it in the scan buffer.
    if (seenCurrent && text === context.visibleInput.trim() && messages.length === 1) {
      continue;
    }
    const speaker = message.speakerName?.trim();
    messages.push(speaker ? `${speaker}: ${text}` : text);
  }
  const storybookNodes = context.nodes.filter(isStorybookSourceNode);
  let scenarioText: string | undefined;
  let characterDescriptionText: string | undefined;
  let characterPersonalityText: string | undefined;
  for (const storybookNode of storybookNodes) {
    const storybook = parseNodeStorybookJson(storybookNode.data.storybookJson);
    if (!storybook) {
      continue;
    }
    const scenarioParts = [
      storybook.scenario.summary,
      storybook.scenario.currentSituation,
      storybook.scenario.openingSituation,
    ].map((part) => part?.trim()).filter(Boolean);
    if (scenarioParts.length > 0 && scenarioText === undefined) {
      scenarioText = scenarioParts.join('\n');
    }
    const descriptions = storybook.characters
      .map((character) => character.description?.trim())
      .filter(Boolean);
    if (descriptions.length > 0 && characterDescriptionText === undefined) {
      characterDescriptionText = descriptions.join('\n');
    }
    const personalities = storybook.characters
      .map((character) => character.personality?.trim())
      .filter(Boolean);
    if (personalities.length > 0 && characterPersonalityText === undefined) {
      characterPersonalityText = personalities.join('\n');
    }
  }
  const characters = storyCharactersFromNodes(context.nodes).map((character) => character.name);
  return {
    messages,
    scenarioText,
    characterDescriptionText,
    characterPersonalityText,
    characters,
    outputChannel: context.messageFormat ?? (context.phoneMessage ? 1 : 0),
  };
}

function historyEligible(message: MessageRecord) {
  return message.includeInHistory !== false && (message.role === 'user' || message.role === 'output');
}
