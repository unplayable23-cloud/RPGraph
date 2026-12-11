import { describe, expect, it, vi } from 'vitest';

import sessionVersions from '../session/formatVersions.json';
import { createNativeBridge } from './nativeBridge';
import type { NativeFs } from './nativeFiles';
import type { FileShare, ShareRequest } from './nativeExport';
import type { PickedFile } from './nativePickers';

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
      return [...files.keys()]
        .filter((candidate) => candidate.startsWith(prefix) && !candidate.slice(prefix.length).includes('/'))
        .map((candidate) => candidate.slice(prefix.length));
    },
    modifiedAt: async (path) => times.get(path) ?? 0,
    mkdir: async () => {},
    remove: async (path) => {
      files.delete(path);
    },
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

const workflow = JSON.stringify({ format: 'rpgraph-workflow', version: '43' });

function bridgeWith(seed: Record<string, string> = {}, fetchImpl?: typeof fetch) {
  const { fs, files } = memoryFs(seed);
  const bridge = createNativeBridge({
    fs,
    root: '',
    defaultWorkflowUrl: './default-content/default_normal_v43.json',
    fetchImpl,
  });
  return { bridge, files };
}

describe('createNativeBridge files', () => {
  it('lists saves and lorebooks alongside files, newest first', async () => {
    const { bridge } = bridgeWith({
      '/files/Flow.json': workflow,
      '/files/saves/Cast.json': JSON.stringify({ format: 'rpgraph-session', turns: [{}, {}, {}] }),
      '/files/lorebooks/Book.json': JSON.stringify({ format: 'rpgraph-lorebook' }),
    });

    const listed = await bridge.listFiles();

    expect(listed.map((file) => [file.fileName, file.storage, file.type])).toEqual([
      ['Book.json', 'lorebooks', 'lorebook'],
      ['Cast.json', 'saves', 'session'],
      ['Flow.json', 'files', 'workflow'],
    ]);
    expect(listed.find((file) => file.fileName === 'Cast.json')?.latestTurnNumber).toBe(3);
  });

  it('writes an RP save into the saves folder and reports a name clash', async () => {
    const { bridge, files } = bridgeWith();

    const saved = await bridge.saveSession('Randy', { format: 'rpgraph-session' }, 'plain', '');
    expect(saved).toMatchObject({ fileName: 'Randy.json', name: 'Randy', filePath: '/files/saves/Randy.json' });
    expect(files.has('/files/saves/Randy.json')).toBe(true);

    const second = await bridge.saveSession('Randy', { format: 'rpgraph-session' }, 'plain', '');
    expect(second.conflict).toBe(true);

    const overwritten = await bridge.saveSession('Randy', { format: 'rpgraph-session' }, 'plain', '', true);
    expect(overwritten.conflict).toBeUndefined();
  });

  it('writes a password-protected RP save and opens it again', async () => {
    const { bridge, files } = bridgeWith();
    const session = {
      format: 'rpgraph-session',
      formatVersion: sessionVersions.session,
      workflow: { formatVersion: sessionVersions.sessionWorkflow },
      timeline: [{ kind: 'message', turnNumber: 2 }],
    };

    await bridge.saveSession('Locked', session, 'encrypted', 'hunter2');

    const written = JSON.parse(files.get('/files/saves/Locked.json') ?? '');
    expect(written.format).toBe('rpgraph-encrypted-session');
    // The envelope describes the payload but must not carry it in the clear.
    expect(written.timeline).toBeUndefined();
    expect(JSON.stringify(written)).not.toContain('turnNumber');

    const opened = await bridge.loadFile('Locked.json', 'hunter2', 'saves');
    expect(opened).toMatchObject({ protection: 'encrypted', type: 'session', value: session });
  }, 30_000);

  it('refuses the wrong password and reports nothing on a try-load', async () => {
    const { bridge } = bridgeWith();
    await bridge.saveSession('Locked', {
      format: 'rpgraph-session',
      formatVersion: sessionVersions.session,
      workflow: { formatVersion: sessionVersions.sessionWorkflow },
      timeline: [],
    }, 'encrypted', 'right');

    await expect(bridge.loadFile('Locked.json', 'wrong', 'saves')).rejects.toThrow('password is incorrect');
    expect(await bridge.tryLoadFile('Locked.json', 'wrong', 'saves')).toBeNull();
  }, 30_000);

  it('writes a lorebook plain even when asked to protect it, as the desktop does', async () => {
    const { bridge, files } = bridgeWith();
    const lorebook = { format: 'rpgraph-lorebook', entries: [] };

    await bridge.saveLorebook('Book', lorebook, 'encrypted', 'pw');

    expect(JSON.parse(files.get('/files/lorebooks/Book.json') ?? '')).toEqual(lorebook);
  });

  it('lists an encrypted save as openable, with its envelope details', async () => {
    const { bridge } = bridgeWith({
      '/files/saves/Locked.json': JSON.stringify({
        format: 'rpgraph-encrypted-session',
        envelopeFormatVersion: '3.0',
        payloadFormatVersion: '2.19',
        latestTurnNumber: 4,
      }),
    });

    const [listed] = await bridge.listFiles();
    expect(listed).toMatchObject({
      protection: 'encrypted',
      compatible: true,
      envelopeFormatVersion: '3.0',
      formatVersion: '2.19',
      latestTurnNumber: 4,
    });
  });

  it('rejects a file name that escapes its folder', async () => {
    const { bridge } = bridgeWith();
    await expect(bridge.loadFile('../settings.json')).rejects.toThrow('Invalid file name');
    await expect(bridge.deleteFile('sub/dir.json')).rejects.toThrow('Invalid file name');
  });

  it('deletes a stored file', async () => {
    const { bridge, files } = bridgeWith({ '/files/Flow.json': workflow });
    expect(await bridge.deleteFile('Flow.json')).toEqual({ fileName: 'Flow.json' });
    expect(files.has('/files/Flow.json')).toBe(false);
  });

  it('round-trips settings and reports none on a fresh install', async () => {
    const { bridge } = bridgeWith();
    expect(await bridge.loadSettings()).toMatchObject({
      settings: null,
      apiKeyEncryptionAvailable: true,
    });

    const settings = { format: 'rpgraph-settings', version: 1, connections: [] };
    await bridge.saveSettings(settings as never);
    expect(await bridge.loadSettings()).toMatchObject({
      settings,
      apiKeyEncryptionAvailable: true,
      apiKeyDecryptionUnavailable: false,
    });
  });

  it('encrypts provider API keys at rest outside backed-up Data files and flags missing device keys on backup restore', async () => {
    const { fs, files } = memoryFs();
    let noCloudKey: string | null = null;
    const deviceKeyStore = {
      readKey: async () => noCloudKey,
      writeKey: async (encoded: string) => {
        noCloudKey = encoded;
      },
    };
    const bridge = createNativeBridge({ fs, root: '', deviceKeyStore });
    const settings = {
      format: 'rpgraph-settings',
      version: 1,
      connections: [{ id: 'c1', label: 'OpenRouter', apiKey: 'sk-super-secret-key-999' }],
    };

    const saveRes = await bridge.saveSettings(settings as never);
    expect(saveRes.apiKeyEncryptionAvailable).toBe(true);

    // Raw settings.json in Data (backed-up folder) must never contain the plaintext key.
    const rawSettingsText = files.get('/settings.json') ?? '';
    expect(rawSettingsText).not.toContain('sk-super-secret-key-999');
    const rawParsed = JSON.parse(rawSettingsText);
    expect(rawParsed.connections[0].apiKey).toBe('');
    expect(rawParsed.connections[0].apiKeyEncrypted?.format).toBe('native-aes-256-gcm');

    // Same device with Library/NoCloud key intact decrypts transparently.
    const reloaded = await bridge.loadSettings();
    expect(reloaded.apiKeyDecryptionUnavailable).toBe(false);
    expect((reloaded.settings as typeof settings).connections[0].apiKey).toBe('sk-super-secret-key-999');

    // Simulated iCloud backup restore onto a new device (Data restored, LibraryNoCloud absent).
    noCloudKey = null;
    const restoredOnNewDevice = await bridge.loadSettings();
    expect(restoredOnNewDevice.apiKeyDecryptionUnavailable).toBe(true);
    expect((restoredOnNewDevice.settings as typeof settings).connections[0].apiKey).toBe('');
  });
});

