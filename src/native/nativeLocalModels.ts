import {
  geminiModelId,
  geminiNormalizedModel,
  llamaCppModelEntries,
  llamaCppNormalizedModel,
  lmStudioEntryMatchesModel,
  lmStudioLoadedInstanceIds,
  lmStudioModelEntries,
  lmStudioNormalizedModel,
  ollamaModelId,
  ollamaNormalizedModel,
  openRouterNormalizedModel,
  stringArray,
} from '../../shared/providerModels.cjs';
import { veniceModelEntries, veniceNormalizedModel } from '../../shared/veniceApi.cjs';
import type {
  CompositeModelInfo,
  ConnectionPreset,
  GeminiModelInfo,
  LlamaCppModelInfo,
  LmStudioModelInfo,
  OllamaModelInfo,
  OpenRouterModelInfo,
  VeniceModelInfo,
} from '../types';
import { abortSignalFor, providerFailure, providerHeaders } from './nativeLlm';

type Abort = (cancel: () => void) => void;

/** Runs the model on this machine, which an app sandbox cannot do. */
function desktopOnly(what: string): never {
  throw new Error(`${what} runs the model on the computer itself, so it needs the desktop app. Point this connection at a server on your network instead.`);
}

/** Drops the OpenAI-compatible `/v1` suffix: these providers' own routes sit
 *  at the host root, the way the desktop resolves them. */
function serverBaseUrl(connection: ConnectionPreset, fallback: string) {
  const parsed = new URL(connection?.baseUrl?.trim() || fallback);
  if (parsed.pathname.replace(/\/+$/, '') === '/v1') parsed.pathname = '/';
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/+$/, '');
}

