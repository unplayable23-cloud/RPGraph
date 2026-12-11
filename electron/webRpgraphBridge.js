(function () {
  // If running inside the desktop Electron app, do nothing
  if (window.rpgraph) {
    return;
  }

  console.log('[RPGraph] Initializing Mobile / Web Browser Client Bridge...');

  // Resolve authentication token (cookie-authed injected token -> ?token= query param -> stored token).
  //
  // The server injects __RPGRAPH_AUTH_TOKEN__ only when the request already
  // carries a valid pairing cookie or token; unauthenticated callers get none.
  function resolveAuthToken() {
    let urlToken = '';
    try {
      const params = new URLSearchParams(window.location.search || '');
      urlToken = params.get('token') || '';
      if (urlToken) {
        params.delete('token');
        const cleanQuery = params.toString();
        const cleanUrl =
          window.location.pathname + (cleanQuery ? `?${cleanQuery}` : '') + (window.location.hash || '');
        window.history?.replaceState?.(null, '', cleanUrl);
      }
    } catch {}

    const injected =
      typeof window.__RPGRAPH_AUTH_TOKEN__ === 'string' && window.__RPGRAPH_AUTH_TOKEN__
        ? window.__RPGRAPH_AUTH_TOKEN__
        : '';
    const resolved =
      injected ||
      urlToken ||
      (() => {
        try {
          return window.localStorage.getItem('rpgraph_auth_token') || '';
        } catch {
          return '';
        }
      })();

    // Remember a token confirmed by the server or explicitly passed via pairing URL.
    if (resolved && (resolved === injected || resolved === urlToken)) {
      try {
        window.localStorage.setItem('rpgraph_auth_token', resolved);
      } catch {}
    }
    return resolved;
  }

  function extractTokenFromInput(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      const fromUrl = parsed.searchParams.get('token');
      if (fromUrl) return fromUrl.trim();
    } catch {}
    const match = /[?&]token=([0-9a-fA-F]{16,128})/.exec(trimmed);
    if (match) return match[1];
    return trimmed;
  }

  function showPairingPrompt() {
    if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
      return;
    }
    if (document.getElementById('rpgraph-pairing-overlay')) return;
    const splash = document.getElementById('startup-splash');
    if (splash) splash.setAttribute('hidden', '');

    const overlay = document.createElement('div');
    overlay.id = 'rpgraph-pairing-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Device Pairing Required');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:2147483645;display:grid;place-items:center;padding:20px;' +
      'background:rgba(9,13,20,0.94);color:#e2e8f0;font:400 14px/1.5 system-ui,sans-serif;';

    const card = document.createElement('form');
    card.style.cssText =
      'width:min(420px,100%);padding:22px;border-radius:14px;background:#111a2a;' +
      'border:1px solid rgba(148,163,184,0.24);box-shadow:0 18px 44px rgba(0,0,0,0.55);' +
      'display:flex;flex-direction:column;gap:12px;';

    const title = document.createElement('h2');
    title.style.cssText = 'margin:0;font-size:17px;font-weight:700;color:#f8fafc;';
    title.textContent = 'Phone Pairing Required';

    const desc = document.createElement('p');
    desc.style.cssText = 'margin:0;font-size:13px;color:#94a3b8;';
    desc.textContent =
      'Scan the QR code in RPGraph Studio → Web Server on your computer, or paste the Paired Link or token below.';

    const input = document.createElement('input');
    input.type = 'password';
    input.placeholder = 'Paste Paired Link or token';
    input.autocomplete = 'off';
    input.style.cssText =
      'padding:10px 12px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);' +
      'background:#090d14;color:#f8fafc;font:500 13px/1.4 ui-monospace,monospace;';

    const btn = document.createElement('button');
    btn.type = 'submit';
    btn.textContent = 'Pair Device';
    btn.style.cssText =
      'padding:10px 14px;border-radius:8px;border:none;background:#38bdf8;color:#090d14;' +
      'font:700 13.5px/1.2 system-ui,sans-serif;cursor:pointer;';

    card.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const candidate = extractTokenFromInput(input.value);
      if (!candidate) return;
      try {
        window.localStorage.setItem('rpgraph_auth_token', candidate);
      } catch {}
      window.location.assign(`${window.location.pathname || '/'}?token=${encodeURIComponent(candidate)}`);
    });

    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(input);
    card.appendChild(btn);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  const authToken = resolveAuthToken();
  const clientId =
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `client-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`);
  window.__RPGRAPH_CLIENT_ID__ = clientId;

  const eventListeners = new Map();
  let eventSource = null;
  let sseReconnectTimer = null;
  let sseReconnectDelayMs = 1000;
  let sseEverConnected = false;

  function updateOfflineBanner(connected) {
    if (typeof document === 'undefined' || !document.documentElement) return;
    document.documentElement.classList.toggle('rpgraph-sse-offline', !connected);
    try {
      window.dispatchEvent(new CustomEvent('rpgraph:sse-status', { detail: { connected, clientId } }));
    } catch {}
    if (!document.body) return;
    let banner = document.getElementById('rpgraph-sse-offline-banner');
    if (connected) {
      if (banner) banner.remove();
      return;
    }
    if (!sseEverConnected) return;
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'rpgraph-sse-offline-banner';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      banner.style.cssText =
        'position:fixed;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);' +
        'z-index:2147483640;padding:6px 14px;border-radius:999px;background:rgba(127,29,29,0.94);' +
        'border:1px solid rgba(248,113,113,0.55);color:#fecaca;font:600 12px/1.35 system-ui,sans-serif;' +
        'box-shadow:0 6px 20px rgba(0,0,0,0.45);pointer-events:none;';
      banner.textContent = 'Connection lost — reconnecting to RPGraph Studio…';
      document.body.appendChild(banner);
    }
  }

  function initEventSource() {
    if (eventSource) return;
    if (!authToken && window.__RPGRAPH_AUTH_REQUIRED__) return;
    try {
      const qs = new URLSearchParams();
      if (authToken) qs.set('token', authToken);
      if (clientId) qs.set('clientId', clientId);
      const sseUrl = `/api/events${qs.toString() ? `?${qs.toString()}` : ''}`;
      eventSource = new EventSource(sseUrl);

      eventSource.onopen = () => {
        sseEverConnected = true;
        sseReconnectDelayMs = 1000;
        updateOfflineBanner(true);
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
        updateOfflineBanner(false);
        clearTimeout(sseReconnectTimer);
        const delay = sseReconnectDelayMs;
        sseReconnectDelayMs = Math.min(15000, sseReconnectDelayMs * 2);
        sseReconnectTimer = setTimeout(initEventSource, delay);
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

  function isLongRunningChannel(channel) {
    return (
      channel.startsWith('llm:') ||
      channel.startsWith('comfy:') ||
      channel.includes('generate-') ||
      channel.includes('load')
    );
  }

  async function invokeRpc(channel, ...args) {
    const timeoutMs = isLongRunningChannel(channel) ? 600000 : 60000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const headers = {
        'Content-Type': 'application/json',
        'X-RPGraph-Client-Id': clientId,
      };
      if (authToken) {
        headers['X-RPGraph-Token'] = authToken;
      }
      const res = await fetch('/api/ipc', {
        method: 'POST',
        headers,
        body: JSON.stringify({ channel, args, clientId }),
        signal: controller ? controller.signal : undefined,
      });
      if (!res.ok) {
        if (res.status === 401) {
          try {
            window.localStorage?.removeItem?.('rpgraph_auth_token');
          } catch {}
          showPairingPrompt();
        }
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
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Browser-native file picker helper for Mobile / Web mode (P1-1)
  function pickBrowserFiles({ accept = '*/*', multiple = false } = {}) {
    if (typeof document === 'undefined') {
      return Promise.resolve([]);
    }
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.multiple = Boolean(multiple);
      input.style.display = 'none';
      let settled = false;
      let focusCancelTimer = null;
      const onWindowFocus = () => {
        if (settled) return;
        // Fallback for browsers (e.g. older iOS Safari) that do not fire the
        // HTMLInputElement `cancel` event when the user dismisses the picker.
        focusCancelTimer = setTimeout(() => {
          finish(Array.from(input.files || []));
        }, 800);
      };
      const finish = (files) => {
        if (settled) return;
        settled = true;
        if (focusCancelTimer !== null) {
          clearTimeout(focusCancelTimer);
          focusCancelTimer = null;
        }
        window.removeEventListener('focus', onWindowFocus);
        input.remove();
        resolve(files);
      };
      input.addEventListener('change', () => {
        finish(Array.from(input.files || []));
      });
      input.addEventListener('cancel', () => {
        finish([]);
      });
      window.addEventListener('focus', onWindowFocus, { once: true });
      document.body.appendChild(input);
      input.click();
    });
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Unable to read file'));
      reader.readAsDataURL(file);
    });
  }

  let nextStreamRequestId = 1;
  let nextLlmRequestId = 1;

  function withoutSignal(request) {
    const copy = { ...(request || {}) };
    delete copy.signal;
    return copy;
  }

  // main.cjs never throws across the bridge: it returns sentinel objects.
  // Without this translation the renderer treats an error envelope as a
  // successful completion.
  function unwrapLlmResult(result) {
    if (result && result.__rpgraphLlmCancelled) {
      throw new Error('The LLM request was cancelled.');
    }
    if (result && result.__rpgraphLlmError) {
      const error = new Error(result.message || 'The LLM request failed.');
      error.name = typeof result.name === 'string' && result.name ? result.name : 'Error';
      for (const field of ['code', 'status', 'requestId', 'param']) {
        if (typeof result[field] === 'string' || typeof result[field] === 'number') {
          error[field] = result[field];
        }
      }
      throw error;
    }
    return result;
  }

  function cancelLlmRequest(requestId) {
    return invokeRpc('llm:cancel-request', requestId).catch(() => {});
  }

  const baseBridge = {
    // Non-streaming completion.
    chatCompletion: async (request, onAbort) => {
      const requestId = nextLlmRequestId++;
      if (typeof onAbort === 'function') {
        onAbort(() => {
          void cancelLlmRequest(requestId);
        });
      }
      const result = await invokeRpc('llm:chat-completion', {
        ...withoutSignal(request),
        requestId,
      });
      return unwrapLlmResult(result);
    },

    // Streaming completion: main streams deltas over SSE sub-channels keyed by
    // requestId. Mirrors preload's accumulating onChunk contract.
    streamChatCompletion: async (request, onChunk, onAbort, onReasoningTokens) => {
      const requestId = nextLlmRequestId++;
      const chunkChannel = `llm:chat-stream-chunk:${requestId}`;
      const reasoningChannel = `llm:chat-stream-reasoning:${requestId}`;
      let streamedText = '';

      const offChunk = on(chunkChannel, (_event, deltaText) => {
        streamedText += String(deltaText ?? '');
        try {
          onChunk?.(streamedText);
        } catch (err) {
          console.error('[RPGraph] stream onChunk failed:', err);
        }
      });
      const offReasoning = on(reasoningChannel, (_event, tokenCount) => {
        if (typeof onReasoningTokens === 'function' && Number.isFinite(tokenCount)) {
          onReasoningTokens(tokenCount);
        }
      });
      if (typeof onAbort === 'function') {
        onAbort(() => {
          void cancelLlmRequest(requestId);
        });
      }

      try {
        const result = await invokeRpc('llm:chat-completion-stream', {
          ...withoutSignal(request),
          requestId,
        });
        return unwrapLlmResult(result);
      } finally {
        offChunk();
        offReasoning();
      }
    },

    listCompatibleModels: (connection, _onAbort) =>
      invokeRpc('llm:list-models', { connection, includeCapabilities: true }).then(unwrapLlmResult),
    listModels: (connection, _onAbort) =>
      invokeRpc('llm:list-models', { connection }).then(unwrapLlmResult),
    listLmStudioModels: (connection, _onAbort) =>
      invokeRpc('lmstudio:list-models', { connection }).then(unwrapLlmResult),
    listLlamaCppModels: (connection, _onAbort) =>
      invokeRpc('llamacpp:list-models', { connection }).then(unwrapLlmResult),
    listUnslothModels: (connection) =>
      invokeRpc('unsloth:list', { connection }).then(unwrapLlmResult),
    loadUnslothModel: (connection) =>
      invokeRpc('unsloth:load', { connection }).then(unwrapLlmResult),
    isUnslothModelLoaded: (connection) =>
      invokeRpc('unsloth:probe', { connection }).then(unwrapLlmResult),
    unloadUnslothModels: (connection) =>
      invokeRpc('unsloth:unload', { connection }).then(unwrapLlmResult),
    loadLlamaCppModel: (connection) =>
      invokeRpc('llamacpp:load-model', { connection }),
    isLlamaCppModelLoaded: (connection) =>
      invokeRpc('llamacpp:model-loaded', { connection }),
    unloadLlamaCppModels: (connection) =>
      invokeRpc('llamacpp:unload-models', { connection }),
    listOpenRouterModels: (connection, _onAbort) =>
      invokeRpc('openrouter:list-models', { connection }).then(unwrapLlmResult),
    listCompositeModels: (connection) =>
      invokeRpc('composite:list-models', { connection }),
    listGeminiModels: (connection, _onAbort) =>
      invokeRpc('gemini:list-models', { connection }).then(unwrapLlmResult),
    listVeniceModels: (connection) =>
      invokeRpc('venice:list-models', { connection }),
    generateVeniceSpeech: (request) =>
      invokeRpc('venice:generate-speech', request),
    generateVeniceImages: (request) =>
      invokeRpc('venice:generate-images', request),
    generateOpenRouterImages: (request) =>
      invokeRpc('openrouter:generate-images', request).then(unwrapLlmResult),
    generateOpenAiCompatibleImages: (request) =>
      invokeRpc('openai-compatible:generate-images', request).then(unwrapLlmResult),
    loadLmStudioModel: (connection) =>
      invokeRpc('lmstudio:load-model', { connection }).then(unwrapLlmResult),
    isLmStudioModelLoaded: (connection) =>
      invokeRpc('lmstudio:model-loaded', { connection }).then(unwrapLlmResult),
    unloadLmStudioModels: (connection) =>
      invokeRpc('lmstudio:unload-models', { connection }),
    listOllamaModels: (connection, _onAbort) =>
      invokeRpc('ollama:list-models', { connection }).then(unwrapLlmResult),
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
      return invokeRpc('openrouter:generate-speech', { ...request, requestId }).finally(() =>
        removeListener(channel, listener),
      );
    },
    generateGeminiSpeech: (request, onChunk) => {
      const requestId = nextStreamRequestId++;
      const channel = `gemini:speech-chunk:${requestId}`;
      const listener = (_event, base64Chunk) => onChunk?.(base64Chunk);
      on(channel, listener);
      return invokeRpc('gemini:generate-speech', { ...request, requestId }).finally(() =>
        removeListener(channel, listener),
      );
    },

    // Files & Storage
    listFiles: () => invokeRpc('file:list'),
    confirmV3Migration: (summary) =>
      typeof window.confirm === 'function'
        ? window.confirm(
            typeof summary === 'string' && summary
              ? summary
              : 'Migrate character card to V3 format?',
          )
        : true,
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
    openNpcLibraryFolder: (setId) => invokeRpc('npc-library:open-folder', setId),
    createNpcLibrarySet: (name) => invokeRpc('npc-library:create-set', name),
    duplicateNpcLibrarySet: (sourceSetId, newName) =>
      invokeRpc('npc-library:duplicate-set', { sourceSetId, newName }),
    renameNpcLibrarySet: (setId, newName) =>
      invokeRpc('npc-library:rename-set', { setId, newName }),
    deleteNpcLibrarySet: (setId) => invokeRpc('npc-library:delete-set', setId),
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

    // Web / Mobile browser-native file pickers (P1-1)
    selectFile: async () => {
      const files = await pickBrowserFiles({ accept: '.json,application/json', multiple: false });
      if (!files.length) return { canceled: true };
      const file = files[0];
      const contents = await file.text();
      return invokeRpc('file:upload-selected', {
        fileName: file.name,
        contents,
        kind: 'files',
      });
    },
    selectCharacterFile: async () => {
      const files = await pickBrowserFiles({ accept: '.json,application/json', multiple: false });
      if (!files.length) return { canceled: true };
      const file = files[0];
      const contents = await file.text();
      return invokeRpc('file:upload-selected', {
        fileName: file.name,
        contents,
        kind: 'characters',
      });
    },
    selectImages: async (multiple = true) => {
      const files = await pickBrowserFiles({
        accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
        multiple,
      });
      if (!files.length) return { canceled: true, images: [] };
      const maxPerImage = 10 * 1024 * 1024;
      const maxTotal = 25 * 1024 * 1024;
      let total = 0;
      for (const file of files) {
        if (file.size > maxPerImage) {
          throw new Error(`Selected image is too large: ${file.name} exceeds 10 MB.`);
        }
        total += file.size;
      }
      if (total > maxTotal) {
        throw new Error('Selected images exceed the 25 MB total limit.');
      }
      const images = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          mimeType: file.type || 'image/png',
          size: file.size,
          dataUrl: await readFileAsDataUrl(file),
        })),
      );
      return { canceled: false, images };
    },
    selectAudio: async () => {
      const files = await pickBrowserFiles({ accept: 'audio/mpeg,.mp3', multiple: false });
      if (!files.length) return { canceled: true };
      const file = files[0];
      if (file.size > 15 * 1024 * 1024) {
        throw new Error(`Selected audio file is too large: ${file.name} exceeds 15 MB.`);
      }
      return {
        canceled: false,
        audio: {
          name: file.name,
          mimeType: 'audio/mpeg',
          size: file.size,
          dataUrl: await readFileAsDataUrl(file),
        },
      };
    },
    deleteFile: (fileName, storage = 'files') =>
      invokeRpc('file:delete', { fileName, storage }),
    loadTextFile: async () => {
      const files = await pickBrowserFiles({
        accept: '.txt,.md,.markdown,.json,.jsonl,.csv,.tsv,.xml,.html,.css,.js,.ts,.yaml,.yml,.toml,.ini,.log,.prompt,text/*',
        multiple: false,
      });
      if (!files.length) return { canceled: true };
      const file = files[0];
      return {
        canceled: false,
        fileName: file.name,
        contents: await file.text(),
      };
    },
    loadJsonFile: async (_options) => {
      const files = await pickBrowserFiles({ accept: '.json,application/json', multiple: false });
      if (!files.length) return { canceled: true };
      const file = files[0];
      return {
        canceled: false,
        fileName: file.name,
        contents: await file.text(),
      };
    },
    loadDefaultWorkflow: () => invokeRpc('workflow:load-default'),
    loadStartDialogState: () => invokeRpc('start-dialog:load-state'),
    saveStartTarget: (target) => invokeRpc('start-dialog:save-target', target),
    resolveProjectPath: (candidate) => invokeRpc('app:resolve-project-path', candidate),
    restoreDefaultFiles: () => invokeRpc('defaults:restore-files'),
    reloadWorkflow: (filePath) => invokeRpc('workflow:reload', filePath),
    saveCurrentWorkflow: (filePath, workflow) =>
      typeof filePath === 'object' && filePath !== null
        ? invokeRpc('workflow:save-current', filePath)
        : invokeRpc('workflow:save-current', { filePath, workflow }),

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
    saveCharacter: (name, characterCard, protection, password, overwrite = false, destination = 'characters', npcSetId) =>
      invokeRpc('character:save', { name, characterCard, protection, password, overwrite, destination, npcSetId }),
    saveCurrentSession: (filePath, session, protection, password) =>
      typeof filePath === 'object' && filePath !== null
        ? invokeRpc('session:save-current', filePath)
        : invokeRpc('session:save-current', { filePath, session, protection, password }),

    // ComfyUI integration RPCs
    checkComfyConnection: (request) => invokeRpc('comfy:check-connection', request),
    listComfyModels: (request) => invokeRpc('comfy:list-models', request),
    listComfySamplersAndSchedulers: (request) => invokeRpc('comfy:list-sampler-schedulers', request),
    inspectComfyWorkflow: (request) => invokeRpc('comfy:inspect-workflow', request),
    repairComfyWorkflow: (request) => invokeRpc('comfy:repair-workflow', request),
    applyComfyWorkflowRepair: (request) => invokeRpc('comfy:apply-workflow-repair', request),
    selectComfyWorkflow: async () => {
      const files = await pickBrowserFiles({ accept: '.json,application/json', multiple: false });
      if (!files.length) return { canceled: true };
      const file = files[0];
      const contents = await file.text();
      return invokeRpc('file:upload-selected', {
        fileName: file.name,
        contents,
        kind: 'comfy',
      });
    },
    runComfyWorkflow: (request) => invokeRpc('comfy:run-workflow', request),
    runComfyWorkflowPath: (request) => invokeRpc('comfy:run-workflow-path', request),
    runComfyVoiceWorkflowPath: (request) => invokeRpc('comfy:run-voice-workflow-path', request),
    freeComfyMemory: (request) => invokeRpc('comfy:free-memory', request),

    // Sub-namespaces
    chatgpt: {
      state: () => invokeRpc('chatgpt:state').then(unwrapLlmResult),
      signIn: (profileId) => invokeRpc('chatgpt:sign-in', profileId).then(unwrapLlmResult),
      cancelSignIn: () => invokeRpc('chatgpt:cancel-sign-in'),
      selectProfile: (profileId) => invokeRpc('chatgpt:select-profile', profileId).then(unwrapLlmResult),
      signOut: (profileId) => invokeRpc('chatgpt:sign-out', profileId).then(unwrapLlmResult),
      confirmUsage: (profileId) => invokeRpc('chatgpt:confirm-usage', profileId).then(unwrapLlmResult),
      openUsage: () => invokeRpc('chatgpt:open-usage'),
      listModels: (connection, _onAbort) =>
        invokeRpc('chatgpt:list-models', { connection }).then(unwrapLlmResult),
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
      list: (kind) => invokeRpc('benchmarks:list', kind),
      save: (kind, id, document) => invokeRpc('benchmarks:save', { kind, id, document }),
      delete: (kind, id) => invokeRpc('benchmarks:delete', { kind, id }),
      exportJson: (name, document) => invokeRpc('benchmarks:export', { name, document }),
      exportImage: (name, bytes) => invokeRpc('benchmarks:export-image', { name, bytes }),
    },

    webServer: {
      getStatus: () => invokeRpc('webserver:status'),
      start: (options) => invokeRpc('webserver:start', options),
      stop: () => invokeRpc('webserver:stop'),
      saveConfig: (config) => invokeRpc('webserver:save-config', config),
    },

    isDesktopApp: false,
    isWebMode: true,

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
    onPanelNavigate: () => () => {},
    onWindowCleanupBeforeClose: () => () => {},
    finishWindowCloseCleanup: async () => {},
    setZoomFactor: (_factor) => {
      // In web browser / mobile mode, do NOT apply CSS zoom to body!
      // Native browser viewports and devicePixelRatio handle scaling.
    },
  };

  // Wrap in a Proxy to automatically route any unmapped method calls
  window.rpgraph = new Proxy(baseBridge, {
    get(target, prop) {
      if (prop in target) {
        return target[prop];
      }
      // Event subscriptions must hand back an unsubscribe function synchronously.
      // Routing them to /api/ipc returns a Promise and makes cleanup throw
      // "x is not a function" during unmount.
      if (typeof prop === 'string' && /^on[A-Z]/.test(prop)) {
        console.warn(`[RPGraph] No web bridge for event "${prop}"; using a no-op subscription.`);
        return () => {};
      }
      return (...args) => {
        return invokeRpc(String(prop), ...args);
      };
    },
  });

  window.__RPGRAPH_WEB_MODE__ = true;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList.add('rpgraph-web-mode');
  }
  console.log('[RPGraph] Mobile / Web Client Bridge Ready.');
})();
