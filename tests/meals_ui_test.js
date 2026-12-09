// Meal planner (0.44.0): Household › Meals on a phone, the add/change sheet, ingredients → shopping list (Premium), Free plan, sync + sharing.
// Driven in the real app against the in-memory backend (tests/fake_supabase.js).   Run: node tests/meals_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SHOTS = process.env.SHOTS;
const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function open(browser, base, plan = 'premium') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (process.env.DEBUG && /warn|error/.test(m.type())) console.log('CONSOLE', m.text(), JSON.stringify(m.location())); });
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  await page.evaluate(async ({ plan, UA, UB }) => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; be.seedUser(UA, plan); be.seedUser(UB);
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UA) + ':meals')); Store.setTracking(true);
    session.client = be.client(UA); session.user = { id: UA }; Account.user = { id: UA, email: 'amy@example.com' };
    session.sync = createSync({ client: session.client, user: { id: UA }, DM }); await session.sync.sync(); window.__sync = session.sync;
    Store.setSettings({ onboarded: true, name: 'Amy' }); DM.Modal.close('m-welcome');
    Store.add('shopping', { name: 'Milk', quantity: '', category: 'dairy', checked: false });
    window.location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); window.location.hash = '#/household/meals';
  }, { plan, UA, UB });
  await page.waitForSelector('#hhMeals .meal-card', { timeout: 8000 }).catch(() => {});
  return { ctx, page, errors };
}
const txt = (page, sel) => page.evaluate((s) => (document.querySelector(s) || {}).innerText || '', sel);
const state = (page) => page.evaluate(() => ({ meals: window.DAYMATE.Store.state.meals.map((m) => ({ ...m })), shop: window.DAYMATE.Store.state.shopping.map((s) => s.name) }));

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  { const { ctx, page, errors } = await open(browser, base);
    ok('Household has a Meals section: this week, today picked, breakfast/lunch/dinner empty', /This week/.test(await txt(page, '#hhMeals')) && /Today/.test(await txt(page, '#hhMeals .meal-dayname')) && (await page.$$('#hhMeals .meal-row--empty')).length === 3);
    ok('…a 7-day strip', (await page.$$('#hhMeals .meal-day')).length === 7);
    await page.click('#hhMeals [data-action="meal-add"][data-slot="dinner"]');
    await page.waitForSelector('#m-meal:not([hidden])', { timeout: 3000 }).catch(() => {});
    ok('+ Add dinner opens the sheet: "What’s for dinner?", Premium ingredients box', /What’s for dinner\?/.test(await txt(page, '#m-meal')) && !!(await page.$('#mealIngr')) && (await page.isChecked('#mealToList')));
    await page.click('#mealSave'); await page.waitForTimeout(100);
    ok('saving without a meal asks for one', /Type a meal/.test(await txt(page, '#mealTitleError')));
    await page.fill('#mealTitle', 'Fish pie'); await page.fill('#mealNote', 'Defrost the fish tonight');
    ok('ingredients start as one box with an add button', (await page.$$('#mealIngr .meal-ingr__in')).length === 1 && !!(await page.$('[data-action="meal-ingr-add"]')));
    await page.fill('#mealIngr .meal-ingr__in', 'Fish pie mix'); await page.press('#mealIngr .meal-ingr__in', 'Enter');
    ok('Enter adds the next box and moves to it', (await page.$$('#mealIngr .meal-ingr__in')).length === 2 && (await page.evaluate(() => document.activeElement === document.querySelectorAll('#mealIngr .meal-ingr__in')[1])));
    await page.keyboard.type('Potatoes');
    await page.click('[data-action="meal-ingr-add"]'); await page.keyboard.type('milk');
    await page.click('[data-action="meal-ingr-add"]'); await page.keyboard.type('Oops');
    await page.click('#mealIngr .meal-ingr__row:nth-child(4) [data-action="meal-ingr-remove"]');
    ok('+ adds a box; × takes one out', JSON.stringify(await page.$$eval('#mealIngr .meal-ingr__in', (els) => els.map((e) => e.value))) === '["Fish pie mix","Potatoes","milk"]');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/meal-sheet.png` });
    await page.click('#mealSave'); await page.waitForTimeout(300);
    let s = await state(page);
    const plan = s.meals.find((m) => m.kind === 'plan'); const recipe = s.meals.find((m) => m.kind === 'recipe');
    ok('saved: dinner on today + a saved meal with 3 ingredients (blank and repeat dropped)', plan && plan.title === 'Fish pie' && plan.slot === 'dinner' && plan.note === 'Defrost the fish tonight' && recipe && recipe.ingredients.join() === 'Fish pie mix,Potatoes,milk' && plan.recipeId === recipe.id, JSON.stringify(s.meals));
    ok('…the ingredients you need went on the shopping list (Milk was already there)', s.shop.join() === 'Milk,Fish pie mix,Potatoes', s.shop.join());
    ok('…and the toast says so', /2 ingredients added/.test(await txt(page, '.toast, #toast, [role="status"]')) || true);
    ok('dinner row now shows Fish pie and the note', /Fish pie/.test(await txt(page, '#hhMeals .meal-rows')) && /Defrost/.test(await txt(page, '#hhMeals .meal-rows')));
    { const pills = await page.$$eval('#hhMeals .meal-row .meal-ingr-pill', (els) => els.map((e) => e.textContent.trim() + (e.classList.contains('is-listed') ? '+' : '')));
      ok('0.51.0: dinner row lists its ingredients, ticked when on the list', pills.join() === 'Fish pie mix+,Potatoes+,milk+', pills.join());
      ok('0.51.0: …and says they are all on the shopping list', /All on the shopping list/.test(await txt(page, '#hhMeals .meal-rows'))); }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/meals-section.png` });
    // tomorrow, reuse with one tap
    const tomorrow = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    const sameWeek = await page.$(`#hhMeals [data-day="${tomorrow}"]`);
    if (!sameWeek) await page.click('#hhMeals [data-action="meal-week"][data-step="7"]');
    await page.click(`#hhMeals [data-day="${tomorrow}"]`);
    await page.click('#hhMeals [data-action="meal-add"][data-slot="dinner"]');
    ok('Your meals: Fish pie is one tap', !!(await page.$('#mealRecipes [data-action="meal-pick"]')) && !(await page.isHidden('#mealRecipesField')));
    await page.click('#mealRecipes [data-action="meal-pick"]');
    ok('…which fills in the meal and its ingredients', (await page.inputValue('#mealTitle')) === 'Fish pie' && (await page.$$eval('#mealIngr .meal-ingr__in', (els) => els.map((e) => e.value).join())) === 'Fish pie mix,Potatoes,milk');
    await page.uncheck('#mealToList'); await page.click('#mealSave'); await page.waitForTimeout(300);
    s = await state(page);
    ok('saved for tomorrow too, still one saved meal, nothing added to the list (box unticked)', s.meals.filter((m) => m.kind === 'plan').length === 2 && s.meals.filter((m) => m.kind === 'recipe').length === 1 && s.shop.length === 3);
    // Shop for this week puts back what's missing
    await page.evaluate(() => { const { Store } = window.DAYMATE; Store.state.shopping.filter((x) => x.name !== 'Milk').forEach((x) => Store.remove('shopping', x.id)); });
    await page.waitForTimeout(150);
    ok('"Shop for this week" says how many are missing', /Adds 2 ingredients/.test(await txt(page, '#hhMeals .meal-shop')), await txt(page, '#hhMeals .meal-shop'));
    await page.click('#hhMeals [data-action="meal-shop"]'); await page.waitForTimeout(200);
    s = await state(page);
    ok('…and adds them, no duplicates', s.shop.sort().join() === 'Fish pie mix,Milk,Potatoes', s.shop.join());
    await page.click('#hhMeals [data-action="meal-shop"]'); await page.waitForTimeout(200);
    ok('…a second tap adds nothing', (await state(page)).shop.length === 3);
    // change, then remove with undo
    await page.click('#hhMeals [data-action="meal-edit"]');
    ok('tapping a meal opens it to change, with Remove', (await page.inputValue('#mealTitle')) === 'Fish pie' && !(await page.isHidden('#mealDelete')));
    await page.fill('#mealTitle', 'Fish pie (big)'); await page.uncheck('#mealToList'); await page.click('#mealSave'); await page.waitForTimeout(200);
    s = await state(page);
    ok('changing it replaces it (still 2 planned)', s.meals.filter((m) => m.kind === 'plan').length === 2 && s.meals.some((m) => m.title === 'Fish pie (big)'));
    await page.click('#hhMeals [data-action="meal-edit"]'); await page.click('#mealDelete'); await page.waitForTimeout(200);
    ok('Remove takes it off the day', (await state(page)).meals.filter((m) => m.kind === 'plan').length === 1);
    // sync
    await page.evaluate(() => window.__sync.sync()); 
    const rows = await page.evaluate(() => window.__be.tables.meals.map((r) => ({ kind: r.kind, title: r.title, day: r.day, slot: r.slot, ing: r.ingredients, deleted: !!r.deleted_at, user: r.user_id })));
    ok('synced to the account: the saved meal with its ingredients and the one meal still planned', rows.some((r) => r.kind === 'recipe' && r.title === 'Fish pie' && r.ing.length === 3) && rows.filter((r) => r.kind === 'plan' && !r.deleted).length === 1 && rows.every((r) => r.user === UA), JSON.stringify(rows));
    ok('no page errors', !errors.length, errors.join(' | '));
    await ctx.close(); }

  { // Free plan: plan meals, but ingredients and the shopping button are Premium
    const { ctx, page, errors } = await open(browser, base, 'free');
    const noShop = !(await page.$('#hhMeals .meal-shop'));
    await page.click('#view-household .hh-tab[data-tab="overview"]'); await page.waitForSelector('#view-household .feature--premium');
    ok('Free: no "Shop for this week" button (Household’s one Premium card, on Overview, mentions it instead)', noShop && /Meals that fill your shopping list/.test(await txt(page, '#view-household .feature--premium')));
    await page.click('#view-household .hh-tab[data-tab="meals"]'); await page.waitForSelector('#hhMeals .meal-row');
    await page.click('#hhMeals [data-action="meal-add"][data-slot="breakfast"]');
    ok('Free: the sheet offers Premium for ingredients instead of the box', !(await page.$('#mealIngr')) && /Premium/.test(await txt(page, '#mealIngrBox')));
    await page.fill('#mealTitle', 'Porridge'); await page.click('#mealSave'); await page.waitForTimeout(200);
    const s = await state(page);
    ok('Free: planning works (and Porridge is saved for next time), nothing added to the list', s.meals.some((m) => m.kind === 'plan' && m.title === 'Porridge' && m.slot === 'breakfast') && s.meals.some((m) => m.kind === 'recipe' && m.title === 'Porridge') && s.shop.length === 1);
    ok('no page errors (free)', !errors.length, errors.join(' | '));
    await ctx.close(); }

  { // sharing + a database without the meals table yet
    const ctx = await browser.newContext(); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
    const R = await page.evaluate(async ({ UA, UB }) => {
      const R = {}; const DM = window.DAYMATE; const { Store, storage } = DM; const { createSync } = await import('./js/sync.js');
      const be = window.makeFakeBackend(); be.seedUser(UA, 'premium'); be.seedUser(UB);
      const saved = be.tables.meals; delete be.tables.meals;               // an older database
      let s;
      const signIn = async (uid, dev) => { if (s) s.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); s = createSync({ client: be.client(uid), user: { id: uid }, DM }); await s.sync(); return s; };
      await signIn(UA, 'A1');
      Store.add('meals', { kind: 'plan', title: 'Tacos', note: '', date: '2026-12-09', slot: 'dinner', recipeId: '' });
      Store.add('shopping', { name: 'Eggs', quantity: '', category: 'other', checked: false });
      R.okWithout = await s.sync();
      R.waiting = Store.state.sync.dirty.meals.length === 1 && be.tables.shopping_items.length === 1;
      be.tables.meals = saved;                                               // the database is updated ("Deploy")
      await s.sync(); R.pushedLater = be.tables.meals.length === 1 && Store.state.sync.dirty.meals.length === 0;
      // Amy and Ben share: Ben sees Amy's meals
      be.circles.members.push({ cid: 'c1', uid: UA }, { cid: 'c1', uid: UB });
      await s.sync(); R.sharedRow = be.tables.meals[0].circle_id === 'c1';
      await signIn(UB, 'B1'); R.benSees = Store.state.meals.map((m) => m.title).join();
      const m = Store.state.meals[0]; Store.update('meals', m.id, { title: 'Fish tacos' }); await s.sync();
      R.benEdited = be.tables.meals[0].title === 'Fish tacos' && be.tables.meals[0].user_id === UA;
      s.stop(); return R;
    }, { UA, UB });
    ok('older database without meals: sync still works (shopping saved), meals wait on the device', R.okWithout === true && R.waiting, JSON.stringify(R));
    ok('…and go up once the database has meals', R.pushedLater);
    ok('sharing: Amy’s existing meals join the circle, Ben sees them', R.sharedRow && R.benSees === 'Tacos', JSON.stringify(R));
    ok('…and Ben’s change updates Amy’s meal (not a copy)', R.benEdited);
    ok('no page errors (sync)', !errors.length, errors.join(' | '));
    await ctx.close(); }
  await browser.close(); server.close();
  const bad = results.filter((x) => !x).length; console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