export function createNativeLocalModels(fetchImpl: typeof fetch = fetch) {
  async function json(url: string, connection: ConnectionPreset, init: RequestInit = {}, onAbort?: Abort) {
    const response = await fetchImpl(url, {
      ...init,
      headers: { ...providerHeaders(connection), ...(init.headers ?? {}) },
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);
    const body = await response.text();
    return body ? (JSON.parse(body) as Record<string, unknown>) : {};
  }

  const lmStudio = (connection: ConnectionPreset, route: string) =>
    `${serverBaseUrl(connection, 'http://localhost:1234/v1')}/api/v1/${route}`;
  // Only the v0 catalogue reports whether a model is currently in memory.
  const lmStudioV0 = (connection: ConnectionPreset, route: string) =>
    `${serverBaseUrl(connection, 'http://localhost:1234/v1')}/api/v0/${route}`;
  const ollama = (connection: ConnectionPreset, route: string) =>
    `${serverBaseUrl(connection, 'http://localhost:11434/v1')}/api/${route}`;
  const llamaCpp = (connection: ConnectionPreset, route: string) =>
    `${serverBaseUrl(connection, 'http://localhost:8080/v1')}/${route}`;

  function requiredModel(connection: ConnectionPreset, provider: string) {
    const model = connection?.model?.trim();
    if (!model) throw new Error(`Choose a model ID before loading ${provider} model.`);
    return model;
  }

  async function lmStudioLoaded(connection: ConnectionPreset, model: string, onAbort?: Abort) {
    const result = await json(lmStudioV0(connection, 'models'), connection, {}, onAbort);
    const entry = lmStudioModelEntries(result).find((candidate) => lmStudioEntryMatchesModel(candidate, model));
    return (entry as { state?: string } | undefined)?.state === 'loaded';
  }

  return {
    // LM Studio, Ollama and llama.cpp all speak HTTP, so a phone can drive one
    // on the network; only starting a model locally is out of reach.

    loadLmStudioModel: async (connection: ConnectionPreset, onAbort?: Abort) => {
      const model = requiredModel(connection, 'an LM Studio');
      if (await lmStudioLoaded(connection, model, onAbort)) {
        return { loadedModel: model, method: 'already-loaded' as const };
      }
      await json(lmStudio(connection, 'models/load'), connection, {
        method: 'POST',
        body: JSON.stringify({ model }),
      }, onAbort);
      return { loadedModel: model, method: 'rest' as const };
    },

    isLmStudioModelLoaded: async (connection: ConnectionPreset, onAbort?: Abort) => {
      const model = connection?.model?.trim();
      if (!model) return { loaded: false };
      return { loaded: await lmStudioLoaded(connection, model, onAbort) };
    },

    unloadLmStudioModels: async (connection: ConnectionPreset, onAbort?: Abort) => {
      const result = await json(lmStudio(connection, 'models'), connection, {}, onAbort);
      const instanceIds = lmStudioLoadedInstanceIds(result);
      for (const instanceId of instanceIds) {
        await json(lmStudio(connection, 'models/unload'), connection, {
          method: 'POST',
          body: JSON.stringify({ model: instanceId }),
        }, onAbort);
      }
      return { unloadedCount: instanceIds.length, instanceIds, method: 'rest' as const };
    },

    listLmStudioModels: async (connection: ConnectionPreset, onAbort?: Abort): Promise<LmStudioModelInfo[]> => {
      const result = await json(lmStudio(connection, 'models'), connection, {}, onAbort);
      const seen = new Set<string>();
      return lmStudioModelEntries(result)
        .map(lmStudioNormalizedModel)
        .filter((model): model is LmStudioModelInfo => {
          if (!model || seen.has(model.id)) return false;
          seen.add(model.id);
          return true;
        });
    },

    loadOllamaModel: async (connection: ConnectionPreset, onAbort?: Abort) => {
      const model = requiredModel(connection, 'an Ollama');
      // An empty generate call is how Ollama is asked to bring a model in.
      await json(ollama(connection, 'generate'), connection, {
        method: 'POST',
        body: JSON.stringify({ model, prompt: '', stream: false }),
      }, onAbort);
      return { loadedModel: model };
    },

    isOllamaModelLoaded: async (connection: ConnectionPreset, onAbort?: Abort) => {
      const model = connection?.model?.trim();
      if (!model) return { loaded: false };
      const result = await json(ollama(connection, 'ps'), connection, {}, onAbort);
      const running = Array.isArray(result.models) ? result.models : [];
      return { loaded: running.some((entry) => ollamaModelId(entry) === model) };
    },

    unloadOllamaModels: async (connection: ConnectionPreset, onAbort?: Abort) => {
      const result = await json(ollama(connection, 'ps'), connection, {}, onAbort);
      const running = Array.isArray(result.models) ? result.models : [];
      const models = [...new Set(running.map(ollamaModelId).filter(Boolean))];
      for (const model of models) {
        // keep_alive 0 releases the model immediately.
        await json(ollama(connection, 'generate'), connection, {
          method: 'POST',
          body: JSON.stringify({ model, prompt: '', stream: false, keep_alive: 0 }),
        }, onAbort);
      }
      return { unloadedCount: models.length, models };
    },

    listOllamaModels: async (connection: ConnectionPreset, onAbort?: Abort): Promise<OllamaModelInfo[]> => {
      const tags = await json(ollama(connection, 'tags'), connection, {}, onAbort);
      const entries = Array.isArray(tags.models) ? tags.models : [];
      const models: OllamaModelInfo[] = [];
      const seen = new Set<string>();
      let failures = 0;
      let lastFailure: unknown;
      for (const entry of entries) {
        const id = ollamaModelId(entry);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        let capabilities: string[] = [];
        let thinking: unknown;
        try {
          const info = await json(ollama(connection, 'show'), connection, {
            method: 'POST',
            body: JSON.stringify({ model: id }),
          }, onAbort);
          capabilities = stringArray(info.capabilities);
          thinking = info.thinking;
        } catch (error) {
          // /api/show can fail per model without invalidating the list, but a
          // failure for every model means something else is wrong.
          failures += 1;
          lastFailure = error;
        }
        const model = ollamaNormalizedModel(entry, capabilities, thinking);
        if (model) models.push(model);
      }
      if (failures > 0 && failures === seen.size) throw lastFailure;
      return models;
    },

    listLlamaCppModels: async (connection: ConnectionPreset, onAbort?: Abort): Promise<LlamaCppModelInfo[]> => {
      const result = await json(llamaCpp(connection, 'models'), connection, {}, onAbort);
      return llamaCppModelEntries(result)
        .map(llamaCppNormalizedModel)
        .filter((model): model is LlamaCppModelInfo => !!model);
    },

    isLlamaCppModelLoaded: async (connection: ConnectionPreset, onAbort?: Abort) => {
      const model = connection?.model?.trim();
      const models = await json(llamaCpp(connection, 'models'), connection, {}, onAbort)
        .then((result) => llamaCppModelEntries(result).map(llamaCppNormalizedModel))
        .catch(() => []);
      const match = models.find((entry) => entry?.id === model) ?? models[0];
      return { loaded: match?.status === 'loaded', status: match?.status ?? 'unknown' };
    },

    listOpenRouterModels: async (connection: ConnectionPreset, onAbort?: Abort): Promise<OpenRouterModelInfo[]> => {
      const result = await json(`${serverBaseUrl(connection, 'https://openrouter.ai/api/v1')}/models`, connection, {}, onAbort);
      const entries = Array.isArray(result.data) ? result.data : [];
      return entries.map(openRouterNormalizedModel).filter((model): model is OpenRouterModelInfo => !!model);
    },

    listCompositeModels: async (connection: ConnectionPreset, onAbort?: Abort): Promise<CompositeModelInfo[]> => {
      const base = connection?.baseUrl?.trim().replace(/\/+$/, '');
      if (!base) throw new Error('This connection has no base URL.');
      const result = await json(`${base}/models`, connection, {}, onAbort);
      const entries = Array.isArray(result.data) ? result.data : [];
      return entries.map(openRouterNormalizedModel).filter((model): model is CompositeModelInfo => !!model);
    },

    listGeminiModels: async (connection: ConnectionPreset, onAbort?: Abort): Promise<GeminiModelInfo[]> => {
      const parsed = new URL(connection?.baseUrl?.trim() || 'https://generativelanguage.googleapis.com/v1beta');
      parsed.pathname = parsed.pathname.replace(/\/openai\/?$/, '').replace(/\/+$/, '') || '/v1beta';
      parsed.search = '';
      const result = await json(`${parsed.toString().replace(/\/+$/, '')}/models`, connection, {
        // Gemini takes the key in a header, so it stays out of the URL.
        headers: connection?.apiKey?.trim() ? { 'x-goog-api-key': connection.apiKey.trim() } : {},
      }, onAbort);
      const entries = Array.isArray(result.models) ? result.models : [];
      return entries
        .filter((model) => !!geminiModelId(model))
        .map(geminiNormalizedModel)
        .filter((model): model is GeminiModelInfo => !!model);
    },

    listVeniceModels: async (connection: ConnectionPreset, onAbort?: Abort): Promise<VeniceModelInfo[]> => {
      const base = connection?.baseUrl?.trim().replace(/\/+$/, '') || 'https://api.venice.ai/api/v1';
      const result = await json(`${base}/models`, connection, {}, onAbort);
      return veniceModelEntries(result)
        .map(veniceNormalizedModel)
        .filter((model): model is VeniceModelInfo => !!model);
    },

    // Unsloth and llama.cpp are started as local processes by the desktop app.
    listUnslothModels: async (): Promise<LlamaCppModelInfo[]> => desktopOnly('Unsloth'),
    loadUnslothModel: async () => desktopOnly('Unsloth'),
    isUnslothModelLoaded: async () => desktopOnly('Unsloth'),
    unloadUnslothModels: async () => desktopOnly('Unsloth'),
    loadLlamaCppModel: async () => desktopOnly('Loading a llama.cpp model'),
    unloadLlamaCppModels: async () => desktopOnly('Unloading a llama.cpp model'),
  };
}
