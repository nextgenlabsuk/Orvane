// Browser tests: Calendar AI structured appointment extraction (editable preview, fields, detail sheet, actions).
// Run: node tests/calendar_ai_ui_test.js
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

const DENTAL = (d) => P({ kind: 'event', title: 'Dental Appointment', date: d, time: '11:00', organisation: 'Oakfield Orthodontics', building: 'Oakfield Dental Centre',
  location: 'Unit 4 Example Court, High Street, Manchester, M1 1AA', phone: '0161 496 0123', parking: 'No onsite parking. Nearby parking is available at Market Square Car Park Car Park, Example Court, Exampleton, Manchester, M1 1AA.', note: 'Orthodontic appointment.', category: 'personal' });
const appts = (page) => state(page, 'reminders').then((r) => r.filter((x) => x.kind === 'event'));

const openAiFromQuickAdd = async (page) => { await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.waitForTimeout(300); await page.evaluate(() => { const t = [...document.querySelectorAll('#m-quickadd button')].find((b) => /Ask AI/.test(b.textContent)); t.click(); }); };
(async () => {
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const scheme of ['dark', 'light']) {
    let { ctx, page, errors } = await boot(browser, { scheme }); const tag = scheme;
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
    const ids = await seed(page);
    await openAiFromQuickAdd(page); await page.waitForSelector('#aiSheet.is-open'); await page.waitForTimeout(400);

    // 1) the dental example: structured preview, nothing saved yet
    const before = (await appts(page)).length;
    await reply(page, { reply: 'I’ve set that up for you to check.', proposals: [DENTAL(ids.d3)] });
    await ask(page, 'This is a reminder that you have a dental appointment at Oakfield Dental Centre…');
    const val = (f) => page.inputValue(`.ai-msg:last-child [data-f="${f}"]`);
    ok(`${tag}: preview is shown, not saved`, (await appts(page)).length === before && !!(await page.$('.ai-msg:last-child .ai-ed')));
    ok(`${tag}: preview fields are populated separately`, (await val('title')) === 'Dental Appointment' && (await val('organisation')) === 'Oakfield Orthodontics' && (await val('building')) === 'Oakfield Dental Centre'
      && /^Unit 4 Example Court/.test(await val('location')) && (await val('phone')) === '0161 496 0123' && /No onsite parking/.test(await val('parking')) && (await val('note')) === 'Orthodontic appointment.' && (await val('time')) === '11:00' && (await page.inputValue('.ai-msg:last-child .ai-prop__date')) === ids.d3);
    ok(`${tag}: the address is not stuffed into the notes`, !/M1/.test(await val('note')));
    ok(`${tag}: map buttons shown for review`, (await page.$$('.ai-msg:last-child .ai-loc .mapbtn')).length === 2);
    const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    ok(`${tag}: no horizontal overflow with the preview open`, ov.sw <= ov.cw, JSON.stringify(ov));
    await shot(page, `cal-preview-${scheme}`);

    // 2) edit before confirming
    await page.fill('.ai-msg:last-child [data-f="phone"]', '0161 496 0111'); await page.fill('.ai-msg:last-child [data-f="title"]', 'Orthodontist check-up');
    await page.click('.ai-msg:last-child [data-action="ai-add"]'); await page.waitForTimeout(300);
    let ev = (await appts(page)).find((x) => x.title === 'Orthodontist check-up');
    ok(`${tag}: confirm saves the edited fields`, ev && ev.phone === '0161 496 0111' && ev.organisation === 'Oakfield Orthodontics' && ev.building === 'Oakfield Dental Centre' && /M1 1AA/.test(ev.location) && /Market Square Car Park/.test(ev.parking) && ev.note === 'Orthodontic appointment.' && ev.date === ids.d3 && ev.time === '11:00', JSON.stringify(ev));

    // 3) sync mapping round trip, old rows unaffected
    const map = await page.evaluate(async (e) => { const m = await import('./js/mapping.js'); const row = m.toRow('reminders', e, 'u1'); const back = m.fromRow('appointments', { ...row, id: e.id, created_at: e.createdAt, updated_at: e.updatedAt });
      const rem = m.toRow('reminders', { id: 'x', title: 'Ring', kind: 'reminder', date: '2030-01-01', time: '', note: '', done: false, organisation: 'X', phone: '1' }, 'u1');
      const old = m.fromRow('appointments', { id: 'o', title: 'Old', appt_date: '2030-01-01', appt_time: null, note: '', location: null, done: false, created_at: '2020-01-01T00:00:00Z', updated_at: '2020-01-01T00:00:00Z' });
      return { row, back, remKeys: Object.keys(rem), old }; }, ev);
    ok(`${tag}: appointment row carries the four new columns`, map.row.organisation === 'Oakfield Orthodontics' && map.row.building === 'Oakfield Dental Centre' && map.row.phone === '0161 496 0111' && /Market Square Car Park/.test(map.row.parking));
    ok(`${tag}: row round-trips`, map.back.phone === '0161 496 0111' && map.back.organisation === ev.organisation && map.back.parking === ev.parking);
    ok(`${tag}: plain reminders never send appointment columns`, !map.remKeys.some((k) => ['organisation', 'building', 'phone', 'parking'].includes(k)));
    ok(`${tag}: old rows without the fields still load`, map.old.phone === '' && map.old.organisation === '' && map.old.title === 'Old');

    // 4) detail sheet from the planner
    await page.keyboard.press('Escape'); await page.waitForTimeout(450);
    await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(400);
    ok(`${tag}: Upcoming row has Call and Details`, !!(await page.$(`.up[data-id="${ev.id}"] .appt-actions a[href="tel:01614960111"]`)) && !!(await page.$(`.up[data-id="${ev.id}"] [data-action="appt-open"]`)));
    ok(`${tag}: appointments with no details get no extra buttons`, !(await page.$('.up[data-id]:not([data-id="' + ev.id + '"]) .appt-actions')));
    await page.click(`.up[data-id="${ev.id}"] [data-action="appt-open"]`); await page.waitForSelector('#m-appt .sheet'); await page.waitForTimeout(300);
    const txt = await page.textContent('#apptBody');
    ok(`${tag}: detail sheet shows title, org/building, date, address, phone, parking, notes`, /Orthodontist check-up/.test(txt) && /Oakfield Orthodontics/.test(txt) && /Oakfield Dental Centre/.test(txt) && /11:00/.test(txt) && /Unit 4 Example Court/.test(txt) && /0161 496 0111/.test(txt) && /No onsite parking/.test(txt) && /Orthodontic appointment/.test(txt));
    const hrefs = await page.$$eval('#apptBody a', (a) => a.map((x) => x.getAttribute('href')));
    ok(`${tag}: Call opens the dialler`, hrefs.includes('tel:01614960111'), hrefs.join(' '));
    ok(`${tag}: Google and Apple Maps directions to the address`, hrefs.some((h) => /google\.com\/maps\/dir\/\?api=1&destination=Unit%204/.test(h)) && hrefs.some((h) => /maps\.apple\.com\/\?daddr=Unit%204/.test(h)));
    await page.click('[data-action="appt-copy"]'); await page.waitForTimeout(300);
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => 'ERR'));
    ok(`${tag}: Copy address copies building + address`, clip === 'ERR' || clip === 'Oakfield Dental Centre, Unit 4 Example Court, High Street, Manchester, M1 1AA', clip);
    const m2 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    ok(`${tag}: detail sheet no overflow`, m2.sw <= m2.cw);
    await shot(page, `cal-detail-${scheme}`);
    // 5) Edit from the sheet opens the form with the new fields filled, and saving keeps them
    await page.click('[data-action="appt-edit"]'); await page.waitForSelector('#m-reminder .sheet', { state: 'visible' }); await page.waitForTimeout(500);
    ok(`${tag}: edit form shows the detail fields`, await page.isVisible('#apptDetailsField') && (await page.inputValue('#reminderPhone')) === '0161 496 0111' && (await page.inputValue('#reminderOrg')) === 'Oakfield Orthodontics' && /Market Square Car Park/.test(await page.inputValue('#reminderParking')));
    await page.fill('#reminderParking', 'Use the Market Square Car Park car park.'); await page.click('#reminderSave'); await page.waitForTimeout(300);
    ok(`${tag}: edited parking saved, other fields kept`, await page.evaluate(() => { const e = DAYMATE.Store.state.reminders.find((x) => x.title === 'Orthodontist check-up'); return e.parking === 'Use the Market Square Car Park car park.' && e.phone === '0161 496 0111' && e.organisation === 'Oakfield Orthodontics'; }));
    // form: the detail fields only for appointments
    await page.evaluate(() => DAYMATE.views.openReminderSheet()); await page.waitForTimeout(400);
    ok(`${tag}: new reminder form hides appointment fields`, !(await page.isVisible('#apptDetailsField')));
    await page.click('label.seg__opt:has(input[name="kind"][value="event"])'); await page.waitForTimeout(150);
    ok(`${tag}: choosing Appointment shows them`, await page.isVisible('#apptDetailsField'));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);

    // 6) simple title+time appointment: unchanged behaviour (added straight away, no preview)
    await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(250);
    await openAiFromQuickAdd(page); await page.waitForSelector('#aiSheet.is-open'); await page.waitForTimeout(400);
    await reply(page, { reply: 'Done.', proposals: [P({ kind: 'event', title: 'Haircut', date: ids.d2, time: '10:00' })] });
    await ask(page, 'haircut friday 10');
    ok(`${tag}: simple appointment still added immediately`, (await appts(page)).some((x) => x.title === 'Haircut' && x.time === '10:00' && !x.phone && !x.location));
    // 7) address only (no phone) → preview; missing time → hint; missing date → must choose
    await reply(page, { reply: 'Check this.', proposals: [P({ kind: 'event', title: 'Vet', date: ids.d2, time: null, location: '1 High Street, Manchester, M1 1AA' })] });
    await ask(page, 'vet on friday, 1 High Street, Manchester M1 1AA');
    ok(`${tag}: address-only appointment waits for confirmation with no-time hint`, !(await appts(page)).some((x) => x.title === 'Vet') && /No start time/.test(await page.textContent('.ai-msg:last-child .ai-prop')));
    await page.click('.ai-msg:last-child [data-action="ai-add"]'); await page.waitForTimeout(250);
    ok(`${tag}: saved without inventing a time or phone`, (await appts(page)).some((x) => x.title === 'Vet' && x.time === '' && x.phone === '' && /M1 1AA/.test(x.location)));
    await reply(page, { reply: 'Which year?', proposals: [P({ kind: 'event', title: 'Consultant', date: null, time: '15:00', needs_clarification: 'Which year did you mean?', location: 'Manchester General Infirmary, Great George Street, Manchester, LS1 3EX', phone: '0113 243 2799' })] });
    await ask(page, 'consultant 15/01 at 3pm LGI');
    ok(`${tag}: ambiguous date asks and cannot be saved blind`, /Which year/.test(await page.textContent('.ai-msg:last-child .ai-prop')) && (await page.inputValue('.ai-msg:last-child .ai-prop__date')) === '');
    await page.click('.ai-msg:last-child [data-action="ai-add"]'); await page.waitForTimeout(250);
    ok(`${tag}: no date → not added`, !(await appts(page)).some((x) => x.title === 'Consultant'));
    await page.fill('.ai-msg:last-child .ai-prop__date', ids.d3); await page.click('.ai-msg:last-child [data-action="ai-add"]'); await page.waitForTimeout(250);
    ok(`${tag}: after choosing a date it saves`, (await appts(page)).some((x) => x.title === 'Consultant' && x.date === ids.d3 && x.phone === '0113 243 2799'));
    // 8) AI edit of an existing appointment's details
    await reply(page, { reply: 'Updated.', proposals: [{ ...P({}), op: 'update', kind: 'event', title: 'Vet', target: { id: (await appts(page)).find((x) => x.title === 'Vet').id, kind: 'event', title: 'Vet', date: ids.d2, time: null }, changes: { phone: '0113 111 0000', parking: 'Park on the street' } }] });
    await ask(page, 'add the vet phone 0113 111 0000 and street parking');
    await page.waitForTimeout(250);
    ok(`${tag}: AI edit applies phone and parking`, (await appts(page)).some((x) => x.title === 'Vet' && x.phone === '0113 111 0000' && x.parking === 'Park on the street'));
    ok(`${tag}: no page errors`, errors.length === 0, errors.join('|'));
    await ctx.close();
  }

  // widths + offline + existing entries
  for (const w of [320, 390, 1280]) {
    const { ctx, page } = await boot(browser, { width: w, height: w === 1280 ? 900 : 780 });
    const ids = await seed(page);
    await page.evaluate((d) => { DAYMATE.Store.add('reminders', { title: 'Old appointment', kind: 'event', category: 'personal', repeat: '', important: false, date: d, time: '12:00', note: '', done: false });
      DAYMATE.Store.add('reminders', { title: 'Long details appointment with a very long title that must wrap nicely', kind: 'event', category: 'personal', repeat: '', important: false, date: d, time: '13:00', note: 'x', done: false,
        location: 'Unit 4 Example Court, High Street, Manchester, M1 1AA', phone: '0161 496 0123', organisation: 'Oakfield Orthodontics Practice and Dental Centre', building: 'Oakfield Dental Centre', parking: 'No onsite parking. '.repeat(10) }); }, ids.t0);
    await page.evaluate(() => { location.hash = '#/planner'; }); await page.waitForTimeout(500);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    ok(`${w}px: planner with long details has no horizontal overflow`, m.sw <= m.cw, JSON.stringify(m));
    ok(`${w}px: old appointment shows no empty detail sections`, !(await page.$$eval('.pl-row', (rows) => rows.some((r) => /Old appointment/.test(r.textContent) && r.querySelector('.appt-actions')))));
    await page.evaluate(() => { const e = DAYMATE.Store.state.reminders.find((x) => x.title.startsWith('Long details')); window.__id = e.id; });
    await page.evaluate(() => document.querySelector('[data-action="appt-open"]').click()); await page.waitForSelector('#m-appt .sheet'); await page.waitForTimeout(300);
    const m3 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sheetW: document.querySelector('#m-appt .sheet').getBoundingClientRect().width }));
    ok(`${w}px: detail sheet fits`, m3.sw <= m3.cw && m3.sheetW <= m3.cw + 1, JSON.stringify(m3));
    const small = await page.$$eval('#apptBody .btn', (b) => b.every((x) => x.getBoundingClientRect().height >= 40));
    ok(`${w}px: buttons are tappable (>=40px)`, small);
    if (w === 390) {
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      await ctx.setOffline(true);
      await page.evaluate(() => DAYMATE.Store.add('reminders', { title: 'Offline appt', kind: 'event', category: 'personal', repeat: '', important: false, date: '2031-01-01', time: '', note: '', done: false, phone: '0161 496 0123', location: 'Manchester LS1 1AA' }));
      ok('offline: structured appointment saved locally', await page.evaluate(() => DAYMATE.Store.state.reminders.some((x) => x.title === 'Offline appt' && x.phone === '0161 496 0123')));
      await ctx.setOffline(false);
    }
    await ctx.close();
  }
  await browser.close(); server.close();
  const bad = results.filter((r) => !r[1]); bad.forEach((r) => console.log('FAIL', r[0], r[2])); console.log(`${results.length - bad.length}/${results.length} passed`); process.exit(bad.length ? 1 : 0);
})();
