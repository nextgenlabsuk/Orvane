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
    const fab = await rect(page, '#qaFab'), nav = await rect(page, '#nav');
    ok(`${tag}: sits at the right edge, level with the nav`, Math.abs(fab.r - (w - 12)) <= 1 && Math.abs(fab.b - nav.b) <= 10, JSON.stringify(fab));
    ok(`${tag}: beside the nav, never over it`, fab.x >= nav.r + 4, `fabBottom=${fab.b} navTop=${nav.y}`);
    ok(`${tag}: touch target >= 48px`, fab.w >= 48 && fab.h >= 48);
    ok(`${tag}: not inside the nav element`, await page.evaluate(() => !document.getElementById('nav').contains(document.getElementById('qaFab'))));
    const ai = await page.evaluate(() => { const a = document.getElementById('aiFab'); if (!a || a.hidden) return null; const r = a.getBoundingClientRect(); return { x: r.x, r: r.right, y: r.y, b: r.bottom }; });
    ok(`${tag}: does not overlap AI button`, !ai || ai.x >= fab.r || ai.r <= fab.x || ai.y >= fab.b || ai.b <= fab.y, JSON.stringify(ai));
    ok(`${tag}: nav unchanged`, (await page.$$eval('.nav__item span', (n) => n.map((x) => x.textContent))).join('|') === 'Home|Planner|Wellbeing|Household|Settings');
    ok(`${tag}: content padding clears the button`, await page.evaluate(() => { const s = document.querySelector('.shell'); const pb = parseFloat(getComputedStyle(s).paddingBottom); const nav = document.getElementById('nav').getBoundingClientRect(); return pb >= (innerHeight - nav.y) + 20; }));
    if (theme === 'dark' && w === 390) {
      ok('safe-area inset is used for the offset', fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').includes('.qa-fab {') && /\.qa-fab \{[^}]*var\(--safe-b\)/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')));
      ok('accessible name + dialog popup', await page.evaluate(() => { const f = document.getElementById('qaFab'); return f.getAttribute('aria-label') === 'Quick add' && f.getAttribute('aria-haspopup') === 'dialog' && f.tagName === 'BUTTON'; }));
      for (const r of ['#/home', '#/planner', '#/wellbeing', '#/household', '#/more', '#/more/account', '#/memory']) { await go(page, r); ok(`visible on ${r}`, await page.evaluate(() => { const f = document.getElementById('qaFab'); const r = f.getBoundingClientRect(); return getComputedStyle(f).visibility === 'visible' && r.width > 0 && r.bottom < innerHeight; })); }
      await go(page, '#/home');
      // keyboard open / close / focus return
      await page.focus('#qaFab'); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
      ok('keyboard: Enter opens the sheet', await page.isVisible('#m-quickadd'));
      ok('keyboard: focus moves into the sheet', await page.evaluate(() => !!document.activeElement.closest('#m-quickadd')));
      ok('sheet lists all 7 options', (await page.$$('#qaGrid .qa-tile')).length === 7);
      ok('FAB hidden while a sheet is open', await page.evaluate(() => getComputedStyle(document.getElementById('qaFab')).visibility === 'hidden'));
      const names = await page.$$eval('#qaGrid strong', (n) => n.map((x) => x.textContent));
      ok('option names', ['Appointment', 'Task', 'Reminder', 'Shopping item', 'Household chore', 'Note'].every((x, i) => names[i] === x) && /AI/.test(names[6]), names.join('|'));
      ok('tiles are >= 44px tall', await page.evaluate(() => [...document.querySelectorAll('.qa-tile')].every((t) => t.getBoundingClientRect().height >= 44)));
      await page.keyboard.press('Escape'); await page.waitForTimeout(500);
      ok('Escape closes; focus returns to the button', !(await page.isVisible('#m-quickadd')) && await page.evaluate(() => document.activeElement.id === 'qaFab'), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80) + ' vis=' + !document.getElementById('m-quickadd').hidden));
      // each tile opens the right existing flow
      const open = async () => { await page.click('#qaFab'); await page.waitForTimeout(450); };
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
    const banner = await page.evaluate(() => { const b = document.getElementById('consentBanner'); return !!b && !b.hidden; });
    if (banner) ok('consent banner showing: button steps aside', await page.evaluate(() => getComputedStyle(document.getElementById('qaFab')).visibility === 'hidden'));
    await page.evaluate(() => { const b = document.getElementById('consentBanner'); if (b) b.hidden = true; });
    await page.waitForTimeout(200);
    ok('banner dismissed: button back and tappable', await page.evaluate(() => getComputedStyle(document.getElementById('qaFab')).visibility === 'visible'));
    await page.click('#qaFab'); await page.waitForTimeout(450); ok('first-run: button opens the sheet', await page.isVisible('#m-quickadd'));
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
