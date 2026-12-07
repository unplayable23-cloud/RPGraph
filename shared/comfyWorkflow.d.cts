export type ComfyWorkflowRole = 'image' | 'voice';

export type ComfyPrompt = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

export type ComfyInspection = {
  ok: boolean;
  supportsImageReferences?: boolean;
  format: 'api' | 'ui' | 'unknown';
  role: ComfyWorkflowRole;
  modelSource: 'checkpoint' | 'diffusion_model' | 'both' | 'missing';
  placeholders: string[];
  missing: string[];
  workflowPath?: string;
  fileName?: string;
};

export declare function comfyWorkflowRole(role: unknown): ComfyWorkflowRole;

export declare function isComfyApiPrompt(value: unknown): boolean;

export declare function comfyDimension(value: unknown, fallback: number): number;

export declare function extractComfyWorkflowPlaceholders(value: unknown, placeholders?: Set<string>): Set<string>;

export declare function comfyWorkflowInspection(
  value: unknown,
  workflowPath?: string,
  role?: ComfyWorkflowRole,
): ComfyInspection;

/** Throws with the missing pieces listed when the workflow cannot be run. */
export declare function assertComfyWorkflowCompatible(
  value: unknown,
  workflowPath?: string,
  role?: ComfyWorkflowRole,
): ComfyInspection;

export declare function comfyPromptFromWorkflow(value: unknown): ComfyPrompt;

export declare function replaceComfyWorkflowPlaceholders<T>(value: T, variables: Record<string, unknown>): T;

export declare function comfyWorkflowVariables(request: unknown): Record<string, unknown>;

export declare function withTempOutputs(
  workflow: ComfyPrompt,
  saveNodeTypes: Set<string>,
  previewNodeType: string,
): ComfyPrompt;

export declare function withRandomizedComfySeeds(workflow: ComfyPrompt): ComfyPrompt;

export declare function comfyWorkflowFileName(workflowPath: unknown): string;

export declare function supportsComfyImageReferences(workflow: unknown): boolean;

export declare function prepareComfyImageReferences(
  workflow: ComfyPrompt,
  references: string[] | undefined,
  upload: (dataUrl: string) => Promise<string>,
): Promise<ComfyPrompt>;

export type ComfyOutputFile = {
  nodeId: string;
  filename: string;
  subfolder: string;
  type: string;
};

export declare const comfyImageSaveNodeTypes: Set<string>;

export declare const comfyAudioSaveNodeTypes: Set<string>;

export declare function comfyAudioMimeType(filename: unknown): string;

/** '' when the prompt did not fail, otherwise the node and exception message. */
export declare function comfyHistoryErrorDetail(promptId: string, history: unknown): string;

export declare function comfyHistoryOutputFiles(
  promptId: string,
  history: unknown,
  outputKey: 'images' | 'audio',
): ComfyOutputFile[];

/** The instruction given to an LLM asked to make a workflow RPGraph-compatible. */
export declare function comfyWorkflowRepairPrompt(workflowJson: string, inspection: ComfyInspection): string;

export declare function comfyVoiceWorkflowRepairPrompt(workflowJson: string, inspection: ComfyInspection): string;

export declare function extractJsonValueFromText(text: unknown): unknown;

export declare function extractJsonObjectFromText(text: unknown): Record<string, unknown>;

/** Applies an RFC 6902 patch to a copy of the document. */
export declare function applyJsonPatchDocument(document: unknown, patch: unknown[]): unknown;
