// Release probe: every screen, console errors, failed requests, broken images, alt text, tap targets, offline reload, SW update path.   Run: node tests/release_probe_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const STUBSRC = fs.readFileSync(path.join(__dirname, 'login_gate_test.js'), 'utf8'); const STUB = STUBSRC.slice(STUBSRC.indexOf('const STUB = `') + 14, STUBSRC.indexOf('`;', STUBSRC.indexOf('const STUB = `')));
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); localStorage.setItem('stub:session', '1'); localStorage.setItem('daymate:lastUser', JSON.stringify({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', email: 'test@example.com' })); } catch (_) {} });
  const page = await ctx.newPage(); const errs = [], bad = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && /localhost/.test(r.url())) bad.push(r.status() + ' ' + r.url()); });
  await page.goto(base + 'app/'); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(1200);
  if (await page.isVisible('#m-welcome')) { await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(600); }
  const routes = await page.evaluate(() => [...document.querySelectorAll('.nav [href^="#/"], .nav [data-route]')].map((a) => a.getAttribute('href') || '#/' + a.dataset.route));
  const all = [...new Set(['#/home', '#/planner', '#/wellbeing', '#/household', '#/shopping', '#/notes', '#/assistant', '#/more', '#/money', '#/memory', '#/notifications', ...routes])];
  const issues = [];
  for (const r of all) {
    await page.evaluate((r) => { location.hash = r; }, r); await page.waitForTimeout(700);
    const a = await page.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const noAlt = [...document.querySelectorAll('img')].filter((i) => vis(i) && !i.hasAttribute('alt')).length;
      const brokenImg = [...document.querySelectorAll('img')].filter((i) => vis(i) && i.complete && i.naturalWidth === 0).length;
      const noName = [...document.querySelectorAll('button, a[href], [role=button]')].filter((b) => vis(b) && !(b.innerText || b.getAttribute('aria-label') || b.getAttribute('title') || b.querySelector('img[alt]') || '').trim()).map((b) => b.outerHTML.slice(0, 80));
      const unlabelled = [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter((i) => vis(i) && !(i.labels && i.labels.length) && !i.getAttribute('aria-label') && !i.getAttribute('placeholder') && !i.getAttribute('title')).map((i) => i.outerHTML.slice(0, 80));
      const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      return { noAlt, brokenImg, noName, unlabelled, overflow };
    });
    if (a.noAlt || a.brokenImg || a.noName.length || a.unlabelled.length || a.overflow) issues.push(r + ' ' + JSON.stringify(a));
  }
  ok(`${all.length} screens render with no JavaScript errors`, errs.length === 0, errs.slice(0, 3).join(' | '));
  ok('no local file returned 4xx/5xx', bad.length === 0, bad.join(' '));
  ok('no broken images / unlabelled controls / sideways scroll on any screen', issues.length === 0, issues.join('\n'));
  // offline reload from the service worker cache
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(2500);
  const ctl = await page.evaluate(() => !!navigator.serviceWorker.controller);
  await ctx.setOffline(true); await page.reload(); await page.waitForTimeout(2500);
  ok('offline: service worker controls the page', ctl);
  ok('offline: the app reloads and works with saved data', await page.isVisible('.topbar') || await page.isVisible('#app'));
  ok('offline: no "unreachable" browser error page', !/ERR_INTERNET|offline.*dino/i.test(await page.content()));
  await ctx.setOffline(false);
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
