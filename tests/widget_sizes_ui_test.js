// 0.65.0: every Home widget can be Medium (compact) or Large; Medium lists cap at 3 with "+ N more"; Small widgets fit. Run: node tests/widget_sizes_ui_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  ← ' + d}`); };
const wait = (p, ms = 300) => p.waitForTimeout(ms);
const go = async (p, h) => { await p.evaluate((h) => { location.hash = h; }, h); await wait(p, 500); };

async function boot(browser, base, o = {}) {
  const ctx = await browser.newContext({ viewport: o.vp || { width: 390, height: 844 }, hasTouch: !!o.touch, isMobile: !!o.touch, colorScheme: o.scheme || 'dark' });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript((o) => { try { localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); localStorage.setItem('daymate:consent', '{"analytics":false}');
    if (o.theme && !sessionStorage.getItem('seeded')) { localStorage.setItem('daymate:theme', o.theme); sessionStorage.setItem('seeded', '1'); } } catch (_) {} }, o);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await wait(page, 700);
  await page.evaluate(() => { const S = DAYMATE.Store; const d = DAYMATE.helpers.todayStr();
    ['Call the bank', 'Book MOT', 'Buy a card'].forEach((t, i) => S.add('tasks', { title: t, priority: 'medium', category: 'personal', repeat: '', date: d, time: i === 0 ? '15:30' : '', completed: false, completedOn: '', completedAt: '' }));
    ['Milk', 'Bread', 'Eggs', 'Tea', 'Rice'].forEach((n) => S.add('shopping', { name: n, quantity: '', category: 'other', checked: false }));
    for (let i = 1; i <= 4; i++) S.add('reminders', { kind: 'event', title: 'Meeting ' + i, date: d, time: `0${i}:00`, note: '', location: '', done: false, category: 'personal', repeat: '', important: false }); });
  await go(page, '#/home');
  const cdp = o.touch ? await ctx.newCDPSession(page) : null;
  return { ctx, page, errors, cdp };
}
const order = (p) => p.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => e.dataset.wid));
const editing = (p) => p.evaluate(() => document.body.classList.contains('is-editing-home'));
const menuOpen = (p) => p.evaluate(() => !document.getElementById('hwMenu').hidden);
const selectedId = (p) => p.evaluate(() => (document.querySelector('#homeWidgets .hw-item.is-selected') || {}).dataset?.wid || null);
const rect = (p, sel) => p.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.right, b: r.bottom }; }, sel);
const center = async (p, sel) => { await p.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), sel); await wait(p, 120); return rect(p, sel); };
const P = (p) => p.evaluate(() => JSON.parse(JSON.stringify(DAYMATE.Store.state.settings.personalisation || {})));
const noHScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const overlaps = (p) => p.evaluate(() => { const r = [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => e.getBoundingClientRect()); let bad = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad++; } return bad; });
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y), id: 1 }] });
const cancelEdit = async (p) => { if (await editing(p)) { await p.click('#hwBar [data-action="hw-cancel"]'); await wait(p, 300); } };
const setSize = async (p, id, s) => { await p.evaluate((id) => document.querySelector(`#homeWidgets [data-wid="${id}"]`).scrollIntoView({ block: 'center' }), id); await wait(p, 350); await p.click(`#homeWidgets [data-wid="${id}"] .hw-sel`, { position: { x: 30, y: 30 } }); await wait(p, 120); if (!(await menuOpen(p)) || (await selectedId(p)) !== id) { await p.click(`#homeWidgets [data-wid="${id}"] .hw-sel`, { position: { x: 30, y: 30 } }); await wait(p, 120); }
  if ((await p.getAttribute('#hwMenu .hw-menu__body', 'data-view')) !== 'resize') await p.click('#hwMenu [data-action="hw-menu-resize"]'); await p.click(`#hwMenu [data-action="hw-setsize"][data-size="${s}"]`); await wait(p, 250); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const { ctx, page, errors } = await boot(browser, base, { theme: 'light' });
  await page.evaluate(() => { const S = DAYMATE.Store; const d = DAYMATE.helpers.todayStr();
    ['Post the parcel', 'Clean the oven', 'Ring school'].forEach((t) => S.add('tasks', { title: t, priority: 'low', category: 'personal', repeat: '', date: d, time: '', completed: false, completedOn: '', completedAt: '' }));
    S.add('reminders', { kind: 'event', title: "Sam's Nativity (Rec/Yr1) - BOOKED", date: d, time: '23:50', note: '', location: 'Hunslet Carr Primary School', done: false, category: 'family', repeat: '', important: false }); });
  await go(page, '#/home'); await wait(page, 400);
  const H = (id) => page.evaluate((id) => document.querySelector(`#homeWidgets [data-wid="${id}"]`).getBoundingClientRect().height, id);

  // the resize menu offers Medium and Large on a phone, for every widget
  await page.evaluate(() => DAYMATE.Store.setSettings({ personalisation: {} })); await wait(page, 300);
  const ovL = await H('overview');
  await page.focus('[data-action="hw-edit"]'); await page.click('[data-action="hw-edit"]'); await wait(page, 400);
  await setSize(page, 'overview', 'm');
  const segs = await page.$$eval('#hwMenu [data-action="hw-setsize"]', (b) => b.map((x) => x.dataset.size + ':' + x.getAttribute('aria-pressed')));
  ok('phone: the Daily overview offers Medium and Large', segs.join() === 'm:true,l:false', segs.join());
  await page.click('[data-action="hw-save"]'); await wait(page, 400);
  ok('Medium is saved', (await P(page)).layout && (await P(page)).layout.sizes.overview === 'm', JSON.stringify((await P(page)).layout));
  const ovM = await H('overview');
  ok('Medium Daily overview is much shorter than Large', ovM < ovL * 0.6, `${ovM} vs ${ovL}`);
  ok('Medium overview keeps the numbers and the ring', await page.isVisible('#ovRemaining') && await page.isVisible('#ovRing') && !(await page.isVisible('#ovMessage')));

  // every widget accepts Medium
  const all = ['today', 'overview', 'weather', 'quick', 'ask', 'schedule', 'tasks', 'upcoming', 'shopping', 'summary', 'household', 'wellbeing', 'routines', 'notes'];
  await page.evaluate((all) => DAYMATE.Store.setSettings({ personalisation: { layout: { order: all, hidden: [], sizes: Object.fromEntries(all.map((k) => [k, 'm'])) } } }), all); await wait(page, 600);
  const sizes = await page.$$eval('#homeWidgets > .hw-item:not([hidden])', (n) => n.map((e) => e.dataset.size));
  ok('every widget can be Medium', sizes.length === all.length && sizes.every((s) => s === 'm'), sizes.join());
  ok('all Medium: no overlaps, no sideways scroll', (await overlaps(page)) === 0 && await noHScroll(page));

  // Medium lists: first 3 and "+ N more" that opens the rest
  const vis = (sel) => page.$$eval(sel, (n) => n.filter((e) => e.offsetParent !== null).length);
  ok('Medium My day shows 3 tasks', await vis('#taskList > .task') === 3, String(await vis('#taskList > .task')));
  const more = await page.textContent('#homeWidgets [data-wid="tasks"] .hw-more').catch(() => '');
  ok('… with a "+ N more" button', /^\+ 3 more$/.test(more), more);
  await page.click('#homeWidgets [data-wid="tasks"] .hw-more'); await wait(page, 200);
  ok('"+ N more" shows every task', await vis('#taskList > .task') === 6 && !(await page.$('#homeWidgets [data-wid="tasks"] .hw-more')));
  ok('Medium Upcoming shows 3 with "+ N more"', await vis('#upcomingList .up') === 3 && !!(await page.$('#homeWidgets [data-wid="upcoming"] .hw-more')));
  ok('Medium hides map buttons in Upcoming and Schedule', !(await vis('#homeWidgets [data-wid="upcoming"] .mapbtn')) && !(await vis('#homeWidgets [data-wid="schedule"] .mapbtn')));
  ok('Medium Schedule shows 3', await vis('#homeWidgets [data-wid="schedule"] .timeline__item') === 3);
  await page.evaluate(() => { const S = DAYMATE.Store; S.add('tasks', { title: 'One more', priority: 'low', category: 'personal', repeat: '', date: DAYMATE.helpers.todayStr(), time: '', completed: false, completedOn: '', completedAt: '' }); }); await wait(page, 300);
  ok('an opened list stays open while it updates', await vis('#taskList > .task') === 7);

  // Large is unchanged: everything shows
  await page.evaluate(() => DAYMATE.Store.setSettings({ personalisation: {} })); await wait(page, 600);
  ok('Large shows every task, filters and no "+ more"', await vis('#taskList > .task') === 7 && await page.isVisible('#taskFilter') && !(await page.$('#homeWidgets .hw-more')));

  // Small (half width): nothing spills out
  await page.evaluate(() => DAYMATE.Store.setSettings({ personalisation: { layout: { order: ['overview', 'shopping', 'weather', 'schedule'], hidden: [], sizes: { shopping: 's', weather: 's', schedule: 's' } } } })); await wait(page, 600);
  const spill = await page.evaluate(() => ['shopping', 'weather', 'schedule'].map((id) => { const w = document.querySelector(`#homeWidgets [data-wid="${id}"]`); const r = w.getBoundingClientRect(); return [...w.querySelectorAll('*')].filter((e) => { const q = e.getBoundingClientRect(); return q.width && e.offsetParent !== null && (q.right > r.right + 1 || q.left < r.left - 1); }).length; }));
  ok('Small shopping, weather and schedule keep everything inside', spill.every((n) => n === 0), spill.join());
  const tl = await page.evaluate(() => { const t = document.querySelector('#homeWidgets [data-wid="schedule"] .timeline__item:last-child'); const a = t.querySelector('.timeline__time').getBoundingClientRect(), b = t.querySelector('.timeline__card').getBoundingClientRect(); return a.bottom <= b.top + 1; });
  ok('Small schedule: the time sits above the card, not on top of it', tl);
  ok('Small shopping lists its items', await vis('#homeWidgets [data-wid="shopping"] .shopmini li') === 2);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close(); await browser.close(); server.close();
  const f = results.filter((r) => !r).length; console.log(`widget_sizes_ui: ${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
})();
