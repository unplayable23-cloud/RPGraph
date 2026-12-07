import { describe, expect, it } from 'vitest';

import { createNativeAccounts } from './nativeAccounts';
import type { NativeFs } from './nativeFiles';

function memoryFs(seed: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(seed));
  const directories = new Set<string>();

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
      for (const candidate of [...files.keys(), ...directories]) {
        if (candidate.startsWith(prefix)) names.add(candidate.slice(prefix.length).split('/')[0]);
      }
      if (!names.size && !directories.has(path)) throw new Error(`ENOENT ${path}`);
      return [...names];
    },
    modifiedAt: async () => 0,
    mkdir: async (path) => { directories.add(path); },
    remove: async (path) => { files.delete(path); },
    removeDirectory: async (path) => {
      for (const candidate of [...files.keys()]) {
        if (candidate === path || candidate.startsWith(`${path}/`)) files.delete(candidate);
      }
      for (const candidate of [...directories]) {
        if (candidate === path || candidate.startsWith(`${path}/`)) directories.delete(candidate);
      }
    },
    rename: async (from, to) => {
      for (const candidate of [...files.keys()]) {
        if (candidate !== from && !candidate.startsWith(`${from}/`)) continue;
        files.set(to + candidate.slice(from.length), files.get(candidate) as string);
        files.delete(candidate);
      }
      for (const candidate of [...directories]) {
        if (candidate !== from && !candidate.startsWith(`${from}/`)) continue;
        directories.add(to + candidate.slice(from.length));
        directories.delete(candidate);
      }
    },
  };
  return { fs, files, directories };
}

function accountsWith(seed: Record<string, string> = {}) {
  const { fs, files, directories } = memoryFs(seed);
  const workspaces: string[] = [];
  const accounts = createNativeAccounts({
    fs,
    root: '',
    onWorkspace: (root) => workspaces.push(root),
  });
  return { accounts, files, directories, workspaces };
}

describe('native local accounts', () => {
  it('has nothing to list before any account exists', async () => {
    const { accounts } = accountsWith();
    expect(await accounts.list()).toEqual([]);
  });

  it('creates an account, lays out its folders and opens it as the workspace', async () => {
    const { accounts, files, directories, workspaces } = accountsWith();

    expect(await accounts.create('Rendika', 'hunter2')).toEqual({ username: 'rendika' });

    expect(workspaces).toEqual(['accounts/rendika']);
    expect(accounts.workspaceRoot).toBe('accounts/rendika');
    expect(accounts.password).toBe('hunter2');
    for (const folder of ['files', 'characters', 'npc-characters', 'files/saves', 'files/lorebooks']) {
      expect(directories.has(`accounts/rendika/${folder}`)).toBe(true);
    }
    const record = JSON.parse(files.get('accounts/rendika/account.json') as string);
    expect(record).toMatchObject({ version: 1, username: 'rendika', filenamePrivacy: false });
    expect(record.salt).toMatch(/^[a-f0-9]{64}$/);
    expect(record.verifier).toMatch(/^[a-f0-9]{64}$/);
    // The password itself is never written out.
    expect(files.get('accounts/rendika/account.json')).not.toContain('hunter2');
  });

  it('rejects a malformed username and an empty password before writing anything', async () => {
    const { accounts, files } = accountsWith();

    await expect(accounts.create('../escape', 'hunter2')).rejects.toThrow('1–40 letters');
    await expect(accounts.create('ok name', 'hunter2')).rejects.toThrow('1–40 letters');
    await expect(accounts.create('ok', '')).rejects.toThrow('1–1024 characters');
    expect(files.size).toBe(0);
  });

  it('unlocks with the right password and refuses the wrong one', async () => {
    const { accounts } = accountsWith();
    await accounts.create('rendika', 'hunter2');
    accounts.prepare();

    await expect(accounts.unlock('rendika', 'wrong')).rejects.toThrow('Incorrect username or password');
    expect(await accounts.unlock('Rendika', 'hunter2')).toEqual({ username: 'rendika' });
    expect(accounts.workspaceRoot).toBe('accounts/rendika');
  });

  it('lists created accounts in name order and skips unusable ones', async () => {
    const { accounts, files } = accountsWith();
    await accounts.create('zoe', 'pw');
    accounts.prepare();
    await accounts.create('ada', 'pw');
    accounts.prepare();
    files.set('accounts/broken/account.json', '{"version":1}');

    expect(await accounts.list()).toEqual([{ username: 'ada' }, { username: 'zoe' }]);
  });

  it('refuses a username that already exists', async () => {
    const { accounts } = accountsWith();
    await accounts.create('rendika', 'pw');
    accounts.prepare();

    await expect(accounts.create('RENDIKA', 'pw')).rejects.toThrow('already exists');
  });

  it('keeps the local workspace until an account is chosen', async () => {
    const { accounts, workspaces } = accountsWith();

    await accounts.useLocal();
    await accounts.useLocal();

    expect(accounts.workspaceRoot).toBe('');
    expect(workspaces).toEqual(['', '']);
  });

  it('refuses to switch accounts while one is open', async () => {
    const { accounts } = accountsWith();
    await accounts.create('ada', 'pw');

    await expect(accounts.unlock('zoe', 'pw')).rejects.toThrow('Restart RPGraph');
    await expect(accounts.useLocal()).rejects.toThrow('Restart RPGraph');
  });

  it('deletes the open account only with its own password', async () => {
    const { accounts, files, workspaces } = accountsWith();
    await accounts.create('rendika', 'hunter2');
    files.set('accounts/rendika/files/Book.json', '{}');

    await expect(accounts.delete('wrong')).rejects.toThrow('Incorrect account password');
    expect(files.has('accounts/rendika/account.json')).toBe(true);

    expect(await accounts.delete('hunter2')).toEqual({ username: 'rendika' });
    expect([...files.keys()]).toEqual([]);
    expect(accounts.workspaceRoot).toBe('');
    expect(workspaces[workspaces.length - 1]).toBe('');
    expect(await accounts.list()).toEqual([]);
  });

  it('purges a staged deletion left behind by an interrupted delete', async () => {
    const { accounts, files } = accountsWith();
    files.set('accounts/.deleted-ada-abc/files/Book.json', '{}');

    expect(await accounts.list()).toEqual([]);
    expect(files.size).toBe(0);
  });

  it('refuses to delete when no account is open', async () => {
    const { accounts } = accountsWith();
    await expect(accounts.delete('pw')).rejects.toThrow('Sign in before deleting');
  });

  it('reports filename privacy off and explains why it cannot be turned on', async () => {
    const { accounts } = accountsWith();

    await expect(accounts.setFilenamePrivacy(true)).rejects.toThrow('Sign in');
    await accounts.create('rendika', 'pw');

    expect(await accounts.getFilenamePrivacy()).toBe(false);
    expect(await accounts.setFilenamePrivacy(false)).toBe(false);
    await expect(accounts.setFilenamePrivacy(true)).rejects.toThrow('needs the desktop app');
  });

  it('points the folder action at the open account', async () => {
    const { accounts } = accountsWith();
    expect(await accounts.openFolder()).toEqual({ path: '' });
    await accounts.create('rendika', 'pw');
    expect(await accounts.openFolder()).toEqual({ path: 'accounts/rendika' });
  });
});
