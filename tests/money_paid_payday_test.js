// Bills: Paid button, mark all paid, Undo; and the payday money month. Run: node tests/money_paid_payday_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  await ctx.route(/open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); localStorage.setItem('daymate:theme', 'dark'); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Alex', onboarded: true }); const g = document.getElementById('authGate'); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); }); await page.waitForTimeout(500);
  const go = async (h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(500); };
  const day = (n) => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);

  const add = (o) => page.evaluate((o) => DAYMATE.Store.add('reminders', { time: '', note: '', category: 'bills', repeat: '', important: false, done: false, kind: 'bill', ...o }).id, o);
  const bills = () => go('#/money').then(() => page.click('[data-action="mn-tab"][data-tab="bills"]')).then(() => page.waitForTimeout(400));
  const rid = await add({ title: 'Ring', date: await day(-3), repeat: 'monthly' });
  await add({ title: 'Skippy', date: await day(-1) });
  await add({ title: 'Rent', date: await day(7) });
  await bills();

  // labelled Paid chip
  ok('each unpaid bill has a "Mark paid" button', (await page.$$eval('.mn-row [data-action="mn-paid"]', (b) => b.filter((x) => x.textContent.trim() === 'Mark paid').length)) === 3);
  ok('Overdue has "All paid" when 2+ are overdue', !!(await page.$('.mn-sec--overdue [data-action="mn-paid-all"]')));

  // one bill: repeating Ring rolls on, Undo removes the new copy
  await page.click('.mn-row:has-text("Ring") [data-action="mn-paid"]'); await page.waitForTimeout(400);
  ok('Ring moves to Paid', !!(await page.$('.mn-sec--paid')) && await page.evaluate((id) => DAYMATE.Store.get('reminders', id).done === true, rid));
  ok('the next Ring payment was created', await page.evaluate(() => DAYMATE.Store.state.reminders.filter((r) => r.title === 'Ring').length === 2));
  ok('toast says marked as paid, with Undo', /Ring marked as paid/.test(await page.textContent('body')) && !!(await page.$('.toast button, [class*="toast"] button')));
  await page.click('.toast button, [class*="toast"] button'); await page.waitForTimeout(400);
  ok('Undo puts Ring back to overdue and removes the new copy', await page.evaluate((id) => DAYMATE.Store.get('reminders', id).done === false && DAYMATE.Store.state.reminders.filter((r) => r.title === 'Ring').length === 1, rid));

  // all overdue at once
  await page.click('[data-action="mn-paid-all"]'); await page.waitForTimeout(400);
  ok('All paid clears the Overdue section', !(await page.$('.mn-sec--overdue')) && /2 bills marked as paid/.test(await page.textContent('body')));
  ok('Rent (not overdue) is untouched', await page.evaluate(() => DAYMATE.Store.state.reminders.find((r) => r.title === 'Rent').done === false));
  // tap a paid chip to undo it
  ok('a paid bill shows a Paid tick and an Undo button', /Paid/.test(await page.textContent('.mn-row--paid:has-text("Skippy") .mn-paidtag')) && (await page.textContent('.mn-row--paid:has-text("Skippy") [data-action="mn-paid"]')).trim() === 'Undo');
  await page.click('.mn-row--paid:has-text("Skippy") [data-action="mn-paid"]'); await page.waitForTimeout(400);
  ok('Undo on a paid bill marks it not paid again', await page.evaluate(() => DAYMATE.Store.state.reminders.find((r) => r.title === 'Skippy').done === false));

  // payday: nudge from a monthly wage
  let payDate = await day(-5); if (payDate.endsWith('-01')) payDate = await day(-6);   // a payday a few days ago (never the 1st), so "today" is inside its money month
  const pd = Number(payDate.slice(8, 10));
  await page.evaluate((d) => DAYMATE.Store.add('household', { kind: 'income', title: 'Wages', text: '', pence: 150000, freq: 'monthly', date: d }), payDate);
  await go('#/money'); await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(400);
  ok('Overview suggests starting the month on payday', !!(await page.$('[data-action="mn-payday-use"]')) && new RegExp(`Paid on the ${pd}`).test(await page.textContent('#view-money')), (await page.textContent('#view-money')).slice(0, 200));
  ok('Money month row shows the calendar month', /1st to end of month/.test(await page.textContent('.mn-pdrow')));
  await page.click('[data-action="mn-payday-use"]'); await page.waitForTimeout(400);
  ok('using it saves the pay day in the synced settings', await page.evaluate((d) => DAYMATE.Store.state.settings.personalisation.payDay === d, pd));
  ok('nudge is gone and the row shows payday', !(await page.$('[data-action="mn-payday-use"]')) && /payday/.test(await page.textContent('.mn-pdrow')));
  const label = await page.textContent('.mn-month strong');
  ok('month bar shows a payday-to-payday range', / – /.test(label) && label.startsWith(String(pd)), label);
  ok('the wage counts once in this money month', /\+£1,500\.00/.test(await page.textContent('#view-money')) && /1 payment expected/.test(await page.textContent('#view-money')), (await page.textContent('.mn-ov')));
  ok('hero says "by payday" wording', /Left after bills|Left by payday|Short by payday|Safe to spend until payday|Short before payday/.test(await page.textContent('.mn-hero')));
  await page.click('[data-action="mn-month"][data-n="1"]'); await page.waitForTimeout(300);
  ok('next money month moves the range on a month', (await page.textContent('.mn-month strong')) !== label);
  await page.click('[data-action="mn-month"][data-n="-1"]'); await page.waitForTimeout(300);   // back to this money month (Bills follows the arrows from 0.52.0)
  await page.click('[data-action="mn-tab"][data-tab="bills"]'); await page.waitForTimeout(300);
  ok('Bills summary says "by <date>" instead of a month name', /Still to pay by \d/.test(await page.textContent('.mn-sum')), await page.textContent('.mn-sum'));

  // the sheet: back to the calendar month
  await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(300);
  await page.click('[data-action="mn-payday"]'); await page.waitForSelector('#m-payday.is-open');
  ok('sheet shows the current pay day and a preview', (await page.inputValue('#mnPdDay')) === String(pd) && /This money month:/.test(await page.textContent('#mnPdHint')));
  await page.selectOption('#mnPdDay', '1'); await page.click('#mnPdForm button[type=submit]'); await page.waitForTimeout(400);
  ok('back to the calendar month', await page.evaluate(() => DAYMATE.Store.state.settings.personalisation.payDay === 1) && !/ – /.test(await page.textContent('.mn-month strong')));
  ok('nudge stays away after a choice', !(await page.$('[data-action="mn-payday-use"]')));
  // pay added with NEXT month's date still counts in the money month running now
  await page.evaluate(() => { const S = DAYMATE.Store; S.state.household.filter((h) => h.kind === 'income').forEach((h) => S.remove('household', h.id)); });
  const next = await day(7), nd = Number(next.slice(8, 10));
  if (nd > 1 && nd <= 28) {
    await page.evaluate((d) => DAYMATE.Store.add('household', { kind: 'income', title: 'Wages', text: '', pence: 150000, freq: 'monthly', date: d }), next);
    await page.evaluate((d) => { const p = DAYMATE.Store.state.settings.personalisation; DAYMATE.Store.setSettings({ personalisation: { ...p, payDay: d } }); }, nd);
    await go('#/money'); await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(400);
    ok('opens on the money month running now, and last payday\'s wage counts', /\+£1,500\.00/.test(await page.textContent('.mn-ov')) && /1 payment expected/.test(await page.textContent('.mn-ov')), (await page.textContent('.mn-month strong')) + ' ' + (await page.textContent('.mn-ov')));
  }
  ok('no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  ok('no page errors', errors.length === 0, errors.join('|'));
  await browser.close(); server.close();
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
