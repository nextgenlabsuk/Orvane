/* ==========================================================================
   Hivora — meal planner: pure helpers (no DOM, no network).
   A meal on a day:  { kind: 'plan', date: 'YYYY-MM-DD', slot: 'breakfast'|'lunch'|'dinner', title, note, recipeId }
   A saved meal:     { kind: 'recipe', title, ingredients: ['Potatoes', …], note }
   ========================================================================== */
export const SLOTS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']];
export const SLOT_KEYS = SLOTS.map(([k]) => k);
export const slotName = (k) => (SLOTS.find(([s]) => s === k) || [, ''])[1];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };

/** A clean ingredient list: trimmed, no blanks, no duplicates (ignoring case), at most 30 of 60 characters. */
export function cleanIngredients(list) {
  const out = []; const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((x) => {
    const t = clean(x, 60); const k = t.toLowerCase();
    if (!t || seen.has(k) || out.length >= 30) return;
    seen.add(k); out.push(t);
  });
  return out;
}
/** Ingredients typed in one box: one per line, or separated by commas. */
export const splitIngredients = (text) => cleanIngredients(String(text || '').split(/[\n,]+/));

/** A stored meal, checked and tidied (or null if it can't be one). */
export function normalise(m) {
  if (!m || typeof m !== 'object') return null;
  const title = clean(m.title, 80); if (!title) return null;
  const note = clean(m.note, 200);
  if (m.kind === 'recipe') return { kind: 'recipe', title, note, ingredients: cleanIngredients(m.ingredients) };
  if (!DATE_RE.test(String(m.date || '')) || !SLOT_KEYS.includes(m.slot)) return null;
  return { kind: 'plan', title, note, date: m.date, slot: m.slot, recipeId: typeof m.recipeId === 'string' ? m.recipeId.slice(0, 64) : '' };
}

/** Monday of the week that `date` is in. */
export function weekStart(date) { const d = parse(date); const back = (d.getDay() + 6) % 7; d.setDate(d.getDate() - back); return ymd(d); }
export const weekDays = (start) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

/** What's planned on a day: { breakfast, lunch, dinner } (each a meal or null). If two people planned the same slot, the newest wins. */
export function dayPlan(meals, date) {
  const out = { breakfast: null, lunch: null, dinner: null };
  for (const m of meals || []) {
    if (!m || m.kind !== 'plan' || m.date !== date || !SLOT_KEYS.includes(m.slot)) continue;
    const cur = out[m.slot];
    if (!cur || String(m.updatedAt || '') > String(cur.updatedAt || '')) out[m.slot] = m;
  }
  return out;
}

/** Saved meals, most used first (then A–Z). */
export function recipesByUse(meals) {
  const uses = new Map();
  for (const m of meals || []) if (m && m.kind === 'plan' && m.recipeId) uses.set(m.recipeId, (uses.get(m.recipeId) || 0) + 1);
  return (meals || []).filter((m) => m && m.kind === 'recipe').sort((a, b) => (uses.get(b.id) || 0) - (uses.get(a.id) || 0) || a.title.localeCompare(b.title));
}
/** The saved meal with this title (ignoring case), if there is one. */
export const findRecipe = (meals, title) => { const t = clean(title, 80).toLowerCase(); return (meals || []).find((m) => m && m.kind === 'recipe' && m.title.toLowerCase() === t) || null; };

const norm = (s) => clean(s, 80).toLowerCase().replace(/\b(\d+\s*(?:x|g|kg|ml|l)?\s+)/g, '').replace(/oes$/, 'o').replace(/s$/, '');
/** Which ingredients still need adding to the shopping list: not already on it (still to get), no repeats.
    `wanted` is a list of names; `shopping` is the shopping list. Matching ignores case and a trailing "s". */
export function missingIngredients(wanted, shopping) {
  const have = new Set((shopping || []).filter((i) => i && !i.checked && !i.deletedAt).map((i) => norm(i.name)));
  const out = []; const seen = new Set();
  for (const w of wanted || []) {
    const n = norm(w); if (!n || have.has(n) || seen.has(n)) continue;
    seen.add(n); out.push(clean(w, 80));
  }
  return out;
}

/** Every ingredient for the meals planned from `from` to `to` (inclusive) that came from a saved meal with ingredients.
    Returns [{ name, forDate }] in date order (the first day each one is needed). */
export function ingredientsFor(meals, from, to) {
  const recipes = new Map((meals || []).filter((m) => m && m.kind === 'recipe').map((r) => [r.id, r]));
  const out = [];
  const plans = (meals || []).filter((m) => m && m.kind === 'plan' && m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date) || SLOT_KEYS.indexOf(a.slot) - SLOT_KEYS.indexOf(b.slot));
  for (const p of plans) {
    const r = (p.recipeId && recipes.get(p.recipeId)) || findRecipe(meals, p.title);
    if (r) r.ingredients.forEach((name) => out.push({ name, forDate: p.date }));
  }
  return out;
}

/** "Mon 7 – Sun 13 Dec" for the week header. */
export function weekLabel(start) {
  const a = parse(start), b = parse(addDays(start, 6));
  const day = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
  const mon = (d) => d.toLocaleDateString('en-GB', { month: 'short' });
  return a.getMonth() === b.getMonth() ? `${day(a)} – ${day(b)} ${mon(b)}` : `${day(a)} ${mon(a)} – ${day(b)} ${mon(b)}`;
}

/** 0.51.0: the ingredients for one planned meal (from its saved meal), each marked `onList` when it's already
 *  on the shopping list and not ticked off. [] when the meal has no saved ingredients. */
export function mealIngredients(meals, plan, shopping) {
  if (!plan) return [];
  const recipes = (meals || []).filter((m) => m && m.kind === 'recipe');
  const r = (plan.recipeId && recipes.find((x) => x.id === plan.recipeId)) || findRecipe(meals, plan.title);
  if (!r || !r.ingredients || !r.ingredients.length) return [];
  const listed = new Set((shopping || []).filter((i) => i && !i.checked && !i.deletedAt).map((i) => norm(i.name)));
  return r.ingredients.map((name) => ({ name, onList: listed.has(norm(name)) }));
}
