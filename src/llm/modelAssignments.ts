import type { WorkflowNodeData } from '../types';

// Model assignments are app-wide: every workflow resolves its LLM nodes
// through these slots instead of storing its own provider choice.

export type ModelTier = 'main' | 'helper';

export type ModelAssignments = {
  /** Preset used by every main slot without an override. */
  main?: string;
  /** Preset used by every helper slot without an override. */
  helper?: string;
  /** Image generation preset for the image assistant. */
  image?: string;
  /** Per-slot overrides, keyed by `ModelSlot.key`. */
  slots: Record<string, string>;
};

export type ModelSlot = {
  key: string;
  tier: ModelTier;
  label: string;
  description: string;
  /** Workflow node type whose `connectionId` follows this slot; absent for app-level assistants. */
  nodeType?: WorkflowNodeData['nodeType'];
};

export const assistantsModelSlotKey = 'assistants';

export const modelSlots: readonly ModelSlot[] = [
  {
    key: 'llm-prompt-switch',
    tier: 'main',
    label: 'LLM Prompt Switch',
    description: 'LLM Prompt Switch node. Writes the roleplay response.',
    nodeType: 'llm-prompt-switch',
  },
  {
    key: 'llm-prompt',
    tier: 'main',
    label: 'LLM Prompt',
    description: 'LLM Prompt node. Custom generation steps.',
    nodeType: 'llm-prompt',
  },
  {
    key: 'rp-storybook',
    tier: 'main',
    label: 'Storybook Assistant',
    description: 'RP Storybook node. Storybook chat and SillyTavern import.',
    nodeType: 'rp-storybook',
  },
  {
    key: 'context-compression',
    tier: 'main',
    label: 'Context Compression',
    description: 'Context Compression node. Summarizes older context when the budget is reached.',
    nodeType: 'context-compression',
  },
  {
    key: assistantsModelSlotKey,
    tier: 'main',
    label: 'Assistants',
    description: 'Workflow, node, character, custom node and image prompt assistants.',
  },
  {
    key: 'input',
    tier: 'helper',
    label: 'Input Translator',
    description: 'User Input node. Translates your message.',
    nodeType: 'input',
  },
  {
    key: 'output',
    tier: 'helper',
    label: 'Output Translator & Speakers',
    description: 'RP Output node. Translates the response and detects speakers.',
    nodeType: 'output',
  },
  {
    key: 'history',
    tier: 'helper',
    label: 'RP Time Tracking',
    description: 'Chat History node. Advances the in-story time.',
    nodeType: 'history',
  },
  {
    key: 'event-manager',
    tier: 'helper',
    label: 'Event Manager',
    description: 'Event Manager node. Updates events and appointments.',
    nodeType: 'event-manager',
  },
  {
    key: 'character-stats',
    tier: 'helper',
    label: 'Character Stats',
    description: 'Character Stats Tracker node. Updates character stats.',
    nodeType: 'character-stats',
  },
  {
    key: 'llm-decision',
    tier: 'helper',
    label: 'LLM Decision',
    description: 'LLM Decision node. Answers questions as bool, text or number.',
    nodeType: 'llm-decision',
  },
  {
    key: 'custom',
    tier: 'helper',
    label: 'Custom Node',
    description: 'Custom nodes. LLM calls made by assistant-built nodes.',
    nodeType: 'custom',
  },
  {
    key: 'phone-apps',
    tier: 'helper',
    label: 'ChatGPD',
    description: 'Phone Apps node. The in-phone ChatGPD chat.',
    nodeType: 'phone-apps',
  },
  {
    key: 'laptop-browser',
    tier: 'helper',
    label: 'Laptop Browser',
    description: 'Laptop browser. Writes the web pages; a stronger model makes better ones.',
  },
];

const modelSlotsByKey = new Map(modelSlots.map((slot) => [slot.key, slot]));

export function modelSlotForNode(nodeType: WorkflowNodeData['nodeType']) {
  return modelSlots.find((slot) => slot.nodeType === nodeType);
}

