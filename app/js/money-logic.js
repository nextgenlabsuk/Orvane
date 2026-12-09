/* ==========================================================================
   Hivora — Money logic (pure: no DOM, no network; unit-tested in tests/money_logic_test.mjs)
   Bills are the reminders of kind "bill". Their amounts are stored as small household_info
   records (kind "amount": title = the bill's id, value = {a: pence}), so no new table is needed.
   All money is whole pence (integers) to avoid rounding errors.
   ========================================================================== */
import { occursOn } from './recur.js';
export const MAX_PENCE = 99999999;   // £999,999.99

/** "12", "12.5", "£1,234.56" -> pence. null if it isn't a sensible amount (negative, 3+ decimals, too big, empty). */
export function parseAmount(text) {
  const t = String(text ?? '').replace(/[£\s,]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ''] = t.split('.');
  const p = Number(w) * 100 + Number((f + '00').slice(0, 2));
  return Number.isSafeInteger(p) && p <= MAX_PENCE ? p : null;
}
/** 1250 -> "£12.50", 120000 -> "£1,200.00" */
export function formatPence(p) {
  const n = Math.max(0, Math.round(Number(p) || 0));
  const pounds = Math.floor(n / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `£${pounds}.${String(n % 100).padStart(2, '0')}`;
}
/** 1250 -> "12.50" (for an input box) */
export const penceToInput = (p) => (Number.isFinite(p) ? `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}` : '');

/** household items -> Map(billId -> { recId, pence }) */
export function amountMap(items) {
  const m = new Map();
  for (const i of items || []) if (i && i.kind === 'amount' && i.title && Number.isInteger(i.pence)) m.set(i.title, { recId: i.id, pence: i.pence, dd: !!i.dd, bc: cleanBillCat(i.bc) });
  return m;
}
/** 0.53.0: the budget category a bill counts under once paid. Anything unknown (or blank) means Bills. */
export const cleanBillCat = (c) => (['food', 'bills', 'transport', 'home', 'kids', 'fun', 'health', 'other'].includes(c) ? c : 'bills');

/** A repeating bill's next payment is a new reminder, so it has no amount of its own. Until you give it one, it copies the amount from the latest earlier payment of the same bill (same name, same repeat). */
export function inheritAmounts(reminders, amounts) {
  const out = new Map(amounts);
  const bills = (reminders || []).filter((r) => r && r.kind === 'bill' && r.date && ['weekly', 'monthly', 'yearly'].includes(r.repeat));
  for (const b of bills) {
    if (out.has(b.id)) continue;
    let best = null;
    for (const o of bills) {
      if (o.id === b.id || o.title !== b.title || o.repeat !== b.repeat || o.date >= b.date) continue;
      const a = out.get(o.id); if (a && (!best || o.date > best.date)) best = { date: o.date, pence: a.pence, dd: !!a.dd, bc: cleanBillCat(a.bc) };
    }
    if (best) out.set(b.id, { recId: null, pence: best.pence, dd: best.dd, bc: best.bc, inherited: true });
  }
  return out;
}
const pad = (n) => String(n).padStart(2, '0');
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return toStr(new Date(y, m - 1, d + n)); };
const daysBetween = (a, b) => { const u = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((u(b) - u(a)) / 86400000); };

/* ---------------- Money month: the calendar month, or payday to payday ---------------- */
/** A pay day of 1 means the plain calendar month. 2-31 starts each month on that day (the last day of shorter months).
 *  Also accepts the full pay setup object { day, end, dates } (0.52.0) and returns its start day. */
export const cleanPayDay = (n) => { if (n && typeof n === 'object') return cleanPayDay(n.day); const d = Math.round(Number(n)); return Number.isInteger(d) && d >= 1 && d <= 31 ? d : 1; };
const dimOf = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const startIn = (ym, payDay) => `${ym}-${pad(Math.min(cleanPayDay(payDay), dimOf(ym)))}`;
const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** One month's own dates (payday moved): { from, to }, in order, at most 62 days. */
export const okDates = (o) => !!o && isYmd(o.from) && isYmd(o.to) && o.from <= o.to && daysBetween(o.from, o.to) <= 62;
/** The pay setup: day = the month starts on (1-31), end = the day it ends on (0 = the day before the next payday),
 *  dates = { 'YYYY-MM': { from, to } } for months whose payday moved. A plain number is just the start day. */
