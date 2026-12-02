/* ==========================================================================
   DAYMATE — wellbeing logic (pure: no DOM, no network; unit-tested in tests/wellbeing_logic_test.mjs)
   One table (wellbeing_entries) holds everything, told apart by `kind`:
     mood       value 1–5                       (one per day)
     water      value = glasses                 (one per day)
     sleep      value = minutes slept           (one per day, dated the morning you woke)
     habit      ref = habit id, value 1         (one per habit per day = done)
     habit_def  text = habit name, value 1      (a habit you're tracking)
     note       text = the note
   Two devices can briefly write the same day twice; reading always takes the newest.
   Nothing here gives advice or judges a number: targets are yours.
   ========================================================================== */

export const KINDS = ['mood', 'water', 'sleep', 'habit', 'habit_def', 'note'];
export const MOODS = [[1, 'Very low', '😞'], [2, 'Low', '🙁'], [3, 'Okay', '😐'], [4, 'Good', '🙂'], [5, 'Great', '😄']];
export const HABIT_STARTERS = ['Go for a walk', 'Read for a bit', 'Stretch', 'Phone-free hour', 'Call a friend', 'Quiet time'];
export const LIMITS = { note: 500, habit: 40, maxHabits: 8, maxWater: 30, maxSleep: 1440, waterGoal: [1, 20], sleepGoal: [4, 12] };
export const DEFAULT_GOALS = { water: 8, sleepHours: 8 };

const pad = (n) => String(n).padStart(2, '0');
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toStr(parse(s)) === s;
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return toStr(d); };
/** The last n days ending at `today`, oldest first. */
export const lastDays = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : NaN);

/** Clean any object into a valid entry, or null. Used when loading local data and pulling from the cloud. */
export function normalise(raw) {
  if (!raw || typeof raw !== 'object' || !KINDS.includes(raw.kind) || !isDay(raw.day)) return null;
  const e = { kind: raw.kind, day: raw.day, ref: '', value: 0, text: '' };
  const v = int(raw.value);
  switch (raw.kind) {
    case 'mood': if (!(v >= 1 && v <= 5)) return null; e.value = v; break;
    case 'water': if (!(v >= 0 && v <= LIMITS.maxWater)) return null; e.value = v; break;
    case 'sleep': if (!(v >= 0 && v <= LIMITS.maxSleep)) return null; e.value = v; break;
    case 'habit': e.ref = clean(raw.ref, 40); if (!e.ref) return null; e.value = 1; break;
    case 'habit_def': e.text = clean(raw.text, LIMITS.habit).replace(/\n/g, ' '); if (!e.text) return null; e.value = 1; break;
    case 'note': e.text = clean(raw.text, LIMITS.note); if (!e.text) return null; break;
    default: return null;
  }
  return e;
}

/* ---- reading ---- */
const newer = (a, b) => String(a.updatedAt || a.createdAt || '').localeCompare(String(b.updatedAt || b.createdAt || '')) >= 0;
/** The entry for one day + kind (+ habit ref). If two devices both wrote one, the newest wins. */
export function entryFor(entries, day, kind, ref = '') {
  let best = null;
  for (const e of entries) if (e.day === day && e.kind === kind && (e.ref || '') === ref && (!best || newer(e, best))) best = e;
  return best;
}
/** Every duplicate for a day + kind + ref (so the app can tidy them away). */
export const duplicatesOf = (entries, day, kind, ref = '') => {
  const keep = entryFor(entries, day, kind, ref);
  return entries.filter((e) => e.day === day && e.kind === kind && (e.ref || '') === ref && e !== keep);
};
export const habits = (entries) => entries.filter((e) => e.kind === 'habit_def').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.text.localeCompare(b.text));
export const notes = (entries) => entries.filter((e) => e.kind === 'note' && e.text && !e.invalid).sort((a, b) => b.day.localeCompare(a.day) || String(b.createdAt).localeCompare(String(a.createdAt)));

export function today(entries, day) {
  const mood = entryFor(entries, day, 'mood'), water = entryFor(entries, day, 'water'), sleep = entryFor(entries, day, 'sleep');
  const done = new Set(entries.filter((e) => e.day === day && e.kind === 'habit').map((e) => e.ref));
  return { mood: mood ? mood.value : 0, water: water ? water.value : 0, sleep: sleep ? sleep.value : null, habitsDone: done };
}

/* ---- formatting ---- */
export const moodLabel = (v) => (MOODS.find(([n]) => n === v) || [0, 'Not logged'])[1];
export function fmtSleep(min) {
  if (min === null || min === undefined || Number.isNaN(min)) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
export const splitSleep = (min) => ({ h: Math.floor((min || 0) / 60), m: Math.round(((min || 0) % 60) / 15) * 15 % 60 });

/* ---- history ---- */
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** Consecutive days a habit was done, counting back from today (or from yesterday if today isn't done yet). */
export function streak(entries, habitId, todayStr) {
  const done = new Set(entries.filter((e) => e.kind === 'habit' && e.ref === habitId).map((e) => e.day));
  let d = done.has(todayStr) ? todayStr : addDays(todayStr, -1), n = 0;
  while (done.has(d) && n < 3650) { n++; d = addDays(d, -1); }
  return n;
}
/** Everything the history view needs for the last n days. */
export function history(entries, todayStr, n) {
  const days = lastDays(todayStr, n);
  const hs = habits(entries);
  const rows = days.map((day) => {
    const t = today(entries, day);
    return { day, mood: t.mood, water: t.water, sleep: t.sleep, habits: Object.fromEntries(hs.map((h) => [h.id, t.habitsDone.has(h.id)])) };
  });
  const moods = rows.filter((r) => r.mood).map((r) => r.mood);
  const waters = rows.filter((r) => r.water > 0).map((r) => r.water);
  const sleeps = rows.filter((r) => r.sleep !== null && r.sleep > 0).map((r) => r.sleep);
  return {
    days: rows,
    avgMood: avg(moods), avgWater: avg(waters), avgSleep: avg(sleeps),
    moodDays: moods.length, waterDays: waters.length, sleepDays: sleeps.length,
    loggedDays: rows.filter((r) => r.mood || r.water > 0 || r.sleep !== null || Object.values(r.habits).some(Boolean)).length,
    maxWater: Math.max(0, ...rows.map((r) => r.water)), maxSleep: Math.max(0, ...rows.map((r) => r.sleep || 0)),
    habitStats: hs.map((h) => ({ id: h.id, name: h.text, done: rows.filter((r) => r.habits[h.id]).length, of: n, streak: streak(entries, h.id, todayStr), dots: rows.map((r) => !!r.habits[h.id]) })),
  };
}
export const rounded = (x, dp = 1) => (x === null ? null : Math.round(x * 10 ** dp) / 10 ** dp);
