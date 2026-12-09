// The green/blue dot that marks shared items.   Run: node tests/shared_dot_ui_test.js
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
    Store.add('shopping', { name: 'Private tea' }); Store.add('household', { kind: 'chore', title: 'Private chore', every: 'weekly', due: '', lastDone: '', done: false, text: '' });
    Store.applyRemote([
      { col: 'shopping', id: 'sh1', item: { id: 'sh1', name: 'Milk', quantity: '', category: 'dairy', checked: false, createdAt: now, updatedAt: now, circleId: C, ownerId: 'me' } },
      { col: 'shopping', id: 'sh2', item: { id: 'sh2', name: 'Bread', quantity: '', category: 'bakery', checked: false, createdAt: now, updatedAt: now, circleId: C, ownerId: 'p' } },
      { col: 'household', id: 'hh1', item: { id: 'hh1', kind: 'chore', title: 'Bins', every: 'weekly', due: '', lastDone: '', done: false, text: '', createdAt: now, updatedAt: now, circleId: C, ownerId: 'p' } },
      { col: 'household', id: 'hh2', item: { id: 'hh2', kind: 'date', title: 'Sam birthday', date: '2027-03-15', repeat: 'yearly', text: '', createdAt: now, updatedAt: now, circleId: C, ownerId: 'me' } },
      { col: 'household', id: 'hh3', item: { id: 'hh3', kind: 'note', title: 'Wifi', text: 'router', createdAt: now, updatedAt: now, circleId: C, ownerId: 'me' } },
    ]);
    Account.set({ circle: { id: C, members: [{ id: 'me', name: 'Amy', me: true }, { id: 'p', name: 'Ben', me: false }], inviteExpiresAt: '' } });
    window.location.hash = '#/home';
  });
  await page.waitForSelector('[data-action=open-shopping]', { state: 'attached' });
  await page.evaluate(() => document.querySelector('[data-action=open-shopping]').click());
  await page.waitForSelector('.shop__item');
  const dots = async (sel) => page.$$eval(sel.split(',').map((x) => x.trim() + ' .shared-dot').join(', '), (els) => els.map((e) => e.getAttribute('aria-label')));
  let d = await dots('.shop__item');
  ok('shopping: my shared item shows "Shared with Ben"', d.includes('Shared with Ben'), JSON.stringify(d));
  ok('shopping: Ben’s item shows "Added by Ben"', d.includes('Added by Ben') && d.length === 2, JSON.stringify(d));
  ok('shopping: a private item has no dot', (await page.$$eval('.shop__item', (els) => els.filter((e) => /Private tea/.test(e.innerText) && e.querySelector('.shared-dot')).length)) === 0);
  ok('the two dots are different colours', await page.evaluate(() => { const a = [...document.querySelectorAll('.shared-dot')].map((e) => getComputedStyle(e).backgroundColor); return new Set(a).size === 2; }));
  await page.evaluate(() => DAYMATE.Modal.close('m-shopping')); await page.waitForTimeout(1200);   // closing a sheet steps the history back
  await page.evaluate(() => { window.location.hash = '#/household'; });
  await page.waitForSelector('#view-household .hh', { timeout: 20000 }); await page.waitForTimeout(500);
  d = [];
  for (const t of ['chores', 'overview', 'notes']) { await page.evaluate((t) => { window.location.hash = `#/household/${t}`; }, t); await page.waitForSelector(`#view-household .hh[data-tab="${t}"]`); await page.waitForTimeout(250); d = d.concat(await dots('.hh-row, .hh-note')); }
  await page.evaluate(() => { window.location.hash = '#/household/chores'; }); await page.waitForSelector('#view-household .hh[data-tab="chores"]');
  ok('household: shared chore, date and note each have a dot', d.length === 3 && d.filter((x) => x === 'Added by Ben').length === 1 && d.filter((x) => x === 'Shared with Ben').length === 2, JSON.stringify(d));
  ok('household: a private chore has no dot', (await page.$$eval('.hh-row', (els) => els.filter((e) => /Private chore/.test(e.innerText) && e.querySelector('.shared-dot')).length)) === 0);
  // a shared item must still know it is shared (and whose it is) after the app is closed and opened again
  await page.waitForTimeout(600);
  await page.reload(); await page.waitForFunction(() => window.DAYMATE && DAYMATE.Store.state.shopping.length);
  const after = await page.evaluate(() => ({ s: DAYMATE.Store.state.shopping.map((i) => [i.name, i.circleId || '', i.ownerId || '']), h: DAYMATE.Store.state.household.map((i) => [i.title, i.circleId || '', i.ownerId || '']) }));
  ok('after a reload shopping keeps who owns each shared item', JSON.stringify(after.s.find((x) => x[0] === 'Bread')) === JSON.stringify(['Bread', 'c1', 'p']) && JSON.stringify(after.s.find((x) => x[0] === 'Private tea')) === JSON.stringify(['Private tea', '', '']), JSON.stringify(after.s));
  ok('after a reload household keeps who owns each shared item', JSON.stringify(after.h.find((x) => x[0] === 'Bins')) === JSON.stringify(['Bins', 'c1', 'p']) && JSON.stringify(after.h.find((x) => x[0] === 'Sam birthday')) === JSON.stringify(['Sam birthday', 'c1', 'me']), JSON.stringify(after.h));
  await page.evaluate(() => DAYMATE.Account.set({ circle: null }));
  await page.waitForFunction(() => !document.querySelector('#view-household .shared-dot'), null, { timeout: 5000 }).catch(() => {});
  ok('after stopping sharing no dots remain on screen', (await page.$$('#view-household .shared-dot')).length === 0);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
