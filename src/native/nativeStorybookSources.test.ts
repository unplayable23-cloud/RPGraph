import { describe, expect, it } from 'vitest';

import sessionVersions from '../session/formatVersions.json';
import storybookVersions from '../storybook/formatVersions.json';
import type { NativeFs } from './nativeFiles';
import { scanStorybookSources } from './nativeStorybookSources';

function memoryFs(seed: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(seed));
  const times = new Map<string, number>();
  let clock = 1_700_000_000_000;
  for (const path of files.keys()) times.set(path, (clock += 1000));

  const fs: NativeFs = {
    readFile: async (path) => {
      const contents = files.get(path);
      if (contents === undefined) throw new Error(`ENOENT ${path}`);
      return contents;
    },
    writeFile: async (path, contents) => {
      files.set(path, contents);
      times.set(path, (clock += 1000));
    },
    readdir: async (path) => {
      const prefix = `${path}/`;
      const names = new Set<string>();
      for (const candidate of files.keys()) {
        if (!candidate.startsWith(prefix)) continue;
        names.add(candidate.slice(prefix.length).split('/')[0]);
      }
      return [...names];
    },
    modifiedAt: async (path) => times.get(path) ?? 0,
    mkdir: async () => {},
    remove: async (path) => { files.delete(path); },
    removeDirectory: async () => {},
    rename: async () => {},
  };
  return { fs, files, touch: (path: string) => times.set(path, (clock += 1000)) };
}

function character(id: string, name: string, images: Array<{ id: string }> = []) {
  return {
    id,
    name,
    description: '',
    personality: '',
    speechStyle: '',
    role: '',
    playable: true,
    images,
    relationships: [],
  };
}

function storybook(characters: ReturnType<typeof character>[], posts: Array<Record<string, unknown>> = []) {
  return {
    format: 'rpgraph-storybook',
    version: storybookVersions.storybook,
    characters,
    openingHistory: {
      npcParticipants: {},
      turns: [{ output: { messages: posts.map((socialPost) => ({ socialPost })) } }],
    },
  };
}

/** An RP Save that records `bookFileName` against one Storybook node. */
function save(options: {
  bookFileName: string;
  state: unknown;
  savedAt: string;
  name?: string;
  nodeIds?: string[];
  posts?: Array<Record<string, unknown>>;
}) {
  const nodeIds = options.nodeIds ?? ['node-1'];
  return {
    format: 'rpgraph-session',
    formatVersion: sessionVersions.session,
    name: options.name,
    savedAt: options.savedAt,
    workflow: { formatVersion: sessionVersions.sessionWorkflow, graph: { nodes: [] } },
    metadata: {
      storybookFileNames: Object.fromEntries(nodeIds.map((nodeId) => [nodeId, options.bookFileName])),
    },
    runtime: { current: { nodes: { [nodeIds[0]]: { storybookJson: JSON.stringify(options.state) } } } },
    entities: {},
    timeline: (options.posts ?? []).map((socialPost) => ({ kind: 'message', socialPost })),
  };
}

const json = (value: unknown) => JSON.stringify(value);

