// Stage 2 regression: Home must never flash, blank out or flip between first-run and normal on its own.
// (Bug: start.js passed `undefined` to classList.toggle, which then FLIPPED the class on every render.)
// Run: node tests/home_stability_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const today = () => new Date().toISOString().slice(0, 10);

// kind: 'data' (signed-in returning user with a reminder), 'nodata' (signed-in returning, nothing yet), 'fresh' (brand-new device, welcome)
async function open(browser, base, kind, vp = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 700 });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(([k, t]) => {
    localStorage.setItem('daymate:consent', '{"analytics":false}');
    if (k !== 'fresh') {
      localStorage.setItem('daymate:lastUser', JSON.stringify({ id: 'u1', email: 'a@b.c' }));
      const st = { schemaVersion: 1, settings: { name: 'Luke' }, tasks: [], reminders: k === 'data' ? [{ id: 'r1', title: 'Hazel birthday', kind: 'event', date: t, time: '', completed: false }] : [], shopping: [] };
      localStorage.setItem('daymate:u:u1', JSON.stringify(st));
    }
    // record every change of Home's class and whether Home ever has nothing visible
    window.__log = { cls: [], blank: 0 };
    document.addEventListener('DOMContentLoaded', () => {
      const h = document.getElementById('view-home');
      new MutationObserver(() => window.__log.cls.push([Math.round(performance.now()), h.className])).observe(h, { attributes: true, attributeFilter: ['class'] });
      setInterval(() => { if (h.hidden) return; const vis = [...h.children].some((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none'); if (!vis) window.__log.blank++; }, 30);
    });
  }, [kind, today()]);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}
const classChanges = (page) => page.evaluate(() => window.__log.cls.map((x) => x[1]));
const frCount = (page) => page.evaluate(() => window.__log.cls.filter((x) => x[1].includes('is-first-run')).length);
const blanks = (page) => page.evaluate(() => window.__log.blank);
const firstRun = (page) => page.evaluate(() => document.getElementById('view-home').classList.contains('is-first-run'));
const rerender = (page, n = 8) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.DAYMATE.views.renderAll(); }, n);

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  for (const [kind, label, expectFR] of [['data', 'returning user with data', false], ['nodata', 'returning user, no data yet', true], ['fresh', 'brand-new account', true]]) {
    for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      const tag = `${label} @${vp.width}`;
      const { ctx, page, errors } = await open(browser, base, kind, vp);
      if (kind === 'fresh') { try { await page.fill('#welcomeName', 'Alex', { timeout: 2000 }); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(700); } catch (_) { /* no welcome */ } }
      const settled = await firstRun(page);
      ok(`${tag}: Home settles in the right state (${expectFR ? 'welcome' : 'normal dashboard'})`, settled === expectFR, `firstRun=${settled}`);
      const before = (await classChanges(page)).length; const frBefore = await frCount(page);
      await rerender(page, 9);                                          // 9 renders (what a store update or the 30s tick does)
      ok(`${tag}: repeated renders never flip the first-run state`, (await firstRun(page)) === settled && (await classChanges(page)).length === before, `${before} -> ${(await classChanges(page)).length}`);
      ok(`${tag}: Home is never blank`, (await blanks(page)) === 0, String(await blanks(page)));
      ok(`${tag}: the first-run class changes at most once while loading`, frBefore <= 1, String(frBefore));
      await page.evaluate(() => { location.hash = '#/planner'; }); await page.waitForTimeout(300); await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(500);
      ok(`${tag}: leaving Home and coming back keeps the same state`, (await firstRun(page)) === settled);
      if (vp.width < 700) {
        for (let i = 0; i < 2; i++) { await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(500); }
        ok(`${tag}: opening and closing Quick Add leaves Home stable`, (await firstRun(page)) === settled && (await blanks(page)) === 0);
      }
      ok(`${tag}: no page errors`, errors.length === 0, errors.join('|'));
      await ctx.close();
    }
  }

  // light/dark and all 13 themes never hide Home
  { const { ctx, page } = await open(browser, base, 'data');
    const ids = 'default ocean midnight sunset forest lavender rose minimal obsidian graphite northern copper sage'.split(' ');
    let bad = [];
    for (const mode of ['dark', 'light']) { await page.evaluate((m) => { localStorage.setItem('daymate:theme', m); }, mode);
      for (const id of ids) {
        await page.evaluate(() => { location.hash = '#/more/appearance'; }); await page.waitForTimeout(150);
        await page.evaluate((i) => { const e = document.querySelector(`[data-action="look-palette"][data-id="${i}"]`); if (e) e.click(); const a = document.querySelector('[data-action="look-apply"]'); if (a) a.click(); }, id); await page.waitForTimeout(200);
        await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(250);
        const st = await page.evaluate(() => { const h = document.getElementById('view-home'); return { fr: h.classList.contains('is-first-run'), vis: [...h.children].filter((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none').length }; });
        if (st.fr || st.vis < 1) bad.push(`${mode}/${id}:${JSON.stringify(st)}`);
      } }
    ok('13 themes x light/dark: Home stays visible and normal for a user with data', bad.length === 0, bad.join(' '));
    await ctx.close(); }

  // slow sync for a signed-in account: the welcome must not flash up while the cloud copy is still arriving
  { const { ctx, page } = await open(browser, base, 'data');
    const r = await page.evaluate(async () => {
      const { Store, Account } = window.DAYMATE; const h = document.getElementById('view-home'); const seen = [];
      const was = Store.state.reminders.slice();
      Account.set({ user: { id: 'u1', email: 'a@b.c' }, syncState: 'syncing' });      // cloud copy still on its way
      Store.state.reminders.length = 0; window.DAYMATE.views.renderAll(); seen.push(h.classList.contains('is-first-run'));
      await new Promise((r) => setTimeout(r, 200));
      was.forEach((x) => Store.state.reminders.push(x)); Account.set({ syncState: 'synced' }); seen.push(h.classList.contains('is-first-run'));
      return seen;
    });
    ok('slow sync: no welcome flash while an account is still syncing', r[0] === false && r[1] === false, JSON.stringify(r));
    await ctx.close(); }

  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
