/* ==========================================================================
   DAYMATE — Quick Add
   A floating (+) button above the bottom navigation (it is NOT part of the nav) that opens one sheet
   with every way to add something. Each tile hands over to the form or flow that already exists:
   task / reminder / appointment sheets, the shopping list, the Household sheet and the AI assistant.
   Nothing is saved here, so Store, validation and AI confirmations all behave exactly as before.
   ========================================================================== */
export function initQuickAdd(DM) {
  const { Modal, helpers, Account } = DM;
  const { icon, esc } = helpers;

  const TILES = [
    { id: 'appointment', icon: 'calendar', title: 'Appointment', sub: 'With a time and place', run: () => { DM.views.openReminderSheet(); const r = document.querySelector('#reminderForm input[name="kind"][value="event"]'); if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } } },
    { id: 'task', icon: 'check', title: 'Task', sub: 'Something to get done', run: () => DM.views.openTaskSheet() },
    { id: 'reminder', icon: 'bell', title: 'Reminder', sub: 'A nudge at the right time', run: () => DM.views.openReminderSheet() },
    { id: 'shopping', icon: 'basket', title: 'Shopping item', sub: 'Add to your list', act: 'open-shopping' },
    { id: 'chore', icon: 'sofa', title: 'Household chore', sub: 'Repeating jobs at home', act: 'hh-new', attrs: { kind: 'chore' } },
    { id: 'note', icon: 'pencil', title: 'Note', sub: 'Bin days, codes, who to call', act: 'hh-new', attrs: { kind: 'note' } },
    { id: 'ai', icon: 'sparkles', title: 'Ask AI to add it', sub: 'Just describe it in your own words', wide: true, ai: true },
  ];

  const grid = document.getElementById('qaGrid');
  const fab = document.getElementById('qaFab');
  if (!grid || !fab) return;
  grid.innerHTML = TILES.map((t) => `<li${t.wide ? ' class="qa-grid__wide"' : ''}><button type="button" class="qa-tile${t.ai ? ' qa-tile--ai' : ''}" data-action="qa-pick" data-tile="${t.id}">
      <span class="qa-tile__icon">${icon(t.icon)}</span>
      <span class="qa-tile__text"><strong>${esc(t.title)}</strong><small>${esc(t.sub)}</small></span></button></li>`).join('');

  /** Fire an existing data-action handler exactly as if the person had tapped it. */
  function fire(action, attrs = {}) {
    const b = document.createElement('button');
    b.type = 'button'; b.hidden = true; b.dataset.action = action;
    Object.entries(attrs).forEach(([k, v]) => { b.dataset[k] = v; });
    document.body.appendChild(b); b.click(); b.remove();
  }

  DM.registerActions({
    'qa-open': () => Modal.open('m-quickadd', { focus: '.qa-tile' }),
    'qa-pick': (el) => {
      const t = TILES.find((x) => x.id === el.dataset.tile); if (!t) return;
      Modal.close('m-quickadd');
      // Let the sheet finish closing so the next form opens cleanly on top.
      setTimeout(() => {
        if (t.ai) { const a = document.getElementById('aiFab'); if (a) a.click(); else DM.UI.toast('Daymate AI isn’t available right now.'); }
        else if (t.run) t.run();
        else fire(t.act, t.attrs);
      }, 260);
    },
  });
  void Account;
}
