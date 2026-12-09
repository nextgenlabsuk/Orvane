// Money on the kitchen display (0.56.0), the phone side: Settings › Paired displays › turn on with a PIN, the figures saved
// when Money changes, change PIN, turn off. Driven in the real app against tests/fake_supabase.js.   Run: node tests/display_money_phone_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  await page.evaluate(async () => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    be.seedUser(UA, 'premium');
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UA) + ':ui')); Store.setTracking(true);
    session.client = be.client(UA); session.user = { id: UA }; Account.user = { id: UA, email: 'amy@example.com' };
    Account.set({ user: { id: UA, email: 'amy@example.com' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    session.sync = createSync({ client: session.client, user: { id: UA }, DM }); await session.sync.sync();
    Store.setSettings({ onboarded: true, name: 'Amy' }); DM.Modal.close('m-welcome');
    Store.add('household', { kind: 'income', title: 'Wages', text: '', pence: 200000, freq: 'once', date: DM.helpers.todayStr() });
    window.location.hash = '#/more/displays';
  });
  await page.waitForSelector('#kdMoney [data-action="kdm-on"]', { timeout: 90000 });
  const t0 = await page.textContent('#kdMoney');
  ok('Settings › Paired displays offers Money on the display, off', /Money on the display/.test(t0) && /Turn on with a PIN/.test(t0), t0);
  await page.click('[data-action="kdm-on"]');
  await page.fill('#kdmPin', '12a'); await page.fill('#kdmPin2', '12a'); await page.click('[data-action="kdm-save"]'); await page.waitForTimeout(200);
  ok('PIN must be 4 numbers', /4 numbers/.test(await page.textContent('#kdmMsg')));
  await page.fill('#kdmPin', '4821'); await page.fill('#kdmPin2', '4822'); await page.click('[data-action="kdm-save"]'); await page.waitForTimeout(200);
  ok('the two PINs must match', /don’t match/.test(await page.textContent('#kdmMsg')));
  await page.fill('#kdmPin', '4821'); await page.fill('#kdmPin2', '4821'); await page.click('[data-action="kdm-save"]'); await page.waitForTimeout(600);
  const be = () => page.evaluate(() => { const m = window.__be.money['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']; return { pin: m && m.pin, figures: m && m.figures, puts: window.__be.moneyPuts || 0 }; });
  let b = await be();
  ok('PIN saved and the figures sent straight away', b.pin === '4821' && b.figures && b.figures.in === 200000, JSON.stringify(b));
  ok('only the five figures and dates are sent', b.figures && Object.keys(b.figures).every((k) => ['from', 'to', 'in', 'bills', 'spending', 'left', 'spare', 'toCome'].includes(k)), JSON.stringify(b.figures));
  ok('Settings now shows Change PIN and Turn off', /Change PIN/.test(await page.textContent('#kdMoney')) && /Turn off/.test(await page.textContent('#kdMoney')));
  // A new bill changes the figures: they're sent again (a few seconds later), but not when nothing changed
  await page.evaluate(() => { const { Store } = window.DAYMATE; const r = Store.add('reminders', { title: 'Rent', kind: 'bill', category: 'bills', repeat: '', important: false, date: window.DAYMATE.helpers.todayStr(), time: '', note: '', done: false }); Store.add('household', { kind: 'amount', title: r.id, text: '', pence: 48800 }); });
  await page.waitForTimeout(3800);
  b = await be();
  ok('a new bill updates the figures on the display', b.figures.bills === 48800 && b.figures.left === 200000 - 48800, JSON.stringify(b.figures));
  const puts = b.puts; await page.evaluate(() => window.DAYMATE.views.renderAll()); await page.waitForTimeout(3800);
  ok('nothing changed: nothing sent', (await be()).puts === puts);
  // Turn off
  await page.click('[data-action="kdm-off"]'); await page.waitForSelector('#m-confirm.is-open, .confirm.is-open, [role="alertdialog"]', { timeout: 3000 }).catch(() => {});
  const okBtn = await page.$('#confirmOk, [data-action="confirm-ok"], .modal.is-open .btn--danger'); if (okBtn) await okBtn.click(); await page.waitForTimeout(400);
  ok('Turn off deletes PIN and figures', !(await page.evaluate(() => window.__be.money['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'])));
  ok('…and Settings offers to turn it on again', /Turn on with a PIN/.test(await page.textContent('#kdMoney')));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