export function payCfg(p) {
  if (p && typeof p === 'object') {
    const e = Math.round(Number(p.end)), dates = {};
    if (p.dates && typeof p.dates === 'object') for (const k of Object.keys(p.dates)) if (/^\d{4}-\d{2}$/.test(k) && okDates(p.dates[k])) dates[k] = { from: p.dates[k].from, to: p.dates[k].to };
    return { day: cleanPayDay(p.day), end: Number.isInteger(e) && e >= 1 && e <= 31 ? e : 0, dates };
  }
  return { day: cleanPayDay(p), end: 0, dates: {} };
}
/** True when the month isn't simply the calendar month. */
export const isPayMonth = (p) => { const c = payCfg(p); return c.day > 1 || c.end > 0 || Object.keys(c.dates).length > 0; };
/** The money month that starts in `ym`: { ym, from, to } (dates inclusive). Its own dates win; next to a month with
 *  its own dates, the edges move to meet it (no gaps, no overlaps). An end day earlier than the day before payday
 *  leaves the days in between out of every month. */
export function periodFor(ym, payDay = 1) {
  const c = payCfg(payDay), own = c.dates[ym];
  if (own) return { ym, from: own.from, to: own.to, own: true };
  let from = startIn(ym, c.day);
  const nextStart = startIn(shiftMonth(ym, 1), c.day), last = addDays(nextStart, -1);
  let to = last;
  if (c.end) { const lm = last.slice(0, 7), e = `${lm}-${pad(Math.min(c.end, dimOf(lm)))}`; if (e >= from && e <= last) to = e; }
  const prev = c.dates[shiftMonth(ym, -1)], next = c.dates[shiftMonth(ym, 1)];
  if (prev) from = addDays(prev.to, 1);
  if (next) { const t = addDays(next.from, -1); to = c.end ? (t < to ? t : to) : t; }
  if (to < from) to = from;
  return { ym, from, to };
}
/** Which money month a date falls in (the YYYY-MM it starts in). A day left out of every month goes with the one before. */
export const periodKeyFor = (date, payDay = 1) => {
  const c = payCfg(payDay), ym = date.slice(0, 7);
  for (const k of [ym, shiftMonth(ym, -1), shiftMonth(ym, 1)]) { const p = periodFor(k, c); if (date >= p.from && date <= p.to) return k; }
  return date < periodFor(ym, c).from ? shiftMonth(ym, -1) : ym;
};
const shortDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
/** "December 2026" for a calendar month, "14 Dec – 13 Jan" when it runs payday to payday. */
export const periodLabel = (ym, payDay = 1) => { if (!isPayMonth(payDay)) return monthTitle(ym); const p = periodFor(ym, payDay); return `${shortDate(p.from)} – ${shortDate(p.to)}`; };
/** 1 -> "1st", 14 -> "14th", 22 -> "22nd" */
export const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** The day of the month of the biggest monthly pay, to suggest as the pay day, or 0. */
export function suggestedPayDay(items) {
  const m = (items || []).filter((i) => i && i.kind === 'income' && i.freq === 'monthly' && i.date).sort((a, b) => b.pence - a.pence || a.title.localeCompare(b.title))[0];
  return m ? Number(m.date.slice(8, 10)) : 0;
}

/** Sort bills into groups. paid = ticked off with a date in the last 45 days (older ones are tucked away). */
export function billGroups(reminders, today) {
  const bills = (reminders || []).filter((r) => r && r.kind === 'bill' && r.date);
  const g = { overdue: [], soon: [], later: [], paid: [] };
  const byDate = (a, b) => a.date.localeCompare(b.date) || String(a.title).localeCompare(String(b.title));
  for (const b of bills) {
    if (b.done) { if (b.date >= addDays(today, -45)) g.paid.push(b); continue; }
    if (b.date < today) g.overdue.push(b);
    else if (b.date <= addDays(today, 7)) g.soon.push(b);
    else g.later.push(b);
  }
  g.overdue.sort(byDate); g.soon.sort(byDate); g.later.sort(byDate); g.paid.sort((a, b) => byDate(b, a));
  return g;
}
/** A money month's bills (0.52.0: only bills dated inside it). toPay / paid / missing / open cover the month;
 *  `older` / `olderPence` count unpaid bills from before it (shown as a note, never in the totals).
 *  `ym` defaults to the month today is in. */
