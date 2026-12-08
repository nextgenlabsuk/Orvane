// Browser tests: Stage 7 Wellbeing.   Run: node tests/wellbeing_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
let base;
async function boot(browser, vp, theme) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 700 });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  await ctx.route(/open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript((t) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); localStorage.setItem('daymate:theme', t); } catch (_) {} }, theme);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(400);
  await page.evaluate(() => { location.hash = '#/wellbeing'; }); await page.waitForSelector('#view-wellbeing .wb');
  return { ctx, page, errors };
}
const W = (page, f) => page.evaluate(f);
const todayRows = (page, kind) => page.evaluate((k) => { const t = new Date().toLocaleDateString('en-CA'); return DAYMATE.Store.state.wellbeing.filter((e) => e.kind === k && e.day === t); }, kind);
(async () => {
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const theme of ['dark', 'light']) for (const w of [320, 390]) {
    const { ctx, page, errors } = await boot(browser, { width: w, height: 844 }, theme); const tag = `${theme} ${w}px`;
    ok(`${tag}: placeholder replaced by the real section`, !(await page.$('#view-wellbeing .hero')) && /How are you today/.test(await page.textContent('#view-wellbeing')));
    ok(`${tag}: five mood faces`, (await page.$$('.wb-mood')).length === 5);
    ok(`${tag}: empty history explains itself`, /Log a few days/.test(await page.textContent('#view-wellbeing')));
    // mood
    await page.click('.wb-mood[data-v="4"]'); await page.waitForTimeout(150);
    let m = await todayRows(page, 'mood'); ok(`${tag}: mood saved for today`, m.length === 1 && m[0].value === 4);
    ok(`${tag}: selected mood is marked`, (await page.getAttribute('.wb-mood[data-v="4"]', 'aria-pressed')) === 'true');
    await page.click('.wb-mood[data-v="2"]'); await page.waitForTimeout(150); m = await todayRows(page, 'mood'); ok(`${tag}: changing mood updates the same entry`, m.length === 1 && m[0].value === 2);
    await page.click('.wb-mood[data-v="2"]'); await page.waitForTimeout(150); ok(`${tag}: tapping it again clears it`, (await todayRows(page, 'mood')).length === 0);
    await page.click('.wb-mood[data-v="5"]');
    // water
    ok(`${tag}: minus disabled at zero`, await page.isDisabled('[data-action="wb-water"][data-d="-1"]'));
    for (let i = 0; i < 3; i++) await page.click('[data-action="wb-water"][data-d="1"]'); await page.waitForTimeout(150);
    ok(`${tag}: three glasses logged (3 / 8)`, (await todayRows(page, 'water'))[0].value === 3 && /3 \/ 8/.test(await page.textContent('.wb-tile')));
    await page.click('[data-action="wb-water"][data-d="-1"]'); await page.waitForTimeout(100); ok(`${tag}: minus removes a glass`, (await todayRows(page, 'water'))[0].value === 2);
    await page.click('[data-action="wb-water"][data-d="-1"]'); await page.click('[data-action="wb-water"][data-d="-1"]'); await page.waitForTimeout(100); ok(`${tag}: back to zero removes the entry`, (await todayRows(page, 'water')).length === 0);
    await page.click('[data-action="wb-water"][data-d="1"]');
    // sleep
    await page.click('[data-action="wb-sleep"]'); await page.waitForSelector('#m-wellbeing .sheet', { state: 'visible' });
    ok(`${tag}: sleep sheet shows only sleep fields`, await page.isVisible('#wbHours') && !(await page.isVisible('#wbName')) && !(await page.isVisible('#wbText')));
    await page.fill('#wbHours', '').catch(() => {}); await page.selectOption('#wbHours', '0'); await page.selectOption('#wbMins', '0'); await page.click('#wbSave');
    ok(`${tag}: zero sleep is refused`, /Pick how long/.test(await page.textContent('#wbError')));
    await page.click('[data-action="wb-sleep-quick"][data-h="7"]'); await page.selectOption('#wbMins', '30'); await page.click('#wbSave'); await page.waitForTimeout(250);
    ok(`${tag}: 7h 30m saved and shown`, (await todayRows(page, 'sleep'))[0].value === 450 && /7h 30m/.test(await page.textContent('.wb-tile:nth-child(2)')));
    await page.click('[data-action="wb-sleep"]'); await page.waitForSelector('#m-wellbeing .sheet', { state: 'visible' }); await page.click('#wbDelete'); await page.waitForTimeout(250);
    ok(`${tag}: sleep can be cleared`, (await todayRows(page, 'sleep')).length === 0);
    // habits
    await page.click('.hh-starters [data-name="Go for a walk"]'); await page.waitForSelector('#m-wellbeing .sheet', { state: 'visible' });
    ok(`${tag}: habit starter prefills the name`, (await page.inputValue('#wbName')) === 'Go for a walk');
    await page.click('#wbSave'); await page.waitForTimeout(250);
    ok(`${tag}: habit added`, (await page.$$('.wb-habit')).length === 1);
    await page.click('[data-action="wb-habit-new"].chip-btn'); await page.fill('#wbName', 'go for a walk'); await page.click('#wbSave');
    ok(`${tag}: duplicate habit refused`, /already tracking/.test(await page.textContent('#wbError')));
    await page.fill('#wbName', 'Read for a bit'); await page.click('#wbSave'); await page.waitForTimeout(250);
    await page.click('.wb-habit .check'); await page.waitForTimeout(150);
    ok(`${tag}: ticking a habit logs it for today`, (await todayRows(page, 'habit')).length === 1 && (await page.getAttribute('.wb-habit .check', 'aria-checked')) === 'true');
    await page.click('.wb-habit .check'); await page.waitForTimeout(150); ok(`${tag}: unticking removes it`, (await todayRows(page, 'habit')).length === 0);
    await page.click('.wb-habit .check');
    await page.click('.wb-habit:first-child [data-action="wb-habit-edit"]'); await page.waitForSelector('#m-wellbeing .sheet', { state: 'visible' }); await page.fill('#wbName', 'Evening walk'); await page.click('#wbSave'); await page.waitForTimeout(250);
    ok(`${tag}: habit renamed`, /Evening walk/.test(await page.textContent('.wb-habitlist')));
    // notes
    await page.click('[data-action="wb-note-new"]'); await page.waitForSelector('#m-wellbeing .sheet', { state: 'visible' }); await page.click('#wbSave');
    ok(`${tag}: empty note refused`, /Write something/.test(await page.textContent('#wbError')));
    await page.fill('#wbText', 'Felt calmer today.\nSecond line.'); await page.click('#wbSave'); await page.waitForTimeout(250);
    ok(`${tag}: note saved and listed`, /Felt calmer/.test(await page.textContent('.wb-notes')));
    await page.click('.wb-notes [data-action="wb-note-edit"]'); await page.waitForSelector('#m-wellbeing .sheet', { state: 'visible' });
    ok(`${tag}: note opens for editing with its text`, (await page.inputValue('#wbText')).includes('Second line'));
    await page.click('#wbDelete'); await page.waitForTimeout(250); ok(`${tag}: note deleted`, !(await page.$('.wb-notes')));
    await page.click('.toast button, .toast [data-action]'); await page.waitForTimeout(250); ok(`${tag}: undo restores the note`, !!(await page.$('.wb-notes')));
    // history from seeded data
    await page.evaluate(() => { const S = DAYMATE.Store; const d = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'); for (let i = 1; i < 30; i++) { S.add('wellbeing', { kind: 'mood', day: d(i), ref: '', value: 1 + (i % 5), text: '' }); S.add('wellbeing', { kind: 'water', day: d(i), ref: '', value: 4 + (i % 4), text: '' }); S.add('wellbeing', { kind: 'sleep', day: d(i), ref: '', value: 400 + (i % 4) * 30, text: '' }); } });
    await page.waitForTimeout(250);
    ok(`${tag}: progress shows 7 bars per chart by default`, (await page.$$eval('.wb-chart--mood .wb-bar', (b) => b.length)) === 7);
    ok(`${tag}: averages are shown`, /Average: \w+/.test(await page.textContent('.wb-chart--mood .wb-chart__head')) && /Average: [\d.]+ glasses/.test(await page.textContent('.wb-chart--water .wb-chart__head')) && /Average: \dh/.test(await page.textContent('.wb-chart--sleep .wb-chart__head')));
    await page.click('[data-action="wb-range"][data-n="30"]'); await page.waitForTimeout(250);
    ok(`${tag}: 30-day view has 30 bars and the choice sticks`, (await page.$$eval('.wb-chart--mood .wb-bar', (b) => b.length)) === 30 && (await page.getAttribute('[data-action="wb-range"][data-n="30"]', 'aria-pressed')) === 'true');
    ok(`${tag}: habit consistency is shown`, /Evening walk/.test(await page.textContent('.wb-habstats')) && (await page.$$('.wb-dots i')).length >= 60);
    ok(`${tag}: charts have text alternatives`, (await page.$$eval('.wb-bars[role="img"]', (c) => c.every((x) => /over the last 30 days/.test(x.getAttribute('aria-label'))))));
    await page.click('[data-action="wb-range"][data-n="7"]');
    // targets
    await page.click('[data-action="wb-targets"]'); await page.waitForSelector('#m-wellbeing .sheet', { state: 'visible' });
    await page.fill('#wbWaterGoal', '99'); await page.click('#wbSave'); ok(`${tag}: out-of-range target refused`, /Water goal/.test(await page.textContent('#wbError')));
    await page.fill('#wbWaterGoal', '10'); await page.fill('#wbSleepGoal', '9'); await page.click('#wbSave'); await page.waitForTimeout(300);
    ok(`${tag}: new water goal applies (x / 10) and sleep goal shows nothing wrong`, /\/ 10/.test(await page.textContent('.wb-tile')));
    // persistence
    await page.waitForTimeout(700); await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(500);
    const kinds = await page.evaluate(() => { const c = {}; DAYMATE.Store.state.wellbeing.forEach((e) => { c[e.kind] = (c[e.kind] || 0) + 1; }); return c; });
    ok(`${tag}: everything survives a reload`, kinds.mood > 25 && kinds.habit_def === 2 && kinds.note === 1 && kinds.habit === 1, JSON.stringify(kinds));
    await page.evaluate(() => { location.hash = '#/wellbeing'; }); await page.waitForSelector('#view-wellbeing .wb');
    ok(`${tag}: goals survive a reload`, /\/ 10/.test(await page.textContent('.wb-tile')));
    // offline
    await ctx.setOffline(true); await page.click('.wb-mood[data-v="3"]'); await page.click('[data-action="wb-water"][data-d="1"]'); await page.waitForTimeout(200);
    ok(`${tag}: works offline`, (await todayRows(page, 'mood'))[0].value === 3); await ctx.setOffline(false);
    // wording + layout
    const txt = await page.textContent('#view-wellbeing');
    ok(`${tag}: no diagnosis or advice wording`, !/depress|anxi|diagnos|disorder|you should|recommended|healthy range|insomnia/i.test(txt));
    ok(`${tag}: states it is private and not medical`, /never sent to Hivora AI/.test(txt) && /isn’t a medical tool/.test(txt));
    const mm = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })); ok(`${tag}: no horizontal overflow`, mm.sw <= mm.cw, JSON.stringify(mm));
    await page.mouse.move(0, 0); await page.waitForTimeout(250);   // release hover/press so the 0.88 press-scale is not measured
    const small = await page.$$eval('#view-wellbeing button:not([data-action="pw-edit"])', (bs) => bs.filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < 28 || r.width < 28); }).length); ok(`${tag}: tap targets at least 28px`, small === 0, String(small));
    ok(`${tag}: no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  // privacy wiring (Stage 9 update): the assistant may LOG wellbeing entries the person confirms, and read only the NAMES of tracked habits.
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const fn = read('../supabase/functions/assistant/index.ts');
  const wbReads = fn.match(/from\("wellbeing_entries"\)[^;]*/g) || [];
  ok('assistant function reads wellbeing_entries once, only habit names (id, text, kind=habit_def)', wbReads.length === 1 && /select\("id, text"\)/.test(wbReads[0]) && /eq\("kind", "habit_def"\)/.test(wbReads[0]), wbReads.join('|'));
  ok('assistant function never selects mood, water, sleep or note values', wbReads.length === 1 && !/value|kind\b.*\bnote\b/.test((wbReads[0].match(/select\("[^"]*"\)/) || [''])[0]));
  ok('memory and notification code never reference wellbeing data', ['js/memory.js', 'js/notifications.js', 'js/schedule.js', '../supabase/functions/send-due-notifications/index.ts'].every((f) => !/wellbeing/i.test(read(f))));
  await browser.close(); server.close(); const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
