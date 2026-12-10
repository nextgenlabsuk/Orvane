/* ==========================================================================
   Hivora — Today card (0.61.0): your day at a glance, first on Home. Pure: no DOM, no storage, no network.
   todayBrief(state, now, opts) → [{ key, icon, text, sub, href }], only the lines that have something in them, in this order:
     money · calendar · tasks · tea · shopping · helpers.   An empty list means "Nothing urgent today".
   All sums come from the existing modules (money-logic, meals-logic, helpers-logic): nothing new is worked out here.
   opts: { payCfg, premium, partner: { id, name } | null, since: ISO time the user last opened Hivora, hm: 'HH:MM' }
   ========================================================================== */
import { amountMap, inheritAmounts, formatPence, safeToSpend, monthOverview, budgetSummary, periodKeyFor } from './money-logic.js';
import { dayPlan, mealIngredients } from './meals-logic.js';
import { children, weekStatus } from './helpers-logic.js';

const pad = (n) => String(n).padStart(2, '0');
export const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hmOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const P = (n) => `${n < 0 ? '-' : ''}${formatPence(Math.abs(n))}`;
const list = (names, max = 3) => (names.length > max ? `${names.slice(0, max).join(', ')} +${names.length - max}` : names.join(', '));

/** "Good morning" before 12:00, "Good afternoon" until 17:00, then "Good evening" (the spec's times). */
export function greeting(now) { const h = now.getHours(); return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening'; }
/** "Thu 10 Dec" */
export const shortDay = (now) => now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** The money figure Money › Overview leads with right now, as one short line (or '' when Money isn't set up). */
export function moneyFigure(household, reminders, today, payCfg, premium) {
  const amounts = inheritAmounts(reminders, amountMap(household));
  const ym = periodKeyFor(today, payCfg);
  const o = monthOverview(household, reminders, amounts, ym, premium, payCfg);
  if (premium) {
    const b = budgetSummary(household, reminders, amounts, ym, payCfg);
    if (b && b.totalLimit) { const spare = o.left - b.toCome; return spare < 0 ? `${P(-spare)} short after budget` : `${P(spare)} spare after budget`; }
  }
  const st = safeToSpend(household, reminders, amounts, today, payCfg, premium);
  if (st.hasPay) return st.safe < 0 ? `Short by ${P(-st.safe)} before payday` : `${P(st.safe)} safe to spend · ${P(st.perDay)} a day`;
  if (!o.incomeCount && !o.billCount) return '';
  const left = premium ? o.left : o.leftAfterBills;
  return left < 0 ? `Short by ${P(-left)} after bills` : `${P(left)} left after bills`;
}

export function todayBrief(state, now = new Date(), opts = {}) {
  const s = state || {}; const today = ymdOf(now); const hm = opts.hm || hmOf(now);
  const household = s.household || [], reminders = s.reminders || [], tasks = s.tasks || [], shopping = (s.shopping || []).filter((i) => i && !i.deletedAt);
  const out = [];

  /* 1. Money: bills due today, then the figure Money leads with */
  const amounts = inheritAmounts(reminders, amountMap(household));
  const due = reminders.filter((r) => r && r.kind === 'bill' && r.date === today && !r.done).sort((a, b) => a.title.localeCompare(b.title));
  const fig = moneyFigure(household, reminders, today, opts.payCfg || 1, !!opts.premium);
  let billText = '';
  if (due.length === 1) {
    const a = amounts.get(due[0].id);
    billText = `${due[0].title}${a ? ` ${formatPence(a.pence)}` : ''} due today${a && a.dd ? ' · direct debit' : ''}`;
  } else if (due.length > 1) {
    const total = due.reduce((n, b) => n + ((amounts.get(b.id) || {}).pence || 0), 0);
    billText = `${due.length} bills due today${total ? ` · ${formatPence(total)}` : ''}`;
  }
  if (billText || fig) out.push({ key: 'money', icon: 'wallet', text: billText || fig, sub: billText ? [due.length > 1 ? list(due.map((b) => b.title)) : '', fig].filter(Boolean).join(' · ') : '', href: '#/money' });

  /* 2. Calendar: today's appointments and reminders (not bills), with the next one */
  const cal = reminders.filter((r) => r && r.kind !== 'bill' && r.date === today && !r.done)
    .sort((a, b) => (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title));
  if (cal.length) {
    const next = cal.find((r) => r.time && r.time >= hm) || cal.find((r) => !r.time) || null;
    const at = (r) => `${r.title}${r.time ? ` ${r.time}` : ''}`;
    if (cal.length === 1) out.push({ key: 'calendar', icon: 'calendar', text: cal[0].time ? `${cal[0].title} at ${cal[0].time}` : cal[0].title, sub: cal[0].kind === 'event' ? 'Today' : 'Reminder today', href: '#/planner' });
    else out.push({ key: 'calendar', icon: 'calendar', text: `${cal.length} things today`, sub: next ? `Next: ${at(next)}` : 'All of today’s times have passed', href: '#/planner' });
  }

  /* 3. Tasks: due today, plus overdue */
  const tDay = tasks.filter((t) => t && !t.completed && t.date === today).length, tOver = tasks.filter((t) => t && !t.completed && t.date && t.date < today).length;
  if (tDay || tOver) {
    const text = tDay ? `${tDay} ${tDay === 1 ? 'task' : 'tasks'} today` : `${tOver} overdue ${tOver === 1 ? 'task' : 'tasks'}`;
    out.push({ key: 'tasks', icon: 'list', text, sub: tDay && tOver ? `${tOver} overdue` : '', href: '#/planner' });
  }

  /* 4. Tea tonight, and what isn't on the shopping list yet */
  const dinner = dayPlan(s.meals || [], today).dinner;
  if (dinner) {
    const need = mealIngredients(s.meals || [], dinner, shopping).filter((x) => !x.onList).map((x) => x.name);
    out.push({ key: 'tea', icon: 'utensils', text: `Tea tonight: ${dinner.title}`, sub: need.length ? `Not on the list: ${list(need)}` : '', href: '#/household/meals' });
  }

  /* 5. Shopping, and what your partner added since you last looked */
  const open = shopping.filter((i) => !i.checked);
  if (open.length) {
    const p = opts.partner; const since = opts.since || '';
    const added = p && p.id && since ? open.filter((i) => i.ownerId === p.id && String(i.createdAt || '') > since).length : 0;
    out.push({ key: 'shopping', icon: 'basket', text: `${open.length} on the shopping list`, sub: added ? `${p.name || 'Your partner'} added ${added} since you last looked` : '', href: '#/household/shopping' });
  }

  /* 6. Little Helpers: stars to the prize, two children at most */
  const helpers = s.helpers || []; const kids = children(helpers);
  if (kids.length) {
    const bits = kids.slice(0, 2).map((k) => { const w = weekStatus(helpers, k, today);
      return w.reached ? `${k.name}: goal reached${k.prize ? `, ${k.prize}` : ''}!` : `${k.name}: ${w.left} ${w.left === 1 ? 'star' : 'stars'} to ${k.prize || 'the goal'}`; });
    out.push({ key: 'helpers', icon: 'star', text: bits.join(' · '), sub: kids.length > 2 ? `+${kids.length - 2} more` : '', href: '#/household/helpers' });
  }
  return out;
}
