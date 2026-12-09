/* Kitchen Display themes (0.43.0): the footer Theme picker, every theme's contrast and fit, saved on the display.
   Run: node tests/display_themes_test.js     SHOTS=/tmp/kd node tests/display_themes_test.js saves a screenshot of each. */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const SHOTS = process.env.SHOTS; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const IDS = ['night', 'day', 'gold', 'velvet', 'emerald', 'ocean', 'champagne', 'sage'];

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/display/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' }); await ctx.route(/jsdelivr|open-meteo|supabase\.co/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '?day&sample&at=09:30'); await page.waitForSelector('.kd-card--chores');
  await page.click('#kdLook');
  ok('footer Theme opens a picker with Auto + 8 themes, Auto ticked', (await page.$$('.kd-theme')).length === 9 && (await page.getAttribute('[data-look="auto"]', 'aria-checked')) === 'true');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-picker.png` });
  const contrast = () => page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement); const hex = (v) => { const m = /#([0-9a-f]{6})/i.exec(v.trim()); return m ? m[1] : null; };
    const lum = (h) => { const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a, b) => { const A = lum(a), B = lum(b); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };
    const card = hex(cs.getPropertyValue('--card')), chip = hex(cs.getPropertyValue('--chip'));
    return { text: ratio(hex(cs.getPropertyValue('--text')), card), muted: ratio(hex(cs.getPropertyValue('--muted')), card), accent: ratio(hex(cs.getPropertyValue('--accent')), card), mutedChip: ratio(hex(cs.getPropertyValue('--muted')), chip), doneInk: ratio(hex(cs.getPropertyValue('--done-ink')), hex(cs.getPropertyValue('--done'))), goldInk: ratio(hex(cs.getPropertyValue('--gold-ink')), hex(cs.getPropertyValue('--gold'))) };
  });
  for (const id of IDS) {
    await page.click(`[data-look="${id}"]`); await page.waitForTimeout(80);
    const kd = await page.evaluate(() => document.documentElement.dataset.kd);
    const c = await contrast();
    ok(`${id}: applied`, kd === id, kd);
    ok(`${id}: readable (text ${c.text.toFixed(1)}, muted ${c.muted.toFixed(1)}, accent ${c.accent.toFixed(1)}, ticks ${c.doneInk.toFixed(1)}, bin card ${c.goldInk.toFixed(1)})`, c.text >= 7 && c.muted >= 4.5 && c.mutedChip >= 4.5 && c.accent >= 4.5 && c.doneInk >= 4.5 && c.goldInk >= 4.5, JSON.stringify(c));
    if (SHOTS) { await page.click('[data-sheet-close]'); await page.screenshot({ path: `${SHOTS}/theme-${id}.png` }); await page.click('#kdLook'); }
  }
  await page.click('[data-look="velvet"]'); await page.click('[data-sheet-close]');
  await page.reload(); await page.waitForSelector('.kd-card--chores');
  ok('the choice is saved on this display (still Velvet after a reload, before anything else paints)', (await page.evaluate(() => document.documentElement.dataset.kd)) === 'velvet');
  ok('?theme= still wins for testing', await (async () => { await page.goto(base + '?day&sample&theme=day'); return (await page.evaluate(() => document.documentElement.dataset.kd)) === 'day'; })());
  await page.goto(base + '?day&sample'); await page.click('#kdLook'); await page.click('[data-look="auto"]');
  ok('Auto goes back to Daylight/Midnight', ['day', 'night'].includes(await page.evaluate(() => document.documentElement.dataset.kd)) && !(await page.evaluate(() => localStorage.getItem('hivora:display-look'))));
  const fit = await page.evaluate(() => { const b = document.querySelector('.kd-sheet__box').getBoundingClientRect(); return b.bottom <= innerHeight && b.right <= innerWidth; });
  ok('the picker fits a 1366×768 laptop', fit);
  // text size: Smaller / Normal / Bigger, saved on the display, and everything still fits
  await page.click('[data-sheet-close]').catch(() => {});
  const rootPx = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  await page.goto(base + '?day&sample&at=18:30'); await page.waitForSelector('.kd-card--chores');
  const normal = await rootPx();
  await page.click('#kdLook');
  ok('the Theme button also offers text size, Normal ticked', (await page.$$('[data-size]')).length === 4 && (await page.getAttribute('[data-size="m"]', 'aria-checked')) === 'true');
  await page.click('[data-size="s"]'); const smaller = await rootPx();
  await page.click('[data-size="l"]'); const bigger = await rootPx();
  await page.click('[data-size="xs"]'); const compact = await rootPx();
  ok(`Compact, Smaller and Bigger change the size (${compact.toFixed(1)} < ${smaller.toFixed(1)} < ${normal.toFixed(1)} < ${bigger.toFixed(1)}px)`, compact < smaller && smaller < normal && bigger > normal);
  await page.click('[data-size="s"]'); await page.click('[data-sheet-close]'); await page.reload(); await page.waitForSelector('.kd-card--chores');
  ok('the size is saved on this display', await page.evaluate(() => document.documentElement.dataset.kdSize === 's' && getComputedStyle(document.documentElement).getPropertyValue('--kd-scale').trim() === '0.84'));
  ok('Tomorrow is its own tile, at least as big as body text', await page.evaluate(() => { const t = document.querySelector('.kd-tomorrow'); const b = document.querySelector('.kd-chore__t'); return !!t && parseFloat(getComputedStyle(t).fontSize) >= parseFloat(getComputedStyle(b).fontSize); }));
  const SIZES = [[1024, 768], [1280, 800], [1366, 768], [1920, 1080], [1366, 650], [1280, 600], [1536, 730], [1600, 700]];   // the last four: laptop windows with a title bar and taskbar
  for (const [w, h] of SIZES) for (const z of ['xs', 's', 'm', 'l']) {
    await page.setViewportSize({ width: w, height: h }); await page.goto(`${base}?day&sample&at=18:30&size=${z}`); await page.waitForSelector('.kd-card--chores'); await page.waitForTimeout(80);
    const r = await page.evaluate(() => {
      const bad = [...document.querySelectorAll('.kd-card')].filter((c) => c.scrollHeight > c.clientHeight + 2 || c.getBoundingClientRect().right > innerWidth + 1).map((c) => c.className);
      const tiles = [...document.querySelectorAll('.kd-meal, .kd-tomorrow')].filter((t) => t.scrollHeight > t.clientHeight + 2).map((t) => t.className);
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const lists = [...document.querySelectorAll('.kd-scroll')].filter((x) => x.scrollHeight > x.clientHeight + 2 && x.clientHeight < Math.min(x.scrollHeight, rem * 9.5) - 1).map((x) => x.className);
      return { bad, tiles, lists, scrolls: document.documentElement.scrollHeight > innerHeight + 1, fit: document.documentElement.dataset.kdFit };
    });
    ok(`fits at ${w}×${h}, ${({ xs: 'Compact', s: 'Smaller', m: 'Normal', l: 'Bigger' })[z]} (fit ${r.fit})`, !r.bad.length && !r.tiles.length && !r.lists.length && !r.scrolls, JSON.stringify(r));
    if (SHOTS && w === 1366 && h === 650) await page.screenshot({ path: `${SHOTS}/laptop-${z}.png` });
    if (SHOTS && w === 1280) await page.screenshot({ path: `${SHOTS}/size-${z}-1280.png` });
  }
  // Clock button (0.49.0): a dim clock to save power, stays on after a reload, tap to wake
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(`${base}?day&sample&at=11:10`); await page.waitForSelector('.kd-card--chores');
  ok('the footer has a Clock button', await page.isVisible('#kdSleep'));
  await page.click('#kdSleep'); await page.waitForTimeout(100);
  const sl = await page.evaluate(() => { const n = document.querySelector('#kdNight'); const bg = getComputedStyle(n).backgroundColor; const r = n.getBoundingClientRect(); return { shown: !n.hidden, asleep: n.classList.contains('is-asleep'), bg, covers: r.width >= innerWidth && r.height >= innerHeight, hint: (n.querySelector('.kd-night__hint') || {}).textContent, time: (n.querySelector('.kd-night__clock span') || {}).textContent }; });
  ok('Clock shows a full-screen dim clock on black, even in the day', sl.shown && sl.asleep && sl.bg === 'rgb(0, 0, 0)' && sl.covers && sl.hint === 'Tap to wake' && sl.time === '11:10', JSON.stringify(sl));
  await page.reload(); await page.waitForSelector('.kd-card--chores', { state: 'attached' }); await page.waitForTimeout(150);
  ok('it stays on the clock after the page reloads', await page.evaluate(() => !document.querySelector('#kdNight').hidden));
  await page.click('#kdNight'); await page.waitForTimeout(100);
  ok('a tap wakes it', await page.evaluate(() => document.querySelector('#kdNight').hidden) && await page.isVisible('.kd-card--chores'));
  await page.reload(); await page.waitForSelector('.kd-card--chores'); await page.waitForTimeout(150);
  ok('and it stays awake after a reload', await page.evaluate(() => document.querySelector('#kdNight').hidden));
  await page.focus('#kdSleep'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  ok('works from the keyboard too (Enter on Clock, then Enter wakes)', await page.evaluate(() => document.activeElement && document.activeElement.id === 'kdNight') && (await page.keyboard.press('Enter'), await page.waitForTimeout(100), await page.evaluate(() => document.querySelector('#kdNight').hidden)));
  // A busy day like Luke's laptop (9 Dec): lots coming up, a long shopping list, in a short laptop window → it shrinks to fit
  await page.route('**/js/display-fake.js', async (route) => {
    const r = await route.fetch(); let body = await r.text();
    body = body.replace('upcoming: evening', `upcoming: [${Array.from({ length: 7 }, (_, i) => `{ time: '${String(9 + i).padStart(2, '0')}:00', label: 'Christmas Jumper Day + school nativity rehearsal ${i}' }`).join(',')}],\n    _was: evening`);
    body = body.replace("{ id: 's6', name: 'Washing-up liquid', got: false },", `{ id: 's6', name: 'Washing-up liquid', got: false },${Array.from({ length: 12 }, (_, i) => `{ id: 'x${i}', name: 'Jacket potatoes frozen ${i}', got: false }`).join(',')}`);
    route.fulfill({ response: r, body });
  });
  for (const [w, h, z] of [[1280, 640, 'm'], [1536, 760, 'm'], [1366, 680, 'm'], [1920, 1000, 'm'], [1280, 600, 'l'], [1100, 560, 'l']]) {
    await page.setViewportSize({ width: w, height: h }); await page.goto(`${base}?day&sample&at=11:10&size=${z}`); await page.waitForSelector('.kd-card--chores'); await page.waitForTimeout(200);
    const r = await page.evaluate(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const bad = [...document.querySelectorAll('.kd-card')].filter((c) => !c.querySelector('.kd-scroll') && c.scrollHeight > c.clientHeight + 2).map((c) => c.className);
      const up = document.querySelector('.kd-scroll--up'); const rows = up ? [...up.querySelectorAll('li')].filter((li) => li.getBoundingClientRect().bottom <= up.getBoundingClientRect().bottom + 1).length : 0;
      return { bad, rows, scrolls: document.documentElement.scrollHeight > innerHeight + 1, fit: document.documentElement.dataset.kdFit, rem };
    });
    ok(`busy day at ${w}×${h} ${z}: nothing cut off, Coming up shows at least 3 rows (fit ${r.fit}, ${r.rows} rows)`, !r.bad.length && !r.scrolls && r.rows >= 3, JSON.stringify(r));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/busy-${w}x${h}-${z}.png` });
  }
  ok('no page errors', !errors.length, errors.join(' | '));
  await ctx.close(); await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
