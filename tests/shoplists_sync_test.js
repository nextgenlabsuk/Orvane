// Saved shopping lists: sync, devices, privacy, offline. Run: node tests/shoplists_sync_test.js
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
    const R = {}; const DM = window.DAYMATE; const { Store, storage } = DM; const { createSync } = await import('./js/sync.js'); const { detectLocalData } = await import('./js/migration.js');
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; be.seedUser(UA); be.seedUser(UB);
    const session = { sync: null };
    const signIn = async (uid, dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(uid), user: { id: uid, email: uid }, DM }); await session.sync.sync(); return session.sync; };
    const signOut = async () => { if (session.sync) session.sync.stop(); Store.setTracking(false); await Store.useAdapter(storage.localAdapter(DM.APP.storageKey)); };
    const L = { name: 'Weekly shop', items: [{ id: 'i1', name: 'Milk', quantity: '2 litres', category: 'dairy' }, { id: 'i2', name: 'Mince', quantity: '500g', category: 'meat' }] };
    await signOut(); localStorage.clear(); await Store.useAdapter(storage.localAdapter(DM.APP.storageKey));
    Store.add('shoplists', L); await new Promise((r) => setTimeout(r, 800));
    R.detects = !!detectLocalData(DM) && detectLocalData(DM).counts.shoplists === 1;
    // device-only data moves into the account on sign-in (migration)
    const { migrate } = await import('./js/migration.js');
    let s = await signIn(UA, 'A1');
    const a = Store.add('shoplists', { name: 'Pet supplies', items: [{ id: 'p1', name: 'Dog food', quantity: '1 bag', category: 'other' }] });
    const b = Store.add('shoplists', L);
    await s.sync(); const rows = be.tables.shopping_lists; const row = (id) => rows.find((r) => r.id === id);
    R.pushed = rows.length; R.owner = rows.every((r) => r.user_id === UA);
    R.shape = [row(b.id).name, row(b.id).items.length, row(b.id).items[0].quantity, row(b.id).items[1].category, row(a.id).items[0].name];
    R.limits = rows.every((r) => r.name.length >= 1 && r.name.length <= 60 && Array.isArray(r.items) && r.items.length <= 100);
    // edit + rename + delete sync
    Store.update('shoplists', b.id, { name: 'Big weekly shop', items: [...b.items, { id: 'i3', name: 'Eggs', quantity: '12', category: 'dairy' }] }); Store.remove('shoplists', a.id); await s.sync();
    R.edited = [row(b.id).name, row(b.id).items.length, !!row(a.id).deleted_at];
    // second device
    s.stop(); s = await signIn(UA, 'A2');
    const g = Store.state.shoplists;
    R.pulled = { n: g.length, name: g[0] && g[0].name, items: g[0] && g[0].items.map((i) => [i.name, i.quantity, i.category]) };
    // a list added from device 2 reaches device 1
    Store.add('shoplists', { name: 'Drinks', items: [{ id: 'd1', name: 'Cola', quantity: '6', category: 'drinks' }] }); await s.sync();
    s.stop(); s = await signIn(UA, 'A1'); R.d1sees = Store.state.shoplists.map((l) => l.name).sort();
    // stale write ignored
    const stale = { ...row(b.id) }; await be.client(UA).from('shopping_lists').upsert([{ ...stale, name: 'OLD', updated_at: '2020-01-01T00:00:00.000Z' }], { onConflict: 'user_id,id' });
    R.staleIgnored = row(b.id).name === 'Big weekly shop';
    // privacy: another user sees nothing and cannot write as A
    s.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UB) + ':B1')); Store.setTracking(true);
    const sB = createSync({ client: be.client(UB), user: { id: UB }, DM }); await sB.sync(); R.bSees = Store.state.shoplists.length;
    const atk = await be.client(UB).from('shopping_lists').upsert([{ user_id: UA, id: crypto.randomUUID(), name: 'x', items: [] }], { onConflict: 'user_id,id' }); R.bCannotWriteAsA = !!atk.error; sB.stop();
    // offline: save a list and add it to the active list with no network
    s = await signIn(UA, 'A1'); be.offline = true;
    const off = Store.add('shoplists', { name: 'Offline list', items: [{ id: 'o1', name: 'Tea', quantity: '', category: 'pantry' }] });
    Store.add('shopping', { name: 'Tea', quantity: '', category: 'pantry', checked: false });
    await s.sync();
    R.offline = { pending: s.hasPending(), local: Store.state.shoplists.some((x) => x.name === 'Offline list'), activeHas: Store.state.shopping.some((x) => x.name === 'Tea'), cloud: be.tables.shopping_lists.some((r) => r.name === 'Offline list') };
    be.offline = false; await s.sync(); R.recovered = { pending: s.hasPending(), cloud: be.tables.shopping_lists.some((r) => r.name === 'Offline list'), cloudItem: be.tables.shopping_items.some((r) => r.name === 'Tea') };
    // bad cloud rows never crash the pull
    const now = new Date().toISOString();
    be.tables.shopping_lists.push({ user_id: UA, id: crypto.randomUUID(), name: '', items: 'garbage', created_at: now, updated_at: now, synced_at: '2031-01-01T00:00:00.000Z', deleted_at: null });
    await s.sync(); R.afterBad = Store.state.shoplists.every((l) => l.name && Array.isArray(l.items));
    // active shopping list is a separate collection and unaffected
    R.activeIndependent = Store.state.shopping.length === 1;
    s.stop(); await signOut(); return R;
  });
  ok('device data containing saved lists is detected for migration', R.detects);
  ok('lists pushed, all owned by the user', R.pushed === 2 && R.owner, JSON.stringify([R.pushed, R.owner]));
  ok('rows carry name, items, quantities, categories', JSON.stringify(R.shape) === '["Weekly shop",2,"2 litres","meat","Dog food"]', JSON.stringify(R.shape));
  ok('rows stay inside the database limits', R.limits);
  ok('rename/edit sync and delete is a soft delete', JSON.stringify(R.edited) === '["Big weekly shop",3,true]', JSON.stringify(R.edited));
  ok('second device pulls the lists (not the deleted one)', R.pulled.n === 1 && R.pulled.name === 'Big weekly shop' && JSON.stringify(R.pulled.items) === '[["Milk","2 litres","dairy"],["Mince","500g","meat"],["Eggs","12","dairy"]]', JSON.stringify(R.pulled));
  ok('a list created on device 2 appears on device 1', JSON.stringify(R.d1sees) === '["Big weekly shop","Drinks"]', JSON.stringify(R.d1sees));
  ok('older write cannot overwrite newer data', R.staleIgnored);
  ok('another user sees none of it and cannot write as this user', R.bSees === 0 && R.bCannotWriteAsA, JSON.stringify([R.bSees, R.bCannotWriteAsA]));
  ok('offline: list + active-list add work locally and queue', R.offline.pending && R.offline.local && R.offline.activeHas && !R.offline.cloud, JSON.stringify(R.offline));
  ok('back online: both are pushed', !R.recovered.pending && R.recovered.cloud && R.recovered.cloudItem, JSON.stringify(R.recovered));
  ok('a malformed cloud row never breaks the app data', R.afterBad);
  ok('active shopping list stays a separate collection', R.activeIndependent);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
