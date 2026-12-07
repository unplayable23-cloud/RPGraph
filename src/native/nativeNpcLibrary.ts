import { validateCharacterContainer, type Character } from '../characters/character';
import {
  browserNpcLibrarySnapshot,
  type NpcLibraryDiagnostic,
  type NpcLibraryEntry,
  type NpcLibraryFileSummary,
  type NpcLibrarySetInfo,
  type NpcLibrarySnapshot,
} from '../characters/npcLibrary';
import { BUNDLED_NPC_SET_ID, DEFAULT_NPC_SET_ID } from '../characters/npcLibrarySets';
import type { NpcSourcePreferences } from '../../shared/npcSourceSelection.cjs';
import { decryptFilePayload } from './fileEncryption';
import { nativeFileMetadata, type NativeFs } from './nativeFiles';
import { scanStorybookSources } from './nativeStorybookSources';

// Mirrors electron/npcLibrary.cjs, so a set made here is a set on the desktop.
const npcSetsSubdir = 'sets';
const npcSetMetadataFile = 'set.json';
const customNpcSetIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const reservedNpcSetIds = new Set<string>([DEFAULT_NPC_SET_ID, BUNDLED_NPC_SET_ID, npcSetsSubdir]);

export function isValidCustomNpcSetId(setId: unknown): setId is string {
  return typeof setId === 'string'
    && customNpcSetIdPattern.test(setId)
    && !reservedNpcSetIds.has(setId);
}

export function npcSetSlugFromName(name: unknown) {
  const cleaned = typeof name === 'string' ? name.trim() : '';
  if (!cleaned) throw new Error('Enter a name for the NPC set.');
  const slug = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return !slug || reservedNpcSetIds.has(slug) ? `set-${slug || 'custom'}` : slug;
}

export type NativeNpcLibraryOptions = {
  fs: NativeFs;
  root: string;
  /** Password for encrypted character containers; empty leaves them locked. */
  password?: string;
};

type ScanResult = {
  entries: NpcLibraryEntry[];
  files: NpcLibraryFileSummary[];
  diagnostics: NpcLibraryDiagnostic[];
  skipped: number;
  locked: number;
};

