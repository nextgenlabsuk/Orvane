// End-to-end for the reported failure: the exact dental text -> server sanitiser -> editable preview -> confirm -> Store -> reload -> Supabase row -> second device.
// Run: node --experimental-strip-types tests/calendar_ai_exact_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app'); const SHOTS = process.env.SHOTS || '';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res));
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);

async function boot(browser, { width = 390, height = 844, scheme = 'dark', pref } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, hasTouch: width < 700, deviceScaleFactor: 2 });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  await ctx.addInitScript((pref) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); if (pref) localStorage.setItem('daymate:theme', pref); } catch (_) {} }, pref || null);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(500);
  return { ctx, page, errors };
}
let base;
const D = (page, off) => page.evaluate((o) => { const d = new Date(); d.setDate(d.getDate() + o); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }, off);

// Seed the planner and fake the signed-in server (replies are queued in window.__stub.next)
async function seed(page) {
  const [d1, d2, d3] = [await D(page, 1), await D(page, 2), await D(page, 3)]; const t0 = await D(page, 0);
  await page.evaluate(async ([t0, d1, d2, d3]) => {
    const { session } = await import('./js/session.js'); const { Store } = DAYMATE;
    Store.add('reminders', { title: 'Dentist', kind: 'event', category: 'personal', repeat: '', important: false, date: d3, time: '14:00', note: '', done: false });
    Store.add('reminders', { title: 'School run', kind: 'event', category: 'family', repeat: '', important: false, date: d1, time: '08:45', note: '', done: false });
    Store.add('tasks', { title: 'Call the bank', priority: 'high', category: 'personal', repeat: '', date: t0, time: '', completed: false, completedOn: '', completedAt: '' });
    Store.add('tasks', { title: 'Book MOT', priority: 'medium', category: 'personal', repeat: '', date: d2, time: '', completed: false, completedOn: '', completedAt: '' });
    Store.add('shopping', { name: 'Milk', checked: false });
    const state = { consent: new Date().toISOString(), calls: [], next: null };
    window.__stub = state;
    const q = () => { const b = { select() { return b; }, order() { return b; }, limit() { return b; }, eq() { return b; }, update() { return b; }, delete() { return b; },
      maybeSingle: () => Promise.resolve({ data: { ai_consent_at: state.consent }, error: null }),
      then(res, rej) { return Promise.resolve({ data: [], error: null }).then(res, rej); } }; return b; };
    session.client = { from: q, functions: { invoke: async (name, { body }) => { state.calls.push(body); const r = state.next; state.next = null; return r; } } };
    session.user = { id: 'u1', email: 'a@b.c' };
    DAYMATE.Account.set({ configured: true, user: { id: 'u1', email: 'a@b.c' } });
  }, [t0, d1, d2, d3]);
  await page.waitForTimeout(400);
  return { t0, d1, d2, d3 };
}
const reply = (page, o) => page.evaluate((o) => { window.__stub.next = { data: { conversationId: 'c1', messageId: 'm' + Math.random().toString(36).slice(2, 8), plan: 'free', used: 1, limit: 10, today: '', proposals: [], ...o }, error: null }; }, o);
const P = (o) => ({ op: 'add', kind: 'task', title: '', date: null, time: null, priority: 'medium', category: 'personal', repeat: '', important: false, note: '', date_basis: '', needs_clarification: null, conflict: null, items: [], target: null, changes: null, ask_date: false, ...o });
const ask = async (page, text) => { await page.fill('#aiInput', text); await page.click('.ai-send'); await page.waitForSelector('.ai-msg--assistant:last-child .ai-bubble:not(.ai-typing)'); await page.waitForTimeout(250); };
const state = (page, col) => page.evaluate((c) => DAYMATE.Store.state[c].map((x) => ({ ...x })), col);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

const EXACT = `This is a reminder that you have a dental appointment at Oakfield Dental Centre, on Wed 20 Jan at 11:00AM.

The address is: Oakfield Orthodontics, Unit 4 Example Court, High Street Manchester M1 1AA.

We do not have onsite parking but there is parking available within short walking distance at Market Square Car Park, Manchester, M1 1AA.

Telephone: 01614960123

Add this to my calendar.`;
// What a careless model could send back: no date, a year in the past, the organisation inside the address, the whole message in the note.
const SLOPPY = { op: 'add', kind: 'event', title: 'Dental Appointment', date: null, time: '11:00', needs_clarification: 'What date is this appointment?', organisation: 'Oakfield Orthodontics', building: 'Oakfield Dental Centre',
  location: 'Oakfield Orthodontics, Unit 4 Example Court, High Street Manchester M1 1AA', phone: '01614960123', parking: 'No onsite parking. Market Square Car Park Car Park, Example Court, Exampleton, Manchester, M1 1AA, within short walking distance.', note: EXACT, category: 'personal', priority: 'medium', repeat: '', important: false };

