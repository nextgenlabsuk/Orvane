// Email links (0.46.2): reset/sign-up links with token_hash work in any browser.   Run: node tests/reset_link_test.js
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
    resetPasswordForEmail: async () => ({ error: null }), updateUser: async () => { if (!session) return { data: null, error: { message: 'Auth session missing!' } }; window.__updated = (window.__updated || 0) + 1; return { error: null }; },
    setSession: async (t) => { window.__setSession = t && t.access_token; session = { user }; return { data: { session }, error: null }; },
    verifyOtp: async ({ token_hash, type }) => { window.__verified = (window.__verified || []).concat([token_hash + ':' + type]); if (token_hash === 'expiredtoken') return { data: null, error: { message: 'Email link is invalid or has expired' } };
      session = { user, access_token: 'at-' + token_hash, refresh_token: 'rt' }; window.__wipe = () => { session = null; }; localStorage.setItem('stub:session', '1'); setTimeout(() => listeners.forEach((l) => l(type === 'recovery' ? 'PASSWORD_RECOVERY' : 'SIGNED_IN', session)), 0); return { data: { session }, error: null }; },
  },
  from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'none' } }) }) },
}; }`;


async function open(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(SUPABASE, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(1200);
  return { ctx, page, errors };
}
const heading = (page) => page.evaluate(() => { const m = document.getElementById('m-auth'); return m && !m.hidden ? (document.getElementById('authHeading') || {}).textContent || '' : ''; });
const errText = (page) => page.evaluate(() => (document.getElementById('authError') || {}).textContent || '');

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  // 1. Reset link opened in a fresh browser (like Gmail's own): straight to "Choose a new password"
  { const { ctx, page, errors } = await open(browser, base + '?token_hash=goodtoken123&type=recovery');
    ok('verifyOtp called once with the token', JSON.stringify(await page.evaluate(() => window.__verified)) === '["goodtoken123:recovery"]', JSON.stringify(await page.evaluate(() => window.__verified)));
    ok('shows Choose a new password', /choose a new password/i.test(await heading(page)), await heading(page));
    ok('new password box visible, email box hidden', await page.isVisible('#authPass') && !(await page.isVisible('#authEmail')));
    ok('token removed from the address bar', !(await page.evaluate(() => location.search)), await page.evaluate(() => location.href));
    await page.fill('#authPass', 'brandnew-pass-9'); await page.click('#authSubmit'); await page.waitForTimeout(600);
    ok('saving the new password calls updateUser', (await page.evaluate(() => window.__updated)) === 1);
    ok('sheet closes after saving', !(await page.isVisible('#m-auth')));
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  // 1b. Another (old) tab wiped the stored session before Save: the link's session is put back (0.46.3)
  { const { ctx, page, errors } = await open(browser, base + '?token_hash=goodtoken456&type=recovery');
    await page.evaluate(() => window.__wipe());
    await page.fill('#authPass', 'brandnew-pass-9'); await page.click('#authSubmit'); await page.waitForTimeout(600);
    ok('wiped session: restored from the link', (await page.evaluate(() => window.__setSession)) === 'at-goodtoken456');
    ok('wiped session: password still saved', (await page.evaluate(() => window.__updated)) === 1 && !(await page.isVisible('#m-auth')));
    ok('wiped session: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  // 2. Expired / used link: reset form with a clear message
  { const { ctx, page, errors } = await open(browser, base + '?token_hash=expiredtoken&type=recovery');
    ok('expired: email box shown to ask again', await page.isVisible('#authEmail'));
    ok('expired: clear message', /expired or has already been used/.test(await errText(page)), await errText(page));
    ok('expired: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  // 3. Old-style ?code= link in a different browser: explain instead of a silent sign-in page
  { const { ctx, page, errors } = await open(browser, base + '?code=abcd-1234');
    ok('old link: helpful message', /couldn’t finish here/.test(await errText(page)), await errText(page));
    ok('old link: reset form shown', await page.isVisible('#authEmail'));
    ok('old link: code removed so a reload can’t retry it', !(await page.evaluate(() => location.search)), await page.evaluate(() => location.href));
    ok('old link: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  // 4. Supabase error redirect in the hash doesn't break routing
  { const { ctx, page, errors } = await open(browser, base + '#error=access_denied&error_code=otp_expired');
    ok('hash error: message shown', /expired/.test(await errText(page)), await errText(page));
    ok('hash error: hash cleaned', !/error=/.test(await page.evaluate(() => location.hash)), await page.evaluate(() => location.hash));
    ok('hash error: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  // 5. Sign-up confirmation link signs you in
  { const { ctx, page } = await open(browser, base + '?token_hash=signuptok1&type=email');
    ok('signup link: verified as email', JSON.stringify(await page.evaluate(() => window.__verified)) === '["signuptok1:email"]');
    ok('signup link: gate gone, signed in', await page.evaluate(() => { const g = document.getElementById('authGate'); return !g || g.hidden; }));
    await ctx.close(); }

  // 6. Normal visit unchanged
  { const { ctx, page } = await open(browser, base);
    ok('plain visit: no verify call', !(await page.evaluate(() => window.__verified)));
    ok('plain visit: sign-in sheet, no error', /welcome back|sign in|log in/i.test(await heading(page)) && !(await errText(page)), await heading(page));
    await ctx.close(); }

  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
