/* ==========================================================================
   Hivora — Kitchen Display: real household data (Stage 3).
   Reads straight from Supabase with the account that is signed in to Hivora on this device, under the same database
   rules as the app (so a partner's shared chores, shopping and events come through, and nothing else).
   Stage 5 swaps the signed-in account for a limited display pass; nothing else here needs to change.
   Only reads, plus one write: ticking a chore (same fields and rules as ticking it in the app).
   ========================================================================== */
import { getClient, isConfigured } from './supabase.js';
import { fromRow, toRow } from './mapping.js';
import { completeChore, reopenChore } from './household-logic.js';
import { condition, forecastUrl } from './weather.js';
import { ymd, selectChores, findBin, selectUpcoming, selectShopping } from './display-logic.js';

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

/** Everything the display needs, in one go. Throws if the network fails (the caller keeps what it had). */
export async function loadAll({ client, user }, now = new Date()) {
  const today = ymd(now);
  const [hh, appts, rems, shop, prefs] = await Promise.all([
    live(client.from('household_info').select('*').eq('category', 'chore')),
    live(client.from('appointments').select('*')),
    live(client.from('reminders').select('*').neq('category', 'bill')),
    live(client.from('shopping_items').select('*')),
    client.from('user_preferences').select('home_name,home_lat,home_lon').eq('user_id', user.id).maybeSingle(),
  ]);
  for (const r of [hh, appts, rems, shop]) if (r.error) throw r.error;
  const household = (hh.data || []).map((row) => ({ ...fromRow('household_info', row), ownerId: row.user_id }));
  const reminders = [...(appts.data || []).map((row) => fromRow('appointments', row)), ...(rems.data || []).map((row) => fromRow('reminders', row))];
  const shopping = (shop.data || []).map((row) => fromRow('shopping_items', row));
  const p = prefs && !prefs.error ? prefs.data : null;
  return {
    live: true,
    household,                                   // kept for ticking
    chores: selectChores(household, today),
    bin: findBin(household, reminders, today),
    upcoming: selectUpcoming(reminders, now, 3),
    shopping: selectShopping(shopping),
    meals: null, helpers: null,                  // not built yet: placeholder tiles
    home: p && typeof p.home_lat === 'number' ? { lat: p.home_lat, lon: p.home_lon, name: p.home_name || '' } : null,
  };
}

/** Tick (or untick) a chore, exactly as the app does. Returns the updated chore. `prev` undoes a tick made on this screen. */
export async function setChoreDone({ client, user }, chore, done, today, prev) {
  const patch = done ? completeChore(chore, today) : reopenChore(chore, prev || {});
  const next = { ...chore, ...patch, updatedAt: new Date().toISOString() };
  const owner = chore.ownerId || user.id;
  const row = toRow('household', next, owner, {});
  delete row.user_id; delete row.id; delete row.circle_id; delete row.created_at; delete row.deleted_at;   // never change who owns it or where it's shared
  const { data, error } = await client.from('household_info').update(row).eq('user_id', owner).eq('id', chore.id).select('id');
  if (error) throw error;
  if (!data || !data.length) throw new Error('not-saved');   // no row changed: someone changed it first, or it was removed
  return next;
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
