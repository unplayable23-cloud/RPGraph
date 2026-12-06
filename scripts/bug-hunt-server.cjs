// Bug-hunt harness: drives electron/webServer.cjs directly with stub handlers.
const path = require('node:path');
const http = require('node:http');
const { createWebServer } = require('../electron/webServer.cjs');

const distDir = path.join(__dirname, '..', 'dist');

const handlers = new Map();
handlers.set('llm:chat-completion', async () => ({ text: 'ok' }));
handlers.set('llm:chat-completion-stream', async (event, req) => {
  event.sender.send(`llm:chat-stream-chunk:${req.requestId}`, 'hello');
  return { text: 'hello' };
});
handlers.set('settings:load', async () => ({ settings: null }));

function post(port, body, token) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body);
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data),
    };
    if (token) headers['X-RPGraph-Token'] = token;
    const req = http.request(
      { host: '127.0.0.1', port, path: '/api/ipc', method: 'POST', headers },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => resolve({ status: res.statusCode, body: out.slice(0, 160) }));
      },
    );
    req.on('error', (e) => resolve({ status: 0, body: e.message }));
    req.end(data);
  });
}

function getRaw(port, rawPath) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
      let out = '';
      res.on('data', (c) => (out += c));
      res.on('end', () => resolve({ status: res.statusCode, body: out.slice(0, 80) }));
    });
    req.on('error', (e) => resolve({ status: 0, body: e.message }));
    req.end();
  });
}

(async () => {
  const server = createWebServer({ registeredIpcHandlers: handlers, userDataDir: path.join(__dirname, '..', '.audit-tmp'), distDir });
  const status = await server.start({ port: 3049, host: '127.0.0.1' });
  console.log('listening:', status.port, 'token-len:', status.authToken?.length);

  // Unauthenticated request must return 401
  const unauth = await post(3049, { channel: 'settings:load', args: [] });
  console.log(`unauthenticated POST /api/ipc: ${unauth.status} ${unauth.body}`);

  const cases = [
    ['unmapped proxy channel "streamChatCompletion"', { channel: 'streamChatCompletion', args: [{ connection: {}, prompt: 'x' }] }],
    ['bridge chatCompletion target (stream endpoint)', { channel: 'llm:chat-completion-stream', args: [{ requestId: 1 }] }],
    ['plain non-stream endpoint', { channel: 'llm:chat-completion', args: [{ requestId: 2 }] }],
  ];
  for (const [label, body] of cases) {
    const r = await post(3049, body, status.authToken);
    console.log(`${label}: ${r.status} ${r.body}`);
  }

  // Path-traversal prefix check: /../distX/... should be 403
  for (const p of ['/../distXsecret/probe.txt', '/%', '/..%2f..%2fpackage.json']) {
    const r = await getRaw(3049, p);
    console.log(`GET ${p}: ${r.status} ${JSON.stringify(r.body)}`);
  }

  // still alive?
  const alive = await post(3049, { channel: 'settings:load', args: [] }, status.authToken);
  console.log('server alive after malformed URI:', alive.status);

  await server.stop();
  process.exit(0);
})();
