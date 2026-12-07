import { describe, expect, it, vi } from 'vitest';

import type { ConnectionPreset } from '../types';
import { createNativeImages } from './nativeImages';

const connection = {
  id: 'c1',
  label: 'Test',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'key-123',
  model: 'image-model',
} as ConnectionPreset;

const pixel = 'iVBORw0KGgo=';

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), { status: 200 });
}

describe('native image generation', () => {
  it('posts an OpenAI-compatible request and returns a data URL', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [{ b64_json: pixel }] }));
    const images = createNativeImages(fetchImpl as unknown as typeof fetch);

    const result = await images.generateOpenAiCompatibleImages({
      connection, prompt: 'a cat', width: 512, height: 512,
    });

    expect(result.images).toEqual([`data:image/png;base64,${pixel}`]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/images/generations');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: 'image-model', prompt: 'a cat', size: '512x512', response_format: 'b64_json',
    });
  });

  it('keeps the desktop refusal of reference images on the plain Images API', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [] }));
    const images = createNativeImages(fetchImpl as unknown as typeof fetch);

    await expect(images.generateOpenAiCompatibleImages({
      connection, prompt: 'a cat', width: 512, height: 512, referenceImages: ['data:image/png;base64,AA=='],
    })).rejects.toThrow('cannot use reference images');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends OpenRouter reference images and its aspect ratio', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [{ b64_json: pixel, media_type: 'image/webp' }] }));
    const images = createNativeImages(fetchImpl as unknown as typeof fetch);

    const result = await images.generateOpenRouterImages({
      connection,
      prompt: 'a cat',
      width: 0,
      height: 0,
      aspectRatio: '16:9',
      referenceImages: ['data:image/png;base64,AA=='],
    });

    expect(result.images).toEqual([`data:image/webp;base64,${pixel}`]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/images');
    const body = JSON.parse(String(init.body));
    expect(body.aspect_ratio).toBe('16:9');
    expect(body.input_references).toHaveLength(1);
  });

  it('clamps Venice dimensions and accepts a bare base64 image', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ images: [pixel, '  ', 7] }));
    const images = createNativeImages(fetchImpl as unknown as typeof fetch);

    const result = await images.generateVeniceImages({
      connection, prompt: 'a cat', width: 4096, height: 10,
    });

    expect(result.images).toEqual([`data:image/png;base64,${pixel}`]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/image/generate');
    expect(JSON.parse(String(init.body))).toMatchObject({ width: 1280, height: 64, variants: 1 });
  });

  it('reports a Venice run that returned nothing usable', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ images: [] }));
    const images = createNativeImages(fetchImpl as unknown as typeof fetch);

    await expect(images.generateVeniceImages({ connection, prompt: 'a cat', width: 512, height: 512 }))
      .rejects.toThrow('without returning an image');
  });

  it('surfaces the provider status and body on a failure', async () => {
    const fetchImpl = vi.fn(async () => new Response('over quota', { status: 429 }));
    const images = createNativeImages(fetchImpl as unknown as typeof fetch);

    await expect(images.generateOpenAiCompatibleImages({
      connection, prompt: 'a cat', width: 512, height: 512,
    })).rejects.toThrow('HTTP 429. over quota');
  });

  it('cancels a generation through the abort hook', async () => {
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const fail = () => reject(new Error('aborted'));
      if (init.signal?.aborted) fail();
      init.signal?.addEventListener('abort', fail);
    }));
    const images = createNativeImages(fetchImpl as unknown as typeof fetch);

    let cancel = () => {};
    const pending = images.generateVeniceImages(
      { connection, prompt: 'a cat', width: 512, height: 512 },
      (abort) => { cancel = abort; },
    );
    cancel();

    await expect(pending).rejects.toThrow('aborted');
  });
});
