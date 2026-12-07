import { scryptAsync } from '@noble/hashes/scrypt.js';

import { randomId } from '../utils/randomId';
import type { NativeFs } from './nativeFiles';

/** Matches electron/localAccounts.cjs so an account folder means the same thing
 *  on both platforms. */
const scryptParameters = { N: 32768, r: 8, p: 1 };
const accountRecordVersion = 1;
// Not a valid username, so a staged deletion is never offered for sign-in.
const deletedPrefix = '.deleted-';

type AccountRecord = {
  version: number;
  username: string;
  salt: string;
  verifier: string;
  filenamePrivacy?: boolean;
};

function accountName(value: unknown) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(value)) {
    throw new Error('Use 1–40 letters, numbers, underscores or hyphens for the username.');
  }
  return value.toLowerCase();
}

function validatedPassword(password: unknown) {
  if (typeof password !== 'string' || !password || password.length > 1024) {
    throw new Error('Enter a password of 1–1024 characters.');
  }
  return password;
}

function hex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(value: string) {
  return Uint8Array.from(value.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

function validRecord(record: AccountRecord | undefined, username: string) {
  return record?.version === accountRecordVersion && record.username === username &&
    /^[a-f0-9]{64}$/.test(record.salt) && /^[a-f0-9]{64}$/.test(record.verifier);
}

async function verifier(password: string, salt: Uint8Array) {
  return scryptAsync(new TextEncoder().encode(password), salt, { ...scryptParameters, dkLen: 32 });
}

/** Compares in constant time, so a wrong password leaks nothing by timing. */
function sameBytes(left: Uint8Array, right: Uint8Array) {
  let difference = left.length ^ right.length;
  for (let at = 0; at < left.length; at += 1) difference |= left[at] ^ (right[at] ?? 0);
  return difference === 0;
}

export type NativeAccountsOptions = {
  fs: NativeFs;
  /** The app data root; accounts live in `accounts/` under it. */
  root: string;
  /** Called with the folder every later file operation must use. */
  onWorkspace: (root: string) => void;
};

export function createNativeAccounts({ fs, root, onWorkspace }: NativeAccountsOptions) {
  const accountsRoot = `${root}/accounts`.replace(/^\//, '');
  type Selected = { username: string; root: string; password: string; filenamePrivacy: boolean };
  // undefined: nothing chosen yet. null: the user picked the local workspace.
  let selected: Selected | null | undefined;
  let pending = false;

  function accountRoot(username: string) {
    return `${accountsRoot}/${accountName(username)}`;
  }

  async function readRecord(username: string) {
    return JSON.parse(await fs.readFile(`${accountRoot(username)}/account.json`)) as AccountRecord;
  }

  async function verifiedRecord(username: string, password: string, mismatch: string) {
    const record = await readRecord(username);
    if (!validRecord(record, username)) throw new Error('Invalid account record.');
    if (!sameBytes(await verifier(password, fromHex(record.salt)), fromHex(record.verifier))) {
      throw new Error(mismatch);
    }
    return record;
  }

  /** One account operation at a time, and no switching once a workspace is open:
   *  the open workspace is cached all over the app, as on the desktop. */
  async function exclusive<T>(action: () => Promise<T>, sameWorkspace = false) {
    if (pending || (selected !== undefined && !sameWorkspace)) {
      throw new Error('Restart RPGraph to choose another account.');
    }
    pending = true;
    try {
      return await action();
    } finally {
      pending = false;
    }
  }

  function select(record: Pick<AccountRecord, 'username' | 'filenamePrivacy'>, password: string) {
    selected = {
      username: record.username,
      root: accountRoot(record.username),
      password,
      filenamePrivacy: record.filenamePrivacy === true,
    };
    onWorkspace(selected.root);
  }

  async function list() {
    let names: string[];
    try {
      names = await fs.readdir(accountsRoot);
    } catch {
      return [];
    }
    const accounts: { username: string }[] = [];
    for (const name of names) {
      if (name.startsWith(deletedPrefix)) {
        // Finish a deletion whose purge was interrupted earlier.
        await fs.removeDirectory(`${accountsRoot}/${name}`).catch(() => {});
        continue;
      }
      try {
        const record = await readRecord(name);
        if (validRecord(record, name)) accounts.push({ username: record.username });
      } catch {
        // Incomplete or unsupported accounts are not offered for sign-in.
      }
    }
    return accounts.sort((left, right) => left.username.localeCompare(right.username));
  }

  return {
    list,

    async create(username: string, password: string) {
      return exclusive(async () => {
        const name = accountName(username);
        validatedPassword(password);
        if ((await list()).some((account) => account.username === name)) {
          throw new Error('This username already exists.');
        }
        const salt = crypto.getRandomValues(new Uint8Array(32));
        const record: AccountRecord = {
          version: accountRecordVersion,
          username: name,
          salt: hex(salt),
          verifier: hex(await verifier(password, salt)),
          // Filename privacy needs the desktop; iOS already keeps the sandbox
          // encrypted at rest and no other app can read these names.
          filenamePrivacy: false,
        };
        const directory = `${accountsRoot}/${name}`;
        try {
          // 'files' before its subfolders: these are created one level at a time.
          for (const folder of ['', 'files', 'characters', 'npc-characters', 'files/saves', 'files/lorebooks']) {
            await fs.mkdir(folder ? `${directory}/${folder}` : directory);
          }
          await fs.writeFile(`${directory}/account.json`, JSON.stringify(record));
        } catch (error) {
          await fs.removeDirectory(directory).catch(() => {});
          throw error;
        }
        select(record, password);
        return { username: name };
      });
    },

    async unlock(username: string, password: string) {
      return exclusive(async () => {
        validatedPassword(password);
        const record = await verifiedRecord(accountName(username), password, 'Incorrect username or password.');
        select(record, password);
        return { username: record.username };
      }, selected?.username === accountName(username));
    },

    async useLocal() {
      return exclusive(async () => {
        selected = null;
        onWorkspace(root);
      }, selected === null);
    },

    /** Closes the open workspace so the sign-in screen can list accounts. */
    prepare() {
      if (pending) throw new Error('Wait for the current account operation to finish.');
      selected = undefined;
      onWorkspace(root);
    },

    async delete(password: string) {
      return exclusive(async () => {
        if (!selected) throw new Error('Sign in before deleting an account.');
        validatedPassword(password);
        const username = selected.username;
        await verifiedRecord(username, password, 'Incorrect account password.');
        // The move is the removal boundary: a failure leaves the account intact,
        // and an incomplete purge can no longer leave a half-deleted workspace.
        const staged = `${accountsRoot}/${deletedPrefix}${username}-${randomId()}`;
        await fs.rename(`${accountsRoot}/${username}`, staged);
        await fs.removeDirectory(staged).catch(() => {});
        selected = undefined;
        onWorkspace(root);
        return { username };
      }, true);
    },

    async getFilenamePrivacy() {
      return selected?.filenamePrivacy ?? false;
    },

    async setFilenamePrivacy(enabled: boolean) {
      if (!selected) throw new Error('Sign in to change filename privacy.');
      if (enabled) throw new Error('Filename privacy needs the desktop app. This device already keeps its files inside the encrypted app sandbox.');
      return false;
    },

    async openFolder() {
      return { path: selected?.root ?? root };
    },

    get workspaceRoot() {
      return selected?.root ?? root;
    },

    get password() {
      return selected?.password ?? '';
    },
  };
}
