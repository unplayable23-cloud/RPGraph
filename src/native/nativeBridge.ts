import { gcm } from '@noble/ciphers/aes.js';
import type { AppSettings, SavedFileSummary } from '../types';
import type { NativeDeviceKeyStore } from './capacitorFs';
import {
  listStoredFiles,
  nativeFileMetadata,
  storedFolderPath,
  storedFolderPaths,
  storedJsonName,
  validatedStoredFileName,
  type NativeFs,
  type StoredFolder,
} from './nativeFiles';
import { decryptFilePayload, encryptFilePayload, type EncryptedKind } from './fileEncryption';
import { createNativeAccounts } from './nativeAccounts';
import { createNativeComfy } from './nativeComfy';
import {
  bytesToBase64,
  capacitorShare,
  exportBaseName,
  type FileShare,
} from './nativeExport';
import { createNativeImages } from './nativeImages';
import { createNativeLlm } from './nativeLlm';
import { createNativeLocalModels } from './nativeLocalModels';
import { createNativeNpcLibrary } from './nativeNpcLibrary';
import { createNativeSpeech } from './nativeSpeech';
import {
  audioAccept,
  freeImportName,
  imageAccept,
  inputFilePicker,
  jsonAccept,
  type FilePicker,
  type PickedFile,
} from './nativePickers';

export type NativeBridgeOptions = {
  fs: NativeFs;
  /** Non-backed-up device key store used to encrypt API keys at rest. */
  deviceKeyStore?: NativeDeviceKeyStore;
  /** App-private root the stored folders live under. */
  root: string;
  /** Where the bundled default workflow is served from, fetched on first run. */
  defaultWorkflowUrl?: string;
  fetchImpl?: typeof fetch;
  /** Overridden in tests; on a device this opens the system picker. */
  picker?: FilePicker;
  /** Overridden in tests; on a device this opens the share sheet. */
  share?: FileShare;
};

type SaveResult = { fileName: string; name: string; filePath: string; conflict?: boolean };

type SaveRequest = {
  name: string;
  value: unknown;
  protection: 'plain' | 'encrypted';
  password: string;
  overwrite: boolean;
  storage: StoredFolder;
  type: SavedFileSummary['type'];
};

/** Lorebooks have no encrypted envelope; the desktop writes them plain too. */
const encryptedKindByType: Partial<Record<SavedFileSummary['type'], EncryptedKind>> = {
  session: 'session',
  workflow: 'workflow',
  storybook: 'storybook',
  'character-card': 'character',
};

const stateFileName = 'native-state.json';
const settingsFileName = 'settings.json';
const nativeApiKeyAad = new TextEncoder().encode('rpgraph-native-api-key:v1');

type NativeEncryptedApiKey = {
  format: 'native-aes-256-gcm';
  iv: string;
  value: string;
};

function decodeBase64Bytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

type NativeState = {
  lastWorkflowFileName?: string;
  lastStartTargetFileName?: string;
};

/** Signing in to ChatGPT needs a browser window the desktop app owns. */
function chatgptUnavailable(): never {
  throw new Error('Connecting ChatGPT needs the desktop app. Use an API key connection here instead.');
}

