// Keyboard over sheets (0.37.1): when the on-screen keyboard covers the bottom of the screen, the open sheet shrinks to
// the visible part and the field being typed in stays in view.   Run: node tests/keyboard_sheet_test.js
// Chrome can't open a real iPhone keyboard, so the test fakes one by shrinking window.visualViewport, like iOS does.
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
const KB = 390;   // height the fake keyboard covers (an iPhone keyboard plus its Passwords bar)

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(900);

  if (!(await page.evaluate(() => document.getElementById('m-auth').classList.contains('is-open')))) {   // the gate may open it by itself
    await page.click('#authGate [data-action="open-auth"][data-mode="signin"]'); await page.waitForTimeout(500);
  }
  const keyboard = (on) => page.evaluate(([on, kb]) => {
    const vv = window.visualViewport; const h = on ? window.innerHeight - kb : window.innerHeight;
    Object.defineProperty(vv, 'height', { configurable: true, get: () => h });
    Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => 0 });
    vv.dispatchEvent(new Event('resize'));
  }, [on, KB]);
  const visible = (sel) => page.evaluate(([sel, kb]) => { const r = document.querySelector(sel).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), limit: window.innerHeight - kb }; }, [sel, KB]);

  // Before the fix: with the keyboard up the email box sat underneath it.
  await page.focus('#authEmail'); await keyboard(true); await page.waitForTimeout(500);
  ok('keyboard up: page knows', await page.evaluate(() => document.documentElement.classList.contains('kb-open')));
  let v = await visible('#authEmail');
  ok('email box is above the keyboard', v.bottom <= v.limit && v.top >= 0, JSON.stringify(v));
  const s = await visible('#m-auth .sheet');
  ok('sign-in sheet fits above the keyboard', s.bottom <= s.limit + 1, JSON.stringify(s));
  await page.fill('#authEmail', 'luke@example.com');
  await page.screenshot({ path: '/tmp/kb-email.png' });

  await page.focus('#authPass'); await page.waitForTimeout(500);
  v = await visible('#authPass');
  ok('password box is above the keyboard too', v.bottom <= v.limit && v.top >= 0, JSON.stringify(v));

  await page.evaluate(() => document.activeElement.blur()); await keyboard(false); await page.waitForTimeout(300);
  ok('keyboard down: sheet back to normal', await page.evaluate(() => !document.documentElement.classList.contains('kb-open') && !document.documentElement.style.getPropertyValue('--vvh')));
  await page.screenshot({ path: '/tmp/kb-closed.png' });

  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter((r) => !r).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
