// End-to-end check of electron/webRpgraphBridge.js against the real webServer.
const path = require('node:path');
const { chromium } = require('playwright');
const { createWebServer } = require('../electron/webServer.cjs');

const distDir = path.join(__dirname, '..', 'dist');
const PORT = 3048;

const handlers = new Map();
handlers.set('llm:chat-completion-stream', async (event, request) => {
  for (const delta of ['Hel', 'lo ', 'world']) {
    event.sender.send(`llm:chat-stream-chunk:${request.requestId}`, delta);
    await new Promise((r) => setTimeout(r, 40));
  }
  event.sender.send(`llm:chat-stream-reasoning:${request.requestId}`, 12);
  return { text: 'Hello world', stats: { reasoningTokens: 12 } };
});
handlers.set('llm:chat-completion', async () => ({
  __rpgraphLlmError: true,
  message: 'provider exploded',
  code: 'boom',
}));
handlers.set('llm:cancel-request', async () => true);
handlers.set('settings:load', async () => ({ settings: null }));

(async () => {
  const server = createWebServer({ registeredIpcHandlers: handlers, userDataDir: path.join(__dirname, '..', '.audit-tmp'), distDir });
  const status = await server.start({ port: PORT, host: '127.0.0.1' });

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/?token=${status.authToken}`, { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(async () => {
    const out = { hasBridge: Boolean(window.rpgraph), isWebMode: Boolean(window.__RPGRAPH_WEB_MODE__) };
    const chunks = [];
    const reasoning = [];
    out.completion = await window.rpgraph.streamChatCompletion(
      { connection: { id: 'c1' }, prompt: 'hi', onChunkIgnored: true },
      (text) => chunks.push(text),
      () => {},
      (n) => reasoning.push(n),
    );
    out.chunks = chunks;
    out.reasoning = reasoning;
    try {
      await window.rpgraph.chatCompletion({ connection: { id: 'c1' }, prompt: 'hi' }, () => {});
      out.errorTranslated = false;
    } catch (err) {
      out.errorTranslated = true;
      out.errorMessage = err.message;
      out.errorCode = err.code;
    }
    out.unsubscribeIsFunction = typeof window.rpgraph.onSomethingUnmapped === 'function';
    out.unsubscribeReturnsVoid = window.rpgraph.onSomethingUnmapped(() => {}) === undefined;
    return out;
  });

  console.log(JSON.stringify({ result, errors }, null, 2));
  await browser.close();
  await server.stop();
  process.exit(0);
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
