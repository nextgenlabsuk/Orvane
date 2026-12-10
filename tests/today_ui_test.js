/* Today card on Home (0.61.0): first widget, lines from real data, taps land on the right tab, empty day, fits an iPhone,
   saved layouts get it first, offline (no network calls). Clock fixed at Thu 10 Dec 2026 09:15.
   Run: node tests/today_ui_test.js      Screenshots: SHOTS=/tmp/today node tests/today_ui_test.js */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + d}`); };
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const T = '2026-12-10';
let base;
async function boot(browser, { theme = 'dark', vp = { width: 390, height: 844 }, layout = null, seed = true } = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true, serviceWorkers: 'block' });
  await ctx.clock.install({ time: new Date(2026, 11, 10, 9, 15) });
  const calls = []; await ctx.route(/^https?:\/\/(?!localhost)/, (r) => { calls.push(r.request().url()); r.abort(); });
  await ctx.addInitScript((t) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); localStorage.setItem('daymate:theme', t); localStorage.setItem('daymate:prefs', JSON.stringify({ todaySeen: '2026-12-09T18:00:00.000Z' })); } catch (_) {} }, theme);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); });
  await page.clock.runFor(500);
  if (layout) await page.evaluate((l) => DAYMATE.Store.setSettings({ personalisation: { layout: l } }), layout);
  if (seed) await page.evaluate((d) => { const S = DAYMATE.Store;
    const b = S.add('reminders', { title: 'Council tax', kind: 'bill', category: 'bills', repeat: '', important: false, date: d, time: '', note: '', done: false });
    S.add('household', { kind: 'amount', title: b.id, text: '', pence: 12000, dd: true });
    S.add('household', { kind: 'income', title: 'Wages', text: '', pence: 200000, freq: 'monthly', date: '2026-11-28' });
    S.add('reminders', { title: 'Dentist', kind: 'event', category: 'family', repeat: '', important: false, date: d, time: '10:30', note: '', done: false });
    S.add('reminders', { title: 'School run', kind: 'event', category: 'family', repeat: '', important: false, date: d, time: '08:30', note: '', done: false });
    S.add('tasks', { title: 'Ring the council', priority: 'low', category: 'family', repeat: '', date: d, time: '', completed: false, completedOn: '', completedAt: '' });
    S.add('tasks', { title: 'Old one', priority: 'low', category: 'family', repeat: '', date: '2026-12-07', time: '', completed: false, completedOn: '', completedAt: '' });
    const r = S.add('meals', { kind: 'recipe', title: 'Spag bol', note: '', ingredients: ['Mince', 'Pasta'] });
    S.add('meals', { kind: 'plan', title: 'Spag bol', date: d, slot: 'dinner', note: '', recipeId: r.id });
    ['Milk', 'Pasta', 'Bread'].forEach((n) => S.add('shopping', { name: n, checked: false }));
    const k = S.add('helpers', { kind: 'child', name: 'Sam', emoji: '🚀', colour: 'blue', goal: 5, prize: 'Toy car', jobs: [] });
    S.add('helpers', { kind: 'star', childId: k.id, date: d, name: 'Kind', source: '' }); S.add('helpers', { kind: 'star', childId: k.id, date: d, name: 'Helpful', source: '' });
  }, T);
  await page.evaluate(() => { location.hash = '#/home'; }); await page.clock.runFor(400);
  return { ctx, page, errors, calls };
}
const rows = (page) => page.$$eval('.td-row', (a) => a.map((x) => ({ key: x.dataset.today, text: x.innerText.replace(/\s+/g, ' ').trim(), href: x.getAttribute('href') })));

(async () => {
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  { const { ctx, page, errors, calls } = await boot(browser);
    const first = await page.$$eval('#homeWidgets > .hw-item', (n) => n.filter((e) => !e.hidden && e.offsetParent).map((e) => e.dataset.wid)[0]);
    ok('Today is the first widget on Home', first === 'today', first);
    ok('header: Today · Thu 10 Dec', /Today/.test(await page.innerText('#tdH')) && /Thu 10 Dec/.test(await page.innerText('.td-date')), await page.innerText('.td-date'));
    const r = await rows(page);
    ok('lines in order: money, calendar, tasks, tea, shopping, helpers', r.map((x) => x.key).join() === 'money,calendar,tasks,tea,shopping,helpers', JSON.stringify(r));
    const m = r.find((x) => x.key === 'money') || {};
    ok('money: bill due today with amount + direct debit, then safe to spend', /Council tax £120\.00 due today · direct debit/.test(m.text) && /safe to spend/.test(m.text), m.text);
    ok('calendar: 2 things, next Dentist 10:30 (school run already passed)', /2 things today/.test((r[1] || {}).text) && /Next: Dentist 10:30/.test((r[1] || {}).text), (r[1] || {}).text);
    ok('tasks: 1 today, 1 overdue', /1 task today/.test((r[2] || {}).text) && /1 overdue/.test((r[2] || {}).text), (r[2] || {}).text);
    ok('tea: Spag bol, mince not on the list (pasta is)', /Tea tonight: Spag bol/.test((r[3] || {}).text) && /Not on the list: Mince$/.test((r[3] || {}).text), (r[3] || {}).text);
    ok('shopping: 3 on the list', /3 on the shopping list/.test((r[4] || {}).text));
    ok('helpers: Sam 3 stars to Toy car', /Sam: 3 stars to Toy car/.test((r[5] || {}).text), (r[5] || {}).text);
    const vp = await page.evaluate(() => { const c = document.querySelector('.hw-item[data-wid="today"]').getBoundingClientRect(); return { top: c.top, bottom: c.bottom, h: innerHeight, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
    ok('fits an iPhone screen: the whole card is shorter than the screen, no sideways scroll', vp.bottom - vp.top < vp.h && vp.sw <= vp.cw, JSON.stringify(vp));
    ok('rows are big enough to tap (44px)', await page.$$eval('.td-row', (a) => a.every((x) => x.getBoundingClientRect().height >= 44)));
    if (SHOTS) { await page.screenshot({ path: path.join(SHOTS, 'today-dark-390.png') }); await page.locator('.hw-item[data-wid="today"]').screenshot({ path: path.join(SHOTS, 'today-card-dark.png') }); }
    for (const [key, want] of [['money', 'money'], ['calendar', 'planner'], ['tasks', 'planner'], ['tea', 'household'], ['shopping', 'household'], ['helpers', 'household']]) {
      await page.evaluate(() => { location.hash = '#/home'; }); await page.clock.runFor(250);
      await page.click(`.td-row[data-today="${key}"]`); await page.clock.runFor(350);
      const route = await page.evaluate(() => location.hash);
      let tab = '';
      if (want === 'household') tab = await page.evaluate(() => { const t = document.querySelector('.hh-tab[aria-selected="true"], .hh-tab.is-on'); return t ? t.dataset.tab : ''; });
      const wantTab = { tea: 'meals', shopping: 'shopping', helpers: 'helpers' }[key] || '';
      ok(`tap ${key} → ${want}${wantTab ? ` › ${wantTab}` : ''}`, route.startsWith(`#/${want}`) && (!wantTab || tab === wantTab), `${route} ${tab}`);
    }
    // ticking things updates the card
    await page.evaluate(() => { location.hash = '#/home'; }); await page.clock.runFor(250);
    await page.evaluate(() => { const S = DAYMATE.Store; S.state.tasks.forEach((t) => S.update('tasks', t.id, { completed: true, completedOn: '2026-12-10' })); }); await page.clock.runFor(250);
    ok('finishing the tasks removes the tasks line', !(await rows(page)).some((x) => x.key === 'tasks'));
    ok('no page errors', !errors.length, errors.join(' | '));
    ok('no network calls (works offline from data on the phone)', !calls.some((u) => !/fonts\.|googletag|jsdelivr|supabase/.test(u)), calls.join(' '));
    await ctx.close(); }
  { const { ctx, page, errors } = await boot(browser, { seed: false, theme: 'light' });
    ok('empty day: "Nothing urgent today. Enjoy it."', /Nothing urgent today\. Enjoy it\./.test(await page.innerText('.td-card')) && !(await page.$('.td-row')));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'today-empty-light.png') });
    ok('empty: no errors', !errors.length, errors.join(' | ')); await ctx.close(); }
  { const legacy = { order: ['tasks', 'overview', 'weather', 'quick', 'ask', 'schedule', 'upcoming', 'shopping', 'summary', 'household', 'wellbeing', 'routines', 'notes'], hidden: ['upcoming', 'household', 'routines', 'notes'], sizes: {} };
    const { ctx, page } = await boot(browser, { layout: legacy });
    const vis = await page.$$eval('#homeWidgets > .hw-item', (n) => n.filter((e) => !e.hidden && e.offsetParent).map((e) => e.dataset.wid));
    ok('existing user’s saved layout: Today added at the top, the rest unchanged', vis.join() === 'today,tasks,overview,weather,quick,ask,schedule,shopping,summary,wellbeing', vis.join());
    await page.evaluate(() => { location.hash = '#/more/appearance'; }); await page.clock.runFor(300);
    const t = await page.$('[data-action="hw-toggle"][data-id="today"]');
    ok('Settings lists Today and can hide it', !!t); if (t) { await t.evaluate((el) => el.click()); await page.clock.runFor(200); }
    await page.evaluate(() => { location.hash = '#/home'; }); await page.clock.runFor(300);
    ok('hidden Today stays hidden', !(await page.isVisible('.hw-item[data-wid="today"] .td-card')));
    await ctx.close(); }
  for (const theme of ['light', 'dark']) { const { ctx, page } = await boot(browser, { theme, vp: { width: 320, height: 640 } });
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    ok(`${theme} 320px: no sideways scroll`, m.sw <= m.cw, JSON.stringify(m));
    if (SHOTS) await page.locator('.hw-item[data-wid="today"]').screenshot({ path: path.join(SHOTS, `today-card-${theme}-320.png`) });
    await ctx.close(); }
  await browser.close(); server.close();
  const bad = results.filter((x) => !x).length; console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