export function monthSummary(reminders, amounts, today, payDay = 1, ym = '') {
  const p = periodFor(ym || periodKeyFor(today, payDay), payDay);
  let toPay = 0, paid = 0, missing = 0, open = 0, older = 0, olderPence = 0;
  for (const x of billsInRange(reminders, p.from, p.to)) {
    const a = amounts && amounts.get(x.bill.id), isPaid = x.backfill || (!x.projected && x.bill.done);
    if (isPaid) { if (a) paid += a.pence; continue; }
    open++; if (a) toPay += a.pence; else missing++;
  }
  for (const b of reminders || []) if (b && b.kind === 'bill' && b.date && !b.done && b.date < p.from) { older++; const a = amounts && amounts.get(b.id); if (a) olderPence += a.pence; }
  return { toPay, paid, missing, open, older, olderPence, from: p.from, to: p.to };
}
export function dueLabel(date, today) {
  const d = daysBetween(today, date);
  if (d === 0) return 'Due today'; if (d === 1) return 'Due tomorrow'; if (d === -1) return 'Due yesterday';
  return d < 0 ? `${-d} days overdue` : `Due in ${d} days`;
}

/* ---------------- Budget (Premium): monthly limits per category + spending you log by hand ---------------- */
export const BUDGET_CATS = [['food', 'Food & drink'], ['bills', 'Bills'], ['transport', 'Transport'], ['home', 'Home'], ['kids', 'Kids'], ['fun', 'Fun'], ['health', 'Health'], ['other', 'Other']];
export const catLabel = (k) => (BUDGET_CATS.find(([c]) => c === k) || BUDGET_CATS[7])[1];
export const MAX_SPEND_RECORDS = 3000;   // keeps the synced list sensible

/** household items -> Map(category -> { recId, pence }) for the monthly limits */
export function budgetMap(items) {
  const m = new Map();
  for (const i of items || []) if (i && i.kind === 'budget' && i.title && Number.isInteger(i.pence)) m.set(i.title, { recId: i.id, pence: i.pence });
  return m;
}
export const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const monthTitle = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
/** Spending entries in a month (YYYY-MM), newest first. */
export const spendInMonth = (items, ym) => (items || []).filter((i) => i && i.kind === 'spend' && i.date && i.date.slice(0, 7) === ym)
  .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
export const spendInRange = (items, from, to) => (items || []).filter((i) => i && i.kind === 'spend' && i.date && i.date >= from && i.date <= to)
  .sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
/** For one month: each category's limit, what was spent and how it is going.
 *  spent = logged spending + bills paid in the month (each under its own budget category, Bills unless one was picked).
 *  0.54.0: due = bills with an amount still to pay in the month, so `free` (limit - spent - due) is what you can really spend;
 *  items = what makes up the category (spending, paid bills, bills due), by date; perDay = free spread over the days left
 *  (only when `today` is inside the month, and not for Bills). */
