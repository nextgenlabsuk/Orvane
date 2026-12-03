// Privacy: one account's data must never show for the next account on the same device.   Run: node tests/privacy_isolation_test.js
// Stand-in Supabase library (no network). Uses made-up data only.
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const STUB = `
const mk = () => { const u = localStorage.getItem('stub:uid') || 'A'; return { id: u === 'B' ? 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' : 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: u.toLowerCase() + '@example.com' }; }; let user = mk();
let session = localStorage.getItem('stub:session') ? { user } : null; const listeners = [];
const q = () => { const o = new Proxy({}, { get: (_t, k) => k === 'then' ? (res) => Promise.resolve({ data: [], error: null }).then(res) : (k === 'maybeSingle' || k === 'single') ? () => Promise.resolve({ data: null, error: null }) : () => o }); return o; };
export function createClient() { return {
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: (cb) => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: async ({ email, password }) => { localStorage.setItem('stub:uid', /^b@/.test(email) ? 'B' : 'A'); user = mk(); if (password !== 'correct-horse-1') return { data: null, error: { message: 'Invalid login credentials' } }; session = { user }; localStorage.setItem('stub:session', '1'); setTimeout(() => listeners.forEach((l) => l('SIGNED_IN', session)), 0); return { data: { session }, error: null }; },
    signUp: async () => ({ data: { session: null }, error: null }),
    signOut: async () => { session = null; localStorage.removeItem('stub:session'); setTimeout(() => listeners.forEach((l) => l('SIGNED_OUT', null)), 0); return { error: null }; },
    resetPasswordForEmail: async () => ({ error: null }), updateUser: async () => ({ error: null }),
  },
  from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'none' } }) }) },
}; }`;


const SECRET = 'Zebra-Quartz-Private-7731';
async function signIn(page, email) {
  if (!(await page.isVisible('#m-auth'))) await page.click('#gateActions [data-mode=signin]');
  await page.fill('#authEmail', email); await page.fill('#authPass', 'correct-horse-1'); await page.click('#authSubmit'); await page.waitForTimeout(1800);
  if (await page.isVisible('#m-welcome')) { await page.fill('#welcomeName', 'Test'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(600); }
}
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(900);
  const dump = () => page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify(window.DAYMATE.Store.state));
  await signIn(page, 'a@example.com');
  await page.evaluate((s) => { const { Store } = window.DAYMATE; Store.add('tasks', { title: s, priority: 'medium', category: 'personal', repeat: '', date: new Date().toISOString().slice(0, 10), time: '', completed: false, completedOn: '', completedAt: '' }); Store.add('shopping', { name: s + ' item', checked: false }); Store.add('household', { kind: 'note', title: s, text: s }); }, SECRET);
  ok('account A: its own data is visible to A', (await dump()).includes(SECRET));
  await page.evaluate(() => { const b = document.createElement('button'); b.id = 'tmpSignOut'; b.dataset.action = 'sign-out'; document.body.appendChild(b); }); await page.evaluate(() => document.getElementById('tmpSignOut').click()); await page.waitForTimeout(2000);
  if (await page.isVisible('#m-confirm')) { await page.click('#confirmOk'); await page.waitForTimeout(1200); }
  ok('after sign-out: the gate is back', await page.isVisible('#authGate'));
  ok('after sign-out: none of A’s data is in the page state or browser storage', !(await dump()).includes(SECRET));
  await signIn(page, 'b@example.com');
  ok('account B signed in', (await page.evaluate(() => window.DAYMATE.Account.user && window.DAYMATE.Account.user.email)) === 'b@example.com');
  ok('account B sees none of A’s tasks, shopping or household notes', !(await dump()).includes(SECRET));
  ok('B’s dashboard text has nothing of A', !(await page.evaluate(() => document.body.innerText)).includes(SECRET));
  // service worker / cache storage holds only the app shell
  const keys = await page.evaluate(async () => { const out = []; for (const n of await caches.keys()) { const c = await caches.open(n); for (const r of await c.keys()) out.push(r.url); } return out; });
  ok('browser cache holds only app files (no account or API responses)', keys.every((u) => /localhost/.test(u) && !/supabase\.co|\/rest\/v1|\/auth\/v1|\/functions\/v1/.test(u)), keys.filter((u) => /supabase\.co|\/rest\/v1|\/auth\/v1|\/functions\/v1/.test(u)).join(','));
  ok('the website page never touches the app’s account storage', await (async () => { const lp = await ctx.newPage(); await lp.goto(base.replace('/app/', '/')); await lp.waitForTimeout(500);
    const r = await lp.evaluate(() => ({ scripts: [...document.scripts].map((s) => s.src + s.textContent).join(' ') })); await lp.close(); return !/supabase|localStorage\.getItem\(['"]daymate:(u|store)/i.test(r.scripts); })());
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
