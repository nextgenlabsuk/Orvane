/* ==========================================================================
   Hivora — Money (part 1: bills). Free for everyone.
   Bills are reminders of kind "bill"; each can have an optional amount, kept as a small
   household_info record (see money-logic.js). Local-first and private to the signed-in person.
   ========================================================================== */
import { cleanBillCat, directDebitsDue, safeToSpend, moneyTimeline, inheritAmounts, BUDGET_CATS, INCOME_FREQS, MAX_SPEND_RECORDS, freqLabel, incomeInRange, monthOverview, nextPay, amountMap, billGroups, budgetMap, budgetSummary, catLabel, cleanPayDay, payCfg, isPayMonth, okDates, billsInRange, dueLabel, formatPence, monthSummary, ordinal, parseAmount, penceToInput, periodFor, periodKeyFor, periodLabel, shiftMonth, spendInRange, suggestedPayDay } from './money-logic.js';
import { readP, writeP } from './look.js';
import { getPref, setPref } from './prefs.js';

import { makeSharedDot } from './shared-dot.js';
export function initMoney(DM) {
  const sharedDot = makeSharedDot(DM);
  const { Store, UI, Modal, Entitlements, Account } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const form = $('#mnForm');
  if (!form) return;
  let editing = '';                                   // bill id whose amount is being edited
  const payDay = () => cleanPayDay(readP(DM).payDay);      // 1 = calendar month; 2-31 = the month runs payday to payday (synced with the account)
  /** The whole pay setup (0.52.0): start day, optional end day, and months whose dates were changed. */
  const pay = () => { const P = readP(DM); return payCfg({ day: P.payDay, end: P.payEnd, dates: P.payDates }); };
  const payKey = () => JSON.stringify(pay());
  let tab = 'overview', month = periodKeyFor(todayStr(), pay()), spendId = '', budgetCat = '', incomeId = '', shownPayDay = payKey();
  const range = () => periodFor(month, pay());
  /** Short name for the money month on screen: "December" or "14 Dec – 13 Jan". */
  const pName = () => (!isPayMonth(pay()) ? periodLabel(month, 1).split(' ')[0] : periodLabel(month, pay()));

  const monthName = () => new Date().toLocaleDateString('en-GB', { month: 'long' });
  const shortD = (d) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); } catch (_) { return d; } };
  const niceDate = (d) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); } catch (_) { return d; } };

  /** One bill on the Bills tab. `x` = { bill, date, projected, backfill } from billsInRange (0.52.0: the row's own date,
   *  so a repeat that isn't created yet shows on its date in that pay month). */
  function billRow(x, amounts, today) {
    const b = x.bill, date = x.date || b.date, a = amounts.get(b.id);
    const isPaid = x.backfill || (!x.projected && b.done), real = !x.projected;
    const st = isPaid ? 'paid' : date < today ? 'overdue' : 'open';
    const meta = isPaid ? `<span class="mn-paidtag">${icon('check')}Paid</span> · ${x.backfill ? 'before you added it · ' : 'was due '}${esc(niceDate(date))}`
      : `${esc(dueLabel(date, today))} · ${esc(niceDate(date))}${x.projected ? ' · Repeats' : ''}`;
    const btn = !real ? '' : b.done
      ? `<button type="button" class="mn-markpaid mn-markpaid--undo" data-action="mn-paid" aria-label="Mark ${esc(b.title)} as not paid">Undo</button>`
      : `<button type="button" class="mn-markpaid" data-action="mn-paid" aria-label="Mark ${esc(b.title)} as paid">Mark paid</button>`;
    return `<li class="mn-row mn-row--bill mn-row--${st}${real ? '' : ' mn-row--repeat'}" data-id="${esc(b.id)}">
      <button type="button" class="mn-row__main" data-action="edit-reminder" aria-label="Edit ${esc(b.title)}">
        <span class="mn-row__title">${esc(b.title)}${sharedDot(b)}</span>
        <span class="mn-row__meta">${meta}${a && a.dd ? ' · <span class="mn-ddtag">Direct debit</span>' : ''}</span>
      </button>
      <div class="mn-row__side">
        <button type="button" class="mn-amt${a ? '' : ' mn-amt--add'}" data-action="mn-amount" aria-label="${a ? `Amount ${formatPence(a.pence)}, tap to change` : `Add an amount for ${esc(b.title)}`}">${a ? esc(formatPence(a.pence)) : '+ Amount'}</button>
        ${btn}
      </div>
    </li>`;
  }
  const section = (heading, list, amounts, today, cls = '', extra = '') => list.length
    ? `<section class="section mn-sec ${cls}"><div class="section__head"><h2>${heading}<span class="hh-count">${list.length}</span></h2>${extra}</div><ul class="hh-list">${list.map((x) => billRow(x, amounts, today)).join('')}</ul></section>` : '';

  /** 0.52.0: the Bills tab shows one pay month at a time (payday to the day before the next one), with arrows.
   *  Unpaid bills from before this month are tucked into one tap-to-open line and left out of the totals. */
  function billsHtml() {
    const today = todayStr(), P = pay();
    const bills = Store.state.reminders.filter((r) => r.kind === 'bill');
    const amounts = inheritAmounts(Store.state.reminders, amountMap(Store.state.household));
    const p = periodFor(month, P), nowKey = periodKeyFor(today, P), isNow = month === nowKey, isPast = month < nowKey;
    const s = monthSummary(bills, amounts, today, P, month);
    const byDate = (x, y) => x.date.localeCompare(y.date) || String(x.bill.title).localeCompare(String(y.bill.title));
    const rows = billsInRange(bills, p.from, p.to).sort(byDate);
    const g = { overdue: [], soon: [], later: [], paid: [] }, soonTo = (() => { const [y, m, d] = today.split('-').map(Number); const t = new Date(y, m - 1, d + 7); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })();
    for (const x of rows) {
      if (x.backfill || (!x.projected && x.bill.done)) g.paid.push(x);
      else if (x.date < today) g.overdue.push(x);
      else if (x.date <= soonTo) g.soon.push(x);
      else g.later.push(x);
    }
    g.paid.reverse();
    const older = isNow ? bills.filter((b) => !b.done && b.date < p.from).sort((x, y) => x.date.localeCompare(y.date)).map((b) => ({ bill: b, date: b.date, projected: false })) : [];
    const plain = !isPayMonth(P);
    const sumLabel = isNow ? (plain ? `Still to pay in ${esc(monthName())}` : `Still to pay by ${esc(shortD(p.to))}`) : isPast ? 'Not marked paid' : 'To pay this month';
    const overdueAll = g.overdue.filter((x) => !x.projected);
    return `${monthNav()}
      <div class="card mn-sum" aria-label="${esc(periodLabel(month, P))} summary">
        <div class="mn-sum__grid">
          <div><small>${sumLabel}</small><strong>${esc(formatPence(s.toPay))}</strong></div>
          <div><small>Paid${isNow ? ' so far' : ''}</small><strong>${esc(formatPence(s.paid))}</strong></div>
        </div>
        <p class="fine">${s.open ? `${s.open} ${s.open === 1 ? 'bill' : 'bills'} to pay${s.missing ? `. ${s.missing} ${s.missing === 1 ? 'has' : 'have'} no amount yet, so the total is a little low.` : '.'}` : rows.length ? (plain ? 'Nothing left to pay this month.' : 'Nothing left to pay before payday.') : 'No bills in this pay month.'}</p>
      </div>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-add" data-dir="out">${icon('plus')} Add a bill</button></div>
      ${!bills.length ? `<div class="empty"><div class="empty__art">${icon('receipt')}</div><h3>No bills yet</h3><p>Add rent, council tax, energy, phone: anything you pay regularly. Hivora will remind you before it’s due.</p></div>` : ''}
      ${older.length ? `<details class="card mn-older"><summary>${icon('info')}<span><b>${older.length} unpaid from before this pay month</b>${s.olderPence ? ` · ${esc(formatPence(s.olderPence))}` : ''}<small>Not counted in this month. Tap to see.</small></span></summary><ul class="hh-list">${older.map((x) => billRow(x, amounts, today)).join('')}</ul></details>` : ''}
      ${section('Overdue', g.overdue, amounts, today, 'mn-sec--overdue', overdueAll.length > 1 ? `<button type="button" class="btn btn--sm" data-action="mn-paid-all">${icon('check')} All paid</button>` : '')}
      ${section('Due in the next 7 days', g.soon, amounts, today, 'mn-sec--soon')}
      ${section(isNow ? 'Later this month' : 'Coming up', g.later, amounts, today, 'mn-sec--later')}
      ${section('Paid', g.paid, amounts, today, 'mn-sec--paid')}
      <p class="fine mn-note">Amounts are optional and stay private to your account. Hivora never connects to your bank.</p>`;
  }

  const tabs = () => `<div class="mn-tabs" role="tablist" aria-label="Money sections">${[['overview', 'Overview'], ['income', 'Income'], ['bills', 'Bills'], ['budget', 'Budget']].map(([k, l]) =>
      `<button type="button" role="tab" class="mn-tab${tab === k ? ' is-on' : ''}" aria-selected="${tab === k}" data-action="mn-tab" data-tab="${k}">${l}${k === 'budget' ? ' <span class="mn-pro" aria-label="Premium">★</span>' : ''}</button>`).join('')}</div>`;
  const monthNav = () => `<div class="mn-month"><button type="button" class="icon-btn" data-action="mn-month" data-n="-1" aria-label="Previous month"><svg class="icon" style="transform:scaleX(-1)"><use href="#i-chevron"/></svg></button>
        <span class="mn-month__mid"><strong>${esc(periodLabel(month, pay()))}</strong><button type="button" class="mn-month__dates" data-action="mn-dates">${periodFor(month, pay()).own ? 'Your own dates · ' : ''}Change dates</button></span>
        <button type="button" class="icon-btn" data-action="mn-month" data-n="1" aria-label="Next month"><svg class="icon"><use href="#i-chevron"/></svg></button></div>`;

  /** 0.47.0: "Safe to spend until payday" headline, with a per-day figure. */
  /** 0.59.0: with a budget set, Spare after budget is the one big number. Left, the plan and a nudge to log spending sit under it. */
  /** 0.59.0: how Spare compares with the plan (pay minus the whole budget), in one sentence. */
  function planLine(diff, planned, sub) {
    const P = (n) => `${n < 0 ? '-' : ''}${esc(formatPence(Math.abs(n)))}`;
    const cls = diff < 0 ? 'below' : diff > 0 ? 'above' : 'on';
    const text = diff < 0 ? `<b>${P(-diff)} below</b> your plan of ${P(planned)}` : diff > 0 ? `<b>${P(diff)} above</b> your plan of ${P(planned)}` : `Right on your plan of ${P(planned)}`;
    return `<p class="mn-hero__plan mn-hero__plan--${cls}">${text}<small>${sub}</small></p>`;
  }
  function spareHero(sp, o) {
    const neg = sp.pence < 0, P = (n) => `${n < 0 ? '-' : ''}${esc(formatPence(Math.abs(n)))}`;
    return `<div class="card mn-sum mn-hero mn-hero--spare mn-hero--${neg ? 'neg' : 'pos'}">
        <small>${neg ? 'Short after budget' : 'Spare after budget'}</small>
        <strong class="mn-hero__big">${P(sp.pence)}</strong>
        <p class="mn-hero__day">Left ${P(o.left)} − budget still to spend ${P(sp.toCome)}</p>
        ${planLine(sp.pence - sp.planned, sp.planned, `Plan: pay ${P(o.incomeTotal)} − budget ${P(sp.budget)}`)}
        ${!sp.logged && sp.toCome > 0 ? `<div class="mn-hero__warn"><p>No spending logged this month, so all ${P(sp.toCome)} of your budget still counts as to spend. Log your shops to make this accurate.</p><button type="button" class="btn btn--sm" data-action="mn-spend-new">${icon('plus')} Add spending</button></div>` : ''}
      </div>`;
  }
  function safeHero(st, premium, next) {
    const neg = st.safe < 0, payLabel = next ? `${esc(next.title)} on ${esc(niceDate(next.date))}` : '';
    const what = premium ? 'Pay since your last payday, minus bills up to payday and the spending you logged.' : 'Pay since your last payday, minus bills up to payday.';
    return `<div class="card mn-sum mn-hero mn-hero--safe mn-hero--${neg ? 'neg' : 'pos'}">
        <small>${neg ? 'Short before payday' : 'Safe to spend until payday'}</small>
        <strong class="mn-hero__big">${neg ? '-' : ''}${esc(formatPence(Math.abs(st.safe)))}</strong>
        ${neg ? '<p class="mn-hero__day">Your bills before payday add up to more than you’ve been paid.</p>'
          : `<p class="mn-hero__day"><b>${esc(formatPence(st.perDay))}</b> a day for ${st.days} ${st.days === 1 ? 'day' : 'days'}</p>`}
        <p class="fine">${st.aheadCount ? `Bills still to come before payday (${esc(formatPence(st.ahead))}) are already taken off. ` : ''}${payLabel ? `Next pay: ${payLabel}.` : ''}${st.missing ? ` ${st.missing === 1 ? 'One bill has' : `${st.missing} bills have`} no amount, so this may be a little high.` : ''}</p>
        <details class="mn-hero__how"><summary>How it’s worked out</summary><p class="fine">${what} Hivora never connects to your bank.</p>
          <ul class="mn-how"><li><span>Paid in since ${esc(shortD(st.from))}</span><b>+${esc(formatPence(st.moneyIn))}</b></li><li><span>Bills ${esc(shortD(st.from))} – ${esc(shortD(st.to))}</span><b>-${esc(formatPence(st.bills))}</b></li>${premium ? `<li><span>Spending logged</span><b>-${esc(formatPence(st.spending))}</b></li>` : ''}</ul></details>
      </div>`;
  }

  /** 0.47.0: pay and bills for the money month on one list, in date order, with a running total. */
  function timelineHtml(items, amounts, today, st) {
    const tl = moneyTimeline(items, Store.state.reminders, amounts, month, pay(), today);
    if (!tl.rows.length) return '';
    const unpaid = (r) => r.type === 'out' && !r.paid;
    // This month: start from what you have now (safe to spend + the unpaid bills it already set aside), so the
    // "left" after each row is a forecast that lands on the safe-to-spend figure the day before payday.
    if (st && st.hasPay) {
      let bal = st.safe;
      for (const r of tl.rows) if (unpaid(r) && r.pence != null && r.date <= st.to) bal += r.pence;
      for (const r of tl.rows) {
        r.past = r.past && !unpaid(r);
        if (r.past) { r.balance = null; continue; }
        if (r.pence != null && (unpaid(r) || (r.type === 'in' && r.date > today))) bal += r.type === 'in' ? r.pence : -r.pence;   // paid bills and pay already in are counted in the starting figure
        r.balance = bal;
      }
      tl.end = bal;
    } else for (const r of tl.rows) r.past = r.past && !unpaid(r);
    const row = (r) => {
      const st = r.type === 'in' ? (r.date <= today ? 'Paid in' : 'Expected') : r.paid ? 'Paid' : r.date < today ? 'Overdue' : r.date === today ? 'Due today' : 'Due';
      const amt = r.pence == null ? '<span class="mn-tl__noamt">No amount</span>' : `${r.type === 'in' ? '+' : '-'}${esc(formatPence(r.pence))}`;
      const act = r.type === 'in' ? 'mn-income-edit' : 'edit-reminder';
      return `<li class="mn-tl__row mn-tl__row--${r.type}${r.past ? ' is-past' : ''}${r.type === 'out' && !r.paid && r.date < today ? ' is-overdue' : ''}" data-id="${esc(r.id)}">
        <button type="button" class="mn-tl__btn" data-action="${act}" aria-label="${esc(r.title)}, ${esc(niceDate(r.date))}, ${r.pence == null ? 'no amount' : `${r.type === 'in' ? 'in' : 'out'} ${formatPence(r.pence)}`}. Tap to edit">
          <span class="mn-tl__date"><b>${esc(String(Number(r.date.slice(8, 10))))}</b><small>${esc(niceDate(r.date).split(' ')[0].replace(',', ''))}</small></span>
          <span class="mn-tl__main"><span class="mn-tl__title">${esc(r.title)}</span><span class="mn-tl__meta">${r.paid ? `${icon('check')}` : ''}${esc(st)}${r.type === 'out' && r.dd ? ' · Direct debit' : ''}</span></span>
          <span class="mn-tl__amts"><span class="mn-tl__amt">${amt}</span>${r.balance == null ? '' : `<small class="mn-tl__bal${r.balance < 0 ? ' is-neg' : ''}">${r.balance < 0 ? '-' : ''}${esc(formatPence(Math.abs(r.balance)))} left</small>`}</span>
        </button></li>`;
    };
    const past = tl.rows.filter((r) => r.past), rest = tl.rows.filter((r) => !r.past);
    const showToday = today >= tl.from && today <= tl.to;
    const earlier = past.length && rest.length && showToday
      ? `<details class="mn-tl__earlier"><summary>Earlier (${past.length})</summary><ul class="mn-tl__list">${past.map(row).join('')}</ul></details>`
      : '';
    const list = earlier ? rest : tl.rows;
    const todayLine = showToday && earlier ? `<li class="mn-tl__today" aria-hidden="true"><span>Today</span></li>` : '';
    return `<section class="card mn-tl" aria-label="Pay and bills in date order">
        <div class="mn-tl__head"><h2>Timeline</h2><small>${st && st.hasPay ? 'What’s left after each one' : 'Pay and bills, in date order'}</small></div>
        ${earlier}<ul class="mn-tl__list">${todayLine}${list.map(row).join('')}</ul>
        ${st && st.hasPay ? (tl.rows.some((r) => r.pence == null && !r.past) ? '<p class="fine mn-tl__end">Bills without an amount aren’t counted.</p>' : '') : `<p class="fine mn-tl__end">Left at ${esc(shortD(tl.to))}: <b class="${tl.end < 0 ? 'is-neg' : ''}">${tl.end < 0 ? '-' : ''}${esc(formatPence(Math.abs(tl.end)))}</b>${tl.rows.some((r) => r.pence == null) ? ' (bills without an amount aren’t counted)' : ''}</p>`}
      </section>`;
  }

  function overviewHtml() {
    const items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items)), bills = Store.state.reminders.filter((r) => r.kind === 'bill');
    const premium = Entitlements.has('budgeting');
    const o = monthOverview(items, bills, amounts, month, premium, pay());
    /* 0.55.0: Spare after budget = Left minus what each budget can still spend (only once a budget is set). */
    const bs = premium ? budgetSummary(items, bills, amounts, month, pay()) : null;
    const spare = bs && bs.totalLimit ? { pence: o.left - bs.toCome, toCome: bs.toCome, budget: bs.totalLimit, planned: o.incomeTotal - bs.totalLimit, logged: o.spending > 0 } : null;
    const pd = payDay(), sug = suggestedPayDay(items);
    const nudge = pd === 1 && sug > 1 && getPref('payDayNudge') !== false
      ? `<div class="card mn-nudge"><p>Paid on the ${esc(ordinal(sug))}? Run each money month from payday to payday, so the bills you pay from one wage count together.</p>
          <div class="mn-actions mn-actions--two"><button type="button" class="btn btn--primary" data-action="mn-payday-use" data-day="${sug}">Start on the ${esc(ordinal(sug))}</button><button type="button" class="btn" data-action="mn-payday-later">Not now</button></div></div>` : '';
    const pdRow = `<button type="button" class="mn-pdrow" data-action="mn-payday" aria-label="Money month: ${pd === 1 ? 'calendar month' : `from the ${ordinal(pd)}`}. Tap to change">${icon('calendar')}<span>Money month: <b>${pd === 1 ? '1st to end of month' : `payday (${esc(ordinal(pd))}) to payday`}</b></span><em>Change</em></button>`;
    const nothing = !o.incomeCount && !o.billCount && !o.spending;
    const line = (label, val, cls = '', sub = '') => `<li class="mn-ov__row ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><strong>${esc(val)}</strong></li>`;
    const next = nextPay(items, todayStr());
    const today = todayStr(), isNow = month === periodKeyFor(today, pay());
    const setup = setupHtml(items, pd);
    const st = isNow ? safeToSpend(items, Store.state.reminders, amounts, today, pay(), premium) : null;
    const hero = st && st.hasPay ? safeHero(st, premium, next) : '';
    return `${monthNav()}${setup || nudge}
      ${spare ? spareHero(spare, o) : hero || `<div class="card mn-sum mn-hero mn-hero--${o.left < 0 ? 'neg' : 'pos'}"><small>${o.left < 0 ? (pd === 1 ? 'Short by the end of the month' : 'Short by payday') : premium ? (pd === 1 ? 'Left at the end of the month' : 'Left by payday') : 'Left after bills'}</small>
        <strong class="mn-hero__big">${esc(formatPence(Math.abs(premium ? o.left : o.leftAfterBills)))}</strong>
        <p class="fine">${nothing ? 'Add your pay and your bills to see what is left each month.' : next ? `Next pay: ${esc(next.title)} on ${esc(niceDate(next.date))}.` : (pd === 1 ? 'No more pay expected this month.' : 'No more pay expected before the next money month.')}</p></div>`}
      ${timelineHtml(items, amounts, today, st)}
      <div class="card mn-ov"><ul class="mn-ov__list">
        ${line('Money in', `+${formatPence(o.incomeTotal)}`, 'mn-in', `${o.incomeCount} ${o.incomeCount === 1 ? 'payment' : 'payments'} expected`)}
        ${line('Bills', `-${formatPence(o.bills)}`, 'mn-out', `${o.billCount} ${o.billCount === 1 ? 'bill' : 'bills'}${o.billsMissing ? `, ${o.billsMissing} without an amount` : ''}`)}
        ${premium ? line('Spending', `-${formatPence(o.spending)}`, 'mn-out', 'What you logged in Budget') : ''}
        <li class="mn-ov__row mn-ov__total"><span>Left<small>${premium ? 'Before the rest of your budget' : 'After bills'}</small></span><strong>${o.left < 0 && premium || o.leftAfterBills < 0 && !premium ? '-' : ''}${esc(formatPence(Math.abs(premium ? o.left : o.leftAfterBills)))}</strong></li>
      </ul></div>
      ${premium ? '' : `<div class="card mn-lock mn-lock--slim"><p>Log your day-to-day spending too and Hivora subtracts it, so you see what is really left.</p><button type="button" class="btn btn--gold" data-action="open-premium" data-feature="budgeting">${icon('sparkles')} See Premium</button></div>`}
      <div class="mn-actions mn-actions--two"><button type="button" class="btn btn--primary" data-action="mn-add" data-dir="out">${icon('plus')} Add a bill</button><button type="button" class="btn" data-action="mn-add" data-dir="in">${icon('plus')} Add pay</button></div>
      ${o.billsMissing ? `<p class="fine mn-note">Bills without an amount are left out, so the total is a little low. Add amounts on the Bills tab.</p>` : ''}
      ${pdRow}
      <button type="button" class="mn-pdrow mn-helprow" data-action="mn-help">${icon('sparkles')}<span><b>How Money works</b>: adding pay and bills so the dates line up</span><em>Read</em></button>
      <p class="fine mn-note">Hivora never connects to your bank. You enter pay and bills yourself.</p>`;
  }

  /** 0.48.0: first-time setup, three steps, shown until there is pay and at least one bill. */
  function setupHtml(items, pd) {
    const hasPay = items.some((i) => i.kind === 'income'), hasBill = Store.state.reminders.some((r) => r.kind === 'bill');
    if (hasPay && hasBill) return '';
    const pdDone = pd > 1 || getPref('mnSetupPayday') === true;
    const step = (n, done, title, text, btn) => `<li class="mn-setup__step${done ? ' is-done' : ''}"><span class="mn-setup__n" aria-hidden="true">${done ? icon('check') : n}</span>
        <span class="mn-setup__txt"><b>${title}</b><small>${text}</small></span>${done ? '<span class="mn-setup__ok">Done</span>' : btn}</li>`;
    return `<div class="card mn-setup mn-nudge"><h2>Set up Money in 3 steps</h2><p class="fine">About two minutes. Then Hivora shows what’s safe to spend until payday.</p>
      <ol class="mn-setup__list">
        ${step(1, pdDone, 'Your payday', pd > 1 ? `Your month starts on the ${esc(ordinal(pd))}` : 'Paid monthly? Start your money month on payday', `<button type="button" class="btn btn--sm btn--primary" data-action="mn-payday">Set</button><button type="button" class="btn btn--sm btn--ghost" data-action="mn-setup-skip" aria-label="Skip: I'm not paid monthly">Skip</button>`)}
        ${step(2, hasPay, 'Your pay', 'Wages, Universal Credit, Child benefit…', `<button type="button" class="btn btn--sm btn--primary" data-action="mn-add" data-dir="in">Add</button>`)}
        ${step(3, hasBill, 'Your bills', 'Rent, council tax, energy… with amounts', `<button type="button" class="btn btn--sm btn--primary" data-action="mn-add" data-dir="out">Add</button>`)}
      </ol>
      <button type="button" class="btn btn--sm btn--ghost mn-setup__help" data-action="mn-help">How Money works</button></div>`;
  }

  function incomeHtml() {
    const items = Store.state.household, inc = items.filter((i) => i.kind === 'income').sort((a, b) => a.title.localeCompare(b.title));
    const r = range(), month_ = incomeInRange(items, r.from, r.to), total = month_.reduce((n, p) => n + p.pence, 0);
    return `${monthNav()}
      <div class="card mn-sum"><div class="mn-sum__grid"><div><small>Expected in ${esc(pName())}</small><strong>${esc(formatPence(total))}</strong></div><div><small>Payments</small><strong>${month_.length}</strong></div></div></div>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-income-new">${icon('plus')} Add pay</button></div>
      ${inc.length ? `<section class="section mn-sec--pay"><div class="section__head"><h2>Your pay<span class="hh-count">${inc.length}</span></h2></div><ul class="hh-list">${inc.map((i) => `<li class="mn-row" data-id="${esc(i.id)}"><button type="button" class="mn-row__main" data-action="mn-income-edit" aria-label="Edit ${esc(i.title)}"><span class="mn-row__title">${esc(i.title)}${sharedDot(i)}</span><span class="mn-row__meta">${esc(freqLabel(i.freq))} · from ${esc(niceDate(i.date))}</span></button><span class="mn-amt mn-amt--static mn-amt--in">+${esc(formatPence(i.pence))}</span></li>`).join('')}</ul></section>`
        : `<div class="empty mn-sec--pay"><div class="empty__art">${icon('wallet')}</div><h3>No pay added yet</h3><p>Add your wages, benefits or any money that comes in. Hivora works out when it lands each month.</p></div>`}
      ${month_.length ? `<section class="section mn-sec--landing"><div class="section__head"><h2>Landing in ${esc(pName())}</h2></div><ul class="hh-list">${month_.map((p) => `<li class="mn-row"><span class="mn-row__main"><span class="mn-row__title">${esc(p.title)}</span><span class="mn-row__meta">${esc(niceDate(p.date))}</span></span><span class="mn-amt mn-amt--static mn-amt--in">+${esc(formatPence(p.pence))}</span></li>`).join('')}</ul></section>` : ''}
      <p class="fine mn-note">A monthly pay on the 31st lands on the last day of shorter months.</p>`;
  }

  function budgetHtml() {
    if (!Entitlements.has('budgeting')) {
      return `<div class="card mn-lock"><div class="empty__art">${icon('chart')}</div><h3>Budget with Premium</h3>
        <p>Set a monthly budget for food, bills, fun and more. Log what you spend in two taps and see how much is left, month by month.</p>
        <button type="button" class="btn btn--gold" data-action="open-premium" data-feature="budgeting">${icon('sparkles')} See Premium</button>
        <p class="fine">Your bills stay free. Everything you enter is private to your account.</p></div>`;
    }
    const items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items));
    const b = budgetSummary(items, Store.state.reminders.filter((r) => r.kind === 'bill'), amounts, month, pay(), todayStr());
    const r = range(), entries = spendInRange(items, r.from, r.to);
    const noBudget = !b.totalLimit, P = (n) => esc(formatPence(Math.abs(n)));
    /* 0.54.0: the line under each bar says what you can really spend: what's left after bills still due, and per day for the rest of the month. */
    const leftLine = (r) => {
      if (r.state === 'over') return `<b class="is-neg">${P(r.spent - r.limit)} over</b>`;
      const main = r.due ? `${P(r.due)} still due · ${r.free < 0 ? `<b class="is-neg">${P(r.free)} short</b>` : `${P(r.free)} free`}` : `${P(r.free)} left`;
      return `${main}${r.perDay ? ` · about ${esc(formatPence(r.perDay))} a day for ${r.daysLeft} ${r.daysLeft === 1 ? 'day' : 'days'}` : ''}`;
    };
    const itemRow = (i) => `<li class="mn-in mn-in--${i.type}"><span class="mn-in__t">${esc(i.title)}<small>${esc(niceDate(i.date))}${i.type === 'due' ? ' · due' : i.type === 'paid' ? ' · bill paid' : ''}</small></span><span class="mn-in__a">${esc(formatPence(i.pence))}</span></li>`;
    const row = (r) => `<li class="mn-cat mn-cat--${r.state}" data-cat="${r.cat}"><button type="button" class="mn-cat__btn" data-action="mn-budget" aria-label="${esc(r.label)}: ${r.limit ? `${formatPence(r.spent)} spent${r.due ? `, ${formatPence(r.due)} still due` : ''} of ${formatPence(r.limit)}, tap to change` : `${formatPence(r.spent)} spent, tap to set a budget`}">
        <span class="mn-cat__top"><b>${esc(r.label)}</b><span>${r.limit ? `${esc(formatPence(r.spent))} / ${esc(formatPence(r.limit))}` : r.spent ? `${esc(formatPence(r.spent))} · set budget` : 'Set budget'}</span></span>
        ${r.limit ? `<span class="mn-bar" aria-hidden="true"><i style="width:${r.pct}%"></i>${r.duePct ? `<i class="mn-bar__due" style="width:${r.duePct}%"></i>` : ''}</span><span class="mn-cat__left">${leftLine(r)}</span>` : ''}
      </button>${r.items.length ? `<details class="mn-cat__more"><summary>What’s in it (${r.items.length})</summary><ul>${r.items.map(itemRow).join('')}</ul></details>` : ''}</li>`;
    return `${monthNav()}
      <div class="card mn-sum"><div class="mn-sum__grid${noBudget ? '' : ' mn-sum__grid--3'}">
        <div><small>Spent</small><strong>${esc(formatPence(b.totalSpent))}</strong></div>
        ${noBudget ? '' : `<div><small>Still due</small><strong>${esc(formatPence(b.totalDue))}</strong></div>`}
        <div><small>${noBudget ? 'Budget' : b.free >= 0 ? 'Left to spend' : 'Over budget'}</small><strong>${noBudget ? 'Not set' : P(b.free)}</strong></div></div>
        <p class="fine">${noBudget ? 'Tap a category below to set a monthly budget.' : `Budget ${esc(formatPence(b.totalLimit))}. Left to spend is after the bills still due this month. Bills count under the budget category you gave them, and the lighter part of each bar is still to pay.`}</p></div>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-spend-new">${icon('plus')} Add spending</button></div>
      <section class="section mn-sec--cats"><div class="section__head"><h2>Categories</h2></div><ul class="hh-list">${b.rows.map(row).join('')}</ul></section>
      <section class="section mn-sec--spend"><div class="section__head"><h2>Spending${entries.length ? `<span class="hh-count">${entries.length}</span>` : ''}</h2></div>
        ${entries.length ? `<ul class="hh-list">${entries.map((e) => `<li class="mn-row" data-id="${esc(e.id)}"><button type="button" class="mn-row__main" data-action="mn-spend-edit" aria-label="Edit ${esc(e.title)}"><span class="mn-row__title">${esc(e.title)}</span><span class="mn-row__meta">${esc(catLabel(e.cat))} · ${esc(niceDate(e.date))}</span></button><span class="mn-amt mn-amt--static">${esc(formatPence(e.pence))}</span></li>`).join('')}</ul>` : '<div class="card hh-empty"><p>Nothing logged for this month yet.</p></div>'}
      </section>
      <p class="fine mn-note">Hivora never connects to your bank. You log spending yourself.</p>`;
  }

  function render(host) {
    if (payKey() !== shownPayDay) { shownPayDay = payKey(); month = periodKeyFor(todayStr(), pay()); }
    host.innerHTML = `${tabs()}<div class="mn-page" data-tab="${tab}">${tab === 'overview' ? overviewHtml() : tab === 'income' ? incomeHtml() : tab === 'bills' ? billsHtml() : budgetHtml()}</div>`;   // .mn-page: each tab's own rearrangeable layout (pagewidgets.js)
  }
  DM.registerRoute('money', { render });

  /* 0.53.0: each bill has a budget category (Bills unless you pick another), saved with its amount. */
  const catOptions = BUDGET_CATS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  ['#mnBc', '#mnAddBc', '#reminderBudgetCat'].forEach((sel) => { const el = $(sel); if (el) el.innerHTML = catOptions; });
  const billAmount = (billId) => amountMap(Store.state.household).get(billId) || inheritAmounts(Store.state.reminders, amountMap(Store.state.household)).get(billId) || null;
  /** Save a bill's budget category. Needs an amount (a bill with no amount adds nothing to the budget). */
  function setBillCat(billId, cat) {
    const bc = cleanBillCat(cat), own = amountMap(Store.state.household).get(billId);
    if (own) { if (own.bc !== bc) Store.update('household', own.recId, { bc }); return true; }
    const a = billAmount(billId);   // a repeating bill's next payment copies the last one: give it its own record now
    if (!a) return false;
    Store.add('household', { kind: 'amount', title: billId, text: '', pence: a.pence, dd: !!a.dd, bc });
    return true;
  }
  if (DM.setBillBudget) DM.setBillBudget({
    get: (billId) => {
      const a = billId ? billAmount(billId) : null, r = billId ? Store.get('reminders', billId) : null;
      const who = r && isTheirs(r) ? (((Account.circle && Account.circle.members) || []).find((m) => !m.me) || {}).name || 'Your partner' : '';
      return { cat: a ? cleanBillCat(a.bc) : 'bills', hasAmount: !!a, amountText: a ? penceToInput(a.pence) : '', dd: !!(a && a.dd), theirs: who };
    },
    set: setBillCat,
    parse: (text) => (String(text || '').trim() ? parseAmount(text) : ''),
    /** 0.57.0: save the Edit bill form's money bits. Blank amount = no amount of its own (direct debit and budget go too). */
    save: (billId, { pence, dd, cat }) => {
      const own = amountMap(Store.state.household).get(billId), bc = cleanBillCat(cat);
      if (pence === '') { if (own) Store.remove('household', own.recId); return; }
      if (own) { if (own.pence !== pence || own.dd !== !!dd || own.bc !== bc) Store.update('household', own.recId, { pence, dd: !!dd, bc }); }
      else Store.add('household', { kind: 'amount', title: billId, text: '', pence, dd: !!dd, bc });
      if (dd) setTimeout(autoPay, 300);
    },
  });
  /* A guess for quick-add picks, so car insurance lands in Transport and Netflix in Fun. */
  const PICK_CAT = { 'Car insurance': 'transport', Childcare: 'kids', Netflix: 'fun', Spotify: 'fun', Gym: 'health' };

  /* amount sheet */
  const input = $('#mnAmount'), err = $('#mnAmountError');
  function openAmount(billId) {
    const bill = Store.get('reminders', billId); if (!bill) return;
    editing = billId;
    const own = amountMap(Store.state.household).get(billId), a = own || inheritAmounts(Store.state.reminders, amountMap(Store.state.household)).get(billId);
    $('#mnSheetTitle').textContent = bill.title;
    input.value = a ? penceToInput(a.pence) : '';
    $('#mnDd').checked = !!(a && a.dd);
    $('#mnBc').value = a ? cleanBillCat(a.bc) : 'bills';
    err.textContent = ''; $('#mnClear').hidden = !own;
    Modal.open('m-money', { focus: '#mnAmount' });
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editing) return;
    const pence = parseAmount(input.value);
    if (pence === null) { err.textContent = 'Enter an amount like 45 or 45.50.'; input.focus(); return; }
    const cur = amountMap(Store.state.household).get(editing), dd = $('#mnDd').checked, bc = cleanBillCat($('#mnBc').value);
    if (cur) Store.update('household', cur.recId, { pence, dd, bc });
    else Store.add('household', { kind: 'amount', title: editing, text: '', pence, dd, bc });
    Modal.close('m-money'); editing = ''; UI.toast(dd ? 'Saved. It will mark itself paid when it’s due' : 'Amount saved');
    autoPay();
  });
  /* spending sheet */
  const sp = { amount: $('#mnSpAmount'), cat: $('#mnSpCat'), note: $('#mnSpNote'), date: $('#mnSpDate'), err: $('#mnSpError'), form: $('#mnSpForm') };
  sp.cat.innerHTML = BUDGET_CATS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  function openSpend(id) {
    const cur = id ? Store.get('household', id) : null; if (id && !cur) return;
    spendId = id || '';
    $('#mnSpTitle').textContent = cur ? 'Edit spending' : 'Add spending';
    sp.amount.value = cur ? penceToInput(cur.pence) : ''; sp.cat.value = cur ? cur.cat : 'food';
    sp.note.value = cur && cur.title !== catLabel(cur.cat) ? cur.title : '';
    const r = range(), t = todayStr();
    sp.date.value = cur ? cur.date : (t >= r.from && t <= r.to ? t : r.from);
    sp.err.textContent = ''; $('#mnSpDelete').hidden = !cur; $('#mnSpSave').textContent = cur ? 'Save' : 'Add';
    Modal.open('m-spend', { focus: '#mnSpAmount' });
  }
  sp.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pence = parseAmount(sp.amount.value);
    if (pence === null || pence < 1) { sp.err.textContent = 'Enter an amount like 12 or 12.50.'; sp.amount.focus(); return; }
    if (!sp.date.value) { sp.err.textContent = 'Pick a date.'; return; }
    const title = (sp.note.value || '').replace(/\s+/g, ' ').trim().slice(0, 80) || catLabel(sp.cat.value);
    const rec = { kind: 'spend', title, text: '', pence, date: sp.date.value, cat: sp.cat.value };
    if (spendId) Store.update('household', spendId, rec);
    else {
      if (Store.state.household.filter((h) => h.kind === 'spend').length >= MAX_SPEND_RECORDS) { sp.err.textContent = 'That’s a lot of entries. Delete some old ones first.'; return; }
      Store.add('household', rec);
    }
    month = periodKeyFor(sp.date.value, pay());
    Modal.close('m-spend'); spendId = ''; UI.toast('Spending saved');
  });
  /* income sheet */
  const ic = { name: $('#mnIcName'), amount: $('#mnIcAmount'), freq: $('#mnIcFreq'), date: $('#mnIcDate'), err: $('#mnIcError'), form: $('#mnIcForm') };
  ic.freq.innerHTML = INCOME_FREQS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  function openIncome(id) {
    const cur = id ? Store.get('household', id) : null; if (id && !cur) return;
    incomeId = id || '';
    $('#mnIcTitle').textContent = cur ? 'Edit pay' : 'Add pay';
    ic.name.value = cur ? cur.title : ''; ic.amount.value = cur ? penceToInput(cur.pence) : ''; ic.freq.value = cur ? cur.freq : 'monthly'; ic.date.value = cur ? cur.date : todayStr();
    const c = Account.circle, members = (c && c.members) || [], me = members.find((m) => m.me), other = members.find((m) => !m.me);
    const name = (other && other.name) || 'your partner', foreign = !!(cur && cur.ownerId && me && cur.ownerId !== me.id), can = !!(c && c.incomeShare);
    $('#mnIcShareRow').hidden = !can; $('#mnIcShareHint').hidden = !can;
    if (can) {
      $('#mnIcShare').checked = !!(cur && cur.circleId && cur.circleId === c.id); $('#mnIcShare').disabled = foreign;
      $('#mnIcShareText').textContent = foreign ? `Shared by ${name}` : `Share with ${name}`;
      $('#mnIcShareHint').textContent = foreign ? `${name} added this. You can change it.` : `${name} will see this pay and its amount, and can change it. Spending and budgets stay private.`;
    }
    ic.err.textContent = ''; $('#mnIcDelete').hidden = !cur; $('#mnIcSave').textContent = cur ? 'Save' : 'Add';
    Modal.open('m-income', { focus: '#mnIcName' });
  }
  ic.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = (ic.name.value || '').replace(/\s+/g, ' ').trim().slice(0, 80), pence = parseAmount(ic.amount.value);
    if (!title) { ic.err.textContent = 'Give it a name, like Wages.'; ic.name.focus(); return; }
    if (pence === null || pence < 1) { ic.err.textContent = 'Enter an amount like 1450 or 1450.50.'; ic.amount.focus(); return; }
    if (!ic.date.value) { ic.err.textContent = 'Pick a pay date. For a regular pay, any one date it lands on.'; return; }
    const rec = { kind: 'income', title, text: '', pence, freq: ic.freq.value, date: ic.date.value };
    const prior = incomeId ? Store.get('household', incomeId) : null, c = Account.circle, shareRow = !$('#mnIcShareRow').hidden;
    const theirs = !!(prior && prior.ownerId && c && (c.members || []).some((m) => m.me && m.id !== prior.ownerId));
    if (shareRow && !theirs) rec.circleId = $('#mnIcShare').checked ? c.id : '';
    if (incomeId) Store.update('household', incomeId, rec); else Store.add('household', rec);
    Modal.close('m-income'); incomeId = ''; UI.toast('Pay saved');
  });
  /* budget sheet */
  const bd = { amount: $('#mnBdAmount'), err: $('#mnBdError'), form: $('#mnBdForm') };
  bd.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pence = parseAmount(bd.amount.value);
    if (pence === null || pence < 1) { bd.err.textContent = 'Enter a monthly budget like 200.'; bd.amount.focus(); return; }
    const cur = budgetMap(Store.state.household).get(budgetCat);
    if (cur) Store.update('household', cur.recId, { pence }); else Store.add('household', { kind: 'budget', title: budgetCat, text: '', pence });
    Modal.close('m-budget'); budgetCat = ''; UI.toast('Budget saved');
  });

  /* money month (payday) sheet: start day + end day (0.52.0) */
  const pdf = { form: $('#mnPdForm'), day: $('#mnPdDay'), end: $('#mnPdEnd'), hint: $('#mnPdHint') };
  pdf.day.innerHTML = Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}">${d === 1 ? '1st (the calendar month)' : `The ${ordinal(d)}`}</option>`).join('');
  pdf.end.innerHTML = `<option value="0">The day before the next payday</option>` + Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}">The ${ordinal(d)}</option>`).join('');
  const pdHint = () => {
    const cfg = payCfg({ day: pdf.day.value, end: pdf.end.value }), p = periodFor(periodKeyFor(todayStr(), cfg), cfg);
    const gap = cfg.end && p.to !== periodFor(shiftMonth(p.ym, 1), cfg).from && (() => { const n = periodFor(shiftMonth(p.ym, 1), cfg).from; const [y, m, d] = p.to.split('-').map(Number); const t = new Date(y, m - 1, d + 1); const nx = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; return nx < n ? { a: nx, b: n } : null; })();
    pdf.hint.textContent = (!isPayMonth(cfg) ? 'Each month runs from the 1st to the last day.' : `This money month: ${shortD(p.from)} to ${shortD(p.to)}. Only bills, pay and spending in those dates count.`)
      + (cfg.day > 28 ? ' In shorter months it starts on the last day.' : '')
      + (gap ? ` Bills from ${shortD(gap.a)} until payday won’t count in any month.` : '');
  };
  pdf.day.addEventListener('change', pdHint); pdf.end.addEventListener('change', pdHint);
  function setPayDay(d, end) {
    const patch = { payDay: cleanPayDay(d) }; if (end !== undefined) patch.payEnd = payCfg({ day: d, end }).end;
    writeP(DM, patch); setPref('payDayNudge', false);
    shownPayDay = payKey(); month = periodKeyFor(todayStr(), pay()); DM.views.renderAll();
  }
  pdf.form.addEventListener('submit', (e) => {
    e.preventDefault(); setPayDay(pdf.day.value, pdf.end.value); Modal.close('m-payday');
    UI.toast(payDay() === 1 && !pay().end ? 'Money month: calendar month' : `Money month starts on the ${ordinal(payDay())}`);
  });

  /* one pay month's own dates (0.52.0) */
  const pdt = { form: $('#mnPdtForm'), from: $('#mnPdtFrom'), to: $('#mnPdtTo'), err: $('#mnPdtError') };
  let datesFor = '';
  function saveDates(ym, val) {
    const all = { ...(pay().dates) };
    if (val) all[ym] = val; else delete all[ym];
    const keep = Object.keys(all).sort().slice(-12), dates = {}; keep.forEach((k) => { dates[k] = all[k]; });   // the 12 newest are plenty
    const stay = ym;                     // stay on the month being changed (the settings change re-renders first)
    writeP(DM, { payDates: dates });
    shownPayDay = payKey(); month = stay; DM.views.renderAll();
  }
  pdt.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = { from: pdt.from.value, to: pdt.to.value };
    if (!okDates(val)) { pdt.err.textContent = 'Pick a start and an end date, with the end after the start (at most about two months).'; return; }
    saveDates(datesFor, val); Modal.close('m-paydates'); UI.toast(`This pay month: ${shortD(val.from)} to ${shortD(val.to)}`);
  });
  /** Mark bills as paid (repeating ones roll on to the next payment), with Undo that also removes those new copies. */
  function markPaid(ids) {
    const before = new Set(Store.state.reminders.map((r) => r.id)), done = [];
    for (const id of ids) { const r = Store.get('reminders', id); if (r && !r.done) { Store.update('reminders', id, { done: true }); DM.fireComplete('reminders', Store.get('reminders', id)); done.push(r); } }
    if (!done.length) return;
    const added = Store.state.reminders.filter((r) => !before.has(r.id)).map((r) => r.id);
    UI.toast(done.length === 1 ? `${done[0].title} marked as paid` : `${done.length} bills marked as paid`, { action: { label: 'Undo', fn: () => {
      added.forEach((id) => { if (Store.get('reminders', id)) Store.remove('reminders', id); });
      done.forEach((r) => { if (Store.get('reminders', r.id)) Store.update('reminders', r.id, { done: false }); });
    } } });
  }

  /* 0.48.0: quick add. Money out = a bill with its amount in one go; Money in = pick a kind of pay, then the pay sheet. */
  const OUT_PICKS = [['Rent', 'monthly', false], ['Mortgage', 'monthly', true], ['Council tax', 'monthly', true], ['Energy', 'monthly', true], ['Water', 'monthly', true],
    ['Phone', 'monthly', true], ['Broadband', 'monthly', true], ['TV licence', 'monthly', true], ['Car insurance', 'yearly', false], ['Childcare', 'monthly', false],
    ['Netflix', 'monthly', false], ['Spotify', 'monthly', false], ['Gym', 'monthly', true]];
  const IN_PICKS = [['Wages', 'monthly'], ['Partner’s wages', 'monthly'], ['Universal Credit', 'monthly'], ['Child benefit', 'fourweekly'], ['Carer’s allowance', 'weekly'], ['Pension', 'monthly'], ['Something else', 'monthly']];
  const qa = { form: $('#mnAddForm'), name: $('#mnAddName'), amount: $('#mnAddAmount'), date: $('#mnAddDate'), repeat: $('#mnAddRepeat'), dd: $('#mnAddDd'), err: $('#mnAddError') };
  let openQuickAdd = () => {};
  if (qa.form) {
    $('#mnAddOutChips').innerHTML = OUT_PICKS.map(([n]) => `<button type="button" class="chip" data-action="mn-add-pick" data-name="${esc(n)}">${esc(n)}</button>`).join('');
    $('#mnAddInChips').innerHTML = IN_PICKS.map(([n, f]) => `<button type="button" class="chip" data-action="mn-add-pay" data-name="${esc(n)}" data-freq="${f}">${esc(n)}</button>`).join('');
    const dir = () => (qa.form.querySelector('input[name="mnAddDir"]:checked') || {}).value || 'out';
    const showDir = () => { const out = dir() === 'out'; $('#mnAddOut').hidden = !out; $('#mnAddIn').hidden = out; $('#mnAddActions').hidden = !out; qa.err.textContent = ''; };
    qa.form.querySelectorAll('input[name="mnAddDir"]').forEach((i) => i.addEventListener('change', showDir));
    openQuickAdd = (d = 'out') => {
      qa.form.reset(); qa.date.value = todayStr(); qa.err.textContent = ''; $('#mnAddBc').value = 'bills';
      qa.form.querySelector(`input[name="mnAddDir"][value="${d === 'in' ? 'in' : 'out'}"]`).checked = true; showDir();
      qa.form.querySelectorAll('.mn-add__chips .chip').forEach((c) => c.classList.remove('is-on'));
      const c = Account.circle, other = ((c && c.members) || []).find((m) => !m.me), can = !!(c && c.eventsBills);
      $('#mnAddShareRow').hidden = !can; if (can) $('#mnAddShareText').textContent = `Share with ${(other && other.name) || 'your partner'}`;
      Modal.open('m-mnadd', { focus: d === 'in' ? null : '#mnAddName' });
    };
    qa.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (dir() !== 'out') return;
      const title = (qa.name.value || '').replace(/\s+/g, ' ').trim().slice(0, 80), pence = qa.amount.value.trim() ? parseAmount(qa.amount.value) : null;
      if (!title) { qa.err.textContent = 'Say what it is, like Council tax.'; qa.name.focus(); return; }
      if (qa.amount.value.trim() && pence === null) { qa.err.textContent = 'Enter an amount like 45 or 45.50.'; qa.amount.focus(); return; }
      if (!qa.date.value) { qa.err.textContent = 'Pick the next date it’s due.'; return; }
      const c = Account.circle, share = !$('#mnAddShareRow').hidden && $('#mnAddShare').checked && c && c.eventsBills;
      const bill = Store.add('reminders', { title, kind: 'bill', category: 'bills', repeat: qa.repeat.value, important: false, date: qa.date.value, time: '', note: '', location: '', organisation: '', building: '', phone: '', parking: '', done: false, ...(share ? { circleId: c.id } : {}) });
      if (bill && pence !== null) Store.add('household', { kind: 'amount', title: bill.id, text: '', pence, dd: qa.dd.checked, bc: cleanBillCat($('#mnAddBc').value) });
      Modal.close('m-mnadd');
      UI.toast(pence === null ? `${title} added. Add its amount on the Bills tab` : `${title} added`);
      autoPay();
    });
  }

  /* 0.48.0: bills paid by direct debit tick themselves on (or after) their due date. A partner's bill ticks on their phone. */
  const isTheirs = (r) => { const me = ((Account.circle && Account.circle.members) || []).find((m) => m.me); return !!(r.ownerId && me && r.ownerId !== me.id); };
  function autoPay() {
    const amounts = inheritAmounts(Store.state.reminders, amountMap(Store.state.household));
    const ids = directDebitsDue(Store.state.reminders, amounts, todayStr(), isTheirs);   // a partner's bill: the day after it's due (their phone goes first)
    if (!ids.length) return;
    const names = [];
    for (const id of ids) { const r = Store.get('reminders', id); if (r && !r.done) { Store.update('reminders', id, { done: true }); DM.fireComplete('reminders', Store.get('reminders', id)); names.push(r.title); } }
    if (names.length) UI.toast(names.length === 1 ? `${names[0]} went out by direct debit, marked as paid` : `${names.length} direct debits marked as paid`);
  }
  setTimeout(autoPay, 2500);                                                         // after the saved data and the first sync are in
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(autoPay, 1500); });
  setInterval(() => { if (document.visibilityState === 'visible') autoPay(); }, 30 * 60 * 1000);

  DM.registerActions({
    'mn-paid': (el) => {
      const li = el.closest('[data-id]'); if (!li) return; const r = Store.get('reminders', li.dataset.id); if (!r) return;
      if (r.done) { Store.update('reminders', r.id, { done: false }); UI.toast(`${r.title} marked as not paid`); } else markPaid([r.id]);
    },
    'mn-paid-all': () => { const p = periodFor(month, pay()), t = todayStr(); markPaid(Store.state.reminders.filter((r) => r.kind === 'bill' && !r.done && r.date >= p.from && r.date <= p.to && r.date < t).map((b) => b.id)); },
    'mn-payday': () => { pdf.day.value = String(payDay()); pdf.end.value = String(pay().end); pdHint(); Modal.open('m-payday', { focus: '#mnPdDay' }); },
    'mn-dates': () => { const p = periodFor(month, pay()); datesFor = month; pdt.from.value = p.from; pdt.to.value = p.to; pdt.err.textContent = ''; $('#mnPdtReset').hidden = !p.own; Modal.open('m-paydates', { focus: '#mnPdtFrom' }); },
    'mn-dates-reset': () => { saveDates(datesFor, null); Modal.close('m-paydates'); UI.toast('Back to the usual dates'); },
    'mn-payday-use': (el) => { setPayDay(el.dataset.day); UI.toast(`Money month starts on the ${ordinal(payDay())}`); },
    'mn-payday-later': () => { setPref('payDayNudge', false); DM.views.renderAll(); },
    'mn-tab': (el) => { tab = ['overview', 'income', 'bills', 'budget'].includes(el.dataset.tab) ? el.dataset.tab : 'overview'; DM.views.renderAll(); },
    'mn-income-new': () => openIncome(''),
    'mn-income-edit': (el) => { const li = el.closest('[data-id]'); if (li) openIncome(li.dataset.id); },
    'mn-income-delete': () => {
      if (!incomeId) return;
      const r = Store.remove('household', incomeId); Modal.close('m-income'); incomeId = '';
      if (r) UI.toast('Pay removed', { action: { label: 'Undo', fn: () => Store.restore('household', r.item, r.index) } });
    },
    'mn-month': (el) => { month = shiftMonth(month, Number(el.dataset.n) || 0); DM.views.renderAll(); },
    'mn-spend-new': () => openSpend(''),
    'mn-spend-edit': (el) => { const li = el.closest('[data-id]'); if (li) openSpend(li.dataset.id); },
    'mn-spend-delete': () => {
      if (!spendId) return;
      const r = Store.remove('household', spendId); Modal.close('m-spend'); spendId = '';
      if (r) UI.toast('Spending deleted', { action: { label: 'Undo', fn: () => Store.restore('household', r.item, r.index) } });
    },
    'mn-budget': (el) => {
      const li = el.closest('[data-cat]'); if (!li) return; budgetCat = li.dataset.cat;
      const cur = budgetMap(Store.state.household).get(budgetCat);
      $('#mnBdTitle').textContent = `${catLabel(budgetCat)} budget`; bd.amount.value = cur ? penceToInput(cur.pence) : ''; bd.err.textContent = ''; $('#mnBdClear').hidden = !cur;
      Modal.open('m-budget', { focus: '#mnBdAmount' });
    },
    'mn-budget-clear': () => {
      const cur = budgetCat && budgetMap(Store.state.household).get(budgetCat);
      if (cur) Store.remove('household', cur.recId);
      Modal.close('m-budget'); budgetCat = ''; UI.toast('Budget removed');
    },
    'mn-help': () => Modal.open('m-mnhelp'),
    'mn-setup-skip': () => { setPref('mnSetupPayday', true); DM.views.renderAll(); },
    'mn-add': (el) => openQuickAdd((el && el.dataset && el.dataset.dir) || 'out'),
    'mn-add-pick': (el) => {
      const p = OUT_PICKS.find(([n]) => n === el.dataset.name); if (!p) return;
      qa.name.value = p[0]; qa.repeat.value = p[1]; qa.dd.checked = p[2]; $('#mnAddBc').value = PICK_CAT[p[0]] || 'bills';
      qa.form.querySelectorAll('#mnAddOutChips .chip').forEach((c) => c.classList.toggle('is-on', c === el));
      qa.amount.focus();
    },
    'mn-add-pay': (el) => {
      Modal.close('m-mnadd');
      setTimeout(() => {
        openIncome('');
        if (el.dataset.name !== 'Something else') ic.name.value = el.dataset.name;
        ic.freq.value = el.dataset.freq || 'monthly';
        if (el.dataset.name !== 'Something else') ic.amount.focus();
      }, 60);
    },
    'mn-new': () => {
      const typed = Modal.isOpen('m-mnadd') ? (qa.name.value || '').trim() : '';
      if (Modal.isOpen('m-mnadd')) Modal.close('m-mnadd');
      DM.views.openReminderSheet();
      if (typed) { const t = document.getElementById('reminderTitle'); if (t) t.value = typed; }
      const r = document.querySelector('#reminderForm input[name="kind"][value="bill"]');
      if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    },
    'mn-amount': (el) => { const li = el.closest('[data-id]'); if (li) openAmount(li.dataset.id); },
    'mn-clear': () => {
      const cur = editing && amountMap(Store.state.household).get(editing);
      if (cur) Store.remove('household', cur.recId);
      Modal.close('m-money'); editing = ''; UI.toast('Amount removed');
    },
  });
}
