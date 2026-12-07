import { describe, expect, it } from 'vitest';

import storybookVersions from '../storybook/formatVersions.json';
import { encryptFilePayload } from './fileEncryption';
import { createNativeNpcLibrary, isValidCustomNpcSetId, npcSetSlugFromName } from './nativeNpcLibrary';
import type { NativeFs } from './nativeFiles';

function memoryFs(seed: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(seed));
  const fs: NativeFs = {
    readFile: async (path) => {
      const contents = files.get(path);
      if (contents === undefined) throw new Error(`ENOENT ${path}`);
      return contents;
    },
    writeFile: async (path, contents) => { files.set(path, contents); },
    readdir: async (path) => {
      const prefix = `${path}/`;
      const names = new Set<string>();
      for (const candidate of files.keys()) {
        if (!candidate.startsWith(prefix)) continue;
        // Directories surface as the first segment, the way readdir reports them.
        names.add(candidate.slice(prefix.length).split('/')[0]);
      }
      return [...names];
    },
    modifiedAt: async () => 1_700_000_000_000,
    mkdir: async () => {},
    remove: async (path) => { files.delete(path); },
    removeDirectory: async (path) => {
      for (const candidate of [...files.keys()]) {
        if (candidate === path || candidate.startsWith(`${path}/`)) files.delete(candidate);
      }
    },
    rename: async (from, to) => {
      for (const candidate of [...files.keys()]) {
        if (candidate !== from && !candidate.startsWith(`${from}/`)) continue;
        files.set(to + candidate.slice(from.length), files.get(candidate) as string);
        files.delete(candidate);
      }
    },
  };
  return { fs, files };
}

function container(id: string, name: string) {
  return JSON.stringify({
    format: 'rpgraph-character',
    version: storybookVersions.characterCard,
    character: {
      id,
      name,
      description: '',
      personality: '',
      speechStyle: '',
      role: '',
      playable: false,
      images: [],
      relationships: [],
    },
  });
}

function libraryWith(seed: Record<string, string> = {}, password?: string) {
  const { fs, files } = memoryFs(seed);
  return { library: createNativeNpcLibrary({ fs, root: '', password }), files };
}

describe('npc set ids', () => {
  it('accepts a custom id and rejects reserved or malformed ones', () => {
    expect(isValidCustomNpcSetId('youngstown')).toBe(true);
    expect(isValidCustomNpcSetId('default')).toBe(false);
    expect(isValidCustomNpcSetId('bundled')).toBe(false);
    expect(isValidCustomNpcSetId('sets')).toBe(false);
    expect(isValidCustomNpcSetId('../escape')).toBe(false);
    expect(isValidCustomNpcSetId('Caps')).toBe(false);
  });

  it('slugs a name and never produces a reserved id', () => {
    expect(npcSetSlugFromName('  Youngstown Crew!  ')).toBe('youngstown-crew');
    expect(npcSetSlugFromName('default')).toBe('set-default');
    expect(npcSetSlugFromName('***')).toBe('set-custom');
    expect(() => npcSetSlugFromName('   ')).toThrow('Enter a name');
  });
});

