// Every page, not just Home: Planner, Money tabs, Wellbeing and Household can be rearranged with the same widget grid.
// Run: node tests/page_widgets_ui_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  ← ' + d}`); };
const wait = (p, ms = 300) => p.waitForTimeout(ms);
const go = async (p, h) => { await p.evaluate((h) => { location.hash = h; }, h); await wait(p, 600); };

async function boot(browser, base, o = {}) {
  const ctx = await browser.newContext({ viewport: o.vp || { width: 390, height: 844 }, hasTouch: !!o.touch, isMobile: !!o.touch, colorScheme: 'dark' });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); localStorage.setItem('daymate:consent', '{"analytics":false}'); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await wait(page, 700);
  await page.evaluate(() => { const S = DAYMATE.Store; const d = DAYMATE.helpers.todayStr();
    ['Call the bank', 'Book MOT', 'Buy a card'].forEach((t, i) => S.add('tasks', { title: t, priority: 'medium', category: 'personal', repeat: '', date: d, time: i === 0 ? '15:30' : '', completed: false, completedOn: '', completedAt: '' })); });
  const cdp = o.touch ? await ctx.newCDPSession(page) : null;
  return { ctx, page, errors, cdp };
}
const H = (key) => `[data-pw="${key}"]`;
const order = (p, key) => p.evaluate((s) => [...document.querySelectorAll(`${s} > .hw-item:not([hidden])`)].map((e) => e.dataset.wid), H(key));
const editing = (p) => p.evaluate(() => document.body.classList.contains('is-editing-home'));
const menuOpen = (p) => p.evaluate(() => !document.getElementById('hwMenu').hidden);
const selectedId = (p, key) => p.evaluate((s) => (document.querySelector(`${s} .hw-item.is-selected`) || {}).dataset?.wid || null, H(key));
const P = (p) => p.evaluate(() => JSON.parse(JSON.stringify(DAYMATE.Store.state.settings.personalisation || {})));
const noHScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const overlaps = (p, key) => p.evaluate((s) => { const r = [...document.querySelectorAll(`${s} > .hw-item:not([hidden])`)].map((e) => e.getBoundingClientRect()); let bad = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad++; } return bad; }, H(key));
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y), id: 1 }] });
const center = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + Math.min(r.height / 2, 30), x: r.left, y: r.top }; }, sel);
const enter = async (p, key) => { await p.focus(`${H(key)} [data-action="pw-edit"]`); await p.keyboard.press('Enter'); await wait(p, 400); };
const pick = async (p, key, id) => { const sel = `${H(key)} [data-wid="${id}"] .hw-sel`;
  if ((await selectedId(p, key)) === id && await menuOpen(p)) { if ((await p.getAttribute('#hwMenu .hw-menu__body', 'data-view')) !== 'main') await p.click('#hwMenu [data-action="hw-menu-back"]').catch(() => {}); return; }
  await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await wait(p, 300);
  const at = async () => { const b = await p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.width / 2, y: Math.min(r.height / 2, 40) }; }, sel); await p.click(sel, { position: b, force: true }); await wait(p, 150); };
  await at(); if (!(await menuOpen(p)) || (await selectedId(p, key)) !== id) await at(); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  /* ============ Every page gets grouped into widgets, with no visible change by default ============ */
  {
    const { ctx, page, errors } = await boot(browser, base);
    for (const [hash, key, expect] of [['#/planner', 'planner', ['head', 'day']], ['#/wellbeing', 'wellbeing', ['today']], ['#/household', 'household', ['overview', 'tonight', 'dates', 'display']], ['#/money', 'money-overview', ['left']]]) {
      await go(page, hash);
      const ids = await order(page, key);
      ok(`${key}: page blocks are grouped into widgets (${ids.join(', ')})`, expect.every((x) => ids.includes(x)), ids.join());
      ok(`${key}: no editing chrome and no Customise button showing`, await page.evaluate((s) => { const h = document.querySelector(s); const b = h.querySelector('[data-action="pw-edit"]').getBoundingClientRect(); return b.width <= 1 && b.height <= 1 && [...h.querySelectorAll('.hw-edit')].every((e) => e.hidden) && document.getElementById('hwBar').hidden; }, H(key)));
      ok(`${key}: nothing overlaps and no sideways scrolling`, (await overlaps(page, key)) === 0 && await noHScroll(page));
      ok(`${key}: every block of the page is inside a widget or the pinned tail`, await page.evaluate((s) => [...document.querySelector(s).children].every((c) => c.matches('.hw-item, .hw-tools, .pw-tail')), H(key)));
    }
    // each Money tab has its own layout
    for (const t of ['income', 'bills']) {
      await page.click(`.mn-tab[data-tab="${t}"]`); await wait(page, 400);
      const ids = await order(page, `money-${t}`);
      ok(`money ${t} tab is its own rearrangeable page (${ids.join(', ')})`, ids.length >= 1 && (await overlaps(page, `money-${t}`)) === 0, ids.join());
    }
    await page.click('.mn-tab[data-tab="budget"]'); await wait(page, 400);
    ok('money budget tab: the Premium lock card is left as it is (nothing to rearrange)', await page.evaluate(() => !!document.querySelector('.mn-lock') && !document.querySelector('[data-pw="money-budget"]')));
    ok('no page errors while visiting every page', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  /* ============ Planner: hold to edit (touch), taps and row drag still work ============ */
  {
    const { ctx, page, errors, cdp } = await boot(browser, base, { touch: true });
    await go(page, '#/planner');
    let r = await center(page, `${H('planner')} [data-wid="day"]`);
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 750); await touch(cdp, 'touchEnd'); await wait(page, 500);
    ok('planner: press and hold enters edit mode with the held block selected', await editing(page) && (await selectedId(page, 'planner')) === 'day' && await menuOpen(page), String(await selectedId(page, 'planner')));
    await page.click('#hwBar [data-action="hw-cancel"]'); await wait(page, 400);
    ok('planner: Cancel leaves edit mode', !(await editing(page)));
    // a task row (which has its own drag) does not start page editing when held
    const hasRow = await page.evaluate(() => !!document.querySelector('.pl-row[data-drag]'));
    if (hasRow) { r = await center(page, '.pl-row[data-drag]'); await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 750); await touch(cdp, 'touchEnd'); await wait(page, 400);
      ok('planner: holding a task row keeps its own behaviour (no page editing)', !(await editing(page))); }
    // a normal tap on the planner's Add task button still works
    r = await center(page, '.pl-add [data-action]'); await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 80); await touch(cdp, 'touchEnd'); await wait(page, 600);
    ok('planner: a normal tap still works (Add opens its form)', !(await editing(page)) && await page.evaluate(() => !!document.querySelector('.modal.is-open')));
    await page.keyboard.press('Escape'); await wait(page, 400);
    ok('planner: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  /* ============ Resize, move, hide, save, reload (mouse + keyboard) ============ */
  {
    const { ctx, page, errors } = await boot(browser, base, { vp: { width: 1280, height: 900 } });
    await go(page, '#/household');
    const before = await order(page, 'household');
    await enter(page, 'household');
    ok('household: keyboard opens editing (Customise button)', await editing(page));
    await pick(page, 'household', 'tonight');
    ok('household: clicking a block selects it and opens its menu', (await selectedId(page, 'household')) === 'tonight' && await menuOpen(page));
    await page.click('#hwMenu [data-action="hw-menu-resize"]'); await page.click('#hwMenu [data-action="hw-setsize"][data-size="m"]'); await wait(page, 300);
    const w = await page.evaluate((s) => { const h = document.querySelector(s); return [h.querySelector('[data-wid="tonight"]').getBoundingClientRect().width, h.getBoundingClientRect().width]; }, H('household'));
    ok('household: resizing to Medium makes the block about half width on desktop', w[0] < w[1] * 0.6 && w[0] > w[1] * 0.4, w.join());
    await pick(page, 'household', 'tonight');
    await page.click('#hwMenu [data-action="hw-menu-move"]'); await page.click('#hwMenu [data-action="hw-up"]'); await wait(page, 300);
    const moved = await order(page, 'household');
    ok('household: Move up moves the block', moved.indexOf('tonight') === before.indexOf('tonight') - 1, moved.join());
    await pick(page, 'household', 'dates'); await page.click('#hwMenu [data-action="hw-hide"]'); await wait(page, 300);
    ok('household: Hide removes the block from the page', !(await order(page, 'household')).includes('dates'));
    ok('household: no overlaps while editing', (await overlaps(page, 'household')) === 0);
    await page.click('#hwBar [data-action="hw-save"]'); await wait(page, 500);
    const saved = (await P(page)).pages || {};
    ok('household: Done saves the layout under personalisation.pages', saved.household && saved.household.sizes.tonight === 'm' && saved.household.hidden.includes('dates'), JSON.stringify(saved));
    ok('household: the Home layout is untouched', !(await P(page)).layout);
    // other page unchanged
    await go(page, '#/wellbeing');
    ok('wellbeing: unaffected by the household change', !((await P(page)).pages || {}).wellbeing);
    // tab change discards money edits
    await go(page, '#/money');
    await enter(page, 'money-overview'); await pick(page, 'money-overview', 'left'); await page.click('#hwMenu [data-action="hw-hide"]'); await wait(page, 200);
    await page.click('#hwBar [data-action="hw-cancel"]').catch(() => {}); await wait(page, 300);
    await enter(page, 'money-overview'); await pick(page, 'money-overview', 'left'); await page.click('#hwMenu [data-action="hw-hide"]'); await wait(page, 200);
    await page.evaluate(() => document.querySelector('.mn-tab[data-tab="bills"]').click()); await wait(page, 500);
    ok('money: switching tab while editing stops editing without saving', !(await editing(page)) && !((await P(page)).pages || {})['money-overview']);
    await page.evaluate(() => document.querySelector('.mn-tab[data-tab="overview"]').click()); await wait(page, 500);
    ok('money: the hidden block came back after discarding', (await order(page, 'money-overview')).includes('left'));
    // reload keeps the household layout
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 600); await go(page, '#/household');
    const after = await order(page, 'household');
    ok('household: the layout survives a reload', !after.includes('dates') && after.indexOf('notes') === moved.indexOf('notes'), after.join());
    // Settings reset
    await go(page, '#/more/appearance');
    await page.evaluate(() => { const b = document.querySelector('[data-action="pw-reset"][data-page="household"]'); b.scrollIntoView({ block: 'center' }); });
    ok('settings: Page layouts lists only the rearranged pages, each with a reset', await page.evaluate(() => [...document.querySelectorAll('[data-action="pw-reset"]')].map((b) => b.dataset.page).join() === 'household'));
    await page.click('[data-action="pw-reset"][data-page="household"]'); await wait(page, 400);
    await page.click('#confirmOk'); await wait(page, 600);
    ok('settings: resetting a page layout removes it from saved settings', !((await P(page)).pages || {}).household, JSON.stringify((await P(page)).pages));
    await go(page, '#/household');
    ok('settings: once reset, no page rows remain and the hint says so', await page.evaluate(() => !document.querySelector('[data-action="pw-reset"]') && /usual layout/.test(document.querySelector('#view-more').textContent)));
    ok('household: back to its default order after reset', (await order(page, 'household')).join() === before.join(), (await order(page, 'household')).join());
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  /* ============ Phone widths: no overflow when blocks are made Small ============ */
  for (const width of [320, 375, 412]) {
    const { ctx, page, errors } = await boot(browser, base, { vp: { width, height: 800 } });
    await go(page, '#/money');
    await enter(page, 'money-overview'); await pick(page, 'money-overview', 'left');
    const cols = await page.evaluate(() => Number(document.querySelector('[data-pw="money-overview"]').dataset.cols));
    if (cols < 2) {
      ok(`${width}px: one column, so no Resize option or side handle (every size would look the same)`, await page.evaluate(() => !document.querySelector('#hwMenu [data-action="hw-menu-resize"]') && document.querySelector('[data-pw="money-overview"] [data-wid="left"] .hw-rs--x').hidden));
    } else {
      await page.click('#hwMenu [data-action="hw-menu-resize"]');
      ok(`${width}px: offers only Small and full width`, await page.evaluate(() => [...document.querySelectorAll('#hwMenu [data-action="hw-setsize"]')].map((b) => b.dataset.size).join() === 's,l'));
      await page.click('#hwMenu [data-action="hw-setsize"][data-size="s"]'); await wait(page, 300);
      ok(`${width}px: Small block on Money fits with no sideways scrolling or overlap`, await noHScroll(page) && (await overlaps(page, 'money-overview')) === 0);
    }
    await page.click('#hwBar [data-action="hw-cancel"]'); await wait(page, 300);
    ok(`${width}px: no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} passed${failed ? `, ${failed} failed` : ''}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
