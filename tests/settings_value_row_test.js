// Settings rows with a value on the right (0.38.2): the title is never covered by a long value.   Run: node tests/settings_value_row_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const errors = [];
  for (const width of [320, 375, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 } }); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
    await page.goto(base + '#/more'); await page.waitForFunction(() => window.DAYMATE && document.querySelector('.sp-home .rows'));
    // a Premium "Subscription" row like Luke's (the real one needs a signed-in Premium account)
    const r = await page.evaluate(() => {
      const rows = document.querySelector('.sp-home .rows');
      rows.insertAdjacentHTML('beforeend', '<a class="row" id="t-sub" href="#/more/account"><span class="row__icon row__icon--gold"></span><span class="row__text"><strong>Subscription</strong></span><span class="row__val">Lifetime Premium — thanks for being here from the start</span><svg class="icon row__chev"></svg></a>');
      const t = document.querySelector('#t-sub .row__text strong'), v = document.querySelector('#t-sub .row__val');
      const a = t.getBoundingClientRect(), b = v.getBoundingClientRect();
      return { titleRight: Math.round(a.left + t.scrollWidth), valLeft: Math.round(b.left), titleCut: t.scrollWidth > t.clientWidth + 1, valShown: b.width > 20, tw: t.scrollWidth, cw: t.clientWidth, vw: Math.round(b.width), sp: !!document.querySelector("#t-sub").closest(".sp") };
    });
    ok(`${width}px: title and value don't overlap`, r.titleRight <= r.valLeft || !r.valShown, JSON.stringify(r));
    ok(`${width}px: "Subscription" is shown in full`, !r.titleCut, JSON.stringify(r));
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
