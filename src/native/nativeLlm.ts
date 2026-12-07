import { compatibleModel, type CompatibleModelInfo } from '../../shared/compatibleModels.cjs';
import type { ChatImageAttachment, ConnectionPreset, LlmCompletionResult } from '../types';

export type NativeLlmRequest = {
  connection: ConnectionPreset;
  prompt: string;
  images?: ChatImageAttachment[];
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
};

type Usage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
};

function providerUrl(baseUrl: string, path: string) {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('This connection has no base URL.');
  return trimmed.endsWith(`/${path}`) ? trimmed : `${trimmed}/${path}`;
}

export function chatCompletionsUrl(baseUrl: string) {
  return providerUrl(baseUrl, 'chat/completions');
}

export function modelsUrl(baseUrl: string) {
  return providerUrl(baseUrl, 'models');
}

function messageContent(request: NativeLlmRequest) {
  const images = request.images ?? [];
  if (images.length === 0) return request.prompt;
  return [
    { type: 'text', text: request.prompt },
    ...images.map((image) => ({ type: 'image_url', image_url: { url: image.dataUrl } })),
  ];
}

function requestBody(request: NativeLlmRequest, stream: boolean) {
  const body: Record<string, unknown> = {
    model: request.connection.model,
    messages: [{ role: 'user', content: messageContent(request) }],
    stream,
  };
  if (stream) body.stream_options = { include_usage: true };
  if (Number.isFinite(request.maxTokens)) body.max_tokens = request.maxTokens;
  if (Number.isFinite(request.temperature)) body.temperature = request.temperature;
  if (Number.isFinite(request.topP)) body.top_p = request.topP;
  if (Number.isFinite(request.presencePenalty)) body.presence_penalty = request.presencePenalty;
  if (Number.isFinite(request.frequencyPenalty)) body.frequency_penalty = request.frequencyPenalty;
  return body;
}

function stats(usage: Usage | undefined, durationMs: number): LlmCompletionResult['stats'] {
  return {
    durationMs,
    inputTokens: usage?.prompt_tokens,
    outputTokens: usage?.completion_tokens,
    totalTokens: usage?.total_tokens,
  };
}

/** Shared by every provider call: bearer auth when the connection carries a key. */
export function providerHeaders(connection: ConnectionPreset) {
  const value: Record<string, string> = { 'Content-Type': 'application/json' };
  if (connection.apiKey) value.Authorization = `Bearer ${connection.apiKey}`;
  return value;
}

/** Hands the caller a cancel function and returns the signal to pass to fetch. */
export function abortSignalFor(onAbort?: (cancel: () => void) => void) {
  const controller = new AbortController();
  onAbort?.(() => controller.abort());
  return controller.signal;
}

export async function providerFailure(response: Response) {
  const body = await response.text().catch(() => '');
  const detail = body.slice(0, 400);
  return new Error(`The provider returned HTTP ${response.status}.${detail ? ` ${detail}` : ''}`);
}

/** Parses one OpenAI-style SSE payload line, returning the delta text and usage. */
export function parseStreamEvent(line: string) {
  if (!line.startsWith('data:')) return undefined;
  const payload = line.slice(5).trim();
  if (!payload || payload === '[DONE]') return undefined;
  try {
    const value = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string; reasoning_content?: string } }>;
      usage?: Usage;
    };
    const delta = value.choices?.[0]?.delta;
    return {
      text: typeof delta?.content === 'string' ? delta.content : '',
      reasoning: typeof delta?.reasoning_content === 'string' ? delta.reasoning_content : '',
      usage: value.usage,
    };
  } catch {
    return undefined;
  }
}

export function createNativeLlm(fetchImpl: typeof fetch = fetch) {
  async function chatCompletion(
    request: NativeLlmRequest,
    onAbort?: (cancel: () => void) => void,
  ): Promise<LlmCompletionResult> {
    const startedAt = Date.now();
    const response = await fetchImpl(chatCompletionsUrl(request.connection.baseUrl), {
      method: 'POST',
      headers: providerHeaders(request.connection),
      body: JSON.stringify(requestBody(request, false)),
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);
    const value = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: Usage;
    };
    return {
      text: value.choices?.[0]?.message?.content ?? '',
      stats: stats(value.usage, Date.now() - startedAt),
    };
  }

  async function streamChatCompletion(
    request: NativeLlmRequest,
    onChunk: (text: string) => void,
    onAbort?: (cancel: () => void) => void,
    onReasoningTokens?: (tokenCount: number) => void,
  ): Promise<LlmCompletionResult> {
    const startedAt = Date.now();
    const response = await fetchImpl(chatCompletionsUrl(request.connection.baseUrl), {
      method: 'POST',
      headers: providerHeaders(request.connection),
      body: JSON.stringify(requestBody(request, true)),
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);
    if (!response.body) throw new Error('The provider sent no response body.');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = '';
    let text = '';
    let reasoningCharacters = 0;
    let usage: Usage | undefined;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffered += decoder.decode(value, { stream: true });
      // Events are separated by a blank line; keep the unterminated tail buffered.
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      for (const line of lines) {
        const event = parseStreamEvent(line.trim());
        if (!event) continue;
        if (event.usage) usage = event.usage;
        if (event.reasoning) {
          reasoningCharacters += event.reasoning.length;
          onReasoningTokens?.(Math.ceil(reasoningCharacters / 4));
        }
        if (event.text) {
          text += event.text;
          onChunk(text);
        }
      }
    }

    return { text, stats: stats(usage, Date.now() - startedAt) };
  }

  async function modelData(connection: ConnectionPreset, onAbort?: (cancel: () => void) => void) {
    const response = await fetchImpl(modelsUrl(connection.baseUrl), {
      headers: providerHeaders(connection),
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);
    const result = (await response.json()) as { data?: unknown };
    return Array.isArray(result.data) ? result.data : [];
  }

  async function listModels(connection: ConnectionPreset, onAbort?: (cancel: () => void) => void) {
    return (await modelData(connection, onAbort)).flatMap((model) => {
      const id = (model as { id?: unknown })?.id;
      return typeof id === 'string' && id ? [id] : [];
    });
  }

  async function listCompatibleModels(
    connection: ConnectionPreset,
    onAbort?: (cancel: () => void) => void,
  ): Promise<CompatibleModelInfo[]> {
    // The desktop also probes LM Studio's native endpoint for richer metadata;
    // a phone talks to hosted providers, which only expose the standard one.
    return (await modelData(connection, onAbort))
      .map(compatibleModel)
      .filter((model): model is CompatibleModelInfo => !!model);
  }

  return { chatCompletion, streamChatCompletion, listModels, listCompatibleModels };
}
