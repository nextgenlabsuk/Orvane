// Browser tests: Stage 8 notifications (preferences, in-app generation, inbox, dedupe).   Run: node tests/notifications_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
let base;
async function boot(browser, vp) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(400);
  return { ctx, page, errors };
}
// generation is throttled to once per 20s in the app; jump the clock's Date.now forward so each kick is allowed to run
const kick = (page) => page.evaluate(() => { window.__off = (window.__off || 0) + 25000; if (!window.__patched) { const o = Date.now.bind(Date); Date.now = () => o() + (window.__off || 0); window.__patched = true; } DAYMATE.views.renderAll(); });
const settle = (page) => page.waitForTimeout(250);
const notes = (page) => page.evaluate(() => DAYMATE.Store.state.notifications.map((n) => ({ type: n.type, key: n.dedupeKey, title: n.title, body: n.body, src: n.sourceType })));
(async () => {
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const w of [320, 390]) {
    const { ctx, page, errors } = await boot(browser, { width: w, height: 844 }); const tag = `${w}px`;
    /* ---- preferences, free plan ---- */
    await page.evaluate(() => DAYMATE.Account.set({ entitlement: { plan: 'free', status: 'active', currentPeriodEnd: null, source: 'default' } }));
    await page.evaluate(() => { location.hash = '#/notifications'; }); await settle(page);
    await page.click('[data-action="open-notify-prefs"]'); await page.waitForSelector('#m-notify .sheet', { state: 'visible' }); await settle(page);
    ok(`${tag}: Household switches shown (key dates, chores), both on by default`, (await page.isChecked('[data-pref="dates"]')) && (await page.isChecked('[data-pref="chores"]')));
    ok(`${tag}: free plan sees the evening check-in as Premium (locked, no switch)`, !(await page.$('[data-pref="eveningSummary"]')) && /Evening check-in/.test(await page.textContent('#notifyBody')) && /Premium/.test(await page.textContent('#notifyBody')));
    await page.click('[data-pref="dates"] + i, [data-pref="dates"]', { force: true }); await settle(page);
    ok(`${tag}: turning key dates off is saved to settings`, (await page.evaluate(() => DAYMATE.Store.state.settings.notify.dates)) === false);
    await page.click('[data-pref="chores"] + i, [data-pref="chores"]', { force: true }); await settle(page);
    ok(`${tag}: turning chores off is saved`, (await page.evaluate(() => DAYMATE.Store.state.settings.notify.chores)) === false);
    const dirty = await page.evaluate(() => DAYMATE.Store.state.sync.settingsDirty !== undefined);
    ok(`${tag}: no overflow in the preferences sheet`, await page.evaluate(() => { const s = document.querySelector('#m-notify .sheet'); return s.scrollWidth <= s.clientWidth; }));
    await page.click('[data-pref="dates"]', { force: true }); await page.click('[data-pref="chores"]', { force: true }); await settle(page);
    /* ---- premium: evening switch + time ---- */
    await page.evaluate(() => DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'manual' } }));
    await page.evaluate(() => DAYMATE.Modal.close('m-notify')); await page.waitForTimeout(350);
    await page.click('[data-action="open-notify-prefs"]'); await page.waitForSelector('#m-notify .sheet', { state: 'visible' }); await settle(page);
    ok(`${tag}: premium sees the evening switch, off by default, time disabled`, (await page.$('[data-pref="eveningSummary"]')) !== null && !(await page.isChecked('[data-pref="eveningSummary"]')) && await page.isDisabled('#eveningTime'));
    await page.click('[data-pref="eveningSummary"]', { force: true }); await settle(page);
    ok(`${tag}: switching it on saves and enables the time`, (await page.evaluate(() => DAYMATE.Store.state.settings.notify.eveningSummary)) === true && !(await page.isDisabled('#eveningTime')));
    ok(`${tag}: default evening time is 19:00`, (await page.inputValue('#eveningTime')) === '19:00');
    await page.fill('#eveningTime', '20:30'); await page.dispatchEvent('#eveningTime', 'change'); await settle(page);
    ok(`${tag}: evening time saved`, (await page.evaluate(() => DAYMATE.Store.state.settings.notify.eveningTime)) === '20:30');
    await page.evaluate(() => DAYMATE.Modal.close('m-notify')); await page.waitForTimeout(350);

    /* ---- in-app generation + dedupe ---- */
    const t = await page.evaluate(() => { const d = new Date(Date.now() - 5 * 60000); const p = (n) => String(n).padStart(2, '0'); return { hm: `${p(d.getHours())}:${p(d.getMinutes())}`, day: new Date().toLocaleDateString('en-CA'), mid: d.getDate() !== new Date().getDate() }; });
    if (t.mid) { ok(`${tag}: skipped time-sensitive checks (within 5 min of midnight)`, true); await ctx.close(); continue; }
    await page.evaluate(({ hm, day }) => {
      const S = DAYMATE.Store;
      S.setSettings({ notify: { ...S.state.settings.notify, defaultTime: hm, eveningTime: hm, eveningSummary: true, dates: true, chores: true } });
      const inDays = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');
      S.add('household', { kind: 'chore', title: 'Take the bins out', text: 'Green one', every: 'weekly', due: day, lastDone: '', done: false });
      S.add('household', { kind: 'chore', title: 'Overdue chore', text: '', every: 'weekly', due: inDays(-3), lastDone: '', done: false });
      S.add('household', { kind: 'chore', title: 'Finished chore', text: '', every: '', due: day, lastDone: '', done: true });
      S.add('household', { kind: 'date', title: 'Car MOT', text: 'Garage', date: inDays(7), repeat: '' });
      S.add('household', { kind: 'date', title: 'Alex birthday', text: '', date: day, repeat: 'yearly' });
      S.add('household', { kind: 'date', title: 'Far away', text: '', date: inDays(40), repeat: '' });
      S.add('household', { kind: 'note', title: 'Wifi', text: 'abc' });
      S.add('tasks', { title: 'Unfinished one', priority: 'low', category: 'personal', repeat: '', date: day, time: '', completed: false, completedOn: '', completedAt: '' });
      S.add('tasks', { title: 'Unfinished two', priority: 'low', category: 'personal', repeat: '', date: inDays(-1), time: '', completed: false, completedOn: '', completedAt: '' });
      S.add('reminders', { title: 'Pay water', kind: 'bill', category: 'bills', repeat: '', important: false, date: day, time: '23:00', note: '', location: '', done: false });
    }, t);
    await kick(page); await page.evaluate(() => { location.hash = '#/notifications'; }); await page.waitForTimeout(500);
    let n = await notes(page); const by = (ty) => n.filter((x) => x.type === ty);
    ok(`${tag}: evening check-in created with the server wording`, by('evening').length === 1 && by('evening')[0].body === '2 tasks, 1 bill still to do today' && by('evening')[0].key === `evening:${t.day}`, JSON.stringify(by('evening')));
    ok(`${tag}: chore due today created (not the overdue or finished ones)`, by('chore').length === 1 && by('chore')[0].title === 'Take the bins out' && by('chore')[0].body === 'Due today · Green one' && by('chore')[0].key.endsWith(`:${t.day}`), JSON.stringify(by('chore')));
    ok(`${tag}: key dates: 7-day reminder and on-the-day reminder, nothing for far-away dates or notes`, by('date').length === 2 && by('date').some((x) => x.title === 'Car MOT' && x.body === 'In 7 days · Garage') && by('date').some((x) => x.title === 'Alex birthday' && x.body === 'Today'), JSON.stringify(by('date')));
    ok(`${tag}: household notifications reference the household record`, [...by('chore'), ...by('date')].every((x) => x.src === 'household'));
    const total = n.length;
    for (let i = 0; i < 3; i++) await kick(page); await page.waitForTimeout(300);
    n = await notes(page); ok(`${tag}: re-rendering never creates duplicates`, n.length === total && new Set(n.map((x) => x.key)).size === n.length);
    await page.evaluate(() => { const S = DAYMATE.Store; S.state.notifications.slice().forEach((x) => S.update('notifications', x.id, { dismissedAt: new Date().toISOString() })); });
    await page.waitForTimeout(300); n = await notes(page); ok(`${tag}: dismissing keeps the record, so it can't be re-created`, n.length === total);
    /* ---- inbox ---- */
    await page.evaluate(() => { const S = DAYMATE.Store; S.state.notifications.slice().forEach((x) => S.update('notifications', x.id, { dismissedAt: '' })); }); await page.waitForTimeout(300);
    ok(`${tag}: inbox has a Household filter chip`, (await page.$('[data-action="notif-filter"][data-filter="household"]')) !== null);
    await page.click('[data-action="notif-filter"][data-filter="household"]'); await settle(page);
    const labels = await page.$$eval('.notes .note__text em', (e) => e.map((x) => x.textContent));
    ok(`${tag}: Household filter shows only key dates and chores`, labels.length === 3 && labels.every((l) => /Key date|Chore/.test(l)), labels.join(' | '));
    await page.click('[data-action="notif-filter"][data-filter="all"]'); await settle(page);
    ok(`${tag}: evening check-in labelled in the inbox`, (await page.$$eval('.notes .note__text em', (e) => e.some((x) => /Evening check-in/.test(x.textContent)))));
    ok(`${tag}: inbox has no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    /* ---- switches stop generation ---- */
    await page.evaluate(() => { const S = DAYMATE.Store; S.state.notifications.slice().forEach((x) => S.remove('notifications', x.id)); S.setSettings({ notify: { ...S.state.settings.notify, dates: false, chores: false, eveningSummary: false } }); });
    await page.waitForTimeout(100); await kick(page); await page.waitForTimeout(300);
    n = await notes(page); ok(`${tag}: all three switches off => none of the new kinds are created`, !n.some((x) => ['evening', 'date', 'chore'].includes(x.type)), JSON.stringify(n.map((x) => x.type)));
    /* ---- free plan: no evening summary even when the switch is on in settings ---- */
    await page.evaluate(() => { const S = DAYMATE.Store; S.state.notifications.slice().forEach((x) => S.remove('notifications', x.id)); S.setSettings({ notify: { ...S.state.settings.notify, eveningSummary: true } }); DAYMATE.Account.set({ entitlement: { plan: 'free', status: 'active', currentPeriodEnd: null, source: 'default' } }); });
    await kick(page); await page.waitForTimeout(300);
    n = await notes(page); ok(`${tag}: free plan never gets the evening check-in`, !n.some((x) => x.type === 'evening'));
    /* ---- persistence ---- */
    await page.waitForTimeout(800); await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(400);
    const nf = await page.evaluate(() => DAYMATE.Store.state.settings.notify);
    ok(`${tag}: new preferences survive a reload`, nf.eveningSummary === true && nf.eveningTime.length === 5 && nf.dates === false && nf.chores === false, JSON.stringify(nf));
    ok(`${tag}: no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close(); const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
