// An appointment can be ticked off in the planner (no more "overdue forever").   Run: node tests/planner_event_complete_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => {
    const { Store } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Amy' }); DAYMATE.Modal.close('m-welcome');
    const d = new Date(); d.setDate(d.getDate() - 1); const p = (n) => String(n).padStart(2, '0'); const y = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    Store.add('reminders', { title: "Hazel's birthday", kind: 'event', category: 'personal', repeat: '', important: false, date: y, time: '', note: '', location: '', organisation: '', building: '', phone: '', parking: '', done: false });
    window.location.hash = '#/planner';
  });
  try { await page.waitForSelector('.pl-over .pl-row', { timeout: 8000 }); }       // under heavy load the first draw can be missed: nudge the route once
  catch (e) { await page.evaluate(() => { window.location.hash = '#/home'; }); await page.waitForTimeout(300); await page.evaluate(() => { window.location.hash = '#/planner'; }); await page.waitForSelector('.pl-over .pl-row', { timeout: 60000 }); }
  ok('a past appointment shows as overdue', /Hazel/.test(await page.innerText('.pl-over')));
  ok('and it now has a tick circle', (await page.$$('.pl-over .pl-row.is-event button.check')).length === 1);
  await page.click('.pl-over .pl-row.is-event button.check');
  await page.waitForFunction(() => DAYMATE.Store.state.reminders[0].done === true);
  await page.waitForFunction(() => !document.querySelector('.pl-over'), null, { timeout: 5000 }).catch(() => {});
  ok('ticking it marks it done and clears the overdue banner', (await page.$$('.pl-over')).length === 0);
  ok('the overdue count is gone', /0\s*overdue/.test(await page.innerText('.pl-stat--od, .pl-stat')) || (await page.$$('.pl-stat--od')).length === 0);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
