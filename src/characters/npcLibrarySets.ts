import { isStorybookSourceNode } from '../storybook/runtime';
import type { WorkflowNode } from '../types';
import type { NpcLibrarySetInfo, NpcLibrarySnapshot } from './npcLibrary';

export const DEFAULT_NPC_SET_ID = 'default';
export const BUNDLED_NPC_SET_ID = 'bundled';

export type StorybookNpcSetSelection = {
  /** User/custom set IDs active for this Storybook (e.g. ['default'], ['youngstown']). */
  includedSetIds: string[];
  /** Whether the ~60 bundled built-in NPCs are active for this Storybook. */
  includeBundled: boolean;
  /** Whether characters from other saved Storybooks are active for this Storybook. */
  includeExternalStorybooks: boolean;
  /** Which user/custom set new or auto-captured NPCs save into. */
  saveTargetSetId: string;
};

export type NpcSetSelectionByStorybook = Record<string, StorybookNpcSetSelection>;

export function defaultStorybookNpcSetSelection(): StorybookNpcSetSelection {
  return {
    includedSetIds: [DEFAULT_NPC_SET_ID],
    includeBundled: true,
    includeExternalStorybooks: true,
    saveTargetSetId: DEFAULT_NPC_SET_ID,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function isValidStorybookNpcSetSelection(value: unknown): value is StorybookNpcSetSelection {
  if (!isRecord(value)) return false;
  return (
    Array.isArray(value.includedSetIds) &&
    value.includedSetIds.every((id) => typeof id === 'string') &&
    typeof value.includeBundled === 'boolean' &&
    typeof value.includeExternalStorybooks === 'boolean' &&
    typeof value.saveTargetSetId === 'string'
  );
}

export function normalizeStorybookNpcSetSelection(
  value: unknown,
  availableSets?: readonly NpcLibrarySetInfo[],
): StorybookNpcSetSelection {
  const defaults = defaultStorybookNpcSetSelection();
  if (!isRecord(value)) return defaults;

  const availableIds = availableSets?.length
    ? new Set(availableSets.map((set) => set.id))
    : undefined;

  const rawIncluded = Array.isArray(value.includedSetIds)
    ? value.includedSetIds.filter((id): id is string => typeof id === 'string' && !!id.trim())
    : defaults.includedSetIds;
  const dedupedIncluded = Array.from(new Set(rawIncluded)).filter(
    (id) => !availableIds || availableIds.has(id),
  );

  const includeBundled =
    typeof value.includeBundled === 'boolean' ? value.includeBundled : defaults.includeBundled;
  const includeExternalStorybooks =
    typeof value.includeExternalStorybooks === 'boolean'
      ? value.includeExternalStorybooks
      : defaults.includeExternalStorybooks;

  const rawTarget = typeof value.saveTargetSetId === 'string' ? value.saveTargetSetId.trim() : '';
  const saveTargetSetId =
    rawTarget && (!availableIds || availableIds.has(rawTarget))
      ? rawTarget
      : dedupedIncluded[0] ?? DEFAULT_NPC_SET_ID;

  return {
    includedSetIds: dedupedIncluded,
    includeBundled,
    includeExternalStorybooks,
    saveTargetSetId,
  };
}

export function parseNpcSetSelectionByStorybook(value: unknown): NpcSetSelectionByStorybook {
  if (!isRecord(value)) return {};
  const result: NpcSetSelectionByStorybook = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!key.trim() || !isRecord(entry)) continue;
    result[key] = normalizeStorybookNpcSetSelection(entry);
  }
  return result;
}

export function isNpcSetSelectionByStorybook(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  return Object.values(value).every((entry) => isValidStorybookNpcSetSelection(entry));
}

function parseStorybookTitle(storybookJson?: string): string {
  if (!storybookJson?.trim()) return '';
  try {
    const parsed = JSON.parse(storybookJson) as { name?: unknown; title?: unknown };
    const title = typeof parsed.name === 'string'
      ? parsed.name.trim()
      : typeof parsed.title === 'string'
        ? parsed.title.trim()
        : '';
    return title;
  } catch {
    return '';
  }
}

/**
 * Stable lookup key for the active Storybook(s) so each Storybook remembers
 * its own chosen NPC sets.
 */
export function storybookNpcSetKey(
  activeStorybookFileNames: readonly string[],
  nodes: readonly WorkflowNode[],
): string {
  const fileNames = [...new Set(activeStorybookFileNames.map((name) => name.trim()).filter(Boolean))].sort();
  if (fileNames.length > 0) {
    return `file:${fileNames.join('|').toLowerCase()}`;
  }
  const titles = nodes
    .filter(isStorybookSourceNode)
    .map((node) => parseStorybookTitle(node.data.storybookJson))
    .filter(Boolean)
    .sort();
  if (titles.length > 0) {
    return `title:${titles.join('|').toLowerCase()}`;
  }
  return DEFAULT_NPC_SET_ID;
}

export function storybookNpcSetDisplayName(
  activeStorybookFileNames: readonly string[],
  nodes: readonly WorkflowNode[],
): string {
  const titles = nodes
    .filter(isStorybookSourceNode)
    .map((node) => parseStorybookTitle(node.data.storybookJson))
    .filter(Boolean);
  if (titles.length > 0) {
    return titles.join(' + ');
  }
  const fileNames = activeStorybookFileNames
    .map((name) => name.trim().replace(/\.json$/i, ''))
    .filter(Boolean);
  if (fileNames.length > 0) {
    return fileNames.join(' + ');
  }
  return 'Current Workspace';
}

/**
 * Applies the active Storybook's NPC set selection to a library snapshot.
 * Preserves `sets` and `roots` so management controls always see every set.
 */
export function filterNpcLibrarySnapshotForSelection(
  snapshot: NpcLibrarySnapshot | null,
  selection: StorybookNpcSetSelection,
): NpcLibrarySnapshot | null {
  if (!snapshot) return null;
  const includedSetIds = new Set(selection.includedSetIds);

  const keepItem = (item: { tier: 'bundled' | 'saved-storybook' | 'user' | 'account'; setId?: string }) => {
    if (item.tier === 'bundled') return selection.includeBundled;
    if (item.tier === 'saved-storybook') return selection.includeExternalStorybooks;
    if (item.tier === 'user') return includedSetIds.has(item.setId ?? DEFAULT_NPC_SET_ID);
    return true;
  };

  return {
    ...snapshot,
    entries: Array.isArray(snapshot.entries) ? snapshot.entries.filter(keepItem) : [],
    files: Array.isArray(snapshot.files) ? snapshot.files.filter(keepItem) : [],
  };
}
