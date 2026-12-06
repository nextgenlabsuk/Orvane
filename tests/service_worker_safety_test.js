// Browser tests: the service worker can never leave an installed app running a mixture of old and new files.
// Run: node tests/service_worker_safety_test.js   (or npm test)
//
// A tiny server plays the part of the website and can "publish" different releases:
//   - a normal new version
//   - a release with one file missing (404)
//   - a half-published release: new service worker, old app.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const REAL = (fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8').match(/const VERSION = 'v([^']+)'/) || [])[1];

// What the "website" currently serves. build = the version stamped into the service worker and app.js.
let release = { build: REAL, appBuild: null, missing: [] };
const hits = {}; // path -> number of requests that reached the server
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  hits[p] = (hits[p] || 0) + 1;
  const rel = p.endsWith('/') ? p + 'index.html' : p;
  if (release.missing.includes(rel)) { res.writeHead(404); return res.end('gone'); }
  const f = path.join(ROOT, /^\/(privacy|terms)\.html$/.test(rel) ? '..' + rel : rel);
  if (!f.startsWith(path.resolve(ROOT, '..')) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  let body = fs.readFileSync(f);
  if (rel === '/js/config.js') body = Buffer.from(body.toString().replace('requireLogin: true', 'requireLogin: false'));
  if (rel === '/service-worker.js') body = Buffer.from(body.toString().replace(/const VERSION = '[^']+'/, `const VERSION = 'v${release.build}'`));
  if (rel === '/app.js') {
    // app.js reports its own version; appBuild lets a test serve an OLD app.js next to a NEW service worker.
    const stamp = release.appBuild || release.build;
    body = Buffer.from(body.toString().replace(/\bversion: '[^']+'/, `version: '${stamp}'`) + `\n;window.__BUILD='${stamp}';`);
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
  res.end(body);
});

const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (_) { /* page may be reloading */ } await sleep(150); } return false; }

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/supabase\.co|googletagmanager|google-analytics|jsdelivr/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const stateOnce = () => page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return { waiting: !!(reg && reg.waiting), installing: !!(reg && reg.installing), caches: (await caches.keys()).sort(), build: window.__BUILD, version: window.DAYMATE && window.DAYMATE.APP && window.DAYMATE.APP.version };
  });
  // the page reloads itself after an update, which can interrupt a read: wait and try again
  const state = async () => { for (let i = 0; i < 20; i++) { try { await page.waitForFunction(() => window.DAYMATE, null, { timeout: 5000 }); return await stateOnce(); } catch (_) { await sleep(250); } } return stateOnce(); };
  // wait for an install attempt to finish (it can take a while on a busy machine) instead of guessing a delay
  // an extra update check can start on its own (for example when the page reloads); wait until the server has been quiet before changing what it serves
  const traffic = () => (hits['/service-worker.js'] || 0) + (hits['/app.js'] || 0) + (hits['/js/planner.js'] || 0);
  const idle = async () => { let last = -1; let still = 0; for (let i = 0; i < 100 && still < 8; i++) { await sleep(200); const t = traffic(); const busy = (await state()).installing; still = t === last && !busy ? still + 1 : 0; last = t; } };
  const settled = async () => { await until(async () => (await state()).installing, 3000); await until(async () => !(await state()).installing, 30000); await idle(); };
  const checkForUpdate = () => page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); try { await reg.update(); } catch (_) {} });
  const cachedAppBuild = (cacheName) => page.evaluate(async (n) => { const c = await caches.open(n); const r = await c.match('./app.js'); return r ? ((await r.text()).match(/__BUILD='([^']+)'/) || [])[1] : null; }, cacheName);

  // ---- 1. first install -------------------------------------------------------------------------------------------
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(400);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), null, { timeout: 8000 });
  await page.reload(); await page.waitForFunction(() => window.DAYMATE && navigator.serviceWorker.controller);
  const A = `daymate-app-v${REAL}`;
  let s = await state();
  ok('first install: this version has its own cache', s.caches.includes(A), s.caches.join(','));
  const shellCount = (fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8').match(/const APP_SHELL = \[([\s\S]*?)\n\];/)[1].match(/'[^']+'/g) || []).length;
  ok('first install: every shell file is in that cache', await page.evaluate(async (n) => (await (await caches.open(n)).keys()).length, A) === shellCount, String(shellCount));
  ok('the page is running the version just installed', s.build === REAL && s.version === REAL, `${s.build}/${s.version}`);

  // ---- 2. pages come from the cache, not the network ---------------------------------------------------------------
  const before = (hits['/'] || 0) + (hits['/index.html'] || 0);
  await page.reload(); await page.waitForFunction(() => window.DAYMATE);
  ok('reloading does not fetch the page from the network (cache-first)', (hits['/'] || 0) + (hits['/index.html'] || 0) === before, `${before} -> ${(hits['/'] || 0) + (hits['/index.html'] || 0)}`);
  await ctx.setOffline(true); await page.reload(); await page.waitForFunction(() => window.DAYMATE, null, { timeout: 8000 });
  ok('works offline from the installed version', (await state()).build === REAL);
  await ctx.setOffline(false);

  // ---- 3. a new version is published: it downloads but does NOT take over yet ------------------------------------
  const B = '9.9.9'; release = { build: B, appBuild: null, missing: [] };
  await checkForUpdate();
  ok('new version downloads into its own cache and waits', await until(async () => { const x = await state(); return x.waiting && x.caches.includes(`daymate-app-v${B}`); }));
  ok('the new version cache holds the new app.js', (await cachedAppBuild(`daymate-app-v${B}`)) === B);
  const served = await page.evaluate(async () => { const t = await (await fetch('app.js')).text(); const m = await (await fetch('js/main.js')).text(); return { app: (t.match(/__BUILD='([^']+)'/) || [])[1], mainLen: m.length }; });
  ok('while the update waits, the running page still gets the OLD app.js (not the one on the server)', served.app === REAL, String(served.app));
  ok('the running version\'s cache was not rewritten behind its back', (await cachedAppBuild(A)) === REAL, String(await cachedAppBuild(A)));

  // ---- 4. next open: the waiting update is applied as one clean switch --------------------------------------------
  await page.reload();
  ok('after reopening, the page is entirely the NEW version (never half and half)', await until(async () => { const x = await state(); return x.build === B && x.version === B && x.caches.includes(`daymate-app-v${B}`) && !x.caches.includes(A); }), JSON.stringify(await state()));

  // ---- 5. a release with a missing file must not install --------------------------------------------------------
  const C = '9.9.10'; release = { build: C, appBuild: null, missing: ['/js/planner.js'] };
  await checkForUpdate(); await settled();
  s = await state();
  ok('missing file: the broken release does not install', !s.waiting && !s.installing && !s.caches.includes(`daymate-app-v${C}`), JSON.stringify(s));
  ok('missing file: the working version is still in charge', s.build === B, String(s.build));
  await ctx.setOffline(true); await page.reload(); await page.waitForFunction(() => window.DAYMATE, null, { timeout: 8000 });
  ok('missing file: the app still works offline afterwards', (await state()).build === B);
  await ctx.setOffline(false); await idle();

  // ---- 6. a half-published release (new worker, old app.js) must not install ------------------------------------
  const D = '9.9.11'; release = { build: D, appBuild: B, missing: [] };
  await checkForUpdate(); await settled();
  s = await state();
  ok('half-published release: not installed, no cache left behind', !s.waiting && !s.installing && !s.caches.includes(`daymate-app-v${D}`), JSON.stringify(s));
  ok('half-published release: the working version is still in charge', s.build === B);

  // ---- 7. once the release is complete the next check succeeds ---------------------------------------------------
  release = { build: D, appBuild: null, missing: [] };
  await checkForUpdate();
  ok('the next check installs the completed release', await until(async () => { const x = await state(); return x.waiting && x.caches.includes(`daymate-app-v${D}`); }));
  ok('no page errors', errors.length === 0, errors.join('|'));

  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
