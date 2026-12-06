import { describe, expect, it } from 'vitest';
import {
  openAiCompatibleImageBody,
  openAiCompatibleResponseImages,
} from './openAiCompatibleImages.cjs';

const CONNECTION = { model: 'flux-dev', baseUrl: 'https://api.example.com/v1' };
const REQUEST = { connection: CONNECTION, prompt: 'a rainy parking lot', width: 1024, height: 1024 };

describe('openAiCompatibleImageBody', () => {
  it('builds a standard images request asking for base64', () => {
    expect(openAiCompatibleImageBody(REQUEST)).toEqual({
      model: 'flux-dev',
      prompt: 'a rainy parking lot',
      size: '1024x1024',
      n: 1,
      response_format: 'b64_json',
    });
  });

  it('refuses without a model or a prompt', () => {
    expect(() => openAiCompatibleImageBody({ ...REQUEST, connection: { model: '  ' } })).toThrow(/image model/i);
    expect(() => openAiCompatibleImageBody({ ...REQUEST, prompt: '   ' })).toThrow(/image prompt/i);
  });

  it('rejects dimensions outside the supported range', () => {
    for (const size of [{ width: 32, height: 1024 }, { width: 1024, height: 8000 }, { width: 1024.5, height: 1024 }]) {
      expect(() => openAiCompatibleImageBody({ ...REQUEST, ...size })).toThrow(/whole pixels/i);
    }
  });

  // Silently dropping them would look like they had been used.
  it('refuses reference images rather than ignoring them', () => {
    expect(() => openAiCompatibleImageBody({ ...REQUEST, referenceImages: ['data:image/png;base64,AAAA'] }))
      .toThrow(/cannot use reference images/i);
  });
});

describe('openAiCompatibleResponseImages', () => {
  it('turns base64 entries into data URLs', () => {
    expect(openAiCompatibleResponseImages({ data: [{ b64_json: 'AAAA' }] })).toEqual({
      images: ['data:image/png;base64,AAAA'],
    });
  });

  it('honours a declared media type', () => {
    expect(openAiCompatibleResponseImages({ data: [{ b64_json: 'AAAA', media_type: 'image/webp' }] })).toEqual({
      images: ['data:image/webp;base64,AAAA'],
    });
  });

  it('surfaces a provider error message', () => {
    expect(() => openAiCompatibleResponseImages({ error: { message: 'quota exceeded' } })).toThrow(/quota exceeded/);
  });

  it('explains the URL case instead of failing vaguely', () => {
    expect(() => openAiCompatibleResponseImages({ data: [{ url: 'https://example.com/a.png' }] }))
      .toThrow(/b64_json/);
  });

  it('rejects an empty result and invalid payloads', () => {
    expect(() => openAiCompatibleResponseImages({ data: [] })).toThrow(/without returning an image/i);
    expect(() => openAiCompatibleResponseImages({ data: [{ b64_json: 'not base64!' }] })).toThrow(/unsupported or invalid/i);
    expect(() => openAiCompatibleResponseImages({ data: [{ b64_json: 'AAAA', media_type: 'image/gif' }] }))
      .toThrow(/unsupported or invalid/i);
  });
});
