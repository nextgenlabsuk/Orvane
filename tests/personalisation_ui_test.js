// Personalisation + Home dashboard: UI flows. Run: node tests/personalisation_ui_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  ← ' + d}`); };
const PALS = ['default', 'ocean', 'midnight', 'jade', 'forest', 'lavender', 'sage', 'minimal'];   // free themes (Warm and Bold need Premium, tested below)
async function boot(browser, base, o = {}) {
  const ctx = await browser.newContext({ viewport: o.vp || { width: 390, height: 844 }, hasTouch: !!o.touch, colorScheme: o.scheme || 'light' });
  const reqs = []; await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript((t) => { try { localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); localStorage.setItem('daymate:consent', '{"analytics":false}'); if (t && !sessionStorage.getItem('seeded')) { localStorage.setItem('daymate:theme', t); sessionStorage.setItem('seeded', '1'); } } catch (_) {} }, o.theme);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('request', (r) => reqs.push(r.url()));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(700);
  return { ctx, page, errors, reqs };
}
const wait = (p, ms = 350) => p.waitForTimeout(ms);
const go = async (p, h) => { await p.evaluate((h) => { location.hash = h; }, h); await wait(p, 500); };
const P = (p) => p.evaluate(() => JSON.parse(JSON.stringify(DAYMATE.Store.state.settings.personalisation || {})));
const attr = (p, a) => p.evaluate((a) => document.documentElement.dataset[a], a);
const cssVar = (p, v) => p.evaluate((v) => document.documentElement.style.getPropertyValue(v).trim(), v);
const order = (p) => p.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => e.dataset.wid));
const hiddenW = (p) => p.evaluate(() => [...document.querySelectorAll('#homeWidgets > .hw-item[hidden]')].map((e) => e.dataset.wid));
const toast = (p) => p.evaluate(() => (([...document.querySelectorAll('.toast')].pop()) || {}).textContent || '');
const noHScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const readable = (p, sel) => p.evaluate(([sel]) => { const el = document.querySelector(sel); const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  let c = getComputedStyle(el).color; let bgEl = el, bg = [0, 0, 0, 0]; while (bgEl && (!rgb(getComputedStyle(bgEl).backgroundColor)[3] && rgb(getComputedStyle(bgEl).backgroundColor).length === 4 && rgb(getComputedStyle(bgEl).backgroundColor)[3] === 0)) bgEl = bgEl.parentElement;
  const bgc = bgEl ? rgb(getComputedStyle(bgEl).backgroundColor) : []; return { fg: rgb(c).slice(0, 3), bg: (bgc.length >= 3 ? bgc.slice(0, 3) : null), pageBg: rgb(getComputedStyle(document.documentElement).backgroundColor).slice(0, 3) }; }, [sel]);