describe('createNativeBridge first run', () => {
  it('writes the bundled workflow once, then reuses the stored one', async () => {
    const fetchImpl = vi.fn(async () => new Response(workflow, { status: 200 }));
    const { bridge, files } = bridgeWith({}, fetchImpl as unknown as typeof fetch);

    const first = await bridge.loadDefaultWorkflow();
    expect(first.fileName).toBe('default_normal_v43.json');
    expect(files.has('/files/default_normal_v43.json')).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await bridge.loadDefaultWorkflow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports the remembered workflow and start target', async () => {
    const { bridge } = bridgeWith({ '/files/Flow.json': workflow });

    await bridge.saveStartTarget('Cast');
    expect(await bridge.loadStartDialogState()).toEqual({
      workflowFileName: 'Flow.json',
      targetFileName: 'Cast.json',
    });
  });

  it('explains itself when no workflow is stored and none is bundled', async () => {
    const { fs } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '' });
    await expect(bridge.loadDefaultWorkflow()).rejects.toThrow('Import one');
  });
});

describe('installNativeBridge', () => {
  it('leaves window.rpgraph alone when the app is not running on a device', async () => {
    const { installNativeBridge } = await import('./installNativeBridge');
    // Importing the Capacitor plugin off-device must not throw either.
    expect(installNativeBridge()).toBe(false);
  });
});

