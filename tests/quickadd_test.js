// Quick Add floating button. Run: node tests/quickadd_test.js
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
async function boot(browser, base, vp, theme) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript((t) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); if (t) localStorage.setItem('daymate:theme', t); } catch (_) {} }, theme);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(600);
  return { ctx, page, errors };
}
const rect = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, r: r.right, cx: r.x + r.width / 2 }; }, sel);
const go = async (page, h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(350); };
const closeAll = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(450); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  for (const theme of ['dark', 'light']) for (const w of [320, 390, 430]) {
    const { ctx, page, errors } = await boot(browser, base, { width: w, height: 800 }, theme); const tag = `${theme} ${w}px`;
    const fab = await rect(page, '#orbBtn');
    ok(`${tag}: Orb is centred at the bottom`, Math.abs(fab.cx - w / 2) <= 1 && fab.b <= 800 - 8, JSON.stringify(fab));
    ok(`${tag}: touch target >= 48px`, fab.w >= 48 && fab.h >= 48);
    ok(`${tag}: old bottom bar and floating + hidden on phones`, await page.evaluate(() => getComputedStyle(document.getElementById('nav')).display === 'none' && getComputedStyle(document.getElementById('qaFab')).display === 'none'));
    ok(`${tag}: does not overlap AI button`, !(await page.evaluate(() => { const a = document.getElementById('aiFab'); return !!a && !a.hidden && getComputedStyle(a).display !== 'none'; })));
    await page.click('#orbBtn'); await page.waitForTimeout(600);
    const items = await page.$$eval('#orbMenu .orb__item', (n) => n.map((x) => { const r = x.getBoundingClientRect(); return { l: r.x, r: r.right, t: r.y, b: r.bottom, w: r.width }; }));
    ok(`${tag}: all 7 menu items fit on screen and are >= 44px`, items.length === 7 && items.every((r) => r.l >= 0 && r.r <= w && r.t >= 0 && r.b <= 800 && r.w >= 44), JSON.stringify(items));
    ok(`${tag}: menu items do not overlap each other`, items.every((a, i) => items.every((b2, j) => i >= j || Math.hypot((a.l + a.r) / 2 - (b2.l + b2.r) / 2, (a.t + a.b) / 2 - (b2.t + b2.b) / 2) >= 54)), JSON.stringify(items));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    ok(`${tag}: content padding clears the Orb`, await page.evaluate(() => { const s = document.querySelector('.shell'); const pb = parseFloat(getComputedStyle(s).paddingBottom); return pb >= innerHeight - document.getElementById('orbBtn').getBoundingClientRect().y + 20; }));
    if (theme === 'dark' && w === 390) {
      ok('safe-area inset is used for the offset', /\.orb__btn \{[^}]*var\(--safe-b\)/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')));
      ok('accessible name + dialog popup', await page.evaluate(() => { const f = document.getElementById('orbBtn'); return /^Open menu/.test(f.getAttribute('aria-label')) && f.getAttribute('aria-haspopup') === 'menu' && f.getAttribute('aria-expanded') === 'false' && f.tagName === 'BUTTON' && document.getElementById('orbQuickAdd').textContent.trim() === 'Add'; }));
      for (const r of ['#/home', '#/planner', '#/wellbeing', '#/household', '#/money', '#/more', '#/more/account', '#/memory']) { await go(page, r); ok(`visible on ${r}`, await page.evaluate(() => { const f = document.getElementById('orbBtn'); const r = f.getBoundingClientRect(); return getComputedStyle(f).visibility === 'visible' && r.width > 0 && r.bottom < innerHeight; })); }
      await go(page, '#/home');
      // keyboard open / close / focus return
      await page.focus('#orbBtn'); await page.keyboard.press('Enter'); await page.waitForTimeout(500); await page.focus('#orbQuickAdd'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
      ok('keyboard: Enter opens the sheet', await page.isVisible('#m-quickadd'));
      ok('keyboard: focus moves into the sheet', await page.evaluate(() => !!document.activeElement.closest('#m-quickadd')));
      ok('sheet lists all 7 options', (await page.$$('#qaGrid .qa-tile')).length === 7);
      ok('Orb hidden while a sheet is open', await page.evaluate(() => getComputedStyle(document.getElementById('orbBtn')).visibility === 'hidden'));
      const names = await page.$$eval('#qaGrid strong', (n) => n.map((x) => x.textContent));
      ok('option names', ['Appointment', 'Task', 'Reminder', 'Shopping item', 'Household chore', 'Note'].every((x, i) => names[i] === x) && /AI/.test(names[6]), names.join('|'));
      ok('tiles are >= 44px tall', await page.evaluate(() => [...document.querySelectorAll('.qa-tile')].every((t) => t.getBoundingClientRect().height >= 44)));
      await page.keyboard.press('Escape'); await page.waitForTimeout(500);
      ok('Escape closes; focus returns to the button', !(await page.isVisible('#m-quickadd')) && await page.evaluate(() => document.activeElement.id === 'orbBtn'), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80) + ' vis=' + !document.getElementById('m-quickadd').hidden));
      // each tile opens the right existing flow
      const open = async () => { await page.click('#orbBtn'); await page.waitForTimeout(500); await page.click('#orbQuickAdd'); await page.waitForTimeout(500); };
      const pick = async (id) => { await open(); await page.click(`.qa-tile[data-tile="${id}"]`); await page.waitForTimeout(700); };
      await pick('task'); ok('Task → task form', await page.isVisible('#m-task') && /New task/.test(await page.textContent('#taskSheetTitle')));
      await page.fill('#taskTitle', 'Quick-added task'); await page.click('#m-task button[type=submit]'); await page.waitForTimeout(500);
      ok('Task saved through the existing Store path', await page.evaluate(() => DAYMATE.Store.state.tasks.some((t) => t.title === 'Quick-added task')));
      await pick('reminder'); ok('Reminder → reminder form (kind reminder)', await page.isVisible('#m-reminder') && await page.evaluate(() => document.querySelector('#reminderForm input[name=kind]:checked').value === 'reminder'));
      await closeAll(page);
      await pick('appointment'); ok('Appointment → reminder form with Appointment selected', await page.isVisible('#m-reminder') && await page.evaluate(() => document.querySelector('#reminderForm input[name=kind]:checked').value === 'event'));
      await page.fill('#reminderTitle', 'Dentist'); await page.click('#reminderSave'); await page.waitForTimeout(500);
      ok('Appointment saved as an event', await page.evaluate(() => DAYMATE.Store.state.reminders.some((r) => r.title === 'Dentist' && r.kind === 'event')));
      await pick('shopping'); ok('Shopping → shopping list with input focused', await page.isVisible('#m-shopping') && await page.evaluate(() => document.activeElement.id === 'shoppingInput'));
      await page.fill('#shoppingInput', 'Milk'); await page.press('#shoppingInput', 'Enter'); await page.waitForTimeout(400);
      ok('Shopping item saved', await page.evaluate(() => DAYMATE.Store.state.shopping.some((s) => /milk/i.test(s.name || s.title || ''))));
      await closeAll(page);
      await pick('chore'); ok('Chore → Household sheet (chore)', await page.isVisible('#m-household'));
      const kindOf = () => page.evaluate(() => { const m = document.getElementById('m-household'); const on = m.querySelector('[aria-checked="true"], input:checked, .is-on'); return (on && (on.dataset.kind || on.value || on.textContent)) || m.innerText.slice(0, 80); });
      ok('Chore kind preselected', /chore/i.test(await kindOf()), await kindOf());
      await closeAll(page);
      await pick('note'); ok('Note → Household sheet (note)', await page.isVisible('#m-household') && /note/i.test(await kindOf()), await kindOf());
      await closeAll(page);
      await pick('ai'); ok('AI → opens Orvane AI', await page.isVisible('#aiSheet .ai-sheet__panel') || await page.evaluate(() => document.body.classList.contains('ai-open')));
      ok('no page errors', errors.length === 0, errors.join('; '));
    }
    await ctx.close();
  }
  // first-run consent banner must not be covered by (or trap taps behind) the button
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
    const page = await ctx.newPage(); await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
    await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(700);
    const banner = await page.waitForSelector('#consentBanner', { timeout: 3000 }).then(() => true, () => false);
    if (banner) ok('consent banner showing: Orb steps aside', await page.evaluate(() => getComputedStyle(document.getElementById('orb')).visibility === 'hidden'));
    if (banner) await page.click('[data-consent="no"]');
    await page.waitForTimeout(400);
    ok('banner dismissed: Orb back and tappable', await page.evaluate(() => getComputedStyle(document.getElementById('orb')).visibility === 'visible'));
    await page.click('#orbBtn'); await page.waitForTimeout(500); await page.click('#orbQuickAdd'); await page.waitForTimeout(500); ok('first-run: Orb → Add opens the sheet', await page.isVisible('#m-quickadd'));
    await ctx.close();
  }
  // desktop
  {
    const { ctx, page, errors } = await boot(browser, base, { width: 1280, height: 800 }, 'dark');
    const fab = await rect(page, '#qaFab'); const exp = 256 + (1280 - 256) / 2;
    ok('desktop: bottom-right of the screen (Ask Orvane sits beside it)', Math.abs(fab.r - (1280 - 28)) <= 2, `right=${fab.r}`);
    ok('desktop: sits near the bottom, inside the viewport', fab.b <= 800 && fab.b > 700);
    await page.click('#qaFab'); await page.waitForTimeout(450); ok('desktop: opens the sheet', await page.isVisible('#m-quickadd'));
    ok('desktop: no page errors', errors.length === 0, errors.join('; '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const failed = results.filter((r) => !r[1]);
  results.forEach(([n, c, d]) => console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  → ' + d}`));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
