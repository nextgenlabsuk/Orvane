// Wellbeing routines + notes display: UI flows. Run: node tests/routines_ui_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res));
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
async function boot(browser, base, vp = { width: 390, height: 844 }, theme) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript((t) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); if (t) localStorage.setItem('daymate:theme', t); } catch (_) {} }, theme);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(600);
  return { ctx, page, errors };
}
const wait = (page, ms = 350) => page.waitForTimeout(ms);
const go = async (page, h) => { await page.evaluate((h) => { location.hash = h; }, h); await wait(page, 450); };
const routines = (page) => page.evaluate(() => DAYMATE.Store.state.routines.map((r) => ({ id: r.id, name: r.name, repeat: r.repeat, days: r.days, time: r.time, steps: r.steps.map((s) => s.text), paused: r.paused, log: r.log })));
const today = (page) => page.evaluate(() => DAYMATE.helpers.todayStr());
const toast = (page) => page.evaluate(() => (([...document.querySelectorAll('.toast')].pop()) || {}).textContent || '');
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  {
    const { ctx, page, errors } = await boot(browser, base);
    await go(page, '#/wellbeing');
    // ---- empty state + card position
    ok('Routines card is the first thing in Wellbeing', await page.evaluate(() => ((w) => { let f = [...w.children].find((c) => !c.matches('.hw-tools')); if (f && f.matches('.hw-item')) f = [...f.children].find((c) => !c.matches('.hw-edit')); return !!f && f.classList.contains('rt-card'); })(document.querySelector('#view-wellbeing .wb'))));
    ok('empty card offers Create routine', /Create routine/.test(await page.textContent('.rt-card')));
    await go(page, '#/wellbeing/routines');
    ok('routines page shows the empty state', await page.isVisible('.rt-empty') && /No routines yet/.test(await page.textContent('.rt-empty')));
    ok('still on the wellbeing route (nav tab stays active)', await page.evaluate(() => /wellbeing/i.test((document.querySelector('[aria-current="page"]') || {}).textContent || '')));

    // ---- create a daily routine via editor
    await page.click('.rt-empty >> text=Create routine'); await wait(page, 600);
    ok('editor opens and focuses the name', await page.isVisible('#m-routine') && await page.evaluate(() => document.activeElement.id === 'rtName'));
    await page.click('[data-action="rt-save"]'); await wait(page, 150);
    ok('saving with no name explains why', /name/i.test(await page.textContent('#rtErr')) && (await routines(page)).length === 0);
    await page.fill('#rtName', 'Morning routine');
    await page.fill('[data-step]', 'Drink water'); await page.press('[data-step]', 'Enter'); await wait(page, 150);
    ok('Enter in a step adds a new focused step', await page.evaluate(() => document.querySelectorAll('[data-step]').length === 2 && document.activeElement.matches('[data-step]')));
    await page.keyboard.type('Get dressed'); await page.click('[data-action="rt-step-add"]'); await page.keyboard.type('Breakfast');
    await page.fill('#rtTime', '07:30');
    await page.click('[data-action="rt-save"]'); await wait(page, 600);
    let R = await routines(page);
    ok('daily routine saved with steps + time', R.length === 1 && R[0].name === 'Morning routine' && R[0].repeat === 'daily' && R[0].steps.join('|') === 'Drink water|Get dressed|Breakfast' && R[0].time === '07:30');
    ok('editor closed and page lists it under Today', !(await page.isVisible('#m-routine')) && /Today/.test(await page.textContent('.rt-page')) && /Morning routine/.test(await page.textContent('.rt-page')));
    ok('schedule label shown', /Every day · 07:30/.test(await page.textContent('.rt')));
    ok('page explains reminders are in-app only', /aren’t phone alerts/.test(await page.textContent('.rt-page')));

    // ---- ticking steps (page)
    const day = await today(page);
    await page.click('.rt .rt-step:nth-child(1) .check'); await wait(page, 250);
    ok('one tap ticks a step', (await routines(page))[0].log[day].length === 1 && /1\/3/.test(await page.textContent('.rt__count')));
    ok('checkbox state is exposed', await page.getAttribute('.rt .rt-step:nth-child(1) .check', 'aria-checked') === 'true');
    ok('progress bar reflects 1 of 3', await page.getAttribute('.rt-bar', 'aria-valuenow') === '1' && /33%/.test(await page.getAttribute('.rt-bar i', 'style')));
    await page.click('.rt .rt-step:nth-child(1) .check'); await wait(page, 250);
    ok('tapping again unticks', Object.keys((await routines(page))[0].log).length === 0);
    await page.click('[data-action="rt-all"]'); await wait(page, 350);
    ok('Mark all done completes the routine', (await routines(page))[0].log[day].length === 3 && /Well done/.test(await toast(page)) && await page.isVisible('.rt.is-complete'));
    await page.click('[data-action="rt-reset"]'); await wait(page, 300);
    ok('Start again clears today', Object.keys((await routines(page))[0].log).length === 0);

    // ---- Wellbeing card: inline one-tap
    await go(page, '#/wellbeing');
    ok('card lists today’s routine with the first steps open', await page.isVisible('.rt-card .rt-step') && /0 of 1 routine/.test(await page.textContent('.rt-card')));
    await page.click('.rt-card .rt-step:nth-child(2) .check'); await wait(page, 250);
    ok('card tick saves', (await routines(page))[0].log[day].length === 1);
    await page.click('.rt-card [data-action="rt-all"]'); await wait(page, 400);
    ok('card summary says all done', /All done today/.test(await page.textContent('.rt-card')));
    ok('completed routine collapses', !(await page.isVisible('.rt-card .rt-step')));
    await page.click('.rt-card .rt__top'); await wait(page, 300);
    ok('header toggles it open again', await page.isVisible('.rt-card .rt-step') && await page.getAttribute('.rt-card .rt__top', 'aria-expanded') === 'true');

    // ---- persistence across reload
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 700);
    R = await routines(page); ok('persists after refresh', R.length === 1 && R[0].log[day].length === 3);
    ok('progress after refresh', (await page.evaluate(() => { location.hash = '#/wellbeing/routines'; return 1; })) && (await wait(page, 500), /3\/3/.test(await page.textContent('.rt__count'))));

    // ---- edit keeps history; remove a step
    await page.click('[data-action="rt-edit"]'); await wait(page, 500);
    ok('edit opens with values filled', await page.inputValue('#rtName') === 'Morning routine' && await page.inputValue('#rtTime') === '07:30' && (await page.$$('[data-step]')).length === 3);
    await page.fill('#rtName', 'Morning reset'); await page.click('[data-action="rt-step-del"] >> nth=2'); await page.click('[data-action="rt-save"]'); await wait(page, 500);
    R = await routines(page); ok('edit saved, history kept for remaining steps', R[0].name === 'Morning reset' && R[0].steps.length === 2 && R[0].log[day].length === 2);

    // ---- weekly routine with chosen days
    await page.click('.rt-pagehead [data-action="rt-new"]'); await wait(page, 500);
    await page.fill('#rtName', 'Exercise'); await page.click('[data-action="rt-repeat"][data-v="weekly"]'); await wait(page, 100);
    ok('weekday chips appear for weekly', (await page.$$('.rt-days .chip')).length === 7);
    ok('weekly starts with Mon–Fri ticked', (await page.$$('.rt-days .chip[aria-pressed="true"]')).length === 5);
    for (const d of [1, 2, 3, 4, 5]) await page.click(`.rt-days [data-d="${d}"]`);
    await page.fill('[data-step]', 'Workout');
    await page.click('[data-action="rt-save"]'); await wait(page, 150);
    ok('weekly needs at least one day', /one day/i.test(await page.textContent('#rtErr')));
    const wd = await page.evaluate(() => (new Date().getDay() + 1) % 7);                 // a day that is NOT today
    await page.click(`.rt-days [data-d="${wd}"]`); await page.fill('[data-step]', 'Workout'); await page.click('[data-action="rt-save"]'); await wait(page, 500);
    R = await routines(page); const ex = R.find((r) => r.name === 'Exercise');
    ok('weekly routine saved with chosen day', ex && ex.repeat === 'weekly' && ex.days.length === 1 && ex.days[0] === wd);
    ok('not due today → under Other days, no checkboxes', /Other days/.test(await page.textContent('.rt-page')) && await page.evaluate(() => { const li = [...document.querySelectorAll('.rt')].find((x) => /Exercise/.test(x.textContent)); return !li.querySelector('.check'); }));
    await go(page, '#/wellbeing');
    ok('weekly routine not on today’s card', !/Exercise/.test(await page.textContent('.rt-card')));

    // ---- pause / resume / delete
    await go(page, '#/wellbeing/routines');
    await page.evaluate(() => [...document.querySelectorAll('.rt')].find((x) => /Morning reset/.test(x.textContent)).querySelector('[data-action="rt-pause"]').click()); await wait(page, 300);
    ok('pause moves it under Paused', (await routines(page)).find((r) => r.name === 'Morning reset').paused && /Paused/.test(await page.textContent('.rt-page')));
    await go(page, '#/wellbeing'); ok('paused routine leaves today’s card', !/Morning reset/.test(await page.textContent('.rt-card')));
    await go(page, '#/wellbeing/routines');
    await page.evaluate(() => [...document.querySelectorAll('.rt')].find((x) => /Morning reset/.test(x.textContent)).querySelector('[data-action="rt-pause"]').click()); await wait(page, 300);
    ok('resume restores it with history', !(await routines(page)).find((r) => r.name === 'Morning reset').paused && (await routines(page)).find((r) => r.name === 'Morning reset').log[day].length === 2);
    await page.evaluate(() => [...document.querySelectorAll('.rt')].find((x) => /Exercise/.test(x.textContent)).querySelector('[data-action="rt-del"]').click()); await wait(page, 450);
    ok('delete asks first', await page.isVisible('#m-confirm') && /Delete “Exercise”/.test(await page.textContent('#confirmTitle')));
    await page.click('#confirmCancel'); await wait(page, 400); ok('cancel keeps it', (await routines(page)).length === 2);
    await page.evaluate(() => [...document.querySelectorAll('.rt')].find((x) => /Exercise/.test(x.textContent)).querySelector('[data-action="rt-del"]').click()); await wait(page, 450);
    await page.click('#confirmOk'); await wait(page, 500);
    ok('delete removes it and offers Undo', (await routines(page)).length === 1 && /Deleted/.test(await toast(page)));
    await page.click('.toast__btn >> nth=-1'); await wait(page, 400); ok('Undo restores it', (await routines(page)).length === 2);

    // ---- history strip + a11y
    ok('history strip has an accessible summary', /Last 14 days: \d+ days? completed/.test(await page.getAttribute('.rt-hist', 'aria-label')));
    ok('14 history dots per routine', (await page.$$('.rt-hist')).length === 2 && await page.evaluate(() => document.querySelector('.rt-hist').children.length === 14));
    ok('no horizontal scroll at 390px', await noHScroll(page));
    const small = await page.evaluate(() => [...document.querySelectorAll('.rt .check, .rt .btn, .rt__top')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && Math.min(r.width, r.height) < 28; }).length);
    ok('no tiny tap targets', small === 0, String(small));
    // keyboard: tab to a checkbox and press Space
    await go(page, '#/wellbeing');
    await page.evaluate(() => DAYMATE.Store.state.routines.forEach((r) => DAYMATE.Store.update('routines', r.id, { log: {} })));
    await wait(page, 300); await page.click('.rt-card .rt__top >> nth=0').catch(() => {}); await wait(page, 200);
    if (!(await page.isVisible('.rt-card .rt-step'))) await page.click('.rt-card .rt__top >> nth=0'); await wait(page, 200);
    await page.focus('.rt-card .rt-step .check'); await page.keyboard.press('Space'); await wait(page, 250);
    ok('keyboard can tick a step', (await routines(page)).some((r) => Object.keys(r.log).length));
    ok('no page errors', errors.length === 0, errors.join('|'));
    await ctx.close();
  }

  // ---- starters, limits, long text, theme + narrow screen
  for (const theme of ['dark', 'light']) {
    const { ctx, page, errors } = await boot(browser, base, { width: 320, height: 700 }, theme);
    await go(page, '#/wellbeing/routines');
    await page.click('.rt-empty [data-starter="2"]'); await wait(page, 600);
    ok(`[${theme}] starter fills the editor`, await page.inputValue('#rtName') === 'Bedtime routine' && (await page.$$('[data-step]')).length === 4 && await page.inputValue('#rtTime') === '21:30');
    await page.fill('#rtName', 'W'.repeat(60)); await page.fill('[data-step]', 'https://example.com/' + 'verylongword'.repeat(10));
    ok(`[${theme}] name input capped at 40`, (await page.inputValue('#rtName')).length === 40);
    ok(`[${theme}] editor sheet fits 320px`, await noHScroll(page));
    await page.click('[data-action="rt-save"]'); await wait(page, 500);
    await go(page, '#/wellbeing');
    const fit = await page.evaluate(() => { const c = document.querySelector('.rt-card'); return c.scrollWidth <= c.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; });
    ok(`[${theme}] long step/URL doesn't break the card at 320px`, fit);
    ok(`[${theme}] text is readable (contrast vs background)`, await page.evaluate(() => { const el = document.querySelector('.rt__name strong'); const c = getComputedStyle(el).color.match(/\d+/g).map(Number); let bg = getComputedStyle(document.body).backgroundColor; if (/, 0\)$/.test(bg)) bg = getComputedStyle(document.documentElement).backgroundColor; const b = bg.match(/\d+/g).map(Number); const L = (a) => a.slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0); const [x, y] = [L(c), L(b)]; return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) >= 4.5; }));
    // 12 routine cap
    await page.evaluate(() => { for (let i = 0; i < 11; i++) DAYMATE.Store.add('routines', { name: 'R' + i, repeat: 'daily', days: [], time: '', steps: [{ id: 's' + i, text: 'x' }], paused: false, log: {} }); });
    await go(page, '#/wellbeing/routines'); ok(`[${theme}] create disabled at the cap`, await page.isDisabled('.rt-pagehead [data-action="rt-new"]'));
    ok(`[${theme}] no errors`, errors.length === 0, errors.join('|'));
    await ctx.close();
  }

  // ---- in-app reminder notification
  {
    const { ctx, page } = await boot(browser, base);
    await page.evaluate(() => DAYMATE.Store.add('routines', { name: 'Evening routine', repeat: 'daily', days: [], time: '00:00', steps: [{ id: 'a1', text: 'Tidy' }], paused: false, log: {} }));
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 900);
    const n = await page.evaluate(() => DAYMATE.Store.state.notifications.filter((x) => /^routine\|/.test(x.dedupeKey)).map((x) => x.title));
    ok('timed routine creates one in-app notification', n.length === 1 && /evening routine/i.test(n[0]), JSON.stringify(n));
    await ctx.close();
  }

  await browser.close(); server.close();
  let f = 0; results.forEach(([n, c, d]) => { if (!c) f++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? '  ← ' + d : ''}`); });
  console.log(`\nroutines_ui: ${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