export function createNativeNpcLibrary(options: NativeNpcLibraryOptions) {
  const { fs, root } = options;
  let password = options.password ?? '';

  const userRoot = `${root}/npc-characters`;
  const setsRoot = `${userRoot}/${npcSetsSubdir}`;
  const preferencesPath = `${root}/npc-source-preferences.json`;
  let activeStorybookFileNames: string[] = [];
  let preferences: NpcSourcePreferences = {};
  let loadedPreferences = false;

  async function sourcePreferences() {
    if (loadedPreferences) return preferences;
    loadedPreferences = true;
    try {
      const parsed = JSON.parse(await fs.readFile(preferencesPath)) as NpcSourcePreferences;
      preferences = {
        origins: parsed.origins ?? {},
        priority: Array.isArray(parsed.priority) ? parsed.priority : [],
      };
    } catch {
      preferences = { origins: {}, priority: [] };
    }
    return preferences;
  }

  function setDirectory(setId?: string) {
    if (!setId || setId === DEFAULT_NPC_SET_ID) return userRoot;
    if (!isValidCustomNpcSetId(setId)) throw new Error(`Invalid NPC set id "${String(setId)}".`);
    return `${setsRoot}/${setId}`;
  }

  async function readSetName(setId: string) {
    try {
      const raw = await fs.readFile(`${setDirectory(setId)}/${npcSetMetadataFile}`);
      const parsed = JSON.parse(raw) as { name?: unknown };
      if (typeof parsed?.name === 'string' && parsed.name.trim()) return parsed.name.trim();
    } catch {
      // Missing or unreadable metadata falls back to the directory slug.
    }
    return setId;
  }

  async function writeSetName(setId: string, name: unknown) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) throw new Error('Enter a name for the NPC set.');
    const directory = setDirectory(setId);
    await fs.mkdir(directory);
    await fs.writeFile(`${directory}/${npcSetMetadataFile}`, `${JSON.stringify({ name: trimmed })}\n`);
    return trimmed;
  }

  async function scanSet(setId: string): Promise<ScanResult> {
    const directory = setDirectory(setId);
    const prefix = setId === DEFAULT_NPC_SET_ID ? '' : `${npcSetsSubdir}/${setId}/`;
    const result: ScanResult = { entries: [], files: [], diagnostics: [], skipped: 0, locked: 0 };

    await fs.mkdir(directory);
    const names = (await fs.readdir(directory))
      .filter((name) => name.toLowerCase().endsWith('.json') && name !== npcSetMetadataFile)
      .sort((left, right) => left.localeCompare(right));

    for (const name of names) {
      const fileName = `${prefix}${name}`;
      let stored: unknown;
      try {
        stored = JSON.parse(await fs.readFile(`${directory}/${name}`));
      } catch (error) {
        result.diagnostics.push({
          tier: 'user',
          fileName,
          code: 'invalid-json',
          message: error instanceof Error ? error.message : String(error),
        });
        result.skipped += 1;
        continue;
      }

      const metadata = nativeFileMetadata(stored);
      const encrypted = metadata.protection === 'encrypted';
      const summary: NpcLibraryFileSummary = {
        tier: 'user',
        fileName,
        setId,
        name: metadata.characterName ?? name.replace(/\.json$/i, ''),
        updatedAt: new Date(await fs.modifiedAt(`${directory}/${name}`)).toISOString(),
        storage: 'npc-characters',
        type: 'character-card',
        protection: encrypted ? 'encrypted' : 'plain',
        compatible: true,
        ...(metadata.formatVersion ? { formatVersion: metadata.formatVersion } : {}),
        ...(metadata.envelopeFormatVersion ? { envelopeFormatVersion: metadata.envelopeFormatVersion } : {}),
        ...(metadata.characterName ? { characterName: metadata.characterName } : {}),
      };

      // An encrypted container stays listed but locked until a password opens it.
      let container = stored;
      if (encrypted) {
        if (!password) {
          result.locked += 1;
          result.files.push({ ...summary, unlocked: false });
          continue;
        }
        try {
          container = await decryptFilePayload(stored, password);
        } catch (error) {
          result.locked += 1;
          result.files.push({ ...summary, unlocked: false });
          result.diagnostics.push({
            tier: 'user',
            fileName,
            code: 'invalid-container',
            message: error instanceof Error ? error.message : String(error),
          });
          continue;
        }
      }

      try {
        validateCharacterContainer(container);
      } catch (error) {
        result.diagnostics.push({
          tier: 'user',
          fileName,
          code: 'invalid-container',
          message: error instanceof Error ? error.message : String(error),
        });
        result.skipped += 1;
        result.files.push({ ...summary, compatible: false, ...(encrypted ? { unlocked: true } : {}) });
        continue;
      }

      const character = (container as { character: Character }).character;
      result.entries.push({ tier: 'user', source: `user:${fileName}`, fileName, setId, character });
      result.files.push({
        ...summary,
        name: character.name,
        characterName: character.name,
        ...(encrypted ? { unlocked: true } : {}),
      });
    }
    return result;
  }

  async function customSetIds() {
    const names = await fs.readdir(setsRoot);
    // readdir gives names only, so a stray file is filtered by the id pattern.
    return names.filter(isValidCustomNpcSetId).sort((left, right) => left.localeCompare(right));
  }

  async function snapshot(names?: string[]): Promise<NpcLibrarySnapshot> {
    if (Array.isArray(names)) {
      activeStorybookFileNames = names.filter((name): name is string => typeof name === 'string' && !!name);
    }
    // The bundled tier is already in the app bundle; reuse the browser scan.
    const bundled = await browserNpcLibrarySnapshot();
    const defaultScan = await scanSet(DEFAULT_NPC_SET_ID);
    const sets: NpcLibrarySetInfo[] = [{
      id: DEFAULT_NPC_SET_ID,
      name: 'Default',
      characterCount: defaultScan.entries.length,
      builtin: true,
    }];

    const entries = [...bundled.entries, ...defaultScan.entries];
    const files = [...bundled.files, ...defaultScan.files];
    const diagnostics = [...bundled.diagnostics, ...defaultScan.diagnostics];
    let skipped = defaultScan.skipped;
    let locked = defaultScan.locked;

    const storybooks = await scanStorybookSources(
      fs,
      root,
      activeStorybookFileNames,
      await sourcePreferences(),
    );
    entries.push(...storybooks.entries);
    files.push(...storybooks.files);
    diagnostics.push(...storybooks.diagnostics);
    skipped += storybooks.skipped;

    const custom: NpcLibrarySetInfo[] = [];
    for (const setId of await customSetIds()) {
      const scan = await scanSet(setId);
      custom.push({ id: setId, name: await readSetName(setId), characterCount: scan.entries.length });
      entries.push(...scan.entries);
      files.push(...scan.files);
      diagnostics.push(...scan.diagnostics);
      skipped += scan.skipped;
      locked += scan.locked;
    }
    custom.sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }));

    return {
      roots: {
        bundled: 'Bundled application resources',
        user: userRoot,
        storybooks: `${root}/files`,
      },
      entries,
      files,
      diagnostics,
      skipped,
      sets: [...sets, ...custom],
      publicationSources: storybooks.publicationSources,
      previewIndex: storybooks.previewIndex,
      protectedSources: locked + storybooks.protectedSources,
      activeStorybookFileNames: [...activeStorybookFileNames],
    };
  }

  async function preview() {
    const current = await snapshot();
    return {
      files: current.previewIndex ?? [],
      preferences: await sourcePreferences(),
      overriddenIds: current.entries
        .filter((entry) => entry.tier === 'user' || entry.tier === 'account')
        .map((entry) => entry.character.id),
    };
  }

  /**
   * Lets one stored file share its whole cast: it becomes the source of its
   * Storybook, and that Storybook wins characters other Storybooks also have.
   */
  async function preferSource(fileName: string) {
    if (typeof fileName !== 'string' || !fileName) throw new Error('Invalid NPC source.');
    const index = (await snapshot()).previewIndex ?? [];
    const file = index.find((entry) => entry.fileName === fileName);
    const books = file?.kind === 'storybook'
      ? [file.fileName]
      : file?.kind === 'session'
        ? file.sources.map((source) => source.storybookFileName)
        : [];
    if (!books.length) throw new Error('This file cannot share NPCs.');

    const current = await sourcePreferences();
    preferences = {
      origins: { ...current.origins, ...Object.fromEntries(books.map((book) => [book, fileName])) },
      priority: [...new Set([...books, ...(current.priority ?? [])])],
    };
    await fs.writeFile(preferencesPath, `${JSON.stringify(preferences)}
`);
    return snapshot();
  }

  async function uniqueSetId(name: unknown) {
    const base = npcSetSlugFromName(name);
    await fs.mkdir(setsRoot);
    const taken = new Set(await fs.readdir(setsRoot));
    if (!taken.has(base)) return base;
    for (let suffix = 2; ; suffix += 1) {
      const candidate = `${base.slice(0, 56)}-${suffix}`;
      if (!taken.has(candidate)) return candidate;
    }
  }

  async function createSet(name: string) {
    const setId = await uniqueSetId(name);
    const displayName = await writeSetName(setId, name);
    return {
      set: { id: setId, name: displayName, characterCount: 0 },
      snapshot: await snapshot(),
    };
  }

  async function duplicateSet(sourceSetId: string, newName?: string) {
    const sourceDirectory = setDirectory(sourceSetId);
    const sourceName = sourceSetId === DEFAULT_NPC_SET_ID ? 'Default' : await readSetName(sourceSetId);
    const setId = await uniqueSetId(newName ?? `${sourceName} copy`);
    const directory = setDirectory(setId);
    const displayName = await writeSetName(setId, newName ?? `${sourceName} copy`);

    let copied = 0;
    for (const fileName of await fs.readdir(sourceDirectory)) {
      if (!fileName.toLowerCase().endsWith('.json') || fileName === npcSetMetadataFile) continue;
      await fs.writeFile(`${directory}/${fileName}`, await fs.readFile(`${sourceDirectory}/${fileName}`));
      copied += 1;
    }
    return {
      set: { id: setId, name: displayName, characterCount: copied },
      snapshot: await snapshot(),
    };
  }

  async function renameSet(setId: string, newName: string) {
    if (!isValidCustomNpcSetId(setId)) throw new Error('Only a custom NPC set can be renamed.');
    const displayName = await writeSetName(setId, newName);
    const scan = await scanSet(setId);
    return {
      set: { id: setId, name: displayName, characterCount: scan.entries.length },
      snapshot: await snapshot(),
    };
  }

  async function deleteSet(setId: string) {
    if (!isValidCustomNpcSetId(setId)) throw new Error('Only a custom NPC set can be deleted.');
    await fs.removeDirectory(setDirectory(setId));
    return { snapshot: await snapshot() };
  }

  return {
    snapshot,
    preview,
    preferSource,
    setDirectory,
    createSet,
    duplicateSet,
    renameSet,
    deleteSet,
    setPassword: async (next: string) => {
      password = typeof next === 'string' ? next : '';
      return snapshot();
    },
  };
}
