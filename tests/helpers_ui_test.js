// Little Helpers (0.58.0): Household › Helpers star chart on a phone: add a child, stars, jobs, goal, Premium pocket money, Free plan, sync + sharing.
// Driven in the real app against the in-memory backend (tests/fake_supabase.js).   Run: node tests/helpers_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SHOTS = process.env.SHOTS;
const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function open(browser, base, plan = 'premium') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (process.env.DEBUG && /warn|error/.test(m.type())) console.log('CONSOLE', m.text(), JSON.stringify(m.location())); });
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  await page.evaluate(async ({ plan, UA, UB }) => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; be.seedUser(UA, plan); be.seedUser(UB);
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UA) + ':helpers')); Store.setTracking(true);
    session.client = be.client(UA); session.user = { id: UA }; Account.user = { id: UA, email: 'amy@example.com' };
    session.sync = createSync({ client: session.client, user: { id: UA }, DM }); await session.sync.sync(); window.__sync = session.sync;
    Store.setSettings({ onboarded: true, name: 'Amy' }); DM.Modal.close('m-welcome');
    window.location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); window.location.hash = '#/household/helpers';
  }, { plan, UA, UB });
  await page.waitForSelector('#hhHelpers .section__head', { timeout: 8000 }).catch(() => {});
  return { ctx, page, errors };
}
const txt = (page, sel) => page.evaluate((s) => (document.querySelector(s) || {}).innerText || '', sel);
const state = (page) => page.evaluate(() => ({ meals: window.DAYMATE.Store.state.meals.map((m) => ({ ...m })), shop: window.DAYMATE.Store.state.shopping.map((s) => s.name) }));

