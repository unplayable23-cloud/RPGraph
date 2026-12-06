// UI bug scan: console errors, clipped text, small touch targets, unlabelled
// controls, covered buttons, duplicate ids, missing alt, zoom-prone inputs.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const distDir = path.join(__dirname, '..', 'dist');
const outDir = path.join(__dirname, '..', 'ui-audit', 'bugs');
const PORT = 3043;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.webp': 'image/webp',
};

const server = http.createServer(async (req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write('data: {}\n\n');
    return;
  }
  let file = pathname === '/' ? '/index.html' : pathname;
  let full = path.normalize(path.join(distDir, file));
  if (!full.startsWith(distDir)) { res.writeHead(403); res.end(); return; }
  try {
    const data = await fs.promises.readFile(full);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  } catch {
    try {
      const html = await fs.promises.readFile(path.join(distDir, 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch { res.writeHead(404); res.end('nope'); }
  }
});

// Minimal window.rpgraph shim. Unknown methods resolve to null.
const STUB = `
(() => {
  if (window.rpgraph) return;
  window.__RPGRAPH_WEB_MODE__ = true;
  const markWeb = () => document.documentElement && document.documentElement.classList.add('rpgraph-web-mode');
  if (document.documentElement) markWeb();
  else document.addEventListener('DOMContentLoaded', markWeb, { once: true });
  const files = [
    { fileName: 'default_normal_v43_memory_lorebook.json', name: 'default_normal_v43_memory_lorebook', type: 'workflow', compatible: true, protection: 'plain', updatedAt: new Date().toISOString(), description: 'Single-pass workflow for capable API models with normal roleplay output, memory & lorebook integration.' },
    { fileName: 'Saturday_Night_Plans_v1.2.json', name: 'Saturday Night Plans', type: 'storybook', compatible: true, protection: 'plain', updatedAt: new Date().toISOString(), description: 'High school slice of life with Helga, Chloe, and Joel.' }
  ];
  const impl = {
    isDesktopApp: false, isWebMode: true,
    accounts: { list: async () => [], useLocal: async () => true, prepare: async () => null, getFilenamePrivacy: async () => true },
    settings: {},
    loadSettings: async () => ({ filePath: '', settings: null, apiKeyEncryptionAvailable: true, apiKeyDecryptionUnavailable: false }),
    saveSettings: async () => ({ filePath: '', apiKeyEncryptionAvailable: true }),
    listFiles: async () => files,
    listCharacterFiles: async () => [],
    loadStartDialogState: async () => ({ workflowFileName: 'default_normal_v43_memory_lorebook.json', storybookFileName: 'Saturday_Night_Plans_v1.2.json' }),
    saveStartTarget: async () => true,
    tryLoadFile: async () => null,
    loadFile: async () => null,
    getNpcLibrary: async () => ({ entries: [], diagnostics: [], sources: [] }),
    reloadNpcLibrary: async () => ({ entries: [], diagnostics: [], sources: [] }),
    getResourceStats: async () => null,
    webServer: { getStatus: async () => ({ running: true, port: 3043, ips: ['127.0.0.1'] }), start: async () => null, stop: async () => null, saveConfig: async () => null },
    onPanelNavigate: () => () => {},
    onWindowCleanupBeforeClose: () => () => {},
    onNpcLibraryChanged: () => () => {},
    finishWindowCloseCleanup: async () => {},
    setZoomFactor: () => {},
    getWorkspaceProtection: async () => null,
    reloadWorkflow: async () => null,
    restoreDefaultFiles: async () => null,
    listCompatibleModels: async () => [],
    chatCompletion: async () => ({ text: '', stats: {} }),
    streamChatCompletion: async () => ({ text: '', stats: {} })
  };
  window.rpgraph = new Proxy(impl, { get(t, p) { if (p in t) return t[p]; if (String(p).startsWith('on')) return () => {}; return async () => null; } });
})();
`;

const SCAN = () => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
  };
  const pointerBlocked = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (getComputedStyle(n).pointerEvents === 'none') return true;
    }
    return false;
  };
  const label = (el) => (el.className && typeof el.className === 'string' ? el.className.split(' ')[0] : '');

  const side = document.querySelector('.big-screen-sidebar');
  const sideOpen = side && side.getBoundingClientRect().right > 5;
  const ignoreEl = (el) => Boolean(el.closest('[inert]')) || (!sideOpen && Boolean(side && side.contains(el)));

  const clipped = [];
  const containerClipped = [];
  const rightOverflow = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || ignoreEl(el)) continue;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2 && r.bottom > 0 && r.top < vh) {
      rightOverflow.push({ tag: el.tagName, cls: label(el), over: Math.round(r.right - vw), w: Math.round(r.width) });
    }
    if (el.tagName !== 'MAIN' && ['hidden', 'clip'].includes(s.overflowX) && el.scrollWidth > el.clientWidth + 2 && r.bottom > 0 && r.top < vh) {
      containerClipped.push({ tag: el.tagName, cls: label(el), hidden: Math.round(el.scrollWidth - el.clientWidth), scrollW: el.scrollWidth, clientW: el.clientWidth });
    }
    const isText = el.children.length === 0 && (el.textContent || '').trim().length > 0;
    if (!isText) continue;
    const clipsX = el.scrollWidth > el.clientWidth + 1 &&
      ['hidden', 'clip'].includes(s.overflowX) || (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1);
    if (clipsX) {
      clipped.push({ tag: el.tagName, cls: label(el), text: el.textContent.trim().slice(0, 60), scrollW: el.scrollWidth, clientW: el.clientWidth });
    }
  }

  const small = [];
  const unlabelled = [];
  const covered = [];
  let behindOverlay = 0;
  let pointerDisabled = 0;
  const interactive = document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])');
  for (const el of interactive) {
    if (!visible(el)) continue;
    if (pointerBlocked(el)) { pointerDisabled++; continue; }
    const r = el.getBoundingClientRect();
    if (r.right < 0 || r.left > vw || r.bottom < 0 || r.top > vh) continue;
    if (r.width < 44 || r.height < 44) {
      small.push({ tag: el.tagName, cls: label(el), w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40) });
    }
    const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.value || el.getAttribute('alt') || '').trim();
    if (!name) unlabelled.push({ tag: el.tagName, cls: label(el), w: Math.round(r.width), h: Math.round(r.height) });
    const cx = Math.min(Math.max(r.left + r.width / 2, 1), vw - 1);
    const cy = Math.min(Math.max(r.top + r.height / 2, 1), vh - 1);
    const hit = document.elementFromPoint(cx, cy);
    if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) {
      // A modal or drawer on top is expected; only flag element-on-element
      // collisions that are not caused by an open overlay.
      if (hit.closest('.dialog-backdrop, .mobile-sidebar-backdrop')) {
        behindOverlay++;
        continue;
      }
      covered.push({ tag: el.tagName, cls: label(el), by: label(hit) || hit.tagName, text: (el.textContent || '').trim().slice(0, 40) });
    }
  }

  const zoomRisk = [];
  for (const el of document.querySelectorAll('input, textarea, select')) {
    if (!visible(el)) continue;
    const fs2 = parseFloat(getComputedStyle(el).fontSize);
    if (fs2 < 16) zoomRisk.push({ tag: el.tagName, cls: label(el), fontSize: fs2, type: el.getAttribute('type') });
  }

  const ids = new Map();
  for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) || 0) + 1);
  const duplicateIds = [...ids].filter(([, n]) => n > 1).map(([id, n]) => ({ id, n }));

  const missingAlt = [...document.querySelectorAll('img')].filter((i) => visible(i) && !i.hasAttribute('alt')).length;
  const overflowX = document.documentElement.scrollWidth - vw;

  const de = document.documentElement;
  return {
    overflowX,
    scrollW: de.scrollWidth,
    innerW: vw,
    clipped: clipped.slice(0, 12),
    containerClipped: containerClipped.slice(0, 12),
    containerClippedCount: containerClipped.length,
    rightOverflow: rightOverflow.slice(0, 12),
    rightOverflowCount: rightOverflow.length,
    small: small.slice(0, 12),
    smallCount: small.length,
    unlabelled: unlabelled.slice(0, 10),
    covered: covered.slice(0, 10),
    behindOverlay,
    pointerDisabled,
    zoomRisk: zoomRisk.slice(0, 6),
    duplicateIds: duplicateIds.slice(0, 6),
    missingAlt,
    scrollbarGutter: vw - de.clientWidth,
  };
};

