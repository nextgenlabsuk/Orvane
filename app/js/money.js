/* ==========================================================================
   Orvane — Money (part 1: bills). Free for everyone.
   Bills are reminders of kind "bill"; each can have an optional amount, kept as a small
   household_info record (see money-logic.js). Local-first and private to the signed-in person.
   ========================================================================== */
import { BUDGET_CATS, MAX_SPEND_RECORDS, amountMap, billGroups, budgetMap, budgetSummary, catLabel, dueLabel, formatPence, monthSummary, monthTitle, parseAmount, penceToInput, shiftMonth, spendInMonth } from './money-logic.js';

export function initMoney(DM) {
  const { Store, UI, Modal, Entitlements } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const form = $('#mnForm');
  if (!form) return;
  let editing = '';                                   // bill id whose amount is being edited
  let tab = 'bills', month = todayStr().slice(0, 7), spendId = '', budgetCat = '';

  const monthName = () => new Date().toLocaleDateString('en-GB', { month: 'long' });
  const niceDate = (d) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); } catch (_) { return d; } };

  function billRow(b, amounts, today) {
    const a = amounts.get(b.id);
    const st = b.done ? 'paid' : b.date < today ? 'overdue' : 'open';
    return `<li class="mn-row mn-row--${st}" data-id="${esc(b.id)}">
      <button type="button" class="check${b.done ? ' is-on' : ''}" role="checkbox" aria-checked="${!!b.done}" data-action="toggle-reminder" aria-label="${b.done ? 'Mark as not paid' : 'Mark as paid'}: ${esc(b.title)}">${icon('check')}</button>
      <button type="button" class="mn-row__main" data-action="edit-reminder" aria-label="Edit ${esc(b.title)}">
        <span class="mn-row__title">${esc(b.title)}</span>
        <span class="mn-row__meta">${b.done ? `Paid · was due ${esc(niceDate(b.date))}` : `${esc(dueLabel(b.date, today))} · ${esc(niceDate(b.date))}`}</span>
      </button>
      <button type="button" class="mn-amt${a ? '' : ' mn-amt--add'}" data-action="mn-amount" aria-label="${a ? `Amount ${formatPence(a.pence)}, tap to change` : `Add an amount for ${esc(b.title)}`}">${a ? esc(formatPence(a.pence)) : '+ Amount'}</button>
    </li>`;
  }
  const section = (heading, list, amounts, today, cls = '') => list.length
    ? `<section class="section mn-sec ${cls}"><div class="section__head"><h2>${heading}<span class="hh-count">${list.length}</span></h2></div><ul class="hh-list">${list.map((b) => billRow(b, amounts, today)).join('')}</ul></section>` : '';

  function billsHtml() {
    const today = todayStr();
    const bills = Store.state.reminders.filter((r) => r.kind === 'bill');
    const amounts = amountMap(Store.state.household);
    const g = billGroups(bills, today);
    const s = monthSummary(bills, amounts, today);
    const empty = !g.overdue.length && !g.soon.length && !g.later.length && !g.paid.length;
    return `
      <div class="card mn-sum" aria-label="${esc(monthName())} summary">
        <div class="mn-sum__grid">
          <div><small>Still to pay in ${esc(monthName())}</small><strong>${esc(formatPence(s.toPay))}</strong></div>
          <div><small>Paid so far</small><strong>${esc(formatPence(s.paid))}</strong></div>
        </div>
        <p class="fine">${s.open ? `${s.open} ${s.open === 1 ? 'bill' : 'bills'} to pay${s.missing ? `. ${s.missing} ${s.missing === 1 ? 'has' : 'have'} no amount yet, so the total is a little low.` : '.'}` : 'Nothing left to pay this month.'}</p>
      </div>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-new">${icon('plus')} Add a bill</button></div>
      ${empty ? `<div class="empty"><div class="empty__art">${icon('receipt')}</div><h3>No bills yet</h3><p>Add rent, council tax, energy, phone: anything you pay regularly. Orvane will remind you before it’s due.</p></div>` : ''}
      ${section('Overdue', g.overdue, amounts, today, 'mn-sec--overdue')}
      ${section('Due in the next 7 days', g.soon, amounts, today)}
      ${section('Later', g.later, amounts, today)}
      ${section('Paid recently', g.paid, amounts, today)}
      <p class="fine mn-note">Amounts are optional and stay private to your account. Orvane never connects to your bank.</p>`;
  }

  const tabs = () => `<div class="mn-tabs" role="tablist" aria-label="Money sections">
      <button type="button" role="tab" class="mn-tab${tab === 'bills' ? ' is-on' : ''}" aria-selected="${tab === 'bills'}" data-action="mn-tab" data-tab="bills">Bills</button>
      <button type="button" role="tab" class="mn-tab${tab === 'budget' ? ' is-on' : ''}" aria-selected="${tab === 'budget'}" data-action="mn-tab" data-tab="budget">Budget <span class="mn-pro">Premium</span></button>
    </div>`;

  function budgetHtml() {
    if (!Entitlements.has('budgeting')) {
      return `<div class="card mn-lock"><div class="empty__art">${icon('chart')}</div><h3>Budget with Premium</h3>
        <p>Set a monthly budget for food, bills, fun and more. Log what you spend in two taps and see how much is left, month by month.</p>
        <button type="button" class="btn btn--gold" data-action="open-premium" data-feature="budgeting">${icon('sparkles')} See Premium</button>
        <p class="fine">Your bills stay free. Everything you enter is private to your account.</p></div>`;
    }
    const items = Store.state.household, amounts = amountMap(items);
    const b = budgetSummary(items, Store.state.reminders.filter((r) => r.kind === 'bill'), amounts, month);
    const entries = spendInMonth(items, month);
    const noBudget = !b.totalLimit;
    const row = (r) => `<li class="mn-cat mn-cat--${r.state}" data-cat="${r.cat}"><button type="button" class="mn-cat__btn" data-action="mn-budget" aria-label="${esc(r.label)}: ${r.limit ? `${formatPence(r.spent)} of ${formatPence(r.limit)}, tap to change` : `${formatPence(r.spent)} spent, tap to set a budget`}">
        <span class="mn-cat__top"><b>${esc(r.label)}</b><span>${r.limit ? `${esc(formatPence(r.spent))} / ${esc(formatPence(r.limit))}` : r.spent ? `${esc(formatPence(r.spent))} · set budget` : 'Set budget'}</span></span>
        ${r.limit ? `<span class="mn-bar" aria-hidden="true"><i style="width:${r.pct}%"></i></span><span class="mn-cat__left">${r.state === 'over' ? `${esc(formatPence(-r.left))} over` : `${esc(formatPence(r.left))} left`}</span>` : ''}
      </button></li>`;
    return `<div class="mn-month"><button type="button" class="icon-btn" data-action="mn-month" data-n="-1" aria-label="Previous month"><svg class="icon" style="transform:scaleX(-1)"><use href="#i-chevron"/></svg></button>
        <strong>${esc(monthTitle(month))}</strong>
        <button type="button" class="icon-btn" data-action="mn-month" data-n="1" aria-label="Next month"><svg class="icon"><use href="#i-chevron"/></svg></button></div>
      <div class="card mn-sum"><div class="mn-sum__grid">
        <div><small>Spent</small><strong>${esc(formatPence(b.totalSpent))}</strong></div>
        <div><small>${noBudget ? 'Budget' : b.left >= 0 ? 'Left to spend' : 'Over budget'}</small><strong>${noBudget ? 'Not set' : esc(formatPence(Math.abs(b.left)))}</strong></div></div>
        <p class="fine">${noBudget ? 'Tap a category below to set a monthly budget.' : `Budget ${esc(formatPence(b.totalLimit))}. Paid bills with an amount count under Bills.`}</p></div>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-spend-new">${icon('plus')} Add spending</button></div>
      <section class="section"><div class="section__head"><h2>Categories</h2></div><ul class="hh-list">${b.rows.map(row).join('')}</ul></section>
      <section class="section"><div class="section__head"><h2>Spending${entries.length ? `<span class="hh-count">${entries.length}</span>` : ''}</h2></div>
        ${entries.length ? `<ul class="hh-list">${entries.map((e) => `<li class="mn-row" data-id="${esc(e.id)}"><button type="button" class="mn-row__main" data-action="mn-spend-edit" aria-label="Edit ${esc(e.title)}"><span class="mn-row__title">${esc(e.title)}</span><span class="mn-row__meta">${esc(catLabel(e.cat))} · ${esc(niceDate(e.date))}</span></button><span class="mn-amt mn-amt--static">${esc(formatPence(e.pence))}</span></li>`).join('')}</ul>` : '<div class="card hh-empty"><p>Nothing logged for this month yet.</p></div>'}
      </section>
      <p class="fine mn-note">Orvane never connects to your bank. You log spending yourself.</p>`;
  }

  function render(host) {
    host.innerHTML = `<div class="headline"><h1>Money</h1><p>${tab === 'bills' ? 'Your bills, in one calm place.' : 'Where your money goes, month by month.'}</p></div>${tabs()}${tab === 'bills' ? billsHtml() : budgetHtml()}`;
  }
  DM.registerRoute('money', { render });

  /* amount sheet */
  const input = $('#mnAmount'), err = $('#mnAmountError');
  function openAmount(billId) {
    const bill = Store.get('reminders', billId); if (!bill) return;
    editing = billId;
    const a = amountMap(Store.state.household).get(billId);
    $('#mnSheetTitle').textContent = bill.title;
    input.value = a ? penceToInput(a.pence) : '';
    err.textContent = ''; $('#mnClear').hidden = !a;
    Modal.open('m-money', { focus: '#mnAmount' });
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editing) return;
    const pence = parseAmount(input.value);
    if (pence === null) { err.textContent = 'Enter an amount like 45 or 45.50.'; input.focus(); return; }
    const cur = amountMap(Store.state.household).get(editing);
    if (cur) Store.update('household', cur.recId, { pence });
    else Store.add('household', { kind: 'amount', title: editing, text: '', pence });
    Modal.close('m-money'); editing = ''; UI.toast('Amount saved');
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
    sp.date.value = cur ? cur.date : (month === todayStr().slice(0, 7) ? todayStr() : `${month}-01`);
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
    month = sp.date.value.slice(0, 7);
    Modal.close('m-spend'); spendId = ''; UI.toast('Spending saved');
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

  DM.registerActions({
    'mn-tab': (el) => { tab = el.dataset.tab === 'budget' ? 'budget' : 'bills'; DM.views.renderAll(); },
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
    'mn-new': () => {
      DM.views.openReminderSheet();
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
