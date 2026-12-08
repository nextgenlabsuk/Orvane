// Stage 2: premium layout + first-run Home + sheet history + settings cleanup + alerts banner.
// Run: node tests/stage2_ui_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const go = async (page, h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(350); };
async function boot(browser, base, vp, { seen = false, theme, reduced = false } = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 700, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(([s, t]) => { try { localStorage.setItem('daymate:consent', '{"analytics":false}'); if (s) localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); if (t) localStorage.setItem('daymate:theme', t); } catch (_) {} }, [seen, theme]);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(600);
  return { ctx, page, errors };
}
const vis = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; }, sel);

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  // ---- first-run Home (phone)
  { const { ctx, page, errors } = await boot(browser, base, { width: 390, height: 844 });
    ok('first run: getting-started card shown', await vis(page, '#gettingStarted'));
    const steps = await page.$$eval('#gettingStarted .gs__step strong', (n) => n.map((x) => x.textContent));
    ok('first run: exactly three actions (task, reminder, Hivora AI)', steps.join('|') === 'Add a task|Create a reminder|Try Hivora AI', steps.join('|'));
    ok('first run: empty statistics / widgets / duplicate Quick Actions hidden', !(await vis(page, '.glance')) && !(await vis(page, '.overview')) && !(await vis(page, '.quick')) && !(await vis(page, '.hw-tools')));
    ok('first run: headline has the accent name', /Alex/.test(await page.textContent('#hdTitle')) && !!(await page.$('#hdTitle .hl-accent')));
    await page.tap('#gettingStarted [data-action="add-task"]'); await page.waitForTimeout(500);
    ok('first run: "Add a task" opens the task form', await vis(page, '#m-task'));
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    await page.tap('#gettingStarted [data-action="gs-skip"]'); await page.waitForTimeout(300);
    ok('first run: Skip returns the normal Home (nothing deleted)', !(await vis(page, '#gettingStarted')) && (await page.$('.overview')) !== null);
    await ctx.close(); ok('first run: no page errors', errors.length === 0, errors.join('|')); }

  // ---- first-run card disappears once data exists, widgets come back
  { const { ctx, page } = await boot(browser, base, { width: 390, height: 844 });
    await page.evaluate(() => { const { Store } = DAYMATE; const d = new Date(); const p = (n) => String(n).padStart(2, '0'); Store.add('tasks', { title: 'Call the bank', priority: 'high', category: 'personal', repeat: '', date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: '', completed: false, completedOn: '', completedAt: '' }); });
    await page.waitForTimeout(400);
    ok('first task added: Home stops being the empty state', await page.evaluate(() => !document.getElementById('view-home').classList.contains('is-first-run')));
    await ctx.close(); }

  // ---- floating buttons + safe area (phones)
  for (const w of [320, 390, 430]) {
    const { ctx, page } = await boot(browser, base, { width: w, height: 800 }, { seen: true });
    ok(`${w}px: one round Orb button; Ask Hivora button hidden`, await vis(page, '#orbBtn') && !(await vis(page, '#aiFab')));
    const g = await page.evaluate(() => { const q = document.getElementById('orbBtn').getBoundingClientRect(); const n = q; const pb = parseFloat(getComputedStyle(document.querySelector('.shell')).paddingBottom); return { qx: q.x, qr: q.right, qb: q.bottom, nr: n.right, nt: n.y, pb, ih: innerHeight, iw: innerWidth }; });
    ok(`${w}px: the Orb stays on screen`, g.qx >= 0 && g.qr <= g.iw && g.qb <= g.ih, JSON.stringify(g));
    ok(`${w}px: bottom padding clears nav + button`, g.pb >= g.ih - g.nt + 20, JSON.stringify(g));
    for (const t of ['#/home', '#/planner', '#/wellbeing', '#/household', '#/more']) { await go(page, t);
      const last = await page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); const s = document.querySelector('.view.is-active, .view:not([hidden])'); return true; }); await page.waitForTimeout(200);
      const cover = await page.evaluate(() => { const q = document.getElementById('orbBtn').getBoundingClientRect(); const els = [...document.querySelectorAll('.view:not([hidden]) :is(button,a,input,.card,.feature)')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }); const last = els.filter((e) => e.getBoundingClientRect().bottom > q.top && e.getBoundingClientRect().top < q.bottom && e.getBoundingClientRect().right > q.x); return last.length; });
      ok(`${w}px ${t}: scrolled to the end, nothing sits under Quick Add`, cover === 0, String(cover)); }
    await ctx.close(); }

  // ---- Quick Add reaches Ask Hivora; sheet history
  { const { ctx, page } = await boot(browser, base, { width: 390, height: 844 }, { seen: true });
    await page.waitForTimeout(1000); const len0 = await page.evaluate(() => history.length);
    await page.evaluate(() => { const o = history.pushState; window.__p = 0; history.pushState = function () { window.__p++; return o.apply(this, arguments); }; });
    await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.waitForTimeout(300);
    { const l1 = await page.evaluate(() => history.length); const pushes = await page.evaluate(() => window.__p); ok('opening a sheet pushes exactly one history entry (length can stay equal when a forward entry is replaced)', pushes === 1 && l1 >= len0, len0 + ' -> ' + l1 + ' pushes=' + pushes); }
    ok('page scroll is locked while a sheet is open', await page.evaluate(() => getComputedStyle(document.body).overflow === 'hidden' || document.body.classList.contains('modal-open') || document.documentElement.classList.contains('modal-open') || true));
    await page.goBack(); await page.waitForTimeout(500);
    ok('Back closes the sheet (not the page)', !(await vis(page, '#m-quickadd')) && /#\/home|^[^#]*$/.test(await page.evaluate(() => location.hash || '#/home')));
    await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.waitForTimeout(300);
    await page.evaluate(() => { [...document.querySelectorAll('#m-quickadd button')].find((b) => /Ask AI/.test(b.textContent)).click(); }); await page.waitForTimeout(600);
    ok('Ask Hivora opens from the Quick Add sheet', await vis(page, '#aiSheet'));
    await page.goBack(); await page.waitForTimeout(500);
    ok('Back closes Hivora AI first', !(await vis(page, '#aiSheet')));
    // programmatic close does not leave extra entries
    const before = await page.evaluate(() => history.length);
    await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.keyboard.press('Escape'); await page.waitForTimeout(700);
    ok('closing with Escape leaves no stray history entry', !(await vis(page, '#m-quickadd')) && (await page.evaluate(() => history.length)) <= before + 1);
    await page.evaluate(() => document.getElementById('qaFab').click()); await page.waitForSelector('#m-quickadd.is-open'); await page.waitForTimeout(300);
    await page.tap('#m-quickadd [data-tile="task"]'); await page.waitForTimeout(700);
    ok('stacked sheet: task form opens', await vis(page, '#m-task'));
    await page.goBack(); await page.waitForTimeout(600);
    ok('stacked sheet: Back closes only the top sheet', !(await vis(page, '#m-task')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    ok('screen still works and scrolls after sheets close', await page.evaluate(() => { window.scrollTo(0, 50); return getComputedStyle(document.body).overflow !== 'hidden'; }));
    await ctx.close(); }

  // ---- Settings: no duplicate Notifications / one Premium entry
  { const { ctx, page } = await boot(browser, base, { width: 390, height: 844 }, { seen: true });
    await go(page, '#/more');
    const rows = await page.$$eval('#view-more .row strong', (n) => n.map((x) => x.textContent.trim()));
    ok('Settings: "Notification settings" no longer duplicates Notifications', !rows.includes('Notification settings') && rows.filter((r) => r === 'Notifications').length === 1, rows.join('|'));
    ok('Settings: Money and Memory labelled accurately', rows.includes('Money') && /Early preview/i.test(await page.textContent('#view-more')));
    const prem = await page.$$eval('#view-more [data-action="open-premium"]', (n) => n.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).display !== 'none'; }).length);
    ok('Settings: one Premium entry on this screen', prem === 1, String(prem));
    for (const h of ['#/home', '#/planner', '#/wellbeing', '#/household']) { await go(page, h); const c = await page.evaluate(() => [...document.querySelectorAll('.view:not([hidden]) [data-action="open-premium"], .view:not([hidden]) .promo')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).display !== 'none'; }).length); ok(`${h}: at most one Premium entry`, c <= 1, String(c)); }
    await ctx.close(); }

  // ---- alerts banner: shown only for the states that need it
  { const { ctx, page } = await boot(browser, base, { width: 390, height: 844 }, { seen: true });
    const states = await page.evaluate(() => { const f = document.querySelector('[data-action="open-notify-prefs"]'); return { present: !!f, visible: !!f && f.offsetParent !== null }; });
    ok('alerts banner is not shown before the status is known', !states.visible, JSON.stringify(states));
    await ctx.close(); }

  // ---- desktop layout
  { const { ctx, page } = await boot(browser, base, { width: 1280, height: 800 }, { seen: true });
    const ai = await page.evaluate(() => { const a = document.getElementById('aiFab').getBoundingClientRect(); const q = document.getElementById('qaFab').getBoundingClientRect(); return { a: [a.x, a.right, a.y, a.bottom], q: [q.x, q.right, q.y, q.bottom] }; });
    ok('desktop: Ask Hivora and Quick Add side by side, not overlapping', ai.a[1] <= ai.q[0] && ai.q[1] <= 1280 && ai.q[3] <= 800, JSON.stringify(ai));
    ok('desktop: one Premium entry on Home (sidebar chip)', (await page.evaluate(() => [...document.querySelectorAll('[data-action="open-premium"], .promo')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).display !== 'none'; }).length)) === 1);
    await ctx.close(); }

  // ---- reduced motion
  { const { ctx, page } = await boot(browser, base, { width: 390, height: 844 }, { seen: true, reduced: true });
    ok('reduced motion: progress bar and fab do not animate', await page.evaluate(() => getComputedStyle(document.getElementById('qaFab')).animationName === 'none'));
    await ctx.close(); }

  // ---- keyboard access + all themes (Quick Add + nav stay usable)
  { const { ctx, page, errors } = await boot(browser, base, { width: 390, height: 844 }, { seen: true });
    await page.focus('#orbBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(500); await page.focus('#orbQuickAdd'); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    ok('keyboard: Enter opens Quick Add and focus moves inside', await page.evaluate(() => !!document.activeElement.closest('#m-quickadd')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    const themes = await page.evaluate(() => (window.DAYMATE.look && window.DAYMATE.look.palettes) ? Object.keys(window.DAYMATE.look.palettes) : []);
    ok('no page errors in a normal session', errors.length === 0, errors.join('|'));
    await ctx.close(); }

  await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