describe('native npc library scan', () => {
  it('reads the default set and reports it alongside the bundled tier', async () => {
    const { library } = libraryWith({
      '/npc-characters/nova.json': container('nova', 'Nova'),
      '/npc-characters/randy.json': container('randy', 'Randy'),
    });

    const snapshot = await library.snapshot();
    const user = snapshot.entries.filter((entry) => entry.tier === 'user');

    expect(user.map((entry) => entry.character.name)).toEqual(['Nova', 'Randy']);
    expect(user.map((entry) => entry.source)).toEqual(['user:nova.json', 'user:randy.json']);
    expect(snapshot.sets?.[0]).toEqual({
      id: 'default',
      name: 'Default',
      characterCount: 2,
      builtin: true,
    });
    // browserLimited would grey out set management in NpcLibraryDialog, and the
    // mobile bridge supports it, so the snapshot must not claim to be limited.
    expect(snapshot.browserLimited).toBeUndefined();
  });

  it('reads custom sets, their names and their file name prefixes', async () => {
    const { library } = libraryWith({
      '/npc-characters/sets/youngstown/set.json': JSON.stringify({ name: 'Youngstown' }),
      '/npc-characters/sets/youngstown/mia.json': container('mia', 'Mia'),
      '/npc-characters/sets/other/kai.json': container('kai', 'Kai'),
    });

    const snapshot = await library.snapshot();

    expect(snapshot.sets?.map((set) => [set.id, set.name, set.characterCount])).toEqual([
      ['default', 'Default', 0],
      ['other', 'other', 1],
      ['youngstown', 'Youngstown', 1],
    ]);
    const mia = snapshot.entries.find((entry) => entry.character.name === 'Mia');
    expect(mia).toMatchObject({ fileName: 'sets/youngstown/mia.json', setId: 'youngstown' });
  });

  it('never treats the set metadata file as a character', async () => {
    const { library } = libraryWith({
      '/npc-characters/sets/crew/set.json': JSON.stringify({ name: 'Crew' }),
    });

    const snapshot = await library.snapshot();

    expect(snapshot.entries.filter((entry) => entry.tier === 'user')).toEqual([]);
    expect(snapshot.diagnostics.filter((entry) => entry.tier === 'user')).toEqual([]);
  });

  it('reports an unreadable container as a diagnostic instead of failing', async () => {
    const { library } = libraryWith({
      '/npc-characters/broken.json': '{ not json',
      '/npc-characters/wrong.json': JSON.stringify({ format: 'rpgraph-character', version: '1.0.0' }),
      '/npc-characters/nova.json': container('nova', 'Nova'),
    });

    const snapshot = await library.snapshot();

    expect(snapshot.entries.filter((entry) => entry.tier === 'user')).toHaveLength(1);
    expect(snapshot.diagnostics.map((entry) => [entry.fileName, entry.code])).toEqual([
      ['broken.json', 'invalid-json'],
      ['wrong.json', 'invalid-container'],
    ]);
    expect(snapshot.skipped).toBe(2);
  });
});

describe('native npc library sets', () => {
  it('creates a set, keeping its display name and slugging its id', async () => {
    const { library, files } = libraryWith();

    const created = await library.createSet('Youngstown Crew');

    expect(created.set).toEqual({ id: 'youngstown-crew', name: 'Youngstown Crew', characterCount: 0 });
    expect(JSON.parse(files.get('/npc-characters/sets/youngstown-crew/set.json') ?? ''))
      .toEqual({ name: 'Youngstown Crew' });
    expect(created.snapshot.sets?.map((set) => set.id)).toEqual(['default', 'youngstown-crew']);
  });

  it('gives a second set of the same name its own id', async () => {
    const { library } = libraryWith();

    await library.createSet('Crew');
    const second = await library.createSet('Crew');

    expect(second.set.id).toBe('crew-2');
  });

  it('duplicates a set with its characters but not its metadata file', async () => {
    const { library, files } = libraryWith({
      '/npc-characters/sets/crew/set.json': JSON.stringify({ name: 'Crew' }),
      '/npc-characters/sets/crew/mia.json': container('mia', 'Mia'),
    });

    const copy = await library.duplicateSet('crew', 'Crew Two');

    expect(copy.set).toEqual({ id: 'crew-two', name: 'Crew Two', characterCount: 1 });
    expect(files.has('/npc-characters/sets/crew-two/mia.json')).toBe(true);
    expect(JSON.parse(files.get('/npc-characters/sets/crew-two/set.json') ?? '')).toEqual({ name: 'Crew Two' });
  });

  it('renames and deletes a custom set, and refuses to touch the default one', async () => {
    const { library, files } = libraryWith({
      '/npc-characters/sets/crew/set.json': JSON.stringify({ name: 'Crew' }),
      '/npc-characters/sets/crew/mia.json': container('mia', 'Mia'),
    });

    expect((await library.renameSet('crew', 'The Crew')).set.name).toBe('The Crew');

    await expect(library.renameSet('default', 'Nope')).rejects.toThrow('custom NPC set');
    await expect(library.deleteSet('default')).rejects.toThrow('custom NPC set');

    const after = await library.deleteSet('crew');
    expect(files.has('/npc-characters/sets/crew/mia.json')).toBe(false);
    expect(after.snapshot.sets?.map((set) => set.id)).toEqual(['default']);
  });

  it('resolves a set directory and rejects an invalid id', () => {
    const { library } = libraryWith();

    expect(library.setDirectory()).toBe('/npc-characters');
    expect(library.setDirectory('default')).toBe('/npc-characters');
    expect(library.setDirectory('crew')).toBe('/npc-characters/sets/crew');
    expect(() => library.setDirectory('../escape')).toThrow('Invalid NPC set id');
  });
});

