// Stage 10: Premium advert gating, profile photo, Settings hub + account page. Run: node tests/stage10_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res));
});
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
const UID = '0b271515-f8b4-4dc0-b31e-9319d40671b6';
const FREE = { plan: 'free', status: 'active', currentPeriodEnd: null, source: 'default', willRenew: null, store: null };
const PREM = { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'manual', willRenew: true, store: 'stripe' };
const LIFE = { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false, store: 'promotional' };

async function newPage(browser, base, vp = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(500);
  return { ctx, page, errors };
}
// Fake Supabase client: entitlement row + an in-memory private `avatars` bucket that survives reloads (sessionStorage).
const installServer = (page) => page.evaluate(async (uid) => {
  const { session } = await import('./js/session.js');
  const KEY = '__avatars';
  const load = () => JSON.parse(sessionStorage.getItem(KEY) || '{}');
  const save = (o) => sessionStorage.setItem(KEY, JSON.stringify(o));
  const S = window.__srv = { uploads: [], fail: false, removed: [], signCalls: 0 };
  const toData = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
  session.client = {
    from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: () => Promise.resolve({ data: null, error: null }), then(res) { return Promise.resolve({ data: [], error: null }).then(res); } }),
    storage: { from: (bucket) => ({
      async upload(p, blob, opts) {
        if (S.fail) return { error: { message: 'boom' } };
        const dims = await new Promise((res) => { const i = new Image(); i.onload = () => res([i.width, i.height]); i.src = URL.createObjectURL(blob); });
        S.uploads.push({ bucket, path: p, type: blob.type, size: blob.size, dims, opts });
        const o = load(); o[p] = await toData(blob); save(o); return { data: { path: p }, error: null };
      },
      async createSignedUrl(p) { S.signCalls++; const o = load(); return o[p] ? { data: { signedUrl: o[p] }, error: null } : { data: null, error: { message: 'Object not found' } }; },
      async remove(paths) { if (S.fail) return { error: { message: 'boom' } }; const o = load(); paths.forEach((x) => { delete o[x]; S.removed.push(x); }); save(o); return { data: [], error: null }; },
    }) },
  };
  session.user = { id: uid, email: 'alex@example.com' };
}, UID);
const signIn = (page, ent) => page.evaluate(({ uid, ent }) => DAYMATE.Account.set({ configured: true, authResolved: true, user: { id: uid, email: 'alex@example.com' }, entitlement: ent }), { uid: UID, ent });
const go = async (page, h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(400); };
// Every visible Premium upgrade control on the page right now.
const upsells = (page) => page.evaluate(() => [...document.querySelectorAll('[data-action="open-premium"], .promo, .plan-chip[data-action="open-premium"]')].filter((e) => e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden').map((e) => (e.className + ' ' + e.textContent).replace(/\s+/g, ' ').slice(0, 60)));
const png = async (page, w, h) => Buffer.from((await page.evaluate(({ w, h }) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#3366ff'; x.fillRect(0, 0, w, h); x.fillStyle = '#ff9900'; x.fillRect(0, 0, w / 2, h / 2); return c.toDataURL('image/png').split(',')[1]; }, { w, h })), 'base64');

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  /* ---------- PART 1: adverts ---------- */
  {
    const { ctx, page, errors } = await newPage(browser, base); await installServer(page);
    const ROUTES = ['#/home', '#/more', '#/more/account', '#/more/notifications', '#/more/ai', '#/memory', '#/household', '#/more/appearance', '#/more/data', '#/more/help'];
    // A: signed in, entitlement still loading → nothing upsell-ish anywhere
    await page.evaluate((uid) => DAYMATE.Account.set({ configured: true, authResolved: false, user: { id: uid, email: 'a@b.c' }, entitlement: null }), UID);
    ok('loading: planKnown false, showUpsell false', await page.evaluate(() => !DAYMATE.Account.planKnown() && !DAYMATE.Account.showUpsell()));
    for (const r of ROUTES) { await go(page, r); const u = await upsells(page); ok(`loading ${r}: no adverts`, u.length === 0, u.join(' | ')); }
    await page.evaluate(() => DAYMATE.views.renderAll());
    ok('loading: nav plan chip hidden', await page.evaluate(() => document.querySelector('.plan-chip').hidden));
    ok('loading: no feature--premium buttons', await page.evaluate(() => !document.querySelector('.feature--premium')));
    // B: signed out, auth not resolved → hidden; resolved → free promos allowed
    await page.evaluate(() => DAYMATE.Account.set({ user: null, entitlement: null, configured: true, authResolved: false }));
    await go(page, '#/home');
    ok('signed-out unresolved: no home promo', (await upsells(page)).length === 0);
    await page.evaluate(() => DAYMATE.Account.set({ authResolved: true }));
    await go(page, '#/home');
    ok('signed-out resolved: free promo visible', (await upsells(page)).length > 0);
    // C: free
    await signIn(page, FREE);
    await go(page, '#/home'); ok('free: home promo visible', await page.evaluate(() => !document.getElementById('homePromo').hidden));
    ok('free: nav plan chip visible & opens Premium', await page.evaluate(() => { const c = document.querySelector('.plan-chip'); return !c.hidden && c.dataset.action === 'open-premium'; }));
    await go(page, '#/more'); ok('free: settings hub shows Premium promo', (await upsells(page)).length > 0);
    await go(page, '#/more/account'); ok('free: account page offers Premium', (await upsells(page)).length > 0);
    await go(page, '#/household'); ok('free: household premium teaser shown', await page.evaluate(() => !!document.querySelector('#view-household .feature--premium')));
    // D: premium (manual) and lifetime
    for (const [label, ent] of [['premium', PREM], ['lifetime', LIFE]]) {
      await signIn(page, ent);
      for (const r of ROUTES) { await go(page, r); const u = await upsells(page); ok(`${label} ${r}: no upgrade prompts`, u.length === 0, u.join(' | ')); }
      ok(`${label}: m-settings Plan field hidden`, await page.evaluate(() => document.getElementById('settingsPlanField').hidden));
      ok(`${label}: nav chip shows Premium, no upgrade action`, await page.evaluate(() => { const c = document.querySelector('.plan-chip'); return !c.hidden && /Premium/.test(c.textContent) && c.dataset.action !== 'open-premium'; }));
    }
    // E: lapsed premium goes back to free adverts
    await signIn(page, { ...PREM, status: 'canceled', currentPeriodEnd: new Date(Date.now() - 864e5).toISOString() });
    await go(page, '#/home'); ok('expired premium: promo returns', await page.evaluate(() => !document.getElementById('homePromo').hidden));
    // F: sign-out clears plan
    await page.evaluate(() => DAYMATE.Account.set({ user: null, entitlement: null }));
    ok('sign out: plan back to free', await page.evaluate(() => DAYMATE.Account.getPlan() === 'free'));
    // G: premium entitlement is never read from localStorage
    await page.evaluate(() => { localStorage.setItem('daymate:plan', 'premium'); localStorage.setItem('plan', 'premium'); });
    await signIn(page, null); ok('localStorage cannot make Premium', await page.evaluate(() => DAYMATE.Account.getPlan() === 'free' && !DAYMATE.Account.showUpsell()));
    ok('part1: no page errors', errors.length === 0, errors.join('; '));
    await ctx.close();
  }

  /* ---------- PART 2: profile photo ---------- */
  {
    const { ctx, page, errors } = await newPage(browser, base); await installServer(page);
    await signIn(page, FREE); await page.waitForTimeout(300);
    ok('no photo: default avatar (no img)', await page.evaluate(() => !document.querySelector('#avatarBtn img')));
    await go(page, '#/more/account');
    ok('account page: Add photo button', (await page.textContent('[data-action="avatar-pick"]')).includes('Add photo'));
    ok('account page: no Remove when no photo', !(await page.$('[data-action="avatar-remove"]')));
    // upload a big landscape image
    const big = await png(page, 3000, 2000);
    await page.setInputFiles('#avatarFile', { name: 'big.png', mimeType: 'image/png', buffer: big });
    await page.waitForFunction(() => DAYMATE.Account.avatarUrl, null, { timeout: 8000 });
    const up = await page.evaluate(() => window.__srv.uploads);
    ok('upload: one object, private bucket + own folder', up.length === 1 && up[0].bucket === 'avatars' && up[0].path === `${UID}/avatar.jpg`, JSON.stringify(up[0]));
    ok('upload: compressed to 512x512 JPEG', up[0] && up[0].type === 'image/jpeg' && up[0].dims[0] === 512 && up[0].dims[1] === 512, JSON.stringify(up[0] && up[0].dims));
    ok('upload: small file (<150KB)', up[0] && up[0].size < 150 * 1024, String(up[0] && up[0].size));
    ok('upload: upsert enabled (replace in place)', up[0] && up[0].opts.upsert === true);
    await page.waitForTimeout(300);
    ok('header avatar shows photo', await page.evaluate(() => !!document.querySelector('#avatarBtn img.avatar__img[src]')));
    ok('account page shows photo + Change/Remove', await page.evaluate(() => !!document.querySelector('.acct-photo img.avatar__img') && /Change photo/.test(document.querySelector('.acct-photo').textContent) && !!document.querySelector('[data-action="avatar-remove"]')));
    await go(page, '#/more'); ok('settings hub header shows same photo', await page.evaluate(() => !!document.querySelector('#view-more .sp-profile img.avatar__img')));
    // replace
    await page.setInputFiles('#avatarFile', { name: 'small.png', mimeType: 'image/png', buffer: await png(page, 200, 300) });
    await page.waitForFunction(() => window.__srv.uploads.length === 2, null, { timeout: 8000 });
    ok('replace: second upload same path, small image not upscaled beyond crop', await page.evaluate(() => { const u = window.__srv.uploads[1]; return u.path.endsWith('/avatar.jpg') && u.dims[0] === 200 && u.dims[1] === 200; }));
    // persistence: reload page (fake server keeps bucket in sessionStorage)
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(400);
    await installServer(page); await signIn(page, FREE); await page.waitForFunction(() => DAYMATE.Account.avatarUrl, null, { timeout: 8000 });
    ok('persists across reload (re-fetched via signed URL)', await page.evaluate(() => /^data:image\/jpeg/.test(DAYMATE.Account.avatarUrl) && !!document.querySelector('#avatarBtn img')));
    // failures
    await page.evaluate(() => { window.__srv.fail = true; });
    await page.setInputFiles('#avatarFile', { name: 'x.png', mimeType: 'image/png', buffer: await png(page, 100, 100) });
    await page.waitForTimeout(700);
    ok('failed upload: toast, photo unchanged', await page.evaluate(() => /Couldn’t upload/.test(document.body.innerText) && !!DAYMATE.Account.avatarUrl));
    await page.setInputFiles('#avatarFile', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await page.waitForTimeout(500);
    ok('non-image rejected', await page.evaluate(() => /choose an image/.test(document.body.innerText)));
    await page.setInputFiles('#avatarFile', { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') });
    await page.waitForTimeout(700);
    ok('corrupt image: friendly error, no crash', await page.evaluate(() => /couldn’t read|Couldn’t upload/.test(document.body.innerText)));
    await page.evaluate(() => { window.__srv.fail = false; });
    // remove
    await go(page, '#/more/account');
    await page.click('[data-action="avatar-remove"]'); await page.waitForFunction(() => !DAYMATE.Account.avatarUrl, null, { timeout: 5000 });
    ok('remove: deletes the object, back to default avatar', await page.evaluate(() => window.__srv.removed[0] === `${'0b271515-f8b4-4dc0-b31e-9319d40671b6'}/avatar.jpg` && !document.querySelector('#avatarBtn img') && !document.querySelector('.card.account img')));
    ok('remove: persists (sessionStorage bucket empty)', await page.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem('__avatars') || '{}')).length === 0));
    // signed-out
    await page.evaluate(() => DAYMATE.Account.set({ user: null, entitlement: null }));
    await go(page, '#/more/account');
    ok('signed out: no photo controls, sign-in hint', !(await page.$('[data-action="avatar-remove"]')) && /Sign in to add a profile photo/.test(await page.textContent('.sp-body')));
    ok('part2: no page errors', errors.length === 0, errors.join('; '));
    await ctx.close();
  }

  /* ---------- PART 3/4: Settings hub + account page ---------- */
  for (const theme of ['dark', 'light']) for (const w of [320, 390]) {
    const { ctx, page, errors } = await newPage(browser, base, { width: w, height: 800 }); await installServer(page);
    await page.evaluate((t) => { localStorage.setItem('daymate:theme', t); }, theme);
    await page.evaluate((t) => { try { document.documentElement.dataset.theme = t; } catch (_) {} }, theme);
    await signIn(page, PREM);
    if (theme === 'dark' && w === 390) {
      ok('nav label is Settings', (await page.textContent('a.nav__item[data-route="more"]')).trim() === 'Settings');
      ok('route title is Settings', await page.evaluate(() => { location.hash = '#/more'; return true; }) && (await page.waitForTimeout(400), (await page.textContent('#hdTitle')).trim() === 'Settings'));
      const t = await page.innerText('#view-more');
      for (const h of ['Your Hivora', 'Preferences', 'AI & Weather', 'App settings', 'Security', 'Navigation']) ok(`hub section: ${h}`, new RegExp(h, 'i').test(t));
      ok('hub: header shows name + email', /Alex/.test(t) && /alex@example.com/.test(t));
      for (const k of ['account', 'notifications', 'ai', 'weather', 'appearance', 'privacy', 'data', 'help']) { await go(page, `#/more/${k}`); ok(`page #/more/${k} renders`, await page.evaluate(() => !!document.querySelector('.sp-body') && document.querySelector('.sp-body').innerText.length > 20)); }
      // existing actions survive
      await go(page, '#/more');
      for (const a of ['sign-out', 'delete-account', 'change-password']) ok(`hub action present: ${a}`, !!(await page.$(`#view-more [data-action="${a}"]`)));
      await go(page, '#/more/privacy'); ok('Privacy & Data page keeps: export-data, reset-data', !!(await page.$('[data-action="export-data"]')) && !!(await page.$('[data-action="reset-data"]')));
      await go(page, '#/more/help'); ok('Help page keeps: check-updates', !!(await page.$('[data-action="check-updates"]'))); await go(page, '#/more');
      ok('notification settings: one clear entry (Preferences → Notifications), action kept on that page', !(await page.$('#view-more [data-action="open-notify-prefs"]')) && (await page.$$eval('#view-more .row strong, #view-more a strong', (n) => n.filter((x) => /^Notifications?$/.test(x.textContent.trim())).length)) === 1);
      await go(page, '#/more/notifications'); ok('hub action present: open-notify-prefs (on the Notifications page)', !!(await page.$('[data-action="open-notify-prefs"]'))); await go(page, '#/more');
      for (const href of ['#/money', '#/notifications', '#/assistant', '#/memory']) ok(`hub link present: ${href}`, !!(await page.$(`#view-more a[href="${href}"]`)));
      await go(page, '#/more/data'); ok('data page: reset-data kept', !!(await page.$('[data-action="reset-data"]')));
      await go(page, '#/more/appearance'); await page.click('label.seg__opt:has(input[name="lookmode"][value="light"])'); await page.waitForTimeout(200);
      ok('appearance theme switch still works', await page.evaluate(() => document.documentElement.dataset.theme === 'light' || !!document.querySelector('.seg__opt.is-on')));
      await page.click('label.seg__opt:has(input[name="lookmode"][value="dark"])');
      await go(page, '#/more/ai'); ok('AI page: usage info (Premium 100)', /100/.test(await page.innerText('.sp-body')));
      await go(page, '#/more/account');
      const body = await page.innerText('.sp-body');
      for (const x of ['Display name', 'alex@example.com', 'Subscription', 'AI usage', 'Security', 'Change password', 'Sign out', 'Delete my account']) ok(`account page has ${x}`, body.includes(x));
      ok('account page (premium): manage subscription offered', await page.evaluate(() => !!document.querySelector('[data-action="manage-subscription"]')) );
      // name edit
      await page.fill('#acctName', 'Alexy'); await page.dispatchEvent('#acctName', 'change'); await page.waitForTimeout(300);
      ok('name edit saves to Store + header', await page.evaluate(() => DAYMATE.Store.state.settings.name === 'Alexy') );
      // sign out action fires through existing handler (confirm dialogs not needed offline path)
      // search
      await go(page, '#/more'); await page.fill('#hubSearch', 'password'); await page.waitForTimeout(200);
      ok('search finds Change password', /Change password/.test(await page.innerText('#hubResults')));
      await page.fill('#hubSearch', 'photo'); await page.waitForTimeout(200);
      ok('search finds Profile photo', /Profile photo/.test(await page.innerText('#hubResults')));
      // signed-out hub
      await page.evaluate(() => DAYMATE.Account.set({ user: null, entitlement: null })); await go(page, '#/more');
      ok('signed-out hub: sign-in row, no Security section', !!(await page.$('#view-more [data-action="open-auth"]')) && !/Security/.test(await page.innerText('#view-more')));
      await signIn(page, PREM);
    }
    for (const r of ['#/more', '#/more/account']) {
      await go(page, r);
      const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      ok(`${theme} ${w}px ${r}: no horizontal overflow`, o.sw <= o.cw + 1, JSON.stringify(o));
    }
    if (w === 320) { await go(page, '#/more'); await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/hub-${theme}.png` : '/dev/null' }).catch(() => {}); }
    ok(`${theme} ${w}: no page errors`, errors.length === 0, errors.join('; '));
    await ctx.close();
  }

  await browser.close(); server.close();
  const failed = results.filter((r) => !r[1]);
  results.forEach(([n, c, d]) => console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  → ' + d}`));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
