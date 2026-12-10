// Personalisation: sync, devices, privacy, offline. Run: node tests/shoplists_sync_test.js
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
    const row = (uid) => be.settings.user_preferences.find((r) => r.user_id === uid);
    await signOut(); localStorage.clear(); await Store.useAdapter(storage.localAdapter(DM.APP.storageKey));
    // signed out: the look lives on the device and is carried into the account on first sign-in
    Store.setSettings({ personalisation: { mode: 'dark', palette: 'forest', accent: '#12a150', bg: 'aurora' } });
    R.localKept = JSON.stringify(Store.state.settings.personalisation);
    let s = await signIn(UA, 'A1');
    Store.setSettings({ personalisation: { mode: 'dark', palette: 'sunset', accent: '', bg: 'mountains', layout: { order: ['summary', 'overview'], hidden: ['weather'], sizes: { schedule: 's' } } } });
    await s.sync();
    R.pushed = row(UA).personalisation; R.otherCols = [row(UA).onboarded, row(UA).premium_interest, row(UA).memory_collection_paused];
    R.size = JSON.stringify(row(UA).personalisation).length;
    // second device of the same account receives it
    s.stop(); s = await signIn(UA, 'A2');
    R.d2 = Store.state.settings.personalisation;
    // change on device 2 flows back to device 1
    Store.setSettings({ personalisation: { ...Store.state.settings.personalisation, palette: 'rose', bg: 'plain' } }); await s.sync();
    s.stop(); s = await signIn(UA, 'A1'); R.d1 = { palette: Store.state.settings.personalisation.palette, bg: Store.state.settings.personalisation.bg, layoutKept: !!Store.state.settings.personalisation.layout };
    // a user who never customised: cloud null must NOT wipe what this device has
    s.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UB) + ':B1')); Store.setTracking(true);
    Store.setSettings({ personalisation: { palette: 'ocean' } }); Store.state.sync.settingsDirty = false;
    const sB = createSync({ client: be.client(UB), user: { id: UB }, DM }); await sB.sync();
    R.nullKeepsLocal = Store.state.settings.personalisation.palette === 'ocean';
    R.bIsolated = row(UB).personalisation === undefined || row(UB).personalisation === null;
    // privacy: B cannot read or write A's row
    const rd = await be.client(UB).from('user_preferences').select('*').eq('user_id', UA).maybeSingle(); R.bCannotRead = !rd.data;
    const wr = await be.client(UB).from('user_preferences').update({ personalisation: { palette: 'hacked' } }).eq('user_id', UA); R.aUntouched = row(UA).personalisation.palette === 'rose';
    sB.stop();
    // offline: change is kept locally and pushed when back online
    s = await signIn(UA, 'A1'); be.offline = true;
    Store.setSettings({ personalisation: { ...Store.state.settings.personalisation, palette: 'lavender' } }); await s.sync();
    R.offline = { pending: s.hasPending(), local: Store.state.settings.personalisation.palette, cloud: row(UA).personalisation.palette };
    be.offline = false; await s.sync(); R.recovered = { pending: s.hasPending(), cloud: row(UA).personalisation.palette };
    // junk from the cloud never reaches the screen unchecked
    row(UA).personalisation = { palette: '<script>', accent: 'red', bg: 7, layout: 'x', mode: 'neon' };
    const { normaliseLook } = await import('./js/look-logic.js'); const { normaliseLayout } = await import('./js/widgets-logic.js');
    Store.state.sync.settingsDirty = false; await s.sync();
    const got = Store.state.settings.personalisation; const look = normaliseLook(got); const lay = normaliseLayout(got.layout);
    R.junk = { look, layoutOk: lay.order.length === 14 };
    s.stop(); await signOut(); return R;
  });
  ok('signed-out look is kept on the device', JSON.parse(R.localKept).palette === 'forest');
  ok('look + layout pushed to the account', R.pushed && R.pushed.palette === 'sunset' && R.pushed.bg === 'mountains' && R.pushed.layout.hidden[0] === 'weather' && R.pushed.layout.sizes.schedule === 's', JSON.stringify(R.pushed));
  ok('other preference columns untouched', JSON.stringify(R.otherCols) === '[false,false,true]', JSON.stringify(R.otherCols));
  ok('stored value is small (database limit is 4KB)', R.size < 1200, String(R.size));
  ok('second device receives theme and dashboard layout', R.d2 && R.d2.palette === 'sunset' && R.d2.layout && R.d2.layout.order[0] === 'summary', JSON.stringify(R.d2));
  ok('change on device 2 reaches device 1 (and keeps the layout)', R.d1.palette === 'rose' && R.d1.bg === 'plain' && R.d1.layoutKept, JSON.stringify(R.d1));
  ok('a null cloud value does not wipe this device’s look', R.nullKeepsLocal);
  ok('another account gets none of it', R.bIsolated);
  ok('another account cannot read or change it', R.bCannotRead && R.aUntouched, JSON.stringify([R.bCannotRead, R.aUntouched]));
  ok('offline: change kept locally, queued, then pushed', R.offline.pending && R.offline.local === 'lavender' && R.offline.cloud === 'rose' && !R.recovered.pending && R.recovered.cloud === 'lavender', JSON.stringify([R.offline, R.recovered]));
  ok('junk from the cloud is normalised before use', R.junk.look.palette === 'default' && R.junk.look.accent === '' && R.junk.look.bg === 'default' && R.junk.look.mode === 'auto' && R.junk.layoutOk, JSON.stringify(R.junk));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