export function budgetSummary(items, reminders, amounts, ym, payDay = 1, today = '') {
  const limits = budgetMap(items), spent = {}, due = {}, list = {}, p = periodFor(ym, payDay);
  for (const [k] of BUDGET_CATS) { spent[k] = 0; due[k] = 0; list[k] = []; }
  for (const e of spendInRange(items, p.from, p.to)) { const k = e.cat in spent ? e.cat : 'other'; spent[k] += e.pence; list[k].push({ type: 'spend', id: e.id, title: e.title, date: e.date, pence: e.pence }); }
  for (const x of billsInRange(reminders, p.from, p.to)) {
    const a = amounts && amounts.get(x.bill.id); if (!a) continue;
    const k = cleanBillCat(a.bc), paid = !!x.backfill || (!x.projected && !!x.bill.done);
    if (paid) spent[k] += a.pence; else due[k] += a.pence;
    list[k].push({ type: paid ? 'paid' : 'due', id: x.bill.id, title: x.bill.title, date: x.date, pence: a.pence });
  }
  const inMonth = !!today && today >= p.from && today <= p.to, daysLeft = inMonth ? daysBetween(today, p.to) + 1 : 0;
  const rows = BUDGET_CATS.map(([cat, label]) => {
    const limit = limits.get(cat) ? limits.get(cat).pence : 0, sp = spent[cat], du = due[cat], free = limit - sp - du;
    const pct = limit ? Math.min(100, Math.round((sp / limit) * 100)) : 0;
    const duePct = limit ? Math.min(100 - pct, Math.round((du / limit) * 100)) : 0;
    const state = !limit ? 'none' : sp > limit ? 'over' : sp + du > limit || sp / limit >= 0.8 ? 'near' : 'ok';
    const perDay = limit && cat !== 'bills' && daysLeft && free > 0 ? Math.floor(free / daysLeft) : 0;
    const its = list[cat].sort((a, b) => a.date.localeCompare(b.date) || String(a.title).localeCompare(String(b.title)));
    return { cat, label, limit, spent: sp, due: du, free, left: limit ? limit - sp : 0, pct, duePct, state, perDay, daysLeft, items: its };
  });
  const totalLimit = rows.reduce((n, r) => n + r.limit, 0), totalSpent = rows.reduce((n, r) => n + r.spent, 0), totalDue = rows.reduce((n, r) => n + r.due, 0);
  // 0.55.0: budget still to use = what each category can still spend (never below 0), for "Spare after budget" on the Overview
  const toCome = rows.reduce((n, r) => n + (r.limit && r.free > 0 ? r.free : 0), 0);
  return { rows, totalLimit, totalSpent, totalDue, left: totalLimit - totalSpent, free: totalLimit - totalSpent - totalDue, daysLeft, toCome };
}

/* ---------------- Income (free): pay days, and the month at a glance ---------------- */
export const INCOME_FREQS = [['monthly', 'Every month'], ['fourweekly', 'Every 4 weeks'], ['fortnightly', 'Every 2 weeks'], ['weekly', 'Every week'], ['once', 'Just once']];
export const freqLabel = (f) => (INCOME_FREQS.find(([k]) => k === f) || INCOME_FREQS[0])[1];
const dim = (y, m) => new Date(y, m, 0).getDate();
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
/** Where a pay starts counting. Normally its pay date, but a regular pay added before that date (e.g. added on 7 Dec as "14 Dec")
 *  also counts the payment that landed just before it was added (14 Nov), so the money month you are in now isn't empty. */
