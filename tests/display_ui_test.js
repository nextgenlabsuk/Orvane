/* Kitchen Display (Stage 2): /app/display/ renders, fits every screen size, ticks chores, Day/Night, full-screen button.
   Run: node tests/display_ui_test.js   Screenshots: SHOTS=/tmp/kd node tests/display_ui_test.js */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/display/`;
  const browser = await chromium.launch();
  const open = async (w, h, q = '', extra = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...extra }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base + q + (q.includes('?') ? '&' : '?') + 'sample'); await page.waitForSelector('.kd-card--chores'); await page.waitForTimeout(250);
    return { ctx, page, errors };
  };
  // nothing spills out of its card or off the screen
  const fit = (page) => page.evaluate(() => {
    const vw = innerWidth, vh = document.documentElement.scrollHeight > innerHeight + 2 ? Infinity : innerHeight; const bad = [];
    document.querySelectorAll('.kd-card').forEach((c) => { if (c.scrollHeight > c.clientHeight + 2) bad.push(c.className + ' overflows by ' + (c.scrollHeight - c.clientHeight)); const r = c.getBoundingClientRect(); if (r.right > vw + 1 || r.bottom > vh + 1) bad.push(c.className + ' off screen'); });
    return { bad, scrolls: document.documentElement.scrollHeight > innerHeight + 2, root: parseFloat(getComputedStyle(document.documentElement).fontSize), cols: getComputedStyle(document.querySelector('.kd-grid')).gridTemplateColumns.split(' ').length };
  });
  for (const [w, h, label, wantCols, mayScroll] of [[1280, 800, 'tablet 1280×800', 3, false], [1024, 768, 'iPad 1024×768', 3, false], [1366, 768, 'laptop 1366×768', 3, false], [1920, 1080, 'TV 1920×1080', 3, false], [2560, 1440, 'big monitor 2560×1440', 3, false], [800, 1280, 'tablet upright 800×1280', 2, true], [768, 600, 'small window 768×600', 2, true]]) {
    for (const theme of ['day', 'night']) {
      const { ctx, page, errors } = await open(w, h, `?theme=${theme}&at=07:42`);
      const f = await fit(page);
      ok(`${label} ${theme}: ${wantCols} columns, nothing cut off${mayScroll ? '' : ', no scrolling'}`, f.cols === wantCols && !f.bad.length && (mayScroll || !f.scrolls), JSON.stringify(f));
      if (theme === 'day') ok(`${label}: no errors`, !errors.length, errors.join(' | '));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${w}x${h}-${theme}.png`), fullPage: true });
      await ctx.close();
    }
  }
  { const { ctx, page } = await open(1280, 800, '?theme=night&at=07:42');
    ok('morning: breakfast is the big tile', /now\s*·\s*breakfast/i.test(await page.innerText('.kd-meal.is-focus')));
    ok('meals: breakfast big in the morning, then lunch and dinner, with tomorrow’s dinner', /Porridge/.test(await page.innerText('.kd-meal.is-focus')) && (await page.$$('.kd-meal')).length === 3 && /Tomorrow\s*Fish pie/i.test(await page.innerText('.kd-card--meals')) && !/coming soon/i.test(await page.innerText('.kd-card--meals h2')));
    ok('clock shows 7:42 am', (await page.innerText('#kdClock')).replace(/\s+/g, ' ').trim() === '7:42 am');
    ok('bin card: bin day tomorrow', /Bin day tomorrow/.test(await page.innerText('.kd-bin')));
    ok('3 coming up, shopping shows 5 to get, Little Helpers star charts', (await page.$$('.kd-up li')).length === 3 && /5 to get/.test(await page.innerText('.kd-card--shop h2')) && (await page.$$('.kd-lh')).length === 2 && !/coming soon/i.test(await page.innerText('.kd-card--kids')));
    ok('Night look applied', (await page.evaluate(() => document.documentElement.dataset.kd)) === 'night');
    // tap to tick
    const before = await page.innerText('.kd-card--chores h2');
    await page.click('[data-chore="c3"]'); await page.waitForTimeout(100);
    ok('tap ticks a chore (aria-pressed, struck through, count goes down)', (await page.getAttribute('[data-chore="c3"]', 'aria-pressed')) === 'true' && /2 left/.test(await page.innerText('.kd-card--chores h2')), before);
    await page.click('[data-chore="c3"]'); await page.waitForTimeout(100);
    ok('tap again unticks it', (await page.getAttribute('[data-chore="c3"]', 'aria-pressed')) === 'false');
    ok('chore buttons are at least 44px tall', await page.evaluate(() => [...document.querySelectorAll('.kd-chore')].every((b) => b.getBoundingClientRect().height >= 44)));
    ok('no app navigation on the display (no orb, sidebar, settings links)', await page.evaluate(() => !document.querySelector('#orb, #nav, a[href*="#/more"], a[href*="#/money"]')));
    ok('Go full screen button shown in a normal browser tab', await page.isVisible('#kdFull') && /Go full screen/.test(await page.innerText('#kdFull')));
    await ctx.close(); }
  { const { ctx, page } = await open(1280, 800, '?theme=day&at=17:18');
    ok('from 4pm: dinner is the big tile, "Tonight"', /tonight\s*·\s*dinner/i.test(await page.innerText('.kd-meal.is-focus')));
    ok('evening bin card: "Bins out tonight"', /Bins out tonight/.test(await page.innerText('.kd-bin')));
    ok('Day look applied', (await page.evaluate(() => document.documentElement.dataset.kd)) === 'day');
    await ctx.close(); }
  { const { ctx, page } = await open(1280, 800, '?at=12:30', { colorScheme: 'light' });
    ok('no ?theme: follows the system (light → Day); lunch at 12:30', (await page.evaluate(() => document.documentElement.dataset.kd)) === 'day' && /lunch/i.test(await page.innerText('.kd-meal.is-focus')));
    await ctx.close(); }
  { // offline: once loaded, the display opens again with the Wi-Fi off (served by the app's service worker)
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await ctx.newPage();
    await page.goto(base + '?theme=night&sample'); await page.waitForSelector('.kd-card--chores');
    await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
    const controlled = await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
    await ctx.setOffline(true); await page.reload().catch(() => {}); await page.waitForTimeout(800);
    ok('offline: the display still opens (served from the offline cache)', controlled && !!(await page.$('.kd-card--chores')) && (await page.title()) === 'Hivora Kitchen Display', `controlled=${controlled}`);
    await ctx.close(); }
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
