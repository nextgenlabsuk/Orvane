/* ==========================================================================
   Hivora — Kitchen Display: real household data (Stage 3).
   Reads straight from Supabase with the account that is signed in to Hivora on this device, under the same database
   rules as the app (so a partner's shared chores, shopping and events come through, and nothing else).
   Stage 5: a paired display (no sign-in) uses its own secret instead, through the display_* database functions
   (supabase/migrations/026_kitchen_displays.sql). They return only what this screen needs.
   Two kinds of connection, same results:  { kind: 'account', client, user }  or  { kind: 'token', token }.
   Writes: ticking a chore, adding a shopping item, adding a calendar event. Nothing else.
   ========================================================================== */
import { getClient, isConfigured } from './supabase.js';
import { CONFIG } from './config.js';
import { fromRow, toRow } from './mapping.js';
import { completeChore, reopenChore } from './household-logic.js';
import { condition, forecastUrl } from './weather.js';
import { ymd, selectChores, findBin, selectUpcoming, selectShopping, selectMeals } from './display-logic.js';
import { children as helperKids, weekStatus, jobsToday } from './helpers-logic.js';

const live = (q) => q.is('deleted_at', null);

/** The signed-in Hivora account on this device, or null (not signed in / accounts not set up / offline at start). */
export async function connect() {
  if (!isConfigured()) return null;
  try {
    const client = await getClient();
    const { data } = await client.auth.getSession();
    const user = data && data.session && data.session.user;
    return user ? { client, user } : null;
  } catch (_) { return null; }
}

/** Call one of the display_* database functions over plain HTTPS (no Supabase library needed on a paired display).
    Throws Error('unavailable') if the database doesn't have it yet, Error('offline') if it can't be reached. */
