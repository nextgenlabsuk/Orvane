/* Navigation styles (Orb / Menu) and the iOS-style Settings landing. Run: node tests/navmenu_ui_test.js */
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
const results = []; const ok = (n, c, d) => results.push([n, !!c, d]);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const boot = async (vp, extra = {}) => {
    const ctx = await browser.newContext({ viewport: vp, hasTouch: !!vp.touch, ...extra });
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|open-meteo|postcodes\.io/, (r) => r.abort());
    await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', '{"analytics":false}'); localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); } catch (_) {} });
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
    await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Alex', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); }); await page.waitForTimeout(600);
    return { ctx, page, errors };
  };
  const st = (page) => page.evaluate(() => ({ cls: document.body.classList.contains('nav-menu'), btn: getComputedStyle(document.getElementById('navMenuBtn')).display, orb: getComputedStyle(document.getElementById('orb')).display, open: document.getElementById('navDrawerHost').classList.contains('is-open'), exp: document.getElementById('navMenuBtn').getAttribute('aria-expanded'), inert: document.getElementById('navDrawer').inert }));
  { const { ctx, page, errors } = await boot({ width: 390, height: 800, touch: true });
    let s = await st(page); ok('default is the Orb: no ☰, Orb shown', !s.cls && s.btn === 'none' && s.orb !== 'none', JSON.stringify(s));
    await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForTimeout(500);
    ok('Settings landing: grouped iOS style (panels, coloured icons, one line)', await page.evaluate(() => document.querySelectorAll('#view-more .sp-home .rows').length >= 4 && !!document.querySelector('#view-more .row__icon--blue') && !document.querySelector('#view-more .sp-home .rows a[href="#/money"] small')));
    ok('Settings: Navigation row shows the current style', /Navigation\s*Orb/.test(await page.innerText('#view-more a[href="#/more/navigation"]')));
    await page.click('#view-more a[href="#/more/navigation"]'); await page.waitForTimeout(500);
    ok('Navigation page: two choices, Orb ticked', (await page.$$('.navpick__opt')).length === 2 && (await page.getAttribute('.navpick__opt[data-v="orb"]', 'aria-checked')) === 'true');
    await page.click('.navpick__opt[data-v="menu"]'); await page.waitForTimeout(400);
    s = await st(page); ok('choose Menu: ☰ shown, Orb hidden, saved to personalisation', s.cls && s.btn !== 'none' && s.orb === 'none' && await page.evaluate(() => DAYMATE.Store.state.settings.personalisation.nav === 'menu'), JSON.stringify(s));
    ok('Navigation page now ticks Menu', (await page.getAttribute('.navpick__opt[data-v="menu"]', 'aria-checked')) === 'true');
    await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(400);
    s = await st(page); ok('closed at start: aria-expanded false, panel inert', !s.open && s.exp === 'false' && s.inert);
    await page.click('#navMenuBtn'); await page.waitForTimeout(450); s = await st(page);
    ok('☰ opens the panel', s.open && s.exp === 'true' && !s.inert);
    ok('Home is marked as the current page', (await page.getAttribute('#navDrawer [data-nav="home"]', 'aria-current')) === 'page');
    ok('focus moves into the panel', await page.evaluate(() => !!document.activeElement.closest('#navDrawer')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400); s = await st(page);
    ok('Escape closes and focus returns to ☰', !s.open && await page.evaluate(() => document.activeElement.id === 'navMenuBtn'));
    for (const [id, hash] of [['planner', '#/planner'], ['money', '#/money'], ['household', '#/household'], ['wellbeing', '#/wellbeing'], ['more', '#/more'], ['home', '#/home']]) {
      await page.click('#navMenuBtn'); await page.waitForTimeout(450); await page.click(`#navDrawer [data-nav="${id}"]`); await page.waitForTimeout(450);
      ok(`menu → ${id}: goes there and closes`, (await page.evaluate(() => location.hash)) === hash && !(await st(page)).open);
    }
    await page.click('#navMenuBtn'); await page.waitForTimeout(450); await page.mouse.click(370, 400); await page.waitForTimeout(400);
    ok('tapping outside the panel closes it', !(await st(page)).open);
    await page.click('#navMenuBtn'); await page.waitForTimeout(450); await page.click('#navDrawer .navdrawer__add'); await page.waitForTimeout(500);
    ok('Add something closes the menu and opens Quick Add', !(await st(page)).open && await page.evaluate(() => !!document.querySelector('.modal.is-open, .sheet.is-open')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // overdue bills show on Money
    await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 3); const ds = d.toISOString().slice(0, 10); DAYMATE.Store.state.reminders.push({ id: 'b1', title: 'Phone', kind: 'bill', date: ds, done: false }); DAYMATE.Store.save && DAYMATE.Store.save(); window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await page.click('#navMenuBtn'); await page.waitForTimeout(450);
    ok('Money shows "1 overdue" when a bill is overdue', /1 overdue/.test(await page.innerText('#navDrawer [data-nav="money"]')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // swipe in from the left edge
    const cdp = await ctx.newCDPSession(page);
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', 6, 400); await touch('touchMove', 40, 402); await touch('touchMove', 90, 404); await touch('touchEnd'); await page.waitForTimeout(450);
    ok('swipe in from the left edge opens the menu', (await st(page)).open);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    await touch('touchStart', 120, 400); await touch('touchMove', 200, 402); await touch('touchMove', 260, 404); await touch('touchEnd'); await page.waitForTimeout(400);
    ok('a swipe that does not start at the edge does nothing', !(await st(page)).open);
    // back to the Orb
    await page.evaluate(() => { location.hash = '#/more/navigation'; }); await page.waitForTimeout(500);
    await page.click('.navpick__opt[data-v="orb"]'); await page.waitForTimeout(400); s = await st(page);
    ok('choose Orb again: ☰ gone, Orb back', !s.cls && s.btn === 'none' && s.orb !== 'none');
    ok('no page errors', errors.length === 0, errors.join(' | ')); await ctx.close(); }
  { const { ctx, page } = await boot({ width: 1280, height: 800 });
    await page.evaluate(() => DAYMATE.Store.setSettings({ personalisation: { nav: 'menu' } })); await page.waitForTimeout(300);
    ok('desktop: Menu style changes nothing (sidebar shown, no ☰)', await page.evaluate(() => getComputedStyle(document.getElementById('navMenuBtn')).display === 'none' && getComputedStyle(document.getElementById('nav')).display !== 'none'));
    await ctx.close(); }
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
