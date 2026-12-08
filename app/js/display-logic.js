/* ==========================================================================
   Hivora — Kitchen Display: pure logic (no DOM), so it can be tested in Node.
   Used by js/display.js and tests/display_logic_test.mjs.
   ========================================================================== */
import { onOrAfter, addDays } from './recur.js';
import { choreStatus } from './household-logic.js';
import { dayPlan } from './meals-logic.js';

/** Which meal gets the big tile: breakfast until 11am, lunch until 4pm, then dinner (the dinner plan shows from 4pm). */
export function mealFocus(date) {
  const h = date.getHours();
  return h < 11 ? 'breakfast' : h < 16 ? 'lunch' : 'dinner';
}
export const MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']];

/** 12-hour clock for a UK kitchen: { hm: '7:42', ampm: 'am' }. */
export function clockParts(date) {
  const h = date.getHours(), m = date.getMinutes();
  return { hm: `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`, ampm: h < 12 ? 'am' : 'pm' };
}
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Tuesday 8 December" (fixed English, so it doesn't depend on the tablet's language settings). */
export const longDate = (date) => `${DAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
/** A short time for lists: "9:15", "6:30pm" style without the am/pm noise in the morning. */
export function shortTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ''); if (!m) return '';
  const h = +m[1]; return `${((h + 11) % 12) + 1}:${m[2]}${h >= 12 ? 'pm' : ''}`;
}

/** Bin card wording. bin = { day: 'today'|'tomorrow', label }. From 4pm "today" bins are already out, so we don't nag;
 *  "tomorrow" becomes "Bins out tonight" from 4pm, which is when it's actually useful. */
export function binMessage(bin, date) {
  if (!bin || !bin.day) return null;
  const evening = date.getHours() >= 16;
  if (bin.day === 'today') return evening ? null : { title: 'Bin day today', sub: bin.label || '' };
  if (bin.day === 'tomorrow') return { title: evening ? 'Bins out tonight' : 'Bin day tomorrow', sub: bin.label || '' };
  return null;
}

/** Day or Night look. ?theme=day|night wins; otherwise the device's saved Hivora choice, then the system setting. */
/** The display's looks. "auto" follows Hivora's light/dark choice (or the device). The rest are fixed, rich looks.
    `bg`/`card`/`accent` are only used to draw the little previews in the theme picker. */
export const DISPLAY_THEMES = [
  { id: 'auto', name: 'Auto', sub: 'Daylight by day, Midnight by night', bg: 'linear-gradient(90deg,#f3f3f0 50%,#0c0e14 50%)', card: '#ffffff', accent: '#8fb3ff' },
  { id: 'night', name: 'Midnight', sub: 'Calm charcoal', dark: true, bg: '#0c0e14', card: '#151821', accent: '#8fb3ff', meta: '#0c0e14' },
  { id: 'day', name: 'Daylight', sub: 'Soft paper', bg: '#f3f3f0', card: '#ffffff', accent: '#2456d6', meta: '#f3f3f0' },
  { id: 'gold', name: 'Graphite & Gold', sub: 'Black, warm gold', dark: true, bg: '#0b0b0c', card: '#18171a', accent: '#e8c26a', meta: '#0b0b0c' },
  { id: 'velvet', name: 'Velvet', sub: 'Deep plum, rose gold', dark: true, bg: '#1a0a16', card: '#26111f', accent: '#f2a7c6', meta: '#1a0a16' },
  { id: 'emerald', name: 'Emerald', sub: 'Forest green, brass', dark: true, bg: '#07160f', card: '#0f241b', accent: '#7fe0b4', meta: '#07160f' },
  { id: 'ocean', name: 'Deep Ocean', sub: 'Dark teal, sea glass', dark: true, bg: '#05161c', card: '#0c2830', accent: '#6fd8e8', meta: '#05161c' },
  { id: 'champagne', name: 'Champagne', sub: 'Warm ivory, gold', bg: '#f6efe3', card: '#fffaf2', accent: '#a5772a', meta: '#f6efe3' },
  { id: 'sage', name: 'Sage', sub: 'Soft green, linen', bg: '#edf1ea', card: '#fbfcf8', accent: '#3d7656', meta: '#edf1ea' },
];
export const THEME_IDS = DISPLAY_THEMES.map((t) => t.id);

/** Which look to show: ?theme= in the address, then the look chosen on this display, then Hivora's light/dark, then the device. */
export function resolveTheme(param, saved, prefersLight, look = 'auto') {
  if (param && param !== 'auto' && THEME_IDS.includes(param)) return param;
  if (look && look !== 'auto' && THEME_IDS.includes(look)) return look;
  if (saved === 'light') return 'day';
  if (saved === 'dark') return 'night';
  return prefersLight ? 'day' : 'night';
}

/** Lists are capped so nothing ever falls off a fixed-height screen; the rest is summarised as "+N more". */
export function capList(list, max) {
  const items = Array.isArray(list) ? list : [];
  return { shown: items.slice(0, max), more: Math.max(0, items.length - max) };
}

/** "3 left" / "All done!" for the chores header. */
export function choresSummary(chores) {
  const left = (chores || []).filter((c) => !c.done).length;
  return !chores || !chores.length ? '' : left ? `${left} left · tap to tick` : 'All done!';
}

/** For tests and ?at=HH:MM: a Date today at that time (local). Anything invalid gives back `now`. */
export function atTime(hhmm, now = new Date()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); if (!m || +m[1] > 23 || +m[2] > 59) return now;
  const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0); return d;
}

/* ==========================================================================
   Stage 3: turning the household's real items into what the display shows. Pure (tested in display_logic_test.mjs).
   Items are in the app's own local shape (mapping.js fromRow), so the display reads them exactly as the app does.
   ========================================================================== */

const pad2 = (n) => String(n).padStart(2, '0');
/** 'YYYY-MM-DD' for the device's local day. */
export const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Today's chores: overdue and due today first, then anything already done today (shown ticked). Chores with no date are
 *  "any time" and only show when there's room (after the dated ones). Done = finished for today (one-offs: done; repeating:
 *  ticked today, which has already moved their due date on). */
export function selectChores(household, today) {
  const chores = (household || []).filter((i) => i && i.kind === 'chore' && !i.deletedAt);
  const doneToday = (c) => c.lastDone === today && (c.done || !!c.every);
  const rows = [];
  for (const c of chores) {
    if (doneToday(c)) { rows.push({ c, rank: 3, done: true }); continue; }
    if (c.done) continue;                                   // finished on an earlier day
    const st = choreStatus(c, today).state;
    if (st === 'overdue') rows.push({ c, rank: 0, done: false });
    else if (st === 'today') rows.push({ c, rank: 1, done: false });
    else if (st === 'anytime') rows.push({ c, rank: 2, done: false });
  }
  rows.sort((a, b) => a.rank - b.rank || (a.rank === 3 ? 0 : String(a.c.due || '').localeCompare(String(b.c.due || ''))) || a.c.title.localeCompare(b.c.title));
  return rows.map(({ c, done }) => ({ id: c.id, title: c.title, done, overdue: !done && choreStatus(c, today).state === 'overdue', who: '' }));
}

const BIN_RE = /\b(bins?|wheelie|recycling|rubbish|refuse|food waste|garden waste|brown bin|blue bin|black bin|green bin)\b/i;
/** The bin card. Comes from a chore (or a reminder) with bins in its title, due today or tomorrow and not done yet. */
export function findBin(household, reminders, today) {
  const tomorrow = addDays(today, 1);
  const cands = [];
  for (const c of household || []) {
    if (!c || c.kind !== 'chore' || c.done || !BIN_RE.test(c.title || '')) continue;
    if (c.every && c.lastDone === today) continue;
    if (c.due === today) cands.push({ day: 'today', label: c.title });
    else if (c.due === tomorrow) cands.push({ day: 'tomorrow', label: c.title });
  }
  for (const r of reminders || []) {
    if (!r || r.done || r.kind === 'bill' || !BIN_RE.test(r.title || '')) continue;
    const d = r.repeat ? onOrAfter(r.date, r.repeat, today) : r.date;
    if (d === today) cands.push({ day: 'today', label: r.title });
    else if (d === tomorrow) cands.push({ day: 'tomorrow', label: r.title });
  }
  return cands.sort((a, b) => (a.day === b.day ? 0 : a.day === 'today' ? -1 : 1))[0] || null;
}

/** The next few appointments and reminders (bills are left out: Money stays private, the display is for the whole household).
 *  Today's timed items that have passed drop off; all-day items show for the whole of their day. Looks ahead 14 days. */
export function selectUpcoming(reminders, now, max = 3) {
  const today = ymd(now), hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`, horizon = addDays(today, 14);
  const out = [];
  for (const r of reminders || []) {
    if (!r || r.kind === 'bill' || !r.date) continue;
    const d = r.repeat ? onOrAfter(r.date, r.repeat, today) : r.date;
    if (!d || d < today || d > horizon) continue;
    if (!r.repeat && r.done) continue;
    if (d === today && r.time && r.time < hhmm) continue;
    const days = Math.round((Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    const day = days === 0 ? '' : days === 1 ? 'Tomorrow' : SHORT_DAYS[new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay()];
    out.push({ id: r.id, sort: `${d} ${r.time || '00:00'}`, day, time: r.time || '', label: r.title, allDay: !r.time });
  }
  return out.sort((a, b) => a.sort.localeCompare(b.sort)).slice(0, max);
}

/** The shopping list as it is right now: still to get first (in the order they were added), then the ones already got. */
export function selectShopping(items) {
  const live = (items || []).filter((i) => i && i.name);
  const by = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  return [...live.filter((i) => !i.checked).sort(by), ...live.filter((i) => i.checked).sort(by)]
    .map((i) => ({ id: i.id, ownerId: i.ownerId || '', name: i.quantity ? `${i.name} (${i.quantity})` : i.name, got: !!i.checked }));
}

/** The left-hand column of a "Coming up" line: "", "Tomorrow" or "Wed", then the time, or "All day". */
export function upWhen(u) {
  const t = shortTime(u.time);
  if (t) return u.day ? `${u.day} ${t}` : t;
  return u.day || 'All day';
}

/** Is it night-clock time? start/end are minutes after midnight (end may be after midnight, e.g. 22:00 → 06:00). */
export function isNight(d, start = 1320, end = 360) {
  const m = d.getHours() * 60 + d.getMinutes();
  if (start === end) return false;
  return start < end ? m >= start && m < end : m >= start || m < end;
}

/** Today's meals for the display ({ breakfast, lunch, dinner }, each { title, note } or null) and tomorrow's dinner. */
export function selectMeals(meals, today) {
  const p = dayPlan(meals, today);
  const pick = (m) => (m ? { title: m.title, note: m.note || '' } : null);
  const [y, mo, d] = today.split('-').map(Number); const t = new Date(y, mo - 1, d + 1);
  const tomorrow = dayPlan(meals, ymd(t)).dinner;
  return { meals: { breakfast: pick(p.breakfast), lunch: pick(p.lunch), dinner: pick(p.dinner) }, tomorrow: pick(tomorrow) };
}