describe('storybook source scan', () => {
  it('provides a stored Storybook cast from the Storybook itself', async () => {
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook([character('nova', 'Nova')])),
    });

    const scan = await scanStorybookSources(fs, '');

    expect(scan.entries).toHaveLength(1);
    expect(scan.entries[0]).toMatchObject({
      tier: 'saved-storybook',
      fileName: 'Book.json#nova',
      publicationSource: 'Book.json',
    });
    expect(scan.publicationSources[0]).toMatchObject({
      key: 'Book.json',
      kind: 'storybook',
      storybookName: 'Book',
    });
    expect(scan.publicationSources[0].saveFileName).toBeUndefined();
  });

  it('prefers the newest RP Save of a Storybook over the Storybook itself', async () => {
    const state = storybook([character('nova', 'Nova Later')]);
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook([character('nova', 'Nova Original')])),
      '/files/saves/Older.json': json(save({
        bookFileName: 'Book.json',
        state: storybook([character('nova', 'Nova Older')]),
        savedAt: '2026-01-01T00:00:00.000Z',
        name: 'Older run',
      })),
      '/files/saves/Newer.json': json(save({
        bookFileName: 'Book.json',
        state,
        savedAt: '2026-06-01T00:00:00.000Z',
        name: 'Newer run',
      })),
    });

    const scan = await scanStorybookSources(fs, '');

    expect(scan.entries.map((entry) => entry.character.name)).toEqual(['Nova Later']);
    expect(scan.publicationSources[0]).toMatchObject({
      kind: 'save',
      saveFileName: 'Newer.json',
      saveName: 'Newer run',
      savedAt: '2026-06-01T00:00:00.000Z',
    });
  });

  it('leaves the active Storybook out, since it is not an external source', async () => {
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook([character('nova', 'Nova')])),
      '/files/Other.json': json(storybook([character('kai', 'Kai')])),
    });

    const scan = await scanStorybookSources(fs, '', ['Book.json']);

    expect(scan.entries.map((entry) => entry.character.name)).toEqual(['Kai']);
    expect(scan.publicationSources.map((source) => source.key)).toEqual(['Other.json']);
  });

  it('gives a character that two Storybooks share to only one of them', async () => {
    const { fs, touch } = memoryFs({
      '/files/Older.json': json(storybook([character('nova', 'Nova')])),
      '/files/Newer.json': json(storybook([character('nova', 'Nova'), character('kai', 'Kai')])),
    });
    // The newer Storybook file wins a shared character by default.
    touch('/files/Newer.json');

    const scan = await scanStorybookSources(fs, '');

    const shipped = scan.entries.map((entry) => entry.fileName).sort();
    expect(shipped).toEqual(['Newer.json#kai', 'Newer.json#nova']);
    expect(scan.publicationSources.map((source) => source.key)).toEqual(['Newer.json']);
  });

  it('never decrypts a protected Storybook or RP Save, and counts it', async () => {
    const { fs } = memoryFs({
      '/files/Locked.json': json({ format: 'rpgraph-encrypted-storybook', ciphertext: 'x' }),
      '/files/saves/Locked.json': json({ format: 'rpgraph-encrypted-session', ciphertext: 'x' }),
      '/files/Book.json': json(storybook([character('nova', 'Nova')])),
    });

    const scan = await scanStorybookSources(fs, '');

    expect(scan.protectedSources).toBe(2);
    expect(scan.entries).toHaveLength(1);
    expect(scan.diagnostics).toEqual([]);
  });

  it('refuses a save that links several nodes to one Storybook', async () => {
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook([character('nova', 'Nova')])),
      '/files/saves/Ambiguous.json': json(save({
        bookFileName: 'Book.json',
        state: storybook([character('nova', 'Nova Saved')]),
        savedAt: '2026-06-01T00:00:00.000Z',
        nodeIds: ['node-1', 'node-2'],
      })),
    });

    const scan = await scanStorybookSources(fs, '');

    expect(scan.diagnostics.map((entry) => entry.code)).toContain('ambiguous-source');
    // The Storybook still provides its own cast.
    expect(scan.publicationSources[0]).toMatchObject({ kind: 'storybook' });
  });

  it('reports a save with no valid save time instead of using it', async () => {
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook([character('nova', 'Nova')])),
      '/files/saves/Undated.json': json(save({
        bookFileName: 'Book.json',
        state: storybook([character('nova', 'Nova')]),
        savedAt: 'not a date',
      })),
    });

    const scan = await scanStorybookSources(fs, '');

    expect(scan.diagnostics.map((entry) => [entry.fileName, entry.code]))
      .toContainEqual(['Undated.json', 'unusable-source']);
    expect(scan.publicationSources[0]).toMatchObject({ kind: 'storybook' });
  });

  it('ships a referenced image owned by a character it is not shipping', async () => {
    const post = { id: 'post-1', imageId: 'image-1' };
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook(
        [
          character('nova', 'Nova'),
          { ...character('extra', 'Extra', [{ id: 'image-1' }]), playable: false },
        ],
        [post],
      )),
    });

    const scan = await scanStorybookSources(fs, '');

    // Only the playable cast ships as entries.
    expect(scan.entries.map((entry) => entry.character.name)).toEqual(['Nova']);
    expect(scan.publicationSources[0].posts).toEqual([post]);
    expect(scan.publicationSources[0].gallery).toEqual([{ id: 'image-1' }]);
  });

  it('lists every scanned file in the preview index with the sources it could provide', async () => {
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook([character('nova', 'Nova')])),
      '/files/saves/Run.json': json(save({
        bookFileName: 'Book.json',
        state: storybook([character('nova', 'Nova')]),
        savedAt: '2026-06-01T00:00:00.000Z',
      })),
      '/files/Notes.json': json({ format: 'rpgraph-workflow' }),
    });

    const scan = await scanStorybookSources(fs, '');

    expect(scan.previewIndex.map((file) => [file.fileName, file.kind])).toEqual([
      ['Book.json', 'storybook'],
      ['Notes.json', 'other'],
      ['Run.json', 'session'],
    ]);
    expect(scan.previewIndex.find((file) => file.fileName === 'Run.json')?.sources)
      .toEqual([{ storybookFileName: 'Book.json', characters: [{ id: 'nova', name: 'Nova' }], characterIds: ['nova'] }]);
  });

  it('honours a chosen origin over the newest save', async () => {
    const { fs } = memoryFs({
      '/files/Book.json': json(storybook([character('nova', 'Nova Book')])),
      '/files/saves/Older.json': json(save({
        bookFileName: 'Book.json',
        state: storybook([character('nova', 'Nova Older')]),
        savedAt: '2026-01-01T00:00:00.000Z',
      })),
      '/files/saves/Newer.json': json(save({
        bookFileName: 'Book.json',
        state: storybook([character('nova', 'Nova Newer')]),
        savedAt: '2026-06-01T00:00:00.000Z',
      })),
    });

    const scan = await scanStorybookSources(fs, '', [], {
      origins: { 'Book.json': 'Older.json' },
    });

    expect(scan.entries.map((entry) => entry.character.name)).toEqual(['Nova Older']);
    expect(scan.publicationSources[0]).toMatchObject({ saveFileName: 'Older.json' });
  });
});
