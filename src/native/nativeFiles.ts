import type { SavedFileSummary } from '../types';

/** The slice of a filesystem the native bridge needs. Small on purpose: tests
 *  supply an in-memory one and the Capacitor adapter stays a thin shim. */
export type NativeFs = {
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, contents: string) => Promise<void>;
  readdir: (path: string) => Promise<string[]>;
  modifiedAt: (path: string) => Promise<number>;
  mkdir: (path: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  /** Removes a directory and everything under it. */
  removeDirectory: (path: string) => Promise<void>;
  /** Moves a file or directory; the destination must not already exist. */
  rename: (from: string, to: string) => Promise<void>;
};

export type StoredFolder = NonNullable<SavedFileSummary['storage']>;

/** Mirrors the desktop layout under the app data root (electron/main.cjs). */
export const storedFolderPaths: Record<StoredFolder, string> = {
  files: 'files',
  saves: 'files/saves',
  lorebooks: 'files/lorebooks',
  characters: 'characters',
  'npc-characters': 'npc-characters',
  'account-npc-characters': 'npc-characters',
};

export function storedFolderPath(storage: StoredFolder | undefined) {
  return storedFolderPaths[storage ?? 'files'];
}

type Metadata = Omit<SavedFileSummary, 'fileName' | 'name' | 'updatedAt' | 'storage'>;

const unknownMetadata: Metadata = { type: 'unknown', protection: 'unknown', compatible: false };

const plainFormats: Record<string, SavedFileSummary['type']> = {
  'rpgraph-workflow': 'workflow',
  'rpgraph-session': 'session',
  'rpgraph-storybook': 'storybook',
  'rpgraph-character': 'character-card',
  'rpgraph-lorebook': 'lorebook',
};

const encryptedFormats: Record<string, SavedFileSummary['type']> = {
  'rpgraph-encrypted-workflow': 'workflow',
  'rpgraph-encrypted-session': 'session',
  'rpgraph-encrypted-storybook': 'storybook',
  'rpgraph-encrypted-character': 'character-card',
};

function text(value: unknown) {
  return typeof value === 'string' && value ? value : undefined;
}

/** Classifies a stored file the way the desktop's storedFileMetadata does. */
export function nativeFileMetadata(value: unknown): Metadata {
  if (!value || typeof value !== 'object') return unknownMetadata;
  const record = value as Record<string, unknown>;
  const format = text(record.format);
  if (!format) return unknownMetadata;

  const encrypted = encryptedFormats[format];
  if (encrypted) {
    const envelope: Metadata = { type: encrypted, protection: 'encrypted', compatible: true };
    const envelopeFormatVersion = text(record.envelopeFormatVersion);
    if (envelopeFormatVersion) envelope.envelopeFormatVersion = envelopeFormatVersion;
    const payloadFormatVersion = text(record.payloadFormatVersion);
    if (payloadFormatVersion) envelope.formatVersion = payloadFormatVersion;
    const name = text(record.characterName);
    if (name) envelope.characterName = name;
    if (typeof record.latestTurnNumber === 'number') envelope.latestTurnNumber = record.latestTurnNumber;
    return envelope;
  }
  const plain = plainFormats[format];
  if (!plain) return unknownMetadata;

  const metadata: Metadata = { type: plain, protection: 'plain', compatible: true };
  const formatVersion = text(record.version) ?? text(record.formatVersion);
  if (formatVersion) metadata.formatVersion = formatVersion;
  const description = text(record.description);
  if (description) metadata.description = description;
  const characterName = text(record.characterName) ?? text((record.character as Record<string, unknown>)?.name);
  if (characterName) metadata.characterName = characterName;
  const turns = (record.session as Record<string, unknown>)?.turns ?? record.turns;
  if (Array.isArray(turns) && turns.length > 0) metadata.latestTurnNumber = turns.length;
  return metadata;
}

export function storedJsonName(fileName: string) {
  return fileName.replace(/\.json$/i, '');
}

/** Rejects path traversal and nested names; stored files are flat per folder. */
export function validatedStoredFileName(fileName: unknown): string {
  const name = String(fileName ?? '').trim();
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
    throw new Error('Invalid file name.');
  }
  return name.toLowerCase().endsWith('.json') ? name : `${name}.json`;
}

export async function listStoredFiles(
  fs: NativeFs,
  root: string,
  storage: StoredFolder,
): Promise<SavedFileSummary[]> {
  const directory = `${root}/${storedFolderPath(storage)}`;
  await fs.mkdir(directory);
  const entries = await fs.readdir(directory);
  const files: SavedFileSummary[] = [];
  for (const entry of entries) {
    if (!entry.toLowerCase().endsWith('.json')) continue;
    const path = `${directory}/${entry}`;
    let metadata = unknownMetadata;
    try {
      metadata = nativeFileMetadata(JSON.parse(await fs.readFile(path)));
    } catch {
      // Unreadable or not JSON; it stays unknown rather than breaking the list.
    }
    files.push({
      fileName: entry,
      name: metadata.characterName ?? storedJsonName(entry),
      updatedAt: new Date(await fs.modifiedAt(path)).toISOString(),
      storage,
      ...metadata,
    });
  }
  return files;
}