export function payStart(inc) {
  const added = String((inc && inc.createdAt) || '').slice(0, 10);
  if (!inc || !inc.date || inc.freq === 'once' || !/^\d{4}-\d{2}-\d{2}$/.test(added) || added >= inc.date) return inc ? inc.date : '';
  if (inc.freq === 'monthly') {
    const day = parse(inc.date).d, at = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(Math.min(day, dim(y, m)))}`; };
    const c = at(added.slice(0, 7));
    return c <= added ? c : at(shiftMonth(added.slice(0, 7), -1));
  }
  const step = inc.freq === 'weekly' ? 7 : inc.freq === 'fortnightly' ? 14 : 28;
  return addDays(inc.date, -Math.ceil(daysBetween(added, inc.date) / step) * step);
}
/** The dates in month ym (YYYY-MM) on which this income lands. A monthly pay on the 31st lands on the last day of shorter months. Nothing before it starts counting (see payStart). */
export function incomeDatesInMonth(inc, ym) {
  if (!inc || !inc.date) return [];
  const [y, m] = ym.split('-').map(Number), a = parse(inc.date), last = dim(y, m), start = payStart(inc);
  const first = `${ym}-01`, end = `${ym}-${pad(last)}`;
  if (inc.freq === 'once') return inc.date.slice(0, 7) === ym ? [inc.date] : [];
  if (inc.freq === 'monthly') {
    const d = `${ym}-${pad(Math.min(a.d, last))}`;
    return d >= start ? [d] : [];
  }
  const step = inc.freq === 'weekly' ? 7 : inc.freq === 'fortnightly' ? 14 : 28, out = [];
  let d = start;
  if (d < first) { const gap = daysBetween(d, first); d = addDays(d, Math.ceil(gap / step) * step); }
  for (; d <= end; d = addDays(d, step)) if (d >= first) out.push(d);
  return out;
}
/** Every pay that lands in the month, with its date, for the list. */
export function incomeInMonth(items, ym) {
  const out = [];
  for (const i of items || []) if (i && i.kind === 'income') for (const d of incomeDatesInMonth(i, ym)) out.push({ id: i.id, title: i.title, pence: i.pence, date: d, freq: i.freq });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
/** Every pay between two dates (inclusive). */
export function incomeInRange(items, from, to) {
  const out = [];
  for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = shiftMonth(ym, 1)) for (const p of incomeInMonth(items, ym)) if (p.date >= from && p.date <= to) out.push(p);
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
/** The next pay on or after `today` (any income), or null. */
export function nextPay(items, today) {
  let best = null;
  for (const ym of [today.slice(0, 7), shiftMonth(today.slice(0, 7), 1)])
    for (const p of incomeInMonth(items, ym)) if (p.date >= today && (!best || p.date < best.date)) best = p;
  return best;
}
/** Bill payments that fall between two dates (inclusive). Real bills dated in it, plus payments of a weekly / monthly / yearly bill that Hivora has not created yet:
 *  finishing a repeating bill creates the next one, so only the newest bill of each series is projected forward (flagged `projected`). */
/* A repeat's pattern looked at backwards: would `day` (before `start`) have been one of its dates? */
function occurredBefore(start, rule, day) {
  if (!(day < start)) return false;
  const [sy, sm, sd] = start.split('-').map(Number), [ty, tm, td] = day.split('-').map(Number);
  if (rule === 'weekly') return Math.round((Date.UTC(sy, sm - 1, sd) - Date.UTC(ty, tm - 1, td)) / 86400000) % 7 === 0;
  const dim = new Date(ty, tm, 0).getDate();
  if (rule === 'monthly') return td === Math.min(sd, dim);
  if (rule === 'yearly') return tm === sm && td === Math.min(sd, dim);
  return false;
}
const CYCLE_DAYS = { weekly: 7, monthly: 31, yearly: 366 };
/** Every bill in a date range: real ones on their own date, repeats projected forward from their newest record
 *  (`projected`), and (0.50.0) the last payment before a repeating bill was added (`backfill`, counted as paid).
 *  People add a regular bill with its NEXT due date, so without the backfill the payment they made earlier in the
 *  same money month (e.g. rent on the 14th, bill added on the 8th of the next month) was missing from the totals. */
export function billsInRange(reminders, from, to) {
  const out = [], series = new Map(), first = new Map();
  for (const b of reminders || []) {
    if (!b || b.kind !== 'bill' || !b.date) continue;
    if (b.date >= from && b.date <= to) out.push({ bill: b, date: b.date, projected: false });
    if (['weekly', 'monthly', 'yearly'].includes(b.repeat)) {
      const k = `${b.title}|${b.repeat}`; const cur = series.get(k); if (!cur || b.date > cur.date) series.set(k, b);
      const f = first.get(k); if (!f || b.date < f.date) first.set(k, b);
      const added = String(b.createdAt || '').slice(0, 10), fa = first.get(`${k}|added`);
      if (/^\d{4}-\d{2}-\d{2}$/.test(added) && (!fa || added < fa)) first.set(`${k}|added`, added);
    }
  }
  for (const L of series.values()) for (let day = from; day <= to; day = addDays(day, 1)) if (day > L.date && occursOn(L.date, L.repeat, day)) out.push({ bill: L, date: day, projected: true });
  for (const [k, F] of first) {
    if (k.endsWith('|added')) continue;
    const added = first.get(`${k}|added`); if (!added) continue;           // no "added on" date: don't guess
    if (F.date > addDays(added, CYCLE_DAYS[F.repeat])) continue;            // first payment is further off than one repeat: a new bill, nothing paid before
    const lo = addDays(added, -CYCLE_DAYS[F.repeat]), hi = added < F.date ? added : addDays(F.date, -1);
    const start = lo > from ? lo : from, end = hi < to ? hi : to;
    for (let day = start; day <= end; day = addDays(day, 1)) if (occurredBefore(F.date, F.repeat, day)) out.push({ bill: F, date: day, projected: true, backfill: true });
  }
  return out;
}
export const billsInMonth = (reminders, ym) => { const p = periodFor(ym, 1); return billsInRange(reminders, p.from, p.to); };
/** The month at a glance: money in, bills out, spending out, and what is left. Spending only counts when `withSpending` (Premium logs it).
 *  With a pay day (2-31) the "month" runs from that day to the day before the next one, e.g. 14 Dec to 13 Jan. */
export function monthOverview(items, reminders, amounts, ym, withSpending, payDay = 1) {
  const p = periodFor(ym, payDay), income = incomeInRange(items, p.from, p.to), incomeTotal = income.reduce((n, x) => n + x.pence, 0);
  let bills = 0, billsMissing = 0, billCount = 0;
  for (const { bill: b } of billsInRange(reminders, p.from, p.to)) { billCount++; const a = amounts && amounts.get(b.id); if (a) bills += a.pence; else billsMissing++; }
  const spending = withSpending ? spendInRange(items, p.from, p.to).reduce((n, e) => n + e.pence, 0) : 0;
  const leftAfterBills = incomeTotal - bills, left = leftAfterBills - spending;
  return { incomeTotal, incomeCount: income.length, bills, billsMissing, billCount, spending, leftAfterBills, left };
}

/* ---------------- 0.47.0: "safe to spend" and the Money timeline (free) ---------------- */
/** The pay window you're living in today: from the last pay to the day before the next one.
 *  With a pay day set (2-31) it is simply the money month. Otherwise it follows your main regular pay
 *  (the biggest one that repeats), and falls back to the calendar month when there isn't one. */
export function payWindow(items, today, payDay = 1) {
  if (isPayMonth(payDay)) { const p = periodFor(periodKeyFor(today, payDay), payDay); return { from: p.from, to: p.to, by: 'payday' }; }
  const main = (items || []).filter((i) => i && i.kind === 'income' && i.date && i.freq !== 'once' && Number.isInteger(i.pence))
    .sort((a, b) => b.pence - a.pence || a.title.localeCompare(b.title))[0];
  const cal = periodFor(today.slice(0, 7), 1);
  if (!main) return { from: cal.from, to: cal.to, by: 'month' };
  const before = incomeInRange([main], addDays(today, -40), today), after = incomeInRange([main], addDays(today, 1), addDays(today, 40));
  const last = before.length ? before[before.length - 1].date : null, next = after.length ? after[0].date : null;
  if (!last) return { from: cal.from, to: next ? addDays(next, -1) : cal.to, by: 'month' };
  return { from: last, to: next ? addDays(next, -1) : addDays(last, 30), by: 'pay' };
}

/** What you can still spend before the next pay: money in since the last pay, minus every bill from then until
 *  the day before the next pay (and any older bill still unpaid), minus spending logged since (Premium only).
 *  perDay spreads it over the days left, today included. */
export function safeToSpend(items, reminders, amounts, today, payDay = 1, withSpending = false) {
  const w = payWindow(items, today, payDay);
  const income = incomeInRange(items, w.from, today), moneyIn = income.reduce((n, x) => n + x.pence, 0);
  let billsTotal = 0, ahead = 0, aheadCount = 0, missing = 0;
  const seen = new Set();
  for (const x of billsInRange(reminders, w.from, w.to)) {
    seen.add(`${x.bill.id}|${x.date}`);
    const a = amounts && amounts.get(x.bill.id);
    if (!a) { missing++; continue; }
    billsTotal += a.pence;
    if (x.date > today && !x.backfill && !(x.bill.done && !x.projected)) { ahead += a.pence; aheadCount++; }
  }
  let older = 0;                               // unpaid from before this pay window: not counted (0.52.0), only reported
  for (const b of reminders || []) if (b && b.kind === 'bill' && b.date && !b.done && b.date < w.from) older++;
  const spending = withSpending ? spendInRange(items, w.from, today).reduce((n, e) => n + e.pence, 0) : 0;
  const safe = moneyIn - billsTotal - spending;
  const days = Math.max(1, daysBetween(today, w.to) + 1);
  const hasPay = (items || []).some((i) => i && i.kind === 'income');
  return { safe, perDay: safe > 0 ? Math.floor(safe / days) : 0, days, from: w.from, to: w.to, by: w.by, moneyIn, bills: billsTotal, spending, ahead, aheadCount, missing, hasPay, paidSinceStart: income.length, older };
}

/** Every pay and bill in a money month, in date order, with a running total from the start of the month.
 *  Pay comes before bills on the same day. Bills without an amount are listed but don't move the total. */
export function moneyTimeline(items, reminders, amounts, ym, payDay = 1, today = '') {
  const p = periodFor(ym, payDay), rows = [];
  for (const x of incomeInRange(items, p.from, p.to)) rows.push({ type: 'in', id: x.id, title: x.title, date: x.date, pence: x.pence, paid: false, projected: false });
  for (const { bill, date, projected, backfill } of billsInRange(reminders, p.from, p.to)) {
    const a = amounts && amounts.get(bill.id);
    rows.push({ type: 'out', id: bill.id, title: bill.title, date, pence: a ? a.pence : null, paid: (!projected && !!bill.done) || !!backfill, projected, dd: !!(a && a.dd) });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? a.title.localeCompare(b.title) : a.type === 'in' ? -1 : 1));
  let bal = 0;
  for (const r of rows) { if (r.pence != null) bal += r.type === 'in' ? r.pence : -r.pence; r.balance = bal; r.past = !!today && r.date < today; }
  return { from: p.from, to: p.to, rows, end: bal, pastCount: rows.filter((r) => r.past).length };
}

/* ---------------- 0.48.0: bills paid by direct debit ---------------- */
/** Bills that should tick themselves today: paid by direct debit (own or copied from the last payment of the same bill),
 *  not paid yet, due today or earlier (up to `maxDays` back, so switching it on doesn't rewrite old history), and not
 *  skipped by `skip(bill)` (e.g. a partner's bill, which ticks on their phone). Oldest first. */
export function directDebitsDue(reminders, amounts, today, theirs = () => false, maxDays = 62) {
  const oldest = addDays(today, -maxDays);
  // 0.57.0: a partner's bill (you ticked Direct debit on your side) waits a day, so their phone ticks it first and the
  // next repeat isn't made twice.
  return (reminders || []).filter((b) => b && b.kind === 'bill' && b.date && !b.done && b.date >= oldest
    && (theirs(b) ? b.date < today : b.date <= today)
    && amounts && amounts.get(b.id) && amounts.get(b.id).dd)
    .sort((a, b) => a.date.localeCompare(b.date)).map((b) => b.id);
}

/* ---------------- 0.56.0: the five figures for Money on the kitchen display (behind a PIN) ---------------- */
/** The money month you're in today: Money in, Bills, Spending, Left and (once a budget is set) Spare after budget,
 *  the same sums as Money › Overview. Only these numbers ever leave the phone for the display. */
export function displayFigures(items, reminders, amounts, today, payDay = 1, withSpending = false) {
  const ym = periodKeyFor(today, payDay), p = periodFor(ym, payDay);
  const o = monthOverview(items, reminders, amounts, ym, withSpending, payDay);
  const b = withSpending ? budgetSummary(items, reminders, amounts, ym, payDay) : null;
  const out = { from: p.from, to: p.to, in: o.incomeTotal, bills: o.bills, spending: o.spending, left: withSpending ? o.left : o.leftAfterBills };
  if (b && b.totalLimit) { out.spare = o.left - b.toCome; out.toCome = b.toCome; out.budget = b.totalLimit; }   // 0.59.0: budget, for Planned spare
  return out;
}
