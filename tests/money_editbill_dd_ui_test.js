// Edit bill form (0.57.0): every bill, old ones too, has Amount + "Paid by direct debit" + Budget category.
// Ticking Direct debit on an overdue bill ticks it off as paid. Clock fixed at Wed 9 Dec 2026.
// Run: node tests/money_editbill_dd_ui_test.js   (SHOTS=/tmp/dd saves a screenshot)
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app'), SHOTS = process.env.SHOTS || '';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  await ctx.clock.install({ time: new Date('2026-12-09T11:00:00') });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); });
  const wait = (ms = 400) => page.clock.runFor(ms);
  await wait(500);
  const add = (o) => page.evaluate((o) => DAYMATE.Store.add('reminders', { time: '', note: '', category: 'bills', repeat: '', important: false, done: false, kind: 'bill', ...o }).id, o);
  const oldId = await add({ title: 'Cabot financial', date: '2026-12-01', repeat: 'monthly' });   // an old bill, added before 0.57.0, no amount
  const amt = () => page.evaluate((id) => DAYMATE.Store.state.household.filter((h) => h.kind === 'amount' && h.title === id).map((h) => ({ p: h.pence, dd: !!h.dd, bc: h.bc || 'bills' })), oldId);
  await page.evaluate(() => { location.hash = '#/money'; }); await wait(600);
  await page.click('[data-action="mn-tab"][data-tab="bills"]'); await wait();
  await page.click(`#view-money [data-id="${oldId}"] [data-action="edit-reminder"]`); await wait(500);
  ok('Edit bill shows Amount and Paid by direct debit', await page.isVisible('#reminderAmount') && await page.isVisible('#reminderDdRow'));
  ok('without an amount, direct debit and budget are greyed out', await page.isDisabled('#reminderDd') && await page.isDisabled('#reminderBudgetCat'));
  await page.fill('#reminderAmount', '49.67'); await wait(100);
  ok('typing an amount turns them on', !(await page.isDisabled('#reminderDd')) && !(await page.isDisabled('#reminderBudgetCat')));
  await page.check('#reminderDd');
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/editbill.png`, fullPage: false }); }
  await page.click('#reminderForm button[type=submit]'); await wait(1200);
  ok('amount + direct debit saved on the bill', JSON.stringify(await amt()) === JSON.stringify([{ p: 4967, dd: true, bc: 'bills' }]), JSON.stringify(await amt()));
  const st = await page.evaluate((id) => { const b = DAYMATE.Store.get('reminders', id); const next = DAYMATE.Store.state.reminders.filter((r) => r.title === 'Cabot financial' && r.id !== id); return { done: b.done, next: next.map((n) => n.date) }; }, oldId);
  ok('overdue direct debit ticks itself off as paid, next one lined up for 1 Jan', st.done === true && st.next.join() === '2027-01-01', JSON.stringify(st));
  ok('Bills tab shows the Direct debit tag', /Direct debit/.test(await page.textContent('#view-money')));
  // reopen: the form shows what was saved
  await page.click(`#view-money [data-id="${oldId}"] [data-action="edit-reminder"]`); await wait(500);
  ok('reopening shows the amount and the tick', await page.inputValue('#reminderAmount') === '49.67' && await page.isChecked('#reminderDd'));
  await page.fill('#reminderAmount', 'abc'); await page.click('#reminderForm button[type=submit]'); await wait(300);
  ok('a bad amount is caught and the sheet stays open', /Enter an amount/.test(await page.textContent('#reminderAmountError')) && await page.isVisible('#m-reminder'));
  await page.fill('#reminderAmount', ''); await page.click('#reminderForm button[type=submit]'); await wait(500);
  ok('clearing the amount removes it (and the direct debit)', (await amt()).length === 0, JSON.stringify(await amt()));
  // a new bill from the full form works too
  await page.evaluate(() => DAYMATE.Store.add('reminders', { title: 'Water', kind: 'bill', category: 'bills', repeat: 'monthly', important: false, done: false, date: '2026-12-16', time: '', note: '' }));
  await wait(400);
  const wId = await page.evaluate(() => DAYMATE.Store.state.reminders.find((r) => r.title === 'Water').id);
  await page.click(`#view-money [data-id="${wId}"] [data-action="edit-reminder"]`); await wait(500);
  await page.fill('#reminderAmount', '55'); await page.check('#reminderDd'); await page.click('#reminderForm button[type=submit]'); await wait(800);
  ok('a future direct debit is saved but not ticked yet', await page.evaluate((id) => DAYMATE.Store.get('reminders', id).done, wId) === false);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter((r) => !r).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
