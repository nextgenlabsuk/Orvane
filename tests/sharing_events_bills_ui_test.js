// Sharing events and bills: the Share switch in the sheet, the dots, and what a partner's item may change.   Run: node tests/sharing_events_bills_ui_test.js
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
  const setup = (eventsBills) => page.evaluate((eb) => {
    const { Store, Account } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Amy' }); DAYMATE.Modal.close('m-welcome');
    const now = new Date().toISOString(); const C = 'c1'; const t = new Date(); const p = (n) => String(n).padStart(2, '0'); const today = `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
    const base = { note: '', location: '', organisation: '', building: '', phone: '', parking: '', category: 'family', repeat: '', important: false, done: false, date: today, time: '', createdAt: now, updatedAt: now };
    Store.applyRemote([
      { col: 'reminders', id: 'e1', item: { ...base, id: 'e1', kind: 'event', title: 'Parents evening', tbl: 'appointments', circleId: C, ownerId: 'p' } },
      { col: 'reminders', id: 'b1', item: { ...base, id: 'b1', kind: 'bill', title: 'Council tax', tbl: 'reminders', circleId: C, ownerId: 'me' } },
      { col: 'reminders', id: 'e2', item: { ...base, id: 'e2', kind: 'event', title: 'Dentist', tbl: 'appointments' } },
    ]);
    Account.set({ circle: { id: C, members: [{ id: 'me', name: 'Amy', me: true }, { id: 'p', name: 'Ben', me: false }], inviteExpiresAt: '', eventsBills: eb } });
    window.location.hash = '#/planner';
  }, eventsBills);
  await setup(true);
  try { await page.waitForSelector('.pl-row', { timeout: 8000 }); } catch (e) { await page.evaluate(() => { window.location.hash = '#/home'; }); await page.waitForTimeout(300); await page.evaluate(() => { window.location.hash = '#/planner'; }); await page.waitForSelector('.pl-row', { timeout: 60000 }); }
  const dots = await page.$$eval('.pl-row', (rows) => rows.map((r) => [r.querySelector('.pl-body strong').innerText.trim(), (r.querySelector('.shared-dot') || {}).ariaLabel || '']));
  ok('calendar: Ben\'s event shows "Added by Ben", my shared bill "Shared with Ben", my private event none', JSON.stringify(dots.sort()) === JSON.stringify([['Council tax', 'Shared with Ben'], ['Dentist', ''], ['Parents evening', 'Added by Ben']].sort()), JSON.stringify(dots));

  // my own event: the Share switch is there, off, and saving it marks the item shared
  await page.evaluate(() => document.querySelector('.pl-row[data-id=e2] .pl-body').click());
  await page.waitForSelector('#m-reminder:not([hidden])');
  ok('the sheet offers "Share with Ben", off for a private event', (await page.innerText('#reminderShareText')) === 'Share with Ben' && !(await page.isChecked('#reminderShare')));
  await page.evaluate(() => { const b = document.querySelector('#reminderShare'); b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#reminderForm').requestSubmit(); });
  await page.waitForFunction(() => DAYMATE.Store.get('reminders', 'e2').circleId === 'c1');
  ok('switching it on shares that one event only', await page.evaluate(() => DAYMATE.Store.state.reminders.filter((r) => r.circleId === 'c1' && r.ownerId !== 'p').map((r) => r.id).sort().join()) === 'b1,e2');
  await page.waitForTimeout(1200);

  // switching it off again
  await page.evaluate(() => DAYMATE.Modal.isOpen && 0); await page.evaluate(() => document.querySelector('.pl-row[data-id=e2] .pl-body').click());
  await page.waitForSelector('#m-reminder:not([hidden])');
  ok('it shows as on when reopened', await page.isChecked('#reminderShare'));
  await page.evaluate(() => { document.querySelector('#reminderShare').checked = false; document.querySelector('#reminderForm').requestSubmit(); });
  await page.waitForFunction(() => !DAYMATE.Store.get('reminders', 'e2').circleId);
  ok('switching it off makes it private again', true);
  await page.waitForTimeout(1200);

  // Ben's event: shown as Ben's, can't be un-shared or turned into another kind, but can be edited
  await page.evaluate(() => document.querySelector('.pl-row[data-id=e1] .pl-body').click());
  await page.waitForSelector('#m-reminder:not([hidden])');
  ok('Ben\'s item: the switch is locked and says who shared it', (await page.innerText('#reminderShareText')) === 'Shared by Ben' && await page.isDisabled('#reminderShare') && await page.isChecked('#reminderShare'));
  ok('Ben\'s item: the type cannot be changed', await page.$$eval('#reminderForm input[name=kind]', (r) => r.every((x) => x.disabled)));
  await page.evaluate(() => { document.querySelector('#reminderTitle').value = 'Parents evening (moved)'; document.querySelector('#reminderForm').requestSubmit(); });
  await page.waitForFunction(() => DAYMATE.Store.get('reminders', 'e1').title === 'Parents evening (moved)');
  const e1 = await page.evaluate(() => { const r = DAYMATE.Store.get('reminders', 'e1'); return [r.circleId, r.ownerId, r.kind]; });
  ok('editing it keeps it Ben\'s, shared and the same type', JSON.stringify(e1) === JSON.stringify(['c1', 'p', 'event']), JSON.stringify(e1));
  await page.waitForTimeout(1200);

  // after closing and reopening the app, a shared event still knows whose it is
  await page.waitForTimeout(600); await page.reload(); await page.waitForFunction(() => window.DAYMATE && DAYMATE.Store.state.reminders.length);
  const after = await page.evaluate(() => DAYMATE.Store.state.reminders.map((r) => [r.id, r.circleId || '', r.ownerId || '']).sort().join('|'));
  ok('after a reload the shared events and bills keep their circle and owner', after === 'b1,c1,me|e1,c1,p|e2,,', after);
  await page.evaluate(() => DAYMATE.Account.set({ circle: { id: 'c1', members: [{ id: 'me', name: 'Amy', me: true }, { id: 'p', name: 'Ben', me: false }], inviteExpiresAt: '', eventsBills: true } }));

  // the Money page shows the dot on a shared bill
  await page.evaluate(() => { window.location.hash = '#/money'; });
  await page.waitForSelector('[data-action="mn-tab"][data-tab="bills"]', { timeout: 30000 }); await page.click('[data-action="mn-tab"][data-tab="bills"]');
  await page.waitForSelector('.mn-row', { timeout: 20000 });
  ok('Money: the shared bill has its dot', (await page.$$eval('.mn-row .shared-dot', (e) => e.map((x) => x.ariaLabel))).join() === 'Shared with Ben');

  // a database that cannot share events yet: no switch
  await page.evaluate(() => DAYMATE.Account.set({ circle: { id: 'c1', members: [{ id: 'me', name: 'Amy', me: true }, { id: 'p', name: 'Ben', me: false }], inviteExpiresAt: '', eventsBills: false } }));
  await page.evaluate(() => { window.location.hash = '#/planner'; }); await page.waitForSelector('.pl-row', { timeout: 20000 });
  await page.evaluate(() => document.querySelector('.pl-row[data-id=e2] .pl-body').click());
  await page.waitForSelector('#m-reminder:not([hidden])');
  ok('without database support the sheet shows no Share switch', await page.$eval('#reminderShareRow', (e) => e.hidden));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
