/* Little Helpers on the kitchen display (0.60.0): star charts, Give a star behind the parent PIN (sample PIN 1234), jobs tick and untick.
   Run: node tests/helpers_display_test.js   Screenshots: SHOTS=/tmp/kdlh node tests/helpers_display_test.js */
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
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/display/`;
  const browser = await chromium.launch();
  const open = async (w, h, q = '', extra = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...extra }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base + q + (q.includes('?') ? '&' : '?') + 'sample'); await page.waitForSelector('.kd-card--chores'); await page.waitForTimeout(250);
    return { ctx, page, errors };
  };
  const { ctx, page, errors } = await open(1280, 800, '?theme=day&at=10:00');
  const kids = page.locator('.kd-lh');
  ok('two kids with this week’s stars', (await kids.count()) === 2 && (await page.$$('.kd-lh:first-child .kd-star.is-on')).length === 6 && (await page.$$('.kd-lh:first-child .kd-star')).length === 10);
  ok('goal line: 4 more for Toy car', /4 more for Toy car/.test(await kids.nth(0).innerText()));
  ok('Ella reached her goal', /Goal reached: Chocolate bar/.test(await kids.nth(1).innerText()) && (await kids.nth(1).getAttribute('class')).includes('is-done'));
  ok('Star buttons are at least 44px', await page.evaluate(() => [...document.querySelectorAll('.kd-lh__give')].every((b) => b.getBoundingClientRect().height >= 44)));
  await page.click('[data-star="k1"]'); await page.waitForTimeout(80);
  ok('sheet: reasons and today’s jobs, bed already ticked', await page.isVisible('#kdSheet') && /A star for Sam/.test(await page.innerText('#kdSheetH')) && (await page.$$('[data-star-pick][data-source=""]')).length === 8 && (await page.getAttribute('[data-star-pick="Make my bed"]', 'aria-pressed')) === 'true');
  await page.click('[data-star-pick="Kind"]'); await page.waitForTimeout(50);
  ok('picking a reason asks for the PIN', (await page.$$('[data-spin]')).length === 10 && /PIN/.test(await page.innerText('#kdSheet')));
  for (const k of '9999') await page.click(`[data-spin="${k}"]`);
  await page.waitForTimeout(80);
  ok('wrong PIN: no star, says tries left', /Wrong PIN\. 4 tries left/.test(await page.innerText('#kdSheet')) && (await page.$$('.kd-lh:first-child .kd-star.is-on')).length === 6);
  for (const k of '1234') await page.keyboard.press(k);
  await page.waitForTimeout(80);
  ok('right PIN (typed on a keyboard): star given, celebration', /Star for Sam!/.test(await page.innerText('#kdSheetH')) && /7 stars this week\. 3 more for Toy car/.test(await page.innerText('#kdSheet')));
  ok('tile updates behind the sheet', (await page.$$('.kd-lh:first-child .kd-star.is-on')).length === 7);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'star-given.png') });
  await page.click('[data-star-again]'); await page.click('[data-star-pick="Brush teeth"]'); await page.waitForTimeout(80);
  ok('another star in the same go doesn’t ask for the PIN again', /Star for Sam!/.test(await page.innerText('#kdSheetH')) && (await page.$$('.kd-lh:first-child .kd-star.is-on')).length === 8);
  await page.click('[data-star-again]'); await page.click('[data-star-pick="Brush teeth"]'); await page.waitForTimeout(80);
  ok('tapping a ticked job unticks it (and its star goes)', /Unticked Brush teeth/.test(await page.innerText('#kdSheet')) && (await page.$$('.kd-lh:first-child .kd-star.is-on')).length === 7 && (await page.getAttribute('[data-star-pick="Brush teeth"]', 'aria-pressed')) === 'false');
  await page.keyboard.press('Escape'); await page.waitForTimeout(50);
  ok('closing the sheet forgets the PIN', await page.evaluate(() => window.HivoraDisplay.star.okPin === '' && !window.HivoraDisplay.star.kid) && !(await page.isVisible('#kdSheet')));
  ok('focus goes back to Sam’s Star button', await page.evaluate(() => document.activeElement && document.activeElement.dataset.star === 'k1'));
  await page.click('[data-star="k1"]'); await page.click('[data-star-pick="Helpful"]'); await page.waitForTimeout(50);
  ok('reopened: asks for the PIN again', (await page.$$('[data-spin]')).length === 10);
  await page.click('[data-star-back]'); await page.waitForTimeout(30);
  ok('Back goes to the reasons', (await page.$$('[data-star-pick]')).length > 8);
  await page.keyboard.press('Escape');
  // 0.62.0: jobs on the tile
  await page.evaluate(() => { const h = window.HivoraDisplay.data.helpers; h.pin = true; h.kids = [{ id: 'k1', name: 'Sam', emoji: '🚀', colour: 'blue', goal: 10, prize: 'Toy car', jobs: ['Make my bed', 'Brush teeth', 'Put toys away'], stars: 6, today: 1, jobsDone: ['Make my bed'] }]; window.HivoraDisplay.render(); });
  ok('jobs show on the tile, ticked one marked done', (await page.$$('.kd-lh__job')).length === 3 && (await page.getAttribute('[data-job="Make my bed"]', 'aria-pressed')) === 'true' && (await page.getAttribute('[data-job="Brush teeth"]', 'aria-pressed')) === 'false');
  ok('card says how many jobs are left', /2 jobs to do/.test(await page.innerText('.kd-card--kids h2')), await page.innerText('.kd-card--kids h2'));
  ok('job buttons are at least 44px', await page.evaluate(() => [...document.querySelectorAll('.kd-lh__job')].every((b) => b.getBoundingClientRect().height >= 44)));
  await page.click('[data-job="Brush teeth"]'); await page.waitForTimeout(60);
  ok('tapping a job goes straight to the PIN for that job', (await page.$$('[data-spin]')).length === 10 && /A star for Sam/.test(await page.innerText('#kdSheetH')));
  for (const k of '1234') await page.click(`[data-spin="${k}"]`); await page.waitForTimeout(80);
  ok('right PIN: job ticked on the tile, star added, 1 job left', /Star for Sam!/.test(await page.innerText('#kdSheetH')) && (await page.getAttribute('[data-job="Brush teeth"]', 'aria-pressed')) === 'true' && (await page.$$('.kd-lh:first-child .kd-star.is-on')).length === 7 && /1 job to do/.test(await page.innerText('.kd-card--kids h2')));
  await page.keyboard.press('Escape'); await page.click('[data-job="Make my bed"]'); await page.waitForTimeout(60);
  ok('tapping a ticked job asks the PIN to untick it', /Untick Make my bed/.test(await page.innerText('#kdSheetH')));
  for (const k of '1234') await page.click(`[data-spin="${k}"]`); await page.waitForTimeout(80);
  ok('…and unticks it', (await page.getAttribute('[data-job="Make my bed"]', 'aria-pressed')) === 'false');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const d = window.HivoraDisplay.data; d.helpers.pin = false; window.HivoraDisplay.render(); });
  await page.click('[data-star="k1"]'); await page.waitForTimeout(50);
  ok('no PIN set: tells you where to set it', /Settings › Paired displays/.test(await page.innerText('#kdSheet')));
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const d = window.HivoraDisplay.data; d.helpers = { pin: true, kids: [] }; window.HivoraDisplay.render(); });
  ok('no kids yet: says how to add them', /Household › Helpers/.test(await page.innerText('.kd-card--kids')));
  await page.evaluate(() => { window.HivoraDisplay.data.helpers = null; window.HivoraDisplay.render(); });
  ok('older database: placeholder stays', /coming soon/i.test(await page.innerText('.kd-card--kids')));
  await page.evaluate(() => { window.HivoraDisplay.data.helpers = { pin: true, kids: [{ id: 'k9', name: 'Max', emoji: '', colour: 'teal', goal: 25, prize: '', jobs: [], stars: 12, today: 0, jobsDone: [] }] }; window.HivoraDisplay.render(); });
  ok('big goals show a bar and 12/25', (await page.$$('.kd-lh__bar')).length === 1 && /12\/25/.test(await page.innerText('.kd-card--kids')) && /13 more to the goal/.test(await page.innerText('.kd-card--kids')));
  ok('no errors', !errors.length, errors.join(' | '));
  await ctx.close();
  // night look, fits
  { const { ctx: c2, page: p2, errors: e2 } = await open(1024, 768, '?theme=night&at=19:00');
    const bad = await p2.evaluate(() => { const c = document.querySelector('.kd-card--kids'); return c.scrollHeight > c.clientHeight + 2; });
    ok('iPad night: Little Helpers fits its card', !bad); ok('iPad: no errors', !e2.length, e2.join(' | '));
    if (SHOTS) await p2.screenshot({ path: path.join(SHOTS, 'ipad-night.png') });
    await c2.close(); }
  await browser.close(); server.close();
  const fails = results.filter((r) => !r[1]);
  results.forEach(([n, c, d]) => console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? `  (${d})` : ''}`));
  console.log(`\n${results.length - fails.length}/${results.length} passed`); process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
