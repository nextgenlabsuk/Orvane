/* ==========================================================================
   Hivora — Kitchen Display: pure logic (no DOM), so it can be tested in Node.
   Used by js/display.js and tests/display_logic_test.mjs.
   ========================================================================== */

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
export function resolveTheme(param, saved, prefersLight) {
  if (param === 'day' || param === 'night') return param;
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
