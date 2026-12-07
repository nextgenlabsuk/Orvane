// Sharing pay: the Share switch in the pay sheet and the dots on the Income tab.   Run: node tests/sharing_income_ui_test.js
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
  await page.evaluate(() => {
    const { Store, Account } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Amy' }); DAYMATE.Modal.close('m-welcome');
    const now = new Date().toISOString(); const C = 'c1';
    const inc = (id, title, extra) => ({ col: 'household', id, item: { id, kind: 'income', title, text: '', pence: 8600, freq: 'weekly', date: '2026-12-11', createdAt: now, updatedAt: now, ...extra } });
    Store.applyRemote([inc('i1', 'Carers allowance', { circleId: C, ownerId: 'p' }), inc('i2', 'Wages', {}), inc('i3', 'Tips', { circleId: C, ownerId: 'me' })]);
    Account.set({ circle: { id: C, members: [{ id: 'me', name: 'Amy', me: true }, { id: 'p', name: 'Ben', me: false }], inviteExpiresAt: '', eventsBills: true, incomeShare: true } });
    window.location.hash = '#/money';
  });
  const go = async () => { await page.waitForSelector('[data-action="mn-tab"][data-tab="income"]', { timeout: 30000 }); await page.click('[data-action="mn-tab"][data-tab="income"]'); await page.waitForSelector('.mn-row [data-action="mn-income-edit"]', { timeout: 20000 }); };
  await go();
  const dots = await page.$$eval('.mn-row', (rows) => rows.filter((r) => r.querySelector('[data-action="mn-income-edit"]')).map((r) => [r.querySelector('.mn-row__title').innerText.trim(), (r.querySelector('.shared-dot') || {}).ariaLabel || '']).sort().join('|'));
  ok('Income tab: dots on Ben\'s and my shared pay, none on private pay', dots === 'Carers allowance,Added by Ben|Tips,Shared with Ben|Wages,', dots);

  await page.click('.mn-row[data-id=i2] [data-action="mn-income-edit"]'); await page.waitForSelector('#m-income.is-open');
  ok('private pay: "Share with Ben" is offered and off', (await page.innerText('#mnIcShareText')) === 'Share with Ben' && !(await page.isChecked('#mnIcShare')));
  await page.evaluate(() => { document.querySelector('#mnIcShare').checked = true; document.querySelector('#mnIcForm').requestSubmit(); });
  await page.waitForFunction(() => DAYMATE.Store.get('household', 'i2').circleId === 'c1');
  ok('switching it on shares that one pay item', true);
  await page.waitForTimeout(1200);

  await page.click('.mn-row[data-id=i1] [data-action="mn-income-edit"]'); await page.waitForSelector('#m-income.is-open');
  ok('Ben\'s pay: the switch is locked and says who shared it', (await page.innerText('#mnIcShareText')) === 'Shared by Ben' && await page.isDisabled('#mnIcShare') && await page.isChecked('#mnIcShare'));
  await page.evaluate(() => { document.querySelector('#mnIcAmount').value = '90.00'; document.querySelector('#mnIcForm').requestSubmit(); });
  await page.waitForFunction(() => DAYMATE.Store.get('household', 'i1').pence === 9000);
  const i1 = await page.evaluate(() => { const r = DAYMATE.Store.get('household', 'i1'); return [r.circleId, r.ownerId]; });
  ok('editing it keeps it Ben\'s and shared', JSON.stringify(i1) === JSON.stringify(['c1', 'p']), JSON.stringify(i1));
  await page.waitForTimeout(1200);

  await page.evaluate(() => DAYMATE.Account.set({ circle: { id: 'c1', members: [{ id: 'me', name: 'Amy', me: true }, { id: 'p', name: 'Ben', me: false }], inviteExpiresAt: '', eventsBills: true, incomeShare: false } }));
  await page.click('.mn-row[data-id=i3] [data-action="mn-income-edit"]'); await page.waitForSelector('#m-income.is-open');
  ok('without database support the pay sheet shows no Share switch', await page.$eval('#mnIcShareRow', (e) => e.hidden));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
