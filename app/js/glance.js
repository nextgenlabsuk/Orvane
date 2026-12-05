/* ==========================================================================
   DAYMATE — Home "At a glance" widgets
   Compact tiles built from the same Store as everything else (no new data, no network).
   Phone: ONE swipeable row. Desktop (wide screens): a grid of TWO rows.
   ========================================================================== */
export function initGlance(DM) {
  const { Store } = DM;
  const { esc, icon, todayStr, addDays, nowHM, plural } = DM.helpers;
  const home = document.getElementById('view-home');
  const grid = home && home.querySelector('.home-grid');
  if (!home || !grid) return;
  const sec = document.createElement('section');
  sec.className = 'glance'; sec.setAttribute('aria-label', 'At a glance');
  grid.before(sec);

  const tile = (href, ic, label, value, sub, tone = '') => `<li class="glance__li"><a class="gtile${tone ? ` gtile--${tone}` : ''}" href="${href}"><span class="gtile__ico">${icon(ic)}</span><span class="gtile__val">${esc(value)}</span><span class="gtile__lbl">${esc(label)}</span><span class="gtile__sub">${esc(sub || '')}</span></a></li>`;

  function draw() {
    const today = todayStr(), tomorrow = addDays(today, 1), weekEnd = addDays(today, 7), now = nowHM();
    const S = Store.state;
    const tasksOpen = S.tasks.filter((t) => !t.completed);
    const tasksToday = tasksOpen.filter((t) => t.date === today);
    const doneToday = S.tasks.filter((t) => t.completed && t.completedOn === today).length;
    const overdue = tasksOpen.filter((t) => t.date && t.date < today).length + S.reminders.filter((r) => !r.done && r.date && r.date < today).length;
    const remToday = S.reminders.filter((r) => r.date === today && !r.done);
    const events = S.reminders.filter((r) => r.kind === 'event' && !r.done && r.date >= today).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const next = events.find((e) => e.date > today || !e.time || e.time >= now) || null;
    const weekCount = S.reminders.filter((r) => !r.done && r.date > today && r.date <= weekEnd).length + tasksOpen.filter((t) => t.date > today && t.date <= weekEnd).length;
    const tomorrowCount = S.reminders.filter((r) => !r.done && r.date === tomorrow).length + tasksOpen.filter((t) => t.date === tomorrow).length;
    const toBuy = S.shopping.filter((i) => !i.checked).length;
    const nextVal = next ? (next.date === today ? (next.time || 'Today') : (next.date === tomorrow ? 'Tomorrow' : next.date.slice(8) + '/' + next.date.slice(5, 7))) : 'None';
    sec.innerHTML = `<ul class="glance__grid">${[
      tile('#/planner', 'check', 'Tasks left today', String(tasksToday.length), tasksToday.length ? 'Keep going' : 'All clear'),
      tile('#/planner', 'calendar', 'Next appointment', nextVal, next ? next.title : 'Nothing booked', 'accent'),
      tile('#/planner', 'bell', 'Reminders today', String(remToday.length), remToday.length ? plural(remToday.length, 'to do', 'to do') : 'None due'),
      tile('#/planner', 'clock', 'Overdue', String(overdue), overdue ? 'Needs a look' : 'Nothing late', overdue ? 'warn' : ''),
      tile('#/planner', 'check', 'Done today', String(doneToday), doneToday ? 'Nice work' : 'Not yet'),
      tile('#/planner', 'calendar', 'Tomorrow', String(tomorrowCount), tomorrowCount ? 'planned' : 'Free so far'),
      tile('#/planner', 'calendar', 'Next 7 days', String(weekCount), weekCount ? 'coming up' : 'Quiet week'),
      `<li class="glance__li"><button type="button" class="gtile" data-action="open-shopping"><span class="gtile__ico">${icon('basket')}</span><span class="gtile__val">${toBuy}</span><span class="gtile__lbl">Shopping list</span><span class="gtile__sub">${toBuy ? 'to buy' : 'All ticked off'}</span></button></li>`,
    ].join('')}</ul>`;
  }
  DM.onRender(draw);
  draw();
}
