/* ==========================================================================
   Orvane — Money logic (pure: no DOM, no network; unit-tested in tests/money_logic_test.mjs)
   Bills are the reminders of kind "bill". Their amounts are stored as small household_info
   records (kind "amount": title = the bill's id, value = {a: pence}), so no new table is needed.
   All money is whole pence (integers) to avoid rounding errors.
   ========================================================================== */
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
  for (const i of items || []) if (i && i.kind === 'amount' && i.title && Number.isInteger(i.pence)) m.set(i.title, { recId: i.id, pence: i.pence });
  return m;
}

const pad = (n) => String(n).padStart(2, '0');
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return toStr(new Date(y, m - 1, d + n)); };
const daysBetween = (a, b) => { const u = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((u(b) - u(a)) / 86400000); };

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
/** This month's bills: still to pay, already paid, and how many have no amount yet. Overdue bills from earlier months count as still to pay. */
export function monthSummary(reminders, amounts, today) {
  const month = today.slice(0, 7);
  let toPay = 0, paid = 0, missing = 0, open = 0;
  for (const b of reminders || []) {
    if (!b || b.kind !== 'bill' || !b.date) continue;
    const inMonth = b.date.slice(0, 7) === month;
    const overdueEarlier = !b.done && b.date < today && !inMonth;
    if (!inMonth && !overdueEarlier) continue;
    const a = amounts.get(b.id);
    if (b.done) { if (a) paid += a.pence; continue; }
    open++;
    if (a) toPay += a.pence; else missing++;
  }
  return { toPay, paid, missing, open };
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
/** For one month: each category's limit, what was spent (logged spending + bills ticked as paid that have an amount) and how it is going. */
export function budgetSummary(items, reminders, amounts, ym) {
  const limits = budgetMap(items), spent = {};
  for (const [k] of BUDGET_CATS) spent[k] = 0;
  for (const e of spendInMonth(items, ym)) spent[e.cat in spent ? e.cat : 'other'] += e.pence;
  for (const b of reminders || []) if (b && b.kind === 'bill' && b.done && b.date && b.date.slice(0, 7) === ym) { const a = amounts && amounts.get(b.id); if (a) spent.bills += a.pence; }
  const rows = BUDGET_CATS.map(([cat, label]) => {
    const limit = limits.get(cat) ? limits.get(cat).pence : 0, sp = spent[cat];
    const pct = limit ? Math.min(100, Math.round((sp / limit) * 100)) : 0;
    const state = !limit ? 'none' : sp > limit ? 'over' : sp / limit >= 0.8 ? 'near' : 'ok';
    return { cat, label, limit, spent: sp, left: limit ? limit - sp : 0, pct, state };
  });
  const totalLimit = rows.reduce((n, r) => n + r.limit, 0), totalSpent = rows.reduce((n, r) => n + r.spent, 0);
  return { rows, totalLimit, totalSpent, left: totalLimit - totalSpent };
}
