// Pure logic for saved shopping lists. Run: node tests/shoplists_logic_test.mjs
import { nameKey, cleanItems, normaliseList, itemsFromShopping, uniqueName, planAdd, LIMITS } from '../app/js/shoplists-logic.js';
import { toRow, fromRow, tableFor, colFor, fingerprint, SYNC_COLLECTIONS } from '../app/js/mapping.js';
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; console.log('FAIL', n, d); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`);

eq('nameKey ignores case/space/plural/punctuation', [nameKey('  Eggs! '), nameKey('egg'), nameKey('Glass'), nameKey('BEANS')], ['egg', 'egg', 'glass', 'bean']);
ok('nameKey distinguishes different items', nameKey('milk') !== nameKey('almond milk'));
// cleaning
const items = cleanItems([{ name: ' Milk ', quantity: '2 litres', category: 'dairy' }, { name: 'milks' }, { name: '' }, null, 'x', { name: 'Bread', category: 'nonsense' }]);
eq('cleanItems: trims, dedupes (plural), drops junk', items.map((i) => i.name), ['Milk', 'Bread']);
ok('cleanItems: bad category → other, ids assigned', items[1].category === 'other' && items.every((i) => typeof i.id === 'string' && i.id));
ok('cleanItems: caps at 100', cleanItems(Array.from({ length: 150 }, (_, i) => ({ name: `item ${i}x` }))).length === LIMITS.items);
ok('cleanItems: long name/qty clipped', (() => { const [i] = cleanItems([{ name: 'a'.repeat(200), quantity: 'q'.repeat(99) }]); return i.name.length === 80 && i.quantity.length === 30; })());
ok('normaliseList: needs a name', normaliseList({ name: '  ', items: [] }) === null && normaliseList(null) === null && normaliseList({ name: 'Weekly', items: [{ name: 'Tea' }] }).items.length === 1);
ok('normaliseList: name clipped to 60', normaliseList({ name: 'n'.repeat(100) }).name.length === 60);
// from shopping
const shop = [{ name: 'Milk', quantity: '2', category: 'dairy', checked: true }, { name: 'Bread', quantity: '', category: 'bakery', checked: false }, { name: 'milk', quantity: '1', category: 'dairy', checked: false }];
eq('itemsFromShopping: keeps ticked + unticked, merges duplicates, drops ids/checked', itemsFromShopping(shop).map((i) => [i.name, i.quantity, i.category]), [['Milk', '2', 'dairy'], ['Bread', '', 'bakery']]);
// unique names
eq('uniqueName', [uniqueName('Weekly', [{ id: 'a', name: 'weekly' }]), uniqueName('Weekly', [{ id: 'a', name: 'weekly' }], 'a'), uniqueName('', [])], ['Weekly 2', 'Weekly', 'New list']);
// planAdd
const tpl = [{ name: 'Milk', quantity: '2', category: 'dairy' }, { name: 'Eggs' }, { name: 'Bread' }];
let p = planAdd(tpl, [], 'new');
ok('planAdd: empty active → add all, no dupes', p.add.length === 3 && p.dupes === 0 && !p.restore.length && !p.skip.length);
const active = [{ id: '1', name: 'milk', checked: false }, { id: '2', name: 'Egg', checked: true }, { id: '3', name: 'Cheese', checked: false }];
p = planAdd(tpl, active, 'new');
eq('planAdd new: skips waiting, restores bought, adds rest', [p.add.map((i) => i.name), p.restore.map((r) => r.id), p.skip.map((i) => i.name), p.dupes], [['Bread'], ['2'], ['Milk'], 1]);
p = planAdd(tpl, active, 'all');
eq('planAdd all: duplicates waiting item on purpose, still restores bought', [p.add.map((i) => i.name), p.restore.map((r) => r.id), p.skip.length], [['Milk', 'Bread'], ['2'], 0]);
ok('planAdd never mutates the active list', JSON.stringify(active) === JSON.stringify([{ id: '1', name: 'milk', checked: false }, { id: '2', name: 'Egg', checked: true }, { id: '3', name: 'Cheese', checked: false }]));
ok('planAdd: only-bought matches need no question (dupes 0)', planAdd([{ name: 'Egg' }], [{ id: '2', name: 'eggs', checked: true }], 'new').dupes === 0);
ok('planAdd: template with repeated names is added once', planAdd([{ name: 'Tea' }, { name: 'tea' }], [], 'new').add.length === 1);
ok('planAdd: empty template', planAdd([], active, 'new').add.length === 0);
// mapping / sync
ok('shoplists is a synced collection', SYNC_COLLECTIONS.includes('shoplists'));
ok('table/collection mapping', tableFor('shoplists', {}) === 'shopping_lists' && colFor('shopping_lists') === 'shoplists');
const rec = { id: '0b271515-f8b4-4dc0-b31e-9319d40671b6', name: 'Weekly shop', items: [{ id: 'a', name: 'Milk', quantity: '2', category: 'dairy' }], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' };
const row = toRow('shoplists', rec, 'u1');
ok('toRow: owner, name, items, stamps, not deleted', row.user_id === 'u1' && row.name === 'Weekly shop' && row.items.length === 1 && row.deleted_at === null && row.updated_at === rec.updatedAt);
const back = fromRow('shopping_lists', { ...row, created_at: rec.createdAt });
ok('fromRow round-trips name, items and quantity/category', back.name === 'Weekly shop' && back.items[0].quantity === '2' && back.items[0].category === 'dairy' && back.id === rec.id);
ok('fromRow tolerates bad server data', (() => { const b = fromRow('shopping_lists', { id: rec.id, name: '', items: 'oops', created_at: rec.createdAt, updated_at: rec.updatedAt }); return b.name === 'Saved list' && Array.isArray(b.items) && b.items.length === 0; })());
ok('fingerprint: same name = same list', fingerprint('shoplists', { name: 'Weekly Shop' }) === fingerprint('shoplists', { name: ' weekly  shop ' }));
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
