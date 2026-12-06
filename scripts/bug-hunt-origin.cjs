const path = require('node:path');
const http = require('node:http');
const { createWebServer } = require('../electron/webServer.cjs');
const handlers = new Map([['settings:load', async () => ({ ok: 1 })]]);
const s = createWebServer({
  registeredIpcHandlers: handlers,
  userDataDir: path.join(process.cwd(), '.audit-tmp'),
  distDir: path.join(process.cwd(), 'dist'),
});
function post(port, origin, token) {
  return new Promise((res) => {
    const body = JSON.stringify({ channel: 'settings:load', args: [] });
    const headers = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    };
    if (token) headers['X-RPGraph-Token'] = token;
    if (origin) headers.Origin = origin;
    const r = http.request({ host: '127.0.0.1', port, path: '/api/ipc', method: 'POST', headers }, (resp) => {
      let out = '';
      resp.on('data', (c) => (out += c));
      resp.on('end', () => res(resp.statusCode + ' ' + out.slice(0, 60)));
    });
    r.on('error', (e) => res('ERR ' + e.message));
    r.end(body);
  });
}
(async () => {
  const status = await s.start({ port: 3051, host: '127.0.0.1' });
  console.log('no origin      :', await post(3051, null, status.authToken));
  console.log('same origin    :', await post(3051, 'http://127.0.0.1:3051', status.authToken));
  console.log('evil origin    :', await post(3051, 'https://evil.example', status.authToken));
  console.log('missing token  :', await post(3051, 'http://127.0.0.1:3051', null));
  await s.stop();
  process.exit(0);
})();
