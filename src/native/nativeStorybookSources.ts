import {
  currentCharacterContainerVersion,
  validateCharacterPayload,
} from '../../shared/character-container.cjs';
import { formatVersionStatus } from '../../shared/formatVersionStatus.cjs';
import { rehydratedMediaJson } from '../../shared/mediaPool.cjs';
import {
  selectNpcSources,
  type NpcSourceIndexFile,
  type NpcSourcePreferences,
} from '../../shared/npcSourceSelection.cjs';
import { legacyStoryNpcIds } from '../../shared/storyNpcReferences.cjs';
import type { Character } from '../characters/character';
import type {
  NpcLibraryDiagnostic,
  NpcLibraryEntry,
  NpcLibraryFileSummary,
  NpcPublicationSource,
} from '../characters/npcLibrary';
import sessionVersions from '../session/formatVersions.json';
import storybookVersions from '../storybook/formatVersions.json';
import type { SocialPostRecord } from '../types';
import { storedFolderPath, type NativeFs } from './nativeFiles';

type Posts = SocialPostRecord[];

/** One Storybook state's playable cast, its publications and their images. */
type Source = {
  characters: Map<string, Character>;
  cast: Array<{ id: string; name: string }>;
  characterIds: string[];
  posts: Posts;
  gallery: Map<string, { image: NonNullable<Character['images']>[number]; ownerId: string }>;
  valid: boolean;
};

type Record_ = {
  fileName: string;
  kind: 'storybook' | 'session' | 'protected' | 'other';
  mtimeMs: number;
  size: number;
  updatedAt: string;
  name?: string;
  savedAt?: number;
  savedAtText?: string;
  participantIds?: string[];
  previewUnavailable?: boolean;
  sources: Map<string, Source>;
  diagnostics: NpcLibraryDiagnostic[];
};

