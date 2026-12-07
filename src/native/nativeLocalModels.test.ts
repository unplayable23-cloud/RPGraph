import { describe, expect, it, vi } from 'vitest';

import type { ConnectionPreset } from '../types';
import { createNativeLocalModels } from './nativeLocalModels';

const connection = { id: 'c1', label: 'Local', baseUrl: '', model: 'qwen3-8b' } as ConnectionPreset;

type Reply = { json?: unknown; status?: number };

function server(replies: Record<string, Reply | Reply[]>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const route = Object.keys(replies).find((candidate) => url.includes(candidate));
    const reply = route ? replies[route] : undefined;
    const answer = Array.isArray(reply) ? reply.shift() : reply;
    if (!answer) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(answer.json ?? {}), { status: answer.status ?? 200 });
  });
  return { models: createNativeLocalModels(fetchImpl as unknown as typeof fetch), calls };
}

describe('LM Studio over the network', () => {
  it('loads a model that is not in memory yet', async () => {
    const { models, calls } = server({
      'api/v0/models': { json: { data: [{ id: 'qwen3-8b', state: 'not-loaded' }] } },
      'models/load': { json: {} },
    });

    expect(await models.loadLmStudioModel(connection)).toEqual({ loadedModel: 'qwen3-8b', method: 'rest' });
    expect(calls[0].url).toBe('http://localhost:1234/api/v0/models');
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({ model: 'qwen3-8b' });
  });

  it('does not reload a model the server already has loaded', async () => {
    const { models, calls } = server({
      'api/v0/models': { json: { data: [{ id: 'qwen3-8b', state: 'loaded' }] } },
    });

    expect(await models.loadLmStudioModel(connection))
      .toEqual({ loadedModel: 'qwen3-8b', method: 'already-loaded' });
    expect(calls).toHaveLength(1);
    expect(await models.isLmStudioModelLoaded(connection)).toEqual({ loaded: true });
  });

  it('needs a model id before loading', async () => {
    const { models, calls } = server({});

    await expect(models.loadLmStudioModel({ ...connection, model: '  ' } as ConnectionPreset))
      .rejects.toThrow('Choose a model ID');
    expect(await models.isLmStudioModelLoaded({ ...connection, model: '' } as ConnectionPreset))
      .toEqual({ loaded: false });
    expect(calls).toHaveLength(0);
  });

  it('unloads every loaded instance', async () => {
    const { models, calls } = server({
      'api/v1/models': { json: { data: [{ id: 'a', instance_id: 'a' }, { id: 'b', instance_id: 'b' }] } },
      'models/unload': [{ json: {} }, { json: {} }],
    });

    expect(await models.unloadLmStudioModels(connection))
      .toMatchObject({ unloadedCount: 2, instanceIds: ['a', 'b'], method: 'rest' });
    expect(calls.filter((call) => call.url.includes('unload'))).toHaveLength(2);
  });

  it('lists models once each', async () => {
    const { models } = server({
      'api/v1/models': { json: { data: [{ id: 'a', type: 'llm' }, { id: 'a', type: 'llm' }, { id: '' }] } },
    });

    expect((await models.listLmStudioModels(connection)).map((model) => model.id)).toEqual(['a']);
  });

  it('keeps the host when the connection points at another machine', async () => {
    const { models, calls } = server({ 'api/v1/models': { json: { data: [] } } });

    await models.listLmStudioModels({ ...connection, baseUrl: 'http://192.168.1.5:1234/v1' } as ConnectionPreset);

    expect(calls[0].url).toBe('http://192.168.1.5:1234/api/v1/models');
  });
});

