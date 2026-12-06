// Sharing (circles) sync tests: real client modules + in-memory backend that mimics the database rules.   Run: node tests/sharing_sync_test.js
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
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', UC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    be.seedUser(UA); be.seedUser(UB); be.seedUser(UC);
    be.settings.profiles.find((p) => p.id === UA).display_name = 'Amy'; be.settings.profiles.find((p) => p.id === UB).display_name = 'Ben';
    const session = { sync: null };
    const signIn = async (uid, dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(uid), user: { id: uid, email: uid }, DM }); await session.sync.sync(); return session.sync; };
    const names = () => Store.state.shopping.filter((i) => !i.deleted).map((i) => i.name).sort();
    const rowsNamed = (n) => be.tables.shopping_items.filter((r) => r.name === n);
    localStorage.clear();

    // --- before sharing: nothing about circles leaks into rows
    let s = await signIn(UA, 'A1');
    const milk = Store.add('shopping', { name: 'milk', quantity: '2', category: 'dairy', checked: false });
    Store.add('shopping', { name: 'eggs', quantity: '', category: 'dairy', checked: false });
    await s.sync();
    R.noCircleCol = be.tables.shopping_items.every((r) => !('circle_id' in r));
    R.noCircleState = Account.circle === null;
    await signIn(UB, 'B1'); Store.add('shopping', { name: 'bread', quantity: '', category: 'bakery', checked: false }); await session.sync.sync();

    // --- A invites, B joins (server side), then each device syncs
    const inv = (await be.client(UA).rpc('circle_create_invite')).data;
    R.invite = !!inv.ok && /^CODE/.test(inv.code);
    R.joinBad = (await be.client(UB).rpc('circle_join', { p_code: 'NOPE' })).data.error;
    R.join = (await be.client(UB).rpc('circle_join', { p_code: inv.code.toLowerCase().replace(/^(.{4})/, '$1-') })).data.ok;
    await signIn(UB, 'B1');
    R.bSees = names(); R.bCircle = Account.circle && Account.circle.members.map((m) => m.name + (m.me ? '*' : '')).sort();
    R.bForeign = Store.state.shopping.filter((i) => i.ownerId === UA).length;
    await signIn(UA, 'A1');
    R.aSees = names(); R.aCircle = Account.circle && Account.circle.members.length;
    const bread = Store.state.shopping.find((i) => i.name === 'bread');
    R.breadForeign = !!bread && bread.ownerId === UB;

    // --- A changes B's item: it is changed in place, never copied into A's own list
    Store.update('shopping', bread.id, { checked: true }); await session.sync.sync();
    R.breadRows = rowsNamed('bread').map((r) => [r.user_id === UB, r.checked]);
    // A adds an item: it carries the circle
    Store.add('shopping', { name: 'butter', quantity: '', category: 'dairy', checked: false }); await session.sync.sync();
    const butterRow = rowsNamed('butter')[0]; R.butter = [butterRow.user_id === UA, butterRow.circle_id === Account.circle.id];
    // A removes B's item
    Store.remove('shopping', bread.id); await session.sync.sync();
    R.breadRemoved = rowsNamed('bread').map((r) => [r.user_id === UB, !!r.deleted_at]);

    // --- B sees A's changes and edits A's item
    await signIn(UB, 'B1');
    R.bAfter = names();
    const bb = Store.state.shopping.find((i) => i.name === 'butter');
    Store.update('shopping', bb.id, { name: 'salted butter', quantity: '250g' }); await session.sync.sync();
    const sb = rowsNamed('salted butter'); R.saltedOwner = sb.length === 1 && sb[0].user_id === UA && sb[0].quantity === '250g';

    // --- offline edit of a shared item waits, then goes through
    be.offline = true; Store.update('shopping', bb.id, { checked: true }); await session.sync.sync();
    R.pendingOffline = session.sync.hasPending(); be.offline = false; await session.sync.sync();
    R.afterOffline = [session.sync.hasPending(), rowsNamed('salted butter')[0].checked];

    // --- a stranger sees none of it
    await signIn(UC, 'C1'); R.cSees = names().length; R.cCircle = Account.circle;
    await signIn(UB, 'B1');

    // --- B stops sharing: keeps own, gets copies, partner's items disappear from B's device
    R.leave = (await be.client(UB).rpc('circle_leave')).data.ok;
    await session.sync.sync();
    R.bLeft = names(); R.bLeftCircle = Account.circle; R.bForeignLeft = Store.state.shopping.filter((i) => i.ownerId && i.ownerId !== UB).length;
    await signIn(UA, 'A1');
    R.aLeft = names(); R.aLeftCircle = Account.circle; R.aForeignLeft = Store.state.shopping.filter((i) => i.ownerId && i.ownerId !== UA).length;
    // after leaving, an edit does not re-share
    Store.update('shopping', Store.state.shopping.find((i) => i.name === 'milk').id, { quantity: '3' }); await session.sync.sync();
    R.noReshare = be.tables.shopping_items.filter((r) => r.user_id === UA && !r.deleted_at).every((r) => !r.circle_id);

    // --- an older database without sharing: sync still works and nothing breaks
    be.noCircles = true; Store.add('shopping', { name: 'tea', quantity: '', category: 'pantry', checked: false });
    const ok1 = await session.sync.sync(); R.oldDb = [ok1, rowsNamed('tea').length === 1, Account.circle];
    be.noCircles = false;
    R.pendingEnd = session.sync.hasPending();
    return R;
  });
  ok('before sharing no row carries a circle column (works on an old database)', R.noCircleCol && R.noCircleState);
  ok('invite code is created; a wrong code is refused; a typed-with-dash lower-case code works', R.invite && R.joinBad === 'invalid_code' && R.join === true, JSON.stringify([R.invite, R.joinBad, R.join]));
  ok('B sees their own and A\'s items after joining', JSON.stringify(R.bSees) === JSON.stringify(['bread', 'eggs', 'milk']) && R.bForeign === 2, JSON.stringify([R.bSees, R.bForeign]));
  ok('names of both people are known', JSON.stringify(R.bCircle) === JSON.stringify(['Amy', 'Ben*']), JSON.stringify(R.bCircle));
  ok('A sees B\'s item, marked as B\'s', JSON.stringify(R.aSees) === JSON.stringify(['bread', 'eggs', 'milk']) && R.breadForeign && R.aCircle === 2, JSON.stringify([R.aSees, R.breadForeign, R.aCircle]));
  ok('ticking a partner\'s item changes it in place (no copy under my account)', JSON.stringify(R.breadRows) === JSON.stringify([[true, true]]), JSON.stringify(R.breadRows));
  ok('a new item carries the circle and stays mine', JSON.stringify(R.butter) === JSON.stringify([true, true]), JSON.stringify(R.butter));
  ok('removing a partner\'s item soft-deletes their row (still theirs)', JSON.stringify(R.breadRemoved) === JSON.stringify([[true, true]]), JSON.stringify(R.breadRemoved));
  ok('B sees A\'s change (bread gone, butter there)', JSON.stringify(R.bAfter) === JSON.stringify(['butter', 'eggs', 'milk']), JSON.stringify(R.bAfter));
  ok('B editing A\'s item updates A\'s row (one row, still A\'s)', R.saltedOwner);
  ok('an offline edit of a shared item stays queued, then syncs', R.pendingOffline === true && R.afterOffline[0] === false && R.afterOffline[1] === true, JSON.stringify([R.pendingOffline, R.afterOffline]));
  ok('someone outside the circle sees nothing', R.cSees === 0 && R.cCircle === null, JSON.stringify([R.cSees, R.cCircle]));
  ok('leaving: B keeps copies of the items and loses the live link', R.leave === true && JSON.stringify(R.bLeft) === JSON.stringify(['eggs', 'milk', 'salted butter']) && R.bLeftCircle === null && R.bForeignLeft === 0, JSON.stringify([R.bLeft, R.bLeftCircle, R.bForeignLeft]));
  ok('leaving: A keeps their own items and no longer sees B\'s', JSON.stringify(R.aLeft) === JSON.stringify(['eggs', 'milk', 'salted butter']) && R.aLeftCircle === null && R.aForeignLeft === 0, JSON.stringify([R.aLeft, R.aLeftCircle, R.aForeignLeft]));
  ok('after leaving, an edit does not share again', R.noReshare);
  ok('a database without sharing still syncs', R.oldDb[0] === true && R.oldDb[1] === true && R.oldDb[2] === null && R.pendingEnd === false, JSON.stringify(R.oldDb));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
