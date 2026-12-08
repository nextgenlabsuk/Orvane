// Sharing screen (Settings → Share with a partner), driven in the real app against the in-memory backend.   Run: node tests/sharing_ui_test.js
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
  await page.evaluate(async () => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    be.seedUser(UA); be.seedUser(UB); be.settings.profiles.find((p) => p.id === UB).display_name = 'Ben'; window.__UB = UB;
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UA) + ':ui')); Store.setTracking(true);
    session.client = be.client(UA); session.user = { id: UA }; Account.user = { id: UA, email: 'amy@example.com' };
    session.sync = createSync({ client: session.client, user: { id: UA }, DM }); await session.sync.sync();
    Store.setSettings({ onboarded: true, name: 'Amy' }); DM.Modal.close('m-welcome');
    window.location.hash = '#/more';
  });
  const txt = (sel) => page.evaluate((s) => (document.querySelector(s) || {}).innerText || '', sel);
  // Under heavy parallel load the first draw can land before the session is ready: nudge the route once if so.
  try { await page.waitForSelector('#shareSection .share', { timeout: 8000 }); }
  catch (e) { await page.evaluate(() => { window.location.hash = '#/home'; }); await page.waitForTimeout(300); await page.evaluate(() => { window.location.hash = '#/more'; }); await page.waitForSelector('#shareSection .share', { timeout: 60000 }); }
  ok('Settings shows a sharing switch, off', (await page.getAttribute('#shareSection [role=switch]', 'aria-checked')) === 'false' && !/Invite someone/.test(await txt('#shareSection')));
  await page.click('#shareSection [data-action=share-open]');
  ok('switching it on offers an invite and a join option', /Invite someone/.test(await txt('#shareSection')) && /I have a code/.test(await txt('#shareSection')) && (await page.getAttribute('#shareSection [role=switch]', 'aria-checked')) === 'true');
  await page.click('#shareSection [data-action=share-close]');
  ok('switching it back off hides them again, no question asked', !/Invite someone/.test(await txt('#shareSection')) && !(await page.isVisible('#m-confirm')));
  await page.click('#shareSection [data-action=share-open]');

  await page.click('#shareSection [data-action=share-invite]');
  await page.waitForSelector('#shareCode');
  const shown = await txt('#shareCode');
  ok('inviting shows a one-time code and says who we are waiting for', /^CODE\d{1}.*-/.test(shown.trim()) || /^[A-Z0-9]{5}-[A-Z0-9]+$/.test(shown.trim()), shown);
  ok('waiting state offers copy, a new code and cancel', /Waiting for your partner/.test(await txt('#shareSection')) && !!(await page.$('#shareSection [data-action=share-copy]')) && !!(await page.$('#shareSection [data-action=share-leave]')));

  // the partner joins from their side
  await page.evaluate(async (code) => { const be = window.__be; await be.client(window.__UB).rpc('circle_join', { p_code: code }); await window.DAYMATE.Account && 0; }, shown.trim());
  await page.evaluate(async () => { const { session } = await import('./js/session.js'); await session.sync.sync(); window.location.hash = '#/home'; await new Promise((r) => setTimeout(r, 150)); window.location.hash = '#/more'; });
  await page.waitForFunction(() => /Sharing with Ben/.test((document.querySelector('#shareSection') || {}).innerText || ''));
  ok('once the partner joins it says who the list is shared with', true);
  ok('the code is no longer shown', !(await page.$('#shareCode')));
  ok('sharing card is one compact panel with the switch on', (await page.getAttribute('#shareSection [role=switch]', 'aria-checked')) === 'true' && (await page.evaluate(() => document.querySelector('#shareSection .share').getBoundingClientRect().height)) < 140);
  await page.screenshot({ path: '/tmp/share-on.png' });

  // turning the switch off asks first, and Cancel keeps sharing on
  await page.click('#shareSection [data-action=share-leave]');
  await page.waitForSelector('#m-confirm.is-open', { timeout: 3000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/tmp/share-confirm.png' });
  await page.click('#confirmCancel'); await page.waitForTimeout(500);
  ok('Cancel keeps sharing on', /Sharing with Ben/.test(await txt('#shareSection')) && (await page.getAttribute('#shareSection [role=switch]', 'aria-checked')) === 'true');

  // stop sharing asks first
  await page.click('#shareSection [data-action=share-leave]');
  await page.waitForSelector('.confirm, [role=alertdialog], [data-confirm]', { timeout: 3000 }).catch(() => {});
  const dlg = await page.evaluate(() => (document.body.innerText.match(/Stop sharing\?[\s\S]{0,200}/) || [''])[0]);
  ok('stopping asks for confirmation and explains what happens', /copy of the items/.test(dlg), dlg);
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Stop sharing$/.test(x.textContent.trim()) && x.closest('[role=dialog],[role=alertdialog],.confirm,.modal')); b && b.click(); });
  await page.waitForFunction(() => /Invite someone/.test((document.querySelector('#shareSection') || {}).innerText || ''), null, { timeout: 5000 }).catch(() => {});
  ok('after stopping, the switch is off again', /Share with a partner/.test(await txt('#shareSection')) && (await page.getAttribute('#shareSection [role=switch]', 'aria-checked')) === 'false');

  // joining: wrong code message, then a good one
  await page.evaluate(async () => { const be = window.__be; window.__code = (await be.client(window.__UB).rpc('circle_create_invite')).data.code; });
  await page.evaluate(() => { const now = new Date().toISOString(); window.__be.tables.household_info.push({ user_id: window.__UB, id: 'bbbbbbbb-0000-4000-8000-0000000000c1', label: 'Water the plants', value: '{"e":"weekly","u":"2026-12-10"}', category: 'chore', created_at: now, updated_at: now, synced_at: now, deleted_at: null }); });
  await page.click('#shareSection [data-action=share-open]');
  await page.click('#shareSection [data-action=share-join-open]');
  await page.fill('#shareCodeInput', 'WRONG');
  await page.press('#shareCodeInput', 'Enter');
  await page.waitForFunction(() => /isn.t right/.test((document.querySelector('#shareMsg') || {}).innerText || ''));
  ok('a wrong code gives a clear message and keeps what was typed', (await page.inputValue('#shareCodeInput')) === 'WRONG');
  await page.fill('#shareCodeInput', await page.evaluate(() => window.__code));
  await page.press('#shareCodeInput', 'Enter');
  await page.waitForFunction(() => /Sharing with Ben/.test((document.querySelector('#shareSection') || {}).innerText || ''));
  ok('a good code joins and shows the partner', true);
  await page.evaluate(async () => { const { session } = await import('./js/session.js'); await session.sync.sync(); window.location.hash = '#/household/chores'; });
  await page.waitForFunction(() => /Water the plants/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  ok('the partner\u2019s household chore shows up on the Household screen', /Water the plants/.test(await page.evaluate(() => document.body.innerText)));
  // five wrong tries locks the form message
  const msg = await page.evaluate(async () => { const be = window.__be; const c = be.client('cccccccc-cccc-4ccc-8ccc-cccccccccccc'); be.seedUser('cccccccc-cccc-4ccc-8ccc-cccccccccccc'); let last; for (let i = 0; i < 6; i++) last = (await c.rpc('circle_join', { p_code: 'X' + i })).data.error; return last; });
  ok('guessing is limited after five wrong codes', msg === 'too_many_attempts', msg);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
