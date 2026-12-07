import { describe, expect, it, vi } from 'vitest';

import type { ConnectionPreset } from '../types';
import { createNativeSpeech, pcm16MonoToWav } from './nativeSpeech';

const connection = {
  id: 'c1',
  label: 'Test',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'key-123',
  model: 'tts-1',
  ttsVoice: 'af_sky',
} as ConnectionPreset;

function audioResponse(bytes: number[], contentType = 'audio/mpeg') {
  return new Response(new Uint8Array(bytes), { status: 200, headers: { 'Content-Type': contentType } });
}

function streamResponse(parts: Uint8Array[]) {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  }), { status: 200 });
}

const text = (value: string) => new TextEncoder().encode(value);

describe('pcm16MonoToWav', () => {
  it('writes a 44-byte header that declares the sample data', () => {
    const wav = pcm16MonoToWav(new Uint8Array([1, 2, 3, 4]));
    const view = new DataView(wav.buffer);

    expect(wav).toHaveLength(48);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.subarray(8, 12))).toBe('WAVE');
    expect(view.getUint32(4, true)).toBe(40);
    expect(view.getUint32(24, true)).toBe(24000);
    expect(view.getUint32(40, true)).toBe(4);
    expect([...wav.subarray(44)]).toEqual([1, 2, 3, 4]);
  });
});

describe('native speech generation', () => {
  it('asks OpenRouter for mp3 and returns a playable data URL', async () => {
    const fetchImpl = vi.fn(async () => audioResponse([1, 2, 3]));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);

    const result = await speech.generateOpenRouterSpeech({ connection, input: '  hello  ' });

    expect(result.dataUrl).toBe('data:audio/mpeg;base64,AQID');
    expect(result.filename).toMatch(/^openrouter-tts-\d+\.mp3$/);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/audio/speech');
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: 'tts-1', input: 'hello', voice: 'af_sky', response_format: 'mp3',
    });
  });

  it('wraps an OpenRouter Gemini model PCM reply in a WAV container', async () => {
    const fetchImpl = vi.fn(async () => audioResponse([0, 0, 0, 0], 'audio/pcm'));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);

    const result = await speech.generateOpenRouterSpeech({
      connection: { ...connection, model: 'google/gemini-2.5-flash-tts' } as ConnectionPreset,
      input: 'hello',
    });

    expect(result.dataUrl.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(result.filename).toMatch(/\.wav$/);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).response_format).toBe('pcm');
  });

  it('emits each PCM chunk while streaming so playback can start early', async () => {
    const fetchImpl = vi.fn(async () => streamResponse([new Uint8Array([1, 2]), new Uint8Array([3, 4])]));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);
    const chunks: string[] = [];

    const result = await speech.generateOpenRouterSpeech(
      {
        connection: { ...connection, model: 'google/gemini-2.5-flash-tts', ttsStreamAudio: true } as ConnectionPreset,
        input: 'hello',
      },
      (chunk) => chunks.push(chunk),
    );

    expect(chunks).toEqual(['AQI=', 'AwQ=']);
    expect(result.dataUrl.startsWith('data:audio/wav;base64,')).toBe(true);
  });

  it('refuses an empty OpenRouter reply rather than returning silence', async () => {
    const fetchImpl = vi.fn(async () => audioResponse([]));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);

    await expect(speech.generateOpenRouterSpeech({ connection, input: 'hello' }))
      .rejects.toThrow('empty audio response');
  });

  it('reads Gemini inline audio and sends the key as a header, not a query', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { data: 'AAAA' } }] } }],
    }), { status: 200 }));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);

    const result = await speech.generateGeminiSpeech({
      connection: { ...connection, baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'models/gemini-2.5-tts' } as ConnectionPreset,
      input: 'hello',
    });

    expect(result.dataUrl.startsWith('data:audio/wav;base64,')).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-tts:generateContent');
    expect(url).not.toContain('key=');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('key-123');
  });

  it('collects Gemini audio across SSE lines and reports each chunk', async () => {
    const event = (data: string) => `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { data } }] } }],
    })}\n\n`;
    const fetchImpl = vi.fn(async () => streamResponse([
      text(event('AAEC').slice(0, 30)),
      text(event('AAEC').slice(30)),
      text(': keep-alive\n\ndata: [DONE]\n\n'),
    ]));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);
    const chunks: string[] = [];

    const result = await speech.generateGeminiSpeech(
      { connection: { ...connection, ttsStreamAudio: true } as ConnectionPreset, input: 'hello' },
      (chunk) => chunks.push(chunk),
    );

    expect(chunks).toEqual(['AAEC']);
    expect(result.filename).toMatch(/^gemini-tts-\d+\.wav$/);
    const [url] = fetchImpl.mock.calls[0] as unknown as [string];
    expect(url).toContain(':streamGenerateContent');
    expect(url).toContain('alt=sse');
  });

  it('reports a Gemini reply that carried no audio', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ candidates: [] }), { status: 200 }));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);

    await expect(speech.generateGeminiSpeech({ connection, input: 'hello' }))
      .rejects.toThrow('no audio data');
  });

  it('falls back to the Venice base URL and sends its voice', async () => {
    const fetchImpl = vi.fn(async () => audioResponse([9], 'audio/mpeg; charset=binary'));
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);

    const result = await speech.generateVeniceSpeech({
      connection: { ...connection, baseUrl: '' } as ConnectionPreset,
      input: 'hello',
    });

    expect(result.dataUrl).toBe('data:audio/mpeg;base64,CQ==');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.venice.ai/api/v1/audio/speech');
    expect(JSON.parse(String(init.body))).toMatchObject({ speed: 1, streaming: false, voice: 'af_sky' });
  });

  it('requires a model, a voice and some text before calling out', async () => {
    const fetchImpl = vi.fn();
    const speech = createNativeSpeech(fetchImpl as unknown as typeof fetch);

    await expect(speech.generateVeniceSpeech({ connection: { ...connection, model: '' } as ConnectionPreset, input: 'hi' }))
      .rejects.toThrow('Venice TTS model');
    await expect(speech.generateVeniceSpeech({ connection: { ...connection, ttsVoice: '' } as ConnectionPreset, input: 'hi' }))
      .rejects.toThrow('TTS voice');
    await expect(speech.generateVeniceSpeech({ connection, input: '   ' }))
      .rejects.toThrow('text to speak');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
