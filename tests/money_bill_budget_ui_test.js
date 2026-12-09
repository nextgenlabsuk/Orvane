// Money 0.53.0: a bill picks a budget category (Edit bill sheet, amount sheet, quick add) and counts there once paid.   Run: node tests/money_bill_budget_ui_test.js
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
  const today = await page.evaluate(() => DAYMATE.helpers.todayStr());
  await page.evaluate((today) => {
    const { Store } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Luke' }); DAYMATE.Modal.close('m-welcome');
    const car = Store.add('reminders', { title: 'Go Skippy', kind: 'bill', category: 'personal', repeat: '', important: false, date: today, time: '', note: '', done: false });
    Store.add('household', { kind: 'amount', title: car.id, text: '', pence: 5101 });
    Store.add('reminders', { title: 'Window cleaner', kind: 'bill', category: 'bills', repeat: '', important: false, date: today, time: '', note: '', done: false });
    window.__car = car.id;
  }, today);

  // Edit bill sheet: Budget category replaces Personal / Family / Work
  await page.evaluate(() => DAYMATE.views.openReminderSheet(window.__car)); await page.waitForSelector('#m-reminder.is-open');
  ok('Edit bill hides the Personal/Family category', !(await page.isVisible('#reminderCategory')));
  ok('Edit bill shows Budget category, Bills by default', await page.isVisible('#reminderBudgetCat') && (await page.inputValue('#reminderBudgetCat')) === 'bills');
  const opts = await page.$$eval('#reminderBudgetCat option', (o) => o.map((x) => x.textContent));
  ok('it lists the budget categories', opts.join() === 'Food & drink,Bills,Transport,Home,Kids,Fun,Health,Other', opts.join());
  await page.selectOption('#reminderBudgetCat', 'transport'); await page.click('#reminderSave'); await page.waitForTimeout(300);
  const saved = await page.evaluate(() => { const S = DAYMATE.Store.state; return { bc: S.household.find((h) => h.kind === 'amount' && h.title === window.__car).bc, cat: S.reminders.find((r) => r.id === window.__car).category }; });
  ok('saving keeps Transport on the bill amount', saved.bc === 'transport' && saved.cat === 'bills', JSON.stringify(saved));
  // Switching the kind back to Reminder brings the old category back
  await page.evaluate(() => DAYMATE.views.openReminderSheet('')); await page.waitForSelector('#m-reminder.is-open');
  ok('a new reminder still shows Personal/Family', await page.isVisible('#reminderCategory') && !(await page.isVisible('#reminderBudgetCat')));
  await page.evaluate(() => DAYMATE.Modal.close('m-reminder')); await page.waitForTimeout(300);
  // A bill with no amount: picker locked with a hint
  const wc = await page.evaluate(() => DAYMATE.Store.state.reminders.find((r) => r.title === 'Window cleaner').id);
  await page.evaluate((id) => DAYMATE.views.openReminderSheet(id), wc); await page.waitForSelector('#m-reminder.is-open');
  ok('no amount: picker is locked and explains why', await page.isDisabled('#reminderBudgetCat') && /Add (an|the) amount/.test(await page.textContent('#reminderBudgetHint')));
  await page.evaluate(() => DAYMATE.Modal.close('m-reminder')); await page.waitForTimeout(300);

  // Budget: paid Go Skippy counts under Transport, not Bills
  await page.evaluate(() => { DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } }); });
  await page.evaluate(() => { DAYMATE.Store.update('reminders', window.__car, { done: true }); window.location.hash = '#/money'; }); await page.waitForTimeout(500);
  await page.click('[data-action="mn-tab"][data-tab="budget"]'); await page.waitForTimeout(400);
  const spent = await page.evaluate(() => ({ t: document.querySelector('.mn-cat[data-cat="transport"]').textContent, b: document.querySelector('.mn-cat[data-cat="bills"]').textContent }));
  ok('paid bill counts under Transport', /£51\.01/.test(spent.t) && !/£51\.01/.test(spent.b), JSON.stringify(spent));

  // Quick add: picks guess the category; the amount sheet shows and saves it
  // Quick add opens from the Money page's "Money out" button (tapped here through the same action)
  await page.evaluate(() => { const b = document.createElement('button'); b.dataset.action = 'mn-add'; b.dataset.dir = 'out'; document.querySelector('#view-money').appendChild(b); b.click(); b.remove(); });
  await page.waitForSelector('#m-mnadd.is-open');
  ok('quick add starts on Bills', (await page.inputValue('#mnAddBc')) === 'bills');
  await page.click('[data-action="mn-add-pick"][data-name="Netflix"]');
  ok('Netflix pick suggests Fun', (await page.inputValue('#mnAddBc')) === 'fun');
  await page.fill('#mnAddAmount', '10.99'); await page.click('#mnAddSave'); await page.waitForTimeout(400);
  const nf = await page.evaluate(() => { const S = DAYMATE.Store.state; const b = S.reminders.find((r) => r.title === 'Netflix'); return S.household.find((h) => h.kind === 'amount' && h.title === b.id); });
  ok('quick add saves Fun with the amount', nf && nf.bc === 'fun' && nf.pence === 1099, JSON.stringify(nf));
  await page.evaluate(() => { const S = DAYMATE.Store.state; window.__nf = S.reminders.find((r) => r.title === 'Netflix').id; });
  await page.click('[data-action="mn-tab"][data-tab="bills"]'); await page.waitForTimeout(300);
  await page.click(`[data-id="${await page.evaluate(() => window.__nf)}"] [data-action="mn-amount"]`); await page.waitForSelector('#m-money.is-open');
  ok('amount sheet shows the category', (await page.inputValue('#mnBc')) === 'fun');
  await page.selectOption('#mnBc', 'kids'); await page.click('#mnForm button[type=submit]'); await page.waitForTimeout(300);
  ok('amount sheet saves a new category', await page.evaluate(() => DAYMATE.Store.state.household.find((h) => h.kind === 'amount' && h.title === window.__nf).bc === 'kids'));

  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
