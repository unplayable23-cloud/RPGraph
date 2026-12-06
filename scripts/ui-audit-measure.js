const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const distDir = path.join(__dirname, '..', 'dist');
const bridgeFile = path.join(__dirname, '..', 'electron', 'webRpgraphBridge.js');
const filesDir = 'C:\\Users\\Rendika\\AppData\\Roaming\\RPgraph Studio\\files';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

function readSafeJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, 'http://localhost:3042');
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('data: {}\n\n');
    return;
  }

  if (pathname === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ running: true, port: 3042 }));
    return;
  }

  if (pathname === '/api/ipc' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const { channel, args } = JSON.parse(body || '{}');
      let result = null;
      if (channel === 'file:list') {
        result = [
          {
            fileName: 'default_normal_v43_memory_lorebook.json',
            name: 'default_normal_v43_memory_lorebook',
            type: 'workflow',
            compatible: true,
            protection: 'plain',
            updatedAt: new Date().toISOString(),
            description: 'Single-pass workflow for capable API models with normal roleplay output, memory & lorebook integration.',
          },
          {
            fileName: 'Saturday_Night_Plans_v1.2.json',
            name: 'Saturday Night Plans',
            type: 'storybook',
            compatible: true,
            protection: 'plain',
            updatedAt: new Date().toISOString(),
            description: 'High school slice of life with Helga, Chloe, and Joel.',
          },
        ];
      } else if (channel === 'file:load') {
        const reqObj = args?.[0] || {};
        const fileName = reqObj.fileName || 'Saturday_Night_Plans_v1.2.json';
        const targetPath = path.join(filesDir, fileName);
        if (fs.existsSync(targetPath)) {
          const content = readSafeJson(targetPath);
          result = {
            fileName,
            name: fileName.replace(/\.json$/i, ''),
            filePath: targetPath,
            type: fileName.includes('workflow') || fileName.includes('normal') ? 'workflow' : 'storybook',
            protection: 'plain',
            value: content,
          };
        }
      } else if (channel === 'file:try-load') {
        const reqObj = args?.[0] || {};
        const fileName = reqObj.fileName || '';
        const targetPath = path.join(filesDir, fileName);
        if (fs.existsSync(targetPath)) {
          const content = readSafeJson(targetPath);
          result = {
            fileName,
            name: fileName.replace(/\.json$/i, ''),
            filePath: targetPath,
            type: fileName.includes('workflow') || fileName.includes('normal') ? 'workflow' : 'storybook',
            protection: 'plain',
            value: content,
          };
        }
      } else if (channel === 'accounts:list') {
        result = [];
      } else if (channel === 'accounts:local') {
        result = true;
      } else if (channel === 'settings:load') {
        result = {
          filePath: '',
          settings: null,
          apiKeyEncryptionAvailable: true,
          apiKeyDecryptionUnavailable: false,
        };
      } else if (channel === 'settings:save') {
        result = {
          filePath: '',
          apiKeyEncryptionAvailable: true,
        };
      } else if (channel === 'start-dialog:load-state') {
        result = {
          workflowFileName: 'default_normal_v43_memory_lorebook.json',
          targetFileName: 'Saturday_Night_Plans_v1.2.json',
        };
      } else if (channel === 'webserver:status') {
        result = { running: true, port: 3042, host: '0.0.0.0', url: 'http://localhost:3042' };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ result }));
    });
    return;
  }

  if (pathname === '/webRpgraphBridge.js') {
    const bridge = fs.readFileSync(bridgeFile, 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    res.end(bridge);
    return;
  }

  let filePath = pathname === '/' ? path.join(distDir, 'index.html') : path.join(distDir, pathname);
  if (!fs.existsSync(filePath)) {
    filePath = path.join(distDir, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  if (filePath.endsWith('index.html')) {
    let html = fs.readFileSync(filePath, 'utf8');
    if (!html.includes('/webRpgraphBridge.js')) {
      html = html.replace('<head>', '<head>\n    <script src="/webRpgraphBridge.js"></script>');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  const data = fs.readFileSync(filePath);
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(data);
});

async function measurePage(page) {
  return await page.evaluate(() => {
    const docEl = document.documentElement;
    const body = document.body;
    const innerW = window.innerWidth;
    const innerH = window.innerHeight;

    const overflowingElements = [];
    document.querySelectorAll('*').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.right > innerW + 1 && el.offsetParent !== null) {
        overflowingElements.push({
          tag: el.tagName,
          className: el.className,
          id: el.id,
          right: Math.round(rect.right),
          overflowPx: Math.round(rect.right - innerW),
        });
      }
    });

    const getBox = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
    };

    return {
      scrollWidth: docEl.scrollWidth,
      innerWidth: innerW,
      noHorizontalOverflow: docEl.scrollWidth <= innerW,
      bodyHeight: body.scrollHeight,
      innerHeight: innerH,
      rootBox: getBox('#root'),
      sidebarBox: getBox('.big-screen-sidebar'),
      chatBox: getBox('.chat-panel'),
      railBox: getBox('.big-screen-rail'),
      modalBox: getBox('[role=\"dialog\"]') || getBox('.deep-dialog'),
      overflowingElements: overflowingElements.slice(0, 10),
    };
  });
}

const targetDirName = process.argv[2] || 'before';