export function createNativeBridge(options: NativeBridgeOptions) {
  const { fs } = options;
  let memoryDeviceKey: string | null = null;
  const keyStore: NativeDeviceKeyStore = options.deviceKeyStore ?? {
    readKey: async () => memoryDeviceKey,
    writeKey: async (encoded) => {
      memoryDeviceKey = encoded;
    },
  };

  async function readExistingDeviceKey(): Promise<Uint8Array | null> {
    const encoded = await keyStore.readKey();
    if (!encoded) return null;
    try {
      const key = decodeBase64Bytes(encoded);
      return key.length === 32 ? key : null;
    } catch {
      return null;
    }
  }

  async function getOrCreateDeviceKey(): Promise<Uint8Array> {
    const existing = await readExistingDeviceKey();
    if (existing) return existing;
    const created = crypto.getRandomValues(new Uint8Array(32));
    await keyStore.writeKey(bytesToBase64(created));
    return created;
  }

  async function settingsForDisk(settings: AppSettings): Promise<unknown> {
    const cloned = structuredClone(settings) as unknown as Record<string, unknown>;
    if (!Array.isArray(cloned.connections)) return cloned;
    const key = await getOrCreateDeviceKey();
    cloned.apiKeyStorage = 'encrypted';
    cloned.connections = (cloned.connections as Array<Record<string, unknown>>).map((connection) => {
      if (!connection || typeof connection !== 'object') return connection;
      const next = { ...connection };
      const plainKey = typeof next.apiKey === 'string' ? next.apiKey : '';
      if (plainKey) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const sealed = gcm(key, iv, nativeApiKeyAad).encrypt(new TextEncoder().encode(plainKey));
        const payload: NativeEncryptedApiKey = {
          format: 'native-aes-256-gcm',
          iv: bytesToBase64(iv),
          value: bytesToBase64(sealed),
        };
        next.apiKeyEncrypted = payload;
        next.apiKey = '';
      } else {
        next.apiKey = '';
      }
      return next;
    });
    return cloned;
  }

  async function settingsFromDisk(
    raw: unknown,
  ): Promise<{ settings: unknown; apiKeyDecryptionUnavailable: boolean }> {
    if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { connections?: unknown }).connections)) {
      return { settings: raw, apiKeyDecryptionUnavailable: false };
    }
    const existingKey = await readExistingDeviceKey();
    const rest: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
    delete rest.apiKeyStorage;
    let decryptionUnavailable = false;
    rest.connections = (rest.connections as Array<Record<string, unknown>>).map((connection) => {
      if (!connection || typeof connection !== 'object') return connection;
      const plain = typeof connection.apiKey === 'string' ? connection.apiKey : '';
      const encrypted = connection.apiKeyEncrypted as Partial<NativeEncryptedApiKey> | undefined;
      if (!encrypted) {
        return connection;
      }
      if (
        existingKey &&
        encrypted.format === 'native-aes-256-gcm' &&
        typeof encrypted.iv === 'string' &&
        typeof encrypted.value === 'string'
      ) {
        try {
          const decryptedBytes = gcm(
            existingKey,
            decodeBase64Bytes(encrypted.iv),
            nativeApiKeyAad,
          ).decrypt(decodeBase64Bytes(encrypted.value));
          const decrypted = new TextDecoder().decode(decryptedBytes);
          const cleaned: Record<string, unknown> = { ...connection, apiKey: plain || decrypted };
          delete cleaned.apiKeyEncrypted;
          return cleaned;
        } catch {
          // Retain unreadable payload and report decryption unavailable.
        }
      }
      if (!plain) decryptionUnavailable = true;
      return { ...connection, apiKey: plain };
    });
    return { settings: rest, apiKeyDecryptionUnavailable: decryptionUnavailable };
  }
  const doFetch = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const pick = options.picker ?? inputFilePicker;
  const share = options.share ?? capacitorShare;
  // Signing in moves every later file operation into the account's own folder,
  // so the root is a variable and the NPC library is rebuilt alongside it —
  // a new account must not inherit the previous one's password or preferences.
  let root = options.root;
  let npcLibrary = createNativeNpcLibrary({ fs, root });
  const llm = createNativeLlm(doFetch);
  const comfy = createNativeComfy({
    fs,
    root: () => root,
    fetchImpl: doFetch,
    chatCompletion: (request) => llm.chatCompletion(request),
    importWorkflow: async () => {
      const [file] = await pick({ accept: jsonAccept });
      if (!file) return { canceled: true };
      return { canceled: false, fileName: file.name, json: file.text ?? '' };
    },
  });
  const accounts = createNativeAccounts({
    fs,
    root: options.root,
    onWorkspace: (next) => {
      root = next;
      npcLibrary = createNativeNpcLibrary({ fs, root });
    },
  });

  const filePathFor = (storage: StoredFolder, fileName: string) =>
    `${root}/${storedFolderPath(storage)}/${fileName}`;

  async function readJson(path: string): Promise<unknown> {
    return JSON.parse(await fs.readFile(path));
  }

  async function writeJson(path: string, value: unknown) {
    await fs.mkdir(path.slice(0, path.lastIndexOf('/')));
    await fs.writeFile(path, `${JSON.stringify(value)}\n`);
  }

  async function readState(): Promise<NativeState> {
    try {
      return (await readJson(`${root}/${stateFileName}`)) as NativeState;
    } catch {
      return {};
    }
  }

  async function writeState(patch: NativeState) {
    await writeJson(`${root}/${stateFileName}`, { ...(await readState()), ...patch });
  }

  async function exists(path: string) {
    try {
      await fs.readFile(path);
      return true;
    } catch {
      return false;
    }
  }

  /** Returns what should go on disk: the payload, or its encrypted envelope. */
  async function storedValue(request: Pick<SaveRequest, 'protection' | 'password' | 'value' | 'type'>) {
    const kind = encryptedKindByType[request.type];
    if (request.protection !== 'encrypted' || !kind) return request.value;
    return encryptFilePayload(kind, request.value, request.password);
  }

  async function save(request: SaveRequest): Promise<SaveResult> {
    const fileName = validatedStoredFileName(request.name);
    const filePath = filePathFor(request.storage, fileName);
    if (!request.overwrite && (await exists(filePath))) {
      return { fileName, name: storedJsonName(fileName), filePath, conflict: true };
    }
    await writeJson(filePath, await storedValue(request));
    return { fileName, name: storedJsonName(fileName), filePath };
  }

  async function loadStored(fileName: string, password: string, storage: StoredFolder) {
    const validated = validatedStoredFileName(fileName);
    const filePath = filePathFor(storage, validated);
    const stored = await readJson(filePath);
    const metadata = nativeFileMetadata(stored);
    const value = metadata.protection === 'encrypted'
      ? await decryptFilePayload(stored, password)
      : stored;
    return {
      fileName: validated,
      name: metadata.characterName ?? storedJsonName(validated),
      filePath,
      type: metadata.type,
      protection: metadata.protection,
      value,
    };
  }

  async function bundledDefaultWorkflow() {
    if (!options.defaultWorkflowUrl) {
      throw new Error('No workflow is available yet. Import one to get started.');
    }
    const response = await doFetch(options.defaultWorkflowUrl);
    if (!response.ok) {
      throw new Error(`Could not read the bundled workflow (HTTP ${response.status}).`);
    }
    return (await response.json()) as unknown;
  }

  /** The first workflow already stored, else the bundled default written out. */
  async function ensureWorkflow() {
    const stored = await listStoredFiles(fs, root, 'files');
    const workflows = stored.filter((file) => file.type === 'workflow' && file.compatible);
    const state = await readState();
    const remembered = workflows.find((file) => file.fileName === state.lastWorkflowFileName);
    const chosen = remembered ?? workflows[0];
    if (chosen) {
      return { fileName: chosen.fileName, filePath: filePathFor('files', chosen.fileName) };
    }
    const workflow = await bundledDefaultWorkflow();
    const fileName = 'default_normal_v43.json';
    const filePath = filePathFor('files', fileName);
    await writeJson(filePath, workflow);
    await writeState({ lastWorkflowFileName: fileName });
    return { fileName, filePath };
  }

  /** Where an imported file belongs, by what it turned out to be. */
  function folderForType(type: SavedFileSummary['type']): StoredFolder {
    if (type === 'session') return 'saves';
    if (type === 'lorebook') return 'lorebooks';
    if (type === 'character-card') return 'characters';
    return 'files';
  }

  /** A picked file lives outside the sandbox, so importing copies it in; the
   *  returned path is what the app then opens. */
  async function importPicked(file: PickedFile, storage?: StoredFolder) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(file.text ?? '');
    } catch (error) {
      throw Object.assign(new Error(`${file.name} is not a readable JSON file.`), { cause: error });
    }
    const metadata = nativeFileMetadata(parsed);
    const directory = `${root}/${storedFolderPath(storage ?? folderForType(metadata.type))}`;
    await fs.mkdir(directory);
    const fileName = freeImportName(validatedStoredFileName(file.name), await fs.readdir(directory));
    const filePath = `${directory}/${fileName}`;
    await writeJson(filePath, parsed);
    return { fileName, filePath, metadata };
  }

  /** Keeps path-based loads inside the app's own folders. */
  function validatedStoredPath(filePath: string) {
    const allowed = (Object.keys(storedFolderPaths) as StoredFolder[])
      .map((storage) => `${root}/${storedFolderPath(storage)}/`);
    const path = String(filePath ?? '');
    if (!allowed.some((prefix) => path.startsWith(prefix)) || path.includes('..')) {
      throw new Error('That file is outside the storage this app owns.');
    }
    return path;
  }

  async function loadPath(filePath: string, password: string) {
    const path = validatedStoredPath(filePath);
    const stored = await readJson(path);
    const metadata = nativeFileMetadata(stored);
    const value = metadata.protection === 'encrypted'
      ? await decryptFilePayload(stored, password)
      : stored;
    const fileName = path.slice(path.lastIndexOf('/') + 1);
    return {
      fileName,
      name: metadata.characterName ?? storedJsonName(fileName),
      filePath: path,
      type: metadata.type,
      protection: metadata.protection,
      value,
    };
  }

  const exportKinds = {
    workflow: { payload: 'workflow', type: 'workflow', title: 'Share Workflow File' },
    storybook: { payload: 'storybook', type: 'storybook', title: 'Share Storybook File' },
    session: { payload: 'session', type: 'session', title: 'Share RP Save' },
    character: { payload: 'characterCard', type: 'character-card', title: 'Share Character' },
    lorebook: { payload: 'lorebook', type: 'lorebook', title: 'Share Lorebook' },
  } as const;

  function benchmarkPath(kind: unknown, id?: unknown) {
    if (kind !== 'sets' && kind !== 'runs') throw new Error('Unknown benchmark storage.');
    const directory = `${root}/benchmarks/${kind}`;
    if (id === undefined) return directory;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(id)) {
      throw new Error('Invalid benchmark id.');
    }
    return `${directory}/${id}.json`;
  }

  return {
    ...llm,
    ...comfy,
    ...createNativeLocalModels(doFetch),

    /** Project-relative paths are what this build stores and shows; there is
     *  no absolute path a phone could usefully hand back. */
    resolveProjectPath: async (relativePath: string) => ({ path: String(relativePath ?? '') }),

    chatgpt: {
      state: async () => chatgptUnavailable(),
      signIn: async () => chatgptUnavailable(),
      cancelSignIn: async () => {},
      selectProfile: async () => chatgptUnavailable(),
      signOut: async () => chatgptUnavailable(),
      confirmUsage: async () => chatgptUnavailable(),
      openUsage: async () => chatgptUnavailable(),
      listModels: async () => chatgptUnavailable(),
    },
    ...createNativeImages(doFetch),
    ...createNativeSpeech(doFetch),
    isDesktopApp: false,

    accounts: {
      prepare: async () => accounts.prepare(),
      list: () => accounts.list(),
      create: (username: string, password: string) => accounts.create(username, password),
      unlock: (username: string, password: string) => accounts.unlock(username, password),
      useLocal: () => accounts.useLocal(),
      openFolder: () => accounts.openFolder(),
      delete: (password: string) => accounts.delete(password),
      getFilenamePrivacy: () => accounts.getFilenamePrivacy(),
      setFilenamePrivacy: (enabled: boolean) => accounts.setFilenamePrivacy(enabled),
    },

    listFiles: async (): Promise<SavedFileSummary[]> => {
      const groups = await Promise.all(
        (['files', 'saves', 'lorebooks'] as const).map((storage) => listStoredFiles(fs, root, storage)),
      );
      return groups.flat().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    },

    listCharacterFiles: async (): Promise<SavedFileSummary[]> => {
      const files = await listStoredFiles(fs, root, 'characters');
      return files
        .filter((file) => file.type === 'character-card')
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    },

    loadFile: (fileName: string, password = '', storage: StoredFolder = 'files') =>
      loadStored(fileName, password, storage),

    tryLoadFile: async (fileName: string, password = '', storage: StoredFolder = 'files') => {
      try {
        return await loadStored(fileName, password, storage);
      } catch {
        return null;
      }
    },

    deleteFile: async (fileName: string, storage: StoredFolder = 'files') => {
      const validated = validatedStoredFileName(fileName);
      await fs.remove(filePathFor(storage, validated));
      return { fileName: validated };
    },

    saveSession: (name: string, session: unknown, protection: 'plain' | 'encrypted', password: string, overwrite = false) =>
      save({ name, value: session, password, protection, overwrite, storage: 'saves', type: 'session' }),

    saveLorebook: (name: string, lorebook: unknown, protection: 'plain' | 'encrypted', password: string, overwrite = false) =>
      save({ name, value: lorebook, password, protection, overwrite, storage: 'lorebooks', type: 'lorebook' }),

    saveStorybook: (name: string, storybook: unknown, protection: 'plain' | 'encrypted', password: string, overwrite = false) =>
      save({ name, value: storybook, password, protection, overwrite, storage: 'files', type: 'storybook' }),

    saveCharacter: (
      name: string,
      characterCard: unknown,
      protection: 'plain' | 'encrypted',
      password: string,
      overwrite = false,
      destination: StoredFolder = 'characters',
    ) => save({ name, value: characterCard, password, protection, overwrite, storage: destination, type: 'character-card' }),

    saveNamedWorkflow: (name: string, workflow: unknown, protection: 'plain' | 'encrypted', password: string, overwrite = false) =>
      save({ name, value: workflow, password, protection, overwrite, storage: 'files', type: 'workflow' }),

    saveCurrentSession: async (
      filePath: string,
      session: unknown,
      protection: 'plain' | 'encrypted',
      password = '',
    ) => {
      await writeJson(filePath, await storedValue({ value: session, protection, password, type: 'session' }));
      return { fileName: filePath.slice(filePath.lastIndexOf('/') + 1), filePath };
    },

    saveCurrentWorkflow: async (filePath: string, workflow: unknown) => {
      await writeJson(filePath, workflow);
      await writeState({ lastWorkflowFileName: filePath.slice(filePath.lastIndexOf('/') + 1) });
      return { filePath };
    },

    reloadWorkflow: async (filePath: string) => ({ filePath, workflow: await readJson(filePath) }),

    loadDefaultWorkflow: async () => {
      const { fileName, filePath } = await ensureWorkflow();
      return { fileName, filePath, workflow: await readJson(filePath) };
    },

    loadStartDialogState: async () => {
      const { fileName } = await ensureWorkflow();
      const state = await readState();
      return {
        workflowFileName: state.lastWorkflowFileName ?? fileName,
        targetFileName: state.lastStartTargetFileName ?? '',
      };
    },

    saveStartTarget: async (fileName: string) => {
      await writeState({ lastStartTargetFileName: validatedStoredFileName(fileName) });
    },

    restoreDefaultFiles: async () => {
      const { fileName, filePath } = await ensureWorkflow();
      return {
        restoredTypes: [] as string[],
        workflow: { fileName, filePath, value: await readJson(filePath) },
      };
    },

    loadSettings: async () => {
      const filePath = `${root}/${settingsFileName}`;
      try {
        const loaded = await settingsFromDisk(await readJson(filePath));
        return {
          filePath,
          settings: loaded.settings,
          apiKeyEncryptionAvailable: true,
          apiKeyDecryptionUnavailable: loaded.apiKeyDecryptionUnavailable,
        };
      } catch {
        return {
          filePath,
          settings: null,
          apiKeyEncryptionAvailable: true,
          apiKeyDecryptionUnavailable: false,
        };
      }
    },

    saveSettings: async (settings: AppSettings) => {
      const filePath = `${root}/${settingsFileName}`;
      await writeJson(filePath, await settingsForDisk(settings));
      return { filePath, apiKeyEncryptionAvailable: true };
    },

    getResourceStats: async () => ({
      ram: { usedBytes: 0, totalBytes: 0 },
      vram: null,
      updatedAt: new Date().toISOString(),
    }),

    selectFile: async () => {
      const [file] = await pick({ accept: jsonAccept });
      if (!file) return { canceled: true };
      const { fileName, filePath, metadata } = await importPicked(file);
      return {
        canceled: false,
        filePath,
        fileName,
        name: metadata.characterName ?? storedJsonName(fileName),
        ...metadata,
      };
    },

    selectCharacterFile: async () => {
      const [file] = await pick({ accept: jsonAccept });
      if (!file) return { canceled: true };
      const { fileName, filePath, metadata } = await importPicked(file, 'characters');
      return {
        canceled: false,
        filePath,
        fileName,
        name: metadata.characterName ?? storedJsonName(fileName),
        ...metadata,
      };
    },

    selectImages: async (multiple = true) => {
      const picked = await pick({ accept: imageAccept, multiple, asDataUrl: true });
      return {
        canceled: picked.length === 0,
        images: picked.map((file) => ({
          name: file.name,
          mimeType: file.mimeType,
          size: file.size,
          dataUrl: file.dataUrl ?? '',
        })),
      };
    },

    selectAudio: async () => {
      const [file] = await pick({ accept: audioAccept, asDataUrl: true });
      if (!file) return { canceled: true };
      return {
        canceled: false,
        audio: {
          name: file.name,
          mimeType: file.mimeType,
          size: file.size,
          dataUrl: file.dataUrl ?? '',
        },
      };
    },

    loadTextFile: async () => {
      const [file] = await pick({ accept: '.txt,.md,text/plain' });
      if (!file) return { canceled: true };
      return { canceled: false, fileName: file.name, contents: file.text ?? '' };
    },

    loadJsonFile: async () => {
      const [file] = await pick({ accept: jsonAccept });
      if (!file) return { canceled: true };
      return { canceled: false, fileName: file.name, contents: file.text ?? '' };
    },

    loadFilePath: (filePath: string, password = '') => loadPath(filePath, password),

    tryLoadFilePath: async (filePath: string, password = '') => {
      try {
        return await loadPath(filePath, password);
      } catch {
        return null;
      }
    },

    getNpcLibrary: (activeStorybookFileNames?: string[]) => npcLibrary.snapshot(activeStorybookFileNames),
    reloadNpcLibrary: (activeStorybookFileNames?: string[]) => npcLibrary.snapshot(activeStorybookFileNames),
    setWorkspaceProtection: (password: string) => npcLibrary.setPassword(password),

    // Nothing watches the sandbox for outside changes, so this never fires.
    onNpcLibraryChanged: () => () => {},

    // iOS has no folder to reveal; the path is returned for display only.
    openNpcLibraryFolder: async (setId?: string) => ({ path: npcLibrary.setDirectory(setId) }),

    createNpcLibrarySet: (name: string) => npcLibrary.createSet(name),
    duplicateNpcLibrarySet: (sourceSetId: string, newName?: string) =>
      npcLibrary.duplicateSet(sourceSetId, newName),
    renameNpcLibrarySet: (setId: string, newName: string) => npcLibrary.renameSet(setId, newName),
    deleteNpcLibrarySet: (setId: string) => npcLibrary.deleteSet(setId),

    getNpcImportPreview: () => npcLibrary.preview(),
    preferNpcSource: (fileName: string) => npcLibrary.preferSource(fileName),

    saveRpgraphFileToPath: async (request: Record<string, unknown>) => {
      const spec = exportKinds[request?.kind as keyof typeof exportKinds];
      if (!spec) throw new Error('That is not a shareable RPGraph file.');
      const protection = request.protection === 'encrypted' ? 'encrypted' : 'plain';
      if (request.protection !== 'plain' && request.protection !== 'encrypted') {
        throw new Error('Choose Plain JSON or Password encrypted.');
      }
      const value = await storedValue({
        value: request[spec.payload],
        protection,
        password: String(request.password ?? ''),
        type: spec.type,
      });
      const name = exportBaseName(request.name, spec.type);
      const fileName = `${name}.json`;
      const result = await share({
        fileName,
        data: `${JSON.stringify(value)}
`,
        mimeType: 'application/json',
        encoding: 'utf8',
        title: spec.title,
      });
      return result.shared
        ? { canceled: false, filePath: result.uri, fileName, name }
        : { canceled: true };
    },

    benchmarks: {
      list: async (kind: 'sets' | 'runs') => {
        const directory = benchmarkPath(kind);
        const documents: unknown[] = [];
        for (const fileName of (await fs.readdir(directory)).filter((n) => n.endsWith('.json')).sort()) {
          try {
            documents.push(await readJson(`${directory}/${fileName}`));
          } catch {
            // A damaged benchmark file is skipped rather than failing the list.
          }
        }
        return documents;
      },
      save: async (kind: 'sets' | 'runs', id: string, document: unknown) => {
        await writeJson(benchmarkPath(kind, id), document);
      },
      delete: async (kind: 'sets' | 'runs', id: string) => {
        await fs.remove(benchmarkPath(kind, id));
      },
      exportJson: async (name: string, document: unknown) => {
        const result = await share({
          fileName: `${exportBaseName(name, 'benchmark')}.json`,
          data: `${JSON.stringify(document, null, 2)}
`,
          mimeType: 'application/json',
          encoding: 'utf8',
          title: 'Share Benchmark JSON',
        });
        return { canceled: !result.shared };
      },
      exportImage: async (name: string, bytes: Uint8Array) => {
        // Same guard as the desktop: only a real JPEG leaves the app.
        if (!(bytes instanceof Uint8Array) || bytes.length < 3 || bytes.length > 64 * 1024 * 1024
          || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
          throw new Error('The benchmark image is not a JPEG file.');
        }
        const result = await share({
          fileName: `${exportBaseName(name, 'benchmark')}.jpg`,
          data: bytesToBase64(bytes),
          mimeType: 'image/jpeg',
          encoding: 'base64',
          title: 'Share Benchmark Image',
        });
        return result.shared ? { canceled: false, filePath: result.uri } : { canceled: true };
      },
    },

    minimizeWindow: async () => {},
    toggleMaximizeWindow: async () => ({ isMaximized: false }),
    toggleFullScreenWindow: async () => ({ isFullScreen: false }),
    closeWindow: async () => {},
    onWindowCleanupBeforeClose: () => () => {},
    finishWindowCloseCleanup: async () => {},
    setZoomFactor: () => {},
  };
}
