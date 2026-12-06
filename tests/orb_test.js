/* The Orb: phone navigation. Run: node tests/orb_test.js */
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
const results = []; const ok = (n, c, d) => results.push([n, !!c, d]);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const logic = await import(path.join(ROOT, 'js/orb.js'));
  const pos = logic.arcPositions(7, 120);
  ok('arc: 7 positions, left to right, all above the button', pos.length === 7 && pos.every((p, i) => p.y > 0 && (i === 0 || p.x > pos[i - 1].x)), JSON.stringify(pos));
  ok('arc: middle item is straight up', pos[3].x === 0 && pos[3].y === 120);
  ok('arc: radius shrinks for narrow screens but stays 96-136', logic.arcRadius(320) < logic.arcRadius(430) && logic.arcRadius(320) >= 96 && logic.arcRadius(900) === 136);
  ok('arc: outer items stay inside a 320px screen', (() => { const r = logic.arcRadius(320); return logic.arcPositions(7, r).every((p) => Math.abs(p.x) + 27 <= 160); })());
  ok('menu: Add is the centre item', logic.ORB_ITEMS[3].id === 'add' && logic.ORB_ITEMS.length === 7);
  ok('routes map to items', logic.itemForRoute('money') === 'money' && logic.itemForRoute('memory') === 'more' && logic.itemForRoute('account') === 'more' && logic.itemForRoute('home') === 'home');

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
  { const { ctx, page, errors } = await boot({ width: 390, height: 800 });
    const st = () => page.evaluate(() => ({ exp: document.getElementById('orbBtn').getAttribute('aria-expanded'), open: document.getElementById('orb').classList.contains('is-open'), inert: document.getElementById('orbMenu').inert }));
    let s = await st(); ok('closed at start: aria-expanded false, menu inert', s.exp === 'false' && !s.open && s.inert);
    await page.click('#orbBtn'); await page.waitForTimeout(500); s = await st();
    ok('tap opens: aria-expanded true, menu usable', s.exp === 'true' && s.open && !s.inert);
    ok('focus moves into the menu', await page.evaluate(() => !!document.activeElement.closest('#orbMenu')));
    await page.keyboard.press('ArrowRight'); ok('arrow keys move between items', await page.evaluate(() => !!document.activeElement.closest('#orbMenu')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400); s = await st();
    ok('Escape closes and focus returns to the Orb', !s.open && s.exp === 'false' && await page.evaluate(() => document.activeElement.id === 'orbBtn'));
    await page.click('#orbBtn'); await page.waitForTimeout(500); await page.mouse.click(195, 120); await page.waitForTimeout(400);
    ok('tapping outside closes it', !(await st()).open);
    for (const [id, hash] of [['planner', '#/planner'], ['money', '#/money'], ['household', '#/household'], ['wellbeing', '#/wellbeing'], ['more', '#/more'], ['home', '#/home']]) {
      await page.click('#orbBtn'); await page.waitForTimeout(500); await page.click(`#orbMenu [data-orb="${id}"]`); await page.waitForTimeout(450);
      ok(`${id}: goes there and the menu closes`, (await page.evaluate(() => location.hash)).startsWith(hash) && !(await st()).open, await page.evaluate(() => location.hash));
      ok(`${id}: Orb shows the page you are on`, await page.evaluate((i) => document.getElementById('orbBtn').getAttribute('aria-label').includes({ more: 'Settings' }[i] || (i[0].toUpperCase() + i.slice(1))), id));
    }
    await page.click('#orbBtn'); await page.waitForTimeout(500);
    ok('current page is marked in the menu', await page.evaluate(() => document.querySelector('#orbMenu [aria-current="page"]').dataset.orb === 'home'));
    await page.click('#orbQuickAdd'); await page.waitForTimeout(600);
    ok('Add opens Quick Add and closes the menu', await page.isVisible('#m-quickadd') && !(await st()).open);
    await page.keyboard.press('Escape'); await page.waitForTimeout(600);
    ok('after the sheet closes, focus is back on the Orb', await page.evaluate(() => document.activeElement.id === 'orbBtn'));
    await page.click('#orbBtn'); await page.waitForTimeout(400); await page.evaluate(() => { location.hash = '#/planner'; }); await page.waitForTimeout(400);
    ok('changing page by link closes the menu', !(await st()).open);
    ok('body scroll not stuck after closing', await page.evaluate(() => !document.body.classList.contains('orb-open')));
    ok('no page errors', errors.length === 0, errors.join('|')); await ctx.close(); }
  { const { ctx, page } = await boot({ width: 390, height: 800 }, { reducedMotion: 'reduce' });
    ok('reduced motion: Orb glow does not animate', await page.evaluate(() => getComputedStyle(document.querySelector('.orb__glow')).animationName === 'none')); await ctx.close(); }
  { const { ctx, page } = await boot({ width: 1280, height: 800 });
    ok('desktop: no Orb, sidebar nav with Money, floating + stays', await page.evaluate(() => getComputedStyle(document.getElementById('orb')).display === 'none' && getComputedStyle(document.getElementById('nav')).display !== 'none' && !!document.querySelector('.nav__item[data-route="money"]') && getComputedStyle(document.getElementById('qaFab')).display !== 'none'));
    await page.click('.nav__item[data-route="money"]'); await page.waitForTimeout(400);
    ok('desktop: Money lights up in the sidebar', (await page.getAttribute('.nav__item[data-route="money"]', 'aria-current')) === 'page'); await ctx.close(); }
  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
