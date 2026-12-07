// Premium shared through a sharing circle: the plan, adverts and the Premium screen.   Run: node tests/sharing_premium_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  const R = await page.evaluate(async () => {
    const R = {}; const DM = window.DAYMATE; const { Account } = DM; const { describePlan } = await import('./js/billing.js');
    const members = [{ id: 'me', name: 'Hazel', me: true }, { id: 'p', name: 'Luke', me: false }];
    const free = { plan: 'free', status: 'active', source: 'default', currentPeriodEnd: '' };
    Account.configured = true; Account.user = { id: 'me', email: 'h@x.test' }; Account.entitlement = free;
    Account.circle = { id: 'c1', members, inviteExpiresAt: '', partnerPremium: false };
    R.plain = [Account.getPlan(), Account.sharedPremium(), Account.showUpsell()].join();
    Account.circle = { id: 'c1', members, inviteExpiresAt: '', partnerPremium: true };
    R.shared = [Account.getPlan(), Account.ownPlan(), Account.sharedPremium(), Account.showUpsell(), Account.planLabel()].join();
    R.describe = JSON.stringify(describePlan(Account));
    R.entitlementUntouched = JSON.stringify(Account.entitlement) === JSON.stringify(free);
    Account.circle = null; R.left = Account.getPlan();
    Account.circle = { id: 'c1', members, inviteExpiresAt: '', partnerPremium: true };
    Account.entitlement = { plan: 'premium', status: 'active', source: 'lifetime', currentPeriodEnd: '' };
    R.ownLifetime = [Account.getPlan(), Account.sharedPremium(), describePlan(Account).lifetime].join();
    Account.user = null; R.signedOut = Account.getPlan();
    // the adverts follow the plan
    const { adsEligible } = await import('./js/ads.js');
    Account.user = { id: 'me', email: 'h@x.test' }; Account.entitlement = free;
    R.adsShared = adsEligible({ user: Account.user, entitlement: Account.entitlement, plan: Account.getPlan(), configured: true, native: false, authResolved: true });
    Account.circle = null;
    R.adsFree = adsEligible({ user: Account.user, entitlement: Account.entitlement, plan: Account.getPlan(), configured: true, native: false, authResolved: true });

    // the flag arrives from the server through a normal sync
    const { createSync } = await import('./js/sync.js'); const { Store, storage } = DM;
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; be.seedUser(UA); be.seedUser(UB);
    const inv = (await be.client(UA).rpc('circle_create_invite')).data; await be.client(UB).rpc('circle_join', { p_code: inv.code });
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UB) + ':t')); Store.setTracking(true);
    const sync = createSync({ client: be.client(UB), user: { id: UB, email: 'b@x.test' }, DM });
    be.partnerPremium = false; await sync.sync(); R.flagOff = !!(Account.circle && Account.circle.partnerPremium);
    be.partnerPremium = true; await sync.sync(); R.flagOn = !!(Account.circle && Account.circle.partnerPremium);
    be.partnerPremium = false; await sync.sync(); R.flagOffAgain = !!(Account.circle && Account.circle.partnerPremium);
    sync.stop();
    return R;
  });
  ok('with nothing shared a Free person stays Free and sees the upgrade advert', R.plain === 'free,false,true', R.plain);
  ok('Premium through the circle: Premium, own plan still Free, no upgrade advert', R.shared === 'premium,free,true,false,Premium', R.shared);
  ok('the Premium screen says where it comes from and offers no subscription management', JSON.parse(R.describe).line === "Premium through Luke's plan" && JSON.parse(R.describe).canManage === false, R.describe);
  ok('the person\'s own entitlement is never rewritten', R.entitlementUntouched);
  ok('leaving the circle: back to Free', R.left === 'free');
  ok('own lifetime Premium is untouched by sharing', R.ownLifetime === 'premium,false,true', R.ownLifetime);
  ok('signed out is always Free', R.signedOut === 'free');
  ok('no adverts while Premium through the circle; adverts return when it ends', R.adsShared === false && R.adsFree === true, JSON.stringify([R.adsShared, R.adsFree]));
  ok('the flag arrives with a sync and goes away with a sync', R.flagOff === false && R.flagOn === true && R.flagOffAgain === false, JSON.stringify([R.flagOff, R.flagOn, R.flagOffAgain]));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
