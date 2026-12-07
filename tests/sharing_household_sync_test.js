// Sharing stage 2: the Household section (chores, key dates, notes) is shared; Money is never shared.   Run: node tests/sharing_household_sync_test.js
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
    be.seedUser(UA); be.seedUser(UB);
    const session = { sync: null };
    const signIn = async (uid, dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(uid), user: { id: uid, email: uid }, DM }); await session.sync.sync(); return session.sync; };
    const titles = () => Store.state.household.map((i) => i.kind + ':' + i.title).sort();
    const rows = (t) => be.tables.household_info.filter((r) => r.label === t);
    localStorage.clear();

    await signIn(UA, 'A1');
    const chore = Store.add('household', { kind: 'chore', title: 'Take the bins out', every: 'weekly', due: '2026-12-10', lastDone: '', done: false, text: '' });
    Store.add('household', { kind: 'note', title: 'Wifi', text: 'on the router' });
    Store.add('household', { kind: 'income', title: 'Salary', pence: 100000, freq: 'monthly', date: '2026-12-25' });
    Store.add('household', { kind: 'spend', title: 'Shopping', pence: 4000, cat: 'food', date: '2026-12-01' });
    await session.sync.sync();
    R.noColBefore = be.tables.household_info.every((r) => !('circle_id' in r));

    const inv = (await be.client(UA).rpc('circle_create_invite')).data;
    R.join = (await be.client(UB).rpc('circle_join', { p_code: inv.code })).data.ok;
    R.shareRows = be.tables.household_info.map((r) => [r.label, !!r.circle_id]).sort().map((x) => x.join('=')).join(',');
    await signIn(UB, 'B1');
    R.bSees = titles();
    R.bForeign = Store.state.household.filter((i) => i.ownerId === UA).length;
    await session.sync.sync(); await session.sync.sync();
    R.bCopies = be.tables.household_info.filter((r) => r.user_id === UB).length;       // nothing was duplicated under B

    // B ticks off A's chore (changes A's row in place) and adds a new chore of their own
    const c = Store.state.household.find((i) => i.title === 'Take the bins out');
    Store.update('household', c.id, { lastDone: '2026-12-06' }); await session.sync.sync();
    R.choreRows = rows('Take the bins out').map((r) => [r.user_id === UA, !!r.circle_id]);
    Store.add('household', { kind: 'chore', title: 'Hoover the stairs', every: 'weekly', due: '2026-12-12', lastDone: '', done: false, text: '' }); await session.sync.sync();
    R.newChore = rows('Hoover the stairs').map((r) => [r.user_id === UB, !!r.circle_id]);
    Store.add('household', { kind: 'income', title: 'Ben pay', pence: 50000, freq: 'monthly', date: '2026-12-01' }); await session.sync.sync();
    R.moneyPrivate = rows('Ben pay').map((r) => !r.circle_id);

    await signIn(UA, 'A1');
    R.aSees = titles();
    R.aSeesChoreDone = Store.state.household.find((i) => i.title === 'Take the bins out').lastDone;
    R.aNoBenMoney = !Store.state.household.some((i) => i.title === 'Ben pay');

    // B removes A's note: A's row is soft-deleted, still A's
    await signIn(UB, 'B1');
    Store.remove('household', Store.state.household.find((i) => i.title === 'Wifi').id); await session.sync.sync();
    R.noteRemoved = rows('Wifi').map((r) => [r.user_id === UA, !!r.deleted_at]);

    // leaving
    R.leave = (await be.client(UB).rpc('circle_leave')).data.ok;
    await session.sync.sync(); R.bLeft = titles();
    R.bMoneyKept = Store.state.household.some((i) => i.title === 'Ben pay');
    await signIn(UA, 'A1'); R.aLeft = titles();
    R.aForeign = Store.state.household.filter((i) => i.ownerId && i.ownerId !== UA).length;
    R.moneyUntouched = be.tables.household_info.filter((r) => ['income', 'spend'].includes(r.category)).every((r) => !r.circle_id);
    return R;
  });
  ok('before sharing no household row has a circle column', R.noColBefore);
  ok('joining shares chores and notes only, never income or spending', R.join === true && R.shareRows === 'Salary=false,Shopping=false,Take the bins out=true,Wifi=true', R.shareRows);
  ok('B sees A\'s chore and note (not A\'s money), marked as A\'s', JSON.stringify(R.bSees) === JSON.stringify(['chore:Take the bins out', 'note:Wifi']) && R.bForeign === 2, JSON.stringify([R.bSees, R.bForeign]));
  ok('nothing is duplicated under B\'s account', R.bCopies === 0, String(R.bCopies));
  ok('B ticking off A\'s chore changes A\'s row in place', JSON.stringify(R.choreRows) === JSON.stringify([[true, true]]), JSON.stringify(R.choreRows));
  ok('B\'s new chore is B\'s and shared', JSON.stringify(R.newChore) === JSON.stringify([[true, true]]), JSON.stringify(R.newChore));
  ok('B\'s own money item stays private', JSON.stringify(R.moneyPrivate) === JSON.stringify([true]), JSON.stringify(R.moneyPrivate));
  ok('A sees B\'s chore and the tick; never B\'s money', R.aSees.includes('chore:Hoover the stairs') && R.aSeesChoreDone === '2026-12-06' && R.aNoBenMoney, JSON.stringify([R.aSees, R.aSeesChoreDone]));
  ok('B removing A\'s note soft-deletes A\'s row (still A\'s)', JSON.stringify(R.noteRemoved) === JSON.stringify([[true, true]]), JSON.stringify(R.noteRemoved));
  ok('leaving: B keeps copies of the chores and their own money, loses the link', R.leave === true && R.bLeft.includes('chore:Take the bins out') && R.bLeft.includes('chore:Hoover the stairs') && R.bMoneyKept, JSON.stringify(R.bLeft));
  ok('leaving: A keeps their own, no partner items left', R.aForeign === 0 && R.aLeft.includes('chore:Take the bins out') && R.aLeft.includes('chore:Hoover the stairs') === true, JSON.stringify([R.aLeft, R.aForeign]));
  ok('money rows were never shared at any point', R.moneyUntouched);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
