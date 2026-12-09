// Bills between paydays (0.52.0): the Bills tab shows one pay month, older unpaid bills go into one tap-to-open line,
// arrows step months, the end day and "Change dates" work. Clock fixed at Wed 9 Dec 2026, pay day the 14th (Luke's setup).
// Run: node tests/money_paymonth_ui_test.js   (SHOTS=/tmp/pm saves screenshots)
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
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); localStorage.setItem('daymate:theme', 'light'); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); });
  await page.clock.runFor(500);
  const add = (o) => page.evaluate((o) => DAYMATE.Store.add('reminders', { time: '', note: '', category: 'bills', repeat: '', important: false, done: false, kind: 'bill', ...o }).id, o);
  const wait = (ms = 400) => page.clock.runFor(ms);
  await page.evaluate(() => DAYMATE.Store.setSettings({ personalisation: { ...(DAYMATE.Store.state.settings.personalisation || {}), payDay: 14 } }));
  await add({ title: 'Old fine', date: '2026-11-10' });                 // before this payday, unpaid
  await add({ title: 'Cabot financial', date: '2026-11-23' });          // in this pay month, overdue
  await add({ title: 'Ring', date: '2026-12-11' });                     // due in 2 days
  await add({ title: 'Rent', date: '2026-12-14', repeat: 'monthly' });  // ON the next payday: next month
  await add({ title: 'Car tax', date: '2027-01-02' });                  // next month
  await page.evaluate(() => { location.hash = '#/money'; }); await wait(600);
  await page.click('[data-action="mn-tab"][data-tab="bills"]'); await wait();
  const txt = () => page.textContent('#view-money');
  let t = await txt();
  const titles = () => page.$$eval('.mn-sec:not(.mn-sec--paid) .mn-row__title', (r) => r.map((x) => x.textContent.trim()));
  ok('month bar shows 14 Nov – 13 Dec', /14 Nov – 13 Dec/.test(await page.textContent('.mn-month strong')), await page.textContent('.mn-month strong'));
  ok('this pay month: Cabot and Ring are listed', /Cabot financial/.test(t) && /Ring/.test(t));
  ok('nothing after the next payday: no Rent on 14 Dec and no Car tax', !(await titles()).some((x) => /Rent|Car tax/.test(x)) && !/14 Dec/.test(await page.textContent('.mn-sec--paid').catch(() => '')), JSON.stringify(await titles()));
  ok('Rent’s 14 Nov payment (before it was added, 0.50.0) shows under Paid', /Rent[\s\S]*14 Nov/.test(await page.textContent('.mn-sec--paid')));
  ok('older unpaid bill tucked into one line, not in a list', /1 unpaid from before this pay month/.test(t) && !(await page.isVisible('.mn-older .hh-list')));
  ok('older bill not in the month: only Cabot + Ring listed, "2 bills to pay"', (await titles()).length === 2 && /2 bills to pay/.test(await page.textContent('.mn-sum')), JSON.stringify(await titles()));
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/bills-now.png`, fullPage: true }); }
  await page.click('.mn-older summary'); await wait(200);
  ok('tapping the line shows it, with Mark paid', await page.isVisible('.mn-older .hh-list') && /Old fine/.test(await page.textContent('.mn-older')) && !!(await page.$('.mn-older [data-action="mn-paid"]')));

  await page.click('[data-action="mn-month"][data-n="1"]'); await wait();
  t = await txt();
  ok('› next pay month: 14 Dec – 13 Jan with Rent and Car tax', /14 Dec – 13 Jan/.test(await page.textContent('.mn-month strong')) && /Rent/.test(t) && /Car tax/.test(t) && !/Cabot/.test(t));
  ok('next month: no "unpaid from before" line', !(await page.$('.mn-older')));
  await page.click('[data-action="mn-month"][data-n="1"]'); await wait();
  ok('the month after: Rent repeats on 14 Jan (not created yet), no Mark paid on it', /Rent/.test(await txt()) && /Repeats/.test(await txt()) && !(await page.$('.mn-row--repeat [data-action="mn-paid"]')));
  await page.click('[data-action="mn-month"][data-n="-1"]'); await wait(); await page.click('[data-action="mn-month"][data-n="-1"]'); await wait();

  // Change dates for this month: paid early on Fri 11 Dec next time -> this month ends 10 Dec
  await page.click('[data-action="mn-month"][data-n="1"]'); await wait();
  await page.click('[data-action="mn-dates"]'); await wait(400);
  ok('Change dates sheet opens with this month’s dates', await page.inputValue('#mnPdtFrom') === '2026-12-14' && await page.inputValue('#mnPdtTo') === '2027-01-13');
  await page.fill('#mnPdtFrom', '2026-12-11'); await page.click('#mnPdtForm button[type=submit]'); await wait(500);
  ok('moved month: 11 Dec – 13 Jan, marked as your own dates', /11 Dec – 13 Jan/.test(await page.textContent('.mn-month strong')) && /Your own dates/.test(await page.textContent('.mn-month')));
  ok('Ring (11 Dec) now belongs to the moved month', /Ring/.test(await txt()));
  await page.click('[data-action="mn-month"][data-n="-1"]'); await wait();
  ok('the month before now ends 10 Dec', /14 Nov – 10 Dec/.test(await page.textContent('.mn-month strong')) && !/Ring/.test(await txt()), await page.textContent('.mn-month strong'));
  ok('own dates saved in personalisation', await page.evaluate(() => JSON.stringify(DAYMATE.Store.state.settings.personalisation.payDates)) === '{"2026-12":{"from":"2026-12-11","to":"2027-01-13"}}');
  await page.click('[data-action="mn-month"][data-n="1"]'); await wait();
  await page.click('[data-action="mn-dates"]'); await wait(400);
  await page.click('[data-action="mn-dates-reset"]'); await wait(500);
  ok('Use the usual dates puts it back', /14 Dec – 13 Jan/.test(await page.textContent('.mn-month strong')) && await page.evaluate(() => Object.keys(DAYMATE.Store.state.settings.personalisation.payDates || {}).length === 0), await page.textContent('.mn-month strong'));
  await page.click('[data-action="mn-month"][data-n="-1"]'); await wait();

  // End day: start 14th, end 12th
  await page.click('[data-action="mn-tab"][data-tab="overview"]'); await wait();
  await page.click('[data-action="mn-payday"]'); await wait(400);
  await page.selectOption('#mnPdEnd', '12'); await wait(100);
  ok('payday sheet hint warns about the days left out', /14 Nov to 12 Dec/.test(await page.textContent('#mnPdHint')) && /won’t count in any month/.test(await page.textContent('#mnPdHint')), await page.textContent('#mnPdHint'));
  await page.click('#mnPdForm button[type=submit]'); await wait(500);
  ok('end day saved and used', /14 Nov – 12 Dec/.test(await page.textContent('.mn-month strong')) && await page.evaluate(() => DAYMATE.Store.state.settings.personalisation.payEnd) === 12);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/overview-end12.png`, fullPage: true });
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter((r) => !r).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
