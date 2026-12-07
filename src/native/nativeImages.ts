import { openAiCompatibleImageBody, openAiCompatibleResponseImages } from '../../shared/openAiCompatibleImages.cjs';
import { openRouterImageBody, openRouterResponseImages } from '../../shared/openRouterImages.cjs';
import { veniceEndpoint } from '../../shared/veniceApi.cjs';
import type { ConnectionPreset } from '../types';
import { abortSignalFor, providerFailure, providerHeaders } from './nativeLlm';

export type NativeImageRequest = {
  connection: ConnectionPreset;
  prompt: string;
  width: number;
  height: number;
  aspectRatio?: string;
  referenceImages?: string[];
};

type Abort = (cancel: () => void) => void;

function endpoint(baseUrl: string, route: string) {
  const trimmed = String(baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('This connection has no base URL.');
  return `${trimmed}/${route}`;
}

/** Venice clamps to its own 64–1280 window rather than refusing the request. */
function veniceDimension(value: number) {
  return Number.isInteger(value) ? Math.min(1280, Math.max(64, value)) : 1024;
}

export function createNativeImages(fetchImpl: typeof fetch = fetch) {
  async function post(url: string, connection: ConnectionPreset, body: unknown, onAbort?: Abort) {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: providerHeaders(connection),
      body: JSON.stringify(body),
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);
    return response.json() as Promise<unknown>;
  }

  async function generateOpenAiCompatibleImages(request: NativeImageRequest, onAbort?: Abort) {
    const body = openAiCompatibleImageBody(request);
    const url = endpoint(request.connection.baseUrl, 'images/generations');
    return openAiCompatibleResponseImages(await post(url, request.connection, body, onAbort));
  }

  async function generateOpenRouterImages(request: NativeImageRequest, onAbort?: Abort) {
    const body = openRouterImageBody(request);
    const url = endpoint(request.connection.baseUrl, 'images');
    return openRouterResponseImages(await post(url, request.connection, body, onAbort));
  }

  async function generateVeniceImages(request: NativeImageRequest, onAbort?: Abort) {
    const model = request.connection.model?.trim();
    const prompt = request.prompt?.trim();
    if (!model) throw new Error('Choose a Venice image model first.');
    if (!prompt) throw new Error('Enter an image prompt first.');

    const result = (await post(veniceEndpoint(request.connection, 'image/generate'), request.connection, {
      model,
      prompt,
      width: veniceDimension(request.width),
      height: veniceDimension(request.height),
      format: 'png',
      return_binary: false,
      safe_mode: false,
      variants: 1,
    }, onAbort)) as { images?: unknown };

    const images = (Array.isArray(result.images) ? result.images : [])
      .filter((image): image is string => typeof image === 'string' && !!image.trim())
      .map((image) => {
        const trimmed = image.trim();
        return trimmed.startsWith('data:') ? trimmed : `data:image/png;base64,${trimmed}`;
      });
    if (!images.length) throw new Error('Venice finished without returning an image.');
    return { images };
  }

  return { generateOpenAiCompatibleImages, generateOpenRouterImages, generateVeniceImages };
}
