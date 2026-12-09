/* ==========================================================================
   Hivora — Little Helpers logic (pure, no DOM). A weekly star chart for children.
   Records (Store collection `helpers`, table public.helpers):
     child   { kind:'child', name, emoji, colour, goal, prize, moneyPence, starPence, jobs:[…] }
     star    { kind:'star', childId, date, name (reason or job), source:'' | 'job' }
     payout  { kind:'payout', childId, date, pence }
   Weeks run Monday to Sunday. Stars are never taken away for bad behaviour; the app only removes one to undo a mis-tap.
   ========================================================================== */
export const EMOJIS = ['🦊', '🐻', '🐼', '🦄', '🚀', '⚽', '🦖', '🌟', '🐱', '🐶', '🦁', '🐸'];
export const COLOURS = ['blue', 'green', 'pink', 'purple', 'orange', 'teal'];
export const REASONS = ['Kind', 'Helpful', 'Tidied up', 'Brushed teeth', 'Homework', 'Good listening', 'Tried new food', 'Went to bed well', 'Got dressed', 'Shared nicely'];
export const JOB_IDEAS = ['Make my bed', 'Brush teeth', 'Feed the pet', 'Put toys away', 'Lay the table', 'Clothes in the wash', 'Reading', 'Help with the shopping'];
export const DEFAULT_GOAL = 10;

const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

/** Clean any object into a valid helpers record, or null. */
export function normalise(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.kind === 'child') {
    const name = clean(raw.name, 40); if (!name) return null;
    const jobs = []; const seen = new Set();
    (Array.isArray(raw.jobs) ? raw.jobs : []).forEach((j) => { const t = clean(j, 40); const k = t.toLowerCase(); if (t && !seen.has(k) && jobs.length < 12) { seen.add(k); jobs.push(t); } });
    return { kind: 'child', name, emoji: EMOJIS.includes(raw.emoji) ? raw.emoji : EMOJIS[0], colour: COLOURS.includes(raw.colour) ? raw.colour : COLOURS[0],
      goal: intIn(raw.goal, 1, 100) || DEFAULT_GOAL, prize: clean(raw.prize, 60), moneyPence: intIn(raw.moneyPence, 0, 100000), starPence: intIn(raw.starPence, 0, 10000), jobs };
  }
  const childId = typeof raw.childId === 'string' ? raw.childId.slice(0, 64) : '';
  if (!childId || !isDate(raw.date)) return null;
  if (raw.kind === 'star') return { kind: 'star', childId, date: raw.date, name: clean(raw.name, 60), source: raw.source === 'job' ? 'job' : '' };
  if (raw.kind === 'payout') { const pence = intIn(raw.pence, 0, 1000000); return pence === null ? null : { kind: 'payout', childId, date: raw.date, pence }; }
  return null;
}

/* ---- dates ---- */
const toD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fromD = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = toD(s); d.setUTCDate(d.getUTCDate() + n); return fromD(d); };
/** Monday of the week `s` is in. */
export const weekStart = (s) => { const d = toD(s); const dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow); return fromD(d); };
export const weekDays = (s) => { const m = weekStart(s); return Array.from({ length: 7 }, (_, i) => addDays(m, i)); };

/* ---- reading ---- */
const live = (list) => (list || []).filter((x) => x && !x.deletedAt);
export const children = (list) => live(list).filter((x) => x.kind === 'child').sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.name.localeCompare(b.name));
export const starsFor = (list, childId, from, to) => live(list).filter((x) => x.kind === 'star' && x.childId === childId && x.date >= from && x.date <= to);

/** This week for one child: stars, how far to the goal, and whether the prize is earned. */
export function weekStatus(list, child, today) {
  const from = weekStart(today), to = addDays(from, 6);
  const stars = starsFor(list, child.id, from, to).sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const goal = child.goal || DEFAULT_GOAL, n = stars.length;
  return { from, to, stars, count: n, goal, left: Math.max(0, goal - n), reached: n >= goal, pct: Math.min(100, Math.round((n / goal) * 100)) };
}

/** Which of today's jobs are done (a 'job' star for it today). */
export function jobsToday(list, child, today) {
  const done = new Map();
  starsFor(list, child.id, today, today).filter((s) => s.source === 'job').forEach((s) => done.set(s.name.toLowerCase(), s));
  return (child.jobs || []).map((j) => ({ name: j, star: done.get(j.toLowerCase()) || null }));
}

/** Last N finished weeks (newest first): stars and whether the goal was reached. Only weeks from the child's first star on. */
export function pastWeeks(list, child, today, n = 4) {
  const out = []; let w = addDays(weekStart(today), -7);
  const first = starsFor(list, child.id, '0000-01-01', '9999-12-31').reduce((m, s) => (!m || s.date < m ? s.date : m), '');
  for (let i = 0; i < n && first && w >= weekStart(first); i++, w = addDays(w, -7)) {
    const c = starsFor(list, child.id, w, addDays(w, 6)).length;
    out.push({ from: w, count: c, reached: c >= (child.goal || DEFAULT_GOAL) });
  }
  return out;
}

/** Pocket money (Premium): earned per finished or current week = stars × per-star + the goal money when reached;
 *  owed = everything earned so far − what's been paid out. */
export function pocketMoney(list, child, today) {
  const per = child.starPence || 0, bonus = child.moneyPence || 0;
  const all = starsFor(list, child.id, '0000-01-01', today);
  const weeks = new Map(); all.forEach((s) => { const w = weekStart(s.date); weeks.set(w, (weeks.get(w) || 0) + 1); });
  let earned = 0; for (const c of weeks.values()) earned += c * per + (c >= (child.goal || DEFAULT_GOAL) ? bonus : 0);
  const paid = live(list).filter((x) => x.kind === 'payout' && x.childId === child.id).reduce((t, p) => t + p.pence, 0);
  const thisWeek = weeks.get(weekStart(today)) || 0;
  return { earned, paid, owed: Math.max(0, earned - paid), thisWeek: thisWeek * per + (thisWeek >= (child.goal || DEFAULT_GOAL) ? bonus : 0), on: per > 0 || bonus > 0 };
}

/** Monday/Tuesday look-back: how last week went, for a short "well done" line. */
export function lastWeek(list, child, today) {
  const dow = (toD(today).getUTCDay() + 6) % 7; if (dow > 1) return null;
  const from = addDays(weekStart(today), -7), c = starsFor(list, child.id, from, addDays(from, 6)).length;
  return c ? { from, count: c, reached: c >= (child.goal || DEFAULT_GOAL) } : null;
}
