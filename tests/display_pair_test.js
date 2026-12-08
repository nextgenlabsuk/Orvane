/* Kitchen Display Stage 5 in a real browser: pairing screen, approval, paired data, quick add, removal.
   The display_* database functions are played by a small fake server (same arguments and answers as
   supabase/migrations/026_kitchen_displays.sql; that SQL has its own test: supabase/tests/kitchen_displays_test.sql).
   Run: node tests/display_pair_test.js     SHOTS=/tmp/kd node tests/display_pair_test.js saves screenshots. */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const pad = (n) => String(n).padStart(2, '0'); const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (o) => { const d = new Date(); d.setDate(d.getDate() + o); return ymd(d); };
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

// ---- the fake database ----
const db = { pairings: {}, devices: {}, calls: [], mode: 'ok',
  chores: [{ user_id: 'u1', id: 'h1', label: 'Hoover downstairs', category: 'chore', value: JSON.stringify({ e: 'weekly', u: day(0), l: '', x: 0, t: '' }), circle_id: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
    { user_id: 'u2', id: 'h2', label: 'Water the plants', category: 'chore', value: JSON.stringify({ e: '', u: day(0), l: '', x: 0, t: '' }), circle_id: 'c1', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }],
  shopping: [{ user_id: 'u1', id: 's1', name: 'Milk', quantity: '', checked: false, created_at: '2026-01-01T00:00:01Z', updated_at: '2026-01-01T00:00:00Z' }],
  appointments: [], reminders: [] };
function fn(name, a) {
  db.calls.push({ name, a });
  const h = a.p_token ? sha(a.p_token) : '';
  const dev = db.devices[h];
  switch (name) {
    case 'display_pair_start': {
      if (!/^[A-Za-z0-9_-]{32,128}$/.test(a.p_token || '')) return { ok: false, error: 'bad_token' };
      if (dev) return { ok: true, paired: true };
      const code = String(100000 + Object.keys(db.pairings).length * 7 + 11);
      db.pairings[h] = { code, exp: Date.now() + 600000 }; return { ok: true, paired: false, code, expires_at: new Date(Date.now() + 600000).toISOString() };
    }
    case 'display_pair_status': return { ok: true, state: dev ? 'paired' : db.pairings[h] ? 'waiting' : 'expired' };
    case 'display_data':
      if (!dev) return { ok: false, error: 'not_paired' };
      return { ok: true, device: { id: 'd1', name: dev.name, night_start: 1320, night_end: 360 }, chores: db.chores, appointments: db.appointments, reminders: db.reminders, shopping: db.shopping, home: null };
    case 'display_set_chore': {
      if (!dev) return { ok: false, error: 'not_paired' };
      const c = db.chores.find((x) => x.user_id === a.p_owner && x.id === a.p_id); if (!c) return { ok: false, error: 'not_found' };
      c.value = a.p_value; return { ok: true };
    }
    case 'display_add_shopping': if (!dev) return { ok: false, error: 'not_paired' }; db.shopping.push({ user_id: 'u1', id: 's' + (db.shopping.length + 1), name: a.p_name, quantity: '', checked: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }); return { ok: true };
    case 'display_add_event': if (!dev) return { ok: false, error: 'not_paired' }; db.appointments.push({ user_id: 'u1', id: 'a' + (db.appointments.length + 1), title: a.p_title, appt_date: a.p_date, appt_time: a.p_time ? a.p_time + ':00' : null, repeat_rule: '', done: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }); return { ok: true };
  }
  return null;
}
const approve = (code, name = 'Kitchen') => { const h = Object.keys(db.pairings).find((k) => db.pairings[k].code === code); if (!h) return false; db.devices[h] = { name }; delete db.pairings[h]; return true; };
async function routeDb(ctx) {
  await ctx.route(/jsdelivr|open-meteo|supabase\.co/, (r) => r.abort());      // added first: Playwright tries the newest route first
  await ctx.route(/supabase\.co\/rest\/v1\/rpc\/(\w+)/, async (r) => {
    if (db.mode === 'offline') return r.abort();
    const name = /rpc\/(\w+)/.exec(r.request().url())[1];
    if (db.mode === 'missing') return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }) });
    const out = fn(name, JSON.parse(r.request().postData() || '{}'));
    return out ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) }) : r.fulfill({ status: 404, body: '{}' });
  });
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/display/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await routeDb(ctx);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '?theme=night');
  await page.waitForSelector('#kdPairCode', { timeout: 8000 }).catch(() => {});
  const code = ((await page.textContent('#kdPairCode').catch(() => '')) || '').replace(/\s/g, '');
  ok('not paired, not signed in: pairing screen with a 6-digit code', /^\d{6}$/.test(code), code);
  ok('…shown as "123 456"', /^\d{3} \d{3}$/.test((await page.textContent('#kdPairCode')).trim()));
  ok('…with a QR code', !!(await page.$('.kd-pair__qr svg.qr path')));
  ok('…and no sample chores behind it', !/Feed the cat/.test(await page.innerText('#kdGrid')) && (await page.isVisible('#kdPair')));
  const token = await page.evaluate(() => localStorage.getItem('hivora:display-token'));
  ok('a 43-character secret is kept on the display; only its hash would be stored', /^[A-Za-z0-9_-]{43}$/.test(token || ''));
  ok('the secret is only sent to the display functions', db.calls.every((c) => c.name.startsWith('display_')));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pair-night-1280.png` });
  // approve it "on the phone"
  approve(code, 'Kitchen');
  await page.waitForFunction(() => document.getElementById('kdPair').hidden, null, { timeout: 8000 }).catch(() => {});
  ok('approved on the phone → the display switches over by itself (checks every 3 s)', await page.evaluate(() => document.getElementById('kdPair').hidden));
  await page.waitForFunction(() => /Live/.test(document.getElementById('kdStatus').textContent), null, { timeout: 5000 }).catch(() => {});
  ok('…shows real chores, incl. the partner’s shared one, and Live', /Hoover downstairs/.test(await page.innerText('.kd-card--chores')) && /Water the plants/.test(await page.innerText('.kd-card--chores')) && /Live/.test(await page.innerText('#kdStatus')));
  ok('…with the display’s name in the footer', (await page.textContent('#kdPlace')).trim() === 'Kitchen');
  // tick
  await page.click('[data-chore="h2"]'); await page.waitForTimeout(400);
  const tick = db.calls.filter((c) => c.name === 'display_set_chore').pop();
  const v = tick && JSON.parse(tick.a.p_value);
  ok('ticking calls display_set_chore for the right owner and chore, with today as last done', tick && tick.a.p_owner === 'u2' && tick.a.p_id === 'h2' && v.l === day(0) && v.x === 1 && tick.a.p_token === token, JSON.stringify(tick && tick.a));
  // quick add: shopping
  await page.click('[data-add="shop"]');
  ok('"+ Add" on the shopping list opens a big add box, typing ready', (await page.isVisible('#kdSheet')) && (await page.evaluate(() => document.activeElement.id)) === 'kdAddName');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/add-shop-1280.png` });
  await page.fill('#kdAddName', '  Eggs   '); await page.press('#kdAddName', 'Enter'); await page.waitForTimeout(300);
  await page.click('[data-quick="Bread"]'); await page.waitForTimeout(300);
  const adds = db.calls.filter((c) => c.name === 'display_add_shopping').map((c) => c.a.p_name);
  ok('typed and quick-chip items are added (tidied), and it stays open for more', adds.join() === 'Eggs,Bread' && /Added: Eggs, Bread/.test(await page.innerText('.kd-sheet__msg')) && (await page.inputValue('#kdAddName')) === '', adds.join());
  await page.click('[data-sheet-close]'); await page.waitForTimeout(500);
  ok('Done closes it and the list shows the new items', !(await page.isVisible('#kdSheet')) && /Eggs/.test(await page.innerText('.kd-card--shop')) && /Bread/.test(await page.innerText('.kd-card--shop')));
  // quick add: calendar
  await page.click('[data-add="event"]');
  await page.click('#kdSheet [data-form="event"] .kd-go'); await page.waitForTimeout(200);
  ok('calendar: asks for a title first', /Type what’s happening/.test(await page.innerText('.kd-sheet__msg')));
  await page.fill('#kdAddTitle', 'Dentist'); await page.click('[data-day="1"]'); await page.fill('#kdAddTime', '09:30');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/add-event-1280.png` });
  await page.click('#kdSheet [data-form="event"] .kd-go'); await page.waitForTimeout(500);
  const ev = db.calls.filter((c) => c.name === 'display_add_event').pop();
  ok('…adds it for tomorrow at 9:30 and closes', ev && ev.a.p_title === 'Dentist' && ev.a.p_date === day(1) && ev.a.p_time === '09:30' && !(await page.isVisible('#kdSheet')), JSON.stringify(ev && ev.a));
  ok('…and Coming up shows it', /Tomorrow 9:30\s*Dentist/.test((await page.innerText('.kd-card--up')).replace(/\n/g, ' ')), await page.innerText('.kd-card--up'));
  await page.click('[data-add="event"]'); await page.keyboard.press('Escape');
  ok('Escape closes the add box', !(await page.isVisible('#kdSheet')));
  // reload: stays paired
  const before = db.calls.length; await page.reload(); await page.waitForTimeout(1200);
  ok('after a reload it goes straight to your day (no new code)', (await page.evaluate(() => document.getElementById('kdPair').hidden)) && !db.calls.slice(before).some((c) => c.name === 'display_pair_start') && /Hoover/.test(await page.innerText('.kd-card--chores')));
  // removed in Settings
  db.devices = {};
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await page.waitForTimeout(1200);
  const token2 = await page.evaluate(() => localStorage.getItem('hivora:display-token'));
  ok('removed on the phone → back to the pairing screen with a new secret, your things gone', (await page.isVisible('#kdPair')) && /^\d{3} \d{3}$/.test(((await page.textContent('#kdPairCode').catch(() => '')) || '').trim()) && token2 && token2 !== token && !/Hoover/.test(await page.innerText('#kdGrid')));
  ok('no page errors', !errors.length, errors.join(' | '));
  await ctx.close();

  // sizes: pairing screen and add box fit on a tablet, portrait tablet, laptop and TV, in both looks
  for (const [w, h] of [[1024, 768], [768, 1024], [1366, 768], [1920, 1080]]) for (const theme of ['day', 'night']) {
    const c = await browser.newContext({ viewport: { width: w, height: h } }); await routeDb(c); const p = await c.newPage();
    await p.goto(`${base}?theme=${theme}`); await p.waitForSelector('#kdPairCode', { timeout: 6000 }).catch(() => {});
    const box = await p.evaluate(() => { const b = document.querySelector('.kd-pair__box').getBoundingClientRect(); const q = document.querySelector('.kd-pair__qr').getBoundingClientRect(); return { b: b.bottom, q: q.width, h: innerHeight }; });
    ok(`pairing fits at ${w}×${h} ${theme} (QR ${Math.round(box.q)}px)`, (await fits(p)) && box.b <= box.h + 1 && box.q >= 150, JSON.stringify(box));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/pair-${theme}-${w}x${h}.png` });
    await c.close();
  }
  { const c = await browser.newContext({ viewport: { width: 1024, height: 768 } }); await routeDb(c); const p = await c.newPage();
    await p.goto(base + '?sample'); await p.click('[data-add="event"]');
    const r = await p.evaluate(() => { const b = document.querySelector('.kd-sheet__box').getBoundingClientRect(); return b.bottom <= innerHeight && b.right <= innerWidth; });
    const tap = await p.evaluate(() => Math.min(...[...document.querySelectorAll('.kd-chip, .kd-go, .kd-add, .kd-btn')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height)));
    ok('add box fits a 1024×768 tablet; every button ≥ 44px', r && tap >= 44, `${r} ${tap}`);
    await p.click('[data-sheet-close]'); await p.click('[data-add="shop"]'); await p.click('[data-quick="Milk"]'); await p.waitForTimeout(200);
    ok('sample mode: adding works on this screen only (nothing sent)', /Added: Milk/.test(await p.innerText('.kd-sheet__msg')) && !db.calls.some((x) => x.name === 'display_add_shopping' && x.a.p_name === 'Milk'));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/add-shop-sample-1024.png` });
    await c.close(); }
  // database not updated yet / offline
  { db.mode = 'missing'; const c = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await routeDb(c); const p = await c.newPage();
    await p.goto(base); await p.waitForTimeout(1200);
    ok('database without pairing yet: says it isn’t switched on, offers the sample', /isn’t switched on yet/.test(await p.innerText('#kdPair')) && !!(await p.$('#kdPair a[href="?sample"]')));
    await c.close(); db.mode = 'offline';
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await routeDb(c2); const p2 = await c2.newPage();
    await p2.goto(base); await p2.waitForTimeout(1200);
    ok('offline: says it can’t reach Hivora and keeps trying', /Can’t reach Hivora/.test(await p2.innerText('#kdPair')));
    await c2.close(); db.mode = 'ok'; }
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
