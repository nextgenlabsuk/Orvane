// Home dashboard: Android-style widget grid, press-and-hold editing, resize handles, drag and drop. Run: node tests/widget_grid_ui_test.js
// Touch gestures use Chrome's real touch input (CDP), so scrolling, long-press and tap behave as they do on a phone.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  ← ' + d}`); };
const wait = (p, ms = 300) => p.waitForTimeout(ms);
const go = async (p, h) => { await p.evaluate((h) => { location.hash = h; }, h); await wait(p, 500); };

async function boot(browser, base, o = {}) {
  const ctx = await browser.newContext({ viewport: o.vp || { width: 390, height: 844 }, hasTouch: !!o.touch, isMobile: !!o.touch, colorScheme: o.scheme || 'dark' });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript((o) => { try { localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); localStorage.setItem('daymate:consent', '{"analytics":false}');
    if (o.theme && !sessionStorage.getItem('seeded')) { localStorage.setItem('daymate:theme', o.theme); sessionStorage.setItem('seeded', '1'); } } catch (_) {} }, o);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await wait(page, 700);
  await page.evaluate(() => { const S = DAYMATE.Store; const d = DAYMATE.helpers.todayStr();
    ['Call the bank', 'Book MOT', 'Buy a card'].forEach((t, i) => S.add('tasks', { title: t, priority: 'medium', category: 'personal', repeat: '', date: d, time: i === 0 ? '15:30' : '', completed: false, completedOn: '', completedAt: '' }));
    ['Milk', 'Bread', 'Eggs', 'Tea', 'Rice'].forEach((n) => S.add('shopping', { name: n, quantity: '', category: 'other', checked: false }));
    for (let i = 1; i <= 4; i++) S.add('reminders', { kind: 'event', title: 'Meeting ' + i, date: d, time: `0${i}:00`, note: '', location: '', done: false, category: 'personal', repeat: '', important: false }); });
  await go(page, '#/home');
  const cdp = o.touch ? await ctx.newCDPSession(page) : null;
  return { ctx, page, errors, cdp };
}
const order = (p) => p.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => e.dataset.wid));
const editing = (p) => p.evaluate(() => document.body.classList.contains('is-editing-home'));
const menuOpen = (p) => p.evaluate(() => !document.getElementById('hwMenu').hidden);
const selectedId = (p) => p.evaluate(() => (document.querySelector('#homeWidgets .hw-item.is-selected') || {}).dataset?.wid || null);
const rect = (p, sel) => p.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.right, b: r.bottom }; }, sel);
const center = async (p, sel) => { await p.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), sel); await wait(p, 120); return rect(p, sel); };
const P = (p) => p.evaluate(() => JSON.parse(JSON.stringify(DAYMATE.Store.state.settings.personalisation || {})));
const noHScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const overlaps = (p) => p.evaluate(() => { const r = [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => e.getBoundingClientRect()); let bad = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad++; } return bad; });
const touch = (cdp, type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y), id: 1 }] });
const cancelEdit = async (p) => { if (await editing(p)) { await p.click('#hwBar [data-action="hw-cancel"]'); await wait(p, 300); } };
const setSize = async (p, id, s) => { await p.evaluate((id) => document.querySelector(`#homeWidgets [data-wid="${id}"]`).scrollIntoView({ block: 'center' }), id); await wait(p, 350); await p.click(`#homeWidgets [data-wid="${id}"] .hw-sel`, { position: { x: 30, y: 30 } }); await wait(p, 120); if (!(await menuOpen(p)) || (await selectedId(p)) !== id) { await p.click(`#homeWidgets [data-wid="${id}"] .hw-sel`, { position: { x: 30, y: 30 } }); await wait(p, 120); }
  if ((await p.getAttribute('#hwMenu .hw-menu__body', 'data-view')) !== 'resize') await p.click('#hwMenu [data-action="hw-menu-resize"]'); await p.click(`#hwMenu [data-action="hw-setsize"][data-size="${s}"]`); await wait(p, 250); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  /* ============ TOUCH: press and hold, taps, scrolling (iPhone-sized) ============ */
  {
    const { ctx, page, errors, cdp } = await boot(browser, base, { touch: true });
    ok('no Edit dashboard button is visible on Home', await page.evaluate(() => { const b = document.querySelector('[data-action="hw-edit"]'); return b.getBoundingClientRect().width <= 1 && b.getBoundingClientRect().height <= 1; }));
    ok('normal Home has no editing chrome', await page.evaluate(() => [...document.querySelectorAll('#homeWidgets .hw-edit')].every((e) => e.hidden) && document.getElementById('hwMenu').hidden && document.getElementById('hwBar').hidden));

    // a normal tap still works
    let r = await center(page, '#homeWidgets [data-wid="quick"] [data-action="add-task"]');
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 80); await touch(cdp, 'touchEnd'); await wait(page, 600);
    ok('a normal tap on a widget button still works (Add task opens)', await page.evaluate(() => !!document.querySelector('.modal.is-open')) && !(await editing(page)));
    await page.keyboard.press('Escape'); await wait(page, 500);

    // press and hold the same button: edit mode, and the button is NOT activated
    r = await center(page, '#homeWidgets [data-wid="quick"] [data-action="add-task"]');
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 300);
    ok('before ~500ms nothing happens yet', !(await editing(page)));
    await wait(page, 400); await touch(cdp, 'touchEnd'); await wait(page, 500);
    ok('press and hold (~500ms) enters edit mode', await editing(page));
    ok('the held widget is selected and highlighted', (await selectedId(page)) === 'quick' && await page.evaluate(() => getComputedStyle(document.querySelector('[data-wid="quick"]'), '::after').borderTopStyle === 'solid'));
    ok('its contextual menu opens with Move, Hide and Done', await menuOpen(page) && await page.evaluate(() => ['hw-menu-move', 'hw-hide', 'hw-save'].every((a) => document.querySelector(`#hwMenu [data-action="${a}"]`))));
    ok('no Resize option for a widget that only has one size on a phone (Quick actions)', await page.evaluate(() => !document.querySelector('#hwMenu [data-action="hw-menu-resize"]')));
    ok('holding did not press the button under the finger', await page.evaluate(() => !document.querySelector('.modal.is-open')));
    ok('the menu shows the widget’s current size', /Large · 2 × 1/.test(await page.textContent('#hwMenu')), await page.textContent('#hwMenu'));
    await page.evaluate(() => 0);
    ok('the menu sits on screen, clear of the edit bar', await page.evaluate(() => { const m = document.getElementById('hwMenu').getBoundingClientRect(), b = document.getElementById('hwBar').getBoundingClientRect(); return m.top >= 0 && m.left >= 0 && m.right <= innerWidth && m.bottom <= b.top + 1; }));
    ok('no text got selected by the hold', await page.evaluate(() => String(window.getSelection()).length === 0));
    await cancelEdit(page);

    // holding a link: no navigation
    r = await center(page, '#homeWidgets [data-wid="schedule"] a[href="#/planner"]');
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 750); await touch(cdp, 'touchEnd'); await wait(page, 500);
    ok('holding a link inside a widget edits it instead of following the link', await editing(page) && (await page.evaluate(() => DAYMATE.route)) === 'home' && (await selectedId(page)) === 'schedule');
    await cancelEdit(page);

    // scrolling never triggers edit mode
    await page.evaluate(() => window.scrollTo(0, 0)); await wait(page, 200);
    r = await rect(page, '#homeWidgets [data-wid="overview"]'); const y0 = await page.evaluate(() => scrollY);
    await touch(cdp, 'touchStart', r.cx, r.cy + 40);
    for (let i = 1; i <= 8; i++) { await touch(cdp, 'touchMove', r.cx, r.cy + 40 - i * 25); await wait(page, 16); }
    await wait(page, 700); await touch(cdp, 'touchEnd'); await wait(page, 400);
    ok('a scroll gesture scrolls the page and does not start editing', !(await editing(page)) && (await page.evaluate(() => scrollY)) > y0 + 50, String(await page.evaluate(() => scrollY)));

    // finger moves before the hold completes, then stays: cancelled
    r = await center(page, '#homeWidgets [data-wid="tasks"] .section__head h2');
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 150); await touch(cdp, 'touchMove', r.cx + 30, r.cy); await wait(page, 700); await touch(cdp, 'touchEnd'); await wait(page, 300);
    ok('moving the finger significantly cancels the hold', !(await editing(page)));
    // lifting early: cancelled
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 250); await touch(cdp, 'touchEnd'); await wait(page, 500);
    ok('lifting before ~500ms does not edit', !(await editing(page)));
    // a little wobble is fine
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 200); await touch(cdp, 'touchMove', r.cx + 4, r.cy + 3); await wait(page, 450); await touch(cdp, 'touchEnd'); await wait(page, 400);
    ok('a small natural wobble still counts as a hold', await editing(page) && (await selectedId(page)) === 'tasks');
    await cancelEdit(page);
    // typing fields are left alone (long-press there is for the text menu)
    r = await center(page, '#quickAddInput');
    await touch(cdp, 'touchStart', r.cx, r.cy); await wait(page, 750); await touch(cdp, 'touchEnd'); await wait(page, 300);
    ok('holding inside a text field does not start editing', !(await editing(page)));
    await page.evaluate(() => document.activeElement && document.activeElement.blur());

    // edit mode: hold then drag (touch)
    await page.evaluate(() => { const e = document.querySelector('[data-wid="weather"]'); window.scrollTo(0, scrollY + e.getBoundingClientRect().top - 90); }); await wait(page, 200); r = await rect(page, '#homeWidgets [data-wid="weather"]');
    await touch(cdp, 'touchStart', r.cx, r.y + 30); await wait(page, 700); await touch(cdp, 'touchEnd'); await wait(page, 400);
    ok('hold to edit the Weather widget', (await selectedId(page)) === 'weather');
    await page.keyboard.press('Escape'); await wait(page, 200);
    // drag Quick actions up onto the top half of Weather (hold ~0.45s, then move): everything stays above the edit bar
    await page.evaluate(() => { const e = document.querySelector('[data-wid="weather"]'); window.scrollTo(0, scrollY + e.getBoundingClientRect().top - 70); }); await wait(page, 300);
    const sy0 = await page.evaluate(() => scrollY);
    const w = await rect(page, '#homeWidgets [data-wid="weather"]'); const qk = await rect(page, '#homeWidgets [data-wid="quick"]');
    const fromY = Math.min(qk.y + 30, (await rect(page, '#hwBar')).y - 30);
    await touch(cdp, 'touchStart', qk.cx, fromY); await wait(page, 450);
    for (let i = 1; i <= 10; i++) { await touch(cdp, 'touchMove', qk.cx, fromY + (w.y + 60 - fromY) * i / 10); await wait(page, 30); }
    ok('while dragging a lifted copy follows the finger and the widget’s place shows where it lands', await page.evaluate(() => !!document.querySelector('.hw-ghost') && document.querySelector('[data-wid="quick"]').classList.contains('is-dragging')));
    await wait(page, 200); await touch(cdp, 'touchEnd'); await wait(page, 500);
    ok('touch: hold then drag moves the widget', (await order(page)).indexOf('quick') < (await order(page)).indexOf('weather'), (await order(page)).join() + ` ${fromY} ${JSON.stringify([w, qk])}`);
    ok('the page did not scroll while dragging (the hold stops the browser scrolling)', Math.abs((await page.evaluate(() => scrollY)) - sy0) < 40, `${sy0} ${await page.evaluate(() => scrollY)}`);
    ok('nothing left over after the drop', await page.evaluate(() => !document.querySelector('.hw-ghost') && !document.querySelector('.is-dragging')));
    // edit mode: a plain swipe still scrolls (touch-action on the widgets is not blocked)
    const s1 = await page.evaluate(() => scrollY); const t = await center(page, '#homeWidgets [data-wid="tasks"]'); const s2 = await page.evaluate(() => scrollY);
    await touch(cdp, 'touchStart', t.cx, t.cy + 60); for (let i = 1; i <= 8; i++) { await touch(cdp, 'touchMove', t.cx, t.cy + 60 - i * 25); await wait(page, 16); } await touch(cdp, 'touchEnd'); await wait(page, 1200);
    ok('in edit mode a quick swipe still scrolls the dashboard', (await page.evaluate(() => scrollY)) > s2 + 50 && (await order(page)).join() === (await order(page)).join(), `${s1} ${s2} ${await page.evaluate(() => scrollY)}`);
    // Done saves
    await page.click('#homeWidgets [data-wid="tasks"] .hw-sel', { position: { x: 40, y: 40 } }); await wait(page, 200);
    await page.click('#hwMenu [data-action="hw-save"]'); await wait(page, 500);
    ok('Done in the widget menu saves and leaves edit mode', !(await editing(page)) && (await P(page)).layout && (await P(page)).layout.order.indexOf('quick') < (await P(page)).layout.order.indexOf('weather'));
    ok('touch: no page errors', errors.length === 0, errors.join('|')); await ctx.close();
  }

  /* ============ MOUSE + KEYBOARD (desktop) ============ */
  {
    const { ctx, page, errors } = await boot(browser, base, { vp: { width: 1280, height: 900 } });
    // mouse press and hold
    let r = await center(page, '#homeWidgets [data-wid="weather"]');
    await page.mouse.move(r.cx, r.y + 40); await page.mouse.down(); await wait(page, 650); await page.mouse.up(); await wait(page, 300);
    ok('mouse: press and hold enters edit mode', await editing(page) && (await selectedId(page)) === 'weather');
    ok('mouse: the right-click menu is not shown while editing', await page.evaluate(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('[data-wid="weather"] .hw-sel').dispatchEvent(e); return e.defaultPrevented; }));
    ok('widget content is inert while editing (taps can’t reach its buttons)', await page.evaluate(() => document.querySelector('[data-wid="quick"] .quick').inert));
    // resize: drag the right-edge handle to one column
    await page.keyboard.press('Escape'); await page.click('#homeWidgets [data-wid="weather"] .hw-sel', { position: { x: 40, y: 40 } }); await wait(page, 150);
    ok('the selected widget shows its size and resize handles', await page.isVisible('[data-wid="weather"] .hw-dims') && await page.isVisible('[data-wid="weather"] .hw-rs--x') && /Large · 2 × 1/.test(await page.textContent('[data-wid="weather"] .hw-dims')));
    const host = await rect(page, '#homeWidgets'); let h = await rect(page, '[data-wid="weather"] .hw-rs--x');
    await page.mouse.move(h.cx, h.cy); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(h.cx - (host.w * 0.55) * i / 8, h.cy); await wait(page, 25); }
    await page.mouse.up(); await wait(page, 400);
    let wr = await rect(page, '[data-wid="weather"]');
    ok('dragging the edge handle resizes to Small (one column) with live feedback', (await P(page)).layout === undefined && /Small · 1 × 1/.test(await page.textContent('[data-wid="weather"] .hw-dims')) && wr.w < host.w * 0.6, `${wr.w} ${host.w}`);
    ok('the grid recalculates straight away: the next Large widget starts a new row', (await rect(page, '[data-wid="quick"]')).y >= wr.b - 1);
    h = await rect(page, '[data-wid="weather"] .hw-rs--x'); await page.mouse.move(h.cx, h.cy); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(h.cx + (host.w * 0.6) * i / 8, h.cy); await wait(page, 25); } await page.mouse.up(); await wait(page, 300);
    ok('dragging it back out grows it to the full width', (await rect(page, '[data-wid="weather"]')).w > host.w * 0.95);
    // keyboard resize on the handle
    await page.focus('[data-wid="weather"] .hw-rs--x'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await wait(page, 300);
    ok('keyboard: arrow keys on the width handle resize', /Small/.test(await page.textContent('[data-wid="weather"] .hw-dims')) && /Weather: Small/.test(await page.textContent('#hwLive')), await page.textContent('#hwLive'));
    // two Small widgets side by side
    await page.keyboard.press('Escape'); await setSize(page, 'schedule', 's'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.focus('[data-wid="schedule"] .hw-sel'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await wait(page, 400);
    ok('keyboard: arrow keys on a widget move it', (await order(page)).slice(2, 4).join() === 'weather,schedule', (await order(page)).join());
    let a = await rect(page, '[data-wid="weather"]'), b = await rect(page, '[data-wid="schedule"]'), full = await rect(page, '[data-wid="tasks"]');
    ok('two Small widgets sit side by side (Weather + Schedule)', Math.abs(a.y - b.y) < 2 && b.x > a.r - 1 && Math.abs(a.w - b.w) < 2, JSON.stringify([a, b]));
    ok('Large widgets span the full width', full.w > host.w - 2);
    // tall: drag the bottom handle down
    await setSize(page, 'shopping', 's'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.click('#homeWidgets [data-wid="shopping"] .hw-sel', { position: { x: 30, y: 30 } }); await wait(page, 150); await page.keyboard.press('Escape');
    h = await center(page, '[data-wid="shopping"] .hw-rs--y'); await page.mouse.move(h.cx, h.cy); await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(h.cx, h.cy + 20 * i); await wait(page, 25); } await page.mouse.up(); await wait(page, 300);
    ok('dragging the bottom handle makes the widget Tall (2 rows)', await page.evaluate(() => document.querySelector('[data-wid="shopping"]').classList.contains('is-tall') && /span 2/.test(document.querySelector('[data-wid="shopping"]').style.gridRow)) && /Tall · 1 × 2/.test(await page.textContent('[data-wid="shopping"] .hw-dims')));
    ok('a Tall shopping widget shows more items', await page.evaluate(() => document.querySelectorAll('[data-wid="shopping"] .shopmini li').length >= 4));
    await page.focus('[data-wid="summary"] .hw-sel'); for (let i = 0; i < 8; i++) { if ((await order(page)).indexOf('summary') === (await order(page)).indexOf('shopping') + 1) break; await page.keyboard.press('ArrowUp'); await wait(page, 60); }
    ok('no overlaps after resizing', (await overlaps(page)) === 0);
    // mouse drag and drop on the 2-D grid: drop Schedule on the left half of Weather
    await page.keyboard.press('Escape');
    const sc = await center(page, '[data-wid="schedule"]'); const we = await rect(page, '[data-wid="weather"]');
    await page.mouse.move(sc.cx, sc.cy); await page.mouse.down(); for (let i = 1; i <= 10; i++) { await page.mouse.move(sc.cx + (we.x + 20 - sc.cx) * i / 10, sc.cy + (we.cy - sc.cy) * i / 10); await wait(page, 30); }
    ok('mouse drag: a lifted copy follows the pointer', await page.evaluate(() => !!document.querySelector('.hw-ghost')));
    await page.mouse.up(); await wait(page, 450);
    ok('mouse drag: dropping on the left half of a widget puts it before that widget', (await order(page)).slice(2, 4).join() === 'schedule,weather', (await order(page)).join());
    ok('after the drop the widget stays selected with its menu', (await selectedId(page)) === 'schedule' && await menuOpen(page));
    // Move view arrows
    await page.click('#hwMenu [data-action="hw-menu-move"]'); await page.click('#hwMenu [data-action="hw-down"]'); await wait(page, 300);
    ok('Move › Later: the arrow alternative still works', (await order(page)).slice(2, 4).join() === 'weather,schedule');
    // Hide
    await page.click('#hwMenu [data-action="hw-menu-back"]'); await page.click('#hwMenu [data-action="hw-hide"]'); await wait(page, 300);
    ok('Hide from the widget menu', !(await order(page)).includes('schedule') && (await menuOpen(page)) === false);
    // save + refresh
    await page.click('#hwBar [data-action="hw-save"]'); await wait(page, 500);
    const L = (await P(page)).layout; const shot = await page.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => `${e.dataset.wid}:${e.style.gridColumn}:${e.style.gridRow}`).join('|'));
    ok('saved layout has order, sizes, visibility and tall', L && L.sizes.weather === 's' && L.sizes.shopping === 's' && L.hidden.includes('schedule') && JSON.stringify(L.tall) === '["shopping"]', JSON.stringify(L));
    ok('normal mode after saving: no editing chrome', await page.evaluate(() => [...document.querySelectorAll('#homeWidgets .hw-edit')].every((e) => e.hidden) && document.getElementById('hwMenu').hidden));
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 900); await go(page, '#/home');
    ok('the grid layout survives a refresh exactly', shot === await page.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => `${e.dataset.wid}:${e.style.gridColumn}:${e.style.gridRow}`).join('|')));
    // keyboard entry: Shift+F10 on something inside a widget
    await page.focus('#homeWidgets [data-wid="quick"] [data-action="add-task"]'); await page.keyboard.press('Shift+F10'); await wait(page, 300);
    ok('keyboard: Shift+F10 inside a widget opens its editor, focus in the menu', await editing(page) && (await selectedId(page)) === 'quick' && await page.evaluate(() => document.getElementById('hwMenu').contains(document.activeElement)));
    await page.keyboard.press('Escape'); await wait(page, 150);
    ok('Escape closes the menu and returns focus to the widget', !(await menuOpen(page)) && await page.evaluate(() => document.activeElement.classList.contains('hw-sel') && document.activeElement.closest('[data-wid]').dataset.wid === 'quick'));
    // Widget settings
    await page.click('#homeWidgets [data-wid="weather"] .hw-sel', { position: { x: 30, y: 30 } }); await wait(page, 150);
    ok('Widget settings is offered where the widget has settings', await page.isVisible('#hwMenu [data-action="hw-widget-settings"]'));
    await page.click('#hwMenu [data-action="hw-widget-settings"]'); await wait(page, 600);
    ok('Widget settings opens the weather location settings (layout kept)', /#\/more\/weather/.test(await page.evaluate(() => location.hash)) && !(await editing(page)));
    await go(page, '#/home'); await page.focus('#homeWidgets [data-wid="tasks"] #quickAddInput'); await page.keyboard.press('Shift+F10'); await wait(page, 200);
    ok('Widget settings is not offered when a widget has none (Tasks)', !(await page.$('#hwMenu [data-action="hw-widget-settings"]')));
    await cancelEdit(page);
    ok('desktop: no page errors', errors.length === 0, errors.join('|')); await ctx.close();
  }

  /* ============ EXISTING SAVED LAYOUTS (older version's data) ============ */
  {
    const { ctx, page, errors } = await boot(browser, base, { vp: { width: 390, height: 844 } });
    const legacy = { order: ['tasks', 'overview', 'weather', 'quick', 'ask', 'schedule', 'upcoming', 'shopping', 'summary', 'household', 'wellbeing', 'routines', 'notes'], hidden: ['upcoming', 'household', 'routines', 'notes'], sizes: { schedule: 's', wellbeing: 'm' } };
    await page.evaluate((legacy) => DAYMATE.Store.setSettings({ personalisation: { palette: 'ocean', layout: legacy } }), legacy);
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 900); await go(page, '#/home');
    ok('a layout saved before the grid upgrade loads with the same order and hidden widgets (Today card added first)', (await order(page)).join() === 'today,tasks,overview,weather,quick,ask,schedule,shopping,summary,wellbeing', (await order(page)).join());
    ok('its sizes are kept', await page.evaluate(() => document.querySelector('[data-wid="schedule"]').dataset.size === 's' && document.querySelector('[data-wid="wellbeing"]').dataset.size === 'm'));
    ok('the stored data is not rewritten just by loading it (no tall key added, theme kept)', JSON.stringify((await P(page)).layout) === JSON.stringify(legacy) && (await P(page)).palette === 'ocean');
    ok('old layout: no overlaps, no horizontal scroll', (await overlaps(page)) === 0 && await noHScroll(page));
    ok('legacy: no page errors', errors.length === 0, errors.join('|')); await ctx.close();
  }

  /* ============ SCREENS + THEMES: no overflow, no overlap, nothing covers the navigation ============ */
  for (const [name, vp, theme] of [['iPhone SE 320', { width: 320, height: 568 }, 'dark'], ['iPhone 13 mini 375', { width: 375, height: 812 }, 'light'], ['iPhone 14 390', { width: 390, height: 844 }, 'dark'], ['iPhone Pro Max 430', { width: 430, height: 932 }, 'light'], ['tablet 768', { width: 768, height: 1024 }, 'dark'], ['desktop 1440', { width: 1440, height: 900 }, 'light']]) {
    const { ctx, page, errors } = await boot(browser, base, { vp, theme, scheme: theme });
    await page.evaluate(() => DAYMATE.Store.setSettings({ personalisation: { layout: { order: ['overview', 'weather', 'schedule', 'shopping', 'notes', 'quick', 'ask', 'tasks', 'upcoming', 'summary', 'household', 'wellbeing', 'routines'], hidden: ['wellbeing', 'routines'], sizes: { weather: 's', schedule: 's', shopping: 's', notes: 's', household: 'm' }, tall: ['shopping', 'tasks'] } } }));
    await page.evaluate(() => DAYMATE.Store.add('household', { kind: 'note', title: 'Wifi', text: 'x'.repeat(160) })); await wait(page, 400);
    const cols = await page.evaluate(() => Number(document.getElementById('homeWidgets').dataset.cols));
    ok(`${name}: grid uses ${cols} column(s) for this width`, vp.width <= 320 ? cols === 1 : cols >= 2);
    ok(`${name}: no horizontal scroll`, await noHScroll(page)); ok(`${name}: widgets never overlap`, (await overlaps(page)) === 0);
    ok(`${name}: every widget is at least 140px wide (readable)`, await page.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].every((e) => e.getBoundingClientRect().width >= 140)));
    ok(`${name}: widget text stays inside its widget`, await page.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].every((e) => e.scrollWidth <= e.clientWidth + 2)), await page.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].filter((e) => e.scrollWidth > e.clientWidth + 2).map((e) => e.dataset.wid).join()));
    await page.evaluate(() => document.querySelector('[data-wid="notes"]').scrollIntoView({ block: 'center' })); await wait(page, 150);
    const n = await rect(page, '[data-wid="notes"]'); await page.mouse.move(n.x + 30, n.y + 50); await page.mouse.down(); await wait(page, 650); await page.mouse.up(); await wait(page, 350);
    ok(`${name}: hold opens the editor`, await editing(page) && (await selectedId(page)) === 'notes');
    ok(`${name}: edit mode has no horizontal scroll, no overlap`, await noHScroll(page) && (await overlaps(page)) === 0);
    ok(`${name}: the menu fits on screen`, await page.evaluate(() => { const r = document.getElementById('hwMenu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1; }));
    ok(`${name}: menu text is readable in this theme`, await page.evaluate(() => { const cs = getComputedStyle(document.getElementById('hwMenu')); const c = getComputedStyle(document.querySelector('#hwMenu .hw-mi')).color; return c !== cs.backgroundColor && (cs.backgroundImage !== 'none' || !/rgba\(0, 0, 0, 0\)/.test(cs.backgroundColor)); }));
    ok(`${name}: the edit bar sits clear of the navigation`, await page.evaluate(() => { if (innerWidth >= 900) return true; const b = document.getElementById('hwBar').getBoundingClientRect(); const o = document.getElementById('orbBtn').getBoundingClientRect(); return b.bottom <= o.top + 1; }));
    await page.click('#hwBar [data-action="hw-cancel"]'); await wait(page, 300);
    ok(`${name}: widgets never cover the navigation`, await page.evaluate(() => { const o = document.getElementById('orbBtn'); if (!o || !o.offsetParent) return true; const r = o.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!el && !el.closest('#homeWidgets'); }));
    ok(`${name}: no page errors`, errors.length === 0, errors.join('|')); await ctx.close();
  }

  /* ============ every colour theme in edit mode ============ */
  {
    const { ctx, page, errors } = await boot(browser, base, { vp: { width: 390, height: 844 } });
    const pals = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-action="look-palette"]')].map((e) => e.dataset.id))]);
    await go(page, '#/more/appearance'); const ids = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-action="look-palette"]')].map((e) => e.dataset.id))]);
    let good = 0;
    for (const id of ids) {
      await go(page, '#/more/appearance'); await page.click(`[data-action="look-palette"][data-id="${id}"]`); await wait(page, 150); if (await page.$('[data-action="look-apply"]')) { await page.click('[data-action="look-apply"]'); await wait(page, 150); }
      await go(page, '#/home'); await page.focus('#homeWidgets [data-wid="quick"] [data-action="add-task"]'); await page.keyboard.press('Shift+F10'); await wait(page, 200);
      const okT = await page.evaluate(() => { const m = document.getElementById('hwMenu'); const s = document.querySelector('[data-wid="quick"]'); return !m.hidden && getComputedStyle(s, '::after').borderTopColor !== 'rgba(0, 0, 0, 0)' && document.documentElement.scrollWidth <= innerWidth + 1; });
      if (okT) good++; else console.log('theme problem', id);
      await page.click('#hwBar [data-action="hw-cancel"]'); await wait(page, 250);
    }
    ok(`edit mode works in every colour theme (${ids.length})`, ids.length >= 8 && good === ids.length, `${good}/${ids.length} ${pals.length}`);
    ok('themes: no page errors', errors.length === 0, errors.join('|')); await ctx.close();
  }

  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
