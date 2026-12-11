import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

import type { NativeFs } from './nativeFiles';

/** Paths are kept relative to the app-private Data directory. */
function relative(path: string) {
  return path.replace(/^\/+/, '');
}

export const capacitorFs: NativeFs = {
  readFile: async (path) => {
    const result = await Filesystem.readFile({
      path: relative(path),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    // UTF8 reads return a string; the Blob branch only applies to binary reads.
    return typeof result.data === 'string' ? result.data : await result.data.text();
  },

  writeFile: async (path, contents) => {
    await Filesystem.writeFile({
      path: relative(path),
      data: contents,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  },

  readdir: async (path) => {
    try {
      const result = await Filesystem.readdir({ path: relative(path), directory: Directory.Data });
      return result.files.map((entry) => entry.name);
    } catch {
      // A folder that does not exist yet simply holds nothing.
      return [];
    }
  },

  modifiedAt: async (path) => {
    const result = await Filesystem.stat({ path: relative(path), directory: Directory.Data });
    return result.mtime;
  },

  mkdir: async (path) => {
    try {
      await Filesystem.mkdir({ path: relative(path), directory: Directory.Data, recursive: true });
    } catch {
      // Already there, which is the only failure worth ignoring here.
    }
  },

  remove: async (path) => {
    await Filesystem.deleteFile({ path: relative(path), directory: Directory.Data });
  },

  removeDirectory: async (path) => {
    try {
      await Filesystem.rmdir({ path: relative(path), directory: Directory.Data, recursive: true });
    } catch {
      // Already gone, which is the outcome the caller wanted.
    }
  },

  rename: async (from, to) => {
    await Filesystem.rename({
      from: relative(from),
      to: relative(to),
      directory: Directory.Data,
      toDirectory: Directory.Data,
    });
  },
};

const deviceKeyFile = 'rpgraph-device-secret.key';

export type NativeDeviceKeyStore = {
  readKey: () => Promise<string | null>;
  writeKey: (encoded: string) => Promise<void>;
};

/** Stored in Library/NoCloud so iOS excludes the device key from iCloud and device backups. */
export const capacitorDeviceKeyStore: NativeDeviceKeyStore = {
  readKey: async () => {
    try {
      const result = await Filesystem.readFile({
        path: deviceKeyFile,
        directory: Directory.LibraryNoCloud,
        encoding: Encoding.UTF8,
      });
      const text = typeof result.data === 'string' ? result.data : await result.data.text();
      return text.trim() || null;
    } catch {
      return null;
    }
  },
  writeKey: async (encoded) => {
    await Filesystem.writeFile({
      path: deviceKeyFile,
      data: encoded,
      directory: Directory.LibraryNoCloud,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  },
};
