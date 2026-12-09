/* Money on the kitchen display (0.56.0), in a real browser: the locked Money button, the PIN pad, wrong PIN, lockout,
   the five figures, and locking again. The database is played by a small fake (same answers as
   supabase/migrations/030_display_money.sql; that SQL has its own test: supabase/tests/display_money_test.sql).
   Run: node tests/display_money_ui_test.js */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const TOKEN = 'kitchen-test-token-0123456789abcdefABCDEFxyz';
const db = { on: false, pin: '4821', wrong: 0, calls: [],
  figures: { from: '2026-12-14', to: '2027-01-13', in: 278760, bills: 123514, spending: 0, left: 155246, spare: 85760, toCome: 69486, budget: 193000 } };
function fn(name, a) {
  db.calls.push({ name, a });
  if (sha(a.p_token || '') !== sha(TOKEN)) return { ok: false, error: 'not_paired' };
  switch (name) {
    case 'display_version': return { ok: true, v: 'v1' };
    case 'display_data': return { ok: true, device: { id: 'd1', name: 'Kitchen', night_start: 1320, night_end: 360 }, chores: [], appointments: [], reminders: [], shopping: [], home: null };
    case 'display_money':
      if (!db.on) return { ok: false, error: 'off' };
      if (a.p_pin == null) return { ok: false, error: 'pin', enabled: true };
      if (db.wrong >= 5) return { ok: false, error: 'locked', wait: 840 };
      if (a.p_pin !== db.pin) { db.wrong++; return { ok: false, error: 'wrong', left: 5 - db.wrong }; }
      db.wrong = 0; return { ok: true, figures: db.figures, updated_at: new Date(Date.now() - 5 * 60000).toISOString() };
  }
  return null;
}
async function routeDb(ctx) {
  await ctx.route(/jsdelivr|open-meteo|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase\.co\/rest\/v1\/rpc\/(\w+)/, async (r) => {
    const name = /rpc\/(\w+)/.exec(r.request().url())[1];
    const out = fn(name, JSON.parse(r.request().postData() || '{}'));
    return out ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) }) : r.fulfill({ status: 404, body: '{}' });
  });
}
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/display/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await routeDb(ctx);
  await ctx.addInitScript((t) => { window.__kdPollMs = 500; localStorage.setItem('hivora:display-token', t); }, TOKEN);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '?theme=night&day'); await page.waitForTimeout(1500);
  ok('Money off in the app: no Money button', !(await page.isVisible('#kdMoneyBtn')));
  db.on = true; await page.evaluate(() => window.HivoraDisplay.checkMoney()); await page.waitForTimeout(300);
  ok('Money on: a Money button appears', await page.isVisible('#kdMoneyBtn'));
  ok('the "is it on?" check sends no PIN', db.calls.filter((c) => c.name === 'display_money').every((c) => c.a.p_pin === null));
  await page.click('#kdMoneyBtn'); await page.waitForSelector('.kd-pin');
  ok('tapping it asks for the PIN, no figures yet', /Enter the 4-number PIN/.test(await page.textContent('#kdSheet')) && !/£/.test(await page.textContent('#kdSheet')));
  for (const k of '1234') await page.click(`[data-pin="${k}"]`);
  await page.waitForTimeout(300);
  ok('wrong PIN: says so with tries left, still no figures', /Wrong PIN\. 4 tries left/.test(await page.textContent('#kdSheet')) && !/£/.test(await page.textContent('#kdSheet')), await page.textContent('#kdSheet'));
  await page.keyboard.type('48'); await page.keyboard.press('Backspace'); await page.keyboard.type('821'); await page.waitForTimeout(300);
  const shown = (await page.textContent('#kdSheet')).replace(/\s+/g, ' ');
  ok('right PIN (typed, with a delete): the five figures', /Money in ?\+£2,787\.60/.test(shown) && /Bills ?-£1,235\.14/.test(shown) && /Spending ?-£0\.00/.test(shown) && /£1,552\.46/.test(shown) && /Spare after budget.*£857\.60/.test(shown), shown);
  ok('Spare is the big number, compared with the plan', /Spare after budget ?£857\.60/.test(shown) && /Right on your plan of £857\.60/.test(shown), shown);
  ok('no spending logged: says so', /No spending logged this month, so all £694\.86/.test(shown), shown);
  ok('shows the money month and when it was updated', /14 Dec – 13 Jan/.test(shown) && /Updated 5 min ago/.test(shown), shown);
  await page.click('[data-sheet-close]'); await page.waitForTimeout(200);
  ok('Lock now closes it and forgets the figures', !(await page.isVisible('#kdSheet')) && (await page.evaluate(() => window.HivoraDisplay.money.figures)) === null);
  await page.click('#kdMoneyBtn'); await page.waitForSelector('.kd-pin');
  ok('opening again asks for the PIN again', /Enter the 4-number PIN/.test(await page.textContent('#kdSheet')));
  for (let i = 0; i < 5; i++) { await page.keyboard.type('0000'); await page.waitForTimeout(250); }
  ok('fifth wrong PIN in a row locks it', /Locked for 15 minutes|Too many wrong PINs/.test(await page.textContent('#kdSheet')), await page.textContent('#kdSheet'));
  await page.keyboard.type('4821'); await page.waitForTimeout(250);
  ok('locked: even the right PIN is ignored on screen', !/£/.test(await page.textContent('#kdSheet')));
  db.on = false; await page.keyboard.press('Escape'); await page.evaluate(() => window.HivoraDisplay.checkMoney()); await page.waitForTimeout(300);
  ok('turned off in the app: button goes away', !(await page.isVisible('#kdMoneyBtn')));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