function fakePicker(files: Array<Partial<PickedFile>>) {
  return vi.fn(async () => files.map((file) => ({
    name: 'picked.json',
    mimeType: 'application/json',
    size: 10,
    ...file,
  })) as PickedFile[]);
}

describe('createNativeBridge pickers', () => {
  it('imports a picked RP save into the saves folder and reports where it landed', async () => {
    const picker = fakePicker([{
      name: 'Randy.json',
      text: JSON.stringify({ format: 'rpgraph-session', turns: [{}] }),
    }]);
    const { fs, files } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '', picker });

    const result = await bridge.selectFile();

    expect(result).toMatchObject({
      canceled: false,
      fileName: 'Randy.json',
      filePath: '/files/saves/Randy.json',
      type: 'session',
      compatible: true,
    });
    expect(files.has('/files/saves/Randy.json')).toBe(true);
  });

  it('routes each kind of picked file to its own folder', async () => {
    for (const [format, path] of [
      ['rpgraph-lorebook', '/files/lorebooks/picked.json'],
      ['rpgraph-workflow', '/files/picked.json'],
      ['rpgraph-character', '/characters/picked.json'],
    ] as const) {
      const { fs, files } = memoryFs();
      const bridge = createNativeBridge({ fs, root: '', picker: fakePicker([{ text: JSON.stringify({ format }) }]) });
      await bridge.selectFile();
      expect(files.has(path)).toBe(true);
    }
  });

  it('never overwrites an import that is already there', async () => {
    const picker = fakePicker([{ name: 'Flow.json', text: workflow }]);
    const { fs, files } = memoryFs({ '/files/Flow.json': workflow });
    const bridge = createNativeBridge({ fs, root: '', picker });

    expect(await bridge.selectFile()).toMatchObject({ fileName: 'Flow - 2.json' });
    expect(await bridge.selectFile()).toMatchObject({ fileName: 'Flow - 3.json' });
    expect(files.has('/files/Flow.json')).toBe(true);
  });

  it('reports a cancelled pick instead of importing', async () => {
    const picker = fakePicker([]);
    const { fs, files } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '', picker });

    expect(await bridge.selectFile()).toEqual({ canceled: true });
    expect(await bridge.selectAudio()).toEqual({ canceled: true });
    expect(await bridge.selectImages()).toEqual({ canceled: true, images: [] });
    expect(files.size).toBe(0);
  });

  it('explains a picked file that is not JSON', async () => {
    const picker = fakePicker([{ name: 'notes.json', text: 'not json at all' }]);
    const { fs } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '', picker });

    await expect(bridge.selectFile()).rejects.toThrow('not a readable JSON file');
  });

  it('returns picked images and audio as data URLs', async () => {
    const { fs } = memoryFs();
    const images = createNativeBridge({ fs, root: '', picker: fakePicker([
      { name: 'a.png', mimeType: 'image/png', size: 3, dataUrl: 'data:image/png;base64,AA' },
      { name: 'b.png', mimeType: 'image/png', size: 4, dataUrl: 'data:image/png;base64,BB' },
    ]) });

    expect(await images.selectImages(true)).toEqual({
      canceled: false,
      images: [
        { name: 'a.png', mimeType: 'image/png', size: 3, dataUrl: 'data:image/png;base64,AA' },
        { name: 'b.png', mimeType: 'image/png', size: 4, dataUrl: 'data:image/png;base64,BB' },
      ],
    });
  });

  it('hands back text and JSON file contents without importing them', async () => {
    const { fs, files } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '', picker: fakePicker([{ name: 'a.txt', text: 'hello' }]) });

    expect(await bridge.loadTextFile()).toEqual({ canceled: false, fileName: 'a.txt', contents: 'hello' });
    expect(files.size).toBe(0);
  });
});

