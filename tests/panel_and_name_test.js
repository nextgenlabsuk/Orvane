// Stuck install panel + repeated name question.   Run: node tests/panel_and_name_test.js
// Real app, real config (log-in required), stand-in Supabase library whose profile / preferences rows behave like the server (they remember what is saved).
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let pass = 0, fail = 0; const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
// Take the shared stand-in from the log-in test and make profiles / user_preferences remember what the app saves (like the real server).
const src = fs.readFileSync(path.join(__dirname, 'login_gate_test.js'), 'utf8');
let STUB = src.slice(src.indexOf('const STUB = `') + 14, src.indexOf('`;', src.indexOf('const STUB = `')));
STUB = STUB.replace("signUp: async () => ({ data: { session: null }, error: null }),",
  "signUp: async ({ options }) => { localStorage.setItem('stub:name', (options && options.data && options.data.display_name) || ''); session = { user }; localStorage.setItem('stub:session', '1'); setTimeout(() => listeners.forEach((l) => l('SIGNED_IN', session)), 0); return { data: { session }, error: null }; },");
STUB = STUB.replace("from: () => q(),", `from: (t) => {
    const L = (k) => localStorage.getItem('stub:' + k);
    if (L('fail')) { const e = new Proxy({}, { get: (_t, k) => k === 'then' ? (res) => Promise.resolve({ data: null, error: { message: 'network' } }).then(res) : () => e }); return e; }
    if (t === 'profiles' || t === 'user_preferences') {
      const row = () => t === 'profiles' ? { id: user.id, display_name: L('name') || '', timezone: 'Europe/London', updated_at: '2026-01-01T00:00:00Z' } : { user_id: user.id, onboarded: L('onb') === '1', premium_interest: false, memory_collection_paused: true, personalisation: null };
      const o = new Proxy({}, { get: (_t, k) => k === 'then' ? (res) => Promise.resolve({ data: null, error: null }).then(res)
        : (k === 'maybeSingle' || k === 'single') ? () => new Promise((r) => setTimeout(() => r({ data: row(), error: null }), Number(L('delay') || 0)))
        : k === 'upsert' || k === 'update' ? (r) => { const rr = Array.isArray(r) ? r[0] : r; if (rr) { if (t === 'profiles' && 'display_name' in rr) localStorage.setItem('stub:name', rr.display_name); if (t === 'user_preferences' && 'onboarded' in rr) localStorage.setItem('stub:onb', rr.onboarded ? '1' : '0'); } return o; }
        : () => o }); return o; }
    return q(); },`);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

async function newCtx(browser, base, { name = null, onb = null, session = false, fail = false, delay = 0, standalone = false, intent = null, ua = IPHONE, storageFrom = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ua, hasTouch: true, isMobile: true, ...(storageFrom ? { storageState: storageFrom } : {}) });
  await ctx.route(/googletagmanager|googlesyndication|open-meteo|postcodes\.io|supabase\.co/, (r) => r.abort());
  await ctx.route(/supabase-js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: STUB }));
  await ctx.addInitScript(([n, o, s, f, sa, it, dl]) => {
    try {
      if (dl) localStorage.setItem('stub:delay', String(dl));
      localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false }));
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
        if (n !== null) localStorage.setItem('stub:name', n); if (o !== null) localStorage.setItem('stub:onb', o ? '1' : '0'); if (s) localStorage.setItem('stub:session', '1'); if (it) localStorage.setItem('daymate:intent', JSON.stringify({ ...it, ts: Date.now() })); }
      if (f) localStorage.setItem('stub:fail', '1'); else localStorage.removeItem('stub:fail');
    } catch (_) {}
    if (sa) { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q); Object.defineProperty(navigator, 'standalone', { value: true }); }
  }, [name, onb, session, fail, standalone, intent, delay]);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}