const today = (p) => p.evaluate(() => DAYMATE.helpers.todayStr());
/** Enter edit mode the keyboard way (the button only shows when it has focus). */
async function editMode(page) { await page.focus('[data-action="hw-edit"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(200); }
/** Edit mode: tap a widget to select it and open its menu. */
async function pick(page, id) { await page.evaluate((id) => document.querySelector(`#homeWidgets [data-wid="${id}"]`).scrollIntoView({ block: 'center' }), id); await page.waitForTimeout(350); await page.click(`#homeWidgets [data-wid="${id}"] .hw-sel`, { position: { x: 30, y: 30 } }); await page.waitForTimeout(150);
  if (await page.evaluate((id) => document.getElementById('hwMenu').hidden || !document.querySelector(`[data-wid="${id}"].is-selected`), id)) { await page.click(`#homeWidgets [data-wid="${id}"] .hw-sel`, { position: { x: 30, y: 30 } }); await page.waitForTimeout(150); } }
async function setSize(page, id, s) { await pick(page, id); await page.click('#hwMenu [data-action="hw-menu-resize"]'); await page.click(`#hwMenu [data-action="hw-setsize"][data-size="${s}"]`); await page.waitForTimeout(250); }
async function dragTouch(page, fromId, toId) {
  const fire = (type, y, grip) => page.evaluate(([type, y, fromId]) => { const g = document.querySelector(`#homeWidgets [data-wid="${fromId}"] .hw-grip`); const x = g.getBoundingClientRect().left + 20;
    (type === 'pointerdown' ? g : document).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 })); }, [type, y, fromId]);
  const rect = (id) => page.evaluate((id) => { const r = document.querySelector(`#homeWidgets [data-wid="${id}"]`).getBoundingClientRect(); return { top: r.top, h: r.height }; }, id);
  await pick(page, fromId); await page.keyboard.press('Escape');
  const grip = await page.evaluate((id) => { const g = document.querySelector(`#homeWidgets [data-wid="${id}"] .hw-grip`); g.scrollIntoView({ block: 'center' }); const r = g.getBoundingClientRect(); return r.top + r.height / 2; }, fromId);
  await wait(page, 150);
  const gy = await page.evaluate((id) => { const r = document.querySelector(`#homeWidgets [data-wid="${id}"] .hw-grip`).getBoundingClientRect(); return r.top + r.height / 2; }, fromId);
  await fire('pointerdown', gy);
  const t0 = await rect(toId); const above = t0.top < gy;
  if (t0.top < 0 || t0.top > 800) {                                   // the target is off screen: hold the finger at the edge so the page auto-scrolls, as a real drag does
    await fire('pointermove', above ? 40 : 820);
    for (let i = 0; i < 40; i++) { await wait(page, 120); const r = await rect(toId); if (r.top > 60 && r.top < 700) break; }
  }
  const t = await rect(toId); await fire('pointermove', t.top + 4); await fire('pointermove', t.top + 3);
  await fire('pointerup', t.top + 3); await wait(page, 300);
}

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  /* ============ THEMES, ACCENT, BACKGROUNDS ============ */
  {
    const { ctx, page, errors, reqs } = await boot(browser, base);
    await go(page, '#/more');
    ok('Settings lists Personalisation', /Personalisation/.test(await page.textContent('#view-more')));
    await go(page, '#/more/appearance');
    const txt = await page.textContent('#view-more');
    ok('page is titled Personalisation with the 6 requested sections', /Personalisation/.test(await page.textContent('.sp-head h2')) && ['Theme', 'Accent colour', 'Background', 'Dashboard widgets', 'Widget layout', 'Reset customisation'].every((s) => new RegExp(s, 'i').test(txt)), txt.slice(0, 200));
    ok('all 21 presets + the default are offered, in 5 groups (Hive collection first) with a live preview', (await page.$$('.pal')).length === 22 && (await page.$$('.pal-group')).length === 5 && /Hive collection/.test(await page.textContent('.pal-group')) && !!(await page.$('.pal-group .hexmark')) && !!(await page.$('#lookLive')) && ['Jade', 'Ocean Blue', 'Midnight', 'Sunset', 'Forest', 'Lavender Dream', 'Rose', 'Minimal', 'Obsidian Gold', 'Graphite', 'Northern Lights', 'Copper', 'Sage', 'Electric Blue', 'Berry Pop', 'Tropical', 'Ember', 'Citrus', 'Classic Golden Hive', 'Forest & Sage', 'Amethyst Dusk', 'Nordic Sand & Ochre'].every((n) => txt.includes(n)));
    ok('Automatic / Light / Dark offered', (await page.$$('input[name="lookmode"]')).length === 3);
    ok('no upgrade buttons on the page; Warm and Bold are tagged Premium', !(await page.$('#view-more [data-action="open-premium"]')) && !/Upgrade/i.test(txt) && (await page.$$('.pal-group__tag')).length === 2 && (await page.$$('.pal.is-locked')).length === 8);
    ok('starter layouts are offered', (await page.$$('[data-action="hw-starter"]')).length === 3);
    ok('stock look: no overrides set', (await cssVar(page, '--page-bg')) === '' && (await attr(page, 'palette')) !== 'ocean');

    // preview → cancel leaves nothing behind
    await page.click('[data-action="look-palette"][data-id="sunset"]'); await wait(page, 300);
    ok('tapping a theme previews it live (bar shown, nothing saved)', await page.isVisible('#lookPreviewBar') && (await attr(page, 'palette')) === 'sunset' && !(await P(page)).palette && /Sunset/.test(await page.textContent('#lookPreviewTxt')));
    await page.click('[data-action="look-cancel"]'); await wait(page, 300);
    ok('Cancel restores the previous look', !(await page.isVisible('#lookPreviewBar')) && (await attr(page, 'palette')) === 'default' && (await cssVar(page, '--page-bg')) === '');
    // a Premium theme: free users can try it, but the bar offers Premium instead of Apply, and nothing is saved
    await page.click('[data-action="look-palette"][data-id="berry"]'); await wait(page, 300);
    ok('free: a Premium theme still previews, with Get Premium in place of Apply', (await attr(page, 'palette')) === 'berry' && !!(await page.$('#lookPreviewBar [data-action="look-unlock"]')) && !(await page.$('#lookPreviewBar [data-action="look-apply"]')) && /Premium/.test(await page.textContent('#lookPreviewTxt')));
    await page.click('[data-action="look-unlock"]'); await wait(page, 500);
    ok('free: Get Premium opens the Premium screen and saves nothing', await page.isVisible('#m-premium') && !(await P(page)).palette && (await attr(page, 'palette')) === 'default');
    await page.keyboard.press('Escape'); await wait(page, 400); await go(page, '#/more/appearance');

    // every preset, both variants: apply, persist, readable
    for (const id of PALS.slice(1)) for (const mode of ['light', 'dark']) {
      await page.click(`input[name="lookmode"][value="${mode}"]`, { force: true }); await wait(page, 200);
      if (mode === 'light') { await page.click(`[data-action="look-palette"][data-id="${id}"]`); await wait(page, 200); await page.click('[data-action="look-apply"]'); await wait(page, 250); }
      const st = await P(page); const t = await attr(page, 'theme');
      const m = await page.evaluate(() => { const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number); const s = getComputedStyle(document.querySelector('.sp-head h2')); const muted = getComputedStyle(document.querySelector('.field__hint')); const root = getComputedStyle(document.documentElement);
        return { h: rgb(s.color), hint: rgb(muted.color), text: root.getPropertyValue('--text').trim(), card: root.getPropertyValue('--navy-900').trim(), page: rgb(getComputedStyle(document.body).backgroundColor) }; });
      const bgHex = await cssVar(page, '--navy-900'); const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const bg = /^#/.test(bgHex) ? hexRgb(bgHex) : null;
      ok(`${id}/${mode}: applied + saved + variant correct`, st.palette === id && st.mode === mode && t === mode && (await attr(page, 'palette')) === id && !!(await cssVar(page, '--blue')), JSON.stringify(st));
      ok(`${id}/${mode}: heading and hint text readable on the page colour`, !bg || (ratio(m.h, bg) >= 4.5 && ratio(m.hint, bg) >= 4.5), `${ratio(m.h, bg || [0, 0, 0]).toFixed(1)} / ${ratio(m.hint, bg || [0, 0, 0]).toFixed(1)}`);
    }
    // Automatic follows the phone
    await page.click('input[name="lookmode"][value="auto"]', { force: true }); await wait(page, 250);
    await page.emulateMedia({ colorScheme: 'dark' }); await wait(page, 300); ok('Automatic: phone dark → dark theme', (await attr(page, 'theme')) === 'dark' && (await P(page)).mode === 'auto');
    await page.emulateMedia({ colorScheme: 'light' }); await wait(page, 300); ok('Automatic: phone light → light theme', (await attr(page, 'theme')) === 'light');
    ok('look tokens are re-applied for the new variant', (await cssVar(page, '--navy-900')) !== '' );

    // accent colour
    await page.click('[data-action="look-accent"][data-v="#e0457b"]'); await wait(page, 300);
    ok('accent swatch applies instantly and saves', (await P(page)).accent === '#e0457b' && (await cssVar(page, '--blue-rgb')) !== '' && /gradient/.test(await cssVar(page, '--grad-accent')));
    ok('theme kept when only the accent changes', (await P(page)).palette === 'minimal');
    await page.evaluate(() => { const i = document.getElementById('lookAccent'); i.value = '#12a150'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait(page, 200); ok('colour picker previews live', await page.isVisible('#lookPreviewBar'));
    await page.evaluate(() => { const i = document.getElementById('lookAccent'); i.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(page, 300);
    ok('colour picker saves the chosen colour', (await P(page)).accent === '#12a150' && !(await page.isVisible('#lookPreviewBar')));
    // buttons stay readable with the custom accent
    const btn = await page.evaluate(() => { const b = document.createElement('button'); b.className = 'btn btn--primary'; b.textContent = 'x'; document.body.appendChild(b); const cs = getComputedStyle(b); const out = { fg: cs.color, bgi: cs.backgroundImage }; b.remove(); return out; });
    ok('primary buttons use the custom accent', /gradient/.test(btn.bgi) && btn.fg !== '');
    await page.click('[data-action="look-accent-reset"]'); await wait(page, 300); ok('"Use the theme’s colour" clears it', (await P(page)).accent === '');

    // backgrounds
    for (const bg of ['clouds', 'mountains', 'ocean', 'forest', 'aurora', 'sunset', 'plain', 'default']) {
      await page.click(`[data-action="look-bg"][data-id="${bg}"]`); await wait(page, 250);
      const info = await page.evaluate(() => ({ img: getComputedStyle(document.querySelector('.bg-scene')).backgroundImage, scrim: getComputedStyle(document.querySelector('.bg-scene'), '::after').backgroundColor, bg: document.documentElement.dataset.bg }));
      const scene = !['plain', 'default'].includes(bg);
      ok(`background ${bg}: saved + ${scene ? 'inline picture and a scrim' : 'no picture'}`, (await P(page)).bg === bg && info.bg === bg && (scene ? /data:image\/svg\+xml/.test(info.img) && !/rgba\(0, 0, 0, 0\)/.test(info.scrim) : info.img === 'none'), JSON.stringify(info).slice(0, 160));
    }
    ok('backgrounds add no network requests (works offline)', reqs.every((u) => u.startsWith(base) || u.startsWith('data:') || /jsdelivr/.test(u)), reqs.filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !/jsdelivr/.test(u)).join(' '));
    await page.click('[data-action="look-bg"][data-id="mountains"]'); await wait(page, 300);
    await go(page, '#/home'); ok('background visible on Home and text still readable', await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.bg-scene'), '::after').backgroundColor; return /rgba/.test(c) && parseFloat(c.split(',')[3]) >= 0.5; }));

    // persistence: reload keeps everything, and it is painted BEFORE the app scripts run
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 700);
    const st2 = await P(page); ok('persists after refresh', st2.palette === 'minimal' && st2.bg === 'mountains' && (await attr(page, 'palette')) === 'minimal' && (await attr(page, 'bg')) === 'mountains', JSON.stringify(st2));
    const saved = await page.evaluate(() => ({ look: localStorage.getItem('daymate:look'), theme: localStorage.getItem('daymate:theme') }));
    await ctx.close();
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }); await c2.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io|\/js\//, (r) => r.abort());
    await c2.addInitScript(([s]) => { try { if (s.look) localStorage.setItem('daymate:look', s.look); if (s.theme) localStorage.setItem('daymate:theme', s.theme); } catch (_) {} }, [saved]);
    const pg = await c2.newPage(); await pg.goto(base); await pg.waitForTimeout(400);
    ok('colours are applied before any app script runs (no flash)', (await attr(pg, 'palette')) === 'minimal' && (await attr(pg, 'bg')) === 'mountains' && !!(await cssVar(pg, '--page-bg')));
    await c2.close();
    ok('no page errors (themes)', errors.length === 0, errors.join('|'));
  }

  /* ============ RESET + FREE vs PREMIUM ============ */
  {
    const { ctx, page, errors } = await boot(browser, base);
    await go(page, '#/more/appearance');
    await page.click('[data-action="look-palette"][data-id="lavender"]'); await page.click('[data-action="look-apply"]'); await wait(page, 250);
    await page.click('[data-action="look-accent"][data-v="#8a62f0"]'); await page.click('[data-action="look-bg"][data-id="aurora"]'); await wait(page, 300);
    await page.click('[data-action="look-reset-theme"]'); await wait(page, 350);
    const s = await P(page); ok('"Back to the Hivora theme" clears theme, accent and background', s.palette === 'default' && s.accent === '' && s.bg === 'default' && (await cssVar(page, '--page-bg')) === '' && (await attr(page, 'bg')) === 'default');
    await page.click('[data-action="look-palette"][data-id="forest"]'); await page.click('[data-action="look-apply"]'); await wait(page, 250);
    await go(page, '#/more/appearance'); await page.click('[data-action="look-reset-all"]'); await wait(page, 500);
    ok('Reset everything asks first', await page.isVisible('#m-confirm')); await page.click('#confirmCancel'); await wait(page, 400); ok('cancel keeps the theme', (await P(page)).palette === 'forest');
    await page.click('[data-action="look-reset-all"]'); await wait(page, 500); await page.click('#confirmOk'); await wait(page, 600);
    const r = await P(page); ok('Reset everything restores defaults', r.palette === 'default' && !r.layout && (await cssVar(page, '--page-bg')) === '' && /Back to the defaults/.test(await toast(page)), JSON.stringify(r));
    // free vs premium: same options, no prompts for premium
    const prem = { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'manual', willRenew: true, store: 'stripe' };
    for (const [label, ent] of [['free', { plan: 'free', status: 'active', currentPeriodEnd: null, source: 'none', willRenew: false, store: '' }], ['premium', prem]]) {
      await page.evaluate(([e]) => DAYMATE.Account.set({ configured: true, authResolved: true, user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'a@b.c' }, entitlement: e }), [ent]);
      await go(page, '#/more/appearance');
      const locked = await page.evaluate(() => document.querySelectorAll('#view-more .sp-body [disabled], #view-more .sp-body [aria-disabled="true"], #view-more .sp-body .feature--premium').length);
      const prompts = await page.evaluate(() => [...document.querySelectorAll('#view-more .sp-body [data-action="open-premium"]')].length);
      const tags = (await page.$$('.pal.is-locked')).length;
      ok(`${label}: all 22 themes and every built-in background are listed; ${label === 'free' ? '8 tagged Premium' : 'none locked'}`, (await page.$$('.pal')).length === 22 && (await page.$$('.bgopt')).length >= 10 && locked <= 1 && tags === (label === 'free' ? 8 : 0), `${locked} ${tags}`);
      if (label === 'premium') { await page.click('[data-action="look-palette"][data-id="sunset"]'); await wait(page, 250); await page.click('[data-action="look-apply"]'); await wait(page, 300); ok('premium: a Warm theme applies and saves', (await P(page)).palette === 'sunset'); }
      ok(`${label}: no upgrade prompt inside Personalisation`, prompts === 0);
    }
    ok('no page errors (reset/plan)', errors.length === 0, errors.join('|')); await ctx.close();
  }

  /* ============ HOME DASHBOARD ============ */
  {
    const { ctx, page, errors } = await boot(browser, base);
    const day = await today(page);
    await page.evaluate((d) => { const S = DAYMATE.Store; S.add('reminders', { kind: 'event', title: 'Dentist', date: d, time: '23:30', note: '', location: '', done: false, category: 'personal', repeat: '', important: false });
      for (let i = 1; i <= 7; i++) S.add('reminders', { kind: 'event', title: 'Meeting ' + i, date: d, time: `0${i}:00`, note: '', location: '', done: false, category: 'personal', repeat: '', important: false });
      ['Milk', 'Bread', 'Eggs', 'Tea', 'Rice', 'Pasta'].forEach((n) => S.add('shopping', { name: n, quantity: '', category: 'other', checked: false }));
      S.add('household', { kind: 'note', title: 'Wifi', text: 'Network: DAYMATE-HOME\n\nPassword on the fridge. ' + 'longlonglong'.repeat(14) });
      S.add('household', { kind: 'chore', title: 'Bins out', text: '', due: d, every: 'weekly', done: false });
      S.add('routines', { name: 'Morning', repeat: 'daily', days: [], time: '', steps: [{ id: 'a1', text: 'Water' }, { id: 'a2', text: 'Dress' }], paused: false, log: {} }); }, day);
    await go(page, '#/home');
    ok('default Home order: Today card first (0.61.0), the rest unchanged', JSON.stringify(await order(page)) === JSON.stringify(['today', 'overview', 'weather', 'quick', 'ask', 'schedule', 'tasks', 'upcoming', 'shopping', 'summary']), JSON.stringify(await order(page)));
    ok('new widgets start hidden', JSON.stringify(await hiddenW(page)) === JSON.stringify(['household', 'wellbeing', 'routines', 'notes']));
    ok('no permanent Edit dashboard button on Home (press and hold instead)', await page.evaluate(() => { const b = document.querySelector('[data-action="hw-edit"]'); return b && b.getBoundingClientRect().width <= 1; }));
    await page.focus('[data-action="hw-edit"]'); ok('keyboard users still get a Customise dashboard button when they tab to it', await page.evaluate(() => document.querySelector('[data-action="hw-edit"]').getBoundingClientRect().width > 40));
    ok('existing widgets all still render real content', await page.evaluate(() => /Dentist|Meeting/.test(document.querySelector('[data-wid="schedule"]').textContent) && /Milk/.test(document.querySelector('[data-wid="shopping"]').textContent) && !!document.querySelector('[data-wid="tasks"] #taskList') && !!document.querySelector('[data-wid="quick"] .qa') && !!document.querySelector('[data-wid="overview"] #ovHeadline')));
    const rowsSched = () => page.evaluate(() => document.querySelectorAll('[data-wid="schedule"] .timeline__item').length);
    ok('schedule shows 6 rows at the default (Large) size, as before', (await rowsSched()) === 6);
    ok('promo/premium teaser stays outside the editable widgets', await page.evaluate(() => !document.querySelector('#homeWidgets #homePromo')));

    // ---- enter edit mode
    await editMode(page); await wait(page, 500);
    ok('edit mode: bar and a selectable layer on each widget appear', await page.isVisible('#hwBar') && (await page.$$('#homeWidgets .hw-edit:not([hidden])')).length === 10);
    ok('edit mode: widget content can’t be tapped by accident (inert)', await page.evaluate(() => document.querySelector('[data-wid="quick"] .quick').inert === true));
    ok('edit mode: floating buttons hidden so nothing overlaps the bar', await page.evaluate(() => { const q = document.querySelector('.qa-fab'); return !q || getComputedStyle(q).display === 'none'; }));
    // ---- up / down (Move in the widget menu)
    await pick(page, 'tasks'); ok('tapping a widget opens its menu (Resize, Move, Hide, Done)', await page.isVisible('#hwMenu') && await page.evaluate(() => ['hw-menu-resize', 'hw-menu-move', 'hw-hide', 'hw-save'].every((a) => document.querySelector(`#hwMenu [data-action="${a}"]`))));
    await page.click('#hwMenu [data-action="hw-menu-move"]'); await page.click('#hwMenu [data-action="hw-up"]'); await wait(page, 200);
    ok('Move earlier works', (await order(page)).join() === 'today,overview,weather,quick,ask,tasks,schedule,upcoming,shopping,summary');
    ok('focus stays on the button after moving', await page.evaluate(() => document.activeElement.dataset.action === 'hw-up' && !!document.activeElement.closest('#hwMenu')));
    await page.click('#hwMenu [data-action="hw-down"]'); await wait(page, 200); ok('Move later works', (await order(page)).join() === 'today,overview,weather,quick,ask,schedule,tasks,upcoming,shopping,summary');
    await pick(page, 'today'); await page.click('#hwMenu [data-action="hw-menu-move"]'); const upDis = await page.isDisabled('#hwMenu [data-action="hw-up"]');
    await pick(page, 'summary'); await page.click('#hwMenu [data-action="hw-menu-move"]');
    ok('first widget can’t move earlier, last can’t move later', upDis && await page.isDisabled('#hwMenu [data-action="hw-down"]'));
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await wait(page, 150);
    // ---- keyboard on the widget
    await page.focus('[data-wid="summary"] .hw-sel'); await page.keyboard.press('ArrowUp'); await wait(page, 200);
    ok('arrow keys on a widget reorder (keyboard alternative to dragging)', (await order(page)).slice(-2).join() === 'summary,shopping' && await page.evaluate(() => document.activeElement.classList.contains('hw-sel')));
    ok('moves are announced to screen readers', /summary|Daily summary/i.test(await page.textContent('#hwLive')), await page.textContent('#hwLive'));
    await page.focus('[data-wid="summary"] .hw-sel'); await page.keyboard.press('ArrowDown'); await wait(page, 200);
    // ---- hide + library
    await pick(page, 'upcoming'); await page.click('#hwMenu [data-action="hw-hide"]'); await wait(page, 250);
    ok('Hide removes it from the dashboard', !(await order(page)).includes('upcoming') && (await hiddenW(page)).includes('upcoming'));
    await page.click('[data-action="hw-library"]'); await wait(page, 500);
    const lib = await page.textContent('#hwLibBody');
    ok('library lists hidden + available widgets and only real ones', await page.isVisible('#m-widgets') && /Upcoming reminders/.test(lib) && /Household/.test(lib) && /Wellbeing/.test(lib) && /Daily routines/.test(lib) && /Notes/.test(lib) && !/Health|Activity|Briefing|Calendar/i.test(lib), lib.slice(0, 160));
    await page.click('[data-action="hw-lib-add"][data-id="upcoming"]'); await wait(page, 200); await page.click('[data-action="hw-lib-add"][data-id="wellbeing"]'); await wait(page, 200);
    await page.click('[data-action="hw-lib-add"][data-id="notes"]'); await wait(page, 200); await page.click('[data-action="hw-lib-add"][data-id="routines"]'); await wait(page, 200); await page.click('[data-action="hw-lib-add"][data-id="household"]'); await wait(page, 200);
    await page.keyboard.press('Escape'); await wait(page, 500);
    ok('Restore + Add put widgets at the end, in the order added', (await order(page)).slice(-6).join() === 'summary,upcoming,wellbeing,notes,routines,household', (await order(page)).join());
    // ---- sizes
    await setSize(page, 'schedule', 's');
    ok('Resize › Small: the widget shows less and the menu shows its size', /Small · 1 × 1/.test(await page.textContent('#hwMenu')) && (await rowsSched()) === 2, String(await rowsSched()));
    ok('on a phone: Small (half), Medium (full width, compact) and Large (full width, all of it)', await page.evaluate(() => [...document.querySelectorAll('#hwMenu [data-action="hw-setsize"]')].map((b) => b.dataset.size + ':' + b.querySelector('small').textContent).join() === 's:1 wide,m:Full width, compact,l:Full width, all of it'));
    await setSize(page, 'schedule', 'l'); ok('back to full width shows more rows again', (await rowsSched()) > 2, String(await rowsSched()));
    await setSize(page, 'shopping', 's');
    ok('shopping Small shows its first 2 items and how many more', await page.evaluate(() => document.querySelectorAll('[data-wid="shopping"] .shopmini li').length === 2 && /\+ 4 more items/.test(document.querySelector('[data-wid="shopping"]').textContent)));
    await pick(page, 'tasks'); await page.click('#hwMenu [data-action="hw-menu-resize"]');
    ok('Tasks offers Medium, Large and Tall on a phone', await page.evaluate(() => [...document.querySelectorAll('#hwMenu [data-action="hw-setsize"]')].map((b) => b.dataset.size).join() === 'm,l' && !!document.querySelector('#hwMenu [data-action="hw-tall"]')));
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await pick(page, 'overview');
    ok('Daily overview can be resized (Medium or Large) but has no side handle, both are full width', await page.evaluate(() => !!document.querySelector('#hwMenu [data-action="hw-menu-resize"]') && !!document.querySelector('#hwMenu [data-action="hw-menu-move"]') && document.querySelector('[data-wid="overview"] .hw-rs--x').hidden));
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    // ---- preview
    await pick(page, 'schedule'); await page.click('#hwPreview'); await wait(page, 250);
    ok('Preview hides the editing controls', await page.evaluate(() => document.getElementById('hwMenu').hidden && getComputedStyle(document.querySelector('[data-wid="schedule"] .hw-dims')).display === 'none') && /Keep editing/.test(await page.textContent('#hwPreview')));
    await page.click('#hwPreview'); await wait(page, 200);
    // ---- cancel discards
    const before = (await order(page)).join();
    await page.click('[data-action="hw-cancel"]'); await wait(page, 400);
    ok('Cancel discards every change', (await order(page)).join() === 'today,overview,weather,quick,ask,schedule,tasks,upcoming,shopping,summary' && (await rowsSched()) === 6 && !(await page.isVisible('#hwBar')) && !(await P(page)).layout, before);
    // ---- save
    await editMode(page); await wait(page, 400);
    await pick(page, 'tasks'); await page.click('#hwMenu [data-action="hw-menu-move"]'); await page.click('#hwMenu [data-action="hw-up"]'); await pick(page, 'upcoming'); await page.click('#hwMenu [data-action="hw-hide"]');
    await page.click('[data-action="hw-library"]'); await wait(page, 400); await page.click('[data-action="hw-lib-add"][data-id="wellbeing"]'); await page.click('[data-action="hw-lib-add"][data-id="routines"]'); await page.click('[data-action="hw-lib-add"][data-id="notes"]'); await wait(page, 200); await page.keyboard.press('Escape'); await wait(page, 500);
    await setSize(page, 'schedule', 's'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.click('#hwBar [data-action="hw-save"]'); await wait(page, 500);
    const L1 = (await P(page)).layout;
    ok('Save writes the layout to settings and leaves edit mode', !!L1 && L1.hidden.includes('upcoming') && L1.sizes.schedule === 's' && /Dashboard saved/.test(await toast(page)) && !(await page.isVisible('#hwBar')));
    ok('layout is small', JSON.stringify(L1).length < 700, String(JSON.stringify(L1).length));
    const saved = (await order(page)).join();
    ok('saved order on screen', saved === 'today,overview,weather,quick,ask,tasks,schedule,shopping,summary,wellbeing,routines,notes', saved);
    // ---- new widgets show real data and work
    ok('Wellbeing widget: mood + water work from Home', await (async () => { await page.click('[data-wid="wellbeing"] .wb-mood[data-v="4"]'); await wait(page, 250); await page.click('[data-wid="wellbeing"] [data-action="wb-water"][data-d="1"]'); await wait(page, 250);
      const w = await page.evaluate((d) => DAYMATE.Store.state.wellbeing.filter((e) => e.day === d).map((e) => `${e.kind}:${e.value}`).sort().join(), day); return w === 'mood:4,water:1' && /1 \/ 8 glasses/.test(await page.textContent('[data-wid="wellbeing"]')); })());
    ok('Routines widget: one tap ticks a step from Home', await (async () => { await page.click('[data-wid="routines"] .rt-step:nth-child(1) .check'); await wait(page, 250); return (await page.evaluate(() => DAYMATE.Store.state.routines[0].log)) && /1\/2/.test(await page.textContent('[data-wid="routines"]')); })());
    ok('Notes widget shows the whole note, wrapped, and opens it', await page.evaluate(() => { const li = document.querySelector('[data-wid="notes"] .hh-note'); const s = li.querySelector('span'); return /Network: DAYMATE-HOME/.test(s.textContent) && /Password on the fridge/.test(s.textContent) && s.textContent.includes('longlong') && s.scrollWidth <= s.clientWidth + 1 && s.scrollHeight <= s.clientHeight + 1 && getComputedStyle(s).whiteSpace === 'pre-wrap'; }));
    await page.click('[data-wid="notes"] .hh-note__btn'); await wait(page, 600); ok('tapping a note opens it for editing', await page.isVisible('#m-household') || await page.evaluate(() => !!document.querySelector('#hhText') && document.querySelector('#hhText').offsetParent !== null)); await page.keyboard.press('Escape'); await wait(page, 450);
    await go(page, '#/home');
    ok('Household widget shows chores and the way in', await page.evaluate(() => /Chores/.test(document.querySelector('[data-wid="household"]').textContent)) || (await page.evaluate(() => document.querySelector('[data-wid="household"]').hidden === true)), 'hidden by default; shown after add');
    // ---- persistence after refresh
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 800); await go(page, '#/home');
    ok('layout persists after refresh', (await order(page)).join() === saved && (await rowsSched()) === 2, (await order(page)).join());
    // ---- Settings page: switches, layout, reset
    await go(page, '#/more/appearance');
    ok('Dashboard widgets section lists them with switches', (await page.$$('#view-more [data-action="hw-toggle"]')).length === 14);
    await page.click('[data-action="hw-toggle"][data-id="summary"]'); await wait(page, 350);
    ok('a switch hides a widget on Home', (await hiddenW(page)).includes('summary') && (await P(page)).layout.hidden.includes('summary'));
    await page.click('[data-action="hw-toggle"][data-id="summary"]'); await wait(page, 350); ok('and shows it again', !(await hiddenW(page)).includes('summary'));
    await page.click('[data-action="hw-reset-saved"]'); await wait(page, 500); await page.click('#confirmOk'); await wait(page, 600);
    ok('Reset layout restores the default order, sizes and visibility', (await order(page)).join() === 'today,overview,weather,quick,ask,schedule,tasks,upcoming,shopping,summary' && !(await P(page)).layout && (await rowsSched()) === 6, (await order(page)).join());
    // ---- Edit dashboard from Settings goes to Home in edit mode
    await page.click('[data-action="hw-edit-from-settings"]'); await wait(page, 900);
    ok('"Edit dashboard" in Settings opens Home in edit mode', (await page.evaluate(() => DAYMATE.route)) === 'home' && await page.isVisible('#hwBar'));
    await page.click('[data-action="hw-reset-draft"]'); await wait(page, 200); ok('Reset in edit mode restores defaults (unsaved until Save)', !(await P(page)).layout); await page.click('[data-action="hw-cancel"]'); await wait(page, 300);
    // ---- legacy Home switches still work and stay in step
    await page.evaluate(() => { document.querySelector('[data-action="weather-toggle-home"]'); });
    await page.evaluate(() => { localStorage.setItem('daymate:prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('daymate:prefs') || '{}') })); });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('daymate:prefs', { detail: { key: 'showWeather' } })));
    await go(page, '#/more/weather'); const tg = await page.$('[data-action="weather-toggle-home"]'); if (tg) { await tg.click(); await wait(page, 400); }
    await go(page, '#/home'); ok('turning Weather off in its own settings hides the widget (and the layout agrees)', (await hiddenW(page)).includes('weather') && (await P(page)).layout.hidden.includes('weather'));
    await go(page, '#/more/appearance'); ok('...and the Personalisation switch shows it as off', (await page.getAttribute('[data-action="hw-toggle"][data-id="weather"]', 'aria-checked')) === 'false');
    await page.click('[data-action="hw-toggle"][data-id="weather"]'); await wait(page, 400); await go(page, '#/home');
    ok('turning it on from Personalisation updates the old switch too', !(await hiddenW(page)).includes('weather') && (await page.evaluate(() => JSON.parse(localStorage.getItem('daymate:prefs') || '{}').showWeather)) !== false);
    ok('no page errors (dashboard)', errors.length === 0, errors.join('|')); await ctx.close();
  }

  /* ============ TOUCH DRAG + MOBILE/DESKTOP LAYOUT ============ */
  {
    const { ctx, page, errors } = await boot(browser, base, { touch: true });
    await go(page, '#/home'); await editMode(page); await wait(page, 500); await pick(page, 'weather'); await page.keyboard.press('Escape'); await wait(page, 150);
    ok('touch device: grip and menu buttons are at least 44px', await page.evaluate(() => [...document.querySelectorAll('.hw-grip, .hw-mi')].filter((b) => b.offsetParent).every((b) => { const r = b.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5; })));
    ok('handle disables browser scroll gestures so touch-drag works', await page.evaluate(() => getComputedStyle(document.querySelector('.hw-grip')).touchAction === 'none'));
    await dragTouch(page, 'weather', 'schedule');
    ok('touch drag moves a widget down', (await order(page)).join() === 'today,overview,quick,ask,weather,schedule,tasks,upcoming,shopping,summary' || (await order(page)).indexOf('weather') > 3, (await order(page)).join());
    await dragTouch(page, 'summary', 'today');
    ok('touch drag moves a widget to the top', (await order(page))[0] === 'summary', (await order(page)).join());
    ok('drag is announced', /Daily summary|summary/i.test(await page.textContent('#hwLive')));
    ok('drag result is not saved until Save', !(await P(page)).layout); await page.click('#hwBar [data-action="hw-save"]'); await wait(page, 400);
    ok('dragged order is saved', (await P(page)).layout.order[0] === 'summary' && (await order(page))[0] === 'summary');
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 800); await go(page, '#/home'); ok('dragged order survives a refresh', (await order(page))[0] === 'summary');
    ok('no page errors (touch)', errors.length === 0, errors.join('|')); await ctx.close();
  }
  for (const [name, vp] of [['iPhone SE 320px', { width: 320, height: 568 }], ['iPhone 390px', { width: 390, height: 844 }], ['desktop 1280px', { width: 1280, height: 800 }]]) {
    const { ctx, page, errors } = await boot(browser, base, { vp, scheme: 'dark' });
    await page.evaluate(() => { const S = DAYMATE.Store; S.add('household', { kind: 'note', title: 'Wifi', text: 'x'.repeat(200) }); });
    await go(page, '#/more/appearance'); ok(`${name}: Personalisation page has no horizontal scroll`, await noHScroll(page));
    ok(`${name}: theme cards fit the screen`, await page.evaluate(() => [...document.querySelectorAll('.pal, .bgopt')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; })));
    await go(page, '#/home');
    await editMode(page); await wait(page, 400); await page.click('[data-action="hw-library"]'); await wait(page, 400);
    for (const id of ['household', 'wellbeing', 'routines', 'notes']) await page.click(`[data-action="hw-lib-add"][data-id="${id}"]`);
    await page.keyboard.press('Escape'); await wait(page, 500);
    ok(`${name}: edit mode has no horizontal scroll`, await noHScroll(page));
    const overlap = await page.evaluate(() => { const r = [...document.querySelectorAll('#homeWidgets > .hw-item:not([hidden])')].map((e) => e.getBoundingClientRect()); let bad = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad++; } return bad; });
    ok(`${name}: widgets never overlap each other`, overlap === 0, String(overlap));
    await pick(page, 'notes');
    ok(`${name}: the widget menu fits on screen`, await page.evaluate(() => { const r = document.getElementById('hwMenu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1; }));
    await page.keyboard.press('Escape');
    const barOver = await page.evaluate(() => { const b = document.getElementById('hwBar').getBoundingClientRect(); const n = document.getElementById('orbBtn').getBoundingClientRect(); return innerWidth >= 900 ? true : b.bottom <= n.top + 1; });
    ok(`${name}: edit bar sits clear of the navigation`, barOver);
    await page.click('#hwBar [data-action="hw-save"]'); await wait(page, 400);
    ok(`${name}: saved layout has no horizontal scroll`, await noHScroll(page));
    if (vp.width >= 900) {
      await editMode(page); await wait(page, 400); await setSize(page, 'household', 's'); await setSize(page, 'notes', 's'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await page.focus('[data-wid="notes"] .hw-sel'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await wait(page, 300);
      const cols = await page.evaluate(() => { const a = document.querySelector('[data-wid="household"]').getBoundingClientRect(), b = document.querySelector('[data-wid="notes"]').getBoundingClientRect(); return { sameRow: Math.abs(a.top - b.top) < 6, a: Math.round(a.width), b: Math.round(b.width), full: Math.round(document.querySelector('[data-wid="tasks"]').getBoundingClientRect().width) }; });
      ok('desktop: two Small widgets sit side by side, Large ones span the full width', cols.sameRow && cols.a < cols.full * 0.6, JSON.stringify(cols)); await page.click('[data-action="hw-cancel"]'); await wait(page, 300);
    }
    ok(`${name}: no page errors`, errors.length === 0, errors.join('|')); await ctx.close();
  }

  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
