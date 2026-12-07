import { veniceEndpoint } from '../../shared/veniceApi.cjs';
import type { ConnectionPreset } from '../types';
import { bytesToBase64 } from './nativeExport';
import { abortSignalFor, providerFailure, providerHeaders } from './nativeLlm';

export type NativeSpeechRequest = {
  connection: ConnectionPreset;
  input: string;
};

type Abort = (cancel: () => void) => void;
type OnChunk = (base64Chunk: string) => void;

function speechInput(request: NativeSpeechRequest, provider: string) {
  const connection = request.connection;
  const model = connection?.model?.trim();
  const voice = connection?.ttsVoice?.trim();
  const input = typeof request.input === 'string' ? request.input.trim() : '';
  if (!model) throw new Error(`Choose a ${provider} TTS model first.`);
  if (!voice) throw new Error('Choose a TTS voice first.');
  if (!input) throw new Error('Enter text to speak first.');
  return { connection, model, voice, input };
}

/** Wraps raw signed 16-bit mono samples in a WAV container so an <audio> element
 *  can play what the TTS endpoints return as bare PCM. */
export function pcm16MonoToWav(pcm: Uint8Array, sampleRate = 24000) {
  const wav = new Uint8Array(44 + pcm.length);
  const view = new DataView(wav.buffer);
  const ascii = (text: string, at: number) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(at + index, text.charCodeAt(index));
  };
  ascii('RIFF', 0);
  view.setUint32(4, 36 + pcm.length, true);
  ascii('WAVE', 8);
  ascii('fmt ', 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii('data', 36);
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  return wav;
}

function base64ToBytes(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

function joined(chunks: Uint8Array[]) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const all = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

function responseContentType(response: Response, fallback: string) {
  return response.headers.get('content-type')?.split(';')[0]?.trim() || fallback;
}

/** Strips the `/openai` suffix the chat path uses: TTS speaks Gemini's own API. */
function geminiBaseUrl(connection: ConnectionPreset) {
  const parsed = new URL(connection.baseUrl?.trim() || 'https://generativelanguage.googleapis.com/v1beta');
  parsed.pathname = parsed.pathname.replace(/\/openai\/?$/, '').replace(/\/+$/, '') || '/v1beta';
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/+$/, '');
}

export function createNativeSpeech(fetchImpl: typeof fetch = fetch) {
  async function generateOpenRouterSpeech(request: NativeSpeechRequest, onChunk?: OnChunk, onAbort?: Abort) {
    const { connection, model, voice, input } = speechInput(request, 'OpenRouter');
    // Gemini models behind OpenRouter only emit PCM, which needs a WAV header.
    const requiresPcm = model.startsWith('google/gemini-');
    const baseUrl = connection.baseUrl?.trim().replace(/\/+$/, '');
    if (!baseUrl) throw new Error('This connection has no base URL.');

    const response = await fetchImpl(`${baseUrl}/audio/speech`, {
      method: 'POST',
      headers: providerHeaders(connection),
      body: JSON.stringify({
        model,
        input,
        voice,
        response_format: requiresPcm ? 'pcm' : 'mp3',
        ...(Number.isFinite(connection.ttsTemperature) ? { temperature: connection.ttsTemperature } : {}),
      }),
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);

    let audio: Uint8Array;
    if (requiresPcm && connection.ttsStreamAudio === true && response.body) {
      // Emit each PCM chunk as it lands so playback can start before the end.
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        onChunk?.(bytesToBase64(value));
      }
      audio = joined(chunks);
    } else {
      audio = new Uint8Array(await response.arrayBuffer());
    }
    if (audio.length === 0) throw new Error('OpenRouter returned an empty audio response.');
    if (requiresPcm) audio = pcm16MonoToWav(audio);
    const contentType = requiresPcm ? 'audio/wav' : responseContentType(response, 'audio/mpeg');
    return {
      dataUrl: `data:${contentType};base64,${bytesToBase64(audio)}`,
      filename: `openrouter-tts-${Date.now()}.${requiresPcm ? 'wav' : 'mp3'}`,
    };
  }

  async function generateGeminiSpeech(request: NativeSpeechRequest, onChunk?: OnChunk, onAbort?: Abort) {
    const { connection, model, voice, input } = speechInput(request, 'Gemini');
    const stream = connection.ttsStreamAudio === true;
    const route = stream ? 'streamGenerateContent' : 'generateContent';
    const url = new URL(`${geminiBaseUrl(connection)}/models/${encodeURIComponent(model.replace(/^models\//, ''))}:${route}`);
    if (stream) url.searchParams.set('alt', 'sse');

    const response = await fetchImpl(url.toString(), {
      method: 'POST',
      // The key goes in a header, not the `?key=` query the docs show, so it
      // cannot end up in a proxy or crash log.
      headers: {
        'Content-Type': 'application/json',
        ...(connection.apiKey?.trim() ? { 'x-goog-api-key': connection.apiKey.trim() } : {}),
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: input }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
          ...(Number.isFinite(connection.ttsTemperature) ? { temperature: connection.ttsTemperature } : {}),
        },
      }),
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);

    const pcmChunks: Uint8Array[] = [];
    const consume = (payload: unknown) => {
      const parts = (payload as { candidates?: Array<{ content?: { parts?: unknown } }> })
        ?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts)) return;
      for (const part of parts) {
        const base64 = (part as { inlineData?: { data?: unknown } })?.inlineData?.data;
        if (typeof base64 !== 'string' || !base64) continue;
        pcmChunks.push(base64ToBytes(base64));
        if (stream) onChunk?.(base64);
      }
    };

    if (stream) {
      if (!response.body) throw new Error('The Gemini speech stream does not contain a body.');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffered = '';
      const consumeLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) return;
        const data = trimmed.slice(5).trim();
        if (!data || data === '[DONE]') return;
        try {
          consume(JSON.parse(data));
        } catch {
          // Ignore incomplete or non-JSON SSE lines.
        }
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        const lines = buffered.split(/\r?\n/);
        buffered = lines.pop() ?? '';
        lines.forEach(consumeLine);
      }
      (buffered + decoder.decode()).split(/\r?\n/).forEach(consumeLine);
    } else {
      consume(await response.json());
    }

    const pcm = joined(pcmChunks);
    if (pcm.length === 0) throw new Error('Gemini returned no audio data.');
    return {
      dataUrl: `data:audio/wav;base64,${bytesToBase64(pcm16MonoToWav(pcm))}`,
      filename: `gemini-tts-${Date.now()}.wav`,
    };
  }

  async function generateVeniceSpeech(request: NativeSpeechRequest, onAbort?: Abort) {
    const { connection, model, voice, input } = speechInput(request, 'Venice');

    const response = await fetchImpl(veniceEndpoint(connection, 'audio/speech'), {
      method: 'POST',
      headers: providerHeaders(connection),
      body: JSON.stringify({
        model,
        input,
        voice,
        response_format: 'mp3',
        streaming: false,
        // Venice accepts a rate but nothing in the app offers one yet.
        speed: 1,
        ...(Number.isFinite(connection.ttsTemperature) ? { temperature: connection.ttsTemperature } : {}),
      }),
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);

    const audio = new Uint8Array(await response.arrayBuffer());
    if (audio.length === 0) throw new Error('Venice returned an empty audio response.');
    return {
      dataUrl: `data:${responseContentType(response, 'audio/mpeg')};base64,${bytesToBase64(audio)}`,
      filename: `venice-tts-${Date.now()}.mp3`,
    };
  }

  return { generateOpenRouterSpeech, generateGeminiSpeech, generateVeniceSpeech };
}
