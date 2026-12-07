/* ==========================================================================
   Orvane — Money (part 1: bills). Free for everyone.
   Bills are reminders of kind "bill"; each can have an optional amount, kept as a small
   household_info record (see money-logic.js). Local-first and private to the signed-in person.
   ========================================================================== */
import { inheritAmounts, BUDGET_CATS, INCOME_FREQS, MAX_SPEND_RECORDS, freqLabel, incomeInMonth, monthOverview, nextPay, amountMap, billGroups, budgetMap, budgetSummary, catLabel, dueLabel, formatPence, monthSummary, monthTitle, parseAmount, penceToInput, shiftMonth, spendInMonth } from './money-logic.js';

import { makeSharedDot } from './shared-dot.js';
export function initMoney(DM) {
  const sharedDot = makeSharedDot(DM);
  const { Store, UI, Modal, Entitlements, Account } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const form = $('#mnForm');
  if (!form) return;
  let editing = '';                                   // bill id whose amount is being edited
  let tab = 'overview', month = todayStr().slice(0, 7), spendId = '', budgetCat = '', incomeId = '';

  const monthName = () => new Date().toLocaleDateString('en-GB', { month: 'long' });
  const niceDate = (d) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); } catch (_) { return d; } };

  function billRow(b, amounts, today) {
    const a = amounts.get(b.id);
    const st = b.done ? 'paid' : b.date < today ? 'overdue' : 'open';
    return `<li class="mn-row mn-row--${st}" data-id="${esc(b.id)}">
      <button type="button" class="check${b.done ? ' is-on' : ''}" role="checkbox" aria-checked="${!!b.done}" data-action="toggle-reminder" aria-label="${b.done ? 'Mark as not paid' : 'Mark as paid'}: ${esc(b.title)}">${icon('check')}</button>
      <button type="button" class="mn-row__main" data-action="edit-reminder" aria-label="Edit ${esc(b.title)}">
        <span class="mn-row__title">${esc(b.title)}${sharedDot(b)}</span>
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
    const amounts = inheritAmounts(Store.state.reminders, amountMap(Store.state.household));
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

  const tabs = () => `<div class="mn-tabs" role="tablist" aria-label="Money sections">${[['overview', 'Overview'], ['income', 'Income'], ['bills', 'Bills'], ['budget', 'Budget']].map(([k, l]) =>
      `<button type="button" role="tab" class="mn-tab${tab === k ? ' is-on' : ''}" aria-selected="${tab === k}" data-action="mn-tab" data-tab="${k}">${l}${k === 'budget' ? ' <span class="mn-pro" aria-label="Premium">★</span>' : ''}</button>`).join('')}</div>`;
  const monthNav = () => `<div class="mn-month"><button type="button" class="icon-btn" data-action="mn-month" data-n="-1" aria-label="Previous month"><svg class="icon" style="transform:scaleX(-1)"><use href="#i-chevron"/></svg></button>
        <strong>${esc(monthTitle(month))}</strong>
        <button type="button" class="icon-btn" data-action="mn-month" data-n="1" aria-label="Next month"><svg class="icon"><use href="#i-chevron"/></svg></button></div>`;

  function overviewHtml() {
    const items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items)), bills = Store.state.reminders.filter((r) => r.kind === 'bill');
    const premium = Entitlements.has('budgeting');
    const o = monthOverview(items, bills, amounts, month, premium);
    const nothing = !o.incomeCount && !o.billCount && !o.spending;
    const line = (label, val, cls = '', sub = '') => `<li class="mn-ov__row ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><strong>${esc(val)}</strong></li>`;
    const next = nextPay(items, todayStr());
    return `${monthNav()}
      <div class="card mn-sum mn-hero mn-hero--${o.left < 0 ? 'neg' : 'pos'}"><small>${o.left < 0 ? 'Short by the end of the month' : premium ? 'Left at the end of the month' : 'Left after bills'}</small>
        <strong class="mn-hero__big">${esc(formatPence(Math.abs(premium ? o.left : o.leftAfterBills)))}</strong>
        <p class="fine">${nothing ? 'Add your pay and your bills to see what is left each month.' : next ? `Next pay: ${esc(next.title)} on ${esc(niceDate(next.date))}.` : 'No more pay expected this month.'}</p></div>
      <div class="card mn-ov"><ul class="mn-ov__list">
        ${line('Money in', `+${formatPence(o.incomeTotal)}`, 'mn-in', `${o.incomeCount} ${o.incomeCount === 1 ? 'payment' : 'payments'} expected`)}
        ${line('Bills', `-${formatPence(o.bills)}`, 'mn-out', `${o.billCount} ${o.billCount === 1 ? 'bill' : 'bills'}${o.billsMissing ? `, ${o.billsMissing} without an amount` : ''}`)}
        ${premium ? line('Spending', `-${formatPence(o.spending)}`, 'mn-out', 'What you logged in Budget') : ''}
        <li class="mn-ov__row mn-ov__total"><span>Left</span><strong>${o.left < 0 && premium || o.leftAfterBills < 0 && !premium ? '-' : ''}${esc(formatPence(Math.abs(premium ? o.left : o.leftAfterBills)))}</strong></li>
      </ul></div>
      ${premium ? '' : `<div class="card mn-lock mn-lock--slim"><p>Log your day-to-day spending too and Orvane subtracts it, so you see what is really left.</p><button type="button" class="btn btn--gold" data-action="open-premium" data-feature="budgeting">${icon('sparkles')} See Premium</button></div>`}
      <div class="mn-actions mn-actions--two"><button type="button" class="btn btn--primary" data-action="mn-income-new">${icon('plus')} Add pay</button><button type="button" class="btn" data-action="mn-new">${icon('plus')} Add a bill</button></div>
      ${o.billsMissing ? `<p class="fine mn-note">Bills without an amount are left out, so the total is a little low. Add amounts on the Bills tab.</p>` : ''}
      <p class="fine mn-note">Orvane never connects to your bank. You enter pay and bills yourself.</p>`;
  }

  function incomeHtml() {
    const items = Store.state.household, inc = items.filter((i) => i.kind === 'income').sort((a, b) => a.title.localeCompare(b.title));
    const month_ = incomeInMonth(items, month), total = month_.reduce((n, p) => n + p.pence, 0);
    return `${monthNav()}
      <div class="card mn-sum"><div class="mn-sum__grid"><div><small>Expected in ${esc(monthTitle(month).split(' ')[0])}</small><strong>${esc(formatPence(total))}</strong></div><div><small>Payments</small><strong>${month_.length}</strong></div></div></div>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-income-new">${icon('plus')} Add pay</button></div>
      ${inc.length ? `<section class="section"><div class="section__head"><h2>Your pay<span class="hh-count">${inc.length}</span></h2></div><ul class="hh-list">${inc.map((i) => `<li class="mn-row" data-id="${esc(i.id)}"><button type="button" class="mn-row__main" data-action="mn-income-edit" aria-label="Edit ${esc(i.title)}"><span class="mn-row__title">${esc(i.title)}${sharedDot(i)}</span><span class="mn-row__meta">${esc(freqLabel(i.freq))} · from ${esc(niceDate(i.date))}</span></button><span class="mn-amt mn-amt--static mn-amt--in">+${esc(formatPence(i.pence))}</span></li>`).join('')}</ul></section>`
        : `<div class="empty"><div class="empty__art">${icon('wallet')}</div><h3>No pay added yet</h3><p>Add your wages, benefits or any money that comes in. Orvane works out when it lands each month.</p></div>`}
      ${month_.length ? `<section class="section"><div class="section__head"><h2>Landing in ${esc(monthTitle(month).split(' ')[0])}</h2></div><ul class="hh-list">${month_.map((p) => `<li class="mn-row"><span class="mn-row__main"><span class="mn-row__title">${esc(p.title)}</span><span class="mn-row__meta">${esc(niceDate(p.date))}</span></span><span class="mn-amt mn-amt--static mn-amt--in">+${esc(formatPence(p.pence))}</span></li>`).join('')}</ul></section>` : ''}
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
    const b = budgetSummary(items, Store.state.reminders.filter((r) => r.kind === 'bill'), amounts, month);
    const entries = spendInMonth(items, month);
    const noBudget = !b.totalLimit;
    const row = (r) => `<li class="mn-cat mn-cat--${r.state}" data-cat="${r.cat}"><button type="button" class="mn-cat__btn" data-action="mn-budget" aria-label="${esc(r.label)}: ${r.limit ? `${formatPence(r.spent)} of ${formatPence(r.limit)}, tap to change` : `${formatPence(r.spent)} spent, tap to set a budget`}">
        <span class="mn-cat__top"><b>${esc(r.label)}</b><span>${r.limit ? `${esc(formatPence(r.spent))} / ${esc(formatPence(r.limit))}` : r.spent ? `${esc(formatPence(r.spent))} · set budget` : 'Set budget'}</span></span>
        ${r.limit ? `<span class="mn-bar" aria-hidden="true"><i style="width:${r.pct}%"></i></span><span class="mn-cat__left">${r.state === 'over' ? `${esc(formatPence(-r.left))} over` : `${esc(formatPence(r.left))} left`}</span>` : ''}
      </button></li>`;
    return `${monthNav()}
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
    host.innerHTML = `${tabs()}${tab === 'overview' ? overviewHtml() : tab === 'income' ? incomeHtml() : tab === 'bills' ? billsHtml() : budgetHtml()}`;
  }
  DM.registerRoute('money', { render });

  /* amount sheet */
  const input = $('#mnAmount'), err = $('#mnAmountError');
  function openAmount(billId) {
    const bill = Store.get('reminders', billId); if (!bill) return;
    editing = billId;
    const own = amountMap(Store.state.household).get(billId), a = own || inheritAmounts(Store.state.reminders, amountMap(Store.state.household)).get(billId);
    $('#mnSheetTitle').textContent = bill.title;
    input.value = a ? penceToInput(a.pence) : '';
    err.textContent = ''; $('#mnClear').hidden = !own;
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

  DM.registerActions({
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