export const emptyModelAssignments: ModelAssignments = { slots: {} };

export function normalizeModelAssignments(value: unknown): ModelAssignments {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return emptyModelAssignments;
  }
  const record = value as Partial<Record<keyof ModelAssignments, unknown>>;
  const slots: Record<string, string> = {};
  if (record.slots && typeof record.slots === 'object' && !Array.isArray(record.slots)) {
    for (const [key, connectionId] of Object.entries(record.slots)) {
      if (modelSlotsByKey.has(key) && typeof connectionId === 'string' && connectionId) {
        slots[key] = connectionId;
      }
    }
  }
  return {
    ...(typeof record.main === 'string' && record.main ? { main: record.main } : {}),
    ...(typeof record.helper === 'string' && record.helper ? { helper: record.helper } : {}),
    ...(typeof record.image === 'string' && record.image ? { image: record.image } : {}),
    slots,
  };
}

export function isModelAssignments(value: unknown) {
  return value === undefined || (!!value && typeof value === 'object' && !Array.isArray(value));
}

/** Preset used by a tier; falls back to the app default when unset or deleted. */
export function resolveTierConnectionId(
  assignments: ModelAssignments,
  tier: ModelTier,
  llmConnectionIds: ReadonlySet<string>,
  fallbackConnectionId: string,
) {
  const id = assignments[tier];
  return id && llmConnectionIds.has(id) ? id : fallbackConnectionId;
}

export function resolveSlotConnectionId(
  assignments: ModelAssignments,
  key: string,
  llmConnectionIds: ReadonlySet<string>,
  fallbackConnectionId: string,
) {
  const override = assignments.slots[key];
  if (override && llmConnectionIds.has(override)) {
    return override;
  }
  const tier = modelSlotsByKey.get(key)?.tier ?? 'helper';
  return resolveTierConnectionId(assignments, tier, llmConnectionIds, fallbackConnectionId);
}

/**
 * Stores a slot choice. Choosing the tier's preset removes the override so the
 * slot keeps following later tier changes.
 */
export function assignSlotConnection(
  assignments: ModelAssignments,
  key: string,
  connectionId: string | undefined,
  llmConnectionIds: ReadonlySet<string>,
  fallbackConnectionId: string,
): ModelAssignments {
  const slot = modelSlotsByKey.get(key);
  if (!slot) {
    return assignments;
  }
  const { [key]: _removed, ...rest } = assignments.slots;
  const tierId = resolveTierConnectionId(assignments, slot.tier, llmConnectionIds, fallbackConnectionId);
  if (!connectionId || connectionId === tierId) {
    return key in assignments.slots ? { ...assignments, slots: rest } : assignments;
  }
  if (assignments.slots[key] === connectionId) {
    return assignments;
  }
  return { ...assignments, slots: { ...rest, [key]: connectionId } };
}

/** Sets a tier preset and clears that tier's overrides ("apply to all"). */
export function assignTierConnection(
  assignments: ModelAssignments,
  tier: ModelTier,
  connectionId: string,
  clearOverrides: boolean,
): ModelAssignments {
  const slots = clearOverrides
    ? Object.fromEntries(
        Object.entries(assignments.slots).filter(([key]) => modelSlotsByKey.get(key)?.tier !== tier),
      )
    : assignments.slots;
  return { ...assignments, [tier]: connectionId, slots };
}

/**
 * Returns the node data patch that makes a node show its assigned presets, or
 * undefined when it already does.
 */
export function assignedNodeConnectionPatch(
  data: WorkflowNodeData,
  assignments: ModelAssignments,
  llmConnectionIds: ReadonlySet<string>,
  fallbackConnectionId: string,
): Partial<WorkflowNodeData> | undefined {
  if (data.kind !== undefined) {
    return undefined;
  }
  const slot = modelSlotForNode(data.nodeType);
  if (!slot) {
    return undefined;
  }
  const id = resolveSlotConnectionId(assignments, slot.key, llmConnectionIds, fallbackConnectionId);
  return data.connectionId === id ? undefined : { connectionId: id };
}
