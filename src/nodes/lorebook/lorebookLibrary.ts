export type LorebookScope = 'off' | 'story' | 'global';

export type SavedLorebookFileInfo = {
  fileName: string;
  name?: string;
};

export type LorebookCatalogItem = {
  fileName: string;
  displayName: string;
  scope: LorebookScope;
  missing: boolean;
};

const SCOPE_RANK: Record<LorebookScope, number> = {
  story: 0,
  global: 1,
  off: 2,
};

function fallbackDisplayName(fileName: string): string {
  return fileName.replace(/\.json$/i, '').replace(/[_-]+/g, ' ').trim() || fileName;
}

/**
 * Builds the SillyTavern-style scrollable catalog combining every lorebook
 * saved in RPGraph's files directory with any currently active story/global
 * references. Active books sort first (Story -> Global -> Off).
 */
export function buildLorebookCatalog(params: {
  savedFiles: readonly SavedLorebookFileInfo[];
  storyFileNames: readonly string[];
  globalFileNames: readonly string[];
  searchQuery?: string;
}): LorebookCatalogItem[] {
  const storySet = new Set(params.storyFileNames);
  const globalSet = new Set(params.globalFileNames.filter((name) => !storySet.has(name)));
  const savedByFileName = new Map<string, SavedLorebookFileInfo>();
  for (const file of params.savedFiles) {
    if (file.fileName?.trim()) {
      savedByFileName.set(file.fileName, file);
    }
  }

  const allFileNames = new Set<string>([
    ...savedByFileName.keys(),
    ...params.storyFileNames,
    ...params.globalFileNames,
  ]);

  const needle = (params.searchQuery ?? '').trim().toLocaleLowerCase();
  const items: LorebookCatalogItem[] = [];

  for (const fileName of allFileNames) {
    if (!fileName.trim()) continue;
    const saved = savedByFileName.get(fileName);
    const displayName = saved?.name?.trim() || fallbackDisplayName(fileName);
    const scope: LorebookScope = storySet.has(fileName)
      ? 'story'
      : globalSet.has(fileName)
        ? 'global'
        : 'off';

    if (
      needle &&
      !fileName.toLocaleLowerCase().includes(needle) &&
      !displayName.toLocaleLowerCase().includes(needle)
    ) {
      continue;
    }

    items.push({
      fileName,
      displayName,
      scope,
      missing: !saved,
    });
  }

  return items.sort(
    (left, right) =>
      SCOPE_RANK[left.scope] - SCOPE_RANK[right.scope] ||
      left.displayName.localeCompare(right.displayName, undefined, { sensitivity: 'base' }) ||
      left.fileName.localeCompare(right.fileName, undefined, { sensitivity: 'base' }),
  );
}

/**
 * Switches a lorebook between 'story', 'global', and 'off' without deleting
 * its underlying file from disk.
 */
export function applyLorebookScopeChange(params: {
  fileName: string;
  targetScope: LorebookScope;
  storyFileNames: readonly string[];
  globalFileNames: readonly string[];
}): {
  nextStoryFileNames: string[];
  nextGlobalFileNames: string[];
} {
  const { fileName, targetScope } = params;
  const storyWithout = params.storyFileNames.filter((name) => name !== fileName);
  const globalWithout = params.globalFileNames.filter((name) => name !== fileName);

  if (targetScope === 'story') {
    return {
      nextStoryFileNames: [...storyWithout, fileName],
      nextGlobalFileNames: globalWithout,
    };
  }
  if (targetScope === 'global') {
    return {
      nextStoryFileNames: storyWithout,
      nextGlobalFileNames: [...globalWithout, fileName],
    };
  }
  return {
    nextStoryFileNames: storyWithout,
    nextGlobalFileNames: globalWithout,
  };
}
