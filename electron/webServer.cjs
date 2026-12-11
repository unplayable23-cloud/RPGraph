const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.webp': 'image/webp',
};

function isTailscaleIp(ip) {
  const parts = String(ip).split('.').map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  if (addresses.length === 0) {
    addresses.push('127.0.0.1');
  }
  return addresses;
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = v;
    }
  }
  return out;
}

function createWebServer({ registeredIpcHandlers, userDataDir, distDir }) {
  const configFile = path.join(userDataDir, 'web-server-config.json');
  const bridgeFile = path.join(__dirname, 'webRpgraphBridge.js');

  // The bridge exposes every IPC handler, including file writes and account
  // deletion. A wildcard CORS header would let any page the user visits drive
  // the desktop app, so only same-host origins are served.
  function requestOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return null;
    try {
      return new URL(origin).host === req.headers.host ? origin : false;
    } catch {
      return false;
    }
  }

  let config = {
    port: 3040,
    host: '0.0.0.0',
    autoStart: false,
    authToken: '',
  };

  try {
    if (fsSync.existsSync(configFile)) {
      const saved = JSON.parse(fsSync.readFileSync(configFile, 'utf8'));
      config = { ...config, ...saved };
    }
  } catch (err) {
    console.warn('[RPGraph WebServer] Could not read web-server-config.json:', err);
  }

  const isValidStoredToken = (value) =>
    typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value);

  let server = null;
  let running = false;
  let activePort = config.port || 3040;
  let authToken = isValidStoredToken(config.authToken)
    ? config.authToken
    : crypto.randomBytes(32).toString('hex');
  let heartbeatTimer = null;
  // Each SSE client entry: { res, clientId: string | null }
  const sseClients = new Set();
  const sockets = new Set();

  function matchesToken(candidate) {
    if (!candidate || typeof candidate !== 'string') return false;
    const a = Buffer.from(candidate);
    const b = Buffer.from(authToken);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function verifyToken(req, parsedUrl) {
    const headerToken = req.headers['x-rpgraph-token'];
    const queryToken = parsedUrl.searchParams.get('token');
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies.rpgraph_token;
    return (
      matchesToken(headerToken) ||
      matchesToken(queryToken) ||
      matchesToken(cookieToken)
    );
  }

  function broadcastSse(subChannel, data) {
    if (sseClients.size === 0) return;
    const message = `data: ${JSON.stringify({ subChannel, data })}\n\n`;
    for (const entry of sseClients) {
      try {
        entry.res.write(message);
      } catch {
        sseClients.delete(entry);
      }
    }
  }

  // Per-client SSE routing: delivers request-scoped stream chunks and events only
  // to the originating client tab when clientId is known, preventing cross-device
  // stream collisions while falling back to broadcast for global events.
  function sendSseToClient(targetClientId, subChannel, data) {
    if (sseClients.size === 0) return;
    if (!targetClientId || subChannel === 'npc-library:changed') {
      broadcastSse(subChannel, data);
      return;
    }
    const matching = [];
    for (const entry of sseClients) {
      if (entry.clientId === targetClientId) {
        matching.push(entry);
      }
    }
    if (matching.length === 0) {
      broadcastSse(subChannel, data);
      return;
    }
    const message = `data: ${JSON.stringify({ subChannel, data })}\n\n`;
    for (const entry of matching) {
      try {
        entry.res.write(message);
      } catch {
        sseClients.delete(entry);
      }
    }
  }

  function getStatus() {
    const ips = getLocalIpAddresses();
    const tailscaleIps = ips.filter(isTailscaleIp);
    const lanIps = ips.filter((ip) => !isTailscaleIp(ip));
    const primaryIp = lanIps[0] || ips[0] || '127.0.0.1';
    const baseUrl = `http://${primaryIp}:${activePort}`;
    const tailscaleUrl = tailscaleIps[0] ? `http://${tailscaleIps[0]}:${activePort}` : null;
    return {
      running,
      port: activePort,
      host: config.host || '0.0.0.0',
      autoStart: !!config.autoStart,
      ips,
      lanIps,
      tailscaleIps,
      url: baseUrl,
      tailscaleUrl,
      localUrl: `http://localhost:${activePort}`,
      authToken,
      pairingUrl: `${tailscaleUrl || baseUrl}/?token=${authToken}`,
    };
  }

  async function saveConfig(newConfig) {
    config = { ...config, ...newConfig };
    try {
      await fs.mkdir(path.dirname(configFile), { recursive: true });
      await fs.writeFile(configFile, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      console.error('[RPGraph WebServer] Error saving config:', err);
    }
  }

  async function stop() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (!server || !running) {
      running = false;
      return true;
    }
    return new Promise((resolve) => {
      for (const entry of sseClients) {
        try {
          entry.res.end();
        } catch { /* the client may already be gone */ }
      }
      sseClients.clear();

      for (const socket of sockets) {
        try {
          socket.destroy();
        } catch { /* the socket may already be closed */ }
      }
      sockets.clear();

      server.close(() => {
        running = false;
        server = null;
        console.log('[RPGraph WebServer] Stopped.');
        resolve(true);
      });
    });
  }

  async function start(options = {}) {
    const targetPort = Number(options.port) || config.port || 3040;
    const targetHost = options.host || config.host || '0.0.0.0';

    if (running) {
      if (activePort === targetPort && server && !options.rotateToken && !options.authToken) {
        return getStatus();
      }
      await stop();
    }

    // Keep persisted pairing token across normal restarts so paired phones stay
    // paired without leaking the token publicly; rotate on explicit request.
    if (typeof options.authToken === 'string' && options.authToken.trim()) {
      authToken = options.authToken.trim();
    } else if (options.rotateToken || !isValidStoredToken(authToken)) {
      authToken = crypto.randomBytes(32).toString('hex');
    }

    activePort = targetPort;
    await saveConfig({ port: targetPort, host: targetHost, authToken });

    return new Promise((resolve, reject) => {
      server = http.createServer(async (req, res) => {
        try {
          // Universal CORS headers (same-host only)
          const origin = requestOrigin(req);
          if (origin) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Vary', 'Origin');
          }
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
          res.setHeader(
            'Access-Control-Allow-Headers',
            'Content-Type, Authorization, X-RPGraph-Token, X-RPGraph-Client-Id',
          );

          if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
          }

          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          // decodeURIComponent throws on malformed escapes like "/%"; an uncaught
          // throw here would reject the async request handler and take the whole
          // Electron main process down.
          let pathname;
          try {
            pathname = decodeURIComponent(parsedUrl.pathname);
          } catch {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Bad request');
            return;
          }

          // 0. Refuse cross-origin callers outright (origin === false).
          if (origin === false) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Cross-origin requests are not allowed');
            return;
          }

          // 1. SSE Stream endpoint for live push events & streaming (P0-1 + P0-2)
          if (pathname === '/api/events' && req.method === 'GET') {
            if (!verifyToken(req, parsedUrl)) {
              res.writeHead(401, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: { message: 'Unauthorized: invalid or missing token' } }));
              return;
            }
            const clientId = parsedUrl.searchParams.get('clientId') || req.headers['x-rpgraph-client-id'] || null;
            const headers = {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-cache',
              Connection: 'keep-alive',
            };
            if (origin) {
              headers['Access-Control-Allow-Origin'] = origin;
            }
            res.writeHead(200, headers);
            res.write(': connected\n\n');
            const clientEntry = { res, clientId };
            sseClients.add(clientEntry);

            req.on('close', () => {
              sseClients.delete(clientEntry);
            });
            return;
          }

          // 2. Server Status & Network Info (strip secret token on unauthenticated HTTP queries)
          if (pathname === '/api/status' && req.method === 'GET') {
            const fullStatus = getStatus();
            const authed = verifyToken(req, parsedUrl);
            const publicStatus = authed
              ? fullStatus
              : {
                  running: fullStatus.running,
                  port: fullStatus.port,
                  host: fullStatus.host,
                  autoStart: fullStatus.autoStart,
                  ips: fullStatus.ips,
                  lanIps: fullStatus.lanIps,
                  tailscaleIps: fullStatus.tailscaleIps,
                  url: fullStatus.url,
                  tailscaleUrl: fullStatus.tailscaleUrl,
                  localUrl: fullStatus.localUrl,
                };
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(publicStatus));
            return;
          }

          // 3. IPC RPC Endpoint: handles any method from webRpgraphBridge (P0-1 + P0-2)
          if (pathname === '/api/ipc' && req.method === 'POST') {
            if (!verifyToken(req, parsedUrl)) {
              res.writeHead(401, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: { message: 'Unauthorized: invalid or missing X-RPGraph-Token' } }));
              return;
            }
            const callerClientId = req.headers['x-rpgraph-client-id'] || parsedUrl.searchParams.get('clientId') || null;
            let body = '';
            let tooLarge = false;
            req.on('data', (chunk) => {
              if (tooLarge) return;
              body += chunk;
              // Guard against gigabyte payload memory attacks
              if (body.length > 50 * 1024 * 1024) {
                tooLarge = true;
                body = '';
                res.writeHead(413, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { message: 'Payload too large' } }));
                req.destroy();
              }
            });

            req.on('end', async () => {
              if (tooLarge) return;
              try {
                const { channel, args, clientId: bodyClientId } = JSON.parse(body || '{}');
                const targetClientId = callerClientId || bodyClientId || null;
                const handler = registeredIpcHandlers.get(channel);
                if (!handler) {
                  res.writeHead(404, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ error: { message: `No IPC handler for channel: ${channel}` } }));
                  return;
                }

                const fakeEvent = {
                  sender: {
                    isDestroyed: () => false,
                    send: (subChannel, ...data) => {
                      sendSseToClient(targetClientId, subChannel, data.length === 1 ? data[0] : data);
                    },
                  },
                };

                const argsArray = Array.isArray(args) ? args : [args];
                const result = await handler(fakeEvent, ...argsArray);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ result }));
              } catch (err) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(
                  JSON.stringify({
                    error: {
                      message: err instanceof Error ? err.message : String(err),
                      name: err?.name,
                      code: err?.code,
                    },
                  }),
                );
              }
            });
            return;
          }

          // 4. Client bridge script (never leaks authToken to unauthenticated callers)
          if (pathname === '/webRpgraphBridge.js') {
            try {
              const bridgeCode = await fs.readFile(bridgeFile, 'utf8');
              const authed = verifyToken(req, parsedUrl);
              if (authed) {
                res.setHeader(
                  'Set-Cookie',
                  `rpgraph_token=${authToken}; Path=/; Max-Age=31536000; SameSite=Strict; HttpOnly`,
                );
              }
              const preamble = authed
                ? `window.__RPGRAPH_AUTH_TOKEN__ = ${JSON.stringify(authToken)};`
                : 'window.__RPGRAPH_AUTH_REQUIRED__ = true;';
              res.writeHead(200, {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'no-store',
              });
              res.end(`${preamble}\n${bridgeCode}`);
            } catch {
              res.writeHead(500, { 'Content-Type': 'text/plain' });
              res.end('Bridge script not available.');
            }
            return;
          }

          // 5. Static file serving from distDir
          let relativePath = pathname === '/' ? '/index.html' : pathname;
          let safePath = path.normalize(path.join(distDir, relativePath));
          // Compare with a trailing separator so a sibling directory such as
          // "dist-backup" cannot slip past a plain startsWith(distDir).
          if (safePath !== distDir && !safePath.startsWith(distDir + path.sep)) {
            res.writeHead(403);
            res.end('Forbidden');
            return;
          }

          const setPairingCookieIfPresent = () => {
            if (verifyToken(req, parsedUrl)) {
              res.setHeader(
                'Set-Cookie',
                `rpgraph_token=${authToken}; Path=/; Max-Age=31536000; SameSite=Strict; HttpOnly`,
              );
            }
          };

          try {
            let stat = await fs.stat(safePath);
            if (stat.isDirectory()) {
              safePath = path.join(safePath, 'index.html');
              stat = await fs.stat(safePath);
            }

            const ext = path.extname(safePath).toLowerCase();
            const contentType = MIME_TYPES[ext] || 'application/octet-stream';

            if (safePath.endsWith('index.html')) {
              setPairingCookieIfPresent();
              let html = await fs.readFile(safePath, 'utf8');
              // Inject webRpgraphBridge before other scripts so window.rpgraph is defined
              if (!html.includes('/webRpgraphBridge.js')) {
                html = html.replace(
                  /<head>/i,
                  '<head>\n    <script src="/webRpgraphBridge.js"></script>',
                );
              }
              // index.html names the bundle by content hash, and every build
              // changes that name. A cached copy asks for a file the next build
              // deleted, which is a blank screen on a phone until someone knows
              // to force-reload, so this page is never cached.
              res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store',
              });
              res.end(html);
              return;
            }

            const fileData = await fs.readFile(safePath);
            res.writeHead(200, {
              'Content-Type': contentType,
              'Content-Length': fileData.length,
              'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
            });
            res.end(fileData);
          } catch {
            // If HTML request, fall back to index.html for SPA client-side routing
            if (req.headers.accept?.includes('text/html')) {
              try {
                setPairingCookieIfPresent();
                const indexPath = path.join(distDir, 'index.html');
                let html = await fs.readFile(indexPath, 'utf8');
                if (!html.includes('/webRpgraphBridge.js')) {
                  html = html.replace(
                    /<head>/i,
                    '<head>\n    <script src="/webRpgraphBridge.js"></script>',
                  );
                }
                res.writeHead(200, {
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'no-store',
                });
                res.end(html);
                return;
              } catch { /* fall through to the 404 below */ }
            }

            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('File not found');
          }
        } catch (unexpectedErr) {
          // Top-level request guard (P0-3): never allow an unexpected throw to crash the process
          console.error('[RPGraph WebServer] Unhandled request error:', unexpectedErr);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'text/plain' });
          }
          try {
            res.end('Internal server error');
          } catch { /* the response is already broken */ }
        }
      });

      server.on('connection', (socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
      });

      server.on('error', (err) => {
        running = false;
        console.error('[RPGraph WebServer] Error:', err);
        reject(err);
      });

      server.listen(activePort, targetHost, () => {
        running = true;
        // Periodic SSE heartbeat every 20s to detect dead sockets and keep proxies alive (P2-4)
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          for (const entry of sseClients) {
            try {
              entry.res.write(': heartbeat\n\n');
            } catch {
              sseClients.delete(entry);
            }
          }
        }, 20000);
        if (typeof heartbeatTimer.unref === 'function') {
          heartbeatTimer.unref();
        }
        const ips = getLocalIpAddresses();
        console.log(
          `[RPGraph WebServer] Online! Listening on http://${targetHost}:${activePort} (Phone access: http://${ips[0] || '127.0.0.1'}:${activePort})`,
        );
        resolve(getStatus());
      });
    });
  }

  // Auto-start if configured
  if (config.autoStart) {
    start().catch((err) => {
      console.warn('[RPGraph WebServer] Auto-start failed:', err);
    });
  }

  return {
    start,
    stop,
    getStatus,
    saveConfig,
    broadcastSse,
    sendSseToClient,
  };
}

module.exports = {
  createWebServer,
  isTailscaleIp,
};
