import type { LoreDiagnostic } from '../../lorebook/engine';
import type { Lorebook } from '../../lorebook/lorebookTypes';

export const defaultLorebookSectionLabel = '[World Lore]';

export type LorebookInjectionSettings = {
  /** Section label for the injected lore block. */
  sectionLabel: string;
  /** Include the before-context block in the output. */
  includeBeforeContext: boolean;
  /** Include the after-context block in the output. */
  includeAfterContext: boolean;
};

export const defaultLorebookInjectionSettings: LorebookInjectionSettings = {
  sectionLabel: defaultLorebookSectionLabel,
  includeBeforeContext: true,
  includeAfterContext: true,
};

export function lorebookInjectionSettings(value: unknown): LorebookInjectionSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...defaultLorebookInjectionSettings };
  }
  const record = value as Record<string, unknown>;
  return {
    sectionLabel: typeof record.sectionLabel === 'string' && record.sectionLabel.trim()
      ? record.sectionLabel
      : defaultLorebookInjectionSettings.sectionLabel,
    includeBeforeContext: typeof record.includeBeforeContext === 'boolean' ? record.includeBeforeContext : true,
    includeAfterContext: typeof record.includeAfterContext === 'boolean' ? record.includeAfterContext : true,
  };
}

/** Lorebook file references stored on the node (story scope: session metadata restores these). */
export function lorebookFileNames(data: { lorebookFileNames?: string[] }): string[] {
  return Array.isArray(data.lorebookFileNames)
    ? data.lorebookFileNames.filter((name) => typeof name === 'string' && name.trim())
    : [];
}

/**
 * Global lorebook file references stored on the node itself. These persist in
 * the workflow (not session metadata), so they apply across stories that use
 * the same workflow. Global books activate after story books and are
 * deduplicated against already-injected content.
 */
export function lorebookGlobalFileNames(data: { lorebookGlobalFileNames?: string[] }): string[] {
  return Array.isArray(data.lorebookGlobalFileNames)
    ? data.lorebookGlobalFileNames.filter((name) => typeof name === 'string' && name.trim())
    : [];
}

/** Renders the activation result as the node's formatted-text output. */
export function lorebookInjectionText(
  result: { beforeContext: string[]; afterContext: string[] },
  settings: LorebookInjectionSettings,
): string {
  const blocks: string[] = [];
  if (settings.includeBeforeContext && result.beforeContext.length > 0) {
    blocks.push([settings.sectionLabel, ...result.beforeContext].join('\n'));
  }
  if (settings.includeAfterContext && result.afterContext.length > 0) {
    blocks.push([settings.sectionLabel, ...result.afterContext].join('\n'));
  }
  return blocks.join('\n\n');
}

/** Compact activation summary for the node card preview. */
export function lorebookActivationSummary(
  books: Lorebook[],
  diagnostics: LoreDiagnostic[],
  usedTokens: number,
  budget: number,
): string {
  const total = books.reduce((acc, book) => acc + book.entries.length, 0);
  const activated = diagnostics.filter((entry) => entry.status === 'activated').length;
  if (total === 0) {
    return 'No lorebook loaded';
  }
  if (activated === 0) {
    return `No entries activated (0 of ${total})`;
  }
  return `${activated} of ${total} entries activated (~${usedTokens}/${budget} tokens)`;
}
