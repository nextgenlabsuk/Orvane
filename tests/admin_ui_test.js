// Admin screen (Settings › Admin): only for accounts the database says are admins.   Run: node tests/admin_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };

const STATS = {
  generated_at: new Date().toISOString(),
  users: { total: 128, today: 3, last_7: 21, last_30: 64, by_day: Array.from({ length: 30 }, (_, i) => ({ day: new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10), n: i % 5 })) },
  active: { day_1: 17, day_7: 52, day_30: 90 },
  premium: { total: 9, monthly: 5, yearly: 1, trial: 2, lifetime: 1, test: 0, cancelling: 1, partners_covered: 4 },
  sharing: { pairs: 11, waiting: 2 },
  features: { tasks: 80, appointments: 40, reminders: 33, bills: 27, shopping: 61, household: 22, income: 19, budget: 6, wellbeing: 12, routines: 5, memories: 8, phone_alerts: 30 },
  ai: { messages_today: 44, messages_7: 310, users_7: 26 },
};

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);

  // A fake client whose answers the test controls. It records every RPC asked.
  const signIn = (isAdmin, statsMode, uid) => page.evaluate(async ({ isAdmin, statsMode, stats, uid }) => {
    const { session } = await import('./js/session.js');
    window.__calls = [];
    session.client = { rpc: async (name) => {
      window.__calls.push(name);
      if (name === 'is_admin') return { data: isAdmin, error: null };
      if (name === 'admin_stats') return statsMode === 'ok' ? { data: stats, error: null } : { data: null, error: { code: '42501', message: 'not_authorised' } };
      return { data: null, error: null };
    } };
    DAYMATE.Store.setSettings({ onboarded: true });
    DAYMATE.Account.authResolved = true; DAYMATE.Account.user = { id: uid, email: 'someone@example.com' };
    window.location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); window.location.hash = '#/more';
  }, { isAdmin, statsMode, stats: STATS, uid });
  const adminRow = () => page.evaluate(() => !!document.querySelector('#view-more a[href="#/more/admin"]'));

  // ---------- a normal user ----------
  await signIn(false, 'refuse', 'user-1'); await page.waitForTimeout(500);
  ok('normal user: is_admin was asked', (await page.evaluate(() => window.__calls)).includes('is_admin'));
  ok('normal user: no Admin row in Settings', !(await adminRow()));
  await page.evaluate(() => { window.location.hash = '#/more/admin'; }); await page.waitForTimeout(400);
  ok('normal user: the admin link shows the Settings landing, not the admin page', await page.evaluate(() => !document.querySelector('.sp-body[data-page="admin"]') && !!document.getElementById('hubSearch')));
  ok('normal user: admin_stats was never asked', !(await page.evaluate(() => window.__calls)).includes('admin_stats'));
  ok('nothing in Settings search finds Admin', await page.evaluate(async () => { const i = document.getElementById('hubSearch'); i.value = 'admin'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 50)); return !document.querySelector('#hubResults a[href="#/more/admin"]'); }));

  // ---------- the admin (new account id, so the app asks again) ----------
  await page.evaluate(() => { DAYMATE.Account.user = null; window.location.hash = '#/home'; }); await page.waitForTimeout(100);
  await page.evaluate(() => { window.location.hash = '#/more'; }); await page.waitForTimeout(200);
  await signIn(true, 'ok', 'owner-1'); await page.waitForTimeout(500);
  ok('admin: Admin row shown in Settings', await adminRow());
  await page.evaluate(() => document.querySelector('#view-more a[href="#/more/admin"]').click()); await page.waitForTimeout(600);
  const body = await page.evaluate(() => (document.querySelector('.sp-body[data-page="admin"]') || {}).textContent || '');
  ok('admin: page opens and loads the numbers', /128/.test(body) && /Sharing pairs/.test(body), body.slice(0, 200));
  ok('admin: Premium breakdown shown', /On free trial\s*2/.test(body) && /Partners covered\s*4/.test(body));
  ok('admin: sign-up chart has 30 bars', (await page.evaluate(() => document.querySelectorAll('.adm-chart .adm-bar').length)) === 30);
  ok('admin: active share worked out (52 of 128 = 41%)', /41% of users/.test(body));
  await page.screenshot({ path: '/tmp/orvane-admin.png', fullPage: true });
  const before = (await page.evaluate(() => window.__calls)).filter((c) => c === 'admin_stats').length;
  await page.evaluate(() => document.querySelector('[data-action="admin-refresh"]').click()); await page.waitForTimeout(300);
  ok('admin: Refresh asks again', (await page.evaluate(() => window.__calls)).filter((c) => c === 'admin_stats').length === before + 1);

  // ---------- the database refuses (e.g. removed from admins since): a clear message, no numbers ----------
  await page.evaluate(() => { DAYMATE.Account.user = null; window.location.hash = '#/home'; }); await page.waitForTimeout(100);
  await page.evaluate(() => { window.location.hash = '#/more'; }); await page.waitForTimeout(200);
  await signIn(true, 'refuse', 'owner-2'); await page.waitForTimeout(400);
  await page.evaluate(() => { window.location.hash = '#/more/admin'; }); await page.waitForTimeout(600);
  const b2 = await page.evaluate(() => (document.querySelector('.sp-body[data-page="admin"]') || {}).textContent || '');
  ok('refused: says the account isn’t an admin and shows no numbers', /isn’t an admin/.test(b2) && !/128/.test(b2), b2.slice(0, 200));

  // ---------- signing out hides it again ----------
  await page.evaluate(() => { DAYMATE.Account.user = null; window.location.hash = '#/home'; }); await page.waitForTimeout(100);
  await page.evaluate(() => { window.location.hash = '#/more'; }); await page.waitForTimeout(300);
  ok('signed out: no Admin row', !(await adminRow()));

  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