export type StorybookScan = {
  entries: NpcLibraryEntry[];
  files: NpcLibraryFileSummary[];
  diagnostics: NpcLibraryDiagnostic[];
  publicationSources: NpcPublicationSource[];
  previewIndex: NpcSourceIndexFile[];
  protectedSources: number;
  skipped: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function diagnostic(
  fileName: string,
  code: NpcLibraryDiagnostic['code'],
  message: string,
): NpcLibraryDiagnostic {
  return { tier: 'saved-storybook', fileName, code, message };
}

const storybookVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Mirrors storybookMetadata in electron/storybookFormat.cjs. */
function storybookStatus(value: unknown) {
  if (typeof value !== 'string' || !storybookVersionPattern.test(value)) return 'invalid';
  if (value === storybookVersions.storybook) return 'current';
  const parse = (candidate: string) => candidate.split('.').map(Number);
  const [major, minor, patch] = parse(value);
  const [currentMajor, currentMinor, currentPatch] = parse(storybookVersions.storybook);
  const difference = major - currentMajor || minor - currentMinor || patch - currentPatch;
  return difference > 0 ? 'newer' : 'legacy';
}

function storybookUsable(value: Record<string, unknown>) {
  const status = storybookStatus(value.version);
  return value.format === 'rpgraph-storybook'
    && (status === 'current' || status === 'legacy')
    && Array.isArray(value.characters);
}

/** Mirrors sessionVersionsLoadable in electron/sessionFormat.cjs. */
function sessionUsable(session: Record<string, unknown>) {
  const workflow = session.workflow as { formatVersion?: string } | undefined;
  const status = formatVersionStatus(
    session.formatVersion,
    sessionVersions.session,
    sessionVersions.oldestLoadableSession,
  );
  if (status === 'current') return workflow?.formatVersion === sessionVersions.sessionWorkflow;
  return status === 'legacy'
    && ['current', 'legacy'].includes(
      formatVersionStatus(workflow?.formatVersion, sessionVersions.sessionWorkflow, '0.0'),
    );
}

function validSocialPost(post: unknown): post is SocialPostRecord {
  return isRecord(post) && typeof post.id === 'string' && !!post.id;
}

function openingHistoryPosts(storybook: Record<string, unknown>): Posts {
  const history = storybook.openingHistory as { turns?: unknown } | undefined;
  const turns = Array.isArray(history?.turns) ? history.turns : [];
  return turns.flatMap((turn) => {
    const record = turn as { input?: { messages?: unknown }; output?: { messages?: unknown } };
    return [record?.input?.messages, record?.output?.messages]
      .flatMap((messages) => (Array.isArray(messages) ? messages : []))
      .flatMap((message) => {
        const post = (message as { socialPost?: unknown })?.socialPost;
        return validSocialPost(post) ? [post] : [];
      });
  });
}

function timelinePosts(session: Record<string, unknown>): Posts {
  const timeline = Array.isArray(session.timeline) ? session.timeline : [];
  return timeline.flatMap((entry) => {
    const record = entry as { kind?: string; socialPost?: unknown };
    return record?.kind === 'message' && validSocialPost(record.socialPost) ? [record.socialPost] : [];
  });
}

/**
 * One publication source: the playable cast of a Storybook state plus the
 * publication records and referenced gallery images of that same state.
 */
function publicationSource(
  storybook: Record<string, unknown>,
  posts: Posts,
  fileName: string,
  diagnostics: NpcLibraryDiagnostic[],
): Source {
  const characters = storybook.characters as Array<Record<string, unknown>>;
  const source: Source = {
    characters: new Map(),
    cast: [],
    characterIds: characters.flatMap((character) => (typeof character?.id === 'string' ? [character.id] : [])),
    posts,
    gallery: new Map(),
    valid: true,
  };
  for (const character of characters) {
    if (character?.playable === false) continue;
    try {
      validateCharacterPayload(character);
      source.characters.set(character.id as string, character as unknown as Character);
    } catch (error) {
      diagnostics.push(diagnostic(fileName, 'invalid-container',
        `Invalid Storybook character: ${error instanceof Error ? error.message : String(error)}`));
      source.valid = false;
    }
  }
  source.cast = [...source.characters.values()].map((character) => ({ id: character.id, name: character.name }));

  const referenced = new Set(posts.flatMap((post) => (typeof post.imageId === 'string' ? [post.imageId] : [])));
  for (const character of characters) {
    const images = Array.isArray(character?.images) ? character.images : [];
    for (const image of images) {
      if (isRecord(image) && typeof image.id === 'string' && referenced.has(image.id) && !source.gallery.has(image.id)) {
        source.gallery.set(image.id, {
          image: image as NonNullable<Character['images']>[number],
          ownerId: character.id as string,
        });
      }
    }
  }
  return source;
}

/**
 * A save belongs to a stored Storybook only through the filename it recorded
 * for one Storybook node.
 */
function sessionStorybookAssociations(session: Record<string, unknown>) {
  const metadata = session.metadata as { storybookFileNames?: unknown } | undefined;
  const names = metadata?.storybookFileNames;
  const nodeIdsByFileName = new Map<string, string[]>();
  if (!isRecord(names)) return nodeIdsByFileName;
  for (const [nodeId, fileName] of Object.entries(names)) {
    if (typeof fileName !== 'string' || !fileName) continue;
    nodeIdsByFileName.set(fileName, [...(nodeIdsByFileName.get(fileName) ?? []), nodeId]);
  }
  return nodeIdsByFileName;
}

function readSessionSources(session: Record<string, unknown>, fileName: string, record: Record_) {
  const unusable = (message: string, code: NpcLibraryDiagnostic['code'] = 'unusable-source') =>
    record.diagnostics.push(diagnostic(fileName, code, message));

  if (!sessionUsable(session)) {
    unusable('Unsupported or malformed RP Save.', 'unsupported-version');
    return;
  }
  const savedAt = typeof session.savedAt === 'string' ? Date.parse(session.savedAt) : NaN;
  if (!Number.isFinite(savedAt)) {
    unusable('RP Save has no valid save time and is not used as a publication source.');
    return;
  }
  record.savedAt = savedAt;
  record.savedAtText = session.savedAt as string;
  record.name = typeof session.name === 'string' && session.name.trim() ? session.name.trim() : undefined;

  const runtime = (session.runtime as { current?: Record<string, unknown> } | undefined)?.current ?? {};
  const mediaData = (session.entities as { mediaData?: Record<string, string> } | undefined)?.mediaData;
  const timeline = Array.isArray(session.timeline) ? session.timeline : [];
  record.participantIds = [];
  try {
    const importsJson = runtime.importedNpcsJson;
    if (typeof importsJson === 'string') {
      const imports = JSON.parse(rehydratedMediaJson(importsJson, mediaData)) as Record<string, { character: unknown }>;
      record.participantIds.push(...legacyStoryNpcIds(
        timeline
          .filter((entry) => (entry as { kind?: string })?.kind === 'message')
          .map((entry) => {
            const message = entry as { phone?: Record<string, unknown> };
            return {
              ...(entry as object),
              phoneMessage: !!message.phone,
              phoneFromAccountId: message.phone?.fromAccountId,
              phoneToAccountId: message.phone?.toAccountId,
              phoneFrom: message.phone?.from,
              phoneTo: message.phone?.to,
            };
          }),
        Object.values(imports).map((entry) => entry.character as Character),
      ));
    }
    const participantsJson = runtime.npcParticipantsJson;
    if (typeof participantsJson === 'string') {
      record.participantIds.push(...Object.keys(JSON.parse(rehydratedMediaJson(participantsJson, mediaData))));
    }
  } catch {
    record.previewUnavailable = true;
  }

  const posts = timelinePosts(session);
  for (const [storybookFileName, nodeIds] of sessionStorybookAssociations(session)) {
    if (nodeIds.length !== 1) {
      unusable(
        `RP Save links several Storybook nodes to "${storybookFileName}" and is not used as its publication source.`,
        'ambiguous-source',
      );
      continue;
    }
    // The runtime state is the effective saved state; its media lives in the save's pool.
    const runtimeJson = (runtime.nodes as Record<string, { storybookJson?: unknown }> | undefined)?.[nodeIds[0]]?.storybookJson;
    const graph = (session.workflow as { graph?: { nodes?: Array<Record<string, unknown>> } } | undefined)?.graph;
    const fallback = graph?.nodes?.find((node) => node?.id === nodeIds[0]) as { data?: { storybookJson?: unknown } } | undefined;
    const json = typeof runtimeJson === 'string' ? runtimeJson : fallback?.data?.storybookJson;
    if (typeof json !== 'string' || !json) {
      unusable(`RP Save has no Storybook state for "${storybookFileName}".`);
      continue;
    }
    let storybook: Record<string, unknown>;
    try {
      storybook = JSON.parse(rehydratedMediaJson(json, mediaData)) as Record<string, unknown>;
    } catch (error) {
      unusable(
        `RP Save Storybook state for "${storybookFileName}" is unreadable: ${error instanceof Error ? error.message : String(error)}`,
        'missing-media',
      );
      continue;
    }
    if (!storybookUsable(storybook)) {
      unusable(
        `RP Save Storybook state for "${storybookFileName}" is unsupported or needs an update.`,
        'unsupported-version',
      );
      continue;
    }
    const source = publicationSource(storybook, posts, fileName, record.diagnostics);
    if (source.valid) record.sources.set(storybookFileName, source);
  }
}

async function readRecord(fs: NativeFs, path: string, fileName: string): Promise<Record_> {
  const contents = await fs.readFile(path);
  const record: Record_ = {
    fileName,
    kind: 'other',
    mtimeMs: await fs.modifiedAt(path),
    size: contents.length,
    updatedAt: new Date(await fs.modifiedAt(path)).toISOString(),
    sources: new Map(),
    diagnostics: [],
  };

  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch (error) {
    record.diagnostics.push(diagnostic(fileName, 'invalid-json', String(error)));
    return record;
  }
  if (!isRecord(value)) return record;

  // Storybooks and RP Saves are never decrypted, even with a password at hand.
  if (value.format === 'rpgraph-encrypted-storybook' || value.format === 'rpgraph-encrypted-session') {
    record.kind = 'protected';
    return record;
  }
  if (value.format === 'rpgraph-session') {
    record.kind = 'session';
    readSessionSources(value, fileName, record);
    if (record.sources.size && !record.name) record.name = fileName.replace(/\.json$/i, '');
    return record;
  }
  if (value.format !== 'rpgraph-storybook') return record;
  if (!storybookUsable(value)) {
    record.diagnostics.push(diagnostic(fileName, 'invalid-container', 'Unsupported or malformed Storybook.'));
    return record;
  }
  record.kind = 'storybook';
  const history = value.openingHistory as { npcParticipants?: object } | undefined;
  record.participantIds = Object.keys(history?.npcParticipants ?? {});
  record.name = fileName.replace(/\.json$/i, '');
  record.sources.set(fileName, publicationSource(value, openingHistoryPosts(value), fileName, record.diagnostics));
  return record;
}

/** Compact metadata the pure selection step works on. */
function sourceIndex(records: Record_[]): NpcSourceIndexFile[] {
  return records.map((record) => ({
    fileName: record.fileName,
    kind: record.kind,
    mtimeMs: record.mtimeMs,
    savedAt: record.savedAt,
    participantIds: record.participantIds,
    previewUnavailable: record.previewUnavailable,
    sources: [...record.sources].map(([storybookFileName, source]) => ({
      storybookFileName,
      characters: source.cast,
      characterIds: source.characterIds,
    })),
  }));
}

/**
 * Scans the stored Storybooks and RP Saves, pairs each Storybook with the save
 * that should provide its cast, and resolves characters that several Storybooks
 * offer. Storybooks live in files/ and saves in files/saves/, so both feed one
 * records list; a lineage only exists across the two.
 *
 * shortcut: no record cache, so every refresh re-reads every file. The desktop
 * caches by mtime; revisit if a large library feels slow on a device.
 */
export async function scanStorybookSources(
  fs: NativeFs,
  root: string,
  activeStorybookFileNames: string[] = [],
  preferences: NpcSourcePreferences = {},
): Promise<StorybookScan> {
  const result: StorybookScan = {
    entries: [],
    files: [],
    diagnostics: [],
    publicationSources: [],
    previewIndex: [],
    protectedSources: 0,
    skipped: 0,
  };

  const records: Record_[] = [];
  for (const storage of ['files', 'saves'] as const) {
    const directory = `${root}/${storedFolderPath(storage)}`;
    await fs.mkdir(directory);
    const names = (await fs.readdir(directory))
      .filter((name) => name.toLowerCase().endsWith('.json'))
      .sort((left, right) => left.localeCompare(right));
    for (const name of names) {
      try {
        const record = await readRecord(fs, `${directory}/${name}`, name);
        if (record.kind === 'protected') result.protectedSources += 1;
        records.push(record);
      } catch (error) {
        result.diagnostics.push(diagnostic(name, 'directory-error',
          error instanceof Error ? error.message : String(error)));
      }
    }
  }

  result.previewIndex = sourceIndex(records);
  const byName = new Map(records.map((record) => [record.fileName, record]));

  for (const selection of selectNpcSources(result.previewIndex, activeStorybookFileNames, preferences)) {
    const storybook = byName.get(selection.storybookFileName);
    const origin = byName.get(selection.originFileName);
    const ids = selection.characters.map((character) => character.id);
    if (!storybook || !origin || ids.length === 0) continue;

    const source = origin.sources.get(storybook.fileName);
    if (!source) continue;
    const shipped = ids.filter((id) => source.characters.has(id));
    if (shipped.length === 0) continue;

    const fromSave = origin !== storybook;
    result.publicationSources.push({
      key: storybook.fileName,
      revision: [storybook.mtimeMs, storybook.size, origin.fileName, origin.mtimeMs, origin.size].join(':'),
      storybookFileName: storybook.fileName,
      storybookName: storybook.name ?? storybook.fileName,
      kind: fromSave ? 'save' : 'storybook',
      ...(fromSave
        ? { saveFileName: origin.fileName, saveName: origin.name, savedAt: origin.savedAtText }
        : {}),
      posts: source.posts,
      // Winners carry their own galleries; ship only referenced images owned by others.
      gallery: [...source.gallery.values()]
        .filter(({ ownerId }) => !shipped.includes(ownerId))
        .map(({ image }) => image),
    });

    for (const id of shipped) {
      const character = source.characters.get(id)!;
      const fileName = `${storybook.fileName}#${id}`;
      result.entries.push({
        tier: 'saved-storybook',
        source: `saved-storybook:${fileName}`,
        fileName,
        character,
        publicationSource: storybook.fileName,
      });
      result.files.push({
        tier: 'saved-storybook',
        fileName,
        name: character.name,
        updatedAt: storybook.updatedAt,
        type: 'character-card',
        protection: 'plain',
        formatVersion: currentCharacterContainerVersion,
        compatible: true,
      });
    }
  }

  for (const record of records) {
    result.diagnostics.push(...record.diagnostics);
  }
  return result;
}
