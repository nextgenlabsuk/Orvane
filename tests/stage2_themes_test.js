// Stage 2: every one of the 13 themes, in light and dark, keeps all five screens inside the phone width
// and keeps Quick Add beside (never over) the navigation. Run: node tests/stage2_themes_test.js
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
const IDS = 'default ocean midnight sunset forest lavender rose minimal obsidian graphite northern copper sage'.split(' ');
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const mode of ['dark', 'light']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|open-meteo|postcodes\.io/, (r) => r.abort());
    await ctx.addInitScript((m) => { try { localStorage.setItem('daymate:consent', '{"analytics":false}'); localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); localStorage.setItem('daymate:theme', m); } catch (_) {} }, mode);
    const page = await ctx.newPage(); page.setDefaultTimeout(30000); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
    try { await page.fill('#welcomeName', 'Alex', { timeout: 4000 }); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(500); } catch (_) { /* no welcome */ }
    for (const id of IDS) {
      await page.evaluate(() => { location.hash = '#/more/appearance'; }); await page.waitForTimeout(250);
      await page.evaluate((i) => { const e = document.querySelector(`[data-action="look-palette"][data-id="${i}"]`); if (e) e.click(); }, id); await page.waitForTimeout(150);
      await page.evaluate(() => { const a = document.querySelector('[data-action="look-apply"]'); if (a) a.click(); }); await page.waitForTimeout(250);
      const bad = [];
      for (const r of ['home', 'planner', 'wellbeing', 'household', 'more']) {
        await page.evaluate((h) => { location.hash = '#/' + h; }, r); await page.waitForTimeout(450);
        const o = await page.evaluate(() => { const q = document.getElementById('qaFab').getBoundingClientRect(), n = document.getElementById('nav').getBoundingClientRect(); return { ov: document.documentElement.scrollWidth > innerWidth, fabOk: q.x >= n.right && q.right <= innerWidth }; });
        if (o.ov || !o.fabOk) bad.push(r + ':' + JSON.stringify(o));
      }
      ok(`${mode} ${id}: 5 screens fit the phone width, Quick Add beside the nav`, bad.length === 0, bad.join(' '));
    }
    ok(`${mode}: no page errors`, errs.length === 0, errs.join('|'));
    await ctx.close();
  }
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