describe('createNativeBridge path loads', () => {
  it('opens a file by the path a picker returned', async () => {
    const { fs } = memoryFs({ '/files/Flow.json': workflow });
    const bridge = createNativeBridge({ fs, root: '' });

    expect(await bridge.loadFilePath('/files/Flow.json')).toMatchObject({
      fileName: 'Flow.json',
      type: 'workflow',
      value: JSON.parse(workflow),
    });
  });

  it('refuses a path outside the app storage', async () => {
    const { fs } = memoryFs({ '/files/Flow.json': workflow });
    const bridge = createNativeBridge({ fs, root: '' });

    await expect(bridge.loadFilePath('/etc/passwd')).rejects.toThrow('outside the storage');
    await expect(bridge.loadFilePath('/files/../../secrets.json')).rejects.toThrow('outside the storage');
    expect(await bridge.tryLoadFilePath('/etc/passwd')).toBeNull();
  });
});

function fakeShare(shared = true) {
  const calls: ShareRequest[] = [];
  const share = vi.fn(async (request: ShareRequest) => {
    calls.push(request);
    return shared ? { shared: true, uri: `file:///cache/exports/${request.fileName}` } : { shared: false };
  });
  return { share: share as unknown as FileShare, calls };
}

describe('createNativeBridge export', () => {
  it('shares a workflow as plain JSON under a cleaned name', async () => {
    const { fs } = memoryFs();
    const { share, calls } = fakeShare();
    const bridge = createNativeBridge({ fs, root: '', share });

    const result = await bridge.saveRpgraphFileToPath({
      kind: 'workflow',
      name: 'My Flow/v2?',
      workflow: { format: 'rpgraph-workflow' },
      protection: 'plain',
      password: '',
    });

    expect(calls[0]).toMatchObject({ fileName: 'My-Flow-v2-.json', mimeType: 'application/json', encoding: 'utf8' });
    expect(JSON.parse(calls[0].data)).toEqual({ format: 'rpgraph-workflow' });
    expect(result).toMatchObject({ canceled: false, fileName: 'My-Flow-v2-.json', name: 'My-Flow-v2-' });
  });

  it('shares a protected RP save as an envelope, never as readable JSON', async () => {
    const { fs } = memoryFs();
    const { share, calls } = fakeShare();
    const bridge = createNativeBridge({ fs, root: '', share });

    await bridge.saveRpgraphFileToPath({
      kind: 'session',
      name: 'Locked',
      session: {
        format: 'rpgraph-session',
        formatVersion: sessionVersions.session,
        workflow: { formatVersion: sessionVersions.sessionWorkflow },
        timeline: [{ kind: 'message', turnNumber: 5 }],
      },
      protection: 'encrypted',
      password: 'pw',
    });

    const shared = JSON.parse(calls[0].data);
    expect(shared.format).toBe('rpgraph-encrypted-session');
    expect(shared.latestTurnNumber).toBe(5);
    // The envelope keeps its metadata but the timeline itself must be sealed.
    expect(shared.timeline).toBeUndefined();
    expect(shared.ciphertext).toBeTypeOf('string');
  }, 30_000);

  it('reports a dismissed share sheet as cancelled', async () => {
    const { fs } = memoryFs();
    const { share } = fakeShare(false);
    const bridge = createNativeBridge({ fs, root: '', share });

    expect(await bridge.saveRpgraphFileToPath({
      kind: 'lorebook',
      name: 'Book',
      lorebook: { format: 'rpgraph-lorebook' },
      protection: 'plain',
      password: '',
    })).toEqual({ canceled: true });
  });

  it('refuses an unknown kind and an unset protection', async () => {
    const { fs } = memoryFs();
    const { share } = fakeShare();
    const bridge = createNativeBridge({ fs, root: '', share });

    await expect(bridge.saveRpgraphFileToPath({ kind: 'settings' })).rejects.toThrow('not a shareable');
    await expect(bridge.saveRpgraphFileToPath({ kind: 'workflow', workflow: {}, name: 'a' }))
      .rejects.toThrow('Plain JSON or Password encrypted');
  });
});

