/* Kitchen Display Stage 3: real household data. A fake Supabase (same tables and filters the display uses) is handed in
   through window.__hivoraDisplayConn, so the real loadAll / setChoreDone / mapping code runs.  Run: node tests/display_live_test.js */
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

// Runs in the page before the display starts: a tiny Supabase look-alike.
function installFake() {
  const pad = (n) => String(n).padStart(2, '0'); const d0 = new Date();
  const day = (o) => { const d = new Date(d0); d.setDate(d.getDate() + o); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const ts = '2026-01-01T00:00:00Z';
  const chore = (id, title, every, due, owner = 'u1', circle = null) => ({ user_id: owner, id, label: title, category: 'chore', value: JSON.stringify({ e: every, u: due, l: '', x: 0, t: '' }), circle_id: circle, created_at: ts, updated_at: ts, deleted_at: null });
  const db = {
    household_info: [chore('h1', 'Hoover downstairs', 'weekly', day(0)), chore('h2', 'Put the bins out', 'weekly', day(1)), chore('h3', 'Clean the fridge', '', day(-1)),
      chore('h4', 'Water the plants', 'weekly', day(0), 'u2', 'c1'), { ...chore('h5', 'Old chore', '', day(0)), deleted_at: ts },
      { user_id: 'u1', id: 'n1', label: 'Wifi', category: 'note', value: 'secret', created_at: ts, updated_at: ts, deleted_at: null }],
    appointments: [{ user_id: 'u1', id: 'a1', title: 'Late film', appt_date: day(0), appt_time: '23:59:00', created_at: ts, updated_at: ts, deleted_at: null },
      { user_id: 'u1', id: 'a2', title: 'Parents’ evening', appt_date: day(1), appt_time: '17:00:00', created_at: ts, updated_at: ts, deleted_at: null }],
    reminders: [{ user_id: 'u1', id: 'r1', title: 'Council tax', category: 'bill', remind_date: day(0), remind_time: '23:58:00', created_at: ts, updated_at: ts, deleted_at: null },
      { user_id: 'u1', id: 'r2', title: 'Call Mum', category: 'general', remind_date: day(0), remind_time: null, created_at: ts, updated_at: ts, deleted_at: null }],
    shopping_items: [{ user_id: 'u1', id: 's1', name: 'Milk', checked: false, created_at: '2026-01-01T00:00:01Z', updated_at: ts, deleted_at: null },
      { user_id: 'u1', id: 's2', name: 'Bread', checked: true, created_at: '2026-01-01T00:00:02Z', updated_at: ts, deleted_at: null }],
    user_preferences: [{ user_id: 'u1', home_name: null, home_lat: null, home_lon: null }],
    circle_members: [{ user_id: 'u1', circle_id: 'c1' }],
    helpers: [{ user_id: 'u1', id: 'k1', kind: 'child', name: 'Sam', emoji: '🚀', colour: 'blue', goal: 5, prize: 'Toy car', jobs: ['Make my bed'], created_at: ts, updated_at: ts, deleted_at: null },
      { user_id: 'u1', id: 'st1', kind: 'star', name: 'Kind', child_id: 'k1', day: day(0), source: '', created_at: ts, updated_at: ts, deleted_at: null },
      { user_id: 'u1', id: 'st2', kind: 'star', name: 'Make my bed', child_id: 'k1', day: day(0), source: 'job', created_at: ts, updated_at: ts, deleted_at: null },
      { user_id: 'u1', id: 'st3', kind: 'star', name: 'Gone', child_id: 'k1', day: day(0), source: '', created_at: ts, updated_at: ts, deleted_at: ts }],
  };
  window.__db = db; window.__updates = []; window.__failIds = new Set();
  const q = (tbl) => {
    let rows = db[tbl].slice(); let patch = null; const filters = [];
    const b = {
      select() { return b; }, order() { return b; }, limit() { return b; },
      eq(k, v) { filters.push((r) => r[k] === v); return b; }, neq(k, v) { filters.push((r) => r[k] !== v); return b; },
      is(k, v) { filters.push((r) => (r[k] ?? null) === v); return b; }, gte() { return b; }, or() { return b; },
      update(p) { patch = p; return b; },
      insert(row) { window.__inserts = (window.__inserts || []).concat([{ tbl, row }]); db[tbl].push({ created_at: new Date().toISOString(), updated_at: new Date().toISOString(), deleted_at: null, checked: false, ...row }); return Promise.resolve({ data: null, error: null }); },
      maybeSingle() { const r = rows.filter((x) => filters.every((f) => f(x))); return Promise.resolve({ data: r[0] || null, error: null }); },
      then(res, rej) {
        const hit = rows.filter((x) => filters.every((f) => f(x)));
        if (patch) {
          window.__updates.push({ tbl, patch, ids: hit.map((x) => `${x.user_id}/${x.id}`) });
          if (hit.some((x) => window.__failIds.has(x.id))) return Promise.resolve({ data: null, error: { message: 'nope' } }).then(res, rej);
          hit.forEach((x) => Object.assign(x, patch));
          return Promise.resolve({ data: hit.map((x) => ({ id: x.id })), error: null }).then(res, rej);
        }
        return Promise.resolve({ data: hit, error: null }).then(res, rej);
      },
    };
    return b;
  };
  window.__rpcs = [];
  const rpc = async (name, args) => { window.__rpcs.push({ name, args });
    if (name === 'helpers_pin_status') return { data: { ok: true, pin: true }, error: null };
    if (name === 'helpers_give_star_pin') { if (args.p_pin !== '2468') return { data: { ok: false, error: 'wrong', left: 4 }, error: null };
      db.helpers.push({ user_id: 'u1', id: 'new' + window.__rpcs.length, kind: 'star', name: args.p_name, child_id: args.p_child, day: day(0), source: args.p_source, created_at: ts, updated_at: ts, deleted_at: null }); return { data: { ok: true, removed: false }, error: null }; }
    return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }; };
  window.__hivoraDisplayConn = { client: { from: q, rpc }, user: { id: 'u1' } };
}

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/display/`;
  const browser = await chromium.launch();
  { const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await ctx.route(/jsdelivr|open-meteo|supabase\.co/, (r) => r.abort());
    await ctx.addInitScript(installFake); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '?theme=night'); await page.waitForFunction(() => /Live/.test(document.getElementById('kdStatus').textContent), null, { timeout: 8000 }).catch(() => {});
    const chores = await page.$$eval('.kd-chore__t', (els) => els.map((e) => e.textContent));
    ok('live: status says Live', /Live/.test(await page.innerText('#kdStatus')));
    ok('live: real chores (overdue first, partner’s shared chore included, deleted/later/notes left out), no sample ones', chores.join('|') === 'Clean the fridge|Hoover downstairs|Water the plants', chores.join('|'));
    ok('live: bin card from the "bins" chore due tomorrow', /Put the bins out/.test(await page.innerText('.kd-bin')));
    const up = await page.$$eval('.kd-up li', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    ok('live: coming up = all-day today, tonight, tomorrow; the bill is left out', up.length === 3 && /Call Mum/.test(up[0]) && /Late film/.test(up[1]) && /Tomorrow 5:00pm Parents/.test(up[2]) && !up.some((x) => /Council tax/.test(x)), up.join(' / '));
    ok('live: shopping list (Milk to get, Bread got), "1 to get"', /Milk/.test(await page.innerText('.kd-shop')) && (await page.$$('.kd-shop .kd-item.is-got')).length === 1 && /1 to get/.test(await page.innerText('.kd-card--shop h2')));
    ok('live: sample weather is not shown', !(await page.$('.kd-weather')));
    ok('live: Little Helpers from the helpers table (2 stars today, deleted one left out, bed ticked)', (await page.$$('.kd-lh')).length === 1 && (await page.$$('.kd-lh .kd-star.is-on')).length === 2 && /3 more for Toy car/.test(await page.innerText('.kd-card--kids')));
    await page.click('[data-star="k1"]'); await page.waitForTimeout(100);
    ok('live: Make my bed shows as ticked', (await page.getAttribute('[data-star-pick="Make my bed"]', 'aria-pressed')) === 'true');
    await page.click('[data-star-pick="Helpful"]'); for (const k of '2468') await page.click(`[data-spin="${k}"]`); await page.waitForTimeout(400);
    const gs = await page.evaluate(() => window.__rpcs.filter((r) => r.name === 'helpers_give_star_pin').slice(-1)[0]);
    ok('live: Star sends child, reason and PIN to the database', gs && gs.args.p_child === 'k1' && gs.args.p_name === 'Helpful' && gs.args.p_source === '' && gs.args.p_pin === '2468', JSON.stringify(gs));
    ok('live: tile shows 3 stars after the refresh', /Star for Sam/.test(await page.innerText('#kdSheetH')) && (await page.$$('.kd-lh .kd-star.is-on')).length === 3);
    await page.keyboard.press('Escape');
    // tick a repeating chore of mine
    await page.click('[data-chore="h1"]'); await page.waitForTimeout(300);
    let u = await page.evaluate(() => window.__updates.slice(-1)[0]);
    let v = JSON.parse(u.patch.value); const pad = (n) => String(n).padStart(2, '0'); const d = new Date(); const t = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const n7 = new Date(d); n7.setDate(n7.getDate() + 7); const t7 = `${n7.getFullYear()}-${pad(n7.getMonth() + 1)}-${pad(n7.getDate())}`;
    ok('tick saves like the app: last done today, next due a week on', u.tbl === 'household_info' && u.ids.join() === 'u1/h1' && v.l === t && v.u === t7 && v.x === 0, JSON.stringify(u));
    ok('…never changes owner, sharing or created date; label kept', !('user_id' in u.patch) && !('circle_id' in u.patch) && !('created_at' in u.patch) && !('id' in u.patch) && u.patch.label === 'Hoover downstairs' && !!u.patch.updated_at);
    ok('…and shows as done', (await page.getAttribute('[data-chore="h1"]', 'aria-pressed')) === 'true');
    await page.click('[data-chore="h1"]'); await page.waitForTimeout(300);
    u = await page.evaluate(() => window.__updates.slice(-1)[0]); v = JSON.parse(u.patch.value);
    ok('tap again undoes it: due date and last done put back', v.u === t && v.l === '' && (await page.getAttribute('[data-chore="h1"]', 'aria-pressed')) === 'false', JSON.stringify(v));
    // partner's shared chore
    await page.click('[data-chore="h4"]'); await page.waitForTimeout(300);
    u = await page.evaluate(() => window.__updates.slice(-1)[0]);
    ok('ticking my partner’s shared chore updates their row (not a copy of mine)', u.ids.join() === 'u2/h4' && !('user_id' in u.patch));
    // a save that fails
    await page.evaluate(() => window.__failIds.add('h3'));
    await page.click('[data-chore="h3"]'); await page.waitForTimeout(300);
    ok('a failed save puts the tick back and says so', (await page.getAttribute('[data-chore="h3"]', 'aria-pressed')) === 'false' && /Couldn’t save/.test(await page.innerText('#kdStatus')));
    await page.evaluate(() => window.__failIds.clear());
    await page.click('[data-chore="h3"]'); await page.waitForTimeout(300);
    ok('…and works on the next try (one-off chore marked done)', (await page.getAttribute('[data-chore="h3"]', 'aria-pressed')) === 'true' && JSON.parse(await page.evaluate(() => window.__updates.slice(-1)[0].patch.value)).x === 1 && /Live/.test(await page.innerText('#kdStatus')));
    // a change made on a phone shows up on the next refresh
    await page.evaluate(() => { window.__db.shopping_items.push({ user_id: 'u1', id: 's3', name: 'Eggs', checked: false, created_at: '2026-01-01T00:00:03Z', updated_at: '2026-01-01T00:00:00Z', deleted_at: null }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(400);
    ok('changes from phones appear on refresh (Stage 4 makes this instant)', /Eggs/.test(await page.innerText('.kd-shop')));
    // quick add while signed in on this device
    await page.click('[data-add="shop"]'); await page.fill('#kdAddName', 'Butter'); await page.press('#kdAddName', 'Enter'); await page.waitForTimeout(300);
    let ins = await page.evaluate(() => (window.__inserts || []).slice(-1)[0]);
    ok('signed in: + Add puts it on your (shared) shopping list', ins && ins.tbl === 'shopping_items' && ins.row.user_id === 'u1' && ins.row.name === 'Butter' && ins.row.circle_id === 'c1' && /^[0-9a-f-]{36}$/.test(ins.row.id), JSON.stringify(ins));
    await page.click('[data-sheet-close]'); await page.click('[data-add="event"]'); await page.fill('#kdAddTitle', 'Swimming'); await page.click('[data-day="2"]');
    await page.click('#kdSheet [data-form="event"] .kd-go'); await page.waitForTimeout(300);
    ins = await page.evaluate(() => (window.__inserts || []).slice(-1)[0]);
    const d2 = new Date(); d2.setDate(d2.getDate() + 2); const t2 = `${d2.getFullYear()}-${pad(d2.getMonth() + 1)}-${pad(d2.getDate())}`;
    ok('signed in: + Add on Coming up adds a private all-day event', ins && ins.tbl === 'appointments' && ins.row.title === 'Swimming' && ins.row.appt_date === t2 && ins.row.appt_time === null && !('circle_id' in ins.row), JSON.stringify(ins));
    ok('no page errors', !errors.length, errors.join(' | '));
    await ctx.close(); }
  { // not signed in and not paired → the pairing screen (Stage 5); ?sample still shows labelled sample data
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await ctx.route(/jsdelivr|open-meteo|supabase\.co/, (r) => r.abort());
    const page = await ctx.newPage(); await page.goto(base); await page.waitForTimeout(800);
    ok('not signed in: pairing screen, not sample data', (await page.isVisible('#kdPair')) && !/Feed the cat/.test(await page.innerText('.kd-card--chores')));
    await page.goto(base + '?sample'); await page.waitForTimeout(500);
    ok('?sample: sample data, labelled', /Sample data/.test(await page.innerText('#kdStatus')) && /Feed the cat/.test(await page.innerText('.kd-card--chores')) && !(await page.isVisible('#kdPair')));
    await ctx.close(); }
  { // signed in, but the internet is down at start-up → no sample data mixed in, says it's connecting
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); await ctx.route(/jsdelivr|open-meteo|supabase\.co/, (r) => r.abort());
    await ctx.addInitScript(() => localStorage.setItem('daymate:auth', '{"x":1}'));
    const page = await ctx.newPage(); await page.goto(base); await page.waitForTimeout(1200);
    ok('signed in but offline: "Connecting to Hivora…", and no sample chores', /Connecting to Hivora/.test(await page.innerText('#kdStatus')) && !/Feed the cat/.test(await page.innerText('.kd-card--chores')), await page.innerText('#kdStatus'));
    await ctx.close(); }
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
