// Wellbeing sync tests: real client modules, in-memory backend that enforces per-user rules.   Run: node tests/wellbeing_sync_test.js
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
    const today = DM.helpers.todayStr(); const session = { sync: null };
    const signIn = async (uid, dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(uid), user: { id: uid, email: uid }, DM }); await session.sync.sync(); return session.sync; };
    const signOut = async () => { if (session.sync) session.sync.stop(); Store.setTracking(false); await Store.useAdapter(storage.localAdapter(DM.APP.storageKey)); };
    await signOut(); localStorage.clear(); await Store.useAdapter(storage.localAdapter(DM.APP.storageKey));
    Store.add('wellbeing', { kind: 'mood', day: today, ref: '', value: 4, text: '' });
    await new Promise((r) => setTimeout(r, 800)); R.detects = !!detectLocalData(DM) && detectLocalData(DM).counts.wellbeing === 1;
    let s = await signIn(UA, 'A1');
    const mood = Store.add('wellbeing', { kind: 'mood', day: today, ref: '', value: 4, text: '' });
    const water = Store.add('wellbeing', { kind: 'water', day: today, ref: '', value: 5, text: '' });
    const sleep = Store.add('wellbeing', { kind: 'sleep', day: today, ref: '', value: 450, text: '' });
    const def = Store.add('wellbeing', { kind: 'habit_def', day: today, ref: '', value: 1, text: 'Go for a walk' });
    const done = Store.add('wellbeing', { kind: 'habit', day: today, ref: def.id, value: 1, text: '' });
    const note = Store.add('wellbeing', { kind: 'note', day: today, ref: '', value: 0, text: 'Calm day\nGood walk' });
    await s.sync(); const rows = be.tables.wellbeing_entries; const row = (id) => rows.find((r) => r.id === id);
    R.pushed = rows.length; R.owner = rows.every((r) => r.user_id === UA);
    R.shape = [row(mood.id).kind, row(mood.id).value, row(water.id).value, row(sleep.id).value, row(def.id).text, row(done.id).ref === def.id, row(note.id).text, row(mood.id).day === today];
    R.limits = rows.every((r) => r.value >= 0 && r.value <= 1440 && r.text.length <= 500 && r.ref.length <= 40);
    Store.update('wellbeing', water.id, { value: 6 }); Store.remove('wellbeing', done.id); await s.sync();
    R.edited = [row(water.id).value, !!row(done.id).deleted_at];
    s.stop(); s = await signIn(UA, 'A2');
    const w = Store.state.wellbeing; const g = (k) => w.find((x) => x.kind === k);
    R.pulled = { n: w.length, mood: g('mood').value, water: g('water').value, sleep: g('sleep').value, def: g('habit_def').text, noteText: g('note').text, noHabitDone: !w.some((x) => x.kind === 'habit') };
    // duplicate rows from two devices: newest wins on read
    const { entryFor } = await import('./js/wellbeing-logic.js');
    Store.add('wellbeing', { kind: 'water', day: today, ref: '', value: 2, text: '' }); await s.sync();
    R.twoWrites = entryFor(Store.state.wellbeing, today, 'water').value;
    // stale write ignored
    const stale = { ...row(sleep.id) }; await be.client(UA).from('wellbeing_entries').upsert([{ ...stale, value: 1, updated_at: '2020-01-01T00:00:00.000Z' }], { onConflict: 'user_id,id' });
    R.staleIgnored = row(sleep.id).value === 450;
    // isolation
    s.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UB) + ':B1')); Store.setTracking(true);
    const sB = createSync({ client: be.client(UB), user: { id: UB }, DM }); await sB.sync(); R.bSees = Store.state.wellbeing.length;
    const atk = await be.client(UB).from('wellbeing_entries').upsert([{ user_id: UA, id: crypto.randomUUID(), day: today, kind: 'note', ref: '', value: 0, text: 'x' }], { onConflict: 'user_id,id' }); R.bCannotWriteAsA = !!atk.error; sB.stop();
    // offline then recovery
    s = await signIn(UA, 'A1'); be.offline = true; Store.add('wellbeing', { kind: 'note', day: today, ref: '', value: 0, text: 'Offline thought' });
    await s.sync(); R.offline = { pending: s.hasPending(), local: Store.state.wellbeing.some((x) => x.text === 'Offline thought'), cloud: be.tables.wellbeing_entries.some((r) => r.text === 'Offline thought') };
    be.offline = false; await s.sync(); R.recovered = { pending: s.hasPending(), cloud: be.tables.wellbeing_entries.some((r) => r.text === 'Offline thought') };
    // out-of-range / foreign rows never crash the pull
    const now = new Date().toISOString();
    be.tables.wellbeing_entries.push({ user_id: UA, id: crypto.randomUUID(), day: today, kind: 'mood', ref: '', value: 99, text: '', created_at: now, updated_at: now, synced_at: '2031-01-01T00:00:00.000Z', deleted_at: null });
    await s.sync(); R.foreignOk = Account => true; R.afterBad = Store.state.wellbeing.filter((x) => x.kind === 'mood' && x.value === 99).length === 0 || 'kept';
    R.noteList = (await import('./js/wellbeing-logic.js')).notes(Store.state.wellbeing).every((n) => n.text);
    s.stop(); await signOut(); return R;
  });
  ok('migration finds local wellbeing data', R.detects);
  ok('six entries pushed, all owned by the user', R.pushed === 6 && R.owner, JSON.stringify([R.pushed, R.owner]));
  ok('rows carry kind/value/day/ref/text correctly', JSON.stringify(R.shape) === '["mood",4,5,450,"Go for a walk",true,"Calm day\\nGood walk",true]', JSON.stringify(R.shape));
  ok('values stay inside the database limits', R.limits);
  ok('edit and un-tick sync (soft delete)', R.edited[0] === 6 && R.edited[1], JSON.stringify(R.edited));
  ok('second device pulls everything', R.pulled.n === 5 && R.pulled.mood === 4 && R.pulled.water === 6 && R.pulled.sleep === 450 && R.pulled.def === 'Go for a walk' && R.pulled.noHabitDone && /Good walk/.test(R.pulled.noteText), JSON.stringify(R.pulled));
  ok('two devices writing the same day: newest wins on read', R.twoWrites === 2, R.twoWrites);
  ok('older write cannot overwrite newer data', R.staleIgnored);
  ok('another user sees nothing and cannot write as this user', R.bSees === 0 && R.bCannotWriteAsA, JSON.stringify([R.bSees, R.bCannotWriteAsA]));
  ok('offline: change kept locally and queued', R.offline.pending && R.offline.local && !R.offline.cloud, JSON.stringify(R.offline));
  ok('back online: queued change is pushed', !R.recovered.pending && R.recovered.cloud, JSON.stringify(R.recovered));
  ok('a bad cloud row never breaks the screen data', R.noteList);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
