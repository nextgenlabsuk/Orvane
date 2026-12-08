// Browser tests: "What's new" note after an update, plus Settings feedback links. Run: node tests/whatsnew_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p.startsWith('/privacy.html') ? '../privacy.html' : p);
  if (!f.startsWith(path.resolve(ROOT, '..')) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const mod = await (async () => { const m = await import(path.join(ROOT, 'js/whatsnew.js')); return m; })();
  ok('decide: new install is silent', mod.decide(null, '1.0.0') === 'first');
  ok('decide: same version', mod.decide('1.0.0', '1.0.0') === 'same');
  ok('decide: update', mod.decide('0.9.0', '1.0.0') === 'updated');
  const ver = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8').match(/version: '([^']+)'/)[1];
  ok('a note exists for the current app version', !!mod.noteFor(ver), ver);
  ok('every note has 1-3 short lines', mod.NOTES.every((n) => n.lines.length >= 1 && n.lines.length <= 3 && n.lines.every((l) => l.length < 140)));
  const swVer = fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8').match(/const VERSION = 'v([^']+)'/)[1];
  ok('service worker version matches app version', swVer === ver);
  ok('whatsnew.js is in the offline shell', /js\/whatsnew\.js/.test(fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8')));

  async function open(seed) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('**/*.supabase.co/**', (r) => r.abort());
    await ctx.route(/googletagmanager\.com|google-analytics\.com/, (r) => r.fulfill({ status: 204, body: '' }));
    if (seed) await ctx.addInitScript((s) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('hivora:seenVersion', s); sessionStorage.setItem('seeded', '1'); } } catch (_) {} }, seed);
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    return { ctx, page, errors };
  }
  const settle = async (page) => {   // finish the first-run welcome and the privacy choice so only the note is left
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
    const w = await page.waitForSelector('#m-welcome.is-open', { timeout: 3000 }).catch(() => null);
    if (w) { await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); }
    const c = await page.waitForSelector('#consentBanner', { timeout: 5000 }).catch(() => null);
    if (c) await page.click('[data-consent="no"]');
  };
  // A: updated from an older version -> note shows once, after the other sheets
  let { ctx, page, errors } = await open('0.20.0');
  await settle(page);
  await page.waitForSelector('#whatsNew', { timeout: 8000 });
  ok('note appears after an update', /Updated to/.test(await page.textContent('#whatsNew')));
  ok('note never overlaps another sheet or banner', !(await page.$('.modal.is-open')) && !(await page.$('#consentBanner')));
  await page.click('[data-whatsnew="close"]'); ok('Got it closes it', !(await page.$('#whatsNew')));
  ok('seen version recorded', (await page.evaluate(() => localStorage.getItem('hivora:seenVersion'))) === ver);
  await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(3500);
  ok('does not show again after reload', !(await page.$('#whatsNew')));
  ok('no page errors', errors.length === 0, errors.join('|'));
  await ctx.close();
  // B: brand-new install -> silent, version recorded
  ({ ctx, page, errors } = await open(null));
  await settle(page); await page.waitForTimeout(3500);
  ok('new install sees no note', !(await page.$('#whatsNew')));
  ok('new install records the version', (await page.evaluate(() => localStorage.getItem('hivora:seenVersion'))) === ver);
  // C: Settings links
  const cfg = fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8').match(/contactEmail: '([^']+)'/)[1];
  await page.evaluate(() => { location.hash = '#/more/help'; }); await page.waitForSelector('.sp-notes', { timeout: 4000 }).catch(() => {});
  const mails = await page.evaluate(() => [...document.querySelectorAll('a[href^="mailto:"]')].map((x) => decodeURIComponent(x.getAttribute('href'))));
  ok('feedback link goes to the configured address with the version', mails.some((m) => m.toLowerCase().startsWith('mailto:' + cfg.toLowerCase()) && m.includes(ver + ' feedback')), JSON.stringify(mails));
  ok('report-a-problem link present', mails.some((m) => /problem report/.test(m)));
  const notes = await page.evaluate(() => [...document.querySelectorAll('.sp-notes li strong')].map((x) => x.textContent));
  ok('settings What’s new lists the current version first', notes[0] === ver, JSON.stringify(notes.slice(0, 3)));
  await ctx.close(); await browser.close(); server.close();
  let bad = 0; results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + d)); });
  console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})();
