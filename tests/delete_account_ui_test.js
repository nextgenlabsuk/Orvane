// Account deletion UI: the app only signs out and wipes the device after the server really deleted the account.   Run: node tests/delete_account_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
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
  from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async (name) => { if (name !== 'delete-account') return { data: null, error: null }; const m = localStorage.getItem('stub:del') || 'ok'; window.__delCalls = (window.__delCalls || 0) + 1;
    if (m === 'ok') { localStorage.removeItem('stub:session'); return { data: { ok: true }, error: null }; }
    if (m === 'sub') return { data: null, error: { context: { json: async () => ({ error: 'subscription_active', message: 'Cancel it first. Nothing has been deleted.', manage_url: 'https://apps.apple.com/account/subscriptions' }) } } };
    if (m === 'check') return { data: null, error: { context: { json: async () => ({ error: 'billing_check_failed', message: 'We could not confirm your subscription. Nothing has been deleted.' }) } } };
    return { data: null, error: { context: { json: async () => ({ error: 'could not delete account' }) } } }; } },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'none' } }) }) },
}; }`;


async function run(browser, base, mode) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript((m) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('stub:session', '1'); localStorage.setItem('stub:del', m); localStorage.setItem('daymate:lastUser', JSON.stringify({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', email: 'test@example.com' })); } } catch (_) {} }, mode);
  const page = await ctx.newPage(); await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(1000);
  if (await page.isVisible('#m-welcome')) { await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(500); }
  await page.evaluate(() => window.DAYMATE.Store.add('tasks', { title: 'Keep me', priority: 'medium', category: 'personal', repeat: '', date: new Date().toISOString().slice(0, 10), time: '', completed: false, completedOn: '', completedAt: '' }));
  await page.evaluate(() => { const b = document.createElement('button'); b.id = 'tmpDel'; b.dataset.action = 'delete-account'; document.body.appendChild(b); b.click(); });
  await page.waitForSelector('#m-confirm:not([hidden])'); await page.click('#confirmOk'); await page.waitForTimeout(1800);
  return { ctx, page };
}
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/`;
  const browser = await chromium.launch();
  { const { ctx, page } = await run(browser, base, 'ok');
    ok('server deleted the account → signed out to the log-in gate', await page.isVisible('#authGate')); ok('…and the server was asked exactly once', (await page.evaluate(() => window.__delCalls)) === 1); await ctx.close(); }
  { const { ctx, page } = await run(browser, base, 'sub');
    const t = await page.textContent('#confirmTitle'), m = await page.textContent('#confirmText');
    ok('active store subscription: a clear dialog explains why nothing was deleted', await page.isVisible('#m-confirm') && /Cancel your subscription first/.test(t) && /Nothing has been deleted/.test(m));
    ok('…with a Manage subscription button', /Manage subscription/.test(await page.textContent('#confirmOk')));
    ok('…and the person is still signed in with their data intact', !(await page.isVisible('#authGate')) && (await page.evaluate(() => JSON.stringify(window.DAYMATE.Store.state).includes('Keep me'))));
    await page.evaluate(() => { window.__opened = null; window.open = (u) => { window.__opened = u; }; }); await page.click('#confirmOk'); await page.waitForTimeout(300);
    ok('Manage subscription opens the store’s subscription page', (await page.evaluate(() => window.__opened)) === 'https://apps.apple.com/account/subscriptions'); await ctx.close(); }
  { const { ctx, page } = await run(browser, base, 'check');
    ok('could-not-confirm: dialog says nothing was deleted; still signed in with data', await page.isVisible('#m-confirm') && /couldn.t confirm/i.test(await page.textContent('#confirmTitle')) && !(await page.isVisible('#authGate')) && (await page.evaluate(() => JSON.stringify(window.DAYMATE.Store.state).includes('Keep me')))); await ctx.close(); }
  { const { ctx, page } = await run(browser, base, 'boom');
    ok('any other failure: still signed in, data intact, a try-again message (no raw error text)', !(await page.isVisible('#authGate')) && (await page.evaluate(() => JSON.stringify(window.DAYMATE.Store.state).includes('Keep me'))) && /Couldn.t delete your account/.test(await page.evaluate(() => document.body.innerText))); await ctx.close(); }
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