const kidsState = (page) => page.evaluate(() => window.DAYMATE.Store.state.helpers.filter((x) => !x.deletedAt).map((x) => ({ ...x })));
async function addChild(page, { name, emoji = 2, goal = '3', prize = 'Toy car', jobs = 'Make my bed\nBrush teeth', per = '', bonus = '' }) {
  await page.click('#hhHelpers [data-action="lh-add"]'); await page.waitForSelector('#m-child.is-open');
  await page.fill('#childName', name); await page.click(`#childEmojis .lh-emo:nth-child(${emoji})`);
  await page.fill('#childGoal', goal); await page.fill('#childPrize', prize); await page.fill('#childJobs', jobs);
  if (per && !(await page.isDisabled('#childStarPence'))) await page.fill('#childStarPence', per);
  if (bonus && !(await page.isDisabled('#childBonus'))) await page.fill('#childBonus', bonus);
  await page.click('#childSave'); await page.waitForTimeout(350);
}

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  { const { ctx, page, errors } = await open(browser, base);
    ok('Household has a Helpers tab', !!(await page.$('#view-household .hh-tab[data-tab="helpers"]')) && /Helpers/.test(await txt(page, '#view-household .hh-tab.is-on')));
    ok('empty: explains the star chart, one button', /A star chart for your kids/.test(await txt(page, '#hhHelpers')) && (await page.$$('#hhHelpers [data-action="lh-add"]')).length === 1);
    await addChild(page, { name: 'Sam', per: '10', bonus: '2' });
    let k = await kidsState(page);
    ok('child saved with emoji, goal, prize, jobs, pocket money (Premium)', k.length === 1 && k[0].name === 'Sam' && k[0].goal === 3 && k[0].prize === 'Toy car' && k[0].jobs.join() === 'Make my bed,Brush teeth' && k[0].starPence === 10 && k[0].moneyPence === 200, JSON.stringify(k));
    ok('card: name, 0 of 3 stars, "3 more stars for Toy car", 7 days, 2 jobs', /Sam/.test(await txt(page, '.lh-card h3')) && /3 more stars for Toy car/.test(await txt(page, '.lh-card')) && (await page.$$('.lh-day')).length === 7 && (await page.$$('.lh-job')).length === 2);
    // give a star with a reason
    await page.click('.lh-give'); await page.waitForSelector('#m-star.is-open');
    ok('star sheet: titled for the child, reasons to pick', /Give Sam a star/.test(await txt(page, '#starTitle')) && (await page.$$('#starReasons .chip')).length >= 8);
    await page.click('#starSave'); ok('needs a reason', /Pick what it’s for/.test(await txt(page, '#starError')));
    await page.click('#starReasons .chip[data-name="Kind"]'); await page.click('#starSave'); await page.waitForTimeout(350);
    ok('star given: 1 lit star, toast with Undo', (await page.$$('.lh-s.is-on')).length === 1 && /Star for Sam: Kind/.test(await txt(page, '#toasts')) && !!(await page.$('#toasts button')));
    await page.click('#toasts button'); await page.waitForTimeout(300);
    ok('Undo removes a mis-tapped star', (await page.$$('.lh-s.is-on')).length === 0);
    // jobs
    await page.click('.lh-job[data-job="Make my bed"]'); await page.waitForTimeout(300);
    ok('ticking a job gives a star and marks it done', (await page.$$('.lh-s.is-on')).length === 1 && await page.$eval('.lh-job[data-job="Make my bed"]', (e) => e.classList.contains('is-done')));
    await page.click('.lh-job[data-job="Make my bed"]'); await page.waitForTimeout(300);
    ok('unticking the same job today takes that one star back (a mis-tap)', (await page.$$('.lh-s.is-on')).length === 0);
    await page.click('.lh-job[data-job="Make my bed"]'); await page.click('.lh-job[data-job="Brush teeth"]');
    await page.click('.lh-give'); await page.fill('#starOther', 'Helped Grandma'); await page.click('#starSave'); await page.waitForTimeout(400);
    ok('typed reason works', (await kidsState(page)).some((x) => x.kind === 'star' && x.name === 'Helped Grandma'));
    ok('3 stars: goal reached, prize earned', /Goal reached: Toy car earned/.test(await txt(page, '.lh-card')) && /reached the goal: Toy car/.test(await txt(page, '#toasts')));
    ok('today’s box shows 3', (await txt(page, '.lh-day.is-today b')).trim() === '3');
    // Premium pocket money: 3 × 10p + £2 = £2.30
    ok('Premium jar: £2.30 to give', /£2\.30 pocket money to give/.test(await txt(page, '.lh-jar')), await txt(page, '.lh-jar'));
    await page.click('[data-action="lh-paid"]'); await page.waitForTimeout(300);
    ok('Paid: jar back to £0, payout saved', /£0\.00 pocket money to give/.test(await txt(page, '.lh-jar')) && (await kidsState(page)).some((x) => x.kind === 'payout' && x.pence === 230));
    ok('no Premium advert for Premium users', !(await page.$('.lh-upsell')));
    // second child + edit
    await addChild(page, { name: 'Ella', emoji: 4, goal: '5', prize: 'Chocolate bar', jobs: '' });
    ok('two children, in the order added', (await page.$$eval('.lh-card h3', (e) => e.map((x) => x.textContent).join())) === 'Sam,Ella');
    await page.click('.lh-card:nth-child(2) [data-action="lh-edit"]'); await page.waitForSelector('#m-child.is-open');
    ok('edit opens filled in', (await page.inputValue('#childName')) === 'Ella' && (await page.inputValue('#childGoal')) === '5');
    await page.fill('#childGoal', '6'); await page.click('#childSave'); await page.waitForTimeout(300);
    ok('goal changed', /6 more stars for Chocolate bar/.test(await txt(page, '.lh-card:nth-child(2)')));
    // sync: rows reach the database
    await page.evaluate(() => window.__sync.sync()); await page.waitForTimeout(300);
    const rows = await page.evaluate(() => window.__be.tables.helpers.map((r) => ({ kind: r.kind, name: r.name, child: r.child_id, day: r.day, src: r.source, pence: r.pence, goal: r.goal, del: !!r.deleted_at })));
    ok('synced: 2 children, 3 live stars (job stars marked), 1 payout; undone stars never reach the database', rows.filter((r) => r.kind === 'child' && !r.del).length === 2 && rows.filter((r) => r.kind === 'star' && !r.del).length === 3 && rows.filter((r) => r.src === 'job' && !r.del).length === 2 && rows.filter((r) => r.kind === 'payout').length === 1, JSON.stringify(rows));
    // remove a child
    await page.click('.lh-card:nth-child(2) [data-action="lh-edit"]'); await page.waitForSelector('#m-child.is-open'); await page.click('#childDelete');
    await page.waitForSelector('.confirm, #m-confirm.is-open, [role="alertdialog"]', { timeout: 3000 }).catch(() => {});
    const okBtn = await page.$('#m-confirm [data-action="confirm-ok"], #confirmOk, .confirm__ok'); if (okBtn) await okBtn.click(); await page.waitForTimeout(400);
    ok('remove a helper (after asking)', (await page.$$('.lh-card')).length === 1);
    for (const w of [320, 390]) { await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(150);
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth })); ok(`no sideways scroll at ${w}px`, m.s <= m.c + 1, JSON.stringify(m)); }
    if (SHOTS) { await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: `${SHOTS}/helpers.png`, fullPage: true }); }
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  { // Free plan: chart works, pocket money is Premium
    const { ctx, page, errors } = await open(browser, base, 'free');
    await addChild(page, { name: 'Max', per: '10', bonus: '2' });
    const k = await kidsState(page);
    ok('Free: child saved, pocket money boxes locked (not saved)', k.length === 1 && k[0].starPence === null && k[0].moneyPence === null);
    await page.click('.lh-job[data-job="Make my bed"]'); await page.waitForTimeout(300);
    ok('Free: stars and jobs work', (await page.$$('.lh-s.is-on')).length === 1);
    ok('Free: no jar, one Premium card', !(await page.$('.lh-jar')) && (await page.$$('#hhHelpers .lh-upsell')).length === 1);
    ok('Free: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  { // Sharing: Ben (same circle) sees Amy's chart and can give a star
    const ctx = await browser.newContext(); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
    const R = await page.evaluate(async ({ UA, UB }) => {
      const R = {}; const DM = window.DAYMATE; const { Store, storage } = DM; const { createSync } = await import('./js/sync.js');
      const be = window.makeFakeBackend(); be.seedUser(UA, 'premium'); be.seedUser(UB);
      const saved = be.tables.helpers; delete be.tables.helpers;              // an older database without migration 031
      let s;
      const signIn = async (uid, dev) => { if (s) s.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); s = createSync({ client: be.client(uid), user: { id: uid }, DM }); await s.sync(); };
      await signIn(UA, 'A1');
      const kid = Store.add('helpers', { kind: 'child', name: 'Sam', emoji: '🚀', colour: 'blue', goal: 10, prize: '', moneyPence: null, starPence: null, jobs: [] });
      R.okWithout = await s.sync(); R.waiting = Store.state.sync.dirty.helpers.length === 1;
      be.tables.helpers = saved; await s.sync(); R.pushedLater = be.tables.helpers.length === 1 && Store.state.sync.dirty.helpers.length === 0;
      be.circles.members.push({ cid: 'c1', uid: UA }, { cid: 'c1', uid: UB });
      await s.sync(); R.sharedRow = be.tables.helpers[0].circle_id === 'c1';
      await signIn(UB, 'B1'); R.benSees = Store.state.helpers.map((m) => m.name).join();
      Store.add('helpers', { kind: 'star', childId: kid.id, date: '2026-12-09', name: 'Helpful', source: '', circleId: 'c1' }); await s.sync();
      R.benStar = be.tables.helpers.some((r) => r.kind === 'star' && r.user_id === UB && r.circle_id === 'c1' && r.child_id === kid.id);
      await signIn(UA, 'A1'); R.amySees = Store.state.helpers.filter((h) => h.kind === 'star').map((h) => h.name).join();
      s.stop(); return R;
    }, { UA, UB });
    ok('older database: the app keeps working, sends Little Helpers once the table exists', R.okWithout !== false && R.waiting && R.pushedLater, JSON.stringify(R));
    ok('shared with the circle: Ben sees Sam', R.sharedRow && R.benSees === 'Sam', JSON.stringify(R));
    ok('Ben gives a star; Amy sees it', R.benStar && R.amySees === 'Helpful', JSON.stringify(R));
    ok('sync: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