export async function rpc(name, args) {
  let r;
  try {
    const key = CONFIG.supabaseAnonKey.trim();
    r = await fetch(`${CONFIG.supabaseUrl.trim()}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args), cache: 'no-store' });
  } catch (_) { throw new Error('offline'); }
  if (r.status === 404) throw new Error('unavailable');
  if (!r.ok) throw new Error('offline');
  return r.json();
}

/** Turn database rows into what the screen shows. */
function shape(rows, now) {
  const today = ymd(now);
  const household = (rows.chores || []).map((row) => ({ ...fromRow('household_info', row), ownerId: row.user_id }));
  const reminders = [...(rows.appointments || []).map((row) => fromRow('appointments', row)), ...(rows.reminders || []).filter((r) => r.category !== 'bill').map((row) => fromRow('reminders', row))];
  const shopping = (rows.shopping || []).map((row) => ({ ...fromRow('shopping_items', row), ownerId: row.user_id }));
  const p = rows.home;
  // Meals: only once the database has the meal planner (rows.meals present); before that the tile says "coming soon".
  const planned = Array.isArray(rows.meals) ? rows.meals.map((row) => fromRow('meals', { ...row, day: row.day })).filter((m) => m.kind === 'plan') : null;
  const mealBits = planned ? selectMeals(planned, today) : { meals: null, tomorrow: null };
  return {
    live: true,
    household,                                   // kept for ticking
    chores: selectChores(household, today),
    bin: findBin(household, reminders, today),
    upcoming: selectUpcoming(reminders, now, 3),
    shopping: selectShopping(shopping),
    meals: mealBits.meals, tomorrow: mealBits.tomorrow,
    helpers: rows.helpers === undefined ? null : rows.helpers,   // 0.60.0: { kids, pin } (null = database without it yet → placeholder)
    home: p && typeof p.lat === 'number' ? { lat: p.lat, lon: p.lon, name: p.name || '' } : null,
    device: rows.device || null,
  };
}

/** Everything the display needs, in one go. Throws if the network fails (the caller keeps what it had);
    Error('not_paired') if this display has been removed in Settings. */
export async function loadAll(conn, now = new Date()) {
  if (conn.kind === 'token') {
    const r = await rpc('display_data', { p_token: conn.token });
    if (r && !r.ok && r.error === 'not_premium') { const e = new Error('not_premium'); e.device = r.device || null; throw e; }
    if (!r || !r.ok) throw new Error(r && r.error === 'not_paired' ? 'not_paired' : 'offline');
    return shape({ ...r, helpers: await helpersToken(conn) }, now);
  }
  const { client, user } = conn;
  // Kitchen Display is Premium (a Premium partner covers both). Older databases without the check just carry on.
  try { const p = await client.rpc('is_premium', { p_user: user.id }); if (p && !p.error && p.data === false) throw new Error('not_premium'); }
  catch (e) { if (e && e.message === 'not_premium') throw e; }
  const from = new Date(now); from.setDate(from.getDate() - 1); const to = new Date(now); to.setDate(to.getDate() + 2);
  // Meals need migration 029; a database without them just means "no meal planner yet" (never a failed refresh).
  const mealsQ = (async () => { try { return await client.from('meals').select('*').eq('kind', 'plan').gte('day', ymd(from)).lte('day', ymd(to)).is('deleted_at', null); } catch (_) { return { error: true }; } })();
  const [hh, appts, rems, shop, prefs, ml] = await Promise.all([
    live(client.from('household_info').select('*').eq('category', 'chore')),
    live(client.from('appointments').select('*')),
    live(client.from('reminders').select('*').neq('category', 'bill')),
    live(client.from('shopping_items').select('*')),
    client.from('user_preferences').select('home_name,home_lat,home_lon').eq('user_id', user.id).maybeSingle(),
    mealsQ,
  ]);
  for (const r of [hh, appts, rems, shop]) if (r.error) throw r.error;
  const p = prefs && !prefs.error ? prefs.data : null;
  return shape({ chores: hh.data, appointments: appts.data, reminders: rems.data, shopping: shop.data, meals: ml && !ml.error ? ml.data : undefined,
    helpers: await helpersAccount(conn, now),
    home: p ? { name: p.home_name, lat: p.home_lat, lon: p.home_lon } : null }, now);
}

/* ---------- 0.60.0: Little Helpers ----------
   Each child: { id, name, emoji, colour, goal, prize, jobs, stars (this week), today, jobsDone: [names] }.
   Returns null when the database doesn't have it yet (the tile then says "coming soon"), never a failed refresh. */
const kidShape = (k) => ({ id: k.id, name: k.name || '', emoji: k.emoji || '', colour: k.colour || '', goal: Math.max(1, Math.min(100, Number(k.goal) || 10)), prize: k.prize || '',
  jobs: Array.isArray(k.jobs) ? k.jobs.slice(0, 12) : [], stars: Number(k.stars) || 0, today: Number(k.today) || 0, jobsDone: Array.isArray(k.jobs_done || k.jobsDone) ? (k.jobs_done || k.jobsDone) : [] });
async function helpersToken(conn) {
  try {
    const r = await rpc('display_helpers', { p_token: conn.token });
    return r && r.ok ? { kids: (r.kids || []).map(kidShape), pin: !!r.pin } : null;
  } catch (_) { return null; }
}
async function helpersAccount(conn, now) {
  try {
    const { client } = conn; const today = ymd(now);
    const from = new Date(now); from.setDate(from.getDate() - 7);
    const [rows, pin] = await Promise.all([
      live(client.from('helpers').select('*').or(`kind.eq.child,day.gte.${ymd(from)}`)),
      client.rpc('helpers_pin_status'),
    ]);
    if (rows.error) return null;
    const list = rows.data.map((row) => fromRow('helpers', row)).filter((x) => x && !x.invalid);
    const kids = helperKids(list).map((k) => {
      const w = weekStatus(list, k, today); const jobs = jobsToday(list, k, today);
      return kidShape({ ...k, stars: w.count, today: list.filter((s) => s.kind === 'star' && s.childId === k.id && s.date === today).length, jobsDone: jobs.filter((j) => j.star).map((j) => j.name) });
    });
    return { kids, pin: !!(pin && !pin.error && pin.data && pin.data.pin) };
  } catch (_) { return null; }
}

/** Give a star with the parent PIN (or untick a job ticked today) → { ok, removed } or { ok:false, error, left?, wait? }. */
export async function giveStar(conn, pin, childId, name, source = '') {
  let r;
  if (conn.kind === 'token') r = await rpc('display_give_star', { p_token: conn.token, p_pin: pin, p_child: childId, p_name: name, p_source: source });
  else {
    const { data, error } = await conn.client.rpc('helpers_give_star_pin', { p_pin: pin, p_child: childId, p_name: name, p_source: source });
    if (error) throw new Error(/could not find|PGRST202|404/i.test(`${error.code} ${error.message}`) ? 'unavailable' : 'offline');
    r = data;
  }
  if (!r) throw new Error('offline');
  return r.ok ? { ok: true, removed: !!r.removed } : { ok: false, error: r.error || 'offline', left: r.left, wait: r.wait };
}

/** Tick (or untick) a chore, exactly as the app does. Returns the updated chore. `prev` undoes a tick made on this screen. */
export async function setChoreDone(conn, chore, done, today, prev) {
  const patch = done ? completeChore(chore, today) : reopenChore(chore, prev || {});
  const next = { ...chore, ...patch, updatedAt: new Date().toISOString() };
  if (conn.kind === 'token') {
    const r = await rpc('display_set_chore', { p_token: conn.token, p_owner: chore.ownerId, p_id: chore.id, p_value: toRow('household', next, chore.ownerId, {}).value });
    if (!r || !r.ok) throw new Error((r && r.error) || 'not-saved');
    return next;
  }
  const { client, user } = conn;
  const owner = chore.ownerId || user.id;
  const row = toRow('household', next, owner, {});
  delete row.user_id; delete row.id; delete row.circle_id; delete row.created_at; delete row.deleted_at;   // never change who owns it or where it's shared
  const { data, error } = await client.from('household_info').update(row).eq('user_id', owner).eq('id', chore.id).select('id');
  if (error) throw error;
  if (!data || !data.length) throw new Error('not-saved');   // no row changed: someone changed it first, or it was removed
  return next;
}

/** Has anything on the display changed since `last`? (a paired display asks every few seconds; cheap) → { v, changed }.
    Throws like loadAll. Account mode has no fingerprint: always "changed" (it refreshes on a slower timer instead). */
export async function checkVersion(conn, last) {
  if (conn.kind !== 'token') return { v: '', changed: true };
  const r = await rpc('display_version', { p_token: conn.token });
  if (r && !r.ok && (r.error === 'not_paired' || r.error === 'not_premium')) throw new Error(r.error);
  if (!r || !r.ok) throw new Error('offline');
  return { v: r.v, changed: r.v !== last };
}

/** Tap a shopping item: got it / need it again. */
export async function setShoppingGot(conn, item, got) {
  if (conn.kind === 'token') {
    const r = await rpc('display_set_shopping', { p_token: conn.token, p_owner: item.ownerId, p_id: item.id, p_checked: !!got });
    if (!r || !r.ok) throw new Error((r && r.error) || 'not-saved');
    return;
  }
  const { client, user } = conn;
  const owner = item.ownerId || user.id;
  const { data, error } = await client.from('shopping_items').update({ checked: !!got, updated_at: new Date().toISOString() }).eq('user_id', owner).eq('id', item.id).select('id');
  if (error) throw error;
  if (!data || !data.length) throw new Error('not-saved');
}

/** Remove a shopping item (like removing it in the app: marked deleted, so phones drop it on their next sync). */
export async function removeShopping(conn, item) {
  if (conn.kind === 'token') {
    const r = await rpc('display_remove_shopping', { p_token: conn.token, p_owner: item.ownerId, p_id: item.id });
    if (!r || !r.ok) throw new Error((r && r.error) || 'not-saved');
    return;
  }
  const { client, user } = conn; const t = new Date().toISOString();
  const { data, error } = await client.from('shopping_items').update({ deleted_at: t, updated_at: t }).eq('user_id', item.ownerId || user.id).eq('id', item.id).select('id');
  if (error) throw error;
  if (!data || !data.length) throw new Error('not-saved');
}

/** Remove everything already ticked as got. */
export async function clearGot(conn, items) {
  if (conn.kind === 'token') {
    const r = await rpc('display_clear_got', { p_token: conn.token });
    if (!r || !r.ok) throw new Error((r && r.error) || 'not-saved');
    return;
  }
  for (const it of items.filter((i) => i.got)) await removeShopping(conn, it);
}

const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const tidy = (s, max) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Add to the shopping list (the shared one if this person shares a list). */
export async function addShopping(conn, name) {
  const nm = tidy(name, 80); if (!nm) throw new Error('empty');
  if (conn.kind === 'token') {
    const r = await rpc('display_add_shopping', { p_token: conn.token, p_name: nm });
    if (!r || !r.ok) throw new Error((r && r.error) || 'not-saved');
    return;
  }
  const { client, user } = conn;
  const c = await client.from('circle_members').select('circle_id').eq('user_id', user.id).maybeSingle();
  const { error } = await client.from('shopping_items').insert({ user_id: user.id, id: uuid(), name: nm, circle_id: (c && c.data && c.data.circle_id) || null });
  if (error) throw error;
}

/** Add a calendar event (private to the person, as when added in the app). time '' = all day. */
export async function addEvent(conn, { title, date, time }) {
  const t = tidy(title, 120); if (!t) throw new Error('empty');
  if (conn.kind === 'token') {
    const r = await rpc('display_add_event', { p_token: conn.token, p_title: t, p_date: date, p_time: time || null });
    if (!r || !r.ok) throw new Error((r && r.error) || 'not-saved');
    return;
  }
  const { client, user } = conn;
  const { error } = await client.from('appointments').insert({ user_id: user.id, id: uuid(), title: t, appt_date: date, appt_time: time || null });
  if (error) throw error;
}

/** Current weather for the home location saved in Hivora (or the one saved on this device). Null if unknown or offline. */
export async function loadWeather(home) {
  let loc = home;
  if (!loc) { try { const j = JSON.parse(localStorage.getItem('daymate:weather-loc') || 'null'); if (j && typeof j.lat === 'number') loc = j; } catch (_) { /* none */ } }
  if (!loc) return null;
  const r = await fetch(forecastUrl(loc.lat, loc.lon)); if (!r.ok) return null;
  const j = await r.json(); const c = j && j.current; if (!c) return null;
  const [text, kind] = condition(c.weather_code);
  const icon = !c.is_day ? 'moon' : kind === 'sun' ? 'sun' : 'cloud';
  return { temp: c.temperature_2m, text, icon };
}

/* ---------- 0.56.0: Money behind a PIN (supabase/migrations/030_display_money.sql) ----------
   pin null = "is Money on for this display?" → { on }. With a PIN → { ok, figures, updatedAt } or { error: wrong|locked|off, left, wait }.
   The PIN is checked by the database, never here; the figures are only kept in memory while they're on screen. */
export async function moneyCall(conn, pin = null) {
  let r;
  if (conn.kind === 'token') r = await rpc('display_money', { p_token: conn.token, p_pin: pin });
  else {
    const { data, error } = await conn.client.rpc('money_display_get', { p_pin: pin });
    if (error) throw new Error(/could not find|PGRST202|404/i.test(`${error.code} ${error.message}`) ? 'unavailable' : 'offline');
    r = data;
  }
  if (!r) throw new Error('offline');
  if (pin === null) return { on: r.error === 'pin' && !!r.enabled };
  if (r.ok) return { ok: true, figures: r.figures || {}, updatedAt: r.updated_at || '' };
  return { ok: false, error: r.error || 'offline', left: r.left, wait: r.wait };
}
