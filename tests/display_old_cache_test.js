/* Kitchen Display: a device that still has an OLD offline copy of Hivora (from before the display existed).
   Reproduces the 8 Dec bug (old copy showed the app's main page at /app/display/) and checks the /display/ launcher fixes it.
   Needs an old release checked out: OLD_ROOT=/path/to/old/checkout node tests/display_old_cache_test.js
   (git worktree add /tmp/oldrel d94086a). Skipped when OLD_ROOT is not set. */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const NEW_ROOT = path.resolve(__dirname, '..'); const OLD_ROOT = process.env.OLD_ROOT;
if (!OLD_ROOT) { console.log('SKIP (set OLD_ROOT to an old release checkout)\n\n0/0 passed'); process.exit(0); }
let root = OLD_ROOT;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (!p.startsWith('/orvane/')) { res.writeHead(404); return res.end(); }
  p = p.slice('/orvane'.length); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404, { 'Content-Type': 'text/html' }); return res.end('<h1>404</h1>'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/orvane/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|open-meteo/, (r) => r.abort());
  const page = await ctx.newPage();
  // 1. the old release installs its offline copy
  await page.goto(base + 'app/'); await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => {});
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForTimeout(2000); }
  ok('old release: its offline copy is installed and in charge', await page.evaluate(() => !!navigator.serviceWorker.controller));
  // 2. the new release goes live on the server
  root = NEW_ROOT;
  await page.goto(base + 'app/display/'); await page.waitForTimeout(1200);
  const bugTitle = await page.title();
  ok('bug reproduced: the old copy shows the app page at /app/display/', !/Kitchen Display/.test(bugTitle), bugTitle);
  // 3. the launcher fixes it
  await page.goto(base + 'display/?theme=night');
  await page.waitForURL(/\/app\/display\//, { timeout: 20000 }).catch(() => {});
  await page.waitForSelector('.kd-card--chores', { timeout: 15000 }).catch(() => {});
  ok('launcher /display/ ends on the real kitchen display', (await page.title()) === 'Hivora Kitchen Display' && !!(await page.$('.kd-card--chores')), `${await page.title()} @ ${page.url()}`);
  ok('…and keeps the ?theme from the address', (await page.evaluate(() => document.documentElement.dataset.kd)) === 'night');
  // 4. from now on the display address works directly, and offline
  await page.goto(base + 'app/display/'); await page.waitForTimeout(1500);
  ok('afterwards /app/display/ opens the display directly', (await page.title()) === 'Hivora Kitchen Display' && !!(await page.$('.kd-card--chores')));
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
  await ctx.setOffline(true); await page.reload().catch(() => {}); await page.waitForTimeout(1200);
  ok('…and offline', (await page.title()) === 'Hivora Kitchen Display' && !!(await page.$('.kd-card--chores')));
  await ctx.setOffline(false);
  // 5. the main app still opens normally
  await page.goto(base + 'app/'); await page.waitForTimeout(1500);
  ok('the main app still opens normally', /Your Life, Better Organised/.test(await page.title()) && !!(await page.$('link[href="styles.css"]')));
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
