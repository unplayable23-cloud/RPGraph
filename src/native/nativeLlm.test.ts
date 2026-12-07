import { describe, expect, it, vi } from 'vitest';

import type { ConnectionPreset } from '../types';
import { chatCompletionsUrl, createNativeLlm, modelsUrl, parseStreamEvent } from './nativeLlm';

const connection = {
  id: 'c1',
  label: 'Test',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'key-123',
  model: 'test-model',
} as ConnectionPreset;

function sseResponse(events: string[]) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const event of events) controller.enqueue(encoder.encode(event));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

describe('chatCompletionsUrl', () => {
  it('appends the path once and tolerates a trailing slash', () => {
    expect(chatCompletionsUrl('https://api.example.com/v1')).toBe('https://api.example.com/v1/chat/completions');
    expect(chatCompletionsUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1/chat/completions');
    expect(chatCompletionsUrl('https://api.example.com/v1/chat/completions'))
      .toBe('https://api.example.com/v1/chat/completions');
  });

  it('refuses a connection with no base URL', () => {
    expect(() => chatCompletionsUrl('  ')).toThrow('no base URL');
  });
});

describe('parseStreamEvent', () => {
  it('reads a delta, skips keep-alives and ignores the done marker', () => {
    expect(parseStreamEvent('data: {"choices":[{"delta":{"content":"hi"}}]}')).toMatchObject({ text: 'hi' });
    expect(parseStreamEvent('data: [DONE]')).toBeUndefined();
    expect(parseStreamEvent(': keep-alive')).toBeUndefined();
    expect(parseStreamEvent('data: not-json')).toBeUndefined();
  });
});

describe('createNativeLlm', () => {
  it('sends the prompt and returns the completion with its token stats', async () => {
    const fetchImpl = vi.fn(async () => new Response(
      JSON.stringify({
        choices: [{ message: { content: 'Hello there' } }],
        usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
      }),
      { status: 200 },
    ));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);

    const result = await llm.chatCompletion({ connection, prompt: 'Hi', temperature: 0.7 });

    expect(result.text).toBe('Hello there');
    expect(result.stats).toMatchObject({ inputTokens: 7, outputTokens: 3, totalTokens: 10 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: 'test-model',
      temperature: 0.7,
      stream: false,
      messages: [{ role: 'user', content: 'Hi' }],
    });
  });

  it('streams cumulative text and keeps a split event intact', async () => {
    const fetchImpl = vi.fn(async () => sseResponse([
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\ndata: {"choices":[{"delta":{"con',
      'tent":"lo"}}]}\n\ndata: {"usage":{"total_tokens":4}}\n\ndata: [DONE]\n\n',
    ]));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);
    const chunks: string[] = [];

    const result = await llm.streamChatCompletion({ connection, prompt: 'Hi' }, (text) => chunks.push(text));

    expect(chunks).toEqual(['Hel', 'Hello']);
    expect(result.text).toBe('Hello');
    expect(result.stats.totalTokens).toBe(4);
  });

  it('reports reasoning progress without mixing it into the answer', async () => {
    const fetchImpl = vi.fn(async () => sseResponse([
      'data: {"choices":[{"delta":{"reasoning_content":"12345678"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"done"}}]}\n\n',
    ]));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);
    const reasoning: number[] = [];

    const result = await llm.streamChatCompletion(
      { connection, prompt: 'Hi' },
      () => {},
      undefined,
      (count) => reasoning.push(count),
    );

    expect(reasoning).toEqual([2]);
    expect(result.text).toBe('done');
  });

  it('sends images as content parts beside the prompt', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ choices: [] }), { status: 200 }));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);

    await llm.chatCompletion({
      connection,
      prompt: 'Look',
      images: [{ id: 'i', name: 'a.png', mimeType: 'image/png', size: 1, dataUrl: 'data:image/png;base64,AA' }],
    });

    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).messages[0].content).toEqual([
      { type: 'text', text: 'Look' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } },
    ]);
  });

  it('surfaces a provider error with its status and body', async () => {
    const fetchImpl = vi.fn(async () => new Response('quota exceeded', { status: 429 }));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);

    await expect(llm.chatCompletion({ connection, prompt: 'Hi' })).rejects.toThrow('HTTP 429. quota exceeded');
  });

  it('cancels the request through the abort hook', async () => {
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      const fail = () => reject(new Error('aborted'));
      if (init.signal?.aborted) fail();
      init.signal?.addEventListener('abort', fail);
    }));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);

    let cancel = () => {};
    const pending = llm.chatCompletion({ connection, prompt: 'Hi' }, (abort) => { cancel = abort; });
    cancel();

    await expect(pending).rejects.toThrow('aborted');
  });
});

describe('model lists', () => {
  it('builds the models url the same way as the completions url', () => {
    expect(modelsUrl('https://api.example.com/v1')).toBe('https://api.example.com/v1/models');
    expect(modelsUrl('https://api.example.com/v1/models')).toBe('https://api.example.com/v1/models');
  });

  it('returns model ids and skips entries without one', async () => {
    const fetchImpl = vi.fn(async () => new Response(
      JSON.stringify({ data: [{ id: 'gpt-x' }, { id: '' }, {}, { id: 'claude-y' }] }),
      { status: 200 },
    ));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);

    expect(await llm.listModels(connection)).toEqual(['gpt-x', 'claude-y']);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/models');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
  });

  it('reports capabilities for the models that declare them', async () => {
    const fetchImpl = vi.fn(async () => new Response(
      JSON.stringify({ data: [{ id: 'gpt-x' }, 'not-a-model'] }),
      { status: 200 },
    ));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);

    const models = await llm.listCompatibleModels(connection);

    expect(models.map((model) => model.id)).toEqual(['gpt-x']);
    expect(models[0].capabilities).toBeTypeOf('object');
  });

  it('surfaces a provider error from the model list', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 401 }));
    const llm = createNativeLlm(fetchImpl as unknown as typeof fetch);

    await expect(llm.listModels(connection)).rejects.toThrow('HTTP 401');
  });
});
