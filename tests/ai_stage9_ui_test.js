// Browser tests: Stage 9 Orvane AI upgrade (household, chores, key dates, shopping detail, wellbeing, confirmations).
// Run: node tests/ai_stage9_ui_test.js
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

const NOW = (page) => page.evaluate(() => new Date().toLocaleDateString('en-CA'));
const last = (page) => page.textContent('.ai-msg:last-child');
const tap = async (page, sel) => { await page.click(sel); await page.waitForTimeout(250); };
const hh = (page) => page.evaluate(() => DAYMATE.Store.state.household.map((x) => ({ ...x })));
const target = (id, kind, title, date = null) => ({ id, kind, title, date, time: null });

const openAiFromQuickAdd = async (page) => { await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.waitForTimeout(300); await page.evaluate(() => { const t = [...document.querySelectorAll('#m-quickadd button')].find((b) => /Ask AI/.test(b.textContent)); t.click(); }); };
(async () => {
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const w of [390, 320]) {
    const tag = `${w}px`;
    const { ctx, page, errors } = await boot(browser, { width: w });
    const ids = await seed(page); const today = ids.t0;
    await page.evaluate(() => { const S = DAYMATE.Store; S.add('household', { kind: 'note', title: 'Bin day', text: 'Thursday', createdAt: '' }); S.add('wellbeing', { kind: 'habit_def', day: new Date().toLocaleDateString('en-CA'), ref: '', value: 1, text: 'Go for a walk' }); });
    await openAiFromQuickAdd(page); await page.waitForSelector('#aiSheet.is-open'); await page.waitForTimeout(450);
    const q = async (text, proposals, replyText = 'Done.') => { await reply(page, { reply: replyText, proposals }); await ask(page, text); };

    /* ---- shopping: quantities and aisles ---- */
    await q('we need 2 litres of oat milk and some bin bags', [P({ kind: 'shopping', title: 'Oat milk, Bin bags', items: ['Oat milk', 'Bin bags'], entries: [{ name: 'Oat milk', quantity: '2 litres', category: 'dairy' }, { name: 'Bin bags', quantity: '', category: 'household' }] })]);
    let shop = await state(page, 'shopping'); const oat = shop.find((s) => s.name === 'Oat milk'), bags = shop.find((s) => s.name === 'Bin bags');
    ok(`${tag}: shopping entry keeps quantity and aisle`, oat && oat.quantity === '2 litres' && oat.category === 'dairy' && bags && bags.category === 'household' && bags.quantity === '');
    ok(`${tag}: card shows quantity × name`, /2 litres × Oat milk/.test(await last(page)) || /Added 2 items/.test(await last(page)));
    await q('x', [P({ kind: 'shopping', title: 'eggs', items: ['2 litres of juice', 'Peanut butter'] })]);
    shop = await state(page, 'shopping');
    ok(`${tag}: older name-only shopping messages still parse quantity and aisle`, (() => { const j = shop.find((s) => s.name === 'juice'), p = shop.find((s) => s.name === 'Peanut butter'); return j && j.quantity === '2 litres' && j.category === 'drinks' && p && p.category === 'pantry'; })());
    await q('x', [P({ kind: 'shopping', title: 'Bad aisle', entries: [{ name: 'Bananas', quantity: '6', category: 'bogus' }] })]);
    ok(`${tag}: an invalid aisle falls back to the app's own guess`, (await state(page, 'shopping')).find((s) => s.name === 'Bananas').category === 'produce');
    const milkId = (await state(page, 'shopping')).find((s) => s.name === 'Milk').id;
    await q('make the milk 4 pints, it goes in dairy', [P({ op: 'update', kind: 'shopping', title: 'Milk', target: target(milkId, 'shopping', 'Milk'), changes: { quantity: '4 pints', category: 'dairy' } })]);
    const milk = (await state(page, 'shopping')).find((s) => s.id === milkId);
    ok(`${tag}: shopping update changes quantity and aisle`, milk.quantity === '4 pints' && milk.category === 'dairy');
    await q('x', [P({ kind: 'shopping', title: 'oat milk', entries: [{ name: 'oat milk', quantity: '1', category: 'dairy' }] })]);
    ok(`${tag}: no duplicate shopping items`, (await state(page, 'shopping')).filter((s) => s.name.toLowerCase() === 'oat milk').length === 1);

    /* ---- household notes ---- */
    await q('the stopcock is under the sink', [P({ kind: 'home_note', title: 'Stopcock', note: 'Under the kitchen sink' })]);
    let h = await hh(page); const sc = h.find((x) => x.kind === 'note' && x.title === 'Stopcock');
    ok(`${tag}: household note added straight away`, sc && sc.text === 'Under the kitchen sink');
    ok(`${tag}: shown as a household note`, /Household note/.test(await page.textContent('.ai-msg:last-child .ai-prop')) || /Added the note/.test(await last(page)));
    const bin = h.find((x) => x.title === 'Bin day');
    await q('add recycling is alternate weeks to bin day', [P({ op: 'update', kind: 'home_note', title: 'Bin day', target: target(bin.id, 'home_note', 'Bin day'), changes: { note: 'Recycling alternate weeks' } })]);
    ok(`${tag}: a note is added TO, never replaced`, (await hh(page)).find((x) => x.id === bin.id).text === 'Thursday\nRecycling alternate weeks');
    await q('x', [P({ op: 'update', kind: 'home_note', title: 'Bin day', target: target(bin.id, 'home_note', 'Bin day'), changes: { note: 'y'.repeat(600) } })]);
    ok(`${tag}: an over-long addition is refused and the note is untouched`, (await hh(page)).find((x) => x.id === bin.id).text === 'Thursday\nRecycling alternate weeks');

    /* ---- key dates ---- */
    const nextYear = `${Number(today.slice(0, 4)) + 1}-03-03`;
    await q("Mum's birthday is 3 March", [P({ kind: 'home_date', title: "Mum's birthday", date: nextYear, repeat: 'yearly' })]);
    const bd = (await hh(page)).find((x) => x.kind === 'date' && x.title === "Mum's birthday");
    ok(`${tag}: key date saved with yearly repeat`, bd && bd.date === nextYear && bd.repeat === 'yearly');
    ok(`${tag}: confirmation says key date`, /key date/i.test(await last(page)));
    await q('boiler service sometime', [P({ kind: 'home_date', title: 'Boiler service', date: null, needs_clarification: 'Which day is the boiler service?' })]);
    ok(`${tag}: key date without a day asks, saves nothing`, !(await hh(page)).some((x) => x.title === 'Boiler service') && !!(await page.$('.ai-msg:last-child .ai-prop__date')));
    await page.fill('.ai-msg:last-child .ai-prop__date', ids.d3); await tap(page, '.ai-msg:last-child [data-action="ai-add"]');
    ok(`${tag}: picking the day saves it`, (await hh(page)).some((x) => x.title === 'Boiler service' && x.date === ids.d3));
    await q('move mum birthday', [P({ op: 'update', kind: 'home_date', title: "Mum's birthday", target: target(bd.id, 'home_date', "Mum's birthday", bd.date), changes: { date: `${Number(today.slice(0, 4)) + 1}-03-04` } })]);
    ok(`${tag}: key date can be moved`, (await hh(page)).find((x) => x.id === bd.id).date.endsWith('-03-04'));

    /* ---- chores ---- */
    await q('the bins go out every thursday', [P({ kind: 'chore', title: 'Take the bins out', date: ids.d2, every: 'weekly' })]);
    const chore = (await hh(page)).find((x) => x.kind === 'chore' && x.title === 'Take the bins out');
    ok(`${tag}: chore added with due day and weekly repeat`, chore && chore.due === ids.d2 && chore.every === 'weekly' && chore.done === false);
    await q('I should clean the oven at some point', [P({ kind: 'chore', title: 'Clean the oven', date: null })]);
    ok(`${tag}: chore with no day is allowed and does not ask`, (await hh(page)).some((x) => x.title === 'Clean the oven' && x.due === '') && !(await page.$('.ai-msg:last-child .ai-prop__date')));
    await q('did the bins', [P({ op: 'complete', kind: 'chore', title: 'Take the bins out', target: target(chore.id, 'chore', 'Take the bins out', chore.due) })]);
    let c2 = (await hh(page)).find((x) => x.id === chore.id);
    ok(`${tag}: completing a repeating chore rolls it forward and keeps it open`, c2.done === false && c2.due > ids.d2 && c2.lastDone === today, JSON.stringify(c2));
    await tap(page, '.ai-msg:last-child [data-action="ai-undo"]').catch(() => {});
    await q('move bins to tomorrow', [P({ op: 'update', kind: 'chore', title: 'x', target: target(chore.id, 'chore', 'Take the bins out'), changes: { date: ids.d1, every: 'fortnightly' } })]);
    c2 = (await hh(page)).find((x) => x.id === chore.id);
    ok(`${tag}: chore can be rescheduled and its frequency changed`, c2.due === ids.d1 && c2.every === 'fortnightly');
    const oven = (await hh(page)).find((x) => x.title === 'Clean the oven');
    await q('oven done', [P({ op: 'complete', kind: 'chore', title: 'Clean the oven', target: target(oven.id, 'chore', 'Clean the oven') })]);
    ok(`${tag}: a one-off chore becomes done`, (await hh(page)).find((x) => x.id === oven.id).done === true);

    /* ---- deletes always wait ---- */
    for (const [label, kind, rec] of [['note', 'home_note', sc], ['key date', 'home_date', bd], ['chore', 'chore', chore]]) {
      await q(`delete ${label}`, [P({ op: 'delete', kind, title: rec.title, requires_confirm: true, target: target(rec.id, kind, rec.title) })]);
      ok(`${tag}: ${label} delete not applied automatically`, (await hh(page)).some((x) => x.id === rec.id) && !!(await page.$('.ai-msg:last-child .ai-prop.is-delete .btn--danger')));
      await tap(page, '.ai-msg:last-child .ai-prop.is-delete [data-action="ai-skip"]');
      ok(`${tag}: "Keep it" keeps the ${label}`, (await hh(page)).some((x) => x.id === rec.id));
      await q(`delete ${label} please`, [P({ op: 'delete', kind, title: rec.title, requires_confirm: true, target: target(rec.id, kind, rec.title) })]);
      await tap(page, '.ai-msg:last-child .ai-prop.is-delete [data-action="ai-add"]');
      ok(`${tag}: tapping Delete removes the ${label}`, !(await hh(page)).some((x) => x.id === rec.id));
      await tap(page, '.ai-msg:last-child [data-action="ai-undo"]');
      ok(`${tag}: ...and Undo brings it back`, (await hh(page)).some((x) => x.id === rec.id));
    }
    // a delete without the server flag is still never auto-applied (the app checks the op itself)
    await q('x', [P({ op: 'delete', kind: 'home_note', title: 'Bin day', target: target(bin.id, 'home_note', 'Bin day') })]);
    ok(`${tag}: delete without the flag still waits`, (await hh(page)).some((x) => x.id === bin.id));
    // and cannot run from code without the confirmation either
    const refused = await page.evaluate((id) => { const A = window.__daymateAssistant; const m = A.ui.messages[A.ui.messages.length - 1]; return A.addProposal(m.id, 0); }, bin.id);
    ok(`${tag}: nothing deletes without confirmation, even programmatically`, refused === false && (await hh(page)).some((x) => x.id === bin.id));
    await tap(page, '.ai-msg:last-child .ai-prop.is-delete [data-action="ai-skip"]');
    await q('x', [P({ op: 'delete', kind: 'chore', title: 'Ghost chore', requires_confirm: true, target: target('00000000-0000-4000-8000-000000000000', 'chore', 'Ghost chore') })]);
    await tap(page, '.ai-msg:last-child .ai-prop.is-delete [data-action="ai-add"]');
    ok(`${tag}: a record that does not exist is reported, nothing changes`, /isn’t in your planner|couldn’t find/.test(await last(page)));
    const before = (await hh(page)).length;
    await q('x', [P({ op: 'complete', kind: 'home_date', title: 'x', target: target(bd.id, 'home_date', "Mum's birthday") })]);
    ok(`${tag}: key dates cannot be "completed"`, (await hh(page)).length === before && (await hh(page)).find((x) => x.id === bd.id));

    /* ---- wellbeing: always a tap ---- */
    await q('had 3 glasses of water, slept 7 and a half hours, feeling good, and had a walk', [
      P({ kind: 'water', title: '3 glasses of water', value: 3, requires_confirm: true, date: today }),
      P({ kind: 'sleep', title: 'Slept 7h 30m', value: 450, requires_confirm: true, date: today }),
      P({ kind: 'mood', title: 'Mood: Good', value: 4, requires_confirm: true, date: today }),
      P({ kind: 'well_note', title: 'Walk', note: 'Went for a walk after lunch', requires_confirm: true, date: today }),
    ]);
    let wb = await page.evaluate(() => DAYMATE.Store.state.wellbeing.filter((e) => e.kind !== 'habit_def').length);
    ok(`${tag}: nothing wellbeing-related is saved until the person taps`, wb === 0 && (await page.$$('.ai-msg:last-child .ai-prop')).length === 4);
    ok(`${tag}: no "Apply all" for wellbeing entries`, !(await page.$('.ai-msg:last-child [data-action="ai-add-all"]')));
    ok(`${tag}: wellbeing cards say Log it`, (await page.$$eval('.ai-msg:last-child .ai-prop .btn--primary', (b) => b.map((x) => x.textContent))).every((t) => t === 'Log it'));
    for (let i = 0; i < 4; i++) await tap(page, '.ai-msg:last-child .ai-prop:not(.is-done) [data-action="ai-add"]');
    const row = (k) => page.evaluate((k) => DAYMATE.Store.state.wellbeing.filter((e) => e.kind === k), k);
    ok(`${tag}: water logged`, (await row('water'))[0]?.value === 3);
    ok(`${tag}: sleep logged in minutes`, (await row('sleep'))[0]?.value === 450);
    ok(`${tag}: mood logged`, (await row('mood'))[0]?.value === 4);
    ok(`${tag}: note logged`, (await row('note'))[0]?.text === 'Went for a walk after lunch');
    await q('another 2 glasses', [P({ kind: 'water', title: '2 glasses of water', value: 2, requires_confirm: true, date: today })]);
    await tap(page, '.ai-msg:last-child [data-action="ai-add"]');
    ok(`${tag}: water adds to today's count (one row)`, (await row('water')).length === 1 && (await row('water'))[0].value === 5);
    await tap(page, '.ai-msg:last-child [data-action="ai-undo"]');
    ok(`${tag}: undo restores the earlier count`, (await row('water'))[0].value === 3);
    await q('mood was low yesterday', [P({ kind: 'mood', title: 'Mood: Low', value: 2, requires_confirm: true, date: ids.t0 })]);
    await q('x', [P({ kind: 'mood', title: 'Mood: Low', value: 2, requires_confirm: true, date: '2001-01-01' })]);
    await tap(page, '.ai-msg:last-child [data-action="ai-add"]');
    ok(`${tag}: a date outside the last week is refused`, (await row('mood')).length === 1 && /last week/.test(await last(page)));
    // habit
    const habit = await page.evaluate(() => DAYMATE.Store.state.wellbeing.find((e) => e.kind === 'habit_def'));
    await q('did my walk', [P({ op: 'complete', kind: 'habit', title: 'Go for a walk', requires_confirm: true, target: target(habit.id, 'habit', 'Go for a walk') })]);
    ok(`${tag}: habit not ticked until tapped`, (await row('habit')).length === 0);
    await tap(page, '.ai-msg:last-child [data-action="ai-add"]');
    ok(`${tag}: habit ticked for today`, (await row('habit')).length === 1 && (await row('habit'))[0].ref === habit.id && (await row('habit'))[0].day === today);
    await q('did my walk', [P({ op: 'complete', kind: 'habit', title: 'Go for a walk', requires_confirm: true, target: target(habit.id, 'habit', 'Go for a walk') })]);
    await tap(page, '.ai-msg:last-child [data-action="ai-add"]');
    ok(`${tag}: ticking twice does not duplicate`, (await row('habit')).length === 1);
    await q('delete my walk habit', [P({ op: 'delete', kind: 'habit', title: 'Go for a walk', requires_confirm: true, target: target(habit.id, 'habit', 'Go for a walk') })]);
    await tap(page, '.ai-msg:last-child .ai-prop.is-delete [data-action="ai-add"]');
    ok(`${tag}: habits cannot be deleted from chat`, !!(await page.evaluate((id) => DAYMATE.Store.get('wellbeing', id), habit.id)));

    /* ---- layout + errors ---- */
    ok(`${tag}: chat has no horizontal overflow`, await page.evaluate(() => { const p = document.querySelector('.ai-sheet__panel'); return p.scrollWidth <= p.clientWidth + 1 && document.documentElement.scrollWidth <= document.documentElement.clientWidth; }));
    if (SHOTS) await shot(page, `stage9-${w}`);
    /* consent text discloses what is shared */
    await page.evaluate(() => { window.__stub.consent = null; window.__daymateAssistant.ui.mode = 'loading'; window.__daymateAssistant.ui.consent = null; DAYMATE.views.renderAll(); });
    await page.waitForSelector('.ai-consent', { timeout: 3000 }).catch(() => {});
    const ct = (await page.textContent('.ai-consent').catch(() => '')) || '';
    ok(`${tag}: consent card discloses household titles, habit names and that mood/sleep/water are never sent`, /household key dates and chores/.test(ct) && /names<\/em>|names of habits/.test(ct) && /never sent/.test(ct), ct.slice(0, 200));
    ok(`${tag}: no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const f = results.filter((r) => !r[1]); results.forEach(([n, c, d]) => console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`));
  console.log(`\n${results.length - f.length}/${results.length} passed`); process.exit(f.length ? 1 : 0);
})();