describe('native npc library protection', () => {
  it('lists an encrypted container as locked until a password opens it', async () => {
    const envelope = await encryptFilePayload('character', JSON.parse(container('mia', 'Mia')), 'pw');
    const seed = { '/npc-characters/mia.json': JSON.stringify(envelope) };

    const locked = await libraryWith(seed).library.snapshot();
    expect(locked.entries.filter((entry) => entry.tier === 'user')).toEqual([]);
    expect(locked.protectedSources).toBe(1);
    expect(locked.files.find((file) => file.fileName === 'mia.json'))
      .toMatchObject({ protection: 'encrypted', unlocked: false });

    const opened = await libraryWith(seed, 'pw').library.snapshot();
    expect(opened.entries.filter((entry) => entry.tier === 'user')).toHaveLength(1);
    expect(opened.protectedSources).toBe(0);
    expect(opened.files.find((file) => file.fileName === 'mia.json'))
      .toMatchObject({ protection: 'encrypted', unlocked: true, characterName: 'Mia' });
  }, 60_000);

  it('unlocks the library when the workspace password arrives later', async () => {
    const envelope = await encryptFilePayload('character', JSON.parse(container('mia', 'Mia')), 'pw');
    const { library } = libraryWith({ '/npc-characters/mia.json': JSON.stringify(envelope) });

    expect((await library.snapshot()).protectedSources).toBe(1);

    const unlocked = await library.setPassword('pw');
    expect(unlocked.protectedSources).toBe(0);
    expect(unlocked.entries.some((entry) => entry.character.name === 'Mia')).toBe(true);
  }, 60_000);

  it('keeps a container locked and explains itself when the password is wrong', async () => {
    const envelope = await encryptFilePayload('character', JSON.parse(container('mia', 'Mia')), 'right');
    const { library } = libraryWith({ '/npc-characters/mia.json': JSON.stringify(envelope) }, 'wrong');

    const snapshot = await library.snapshot();

    expect(snapshot.protectedSources).toBe(1);
    expect(snapshot.entries.filter((entry) => entry.tier === 'user')).toEqual([]);
    expect(snapshot.diagnostics[0]).toMatchObject({ fileName: 'mia.json', code: 'invalid-container' });
  }, 60_000);
});

describe('native npc library storybook sources', () => {
  const storybookFile = JSON.stringify({
    format: 'rpgraph-storybook',
    version: storybookVersions.storybook,
    characters: [{
      id: 'nova',
      name: 'Nova',
      description: '',
      personality: '',
      speechStyle: '',
      role: '',
      playable: true,
      images: [],
      relationships: [],
    }],
    openingHistory: { npcParticipants: {}, turns: [] },
  });

  it('includes Storybook characters and reports the library as unlimited', async () => {
    const { library } = libraryWith({ '/files/Book.json': storybookFile });

    const snapshot = await library.snapshot();

    expect(snapshot.entries.filter((entry) => entry.tier === 'saved-storybook'))
      .toMatchObject([{ fileName: 'Book.json#nova', publicationSource: 'Book.json' }]);
    expect(snapshot.publicationSources?.map((source) => source.key)).toEqual(['Book.json']);
    expect(snapshot.roots.storybooks).toBe('/files');
  });

  it('drops the active Storybook from the snapshot it is given', async () => {
    const { library } = libraryWith({ '/files/Book.json': storybookFile });

    expect((await library.snapshot(['Book.json'])).entries
      .filter((entry) => entry.tier === 'saved-storybook')).toEqual([]);
    expect((await library.snapshot([])).entries
      .filter((entry) => entry.tier === 'saved-storybook')).toHaveLength(1);
  });

  it('offers a preview of every scanned source and the ids a user set overrides', async () => {
    const { library } = libraryWith({
      '/files/Book.json': storybookFile,
      '/npc-characters/nova.json': container('nova', 'Nova'),
    });

    const preview = await library.preview();

    expect(preview.files.map((file) => file.fileName)).toEqual(['Book.json']);
    expect(preview.overriddenIds).toEqual(['nova']);
  });

  it('records a preferred source and reuses it on the next scan', async () => {
    const { library, files } = libraryWith({ '/files/Book.json': storybookFile });

    await library.preferSource('Book.json');

    expect(JSON.parse(files.get('/npc-source-preferences.json') ?? '')).toEqual({
      origins: { 'Book.json': 'Book.json' },
      priority: ['Book.json'],
    });
    expect((await library.preview()).preferences).toMatchObject({ priority: ['Book.json'] });
  });

  it('refuses a file that cannot share NPCs', async () => {
    const { library } = libraryWith({ '/files/Flow.json': JSON.stringify({ format: 'rpgraph-workflow' }) });

    await expect(library.preferSource('Flow.json')).rejects.toThrow('cannot share NPCs');
    await expect(library.preferSource('')).rejects.toThrow('Invalid NPC source');
  });
});
