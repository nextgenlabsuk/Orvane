/* ==========================================================================
   Hivora — Today card (0.61.0): the first widget on Home. Free for everyone.
   Draws todayBrief() (today-logic.js) from the data already on this phone: no network, works offline.
   "Since you last looked" (what your partner added to the shopping list) uses a per-device marker, getPref('todaySeen'):
   the time Hivora was last opened or last went to the background on this phone.
   ========================================================================== */
import { todayBrief, shortDay, ymdOf } from './today-logic.js';
import { payCfg } from './money-logic.js';
import { readP } from './look.js';
import { getPref, setPref } from './prefs.js';

export function makeToday(DM) {
  const { Store, Entitlements, Account } = DM;
  const { esc, icon } = DM.helpers;

  let since = typeof getPref('todaySeen') === 'string' ? getPref('todaySeen') : '';
  const mark = () => setPref('todaySeen', new Date().toISOString());
  mark();
  document.addEventListener('visibilitychange', () => {          // coming back to the app later counts as opening it again
    if (document.visibilityState === 'hidden') mark();
    else { const v = getPref('todaySeen'); if (typeof v === 'string') since = v; mark(); }
  });

  const partner = () => {
    const c = Account && Account.circle; if (!c || !Array.isArray(c.members)) return null;
    const o = c.members.find((m) => !m.me); return o ? { id: o.id, name: o.name || 'Your partner' } : null;
  };

  /** HTML for the Today widget at this moment. */
  function html(now = new Date()) {
    const P = readP(DM);
    const lines = todayBrief({ tasks: Store.state.tasks, reminders: Store.state.reminders, household: Store.state.household, meals: Store.state.meals, shopping: Store.state.shopping, helpers: Store.state.helpers }, now,
      { payCfg: payCfg({ day: P.payDay, end: P.payEnd, dates: P.payDates }), premium: !!(Entitlements && Entitlements.has('budgeting')), partner: partner(), since });
    const body = lines.length
      ? `<ul class="td-list">${lines.map((l) => `<li><a class="td-row td-row--${esc(l.key)}" href="${esc(l.href)}" data-today="${esc(l.key)}"><span class="td-row__ic" aria-hidden="true">${icon(l.icon)}</span><span class="td-row__txt"><strong>${esc(l.text)}</strong>${l.sub ? `<small>${esc(l.sub)}</small>` : ''}</span>${icon('chevron', 'icon td-row__chev')}</a></li>`).join('')}</ul>`
      : '<p class="td-empty">Nothing urgent today. Enjoy it.</p>';
    return `<div class="section__head"><h2 id="tdH">Today</h2><span class="td-date">${esc(shortDay(now))}</span></div>
      <div class="card td-card" aria-labelledby="tdH" data-day="${ymdOf(now)}">${body}</div>`;
  }
  return { html };
}
