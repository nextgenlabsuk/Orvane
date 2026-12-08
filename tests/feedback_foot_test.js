// Feedback strip (0.37.2): every page ends with Send feedback / Report a problem, except the Assistant.
// Run: node tests/feedback_foot_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const STUB = `export function createClient() { const q = () => { const o = new Proxy({}, { get: (_t, k) => k === 'then' ? (res) => Promise.resolve({ data: [], error: null }).then(res) : () => o }); return o; };
  return { auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} }; }`;

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(900);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Alex', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); });
  await page.waitForTimeout(500);

  const version = await page.evaluate(() => DAYMATE.APP.version);
  for (const route of ['home', 'planner', 'money', 'wellbeing', 'household', 'more']) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, route); await page.waitForTimeout(500);
    const s = await page.evaluate(() => {
      const f = document.getElementById('feedbackFoot'); if (!f) return null;
      const views = [...document.querySelectorAll('#main > .view')].filter((v) => !v.hidden);
      const fr = f.getBoundingClientRect(); const lastView = views[views.length - 1];
      return { route: DAYMATE.route, shown: !f.hidden && fr.height > 0, belowView: lastView ? fr.top >= lastView.getBoundingClientRect().bottom - 1 : false,
        fb: f.querySelector('[data-fb="feedback"]').getAttribute('href'), pr: f.querySelector('[data-fb="problem"]').getAttribute('href') };
    });
    ok(`${route}: strip shown at the bottom`, s && s.route === route && s.shown && s.belowView, JSON.stringify(s));
    if (route === 'home') {
      ok('feedback link has the in-app subject', s.fb.startsWith('mailto:') && decodeURIComponent(s.fb).includes(`subject=Hivora ${version} feedback`), s.fb);
      ok('problem link has subject + template', decodeURIComponent(s.pr).includes(`Hivora ${version} — problem report`) && decodeURIComponent(s.pr).includes('What happened:'), s.pr);
    }
  }
  // Scrolled to the very bottom, the buttons sit above the bottom bar / Orb, not under it.
  await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300);
  const clear = await page.evaluate(() => {
    const b = document.querySelector('#feedbackFoot [data-fb="problem"]').getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return !!(hit && hit.closest('#feedbackFoot'));
  });
  ok('bottom of page: buttons are tappable (not under the nav/Orb)', clear);
  await page.screenshot({ path: '/tmp/feedback_foot_home.png' });

  await page.evaluate(() => { location.hash = '#/assistant'; }); await page.waitForTimeout(500);
  ok('assistant: strip hidden', await page.evaluate(() => DAYMATE.route !== 'assistant' || document.getElementById('feedbackFoot').hidden));
  ok('no page errors', errors.length === 0, errors.join(' | '));

  await browser.close(); server.close();
  const failed = results.filter((r) => !r).length; console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
