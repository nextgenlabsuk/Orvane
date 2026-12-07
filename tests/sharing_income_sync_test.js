// Sharing stage 4: pay (income) is shared one item at a time; spending and budgets never.   Run: node tests/sharing_income_sync_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext(); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  const R = await page.evaluate(async () => {
    const R = {}; const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js');
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    be.seedUser(UA); be.seedUser(UB); be.eventsBills = true;
    const session = { sync: null };
    const signIn = async (uid, dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(uid), user: { id: uid, email: uid }, DM }); await session.sync.sync(); return session.sync; };
    const rows = (l) => be.tables.household_info.filter((r) => r.label === l);
    localStorage.clear();
    await signIn(UA, 'A1');
    const care = Store.add('household', { kind: 'income', title: 'Carers allowance', pence: 8600, freq: 'weekly', date: '2026-12-11', text: '' });
    Store.add('household', { kind: 'income', title: 'Wages', pence: 150000, freq: 'monthly', date: '2026-12-25', text: '' });
    Store.add('household', { kind: 'spend', title: 'Shopping', pence: 4000, cat: 'food', date: '2026-12-01', text: '' });
    Store.add('household', { kind: 'chore', title: 'Bins', every: 'weekly', due: '2026-12-10', lastDone: '', done: false, text: '' });
    await session.sync.sync();
    // a database without migration 023: asking to share pay would be refused, so the app must not ask
    const inv = (await be.client(UA).rpc('circle_create_invite')).data; await be.client(UB).rpc('circle_join', { p_code: inv.code });
    await session.sync.sync();
    R.offerBefore = !!(Account.circle && Account.circle.incomeShare);
    Store.update('household', care.id, { circleId: Account.circle.id }); await session.sync.sync();
    R.noErrorBefore = Account.syncState !== 'error'; R.notSharedBefore = rows('Carers allowance').every((r) => !r.circle_id);
    Store.update('household', care.id, { circleId: '' }); await session.sync.sync();

    be.incomeShare = true; await session.sync.sync();
    R.offerAfter = !!(Account.circle && Account.circle.incomeShare);
    R.joinSharedNoPay = rows('Wages').every((r) => !r.circle_id);
    const cid = Account.circle.id;
    Store.update('household', care.id, { circleId: cid }); await session.sync.sync();
    R.shared = be.tables.household_info.filter((r) => r.circle_id).map((r) => r.label).sort().join(',');

    await signIn(UB, 'B1'); await session.sync.sync();
    R.bSees = Store.state.household.filter((i) => i.kind === 'income' || i.kind === 'spend').map((i) => i.title).join();
    R.bOwner = Store.state.household.find((i) => i.title === 'Carers allowance');
    R.bOwnerOk = !!R.bOwner && R.bOwner.ownerId === UA && R.bOwner.circleId === cid; delete R.bOwner;
    R.bAlert = Store.state.notifications.filter((n) => n.dedupeKey.startsWith('shared:')).map((n) => n.title + '|' + n.body).join();
    Store.update('household', Store.state.household.find((i) => i.title === 'Carers allowance').id, { pence: 9000 }); await session.sync.sync();
    R.edited = rows('Carers allowance').map((r) => [r.user_id === UA, JSON.stringify(r.value).includes('9000')]).join(';');
    R.noCopy = be.tables.household_info.filter((r) => r.user_id === UB).length === 0;

    await signIn(UA, 'A1'); await session.sync.sync();
    R.aSeesEdit = Store.state.household.find((i) => i.title === 'Carers allowance').pence;
    R.aNoAlertForOwn = Store.state.notifications.filter((n) => n.dedupeKey.startsWith('shared:')).length === 0;
    Store.update('household', care.id, { circleId: '' }); await session.sync.sync();
    await signIn(UB, 'B1'); await session.sync.sync();
    R.bLost = !Store.state.household.some((i) => i.title === 'Carers allowance');
    R.leave = (await be.client(UB).rpc('circle_leave')).data.ok;
    R.noneShared = be.tables.household_info.every((r) => r.category === 'chore' ? true : !r.circle_id);
    return R;
  });
  ok('the app does not offer pay sharing until the database says it can', R.offerBefore === false && R.noErrorBefore && R.notSharedBefore, JSON.stringify([R.offerBefore, R.noErrorBefore, R.notSharedBefore]));
  ok('once supported it is offered', R.offerAfter === true);
  ok('joining a circle shared no pay', R.joinSharedNoPay);
  ok('only the pay A chose (and the auto-shared chore) is shared; spending and other pay are not', R.shared === 'Bins,Carers allowance', R.shared);
  ok('B sees that one pay item, marked as A\'s, and none of A\'s spending', R.bSees === 'Carers allowance' && R.bOwnerOk, JSON.stringify([R.bSees, R.bOwnerOk]));
  ok('B is told, and the alert never shows an amount', R.bAlert === 'Your partner shared some pay with you|Carers allowance', R.bAlert);
  ok('B changing it changes A\'s row in place; no copy under B', R.edited === 'true,true' && R.noCopy, JSON.stringify([R.edited, R.noCopy]));
  ok('A sees the change and gets no alert for their own pay', R.aSeesEdit === 9000 && R.aNoAlertForOwn, JSON.stringify([R.aSeesEdit, R.aNoAlertForOwn]));
  ok('A stopping sharing it removes it from B', R.bLost);
  ok('leaving leaves no shared pay', R.leave === true && R.noneShared);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
