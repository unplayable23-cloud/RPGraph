(function () {
  // If running inside the desktop Electron app, do nothing
  if (window.rpgraph) {
    return;
  }

  console.log('[RPGraph] Initializing Mobile / Web Browser Client Bridge...');

  const eventListeners = new Map();
  let eventSource = null;
  let sseReconnectTimer = null;

  function initEventSource() {
    if (eventSource) return;
    try {
      eventSource = new EventSource('/api/events');

      eventSource.onopen = () => {
        // Connected
      };

      eventSource.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const { subChannel, data } = payload;
          const listeners = eventListeners.get(subChannel);
          if (listeners) {
            listeners.forEach((callback) => {
              try {
                callback({}, ...(Array.isArray(data) ? data : [data]));
              } catch (err) {
                console.error('[RPGraph] Error in event listener:', err);
              }
            });
          }
        } catch {
          // Heartbeat or ping
        }
      };

      eventSource.onerror = () => {
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        clearTimeout(sseReconnectTimer);
        sseReconnectTimer = setTimeout(initEventSource, 3000);
      };
    } catch (e) {
      console.warn('[RPGraph] Failed to initialize SSE:', e);
    }
  }

  initEventSource();

  function on(channel, listener) {
    if (!eventListeners.has(channel)) {
      eventListeners.set(channel, new Set());
    }
    eventListeners.get(channel).add(listener);
    return () => removeListener(channel, listener);
  }

  function removeListener(channel, listener) {
    const listeners = eventListeners.get(channel);
    if (listeners) {
      listeners.delete(listener);
    }
  }

  async function invokeRpc(channel, ...args) {
    const res = await fetch('/api/ipc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, args }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }
    const data = await res.json();
    if (data.error) {
      const error = new Error(data.error.message || 'Server error');
      if (data.error.code) error.code = data.error.code;
      if (data.error.name) error.name = data.error.name;
      throw error;
    }
    return data.result;
  }

  let nextStreamRequestId = 1;

  const baseBridge = {
    // LLM Chat Completion with live streaming tokens and reasoning
    chatCompletion: async (request, onAbort, onReasoningTokens) => {
      const requestId = nextStreamRequestId++;
      const chunkChannel = `llm:chat-stream-chunk:${requestId}`;
      const reasoningChannel = `llm:chat-stream-reasoning:${requestId}`;

      const chunkListener = (_event, deltaText) => {
        // If the request object passed onChunk or similar, handle if provided
      };

      const reasoningListener = (_event, tokenCount) => {
        if (typeof onReasoningTokens === 'function' && Number.isFinite(tokenCount)) {
          onReasoningTokens(tokenCount);
        }
      };

      const requestWithoutSignal = { ...request };
      delete requestWithoutSignal.signal;

      on(chunkChannel, chunkListener);
      on(reasoningChannel, reasoningListener);

      try {
        return await invokeRpc('llm:chat-completion-stream', {
          ...requestWithoutSignal,
          requestId,
        });
      } finally {
        removeListener(chunkChannel, chunkListener);
        removeListener(reasoningChannel, reasoningListener);
      }
    },

    listCompatibleModels: (connection, onAbort) =>
      invokeRpc('llm:list-models', { connection, includeCapabilities: true }),
    listModels: (connection, onAbort) =>
      invokeRpc('llm:list-models', { connection }),
    listLmStudioModels: (connection, onAbort) =>
      invokeRpc('lmstudio:list-models', { connection }),
    listLlamaCppModels: (connection, onAbort) =>
      invokeRpc('llamacpp:list-models', { connection }),
    listUnslothModels: (connection) =>
      invokeRpc('unsloth:list', { connection }),
    loadUnslothModel: (connection) =>
      invokeRpc('unsloth:load', { connection }),
    isUnslothModelLoaded: (connection) =>
      invokeRpc('unsloth:probe', { connection }),
    unloadUnslothModels: (connection) =>
      invokeRpc('unsloth:unload', { connection }),
    loadLlamaCppModel: (connection) =>
      invokeRpc('llamacpp:load-model', { connection }),
    isLlamaCppModelLoaded: (connection) =>
      invokeRpc('llamacpp:model-loaded', { connection }),
    unloadLlamaCppModels: (connection) =>
      invokeRpc('llamacpp:unload-models', { connection }),
    listOpenRouterModels: (connection, onAbort) =>
      invokeRpc('openrouter:list-models', { connection }),
    listCompositeModels: (connection) =>
      invokeRpc('composite:list-models', { connection }),
    listGeminiModels: (connection, onAbort) =>
      invokeRpc('gemini:list-models', { connection }),
    listVeniceModels: (connection) =>
      invokeRpc('venice:list-models', { connection }),
    generateVeniceSpeech: (request) =>
      invokeRpc('venice:generate-speech', request),
    generateVeniceImages: (request) =>
      invokeRpc('venice:generate-images', request),
    generateOpenRouterImages: (request) =>
      invokeRpc('openrouter:generate-images', request),
    loadLmStudioModel: (connection) =>
      invokeRpc('lmstudio:load-model', { connection }),
    isLmStudioModelLoaded: (connection) =>
      invokeRpc('lmstudio:model-loaded', { connection }),
    unloadLmStudioModels: (connection) =>
      invokeRpc('lmstudio:unload-models', { connection }),
    listOllamaModels: (connection) =>
      invokeRpc('ollama:list-models', { connection }),
    loadOllamaModel: (connection) =>
      invokeRpc('ollama:load-model', { connection }),
    isOllamaModelLoaded: (connection) =>
      invokeRpc('ollama:model-loaded', { connection }),
    unloadOllamaModels: (connection) =>
      invokeRpc('ollama:unload-models', { connection }),

    // Speech Audio Generation
    generateOpenRouterSpeech: (request, onChunk) => {
      const requestId = nextStreamRequestId++;
      const channel = `openrouter:speech-chunk:${requestId}`;
      const listener = (_event, base64Chunk) => onChunk?.(base64Chunk);
      on(channel, listener);
      return invokeRpc('openrouter:generate-speech', { ...request, requestId })
        .finally(() => removeListener(channel, listener));
    },
    generateGeminiSpeech: (request, onChunk) => {
      const requestId = nextStreamRequestId++;
      const channel = `gemini:speech-chunk:${requestId}`;
      const listener = (_event, base64Chunk) => onChunk?.(base64Chunk);
      on(channel, listener);
      return invokeRpc('gemini:generate-speech', { ...request, requestId })
        .finally(() => removeListener(channel, listener));
    },

    // Files & Storage
    listFiles: () => invokeRpc('file:list'),
    listCharacterFiles: () => invokeRpc('character:list'),
    getNpcImportPreview: () => invokeRpc('npc-library:preview'),
    preferNpcSource: (fileName) => invokeRpc('npc-library:prefer-source', fileName),
    getNpcLibrary: (activeStorybookFileNames) =>
      invokeRpc('npc-library:get', activeStorybookFileNames),
    reloadNpcLibrary: (activeStorybookFileNames) =>
      invokeRpc('npc-library:reload', activeStorybookFileNames),
    setWorkspaceProtection: (password) =>
      invokeRpc('workspace:protection', password),
    onNpcLibraryChanged: (callback) => on('npc-library:changed', callback),
    openNpcLibraryFolder: () => invokeRpc('npc-library:open-folder'),
    saveNamedWorkflow: (name, workflow, protection, password, overwrite = false) =>
      invokeRpc('workflow:save-named', { name, workflow, protection, password, overwrite }),
    saveRpgraphFileToPath: (request) =>
      invokeRpc('file:save-to-path', request),
    loadFile: (fileName, password = '', storage = 'files') =>
      invokeRpc('file:load', { fileName, password, storage }),
    tryLoadFile: (fileName, password = '', storage = 'files') =>
      invokeRpc('file:try-load', { fileName, password, storage }),
    loadFilePath: (filePath, password = '') =>
      invokeRpc('file:load-file', { filePath, password }),
    tryLoadFilePath: (filePath, password = '') =>
      invokeRpc('file:try-load-file', { filePath, password }),
    selectFile: () => invokeRpc('file:select'),
    selectCharacterFile: () => invokeRpc('character:select'),
    selectImages: (multiple = true) => invokeRpc('image:select', { multiple }),
    deleteFile: (fileName, storage = 'files') =>
      invokeRpc('file:delete', { fileName, storage }),
    loadTextFile: () => invokeRpc('text-file:load'),
    loadJsonFile: (options) => invokeRpc('json-file:load', options),
    loadDefaultWorkflow: () => invokeRpc('workflow:load-default'),
    loadStartDialogState: () => invokeRpc('start-dialog:load-state'),
    saveStartTarget: (target) => invokeRpc('start-dialog:save-target', target),
    resolveProjectPath: (candidate) => invokeRpc('app:resolve-project-path', candidate),
    restoreDefaultFiles: () => invokeRpc('defaults:restore-files'),
    reloadWorkflow: () => invokeRpc('workflow:reload'),
    saveCurrentWorkflow: (workflow, protection, password) =>
      invokeRpc('workflow:save-current', { workflow, protection, password }),

    // Settings
    loadSettings: () => invokeRpc('settings:load'),
    saveSettings: (settings) => invokeRpc('settings:save', settings),
    getResourceStats: () => invokeRpc('system:resource-stats'),
    saveSession: (name, session, protection, password, overwrite = false) =>
      invokeRpc('session:save', { name, session, protection, password, overwrite }),
    saveStorybook: (name, storybook, protection, password, overwrite = false) =>
      invokeRpc('storybook:save', { name, storybook, protection, password, overwrite }),
    saveLorebook: (name, lorebook, protection, password, overwrite = false) =>
      invokeRpc('lorebook:save', { name, lorebook, protection, password, overwrite }),
    saveCharacter: (name, character, protection, password, overwrite = false, destination = 'npc-characters') =>
      invokeRpc('character:save', { name, character, protection, password, overwrite, destination }),
    saveCurrentSession: (request) =>
      invokeRpc('session:save-current', request),

    // Sub-namespaces
    chatgpt: {
      state: () => invokeRpc('chatgpt:state'),
      signIn: (profileId) => invokeRpc('chatgpt:sign-in', profileId),
      cancelSignIn: () => invokeRpc('chatgpt:cancel-sign-in'),
      selectProfile: (profileId) => invokeRpc('chatgpt:select-profile', profileId),
      signOut: (profileId) => invokeRpc('chatgpt:sign-out', profileId),
      confirmUsage: (profileId) => invokeRpc('chatgpt:confirm-usage', profileId),
      openUsage: () => invokeRpc('chatgpt:open-usage'),
      listModels: (connection, onAbort) => invokeRpc('llm:list-models', { connection }),
    },

    accounts: {
      prepare: () => invokeRpc('accounts:prepare'),
      list: () => invokeRpc('accounts:list'),
      create: (username, password) => invokeRpc('accounts:create', { username, password }),
      unlock: (username, password) => invokeRpc('accounts:unlock', { username, password }),
      useLocal: () => invokeRpc('accounts:local'),
      openFolder: () => invokeRpc('accounts:open-folder'),
      delete: (password) => invokeRpc('accounts:delete', { password }),
      getFilenamePrivacy: () => invokeRpc('accounts:filename-privacy'),
      setFilenamePrivacy: (enabled) => invokeRpc('accounts:set-filename-privacy', enabled),
    },

    benchmarks: {
      list: () => invokeRpc('benchmarks:list'),
      save: (name, report) => invokeRpc('benchmarks:save', { name, report }),
      delete: (name) => invokeRpc('benchmarks:delete', name),
      exportJson: (name, text) => invokeRpc('benchmarks:export', { name, text }),
      exportImage: (name, bytes) => invokeRpc('benchmarks:export-image', { name, bytes }),
    },

    webServer: {
      getStatus: () => invokeRpc('webserver:status'),
      start: (options) => invokeRpc('webserver:start', options),
      stop: () => invokeRpc('webserver:stop'),
      saveConfig: (config) => invokeRpc('webserver:save-config', config),
    },

    // Window controls (graceful browser implementations)
    minimizeWindow: () => {},
    toggleMaximizeWindow: () => {},
    toggleFullScreenWindow: () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    },
    closeWindow: () => {
      window.close();
    },
    onWindowCleanupBeforeClose: () => () => {},
    finishWindowCloseCleanup: async () => {},
    setZoomFactor: (factor) => {
      document.body.style.zoom = String(factor);
    },
  };

  // Wrap in a Proxy to automatically route any unmapped method calls
  window.rpgraph = new Proxy(baseBridge, {
    get(target, prop) {
      if (prop in target) {
        return target[prop];
      }
      return (...args) => {
        return invokeRpc(String(prop), ...args);
      };
    },
  });

  window.__RPGRAPH_WEB_MODE__ = true;
  console.log('[RPGraph] Mobile / Web Client Bridge Ready.');
})();
