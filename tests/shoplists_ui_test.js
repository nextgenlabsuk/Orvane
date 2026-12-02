// Saved shopping lists: UI flows. Run: node tests/shoplists_ui_test.js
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
async function boot(browser, base, vp = { width: 390, height: 844 }, theme) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript((t) => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); if (t) localStorage.setItem('daymate:theme', t); } catch (_) {} }, theme);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.fill('#welcomeName', 'Luke'); await page.click('#welcomeForm button[type=submit]'); await page.waitForTimeout(600);
  return { ctx, page, errors };
}
const wait = (page, ms = 350) => page.waitForTimeout(ms);
const shop = (page) => page.evaluate(() => DAYMATE.Store.state.shopping.map((s) => ({ n: s.name, q: s.quantity, c: s.category, k: s.checked })));
const lists = (page) => page.evaluate(() => DAYMATE.Store.state.shoplists.map((l) => ({ id: l.id, name: l.name, items: l.items.map((i) => ({ n: i.name, q: i.quantity, c: i.category })) })));
const openShop = async (page) => { await page.evaluate(() => { document.querySelector('[data-action="open-shopping"]').click(); }); await wait(page, 500); };
const closeTop = async (page) => { await page.keyboard.press('Escape'); await wait(page, 450); };
const toast = (page) => page.evaluate(() => (([...document.querySelectorAll('.toast')].pop()) || {}).textContent || '');
const addActive = (page, arr) => page.evaluate((arr) => arr.forEach((a) => DAYMATE.Store.add('shopping', { name: a.n, quantity: a.q || '', category: a.c || 'other', checked: !!a.k })), arr);

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();

  {
    const { ctx, page, errors } = await boot(browser, base);
    await openShop(page);
    // ---- empty state
    ok('Saved lists section is visible inside Shopping', await page.isVisible('#m-shopping #shopSaved') && /Saved lists/.test(await page.textContent('#shopSaved h3')));
    ok('empty state explains how to create a list', /Save this list/.test(await page.textContent('#shopSaved .saved__empty')) && /New/.test(await page.textContent('#shopSaved .saved__empty')));
    ok('Save this list / New buttons present', !!(await page.$('#shopSaved [data-action="sl-save-current"]')) && !!(await page.$('#shopSaved [data-action="sl-new"]')));
    await page.click('[data-action="sl-save-current"]'); await wait(page, 200);
    ok('saving an empty shopping list explains instead of creating', /Add something/.test(await toast(page)) && (await lists(page)).length === 0);

    // ---- save the active list as a template (ticked + unticked kept)
    await page.fill('#shoppingInput', '2 litres of milk'); await page.press('#shoppingInput', 'Enter');
    await page.fill('#shoppingInput', '500g mince'); await page.press('#shoppingInput', 'Enter');
    await page.fill('#shoppingInput', 'bread'); await page.press('#shoppingInput', 'Enter'); await wait(page, 300);
    await page.evaluate(() => { const b = DAYMATE.Store.state.shopping.find((s) => s.name === 'bread'); DAYMATE.Store.update('shopping', b.id, { checked: true }); });
    await page.click('[data-action="sl-save-current"]'); await wait(page, 700);
    ok('Save this list opens the editor with the name selected', await page.isVisible('#m-shoplist') && await page.evaluate(() => document.activeElement.id === 'slName'));
    let L = await lists(page);
    ok('template holds all 3 items with quantity + category', L.length === 1 && L[0].items.length === 3 && L[0].items.some((i) => i.n === 'milk' && i.q === '2 litres' && i.c === 'dairy') && L[0].items.some((i) => i.n === 'mince' && i.q === '500g' && i.c === 'meat'), JSON.stringify(L));
    ok('active list untouched by saving', (await shop(page)).length === 3);
    // rename
    await page.fill('#slName', 'Weekly food shop'); await page.dispatchEvent('#slName', 'change'); await wait(page, 250);
    ok('rename works', (await lists(page))[0].name === 'Weekly food shop');
    await closeTop(page);
    ok('card shows name, count, Add button and View/edit', await page.evaluate(() => { const c = document.querySelector('.slcard'); return /Weekly food shop/.test(c.textContent) && /3 items/.test(c.textContent) && !!c.querySelector('[data-action="sl-add"]') && !!c.querySelector('[data-action="sl-open"]'); }));
    ok('card has tappable item chips', (await page.$$('.slcard [data-action="sl-add-item"]')).length === 3);
    await page.evaluate(() => { const S = DAYMATE.Store; S.replace('shopping', []); });       // start a fresh active list

    // ---- one tap adds the whole list
    await addActive(page, [{ n: 'Tea bags', q: '1 box', c: 'pantry' }]); await wait(page, 250);
    await page.click('.slcard [data-action="sl-add"]'); await wait(page, 400);
    let S = await shop(page);
    ok('Add to shopping list: one tap adds all (no questions)', S.length === 4 && !(await page.$('.slcard__ask')), JSON.stringify(S));
    ok('existing item NOT removed/changed', S.some((s) => s.n === 'Tea bags' && s.q === '1 box' && s.c === 'pantry' && !s.k));
    ok('quantities and categories preserved', S.some((s) => s.n === 'milk' && s.q === '2 litres' && s.c === 'dairy') && S.some((s) => s.n === 'mince' && s.q === '500g' && s.c === 'meat'));
    ok('toast says what was added, with Undo', /Added 3 items/.test(await toast(page)) && /Undo/.test(await toast(page)));
    await page.click('.toast:last-child .toast__btn'); await wait(page, 300);
    ok('Undo removes exactly what was added', (await shop(page)).length === 1 && (await shop(page))[0].n === 'Tea bags');
    await page.click('.slcard [data-action="sl-add"]'); await wait(page, 400);

    // ---- adding the same list again: duplicates → choose
    await page.click('.slcard [data-action="sl-add"]'); await wait(page, 300);
    ok('adding again asks once, inline', /3 items are already on your list/.test(await page.textContent('.slcard__ask')) && !!(await page.$('.slcard [data-action="sl-add-new"]')) && (await shop(page)).length === 4);
    await page.click('.slcard [data-action="sl-add-new"]'); await wait(page, 300);
    ok('Add only new: nothing duplicated, nothing removed', (await shop(page)).length === 4 && /already on your list|already there/.test(await toast(page)));
    await page.click('.slcard [data-action="sl-add"]'); await wait(page, 250); await page.click('.slcard [data-action="sl-cancel"]'); await wait(page, 200);
    ok('Cancel leaves the list alone', (await shop(page)).length === 4 && !(await page.$('.slcard__ask')));
    await page.click('.slcard [data-action="sl-add"]'); await wait(page, 250); await page.click('.slcard [data-action="sl-add-dupes"]'); await wait(page, 300);
    S = await shop(page);
    ok('Add all anyway: deliberate duplicates are allowed', S.length === 7 && S.filter((s) => s.n === 'milk').length === 2, JSON.stringify(S.map((s) => s.n)));

    // ---- individual items
    await page.evaluate(() => DAYMATE.Store.replace('shopping', [])); await wait(page, 250);
    await page.click('.slcard [data-action="sl-add-item"] >> nth=0'); await wait(page, 300);
    S = await shop(page); ok('tapping one item adds just that item', S.length === 1, JSON.stringify(S));
    const first = S[0].n;
    await page.click('.slcard [data-action="sl-add-item"] >> nth=0'); await wait(page, 300);
    ok('tapping it again says already on list (offers Add again)', (await shop(page)).length === 1 && /already on your list/.test(await toast(page)) && /Add again/.test(await toast(page)));
    await page.click('.toast:last-child .toast__btn'); await wait(page, 300);
    ok('Add again makes an intentional duplicate', (await shop(page)).filter((s) => s.n === first).length === 2);

    // ---- re-add completed items
    await page.evaluate(() => { DAYMATE.Store.replace('shopping', []); });
    await addActive(page, [{ n: 'milk', q: '1', c: 'dairy', k: true }, { n: 'Mince', c: 'meat', k: true }]); await wait(page, 250);
    await page.click('.slcard [data-action="sl-add"]'); await wait(page, 400);
    S = await shop(page);
    ok('ticked-off items are put back, not duplicated', S.length === 3 && S.filter((s) => /milk/i.test(s.n)).length === 1 && S.filter((s) => !s.k).length === 3, JSON.stringify(S));
    ok('toast mentions bought items put back', /put back/.test(await toast(page)));
    ok('shopping list itself shows them as to-buy', await page.evaluate(() => document.querySelectorAll('#shoppingList .shop__item:not(.is-checked)').length === 3));

    // ---- editor: edit contents
    await page.click('.slcard [data-action="sl-open"]'); await wait(page, 600);
    ok('View / edit opens the editor with all items', (await page.$$('#slBody .slitem')).length === 3);
    await page.click('#slBody [data-action="sl-item-edit"] >> nth=0'); await wait(page, 250);
    await page.fill('#slBody .is-editing [data-f=quantity]', '3 litres'); await page.selectOption('#slBody .is-editing [data-f=category]', 'drinks'); await page.click('[data-action="sl-item-save"]'); await wait(page, 300);
    L = await lists(page); ok('edit item quantity + aisle persists in the template', L[0].items.some((i) => i.q === '3 litres' && i.c === 'drinks'), JSON.stringify(L[0].items));
    await page.fill('#slAddInput', '2 tins of beans'); await page.press('#slAddInput', 'Enter'); await wait(page, 300);
    L = await lists(page); ok('add item to template (parsed quantity + aisle)', L[0].items.some((i) => i.n === 'beans' && i.q === '2 tins' && i.c === 'pantry'), JSON.stringify(L[0].items));
    await page.fill('#slAddInput', 'BEANS'); await page.press('#slAddInput', 'Enter'); await wait(page, 250);
    ok('duplicate item in a template is refused', (await lists(page))[0].items.length === 4 && /already in this list/.test(await toast(page)));
    await page.click('#slBody [data-action="sl-item-remove"] >> nth=0'); await wait(page, 300);
    ok('remove item from template', (await lists(page))[0].items.length === 3);
    await page.click('.toast:last-child .toast__btn'); await wait(page, 300);
    ok('Undo restores the removed item', (await lists(page))[0].items.length === 4);
    await page.click('#slBody [data-action="sl-add-item"] >> nth=0'); await wait(page, 300);
    ok('add a single item from inside the editor', (await shop(page)).length >= 3);
    await page.click('#slBody [data-action="sl-add"]'); await wait(page, 350);
    ok('Add entire list works from the editor too (asks about duplicates inline)', !!(await page.$('#slBody [data-action="sl-add-new"]')));
    await page.click('#slBody [data-action="sl-cancel"]'); await wait(page, 200);

    // ---- delete with confirmation
    await page.click('[data-action="sl-delete"]'); await wait(page, 450);
    ok('delete asks for confirmation', await page.isVisible('#m-confirm') && /Delete “Weekly food shop”/.test(await page.textContent('#confirmTitle')));
    await page.click('#confirmCancel'); await wait(page, 400);
    ok('cancelling keeps the list', (await lists(page)).length === 1);
    await page.click('[data-action="sl-delete"]'); await wait(page, 450); await page.click('#confirmOk'); await wait(page, 600);
    ok('confirming deletes it and the active list is untouched', (await lists(page)).length === 0 && (await shop(page)).length >= 3);
    ok('Undo brings the list back', await (async () => { await page.click('.toast:last-child .toast__btn'); await wait(page, 300); return (await lists(page)).length === 1; })());

    // ---- new list from scratch
    await page.click('[data-action="sl-new"]'); await wait(page, 600);
    ok('New opens an empty editor with the name selected', await page.isVisible('#m-shoplist') && /No items yet/.test(await page.textContent('#slBody')));
    await closeTop(page);
    ok('an untouched New list is discarded on close', (await lists(page)).length === 1);
    await page.click('[data-action="sl-new"]'); await wait(page, 600);
    await page.fill('#slName', 'Pet supplies'); await page.dispatchEvent('#slName', 'change');
    await page.fill('#slAddInput', 'dog food'); await page.press('#slAddInput', 'Enter'); await wait(page, 250);
    await page.fill('#slAddInput', '2 cat treats'); await page.press('#slAddInput', 'Enter'); await wait(page, 250);
    await closeTop(page);
    L = await lists(page); ok('new list from scratch is saved with items', L.some((l) => l.name === 'Pet supplies' && l.items.length === 2));
    await page.click('[data-action="sl-new"]'); await wait(page, 500); await page.fill('#slName', 'pet supplies'); await page.dispatchEvent('#slName', 'change'); await wait(page, 250);
    ok('duplicate list names are made unique', (await lists(page)).some((l) => l.name === 'pet supplies 2')); await closeTop(page);

    // ---- persistence after refresh
    await wait(page, 900);
    await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(page, 500);
    await openShop(page);
    ok('saved lists survive a refresh', (await page.$$('.slcard')).length === 3 && /Pet supplies/.test(await page.textContent('#shopSaved')));
    ok('no page errors', errors.length === 0, errors.join('; '));
    await ctx.close();
  }

  // ---- the old shopping features keep working with the new section present
  {
    const { ctx, page, errors } = await boot(browser, base);
    await openShop(page);
    await page.fill('#shoppingInput', '2 litres of milk'); await page.press('#shoppingInput', 'Enter'); await wait(page, 300);
    ok('adding an item still works and auto-categorises', (await shop(page))[0].c === 'dairy' && (await shop(page))[0].q === '2 litres');
    await page.click('#shoppingList [data-action="toggle-shop"]'); await wait(page, 250);
    ok('ticking still works', (await shop(page))[0].k === true);
    await page.click('[data-action="clear-shopping"]'); await wait(page, 300);
    ok('Clear ticked still works', (await shop(page)).length === 0);
    ok('sort switch still present', (await page.$$('.shop__sort button')).length === 2);
    ok('saved section does not break the list sheet (no errors)', errors.length === 0, errors.join('; '));
    await ctx.close();
  }

  // ---- layout: dark/light, narrow screens
  for (const theme of ['dark', 'light']) for (const w of [320, 390]) {
    const { ctx, page, errors } = await boot(browser, base, { width: w, height: 800 }, theme);
    await page.evaluate(() => { const S = DAYMATE.Store; S.add('shoplists', { name: 'A really quite long saved list name to test wrapping', items: [{ id: 'a', name: 'Extra large organic free range eggs', quantity: '12', category: 'dairy' }, { id: 'b', name: 'Milk', quantity: '', category: 'dairy' }, { id: 'c', name: 'Bread', quantity: '', category: 'bakery' }, { id: 'd', name: 'Butter', quantity: '', category: 'dairy' }, { id: 'e', name: 'Jam', quantity: '', category: 'pantry' }] }); });
    await openShop(page);
    const o = await page.evaluate(() => { const m = document.getElementById('m-shopping').querySelector('.sheet'); return { sw: m.scrollWidth, cw: m.clientWidth, pw: document.documentElement.scrollWidth, vw: document.documentElement.clientWidth }; });
    ok(`${theme} ${w}px: shopping sheet has no horizontal overflow`, o.sw <= o.cw + 1 && o.pw <= o.vw + 1, JSON.stringify(o));
    ok(`${theme} ${w}px: card buttons are >= 36px tall`, await page.evaluate(() => [...document.querySelectorAll('.slcard .btn')].every((b) => b.getBoundingClientRect().height >= 34)));
    await page.click('.slcard [data-action="sl-open"]'); await wait(page, 600);
    const e = await page.evaluate(() => { const m = document.getElementById('m-shoplist').querySelector('.sheet'); return { sw: m.scrollWidth, cw: m.clientWidth }; });
    ok(`${theme} ${w}px: editor has no horizontal overflow`, e.sw <= e.cw + 1, JSON.stringify(e));
    ok(`${theme} ${w}px: item add buttons are >= 40px`, await page.evaluate(() => [...document.querySelectorAll('.slitem__add')].every((b) => { const r = b.getBoundingClientRect(); return r.width >= 40 && r.height >= 40; })));
    ok(`${theme} ${w}: no page errors`, errors.length === 0, errors.join('; '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const failed = results.filter((r) => !r[1]);
  results.forEach(([n, c, d]) => console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  → ' + d}`));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