describe('Ollama over the network', () => {
  it('brings a model in with an empty generate call', async () => {
    const { models, calls } = server({ 'api/generate': { json: {} } });

    expect(await models.loadOllamaModel(connection)).toEqual({ loadedModel: 'qwen3-8b' });
    expect(calls[0].url).toBe('http://localhost:11434/api/generate');
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ model: 'qwen3-8b', stream: false });
  });

  it('reads the running models to answer whether one is loaded', async () => {
    const { models } = server({ 'api/ps': { json: { models: [{ model: 'qwen3-8b' }] } } });

    expect(await models.isOllamaModelLoaded(connection)).toEqual({ loaded: true });
  });

  it('releases each running model with keep_alive 0', async () => {
    const { models, calls } = server({
      'api/ps': { json: { models: [{ model: 'a' }, { name: 'a' }, { model: 'b' }] } },
      'api/generate': [{ json: {} }, { json: {} }],
    });

    expect(await models.unloadOllamaModels(connection)).toEqual({ unloadedCount: 2, models: ['a', 'b'] });
    expect(JSON.parse(String(calls[1].init?.body)).keep_alive).toBe(0);
  });

  it('lists models and survives a show call that fails', async () => {
    const { models } = server({
      'api/tags': { json: { models: [{ model: 'a' }, { model: 'b' }] } },
      'api/show': [{ json: { capabilities: ['completion', 'vision'] } }, { status: 500 }],
    });

    const listed = await models.listOllamaModels(connection);

    expect(listed.map((model) => model.id)).toEqual(['a', 'b']);
    expect(listed[0].vision).toBe(true);
    expect(listed[1].vision).toBe(false);
  });
});

describe('llama.cpp over the network', () => {
  it('lists models and reports the loaded one', async () => {
    const { models, calls } = server({
      '/models': { json: { models: [{ id: 'a', status: 'loaded' }] } },
    });

    expect((await models.listLlamaCppModels(connection)).map((model) => model.id)).toEqual(['a']);
    expect(calls[0].url).toBe('http://localhost:8080/models');
    expect(await models.isLlamaCppModelLoaded({ ...connection, model: 'a' } as ConnectionPreset))
      .toEqual({ loaded: true, status: 'loaded' });
  });

  it('reports an unknown status when the server cannot be read', async () => {
    const { models } = server({});

    expect(await models.isLlamaCppModelLoaded(connection)).toEqual({ loaded: false, status: 'unknown' });
  });
});

describe('hosted provider model lists', () => {
  it('reads OpenRouter, Gemini and Venice catalogues', async () => {
    const openRouter = server({ '/models': { json: { data: [{ id: 'a/b', name: 'A B' }] } } });
    expect((await openRouter.models.listOpenRouterModels(connection)).map((model) => model.id)).toEqual(['a/b']);
    expect(openRouter.calls[0].url).toBe('https://openrouter.ai/api/v1/models');

    const gemini = server({ '/models': { json: { models: [{ name: 'models/gemini-3' }] } } });
    expect((await gemini.models.listGeminiModels({ ...connection, apiKey: 'k' } as ConnectionPreset))
      .map((model) => model.id)).toEqual(['gemini-3']);
    // The key never goes in the URL.
    expect(gemini.calls[0].url).not.toContain('k');
    expect((gemini.calls[0].init?.headers as Record<string, string>)['x-goog-api-key']).toBe('k');

    const venice = server({ '/models': { json: { data: [{ id: 'venice-1', type: 'text' }] } } });
    expect((await venice.models.listVeniceModels(connection)).map((model) => model.id)).toEqual(['venice-1']);
    expect(venice.calls[0].url).toBe('https://api.venice.ai/api/v1/models');
  });

  it('needs a base URL for a composite connection', async () => {
    const { models } = server({});

    await expect(models.listCompositeModels(connection)).rejects.toThrow('no base URL');
  });
});

describe('what a phone cannot run', () => {
  it('explains that Unsloth and llama.cpp loading need the desktop app', async () => {
    const { models } = server({});

    for (const call of [
      () => models.listUnslothModels(),
      () => models.loadUnslothModel(),
      () => models.isUnslothModelLoaded(),
      () => models.unloadUnslothModels(),
      () => models.loadLlamaCppModel(),
      () => models.unloadLlamaCppModels(),
    ]) {
      await expect(call()).rejects.toThrow('needs the desktop app');
    }
  });
});