const VIEWPORTS = [
  { name: 'iphone_se', width: 375, height: 667, dpr: 2, mobile: true },
  { name: 'iphone_14', width: 390, height: 844, dpr: 3, mobile: true },
  { name: 'iphone_promax', width: 430, height: 932, dpr: 3, mobile: true },
  { name: 'iphone_landscape', width: 844, height: 390, dpr: 3, mobile: true },
  { name: 'desktop_1440', width: 1440, height: 900, dpr: 1, mobile: false },
];

(async () => {
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const report = [];

  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: vp.dpr,
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
    });
    const page = await ctx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const badResponses = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => pageErrors.push(String(e.stack || e).slice(0, 900)));
    page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url().replace(/^http:\/\/[^/]+/, '')}`); });

    await page.addInitScript(STUB);
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#root');
    await page.waitForTimeout(1500);

    const screens = {};
    const snap = async (name) => {
      screens[name] = await page.evaluate(SCAN);
      await page.screenshot({ path: path.join(outDir, `${vp.name}_${name}.png`) });
    };

    await snap('start_modal');

    const close = await page.$('.start-dialog .close-button');
    if (close) { await close.click(); await page.waitForTimeout(600); }
    await snap('main_rp');

    if (vp.mobile) {
      const toggle = await page.$('.mobile-menu-toggle');
      if (toggle) { await toggle.click(); await page.waitForTimeout(400); await snap('drawer'); }
      const optionsBtn = await page.$('.big-screen-menu .connection-button:nth-child(2)');
      if (optionsBtn) { await optionsBtn.click(); await page.waitForTimeout(600); await snap('options_modal'); }
      const closeOpt = await page.$('.deep-dialog .close-button');
      if (closeOpt) { await closeOpt.click(); await page.waitForTimeout(300); }
    }

    report.push({ viewport: vp.name, screens, consoleErrors, pageErrors, badResponses });
    console.log(`\n### ${vp.name}`);
    for (const [name, s] of Object.entries(screens)) {
      console.log(`  ${name}: overflowX=${s.overflowX} rightOver=${s.rightOverflowCount} clipped=${s.clipped.length} containerClip=${s.containerClippedCount} small=${s.smallCount} unlabelled=${s.unlabelled.length} covered=${s.covered.length} zoomRisk=${s.zoomRisk.length} dupIds=${s.duplicateIds.length} missingAlt=${s.missingAlt}`);
    }
    console.log(`  consoleErrors=${consoleErrors.length} pageErrors=${pageErrors.length} badResponses=${badResponses.length}`);
    consoleErrors.slice(0, 5).forEach((e) => console.log('   console:', e));
    pageErrors.slice(0, 5).forEach((e) => console.log('   pageerror:', e));
    badResponses.slice(0, 5).forEach((e) => console.log('   http:', e));

    await ctx.close();
  }

  fs.writeFileSync(path.join(outDir, 'scan.json'), JSON.stringify(report, null, 2));
  await browser.close();
  server.close();
  console.log(`\nSaved ${path.join(outDir, 'scan.json')}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