server.listen(3042, '0.0.0.0', async () => {
  console.log(`Audit Test Server running at http://localhost:3042 (Target: ${targetDirName})`);
  const chromePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const outDir = path.join(__dirname, '..', 'ui-audit', targetDirName);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const auditLog = [];

  try {
    const browser = await chromium.launch({ executablePath: chromePath, headless: true });

    const viewports = [
      { name: 'iphone_14', width: 390, height: 844, dpr: 3, mobile: true },
      { name: 'iphone_promax', width: 430, height: 932, dpr: 3, mobile: true },
      { name: 'iphone_landscape', width: 844, height: 390, dpr: 3, mobile: true },
      { name: 'desktop_1440', width: 1440, height: 900, dpr: 1, mobile: false },
    ];

    for (const vp of viewports) {
      console.log(`\n========================================`);
      console.log(`Testing Viewport: ${vp.name} (${vp.width}x${vp.height})`);
      console.log(`========================================`);

      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.dpr,
        isMobile: vp.mobile,
        hasTouch: vp.mobile,
      });

      const page = await ctx.newPage();
      page.on('console', msg => console.log(`[${vp.name}] CONSOLE:`, msg.text()));
      page.on('pageerror', err => console.log(`[${vp.name}] ERROR STACK:\n`, err.stack));
      await page.goto('http://localhost:3042');
      await page.waitForSelector('#root');
      await page.waitForSelector('#startup-splash', { state: 'hidden', timeout: 10000 });
      await page.waitForTimeout(600);

      // 1. Start Modal
      const startDialog = await page.$('.start-dialog');
      if (startDialog) {
        const m1 = await measurePage(page);
        console.log(`[${vp.name}] Start Modal - scrollWidth <= innerWidth: ${m1.noHorizontalOverflow} (${m1.scrollWidth}/${m1.innerWidth})`);
        auditLog.push({ viewport: vp.name, screen: 'start_modal', metrics: m1 });
        await page.screenshot({ path: path.join(outDir, `${vp.name}_01_start_modal.png`) });

        // Try selecting a storybook and starting RP, or close
        const storybookRow = await page.$('.start-dialog-targets .saved-chat-row');
        if (storybookRow) {
          await page.evaluate((el) => el.click(), storybookRow);
          await page.waitForTimeout(300);
        }

        const startRpBtn = await page.$('.start-dialog-actions button:last-child');
        const closeBtn = await page.$('.start-dialog .close-button');
        if (closeBtn) {
          await page.evaluate((el) => el.click(), closeBtn);
        } else if (startRpBtn) {
          await page.evaluate((el) => el.click(), startRpBtn);
        }
        await page.waitForTimeout(600);
      }

      // 2. Main RP View
      const m2 = await measurePage(page);
      console.log(`[${vp.name}] Main RP View - scrollWidth <= innerWidth: ${m2.noHorizontalOverflow} (${m2.scrollWidth}/${m2.innerWidth})`);
      auditLog.push({ viewport: vp.name, screen: 'main_rp', metrics: m2 });
      await page.screenshot({ path: path.join(outDir, `${vp.name}_02_main_rp.png`) });

      // 3. Hamburger Drawer (on mobile) or Sidebar
      if (vp.mobile) {
        const menuToggle = await page.$('.mobile-menu-toggle');
        if (menuToggle) {
          await menuToggle.click();
          await page.waitForTimeout(400);
          const m3 = await measurePage(page);
          console.log(`[${vp.name}] Hamburger Drawer - scrollWidth <= innerWidth: ${m3.noHorizontalOverflow}`);
          auditLog.push({ viewport: vp.name, screen: 'hamburger_drawer', metrics: m3 });
          await page.screenshot({ path: path.join(outDir, `${vp.name}_03_hamburger_drawer.png`) });

          // Click Options from drawer
          const optionsBtn = await page.$('.big-screen-menu .connection-button:nth-child(2)');
          if (optionsBtn) {
            await optionsBtn.click();
            await page.waitForTimeout(500);
            const mOpt = await measurePage(page);
            console.log(`[${vp.name}] Options Dialog - scrollWidth <= innerWidth: ${mOpt.noHorizontalOverflow}`);
            auditLog.push({ viewport: vp.name, screen: 'options_modal', metrics: mOpt });
            await page.screenshot({ path: path.join(outDir, `${vp.name}_04_options_modal.png`) });

            const closeOpt = await page.$('.options-dialog .close-button, .deep-dialog .close-button');
            if (closeOpt) await page.evaluate((el) => el.click(), closeOpt);
            await page.waitForTimeout(400);
          }

          // Close drawer if still open
          const backdrop = await page.$('.mobile-sidebar-backdrop');
          if (backdrop) await page.mouse.click(vp.width - 20, 200);
          await page.waitForTimeout(400);
        }
      }

      // 4. Phone Tab View
      const phoneTabBtn = await page.$('.big-screen-rail-button:nth-child(2), .chat-panel-tabs button:nth-child(2)');
      if (phoneTabBtn) {
        await page.evaluate((el) => el.click(), phoneTabBtn);
        await page.waitForTimeout(600);
        const mPhone = await measurePage(page);
        console.log(`[${vp.name}] Phone View - scrollWidth <= innerWidth: ${mPhone.noHorizontalOverflow}`);
        auditLog.push({ viewport: vp.name, screen: 'phone_view', metrics: mPhone });
        await page.screenshot({ path: path.join(outDir, `${vp.name}_05_phone_view.png`) });
      }

      await ctx.close();
    }

    await browser.close();
    server.close();

    fs.writeFileSync(path.join(outDir, 'audit_report.json'), JSON.stringify(auditLog, null, 2), 'utf8');
    console.log(`\nAudit completed! Report saved to ${path.join(outDir, 'audit_report.json')}`);
  } catch (err) {
    console.error('Audit failed with error:', err);
    server.close();
    process.exit(1);
  }
});