const openAiFromQuickAdd = async (page) => { await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.waitForTimeout(300); await page.evaluate(() => { const t = [...document.querySelectorAll('#m-quickadd button')].find((b) => /Ask AI/.test(b.textContent)); t.click(); }); };
(async () => {
  const L = await import('../supabase/functions/assistant/logic.ts');
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/`;
  const server_ = (o) => L.sanitizeProposals([o], '2026-12-02', undefined, EXACT)[0];
  const prop = { ...P({}), ...server_(SLOPPY) };
  ok('server: date resolved from "Wed 20 Jan" with today = 2 Dec 2026', prop.date === '2027-01-20' && !prop.needs_clarification, JSON.stringify([prop.date, prop.needs_clarification]));
  ok('server: address, phone, parking separate and tidy', prop.location === 'Unit 4 Example Court, High Street Manchester, M1 1AA' && prop.phone === '0161 496 0123' && /^No onsite parking/.test(prop.parking) && !/Market Square Car Park/.test(prop.location));
  ok('server: notes are not the pasted message', prop.note === '');

  const browser = await chromium.launch();
  let { ctx, page, errors } = await boot(browser, {});
  await seed(page);
  await openAiFromQuickAdd(page); await page.waitForSelector('#aiSheet.is-open'); await page.waitForTimeout(400);
  await reply(page, { reply: 'Here is the appointment. Please check it.', proposals: [{ ...prop, note: 'Dental appointment reminder.' }] });
  await ask(page, EXACT);
  const f = (k) => page.inputValue(`.ai-msg:last-child [data-f="${k}"]`);
  ok('preview: date already filled, no date question', (await page.inputValue('.ai-msg:last-child .ai-prop__date')) === '2027-01-20' && !/date/i.test(await page.textContent('.ai-msg:last-child .ai-prop__q') .catch(() => '')));
  ok('preview: every field in its own box', (await f('title')) === 'Dental Appointment' && (await f('organisation')) === 'Oakfield Orthodontics' && (await f('building')) === 'Oakfield Dental Centre' && (await f('time')) === '11:00'
    && (await f('location')) === 'Unit 4 Example Court, High Street Manchester, M1 1AA' && (await f('phone')) === '0161 496 0123' && /^No onsite parking/.test(await f('parking')) && (await f('note')) === 'Dental appointment reminder.');
  ok('preview: nothing saved yet', !(await state(page, 'reminders')).some((x) => x.title === 'Dental Appointment'));
  await page.click('.ai-msg:last-child [data-action="ai-add"]'); await page.waitForTimeout(400);
  const rec = (await state(page, 'reminders')).find((x) => x.title === 'Dental Appointment');
  ok('store: structured record saved', rec && rec.date === '2027-01-20' && rec.time === '11:00' && rec.kind === 'event' && rec.organisation === 'Oakfield Orthodontics' && rec.building === 'Oakfield Dental Centre' && rec.location === 'Unit 4 Example Court, High Street Manchester, M1 1AA'
    && rec.phone === '0161 496 0123' && /Market Square Car Park Car Park/.test(rec.parking) && rec.note === 'Dental appointment reminder.', JSON.stringify(rec));
  ok('store: parking address is not in the appointment address', rec && !/Market Square Car Park/.test(rec.location) && /M1 1AA/.test(rec.parking));
  await page.waitForTimeout(900); await page.reload(); await page.waitForFunction(() => window.DAYMATE && DAYMATE.Store.state.reminders); await page.waitForTimeout(600);
  const again = (await state(page, 'reminders')).find((x) => x.title === 'Dental Appointment');
  ok('after refresh: all fields kept', again && again.phone === '0161 496 0123' && again.organisation === 'Oakfield Orthodontics' && /Market Square Car Park/.test(again.parking) && again.date === '2027-01-20', JSON.stringify(again));
  // display: on its date in the planner day view, with phone + maps + separate parking
  await page.evaluate(() => DAYMATE.Store.update('reminders', DAYMATE.Store.state.reminders.find((x) => x.title === 'Dental Appointment').id, { date: new Date().toISOString().slice(0, 10) })); await page.waitForTimeout(200);
  await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(500);
  const row = await page.$(`.up[data-id="${again.id}"]`);
  ok('display: appears in Upcoming with Call and map buttons', row && !!(await row.$('a[href="tel:01614960123"]')) && (await row.$$('.mapbtn')).length >= 3);
  await page.click(`.up[data-id="${again.id}"] [data-action="appt-open"]`); await page.waitForSelector('#m-appt .sheet'); await page.waitForTimeout(300);
  const secs = await page.$$eval('#apptBody .ad-sec', (n) => n.map((x) => x.querySelector('h3').textContent));
  ok('display: sections shown separately, none empty', ['Where', 'Address', 'Postcode', 'Telephone', 'Parking', 'Notes'].every((k) => secs.includes(k)) && (await page.$$eval('#apptBody .ad-sec', (n) => n.every((x) => x.textContent.trim().length > 12))), secs.join());
  ok('display: postcode shown on its own', /M1 1AA/.test(await page.textContent('#apptBody .ad-sec--postcode')));
  ok('no page errors', errors.length === 0, errors.join('|'));
  await ctx.close();

  // Supabase representation + second device + an old record
  const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage(); const errs2 = [];
  await ctx2.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort()); p2.on('pageerror', (e) => errs2.push(e.message));
  await p2.goto(base); await p2.waitForFunction(() => window.DAYMATE); await p2.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  const R = await p2.evaluate(async (rec) => {
    const DM = window.DAYMATE; const { Store, storage } = DM; const { createSync } = await import('./js/sync.js');
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; be.seedUser(UA);
    be.tables.appointments.push({ id: 'old-1', user_id: UA, title: 'Old dentist', appt_date: '2026-12-20', appt_time: '09:00:00', note: 'before the change', location: null, done: false, category: 'personal', important: false, repeat: 'none', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z' });
    const session = { sync: null };
    const signIn = async (dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UA) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(UA), user: { id: UA, email: 'a@b.c' }, DM }); await session.sync.sync(); return session.sync; };
    let s = await signIn('A1');
    const mine = Store.add('reminders', { title: rec.title, kind: 'event', category: 'personal', repeat: '', important: false, date: rec.date, time: rec.time, note: rec.note, done: false, location: rec.location, organisation: rec.organisation, building: rec.building, phone: rec.phone, parking: rec.parking });
    await s.sync(); const row = be.tables.appointments.find((r) => r.id === mine.id);
    const oldA = Store.state.reminders.find((x) => x.title === 'Old dentist');
    localStorage.removeItem('daymate:cursor:' + UA);       // a second phone has its own sync position
    s = await signIn('B1');
    const onB = Store.state.reminders.find((x) => x.id === mine.id); const oldB = Store.state.reminders.find((x) => x.title === 'Old dentist');
    return { row, onB, oldA, oldB };
  }, rec);
  ok('supabase: appointment row has the structured columns', R.row && R.row.organisation === 'Oakfield Orthodontics' && R.row.building === 'Oakfield Dental Centre' && R.row.phone === '0161 496 0123' && /Market Square Car Park/.test(R.row.parking) && R.row.location === 'Unit 4 Example Court, High Street Manchester, M1 1AA' && R.row.appt_date === '2027-01-20' && /^11:00/.test(R.row.appt_time) && R.row.note === 'Dental appointment reminder.', JSON.stringify(R.row));
  ok('second device receives every field', R.onB && R.onB.phone === '0161 496 0123' && R.onB.organisation === 'Oakfield Orthodontics' && /Market Square Car Park/.test(R.onB.parking) && R.onB.date === '2027-01-20');
  ok('older record (no new columns) loads with empty fields on both devices', R.oldA && R.oldB && R.oldA.phone === '' && R.oldB.parking === '' && R.oldB.organisation === '' && R.oldB.title === 'Old dentist' && R.oldB.note === 'before the change');
  ok('no page errors (sync page)', errs2.length === 0, errs2.join('|'));
  await browser.close(); server.close();
  const bad = results.filter((r) => !r[1]); bad.forEach((r) => console.log('FAIL', r[0], r[2])); console.log(`${results.length - bad.length}/${results.length} passed`); process.exit(bad.length ? 1 : 0);
})();