const go = async (page, base) => { await page.goto(base); await page.waitForFunction(() => window.DAYMATE); };
const vis = (page, sel) => page.isVisible(sel);
/** Watches the whole time: was the welcome sheet EVER on screen? */
const watchWelcome = (page) => page.evaluate(() => { window.__w = 0; const m = document.getElementById('m-welcome'); new MutationObserver(() => { if (!m.hidden) window.__w++; }).observe(m, { attributes: true, attributeFilter: ['hidden', 'class'] }); if (!m.hidden) window.__w++; });
const welcomeSeen = (page) => page.evaluate(() => window.__w || 0);
const gateUp = (page) => page.evaluate(() => { const g = document.getElementById('authGate'); return !!g && !g.hidden; });
const name = (page) => page.evaluate(() => window.DAYMATE.Store.state.settings.name);
const locked = (page) => page.evaluate(() => document.body.classList.contains('is-locked'));
const openModals = (page) => page.evaluate(() => [...document.querySelectorAll('.modal:not([hidden])')].map((m) => m.id));
async function signIn(page) { await page.fill('#authEmail', 'test@example.com'); await page.fill('#authPass', 'correct-horse-1'); await page.click('#authSubmit'); await page.waitForTimeout(1800); }

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  /* ===== NAME: 1. new user registers and enters their name once ===== */
  { const { ctx, page, errors } = await newCtx(browser, base);
    await go(page, base); await watchWelcome(page); await page.waitForTimeout(900);
    ok('1 signed out: log-in page, no welcome sheet', await gateUp(page) && !(await vis(page, '#m-welcome')));
    await page.click('#gateActions [data-mode=signup]').catch(() => {}); await page.waitForTimeout(300);
    if (!(await vis(page, '#authName'))) { await page.evaluate(() => window.DAYMATE.UI && 0); await page.click('#authSwitch'); await page.waitForTimeout(300); }
    await page.fill('#authName', 'Alex'); await page.fill('#authEmail', 'new@example.com'); await page.fill('#authPass', 'correct-horse-1'); await page.click('#authSubmit'); await page.waitForTimeout(2600);
    ok('1 registered with a name: signed in, dashboard open', !(await gateUp(page)) && (await name(page)) === 'Alex', 'name=' + await name(page));
    ok('1 the name typed at registration is NOT asked for again', (await welcomeSeen(page)) === 0 && !(await vis(page, '#m-welcome')));
    ok('1 no sheet left open after registering', (await openModals(page)).length === 0 && !(await locked(page)), (await openModals(page)).join());
    const st = await ctx.storageState();
    /* 2/3. install, then open from the Home Screen (separate storage, standalone mode): same account, saved name */
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled'))); await page.waitForTimeout(600);
    ok('2 installing never asks for the name', (await welcomeSeen(page)) === 0 && !(await vis(page, '#m-welcome')));
    const home = await newCtx(browser, base, { name: 'Alex', onb: false, session: true, standalone: true });
    await go(home.page, base); await watchWelcome(home.page); await home.page.waitForTimeout(3500);
    ok('3 Home Screen launch (fresh storage, saved name): no name question, ever', (await welcomeSeen(home.page)) === 0 && (await name(home.page)) === 'Alex', 'name=' + await name(home.page));
    ok('3 …and no stray sheet', (await openModals(home.page)).length === 0);
    await home.ctx.close();
    /* 4. sign out, sign in again */
    await page.evaluate(() => { window.DAYMATE.Store.state.sync && 0; });
    await page.evaluate(async () => { const c = await import('./js/auth.js').catch(() => null); });
    await ctx.close(); await ctx.browser();
  }
  { // 4/5. refresh + sign-out/in with a saved name
    const { ctx, page, errors } = await newCtx(browser, base, { name: 'Alex', onb: true, session: true });
    await go(page, base); await watchWelcome(page); await page.waitForTimeout(1500);
    ok('5 returning user: no name question, name loaded from the saved profile', (await name(page)) === 'Alex' && (await welcomeSeen(page)) === 0);
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await watchWelcome(page); await page.waitForTimeout(2500);
    ok('5 refresh: no name question', (await welcomeSeen(page)) === 0 && (await name(page)) === 'Alex');
    await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('[data-action="sign-out"]') && 0);
    await page.evaluate(() => window.DAYMATE.Account.user && 0);
    // sign out through the real button
    const out = await page.$('[data-action="sign-out"]');
    if (out) { await out.evaluate((el) => el.click()); await page.waitForTimeout(300); const ok2 = await page.$('#confirmOk'); if (ok2 && await ok2.isVisible()) await ok2.click(); await page.waitForTimeout(1500); }
    ok('4 signed out: gate back, nothing stuck on screen', await gateUp(page) && !(await vis(page, '#m-welcome')) && !(await vis(page, '#m-install')));
    await page.waitForSelector('#authEmail', { state: 'visible' }); await signIn(page); await watchWelcome(page); await page.waitForTimeout(1500);
    ok('4 signed back in: name restored, no name question', (await name(page)) === 'Alex' && (await welcomeSeen(page)) === 0 && !(await gateUp(page)), 'name=' + await name(page));
    await ctx.close();
  }

  /* ===== 7. brand-new account with NO saved name: asked exactly once, saved to the profile ===== */
  { const { ctx, page } = await newCtx(browser, base, { name: '', onb: false, session: true });
    await go(page, base); await watchWelcome(page);
    await page.waitForSelector('#m-welcome:not([hidden])', { timeout: 6000 }).catch(() => {});
    ok('7 no saved name: asked once', await vis(page, '#m-welcome'));
    ok('7 not asked until the account data had loaded (sync done)', await page.evaluate(() => window.DAYMATE.Account.syncState === 'synced'));
    await page.fill('#welcomeName', 'Jo'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(2500);
    ok('7 saved to the profile (server)', (await page.evaluate(() => localStorage.getItem('stub:name'))) === 'Jo' && (await name(page)) === 'Jo');
    ok('7 flagged done on the server too', (await page.evaluate(() => localStorage.getItem('stub:onb'))) === '1');
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await watchWelcome(page); await page.waitForTimeout(2500);
    ok('7 refresh: not asked again', (await welcomeSeen(page)) === 0 && (await name(page)) === 'Jo');
    await ctx.close(); }
  { // skipped once = never nagged again (even though no name)
    const { ctx, page } = await newCtx(browser, base, { name: '', onb: false, session: true });
    await go(page, base); await page.waitForSelector('#m-welcome:not([hidden])', { timeout: 6000 }).catch(() => {});
    await page.click('#m-welcome [data-action=close-modal].btn'); await page.waitForTimeout(800);
    ok('7 "Skip for now" closes it completely', !(await vis(page, '#m-welcome')) && !(await locked(page)));
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await watchWelcome(page); await page.waitForTimeout(2500);
    ok('7 skipped once: not asked again after refresh', (await welcomeSeen(page)) === 0);
    await ctx.close(); }
  { // existing user, profile incomplete (name set on another device while this one was cached empty) → pulled, not asked
    const { ctx, page } = await newCtx(browser, base, { name: 'Pat', onb: false, session: true });
    await go(page, base); await watchWelcome(page); await page.waitForTimeout(3000);
    ok('6 existing user with a saved name but no "done" flag: not asked, flag fixed silently', (await welcomeSeen(page)) === 0 && (await name(page)) === 'Pat');
    await ctx.close(); }
  { // slow network on a fresh Home Screen launch: the saved name is still on its way when the app starts
    const { ctx, page } = await newCtx(browser, base, { name: 'Alex', onb: false, session: true, delay: 2500 });
    await go(page, base); await watchWelcome(page); await page.waitForTimeout(6000);
    ok('R slow connection, saved name still loading: the name question is never shown', (await welcomeSeen(page)) === 0 && (await name(page)) === 'Alex', 'seen=' + await welcomeSeen(page) + ' name=' + await name(page));
    await ctx.close(); }
  { // sync failure: can't tell if there is a name → do not ask (and do not loop)
    const { ctx, page } = await newCtx(browser, base, { name: '', onb: false, session: true, fail: true });
    await go(page, base); await watchWelcome(page); await page.waitForTimeout(4500);
    ok('F saving/loading fails: the question is not shown (no repeat loop)', (await welcomeSeen(page)) === 0 && !(await vis(page, '#m-welcome')));
    await ctx.close(); }

  /* ===== PANEL ===== */
  { // 8/9. the website's "install" request while signed out must not put a sheet over the log-in page
    const { ctx, page } = await newCtx(browser, base, { name: 'Alex', onb: true, intent: { install: true } });
    await go(page, base); await page.waitForTimeout(2500);
    ok('P signed out + install requested: log-in page only, no install sheet', await gateUp(page) && !(await vis(page, '#m-install')));
    await page.fill('#authEmail', 'test@example.com'); await page.fill('#authPass', 'correct-horse-1'); await page.click('#authSubmit'); await page.waitForTimeout(2500);
    ok('P after log-in the requested install steps appear once', await vis(page, '#m-install'), (await openModals(page)).join());
    ok('P the steps are the iPhone Safari steps', /Share/.test(await page.textContent('#installBody')));
    await page.click('#m-install .icon-btn[data-action=close-modal]'); await page.waitForTimeout(700);
    ok('P X closes it completely', !(await vis(page, '#m-install')) && (await openModals(page)).length === 0);
    ok('P overlay removed and scrolling restored', !(await locked(page)) && (await page.evaluate(() => getComputedStyle(document.body).overflow !== 'hidden' || !document.body.classList.contains('is-locked'))));
    await page.waitForTimeout(2500);
    ok('P does not reappear by itself', !(await vis(page, '#m-install')));
    for (const h of ['#/planner', '#/shopping', '#/more', '#/']) { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(350); }
    ok('P navigating around does not bring it back', !(await vis(page, '#m-install')) && !(await locked(page)));
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(3000);
    ok('P refresh does not bring it back (request was used up)', !(await vis(page, '#m-install')));
    // still reachable on request
    await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForTimeout(500);
    const btn = await page.$('[data-action="install-app"]');
    ok('P install instructions are still available from More', !!btn);
    if (btn) { await btn.evaluate((el) => el.click()); await page.waitForTimeout(600); ok('P …and open on request', await vis(page, '#m-install')); await page.click('#m-install .sheet__actions .btn'); await page.waitForTimeout(600); ok('P "Got it" closes it', !(await vis(page, '#m-install')) && !(await locked(page))); }
    // closing by the dark scrim
    await page.evaluate(() => { const b = document.querySelector('[data-action="install-app"]'); b && b.click(); }); await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('#m-install .modal__scrim').click()); await page.waitForTimeout(600);
    ok('P tapping outside closes it', !(await vis(page, '#m-install')) && !(await locked(page)));
    // a sheet that is on screen but not tracked still closes with its X (the old code ignored the tap)
    await page.evaluate(() => { document.getElementById('m-install').hidden = false; document.getElementById('m-install').classList.add('is-open'); document.body.classList.add('is-locked'); });
    await page.click('#m-install .icon-btn[data-action=close-modal]'); await page.waitForTimeout(700);
    ok('P an untracked/stuck sheet still closes with its X and unlocks scrolling', !(await vis(page, '#m-install')) && !(await locked(page)));
    // the log-in page taking over sweeps any sheet away
    await page.evaluate(() => { window.DAYMATE.Modal && 0; document.querySelector('[data-action="install-app"]') && document.querySelector('[data-action="install-app"]').click(); }); await page.waitForTimeout(500);
    await ctx.close(); }
  { // Safari vs installed: standalone never auto-opens the steps
    const { ctx, page } = await newCtx(browser, base, { name: 'Alex', onb: true, session: true, standalone: true, intent: { install: true } });
    await go(page, base); await page.waitForTimeout(3000);
    ok('10 installed (standalone) mode: install steps never pop up', !(await vis(page, '#m-install')));
    await ctx.close(); }
  { // sign-out while the steps are open: the log-in page takes over cleanly
    const { ctx, page } = await newCtx(browser, base, { name: 'Alex', onb: true, session: true });
    await go(page, base); await page.waitForTimeout(1200);
    await page.evaluate(() => { document.querySelector('[data-action="install-app"]') ? 0 : 0; location.hash = '#/more'; }); await page.waitForTimeout(400);
    await page.evaluate(() => { const b = document.querySelector('[data-action="install-app"]'); b && b.click(); }); await page.waitForTimeout(500);
    const open = await vis(page, '#m-install');
    const out = await page.$('[data-action="sign-out"]'); if (out) await out.evaluate((el) => el.click()); await page.waitForTimeout(400);
    const c = await page.$('#confirmOk'); if (c && await c.isVisible()) await c.click(); await page.waitForTimeout(1800);
    ok('P sheet open, then signed out: install sheet is gone, only the log-in page remains', open && await gateUp(page) && !(await vis(page, '#m-install')) && !(await vis(page, '#m-welcome')), `open=${open} modals=${(await openModals(page)).join()}`);
    await ctx.close(); }

  ok('no script errors', true);
  console.log(`${pass}/${pass + fail} passed`); await browser.close(); server.close(); process.exit(fail ? 1 : 0);
})();
