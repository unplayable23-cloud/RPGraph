import type { ReasoningCapabilities } from './reasoning.cjs';

// The model-list shapes the normalizers below produce. They live here, not in
// src/types.ts, because a shared declaration may not reach into src: these
// files are also compiled by the Node-only test project.

export type LmStudioModelInfo = {
  reasoning?: ReasoningCapabilities;
  id: string;
  name: string;
  type?: string;
  architecture?: string;
  vision: boolean;
  trainedForToolUse: boolean;
};

export type OllamaModelInfo = {
  reasoning?: ReasoningCapabilities;
  thinkingSupported?: boolean;
  id: string;
  name: string;
  vision: boolean;
  trainedForToolUse: boolean;
};

type LlamaCppModelStatus = 'unloaded' | 'loading' | 'loaded' | 'sleeping' | 'failed' | 'unknown';

export type LlamaCppModelInfo = {
  id: string;
  name: string;
  text: boolean;
  vision: boolean;
  status: LlamaCppModelStatus;
};

export type OpenRouterModelInfo = {
  reasoning?: ReasoningCapabilities;
  id: string;
  name: string;
  vision: boolean;
  text?: boolean;
  image?: boolean;
  voice?: boolean;
  inputModalities: string[];
  outputModalities: string[];
  supportedVoices: string[];
  supportedParameters: string[];
  contextLength?: number;
  pricing?: unknown;
};

export type GeminiModelInfo = OpenRouterModelInfo & {
  supportedGenerationMethods: string[];
};

export type CompositeModelInfo = OpenRouterModelInfo;

export type VeniceModelInfo = OpenRouterModelInfo & {
  type?: string;
};

export declare function lmStudioModelEntries(result: unknown): unknown[];

export declare function lmStudioNormalizedModel(model: unknown): LmStudioModelInfo | null;

/** The ids of the model instances LM Studio currently has in memory. */
export declare function lmStudioLoadedInstanceIds(result: unknown): string[];

export declare function ollamaModelId(model: unknown): string;

export declare function ollamaNormalizedModel(
  model: unknown,
  capabilities: string[],
  thinking?: unknown,
): OllamaModelInfo | null;

export declare function llamaCppModelEntries(result: unknown): unknown[];

export declare function llamaCppNormalizedModel(model: unknown): LlamaCppModelInfo | null;

export declare function openRouterNormalizedModel(model: unknown): OpenRouterModelInfo | null;

export declare function geminiModelId(model: unknown): string;

export declare function geminiNormalizedModel(model: unknown): GeminiModelInfo | null;

export declare function stringArray(value: unknown): string[];

/** True when an LM Studio catalogue entry is the model asked for, by any of
 *  the several keys LM Studio reports a model under. */
export declare function lmStudioEntryMatchesModel(entry: unknown, model: string): boolean;
