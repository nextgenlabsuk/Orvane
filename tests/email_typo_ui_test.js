// Sign-up email typo check (0.38.3): "Did you mean …?" before a confirmation email is sent.   Run: node tests/email_typo_ui_test.js
// Serves the whole repository from its root (real /app/ path) with the REAL config and a stand-in for the Supabase library.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const STANDALONE = () => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q); };
const STUB = `
const user = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', email: 'test@example.com' };
let session = localStorage.getItem('stub:session') ? { user } : null; const listeners = [];
const q = () => { const o = new Proxy({}, { get: (_t, k) => k === 'then' ? (res) => Promise.resolve({ data: [], error: null }).then(res) : (k === 'maybeSingle' || k === 'single') ? () => Promise.resolve({ data: null, error: null }) : () => o }); return o; };
export function createClient() { return {
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: (cb) => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: async ({ password }) => { if (password !== 'correct-horse-1') return { data: null, error: { message: 'Invalid login credentials' } }; session = { user }; localStorage.setItem('stub:session', '1'); setTimeout(() => listeners.forEach((l) => l('SIGNED_IN', session)), 0); return { data: { session }, error: null }; },
    signUp: async ({ email }) => { (window.__signups = window.__signups || []).push(email); return { data: { session: null }, error: null }; },
    signOut: async () => { session = null; localStorage.removeItem('stub:session'); setTimeout(() => listeners.forEach((l) => l('SIGNED_OUT', null)), 0); return { error: null }; },
    resetPasswordForEmail: async (email) => { (window.__resets = window.__resets || []).push(email); return { error: null }; }, updateUser: async () => ({ error: null }),
  },
  from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'none' } }) }) },
}; }`;



async function open(browser, mode) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?mode=${mode}`); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(1500);
  return { ctx, page, errors };
}
let base;
const hint = (page) => page.evaluate(() => { const h = document.getElementById('authEmailHint'); return h && !h.hidden ? h.textContent.replace(/\s+/g, ' ').trim() : ''; });
const signups = (page) => page.evaluate(() => window.__signups || []);
const fillSignup = async (page, email) => { await page.fill('#authName', 'Ajay'); await page.fill('#authEmail', email); await page.fill('#authPass', 'goodpass123'); };

(async () => {
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}/app/`;
  const browser = await chromium.launch();

  { const { ctx, page, errors } = await open(browser, 'signup');
    ok('sign-up form is open', await page.isVisible('#authNameField'));
    await fillSignup(page, 'ajay@gmial.com');
    ok('leaving the email box shows "Did you mean…?"', /Did you mean ajay@gmail\.com\?/.test(await hint(page)), await hint(page));
    await page.click('#authSubmit'); await page.waitForTimeout(800);
    ok('Create account with a typo does NOT send the email yet', (await signups(page)).length === 0 && await page.isVisible('#authEmailHint'));
    await page.screenshot({ path: '/tmp/email_hint.png' });
    await page.click('[data-email-fix]'); await page.waitForTimeout(200);
    ok('"Yes, use that" fixes the address and hides the hint', (await page.inputValue('#authEmail')) === 'ajay@gmail.com' && !(await hint(page)));
    await page.click('#authSubmit'); await page.waitForTimeout(1200);
    ok('…then Create account goes ahead with the fixed address', JSON.stringify(await signups(page)) === '["ajay@gmail.com"]', JSON.stringify(await signups(page)));
    const done = await page.evaluate(() => ({ done: !document.getElementById('authDone').hidden, title: document.getElementById('authDoneTitle').textContent, err: document.getElementById('authError').textContent, sheet: document.getElementById('m-auth').hidden }));
    ok('…and shows Check your email', done.done && done.title === 'Check your email' && !done.err, JSON.stringify(done));
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close(); }

  { const { ctx, page } = await open(browser, 'signup');
    await fillSignup(page, 'me@hotmail.co.ul'); await page.click('#authSubmit'); await page.waitForTimeout(600);
    ok('typo caught on submit even without leaving the box first', /hotmail\.co\.uk/.test(await hint(page)) && (await signups(page)).length === 0, await hint(page));
    await page.click('[data-email-keep]'); await page.waitForTimeout(200);
    ok('"No, mine is right" hides the hint', !(await hint(page)));
    await page.click('#authSubmit'); await page.waitForTimeout(1200);
    ok('…and Create account then sends to the address as typed', JSON.stringify(await signups(page)) === '["me@hotmail.co.ul"]', JSON.stringify(await signups(page)));
    await ctx.close(); }

  { const { ctx, page } = await open(browser, 'signup');
    await fillSignup(page, 'sam@gmail.com'); await page.click('#authSubmit'); await page.waitForTimeout(1200);
    ok('a correct address goes straight through, no hint', !(await hint(page)) && JSON.stringify(await signups(page)) === '["sam@gmail.com"]');
    await ctx.close(); }

  { const { ctx, page } = await open(browser, 'signin');
    await page.fill('#authEmail', 'test@gmial.com'); await page.fill('#authPass', 'x'); await page.click('#authSubmit'); await page.waitForTimeout(800);
    ok('sign in (no email sent) is not interrupted', !(await hint(page)));
    await page.click('#authForgot'); await page.waitForTimeout(400);
    await page.fill('#authEmail', 'test@gmial.com'); await page.click('#authSubmit'); await page.waitForTimeout(600);
    ok('password reset (sends an email) also asks first', /test@gmail\.com/.test(await hint(page)) && !(await page.evaluate(() => (window.__resets || []).length)));
    await page.click('#authSwitch'); await page.waitForTimeout(300);
    ok('switching forms clears an old hint', !(await hint(page)));
    await ctx.close(); }

  await browser.close(); server.close();
  const failed = results.filter((r) => !r).length; console.log(failed ? `${failed} FAILED` : `${results.length}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
