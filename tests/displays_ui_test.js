// Kitchen displays on the phone (0.41.0): the Household card, pairing with a code, the QR link, Settings › Paired displays.
// Driven in the real app against the in-memory backend (tests/fake_supabase.js).   Run: node tests/displays_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SHOTS = process.env.SHOTS;

async function signedIn(browser, base, { noDisplays = false, hash = '#/household', plan = 'premium' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  await page.evaluate(async ({ noDisplays, hash, plan }) => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; be.noDisplays = noDisplays; const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    be.seedUser(UA, plan); be.displayCodes = { 123456: true, 654321: true };
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UA) + ':ui')); Store.setTracking(true);
    session.client = be.client(UA); session.user = { id: UA }; Account.user = { id: UA, email: 'amy@example.com' };
    session.sync = createSync({ client: session.client, user: { id: UA }, DM }); await session.sync.sync();
    Store.setSettings({ onboarded: true, name: 'Amy' }); DM.Modal.close('m-welcome');
    window.location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); window.location.hash = hash;
  }, { noDisplays, hash, plan });
  return { ctx, page, errors };
}
const txt = (page, sel) => page.evaluate((s) => (document.querySelector(s) || {}).innerText || '', sel);

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  { // signed out: the card invites you to sign in
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage();
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
    await page.goto(base + '#/household'); await page.waitForFunction(() => window.DAYMATE);
    await page.evaluate(() => { window.DAYMATE.Store.setSettings({ onboarded: true }); window.DAYMATE.Modal.close('m-welcome'); window.location.hash = '#/home'; setTimeout(() => { window.location.hash = '#/household'; }, 50); });
    await page.waitForSelector('#hhDisplay .hh-kd__top', { timeout: 8000 }).catch(() => {});
    ok('signed out: Household has a Kitchen display card asking you to sign in', /Kitchen display/.test(await txt(page, '#hhDisplay')) && !!(await page.$('#hhDisplay [data-action="open-auth"]')));
    await ctx.close(); }

  const { ctx, page, errors } = await signedIn(browser, base);
  await page.waitForFunction(() => /Not set up yet/.test((document.querySelector('#hhKdStatus') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
  ok('Household: Kitchen display card says not set up, with a Set up display button', /Not set up yet/.test(await txt(page, '#hhDisplay')) && !!(await page.$('#hhDisplay [data-action="kd-setup"]')), await txt(page, '#hhDisplay'));
  ok('it’s not a main navigation tab', !(await page.$('.nav a[href="#/display"], nav [href*="display"]')));
  await page.click('#hhDisplay [data-action="kd-setup"]');
  ok('Set up display: tells you the address to open and asks for the code', /nextgenlabsuk|localhost/.test(await txt(page, '#hhKdForm')) && /display\//.test(await txt(page, '#hhKdForm')) && (await page.evaluate(() => document.activeElement.id)) === 'hhKdCode');
  ok('…and says what the display will and won’t see', /no notes or settings, and Money only behind a PIN/.test(await txt(page, '#hhKdForm')));
  await page.click('#hhKdForm .kd-guide summary');
  ok('…with a setup guide for Fully Kiosk, iPad Guided Access and laptops/TVs', /Fully Kiosk/.test(await txt(page, '#hhKdForm .kd-guide')) && /Guided Access/.test(await txt(page, '#hhKdForm .kd-guide')) && /F11/.test(await txt(page, '#hhKdForm .kd-guide')));
  await page.click('#hhKdForm .kd-guide summary');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-setup.png`, fullPage: false });
  await page.fill('#hhKdCode', '12'); await page.click('[data-action="kd-approve"]');
  ok('a short code is caught on the phone', /6-digit code/.test(await txt(page, '#hhKdMsg')) && !(await page.evaluate(() => window.__be.calls.includes('rpc:display_pair_approve'))));
  await page.fill('#hhKdCode', '999 999'); await page.click('[data-action="kd-approve"]'); await page.waitForTimeout(200);
  ok('a wrong code: friendly message', /isn’t right/.test(await txt(page, '#hhKdMsg')));
  await page.fill('#hhKdCode', '123 456'); await page.fill('#hhKdName', 'Kitchen tablet'); await page.click('[data-action="kd-approve"]');
  await page.waitForFunction(() => /1 paired/.test((document.querySelector('#hhKdStatus') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  ok('the right code pairs it: card shows "1 paired · Kitchen tablet", form closes', /1 paired · Kitchen tablet/.test(await txt(page, '#hhDisplay')) && !(await page.$('#hhKdForm')), await txt(page, '#hhDisplay'));
  ok('…the device row belongs to me, with the name I gave', await page.evaluate(() => { const d = window.__be.settings.display_devices; return d.length === 1 && d[0].owner_id === 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' && d[0].name === 'Kitchen tablet'; }));
  // the QR code's link
  await page.evaluate(() => { window.location.hash = '#/pair/654321'; });
  await page.waitForSelector('#hhKdForm', { timeout: 4000 }).catch(() => {});
  ok('scanning the display’s QR (#/pair/654321) opens Household with the code filled in', (await page.evaluate(() => location.hash)) === '#/household' && (await page.inputValue('#hhKdCode').catch(() => '')) === '654321');
  await page.click('[data-action="kd-approve"]'); await page.waitForTimeout(400);
  ok('…one tap pairs it, with the default name (not the last one typed)', /2 paired · Kitchen tablet, Kitchen display/.test(await txt(page, '#hhDisplay')), await page.evaluate(() => JSON.stringify(window.__be.settings.display_devices.map((d) => d.name))));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-card.png` });
  // Settings › Paired displays
  await page.click('#hhDisplay a[href="#/more/displays"]');
  await page.waitForSelector('#displaysPage .kd-dev', { timeout: 5000 }).catch(() => {});
  ok('Manage → Settings › Paired displays lists both, with night hours 22:00–06:00', (await page.$$('#displaysPage .kd-dev')).length === 2 && (await page.inputValue('#displaysPage [data-kd-field="night_start"]')) === '22:00' && (await page.inputValue('#displaysPage [data-kd-field="night_end"]')) === '06:00');
  ok('…and when each was last seen', /Not used yet/.test(await txt(page, '#displaysPage')));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-settings.png`, fullPage: true });
  await page.fill('#displaysPage .kd-dev:first-child [data-kd-field="name"]', 'Fridge screen'); await page.press('#displaysPage .kd-dev:first-child [data-kd-field="name"]', 'Tab'); await page.waitForTimeout(200);
  await page.fill('#displaysPage .kd-dev:first-child [data-kd-field="night_start"]', '21:30'); await page.press('#displaysPage .kd-dev:first-child [data-kd-field="night_start"]', 'Tab'); await page.waitForTimeout(200);
  ok('rename and night hours save to the database', await page.evaluate(() => { const d = window.__be.settings.display_devices[0]; return d.name === 'Fridge screen' && d.night_start === 1290; }), await page.evaluate(() => JSON.stringify(window.__be.settings.display_devices[0])));
  await page.click('#displaysPage .kd-dev:first-child [data-action="kd-remove"]');
  await page.waitForSelector('#m-confirm.is-open', { timeout: 3000 }).catch(() => {});
  ok('Remove asks first', /stop showing/.test(await txt(page, '#m-confirm')));
  await page.click('#confirmOk'); await page.waitForTimeout(400);
  ok('…then removes it', (await page.evaluate(() => window.__be.settings.display_devices.length)) === 1 && (await page.$$('#displaysPage .kd-dev')).length === 1);
  await page.evaluate(() => { window.location.hash = '#/more'; }); await page.waitForTimeout(400);
  ok('Settings home has a Paired displays row with the count', /Paired displays/.test(await txt(page, '#view-more')) && (await txt(page, '#displaysCount')).trim() === '1');
  await page.fill('#hubSearch', 'kitchen'); await page.waitForTimeout(150);
  ok('search finds it ("kitchen")', /Paired displays/.test(await txt(page, '#hubResults')));
  ok('no page errors', !errors.length, errors.join(' | '));
  await ctx.close();

  { // Free plan: the card explains it's Premium (a Premium partner covers you), no setup form
    const { ctx: cf, page: pf, errors: ef } = await signedIn(browser, base, { plan: 'free' });
    await pf.waitForFunction(() => /part of Hivora Premium/.test((document.querySelector('#hhDisplay') || {}).textContent || ''), null, { timeout: 6000 }).catch(() => {});
    ok('Free plan: Kitchen display card says it’s Premium (partner covers you too), with See Premium', /part of Hivora Premium/.test(await txt(pf, '#hhDisplay')) && !!(await pf.$('#hhDisplay [data-action="open-premium"][data-feature="kitchen-display"]')) && !(await pf.$('#hhDisplay [data-action="kd-setup"]')));
    await pf.evaluate(() => { window.location.hash = '#/pair/123456'; }); await pf.waitForTimeout(300);
    ok('Free plan: the QR link doesn’t open a form that would fail', !(await pf.$('#hhKdForm')) && /part of Hivora Premium/.test(await txt(pf, '#hhDisplay')));
    ok('no page errors (free)', !ef.length, ef.join(' | '));
    await cf.close(); }
  { // the database hasn't got displays yet
    const { ctx: c2, page: p2, errors: e2 } = await signedIn(browser, base, { noDisplays: true });
    await p2.waitForFunction(() => /Coming soon/.test((document.querySelector('#hhKdStatus') || {}).textContent || ''), null, { timeout: 6000 }).catch(() => {});
    ok('database not updated yet: card says Coming soon, no setup button', /Coming soon/.test(await txt(p2, '#hhDisplay')) && !(await p2.$('#hhDisplay [data-action="kd-setup"]')));
    ok('no page errors (old database)', !e2.length, e2.join(' | '));
    await c2.close(); }
  { // Household layout: the card is a block you can move or hide like the others
    const { ctx: c3, page: p3 } = await signedIn(browser, base);
    await p3.waitForSelector('#hhDisplay .hh-kd__top', { timeout: 6000 }).catch(() => {});
    ok('the card is one of the Household blocks (Customise Household can move or hide it)', !!(await p3.$('.hh .hw-item[data-wid="display"] #hhDisplay')));
    await c3.close(); }
  await browser.close(); server.close();
  const bad = results.filter((x) => !x).length; console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
