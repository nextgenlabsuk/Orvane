/* ==========================================================================
   DAYMATE — saved shopping lists: pure logic (no DOM, no network; tests/shoplists_logic_test.mjs)
   A saved list is { id, name, items: [{ id, name, quantity, category }] }. Adding it to the active list never
   removes or changes anything already there, except un-ticking an identical item that was already bought.
   ========================================================================== */
import { SHOP_CATEGORY_KEYS } from './shopping-logic.js';

export const LIMITS = { lists: 30, items: 100, name: 60, itemName: 80, qty: 30 };
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const newId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

/** Loose identity for "is this the same item?": case, spacing, punctuation and a trailing plural s are ignored. */
export function nameKey(name) {
  const w = clean(name, 80).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
  return w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
}

export function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = clean(raw.name, LIMITS.itemName);
  if (!name) return null;
  return { id: typeof raw.id === 'string' && raw.id ? raw.id : newId(), name, quantity: clean(raw.quantity, LIMITS.qty), category: SHOP_CATEGORY_KEYS.includes(raw.category) ? raw.category : 'other' };
}
export function cleanItems(arr) {
  const seen = new Set(); const out = [];
  (Array.isArray(arr) ? arr : []).forEach((r) => {
    const it = cleanItem(r); if (!it || out.length >= LIMITS.items) return;
    const k = nameKey(it.name); if (seen.has(k)) return; seen.add(k); out.push(it);
  });
  return out;
}
export function normaliseList(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = clean(raw.name, LIMITS.name);
  if (!name) return null;
  return { name, items: cleanItems(raw.items) };
}

/** Turn the active shopping list into template items (ticked and unticked both; duplicates merged). */
export const itemsFromShopping = (shopping) => cleanItems((shopping || []).map((s) => ({ name: s.name, quantity: s.quantity, category: s.category })));

export function uniqueName(base, lists, selfId = '') {
  const b = clean(base, LIMITS.name) || 'New list';
  const taken = new Set((lists || []).filter((l) => l.id !== selfId).map((l) => l.name.toLowerCase()));
  if (!taken.has(b.toLowerCase())) return b;
  for (let n = 2; n < 100; n++) { const c = `${b.slice(0, LIMITS.name - 3)} ${n}`; if (!taken.has(c.toLowerCase())) return c; }
  return b;
}

/**
 * Work out what adding `items` to the active list would do.
 *   mode 'new'  → skip items already waiting on the list
 *   mode 'all'  → add everything, even if it's already waiting (deliberate duplicates)
 * Items that were already bought (ticked) are un-ticked instead of duplicated, in both modes.
 * `dupes` = how many items are already waiting (that is what decides whether the person is asked).
 */
export function planAdd(items, active, mode = 'new') {
  const waiting = new Map(); const bought = new Map();
  (active || []).forEach((a) => { const k = nameKey(a.name); (a.checked ? bought : waiting).set(k, a); });
  const add = [], restore = [], skip = []; let dupes = 0;
  const done = new Set();
  (items || []).forEach((it) => {
    const k = nameKey(it.name); if (!k || done.has(k)) return; done.add(k);
    if (waiting.has(k)) { dupes++; if (mode === 'all') add.push(it); else skip.push(it); return; }
    if (bought.has(k)) { restore.push({ item: it, id: bought.get(k).id }); return; }
    add.push(it);
  });
  return { add, restore, skip, dupes };
}
