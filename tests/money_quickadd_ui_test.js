// Money 0.48.0: first-time setup, quick add (bill + amount + direct debit), direct debits ticking themselves, How Money works.   Run: node tests/money_quickadd_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const SHOTS = process.env.SHOTS || ''; const shot = (page, name, opts = {}) => (SHOTS ? page.screenshot({ path: require('path').join(SHOTS, name), ...opts }) : Promise.resolve());   // screenshots only when SHOTS=/some/folder is set
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { const { Store } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Amy' }); DAYMATE.Modal.close('m-welcome'); window.location.hash = '#/money'; });
  await page.waitForSelector('.mn-setup'); await page.waitForTimeout(300);
  ok('empty Money shows the 3-step setup', (await page.$$('.mn-setup__step')).length === 3 && /Set up Money in 3 steps/.test(await page.textContent('.mn-setup')));
  ok('no safe-to-spend hero before any pay', !/Safe to spend/.test(await page.textContent('#view-money')));
  await shot(page, 'money-setup.png', { fullPage: true });
  // Skip the payday step
  await page.click('[data-action="mn-setup-skip"]'); await page.waitForTimeout(250);
  ok('skipping payday ticks step 1', await page.evaluate(() => document.querySelectorAll('.mn-setup__step')[0].classList.contains('is-done')));
  // How Money works
  await page.click('.mn-setup [data-action="mn-help"]'); await page.waitForSelector('#m-mnhelp.is-open');
  ok('How Money works opens', /cover every bill until the next pay/.test(await page.textContent('#m-mnhelp')));
  await page.click('#m-mnhelp [data-action="close-modal"].icon-btn'); await page.waitForTimeout(300);
  // Quick add: money in -> pay sheet prefilled
  await page.click('.mn-setup [data-action="mn-add"][data-dir="in"]'); await page.waitForSelector('#m-mnadd.is-open');
  ok('Add pay opens quick add on Money in', await page.isVisible('#mnAddIn') && !(await page.isVisible('#mnAddOut')));
  await page.click('[data-action="mn-add-pay"][data-name="Child benefit"]'); await page.waitForSelector('#m-income.is-open');
  ok('picking Child benefit opens the pay sheet, named, every 4 weeks', (await page.inputValue('#mnIcName')) === 'Child benefit' && (await page.inputValue('#mnIcFreq')) === 'fourweekly');
  await page.fill('#mnIcAmount', '102.20'); await page.click('#mnIcSave'); await page.waitForTimeout(300);
  ok('pay saved', await page.evaluate(() => DAYMATE.Store.state.household.some((h) => h.kind === 'income' && h.title === 'Child benefit' && h.pence === 10220)));
  // Quick add: money out with a pick, amount, direct debit, due yesterday -> ticks itself straight away
  await page.click('.mn-setup [data-action="mn-add"][data-dir="out"]'); await page.waitForSelector('#m-mnadd.is-open');
  await page.click('[data-action="mn-add-pick"][data-name="Council tax"]');
  ok('pick fills name, monthly, direct debit', (await page.inputValue('#mnAddName')) === 'Council tax' && (await page.inputValue('#mnAddRepeat')) === 'monthly' && await page.isChecked('#mnAddDd'));
  ok('amount box has focus after a pick', await page.evaluate(() => document.activeElement && document.activeElement.id === 'mnAddAmount'));
  const y = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  await page.fill('#mnAddAmount', '142'); await page.fill('#mnAddDate', y);
  await page.click('#mnAddSave'); await page.waitForTimeout(500);
  const st = await page.evaluate(() => { const S = DAYMATE.Store.state; const bills = S.reminders.filter((r) => r.kind === 'bill' && r.title === 'Council tax'); const amt = S.household.filter((h) => h.kind === 'amount'); return { n: bills.length, done: bills.filter((b) => b.done).length, amt: amt.map((a) => a.pence + ':' + !!a.dd) }; });
  ok('bill + amount + direct debit saved in one go', st.amt.join() === '14200:true', JSON.stringify(st));
  ok('due yesterday by direct debit: marked paid and the next one lined up', st.n === 2 && st.done === 1, JSON.stringify(st));
  ok('setup card gone once pay and a bill exist', !(await page.$('.mn-setup')));
  // Bills tab shows the tag; the next payment inherits it
  await page.click('[data-action="mn-tab"][data-tab="bills"]'); await page.waitForTimeout(300);
  ok('Bills tab shows Direct debit', /Direct debit/.test(await page.textContent('#view-money')));
  // Amount sheet: the switch reflects and saves
  await page.click('[data-action="mn-month"][data-n="1"]'); await page.waitForTimeout(300);   // the next payment is in next month (0.52.0: Bills shows one month)
  await page.click('.mn-row--open [data-action="mn-amount"]'); await page.waitForSelector('#m-money.is-open');
  ok('amount sheet shows direct debit ticked (copied from last payment)', await page.isChecked('#mnDd'));
  await page.uncheck('#mnDd'); await page.click('#mnForm button[type=submit]'); await page.waitForTimeout(300);
  ok('unticking saves an own amount without direct debit', await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'amount' && !h.dd).length === 1));
  // Without an amount: bill still added, toast explains
  await page.click('[data-action="mn-add"][data-dir="out"]'); await page.waitForSelector('#m-mnadd.is-open');
  await page.fill('#mnAddName', 'Window cleaner'); await page.click('#mnAddSave'); await page.waitForTimeout(300);
  ok('bill without an amount is still added', await page.evaluate(() => DAYMATE.Store.state.reminders.some((r) => r.title === 'Window cleaner' && r.kind === 'bill')));
  // More options goes to the full form with the name kept
  await page.click('[data-action="mn-add"][data-dir="out"]'); await page.waitForSelector('#m-mnadd.is-open');
  await page.fill('#mnAddName', 'Dentist plan'); await page.click('#mnAddOut [data-action="mn-new"]'); await page.waitForSelector('#m-reminder.is-open');
  ok('More options opens the full bill form with the name', (await page.inputValue('#reminderTitle')) === 'Dentist plan' && await page.evaluate(() => document.querySelector('#reminderForm input[name=kind]:checked').value === 'bill'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(300);
  ok('Overview has the How Money works row', !!(await page.$('.mn-helprow')));
  const m = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  ok('no sideways scrolling', m.w <= m.c + 1, JSON.stringify(m));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await page.click('[data-action="mn-add"][data-dir="out"]'); await page.waitForSelector('#m-mnadd.is-open'); await page.click('[data-action="mn-add-pick"][data-name="Energy"]'); await page.fill('#mnAddAmount', '98'); await page.waitForTimeout(300);
  await shot(page, 'money-quickadd.png');
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
