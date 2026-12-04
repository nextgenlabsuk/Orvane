// Log-in gate: the app stays closed until someone is signed in.   Run: node tests/login_gate_test.js
// Uses the REAL config (requireLogin: true) and a stand-in for the Supabase library (no network, no real accounts).
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SUPABASE = /supabase-js/;
const STUB = `
const user = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', email: 'test@example.com' };
let session = localStorage.getItem('stub:session') ? { user } : null; const listeners = [];
const q = () => { const o = new Proxy({}, { get: (_t, k) => k === 'then' ? (res) => Promise.resolve({ data: [], error: null }).then(res) : (k === 'maybeSingle' || k === 'single') ? () => Promise.resolve({ data: null, error: null }) : () => o }); return o; };
export function createClient() { return {
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: (cb) => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: async ({ password }) => { if (password !== 'correct-horse-1') return { data: null, error: { message: 'Invalid login credentials' } }; session = { user }; localStorage.setItem('stub:session', '1'); setTimeout(() => listeners.forEach((l) => l('SIGNED_IN', session)), 0); return { data: { session }, error: null }; },
    signUp: async () => ({ data: { session: null }, error: null }),
    signOut: async () => { session = null; localStorage.removeItem('stub:session'); setTimeout(() => listeners.forEach((l) => l('SIGNED_OUT', null)), 0); return { error: null }; },
    resetPasswordForEmail: async () => ({ error: null }), updateUser: async () => ({ error: null }),
  },
  from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'none' } }) }) },
}; }`;

