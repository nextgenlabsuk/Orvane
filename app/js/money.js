/* ==========================================================================
   Orvane — Money (part 1: bills). Free for everyone.
   Bills are reminders of kind "bill"; each can have an optional amount, kept as a small
   household_info record (see money-logic.js). Local-first and private to the signed-in person.
   ========================================================================== */
import { amountMap, billGroups, dueLabel, formatPence, monthSummary, parseAmount, penceToInput } from './money-logic.js';

export function initMoney(DM) {
  const { Store, UI, Modal } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const form = $('#mnForm');
  if (!form) return;
  let editing = '';                                   // bill id whose amount is being edited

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

  function render(host) {
    const today = todayStr();
    const bills = Store.state.reminders.filter((r) => r.kind === 'bill');
    const amounts = amountMap(Store.state.household);
    const g = billGroups(bills, today);
    const s = monthSummary(bills, amounts, today);
    const empty = !g.overdue.length && !g.soon.length && !g.later.length && !g.paid.length;
    host.innerHTML = `
      <div class="headline"><h1>Money</h1><p>Your bills, in one calm place.</p></div>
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
  DM.registerActions({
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