describe('createNativeBridge benchmarks', () => {
  it('saves, lists in order and deletes benchmark documents', async () => {
    const { fs } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '' });

    await bridge.benchmarks.save('runs', 'b-run', { id: 'b-run' });
    await bridge.benchmarks.save('runs', 'a-run', { id: 'a-run' });
    await bridge.benchmarks.save('sets', 'a-set', { id: 'a-set' });

    expect(await bridge.benchmarks.list('runs')).toEqual([{ id: 'a-run' }, { id: 'b-run' }]);
    expect(await bridge.benchmarks.list('sets')).toEqual([{ id: 'a-set' }]);

    await bridge.benchmarks.delete('runs', 'a-run');
    expect(await bridge.benchmarks.list('runs')).toEqual([{ id: 'b-run' }]);
  });

  it('returns nothing for a kind with no files yet', async () => {
    const { fs } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '' });
    expect(await bridge.benchmarks.list('runs')).toEqual([]);
  });

  it('rejects an unknown kind and a malformed id', async () => {
    const { fs } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '' });

    await expect(bridge.benchmarks.list('other' as 'runs')).rejects.toThrow('Unknown benchmark storage');
    await expect(bridge.benchmarks.save('runs', '../escape', {})).rejects.toThrow('Invalid benchmark id');
  });

  it('shares a benchmark JPEG as base64 and refuses anything else', async () => {
    const { fs } = memoryFs();
    const { share, calls } = fakeShare();
    const bridge = createNativeBridge({ fs, root: '', share });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x01, 0x02]);

    const result = await bridge.benchmarks.exportImage('Run 1', jpeg);

    expect(calls[0]).toMatchObject({ fileName: 'Run-1.jpg', mimeType: 'image/jpeg', encoding: 'base64' });
    expect(calls[0].data).toBe('/9j/AQI=');
    expect(result.canceled).toBe(false);

    await expect(bridge.benchmarks.exportImage('Run 1', new Uint8Array([0x89, 0x50, 0x4e])))
      .rejects.toThrow('not a JPEG');
  });
});

describe('createNativeBridge accounts', () => {
  it('moves every later file operation into the account signed in to', async () => {
    const { fs, files } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '' });

    await bridge.saveSession('Local', { format: 'rpgraph-session' }, 'plain', '');
    expect([...files.keys()]).toContain('/files/saves/Local.json');

    await bridge.accounts.create('rendika', 'hunter2');
    await bridge.saveSession('Private', { format: 'rpgraph-session' }, 'plain', '');

    expect([...files.keys()]).toContain('accounts/rendika/files/saves/Private.json');
    // The account sees only its own saves, not the local workspace's.
    expect((await bridge.listFiles()).map((file) => file.fileName)).toEqual(['Private.json']);
  });

  it('puts the local workspace back when the account is deleted', async () => {
    const { fs } = memoryFs();
    const bridge = createNativeBridge({ fs, root: '' });

    await bridge.accounts.create('rendika', 'hunter2');
    await bridge.saveSession('Private', { format: 'rpgraph-session' }, 'plain', '');
    await bridge.accounts.delete('hunter2');

    expect(await bridge.listFiles()).toEqual([]);
    expect(await bridge.accounts.list()).toEqual([]);
  });
});
