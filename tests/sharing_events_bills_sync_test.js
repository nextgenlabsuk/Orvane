// Sharing stage 3: calendar events and bills are shared one at a time; bill amounts follow their bill.   Run: node tests/sharing_events_bills_sync_test.js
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
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE && window.__daymatePlanner); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  const R = await page.evaluate(async () => {
    const R = {}; const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js');
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    be.seedUser(UA); be.seedUser(UB);
    const session = { sync: null };
    const signIn = async (uid, dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(uid), user: { id: uid, email: uid }, DM }); await session.sync.sync(); return session.sync; };
    const mine = (t, title) => be.tables[t].filter((r) => r.title === title);
    const seen = () => Store.state.reminders.map((i) => i.title).sort().join(',');
    const amountRows = (bill) => be.tables.household_info.filter((r) => r.category === 'amount' && r.label === bill);
    localStorage.clear();

    // 1. a database without migration 022: nothing about circles is sent for events and bills
    await signIn(UA, 'A1');
    const play = Store.add('reminders', { kind: 'event', title: 'School play', date: '2026-12-11', time: '18:00', note: '', location: '', organisation: '', building: '', phone: '', parking: '', category: 'family', repeat: '', important: false, done: false });
    Store.add('reminders', { kind: 'event', title: 'Dentist', date: '2026-12-10', time: '09:00', note: '', location: '', organisation: '', building: '', phone: '', parking: '', category: 'personal', repeat: '', important: false, done: false });
    const rent = Store.add('reminders', { kind: 'bill', title: 'Rent', date: '2026-12-28', time: '', note: '', location: '', category: 'bills', repeat: '', important: false, done: false });
    Store.add('reminders', { kind: 'bill', title: 'Phone', date: '2026-12-20', time: '', note: '', location: '', category: 'bills', repeat: '', important: false, done: false });
    const water = Store.add('reminders', { kind: 'bill', title: 'Water', date: '2026-12-15', time: '', note: '', location: '', category: 'bills', repeat: 'monthly', important: false, done: false });
    Store.add('household', { kind: 'amount', title: rent.id, text: '', pence: 65000 });
    Store.add('household', { kind: 'amount', title: Store.state.reminders.find((i) => i.title === 'Phone').id, text: '', pence: 3000 });
    await session.sync.sync();
    R.noColBefore = [...be.tables.appointments, ...be.tables.reminders].length === 5 && [...be.tables.appointments, ...be.tables.reminders].every((r) => !('circle_id' in r));
    R.offerFlag = !!(Account.circle && Account.circle.eventsBills);

    // 2. the database learns about it; A and B join; nothing is shared automatically
    be.eventsBills = true;
    const inv = (await be.client(UA).rpc('circle_create_invite')).data;
    R.join = (await be.client(UB).rpc('circle_join', { p_code: inv.code })).data.ok;
    await signIn(UB, 'B1');
    R.bSeesNothing = seen() === '';
    await signIn(UA, 'A1'); await session.sync.sync();
    R.flag = !!(Account.circle && Account.circle.eventsBills);
    R.privateCols = [...be.tables.appointments, ...be.tables.reminders].every((r) => !r.circle_id);

    // 3. A shares School play, Rent and Water (one at a time)
    const cid = Account.circle.id;
    [play.id, rent.id, water.id].forEach((id) => Store.update('reminders', id, { circleId: cid }));
    await session.sync.sync();
    R.sharedRows = [...be.tables.appointments, ...be.tables.reminders].filter((r) => r.circle_id).map((r) => r.title).sort().join(',');
    R.rentAmountShared = amountRows(rent.id).map((r) => !!r.circle_id).join();
    R.phoneAmountPrivate = amountRows(Store.state.reminders.find((i) => i.title === 'Phone').id).map((r) => !r.circle_id).join();

    // 4. B sees exactly those, marked as A's, with the Rent amount
    await signIn(UB, 'B1'); await session.sync.sync();
    R.bSees = seen();
    R.bOwner = Store.state.reminders.every((i) => i.ownerId === UA && i.circleId === cid);
    R.bAmount = Store.state.household.filter((i) => i.kind === 'amount').map((i) => i.pence).join();
    await session.sync.sync();
    R.bAlerts = Store.state.notifications.filter((n) => n.dedupeKey.startsWith('shared:')).map((n) => n.title + ' | ' + n.body.split(' · ')[0]).sort().join(';');
    R.bCopies = be.tables.appointments.concat(be.tables.reminders).filter((r) => r.user_id === UB).length;

    // 5. B ticks the Rent: it changes A's row in place; B changes the amount: A's row changes too
    const bRent = Store.state.reminders.find((i) => i.title === 'Rent');
    Store.update('reminders', bRent.id, { done: true }); await session.sync.sync();
    R.rentDone = mine('reminders', 'Rent').map((r) => [r.user_id === UA, r.done]).join(';');
    Store.update('household', Store.state.household.find((i) => i.kind === 'amount').id, { pence: 66000 }); await session.sync.sync();
    R.amountEdited = amountRows(rent.id).map((r) => [r.user_id === UA, r.value]).join(';');
    R.stillNoCopies = be.tables.appointments.concat(be.tables.reminders).filter((r) => r.user_id === UB).length === 0;

    // 6. B ticks the repeating Water bill: the next one is B's, still shared, and A sees it
    const bWater = Store.state.reminders.find((i) => i.title === 'Water');
    Store.update('reminders', bWater.id, { done: true }); window.__daymatePlanner.spawnNext('reminders', Store.get('reminders', bWater.id)); await session.sync.sync();
    const nextWater = be.tables.reminders.filter((r) => r.title === 'Water' && r.user_id === UB);
    R.nextWater = nextWater.map((r) => [!!r.circle_id, r.done]).join(';');
    R.waterOldStillA = mine('reminders', 'Water').filter((r) => r.user_id === UA).length === 1;

    // 7. B removes the shared event: A's row is soft-deleted (still A's)
    Store.remove('reminders', Store.state.reminders.find((i) => i.title === 'School play').id); await session.sync.sync();
    R.playRemoved = mine('appointments', 'School play').map((r) => [r.user_id === UA, !!r.deleted_at]).join(';');

    // 8. A sees B's tick, B's amount and B's Water; then A stops sharing Rent: it leaves B's device
    await signIn(UA, 'A1'); await session.sync.sync();
    R.aSeesTick = Store.state.reminders.find((i) => i.title === 'Rent').done === true;
    R.aSeesAmount = Store.state.household.find((i) => i.kind === 'amount' && i.title === rent.id).pence;
    R.aAlerts = Store.state.notifications.filter((n) => n.dedupeKey.startsWith('shared:')).map((n) => n.body.split(' · ')[0]).join(';');
    R.aSeesNextWater = Store.state.reminders.some((i) => i.title === 'Water' && i.ownerId === UB);
    Store.update('reminders', rent.id, { circleId: '' }); await session.sync.sync();
    R.rentUnshared = mine('reminders', 'Rent').map((r) => !r.circle_id).join() + '|' + amountRows(rent.id).map((r) => !r.circle_id).join();
    await signIn(UB, 'B1'); await session.sync.sync();
    R.bLostRent = !Store.state.reminders.some((i) => i.title === 'Rent') && !Store.state.household.some((i) => i.kind === 'amount');

    // 9. leaving: shared things go back to their owners, nobody gets a copy
    R.leave = (await be.client(UB).rpc('circle_leave')).data.ok;
    await session.sync.sync(); R.bAfter = seen();
    await signIn(UA, 'A1'); await session.sync.sync();
    R.aAfter = Store.state.reminders.filter((i) => i.ownerId && i.ownerId !== UA).length;
    R.noneShared = [...be.tables.appointments, ...be.tables.reminders, ...be.tables.household_info].every((r) => !r.circle_id);
    R.aKeeps = ['School play', 'Dentist', 'Rent', 'Phone'].every((t) => Store.state.reminders.some((i) => i.title === t) || t === 'School play');
    return R;
  });
  ok('before migration 022 no circle column is sent for events or bills', R.noColBefore);
  ok('the app does not offer sharing until the database says it can', R.offerFlag === false || R.offerFlag === undefined);
  ok('joining shares NO events or bills', R.join === true && R.bSeesNothing && R.privateCols, JSON.stringify([R.join, R.bSeesNothing, R.privateCols]));
  ok('once supported the app is told', R.flag === true);
  ok('A shares one event and two bills by choice', R.sharedRows === 'Rent,School play,Water', R.sharedRows);
  ok('the shared bill\'s amount follows it; the private bill\'s stays private', R.rentAmountShared === 'true' && R.phoneAmountPrivate === 'true', JSON.stringify([R.rentAmountShared, R.phoneAmountPrivate]));
  ok('B sees only the shared ones, marked as A\'s, plus the Rent amount', R.bSees === 'Rent,School play,Water' && R.bOwner && R.bAmount === '65000', JSON.stringify([R.bSees, R.bOwner, R.bAmount]));
  ok('B gets one alert for each thing A shared, naming A, once only', R.bAlerts === 'Your partner shared a bill with you | Rent;Your partner shared a bill with you | Water;Your partner shared an appointment with you | School play', R.bAlerts);
  ok('nothing is duplicated under B', R.bCopies === 0 && R.stillNoCopies, String(R.bCopies));
  ok('B ticking the bill changes A\'s row in place', R.rentDone === 'true,true', R.rentDone);
  ok('B changing the amount changes A\'s amount row', R.amountEdited.startsWith('true,') && R.amountEdited.includes('66000'), R.amountEdited);
  ok('B ticking the repeating bill makes the next one B\'s own, still shared', R.nextWater === 'true,false' && R.waterOldStillA, JSON.stringify([R.nextWater, R.waterOldStillA]));
  ok('B removing the shared event soft-deletes A\'s row (still A\'s)', R.playRemoved === 'true,true', R.playRemoved);
  ok('A is told about the Water bill B made, and about nothing of A\'s own', R.aAlerts === 'Water', R.aAlerts);
  ok('A sees B\'s tick, amount and next Water bill', R.aSeesTick && R.aSeesAmount === 66000 && R.aSeesNextWater, JSON.stringify([R.aSeesTick, R.aSeesAmount, R.aSeesNextWater]));
  ok('A stopping sharing a bill makes its amount private too', R.rentUnshared === 'true|true', R.rentUnshared);
  ok('...and it disappears from B\'s phone', R.bLostRent);
  ok('leaving: nothing shared, no copies, B keeps only their own', R.leave === true && R.noneShared && R.aAfter === 0 && R.bAfter === 'Water', JSON.stringify([R.leave, R.noneShared, R.aAfter, R.bAfter]));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
