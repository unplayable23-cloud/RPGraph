import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createWebServer, isTailscaleIp } from './webServer.cjs';

function httpRequest(options: {
  port: number;
  path: string;
  method?: 'GET' | 'POST' | 'OPTIONS';
  headers?: Record<string, string>;
  body?: unknown;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(payload));
    }
    const req = http.request(
      {
        host: '127.0.0.1',
        port: options.port,
        path: options.path,
        method: options.method ?? 'GET',
        headers,
      },
      (res) => {
        let out = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          out += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: out });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

function openSseClient(port: number, query: string): Promise<{
  events: Array<{ subChannel: string; data: unknown }>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const events: Array<{ subChannel: string; data: unknown }> = [];
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: `/api/events?${query}`,
        method: 'GET',
      },
      (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Expected SSE 200, got ${res.statusCode}`));
          return;
        }
        res.setEncoding('utf8');
        let buffer = '';
        res.on('data', (chunk: string) => {
          buffer += chunk;
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            if (frame.startsWith(': connected')) {
              resolve({
                events,
                close: () => req.destroy(),
              });
            } else if (frame.startsWith('data: ')) {
              const parsed = JSON.parse(frame.slice(6)) as { subChannel: string; data: unknown };
              events.push(parsed);
            }
          }
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('webServer & webRpgraphBridge hardening and parity', () => {
  let tmpDir = '';
  let distDir = '';
  let activeServer: ReturnType<typeof createWebServer> | null = null;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rpgraph-webserver-test-'));
    distDir = path.join(tmpDir, 'dist');
    await fs.mkdir(distDir, { recursive: true });
    await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><html><head></head><body>ok</body></html>', 'utf8');
  });

  afterEach(async () => {
    if (activeServer) {
      await activeServer.stop();
      activeServer = null;
    }
    if (tmpDir) {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('recognizes Tailscale CGNAT 100.64.0.0/10 IPv4 addresses', () => {
    expect(isTailscaleIp('100.64.0.1')).toBe(true);
    expect(isTailscaleIp('100.101.202.55')).toBe(true);
    expect(isTailscaleIp('100.127.255.254')).toBe(true);
    expect(isTailscaleIp('100.128.0.1')).toBe(false);
    expect(isTailscaleIp('192.168.1.10')).toBe(false);
  });

  it('enforces 32-byte token authentication on /api/ipc and /api/events and redacts public /api/status (P0-1)', async () => {
    const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
    handlers.set('settings:load', async () => ({ ok: true }));

    activeServer = createWebServer({ registeredIpcHandlers: handlers, userDataDir: tmpDir, distDir });
    const status = await activeServer.start({ port: 3150, host: '127.0.0.1' });

    expect(status.authToken).toMatch(/^[0-9a-f]{64}$/);

    // 1. Unauthenticated /api/ipc -> 401
    const unauthRpc = await httpRequest({
      port: 3150,
      path: '/api/ipc',
      method: 'POST',
      body: { channel: 'settings:load', args: [] },
    });
    expect(unauthRpc.status).toBe(401);

    // 2. Wrong token /api/ipc -> 401
    const badTokenRpc = await httpRequest({
      port: 3150,
      path: '/api/ipc',
      method: 'POST',
      headers: { 'X-RPGraph-Token': '0'.repeat(64) },
      body: { channel: 'settings:load', args: [] },
    });
    expect(badTokenRpc.status).toBe(401);

    // 3. Valid token /api/ipc -> 200
    const authedRpc = await httpRequest({
      port: 3150,
      path: '/api/ipc',
      method: 'POST',
      headers: { 'X-RPGraph-Token': status.authToken },
      body: { channel: 'settings:load', args: [] },
    });
    expect(authedRpc.status).toBe(200);
    expect(JSON.parse(authedRpc.body)).toEqual({ result: { ok: true } });

    // 4. Unauthenticated /api/events -> 401
    const unauthSse = await httpRequest({
      port: 3150,
      path: '/api/events',
      method: 'GET',
    });
    expect(unauthSse.status).toBe(401);

    // 5. Public /api/status strips authToken and pairingUrl
    const publicStatus = await httpRequest({
      port: 3150,
      path: '/api/status',
      method: 'GET',
    });
    expect(publicStatus.status).toBe(200);
    const parsedPublic = JSON.parse(publicStatus.body) as Record<string, unknown>;
    expect(parsedPublic.authToken).toBeUndefined();
    expect(parsedPublic.pairingUrl).toBeUndefined();

    // 6. Unauthenticated /webRpgraphBridge.js NEVER leaks authToken
    const unauthBridge = await httpRequest({
      port: 3150,
      path: '/webRpgraphBridge.js',
      method: 'GET',
    });
    expect(unauthBridge.status).toBe(200);
    expect(unauthBridge.body).not.toContain(status.authToken);
    expect(unauthBridge.body).toContain('__RPGRAPH_AUTH_REQUIRED__');

    // 7. Pairing via /?token= sets persistent HttpOnly cookie, and cookie-authenticated
    //    /webRpgraphBridge.js + /api/ipc succeed even with a stale query token
    const pairedIndex = await httpRequest({
      port: 3150,
      path: `/?token=${status.authToken}`,
      method: 'GET',
    });
    expect(pairedIndex.status).toBe(200);
    const setCookieHeader = String(pairedIndex.headers['set-cookie']?.[0] ?? '');
    expect(setCookieHeader).toContain(`rpgraph_token=${status.authToken}`);
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('Max-Age=31536000');

    const authedBridge = await httpRequest({
      port: 3150,
      path: '/webRpgraphBridge.js',
      method: 'GET',
      headers: { Cookie: `rpgraph_token=${status.authToken}` },
    });
    expect(authedBridge.status).toBe(200);
    expect(authedBridge.body).toContain(status.authToken);

    // 8. Token persists across normal restarts so paired phones keep working,
    //    and rotates when rotateToken: true is requested
    await activeServer.stop();
    const restartedStatus = await activeServer.start({ port: 3150, host: '127.0.0.1' });
    expect(restartedStatus.authToken).toBe(status.authToken);

    const rotatedStatus = await activeServer.start({
      port: 3150,
      host: '127.0.0.1',
      rotateToken: true,
    });
    expect(rotatedStatus.authToken).toMatch(/^[0-9a-f]{64}$/);
    expect(rotatedStatus.authToken).not.toBe(status.authToken);

    // Old cookie is immediately rejected after rotation
    const revokedRpc = await httpRequest({
      port: 3150,
      path: '/api/ipc',
      method: 'POST',
      headers: { Cookie: `rpgraph_token=${status.authToken}` },
      body: { channel: 'settings:load', args: [] },
    });
    expect(revokedRpc.status).toBe(401);
  });

  it('isolates streaming SSE events per clientId while broadcasting global events (P0-2)', async () => {
    const handlers = new Map<string, (event: { sender: { send: (ch: string, data: unknown) => void } }, req: { requestId: number }) => Promise<unknown>>();
    handlers.set('llm:chat-completion-stream', async (event, req) => {
      event.sender.send(`llm:chat-stream-chunk:${req.requestId}`, 'chunk-for-caller');
      return { text: 'chunk-for-caller' };
    });
    handlers.set('trigger:global', async (event) => {
      event.sender.send('npc-library:changed', { refreshed: true });
      return { ok: true };
    });

    activeServer = createWebServer({ registeredIpcHandlers: handlers, userDataDir: tmpDir, distDir });
    const status = await activeServer.start({ port: 3151, host: '127.0.0.1' });

    const clientA = await openSseClient(3151, `token=${status.authToken}&clientId=client-A`);
    const clientB = await openSseClient(3151, `token=${status.authToken}&clientId=client-B`);

    try {
      // Client A invokes streaming LLM
      const streamRes = await httpRequest({
        port: 3151,
        path: '/api/ipc',
        method: 'POST',
        headers: {
          'X-RPGraph-Token': status.authToken,
          'X-RPGraph-Client-Id': 'client-A',
        },
        body: { channel: 'llm:chat-completion-stream', args: [{ requestId: 42 }] },
      });
      expect(streamRes.status).toBe(200);
      await new Promise((r) => setTimeout(r, 30));

      // Only Client A received the stream chunk; Client B received nothing
      expect(clientA.events).toEqual([{ subChannel: 'llm:chat-stream-chunk:42', data: 'chunk-for-caller' }]);
      expect(clientB.events).toEqual([]);

      // Global event reaches both clients
      await httpRequest({
        port: 3151,
        path: '/api/ipc',
        method: 'POST',
        headers: {
          'X-RPGraph-Token': status.authToken,
          'X-RPGraph-Client-Id': 'client-A',
        },
        body: { channel: 'trigger:global', args: [] },
      });
      await new Promise((r) => setTimeout(r, 30));

      expect(clientA.events.some((e) => e.subChannel === 'npc-library:changed')).toBe(true);
      expect(clientB.events.some((e) => e.subChannel === 'npc-library:changed')).toBe(true);
    } finally {
      clientA.close();
      clientB.close();
    }
  });

  it('survives malformed URIs (400), blocks path traversal (403), and blocks cross-origin requests (403)', async () => {
    const handlers = new Map([['settings:load', async () => ({ alive: true })]]);
    activeServer = createWebServer({ registeredIpcHandlers: handlers, userDataDir: tmpDir, distDir });
    const status = await activeServer.start({ port: 3152, host: '127.0.0.1' });

    const malformed = await httpRequest({ port: 3152, path: '/%' });
    expect(malformed.status).toBe(400);

    const traversal1 = await httpRequest({ port: 3152, path: '/..%2f..%2fpackage.json' });
    expect(traversal1.status).toBe(403);

    const traversal2 = await httpRequest({ port: 3152, path: '/..%2fdist-sibling/secret.txt' });
    expect(traversal2.status).toBe(403);

    const crossOrigin = await httpRequest({
      port: 3152,
      path: '/api/ipc',
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'X-RPGraph-Token': status.authToken,
      },
      body: { channel: 'settings:load', args: [] },
    });
    expect(crossOrigin.status).toBe(403);

    const sameOrigin = await httpRequest({
      port: 3152,
      path: '/api/ipc',
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:3152',
        'X-RPGraph-Token': status.authToken,
      },
      body: { channel: 'settings:load', args: [] },
    });
    expect(sameOrigin.status).toBe(200);
    expect(JSON.parse(sameOrigin.body)).toEqual({ result: { alive: true } });
  });

  it('maintains 100% method parity with preload.cjs and translates streaming + error envelopes in webRpgraphBridge.js', async () => {
    const preloadPath = path.join(__dirname, 'preload.cjs');
    const bridgePath = path.join(__dirname, 'webRpgraphBridge.js');
    const preloadSource = await fs.readFile(preloadPath, 'utf8');
    const bridgeSource = await fs.readFile(bridgePath, 'utf8');

    // Capture the object exposed by preload.cjs via a stub electron module
    let exposedDesktopApi: Record<string, unknown> = {};
    const preloadSandbox = {
      require: (id: string) => {
        if (id === 'electron') {
          return {
            contextBridge: {
              exposeInMainWorld: (_name: string, api: Record<string, unknown>) => {
                exposedDesktopApi = api;
              },
            },
            ipcRenderer: {
              invoke: async () => ({}),
              on: () => {},
              removeListener: () => {},
              sendSync: () => true,
            },
            webFrame: { setZoomFactor: () => {} },
          };
        }
        return {};
      },
    };
    vm.runInNewContext(preloadSource, preloadSandbox);

    // Execute webRpgraphBridge.js in a simulated browser context
    const eventSources: Array<{
      url: string;
      onmessage?: (ev: { data: string }) => void;
      onopen?: () => void;
    }> = [];
    const rpcCalls: Array<{ channel: string; args: unknown[]; headers: Record<string, string> }> = [];

    class MockEventSource {
      url: string;
      onopen?: () => void;
      onmessage?: (ev: { data: string }) => void;
      onerror?: () => void;
      constructor(url: string) {
        this.url = url;
        eventSources.push(this);
      }
      close() {}
    }

    const windowObj: Record<string, unknown> = {
      __RPGRAPH_AUTH_TOKEN__: 'test-token-123',
      location: { search: '', pathname: '/', hash: '' },
      localStorage: { getItem: () => null, setItem: () => {} },
      history: { replaceState: () => {} },
      dispatchEvent: () => {},
      confirm: () => true,
      close: () => {},
    };
    const documentObj = {
      documentElement: {
        classList: {
          add: () => {},
          toggle: () => {},
        },
      },
      body: null,
    };

    const bridgeSandbox = {
      window: windowObj,
      document: documentObj,
      EventSource: MockEventSource,
      CustomEvent: class {
        type: string;
        detail: unknown;
        constructor(type: string, init?: { detail?: unknown }) {
          this.type = type;
          this.detail = init?.detail;
        }
      },
      URLSearchParams,
      AbortController,
      setTimeout,
      clearTimeout,
      console,
      fetch: async (_url: string, init: { headers: Record<string, string>; body: string }) => {
        const parsed = JSON.parse(init.body) as { channel: string; args: Array<{ requestId?: number }> };
        rpcCalls.push({ channel: parsed.channel, args: parsed.args, headers: init.headers });
        if (parsed.channel === 'llm:chat-completion-stream') {
          const reqId = parsed.args[0]?.requestId;
          const activeEs = eventSources[eventSources.length - 1];
          for (const delta of ['Hel', 'lo ', 'world']) {
            activeEs?.onmessage?.({
              data: JSON.stringify({ subChannel: `llm:chat-stream-chunk:${reqId}`, data: delta }),
            });
          }
          activeEs?.onmessage?.({
            data: JSON.stringify({ subChannel: `llm:chat-stream-reasoning:${reqId}`, data: 9 }),
          });
          return {
            ok: true,
            json: async () => ({ result: { text: 'Hello world' } }),
          };
        }
        if (parsed.channel === 'llm:chat-completion') {
          return {
            ok: true,
            json: async () => ({
              result: {
                __rpgraphLlmError: true,
                message: 'Rate limit exceeded',
                code: 'rate_limit',
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ result: { ok: true } }),
        };
      },
    };

    vm.runInNewContext(bridgeSource, bridgeSandbox);
    const webApi = windowObj.rpgraph as Record<string, unknown>;
    assert.ok(webApi, 'window.rpgraph must be defined by webRpgraphBridge.js');

    // 1. Verify every top-level key and sub-namespace method from preload.cjs exists on webApi
    for (const [key, desktopVal] of Object.entries(exposedDesktopApi)) {
      expect(key in webApi, `Missing top-level key "${key}" on webRpgraphBridge`).toBe(true);
      if (typeof desktopVal === 'object' && desktopVal !== null) {
        const subWeb = webApi[key] as Record<string, unknown>;
        for (const subKey of Object.keys(desktopVal)) {
          expect(typeof subWeb?.[subKey], `Missing "${key}.${subKey}" on webRpgraphBridge`).toBe('function');
        }
      }
    }

    // 2. Verify streaming accumulates chunks and forwards reasoning tokens
    const chunks: string[] = [];
    const reasoning: number[] = [];
    const streamFn = webApi.streamChatCompletion as (
      req: unknown,
      onChunk: (t: string) => void,
      onAbort: () => void,
      onReasoning: (n: number) => void,
    ) => Promise<{ text: string }>;
    const completion = await streamFn(
      { prompt: 'hi' },
      (text) => chunks.push(text),
      () => {},
      (tokens) => reasoning.push(tokens),
    );
    expect(completion.text).toBe('Hello world');
    expect(chunks).toEqual(['Hel', 'Hello ', 'Hello world']);
    expect(reasoning).toEqual([9]);
    expect(rpcCalls[0].headers['X-RPGraph-Token']).toBe('test-token-123');
    expect(typeof rpcCalls[0].headers['X-RPGraph-Client-Id']).toBe('string');

    // 3. Verify __rpgraphLlmError sentinel translates into a rejected Error with code preserved
    const chatFn = webApi.chatCompletion as (req: unknown) => Promise<unknown>;
    await expect(chatFn({ prompt: 'hi' })).rejects.toMatchObject({
      message: 'Rate limit exceeded',
      code: 'rate_limit',
    });

    // 4. Verify unmapped on* returns a synchronous function (not an RPC Promise)
    const onUnmapped = webApi.onUnmappedFutureEvent as (cb: () => void) => unknown;
    expect(typeof onUnmapped).toBe('function');
    expect(onUnmapped(() => {})).toBeUndefined();
  });

  // index.html names the bundle by content hash, so a cached copy asks for a
  // file the next build deleted: a blank screen on a phone after every update.
  it('never caches index.html, so a rebuilt bundle is always reachable', async () => {
    activeServer = createWebServer({ registeredIpcHandlers: new Map(), userDataDir: tmpDir, distDir });
    await activeServer.start({ port: 3156, host: '127.0.0.1' });

    const page = await httpRequest({ port: 3156, path: '/' });
    expect(page.status).toBe(200);
    expect(page.headers['cache-control']).toBe('no-store');

    // An unknown path falls back to index.html for client-side routing.
    const spa = await httpRequest({ port: 3156, path: '/inventory', headers: { Accept: 'text/html' } });
    expect(spa.headers['cache-control']).toBe('no-store');
  });

  // The server mints a new token on every start, so a bookmarked or QR-scanned
  // pairing link carries a dead one. It must never beat the injected token, or
  // every request 401s and the app looks frozen with no error shown.
  it('prefers the freshly injected token over a stale ?token= in the address', async () => {
    const bridgeSource = await fs.readFile(path.join(__dirname, 'webRpgraphBridge.js'), 'utf8');
    const rpcHeaders: Array<Record<string, string>> = [];
    const stored: Record<string, string> = {};
    let replacedUrl = '';

    const windowObj: Record<string, unknown> = {
      __RPGRAPH_AUTH_TOKEN__: 'fresh-token-from-server',
      location: { search: '?token=stale-token-from-bookmark', pathname: '/', hash: '' },
      localStorage: {
        getItem: (key: string) => stored[key] ?? null,
        setItem: (key: string, value: string) => { stored[key] = value; },
      },
      history: { replaceState: (_s: unknown, _t: unknown, url: string) => { replacedUrl = url; } },
      dispatchEvent: () => {},
      confirm: () => true,
      close: () => {},
    };

    const sandbox = {
      window: windowObj,
      document: { documentElement: { classList: { add: () => {}, toggle: () => {} } }, body: null },
      EventSource: class { url: string; constructor(url: string) { this.url = url; } close() {} },
      CustomEvent: class {},
      URLSearchParams,
      AbortController,
      setTimeout,
      clearTimeout,
      console,
      fetch: async (_url: string, init: { headers: Record<string, string> }) => {
        rpcHeaders.push(init.headers);
        return { ok: true, json: async () => ({ result: { ok: true } }) };
      },
    };

    vm.runInNewContext(bridgeSource, sandbox);
    const webApi = windowObj.rpgraph as Record<string, unknown>;
    await (webApi.loadSettings as () => Promise<unknown>)();

    expect(rpcHeaders[0]['X-RPGraph-Token']).toBe('fresh-token-from-server');
    // The stale token is stripped from the address and never remembered.
    expect(replacedUrl).toBe('/');
    expect(stored['rpgraph_auth_token']).toBe('fresh-token-from-server');
  });
});
