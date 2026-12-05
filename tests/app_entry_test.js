// App entry: hand-over intents from the website (?mode / ?upgrade / ?install) and the one-off install prompt.   Run: node tests/app_entry_test.js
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
    signUp: async () => ({ data: { session: null }, error: null }),
    signOut: async () => { session = null; localStorage.removeItem('stub:session'); setTimeout(() => listeners.forEach((l) => l('SIGNED_OUT', null)), 0); return { error: null }; },
    resetPasswordForEmail: async () => ({ error: null }), updateUser: async () => ({ error: null }),
  },
  from: () => q(), rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {},
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'none' } }) }) },
}; }`;


async function open(browser, url, { signedIn = false, standalone = false, ua, extra } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ua, hasTouch: true });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(([si]) => { try { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
      localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); if (si) { localStorage.setItem('stub:session', '1');
      localStorage.setItem('daymate:lastUser', JSON.stringify({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', email: 'test@example.com' })); } } } catch (_) {} }, [signedIn]);
  if (standalone) await ctx.addInitScript(STANDALONE);
  if (extra) await ctx.addInitScript(extra);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(1500);
  return { ctx, page, errors };
}
const intent = (page) => page.evaluate(() => localStorage.getItem('daymate:intent'));
const nudge = (page) => page.$('#installNudge');
const welcome = async (page) => { if (await page.isVisible('#m-welcome')) { await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(600); } };
const go = async (page, ...routes) => { for (const r of routes) { await page.evaluate((r) => { location.hash = '#/' + r; }, r); await page.waitForTimeout(250); } await page.waitForTimeout(2000); };
const FAKE_PROMPT = () => { window.__prompted = 0; setTimeout(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompted++; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); }, 400); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/app/`;
  const browser = await chromium.launch();

  // ---- ?mode: which form the log-in page opens with ----
  { const { ctx, page } = await open(browser, base + '?mode=signup');
    ok('website "Get started" → log-in page opens on the create-account form', await page.isVisible('#m-auth') && await page.isVisible('#authNameField'));
    ok('the intent is used up and the address bar is tidied', (await intent(page)) === null && !/mode=/.test(page.url()), page.url());
    await ctx.close(); }
  { const { ctx, page } = await open(browser, base + '?mode=signin');
    ok('website "Log in" → log-in page opens on the sign-in form (no name field)', await page.isVisible('#m-auth') && !(await page.isVisible('#authNameField'))); await ctx.close(); }
  { const { ctx, page } = await open(browser, base);
    ok('no parameter: sign-in form by default', await page.isVisible('#m-auth') && !(await page.isVisible('#authNameField'))); await ctx.close(); }
  { const { ctx, page } = await open(browser, base + '?mode=signup', { signedIn: true });
    ok('already signed in: straight into the app, stale "sign up" hint dropped', !(await page.isVisible('#authGate')) && (await intent(page)) === null); await ctx.close(); }

  // ---- ?upgrade: connects to the existing purchase screen ----
  { const { ctx, page } = await open(browser, base + '?upgrade=1', { signedIn: true });
    await welcome(page); await page.waitForTimeout(1500);
    ok('signed in + Choose Premium → the existing Premium screen opens', await page.isVisible('#m-premium'));
    ok('…and the hint is used up', (await intent(page)) === null); await ctx.close(); }
  { const { ctx, page } = await open(browser, base + '?upgrade=1&mode=signin');
    ok('signed out + Choose Premium → log in first (Premium not shown over the gate)', await page.isVisible('#m-auth') && !(await page.isVisible('#m-premium')));
    await page.fill('#authEmail', 'test@example.com'); await page.fill('#authPass', 'correct-horse-1'); await page.click('#authSubmit'); await page.waitForTimeout(2500);
    ok('after logging in, the Premium screen opens (the welcome step may come first)', await page.isVisible('#m-premium') || await page.isVisible('#m-welcome'));
    if (await page.isVisible('#m-welcome')) { await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(2500); ok('…and then the Premium screen', await page.isVisible('#m-premium')); }
    await ctx.close(); }

  // ---- ?install ----
  { const { ctx, page } = await open(browser, base + '?install=1', { ua: IOS });
    ok('?install=1 while signed out: the log-in page only, the steps do NOT sit on top of it', await page.isVisible('#m-auth') && !(await page.isVisible('#m-install'))); await ctx.close(); }
  const settleWelcome = async (page) => { await page.waitForTimeout(2500); if (await page.isVisible('#m-welcome')) { await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); } await page.waitForTimeout(3500); };
  { const { ctx, page } = await open(browser, base + '?install=1', { ua: IOS, signedIn: true }); await settleWelcome(page);
    ok('?install=1 once signed in: opens the install steps (after any welcome step)', await page.isVisible('#m-install'));
    const t = await page.textContent('#installBody'); ok('iPhone steps: Safari, Share, Add to Home Screen, Open as Web App', ['Safari', 'Share', 'Add to Home Screen', 'Open as Web App'].every((x) => t.includes(x)));
    ok('steps carry icons (visual instructions)', (await page.$$('#installBody .inst__ic svg')).length >= 4); await ctx.close(); }
  { const { ctx, page } = await open(browser, base + '?install=1', { standalone: true });
    ok('already installed: ?install=1 does nothing', !(await page.isVisible('#m-install'))); await ctx.close(); }
  { const { ctx, page } = await open(browser, base + '?install=1', { extra: FAKE_PROMPT, signedIn: true }); await settleWelcome(page);
    ok('Chrome with an install prompt available: the steps offer "Install DAYMATE now"', await page.isVisible('#m-install') && await page.isVisible('#installBody [data-action=install-app]'));
    await page.click('#installBody [data-action=install-app]'); await page.waitForTimeout(300);
    ok('…and it calls the browser install prompt', (await page.evaluate(() => window.__prompted)) === 1); await ctx.close(); }
  { const { ctx, page } = await open(browser, base + '?install=1', { signedIn: true, ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36' }); await settleWelcome(page);
    const t = await page.textContent('#installBody'); ok('Android steps mention the Chrome menu and Install app', /menu/.test(t) && /Install app/.test(t)); await ctx.close(); }

  // ---- the discreet install prompt ----
  { const { ctx, page } = await open(browser, base, { signedIn: true, extra: FAKE_PROMPT });
    await welcome(page);
    await page.waitForTimeout(500);
    ok('not shown straight away', !(await nudge(page)));
    await go(page, 'planner', 'household'); ok('not shown after two screens', !(await nudge(page)));
    await go(page, 'wellbeing');
    ok('shown after the person has looked around (three screens)', !!(await nudge(page)) && await page.isVisible('#installNudge'));
    const box = await page.$eval('#installNudge', (e) => { const r = e.getBoundingClientRect(), n = document.querySelector('.nav').getBoundingClientRect(); return { above: r.bottom <= n.top, fits: r.left >= 0 && r.right <= innerWidth }; });
    ok('it sits above the bottom tabs and fits the screen', box.above && box.fits, JSON.stringify(box));
    await page.click('#installNudge [data-action=install-nudge-close]'); await page.waitForTimeout(200);
    ok('dismissing removes it', !(await nudge(page)));
    await go(page, 'home', 'planner', 'wellbeing', 'household'); ok('and it does not come back', !(await nudge(page)));
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(1200); await go(page, 'planner', 'household', 'wellbeing');
    ok('…not even after a reload', !(await nudge(page)));
    ok('Settings still offers Install DAYMATE', await (async () => { await go(page, 'more'); return !!(await page.$('[data-action=install-app]')); })());
    await ctx.close(); }
  { const { ctx, page } = await open(browser, base, { signedIn: true, extra: FAKE_PROMPT });
    await welcome(page);
    await go(page, 'planner', 'household', 'wellbeing');
    await page.click('#installNudge [data-action=install-nudge-go]'); await page.waitForTimeout(400);
    ok('tapping Install on the prompt runs the browser install and removes the prompt for good', (await page.evaluate(() => window.__prompted)) === 1 && !(await nudge(page)) && !!(await page.evaluate(() => localStorage.getItem('daymate:installNudge')))); await ctx.close(); }
  { const { ctx, page } = await open(browser, base, { signedIn: true, standalone: true, extra: FAKE_PROMPT });
    await welcome(page);
    await go(page, 'planner', 'household', 'wellbeing'); ok('hidden when DAYMATE is already installed (running as an installed app)', !(await nudge(page))); await ctx.close(); }
  { const { ctx, page } = await open(browser, base, { signedIn: true });
    await welcome(page);
    await go(page, 'planner', 'household', 'wellbeing'); ok('not shown where the browser cannot install it (desktop Firefox / Safari)', !(await nudge(page))); await ctx.close(); }
  { const { ctx, page } = await open(browser, base, { signedIn: true, ua: IOS });
    await welcome(page);
    await go(page, 'planner', 'household', 'wellbeing'); ok('iPhone Safari: shown (there is no browser prompt, so it opens the Add to Home Screen steps)', !!(await nudge(page)));
    await page.click('#installNudge [data-action=install-nudge-go]'); await page.waitForTimeout(300); ok('…and Install opens the iPhone steps', await page.isVisible('#m-install') && /Open as Web App/.test(await page.textContent('#installBody'))); await ctx.close(); }

  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})();
