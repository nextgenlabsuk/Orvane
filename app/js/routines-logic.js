/* ==========================================================================
   DAYMATE — Wellbeing routines: pure logic (no DOM, no network; tests/routines_logic_test.mjs)
   A routine is { id, name, repeat: 'daily'|'weekly', days: [0-6, 0 = Sunday], time: 'HH:MM' | '', steps: [{ id, text }],
   paused, log: { 'YYYY-MM-DD': [stepId, …] } }. Dates are plain 'YYYY-MM-DD' strings in the person's own time zone.
   Nothing here is medical: it only remembers the person's own words and which steps they ticked.
   ========================================================================== */
export const LIMITS = { name: 40, step: 60, steps: 12, routines: 12, keepDays: 90 };
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];                       // Monday first
export const DAY_SHORT = { 0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const newStepId = () => `s${Math.random().toString(36).slice(2, 8)}`;

export const STARTERS = [
  { name: 'Morning routine', repeat: 'daily', time: '07:30', steps: ['Drink a glass of water', 'Wash and get dressed', 'Make the bed', 'Have breakfast', 'Check today’s plan'] },
  { name: 'Evening routine', repeat: 'daily', time: '19:30', steps: ['Tidy the kitchen', 'Lay out tomorrow’s things', 'Check tomorrow’s plan'] },
  { name: 'Bedtime routine', repeat: 'daily', time: '21:30', steps: ['Phone on charge', 'Brush teeth', 'Lights down', 'Read for a bit'] },
  { name: 'Personal care', repeat: 'weekly', days: [1, 4], steps: ['Shower', 'Skincare', 'Nails'] },
  { name: 'Exercise', repeat: 'weekly', days: [1, 3, 5], steps: ['Warm up', 'Workout', 'Stretch'] },
  { name: 'Hydration', repeat: 'daily', steps: ['Glass of water on waking', 'Water bottle filled', 'Glass with lunch', 'Glass with dinner'] },
];

export function weekday(day) { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getDay(); }
export function addDays(day, n) { const [y, m, d] = day.split('-').map(Number); const t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; }

export function cleanSteps(arr) {
  const out = []; const ids = new Set();
  (Array.isArray(arr) ? arr : []).forEach((s) => {
    if (out.length >= LIMITS.steps) return;
    const text = clean(s && typeof s === 'object' ? s.text : s, LIMITS.step); if (!text) return;
    let id = s && typeof s === 'object' && typeof s.id === 'string' && /^[\w-]{1,12}$/.test(s.id) ? s.id : '';
    if (!id || ids.has(id)) { do { id = newStepId(); } while (ids.has(id)); }
    ids.add(id); out.push({ id, text });
  });
  return out;
}
export function cleanDays(arr) { return [...new Set((Array.isArray(arr) ? arr : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b)); }

/** Keep only well-formed days within the last `keepDays`, and only step ids that still exist. */
export function cleanLog(log, steps, today) {
  const ids = new Set(steps.map((s) => s.id)); const out = {};
  const oldest = today && DATE_RE.test(today) ? addDays(today, -LIMITS.keepDays) : '';
  if (log && typeof log === 'object') Object.keys(log).sort().forEach((d) => {
    if (!DATE_RE.test(d) || (oldest && d < oldest)) return;
    const done = [...new Set((Array.isArray(log[d]) ? log[d] : []).filter((x) => typeof x === 'string' && ids.has(x)))];
    if (done.length) out[d] = done;
  });
  return out;
}

export function normalise(raw, today = '') {
  if (!raw || typeof raw !== 'object') return null;
  const name = clean(raw.name, LIMITS.name); if (!name) return null;
  const steps = cleanSteps(raw.steps);
  const repeat = raw.repeat === 'weekly' ? 'weekly' : 'daily';
  let days = cleanDays(raw.days);
  if (repeat === 'weekly' && !days.length) return null;
  if (repeat === 'daily') days = [];
  return { name, repeat, days, time: typeof raw.time === 'string' && TIME_RE.test(raw.time) ? raw.time : '', steps, paused: raw.paused === true, log: cleanLog(raw.log, steps, today) };
}

export const scheduledOn = (r, day) => !r.paused && (r.repeat === 'daily' || r.days.includes(weekday(day)));
export const doneIds = (r, day) => new Set(((r.log || {})[day] || []).filter((id) => r.steps.some((s) => s.id === id)));
export function progress(r, day) {
  const total = r.steps.length; const done = doneIds(r, day).size;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0, complete: total > 0 && done === total };
}

/** New log (never mutates). */
export function withStep(r, day, stepId, on) {
  if (!r.steps.some((s) => s.id === stepId)) return r.log;
  const cur = doneIds(r, day); if (on) cur.add(stepId); else cur.delete(stepId);
  const log = { ...r.log }; if (cur.size) log[day] = [...cur]; else delete log[day];
  return cleanLog(log, r.steps, day);
}
export function withAll(r, day, on) {
  const log = { ...r.log }; if (on && r.steps.length) log[day] = r.steps.map((s) => s.id); else delete log[day];
  return cleanLog(log, r.steps, day);
}

/** The last `n` days (oldest → newest) with how each went. `scheduled` = the routine was meant to happen that day. */
export function history(r, today, n = 14) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = addDays(today, -i); const sched = !r.paused && (r.repeat === 'daily' || r.days.includes(weekday(day)));
    const p = progress(r, day); out.push({ day, scheduled: sched, ...p });
  }
  return out;
}
/** Consecutive scheduled days completed, ending today (if done) or yesterday. Unscheduled days neither break nor add. */
export function streak(r, today) {
  if (!r.steps.length) return 0;
  let n = 0; let day = today; let first = true;
  for (let i = 0; i < LIMITS.keepDays; i++, day = addDays(day, -1)) {
    const sched = r.repeat === 'daily' || r.days.includes(weekday(day)); if (!sched) continue;
    if (progress(r, day).complete) n++;
    else if (first && day === today) { /* today not done yet: don't break the streak */ }
    else break;
    first = false;
  }
  return n;
}
export const dueToday = (routines, day) => routines.filter((r) => scheduledOn(r, day));
export function summaryToday(routines, day) {
  const list = dueToday(routines, day).filter((r) => r.steps.length);
  const ps = list.map((r) => progress(r, day));
  return { routines: list.length, complete: ps.filter((p) => p.complete).length, steps: ps.reduce((n, p) => n + p.total, 0), done: ps.reduce((n, p) => n + p.done, 0) };
}
export function describeSchedule(r) {
  if (r.paused) return 'Paused';
  const t = r.time ? ` · ${r.time}` : '';
  if (r.repeat === 'daily') return `Every day${t}`;
  const d = DAY_ORDER.filter((x) => r.days.includes(x));
  const label = d.length === 7 ? 'Every day' : (d.length === 5 && !d.includes(0) && !d.includes(6)) ? 'Weekdays' : (d.length === 2 && d.includes(0) && d.includes(6)) ? 'Weekends' : d.map((x) => DAY_SHORT[x]).join(', ');
  return `${label}${t}`;
}

/** In-app reminders: once per routine per day, after its time, while it is still unfinished. Shown in the Notification centre. */
export function computeRoutineNotifications({ now, routines, existingKeys = [] }) {
  const pad = (n) => String(n).padStart(2, '0');
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const have = new Set(existingKeys); const out = [];
  routines.forEach((r) => {
    if (!r.time || !r.steps.length || !scheduledOn(r, day) || hm < r.time) return;
    const key = `routine|${r.id}|${day}`; if (have.has(key)) return;
    const p = progress(r, day); if (p.complete) return;
    out.push({ type: 'system', title: `Time for your ${r.name.toLowerCase()}`, body: `${p.done} of ${p.total} steps done`, sourceType: 'routine', sourceId: r.id, dedupeKey: key, createdAt: now.toISOString() });
  });
  return out;
}
