import { describe, expect, it } from 'vitest';
import { declaresImageGeneration, isImageGenerationConnection } from './providers';
import type { ConnectionPreset } from '../types';

function connection(overrides: Partial<ConnectionPreset> = {}): ConnectionPreset {
  return {
    id: 'conn-1',
    kind: 'llm',
    providerKind: 'openai-compatible',
    label: 'Nano',
    baseUrl: 'https://api.nano-gpt.com/api/v1',
    apiKey: '',
    model: 'flux-dev',
    ...overrides,
  } as ConnectionPreset;
}

describe('isImageGenerationConnection for OpenAI-compatible endpoints', () => {
  // These endpoints expose no model catalogue, so capability cannot be
  // detected the way it is for OpenRouter; the user declares it.
  it('offers the connection once image generation is switched on', () => {
    expect(isImageGenerationConnection(connection({ imageGeneration: true }))).toBe(true);
  });

  it('stays out of the way until it is switched on', () => {
    expect(isImageGenerationConnection(connection())).toBe(false);
    expect(isImageGenerationConnection(connection({ imageGeneration: false }))).toBe(false);
  });

  it('needs a model id, since the request cannot name one otherwise', () => {
    expect(isImageGenerationConnection(connection({ imageGeneration: true, model: '   ' }))).toBe(false);
  });

  it('does not let the flag enable other provider kinds', () => {
    for (const providerKind of ['gemini', 'venice', 'composite', 'ollama'] as const) {
      expect(
        isImageGenerationConnection(connection({ providerKind, imageGeneration: true })),
        providerKind,
      ).toBe(false);
    }
  });

  // OpenRouter keeps using reported capabilities, not the manual flag.
  it('leaves the OpenRouter rule alone', () => {
    const openRouter = connection({ providerKind: 'openrouter', imageGeneration: true });
    expect(isImageGenerationConnection(openRouter)).toBe(false);
    expect(isImageGenerationConnection(openRouter, { status: 'online', capabilities: { image: true } } as never)).toBe(true);
  });
});

// Choosing the provider and generating with it are two separate gates. The
// first was updated and the second was not, so Nano could be selected and then
// refused with "does not report image generation support for the selected
// model". Both now ask this one helper, so they cannot drift apart again.
describe('declaresImageGeneration', () => {
  it('is true only for an opted-in OpenAI-compatible connection with a model', () => {
    expect(declaresImageGeneration(connection({ imageGeneration: true }))).toBe(true);
    expect(declaresImageGeneration(connection())).toBe(false);
    expect(declaresImageGeneration(connection({ imageGeneration: true, model: '  ' }))).toBe(false);
    expect(declaresImageGeneration(connection({ providerKind: 'openrouter', imageGeneration: true }))).toBe(false);
  });

  it('agrees with the selection gate, which is what keeps the two in step', () => {
    for (const preset of [
      connection({ imageGeneration: true }),
      connection(),
      connection({ imageGeneration: true, model: '' }),
    ]) {
      expect(declaresImageGeneration(preset)).toBe(isImageGenerationConnection(preset));
    }
  });
});
