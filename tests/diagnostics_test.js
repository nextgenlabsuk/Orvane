// Browser tests: "Copy diagnostics" is private. Run: node tests/diagnostics_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, /^\/(privacy|terms)\.html$/.test(p) ? '..' + p : p);
  if (!f.startsWith(path.resolve(ROOT, '..')) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  let body = fs.readFileSync(f);
  if (p === '/js/config.js') body = Buffer.from(body.toString().replace('requireLogin: true', 'requireLogin: false'));
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(body);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
  const outside = []; // any request that leaves this machine
  await ctx.route(/.*/, (r) => { const u = r.request().url(); if (!u.startsWith(base) && !u.startsWith('data:')) { outside.push(u); return r.abort(); } return r.continue(); });
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage();
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  const D = () => page.evaluate(() => import('/js/diag.js').then((m) => { window.__d = m; return true; }));
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(400);

  await D();
  // Make some noise that contains "private" text, in every way a message could sneak in.
  await page.evaluate(() => {
    window.DAYMATE.Store.add('tasks', { title: 'SECRET-TASK-TITLE dentist for Sam', date: '2026-12-03' });
    setTimeout(() => { throw new Error('SECRET-ERROR-MESSAGE 12 Rose Street'); }, 0);
    Promise.reject(new TypeError('SECRET-REJECTION-MESSAGE alex@example.com'));
    window.__d.recordNote('SECRET CODE with spaces & symbols <script>');
    for (let i = 0; i < 70; i++) window.__d.recordNote('note-' + i);
  });
  await page.waitForTimeout(400);
  const report = await page.evaluate(() => window.__d.buildReport());
  const data = JSON.parse(report);
  ok('report is valid JSON with app name and version', data.app && data.app.name === 'Hivora' && /^\d+\.\d+\.\d+$/.test(data.app.version), JSON.stringify(data.app));
  ok('keeps at most 50 events (oldest dropped)', data.events.length === 50 && !data.events.some((e) => e.code === 'note-0') && data.events.some((e) => e.code === 'note-69'), String(data.events.length));
  ok('no error messages, titles, names or addresses anywhere in the report', !/SECRET|Rose Street|alex@|dentist|Sam/i.test(report), (report.match(/.{0,20}(SECRET|Rose Street|alex@|dentist).{0,20}/i) || [''])[0]);
  await page.evaluate(() => { localStorage.removeItem('daymate:diagnostics'); });
  await page.reload(); await page.waitForFunction(() => window.DAYMATE); await D();
  await page.evaluate(() => { setTimeout(() => { throw new RangeError('SECRET-ERROR-MESSAGE'); }, 0); Promise.reject(new TypeError('SECRET-REJECTION')); });
  await page.waitForTimeout(300);
  const ev = await page.evaluate(() => window.__d.listEvents());
  const e1 = ev.find((e) => e.type === 'error'); const e2 = ev.find((e) => e.type === 'rejection');
  ok('error event has kind and line but no message', e1 && e1.name === 'RangeError' && Number.isFinite(e1.line) && !('message' in e1), JSON.stringify(e1));
  ok('rejection event has kind only', e2 && e2.name === 'TypeError' && !('message' in e2), JSON.stringify(e2));
  ok('events survive in this device only (localStorage), not in app data', await page.evaluate(() => !!localStorage.getItem('daymate:diagnostics') && !JSON.stringify(window.DAYMATE.Store.state).includes('diagnostics')));

  // The Settings button
  await page.evaluate(() => { location.hash = '#/more/help'; }); await page.waitForSelector('[data-action="copy-diagnostics"]');
  await page.evaluate(() => navigator.clipboard.writeText('before'));
  const outsideBefore = outside.length;
  await page.click('[data-action="copy-diagnostics"]'); await page.waitForTimeout(500);
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => 'ERR'));
  ok('Copy diagnostics puts the report on the clipboard', clip.startsWith('{') && JSON.parse(clip).app.name === 'Hivora', clip.slice(0, 60));
  ok('the clipboard text holds none of the private text', !/SECRET|dentist|Rose Street/i.test(clip));
  ok('a confirmation is shown', /Diagnostics copied|Couldn/.test(await page.evaluate(() => document.body.innerText)));
  await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForSelector('#hubSearch'); await page.fill('#hubSearch', 'diagnostics'); await page.waitForTimeout(300);
  ok('the row is findable in Settings search', /Copy diagnostics/.test(await page.textContent('#hubResults')));
  ok('copying sends nothing anywhere (no new request left this machine)', outside.length === outsideBefore, outside.slice(outsideBefore).join(', '));
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