async function open(browser, base, { stub = true, signedIn = false, hint = false, vp = { width: 390, height: 844 } } = {}) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  if (stub) await ctx.route(SUPABASE, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB })); else await ctx.route(/jsdelivr/, (r) => r.abort());
  await ctx.addInitScript(([si, h]) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); if (si) localStorage.setItem('stub:session', '1');
    if (h) localStorage.setItem('daymate:lastUser', JSON.stringify({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', email: 'test@example.com' })); } catch (_) {} }, [signedIn, hint]);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(900);
  return { ctx, page, errors };
}
const gateUp = (page) => page.evaluate(() => { const g = document.getElementById('authGate'); return !!g && !g.hidden && getComputedStyle(g).display !== 'none'; });
const appInert = (page) => page.evaluate(() => document.getElementById('app').inert);

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  // 1. Signed out: a log-in page, and the app behind it is closed
  { const { ctx, page, errors } = await open(browser, base);
    ok('signed out: log-in gate is showing', await gateUp(page));
    ok('signed out: the app behind it is inert (no keyboard or tap access)', await appInert(page));
    ok('signed out: the sign-in sheet opens by itself', await page.isVisible('#m-auth'));
    ok('signed out: no welcome / onboarding sheet under the gate', !(await page.isVisible('#m-welcome')));
    ok('signed out: sheet sits above the gate and is usable', await page.evaluate(() => { const r = document.getElementById('authEmail').getBoundingClientRect(); const el = document.elementFromPoint(r.x + 10, r.y + 10); return !!el && (el.id === 'authEmail' || !!el.closest('#m-auth')); }));
    await page.click('#m-auth [data-action=close-modal].icon-btn'); await page.waitForTimeout(300);
    ok('closing the sheet leaves the gate with Log in / Create account buttons', await gateUp(page) && await page.isVisible('#gateActions [data-mode=signin]') && await page.isVisible('#gateActions [data-mode=signup]'));
    ok('gate shows the logo', (await page.$$eval('#authGate .logo img', (a) => a.filter((i) => getComputedStyle(i).display !== 'none' && i.getBoundingClientRect().width > 100).length)) === 1);
    ok('gate links to privacy and terms', (await page.$$eval('#authGate a', (a) => a.map((x) => x.getAttribute('href')))).join() === '../privacy.html,../terms.html');
    await page.evaluate(() => { location.hash = '#/planner'; }); await page.waitForTimeout(300);
    ok('a deep link cannot get past the gate', await gateUp(page) && await appInert(page));
    // password rules (8+ characters with letters AND numbers) are explained and enforced before anything is sent
    await page.click('#gateActions [data-mode=signup]'); await page.waitForTimeout(250);
    ok('sign-up hint says letters and numbers', /letters and numbers/.test(await page.textContent('#authPassHint')));
    await page.fill('#authName', 'Test'); await page.fill('#authEmail', 'new@example.com');
    for (const bad of ['short1', 'onlyletters', '123456789']) { await page.fill('#authPass', bad); await page.click('#authSubmit'); await page.waitForTimeout(200); ok(`password "${bad}" refused with a clear message`, /letters and numbers/.test(await page.textContent('#authError')) && await gateUp(page)); }
    // wrong password
    await page.click('#authSwitch'); await page.waitForTimeout(250);
    await page.fill('#authEmail', 'test@example.com'); await page.fill('#authPass', 'wrong-password'); await page.click('#authSubmit'); await page.waitForTimeout(400);
    ok('wrong password: error shown, still gated', /don’t match/.test(await page.textContent('#authError')) && await gateUp(page));
    // right password
    await page.fill('#authPass', 'correct-horse-1'); await page.click('#authSubmit'); await page.waitForTimeout(1200);
    ok('correct password: gate goes away and the app opens', !(await gateUp(page)) && !(await appInert(page)));
    ok('after log-in the existing welcome / onboarding appears for a new account', await page.isVisible('#m-welcome'));
    await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(500);
    ok('onboarding completes and the dashboard is usable', await page.isVisible('.topbar') && (await page.evaluate(() => window.DAYMATE.Store.state.settings.name)) === 'Alex' && (await page.evaluate(() => window.DAYMATE.Store.state.settings.onboarded)) === true);
    // refresh keeps the session
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(900);
    ok('refresh: still signed in, no gate', !(await gateUp(page)) && !(await appInert(page)));
    // navigation still works
    await page.evaluate(() => { location.hash = '#/planner'; }); await page.waitForTimeout(300);
    ok('routes work after log-in', (await page.evaluate(() => location.hash)) === '#/planner' && await page.isVisible('#view-planner, [data-view=planner], main'));
    // sign out -> gate again
    await page.evaluate(async () => { const { session } = await import('./js/session.js'); await session.client.auth.signOut(); }); await page.waitForTimeout(1200);
    ok('after sign-out the gate returns', await gateUp(page) && await appInert(page));
    ok('no page errors', errors.length === 0, errors.join('|'));
    await ctx.close(); }

  // 2. Returning, signed-in person opens straight into the app (no flash of the gate afterwards)
  { const { ctx, page, errors } = await open(browser, base, { signedIn: true, hint: true });
    ok('returning user: straight into the app', !(await gateUp(page)) && !(await appInert(page)));
    ok('returning user: no page errors', errors.length === 0, errors.join('|'));
    await ctx.close(); }

  // 3. Offline / library cannot load
  { const { ctx, page } = await open(browser, base, { stub: false });
    ok('offline, never signed in: gate with a clear message and a retry button', await gateUp(page) && /online/i.test(await page.textContent('#gateStatus')) && await page.isVisible('#gateRetry'));
    ok('offline, never signed in: no log-in buttons that cannot work', !(await page.isVisible('#gateActions')));
    await ctx.close(); }
  { const { ctx, page } = await open(browser, base, { stub: false, hint: true });
    ok('offline, previously signed in: the app opens with their saved data', !(await gateUp(page)) && !(await appInert(page)));
    await ctx.close(); }

  // 4. Desktop + small phone layout
  for (const [label, vp] of [['desktop', { width: 1280, height: 800 }], ['320px phone', { width: 320, height: 640 }]]) {
    const { ctx, page } = await open(browser, base, { vp });
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    const m = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
    ok(`${label}: gate fits without sideways scrolling`, m.w <= m.c + 1, JSON.stringify(m));
    ok(`${label}: gate visible`, await gateUp(page));
    await ctx.close(); }

  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
