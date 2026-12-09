/* ==========================================================================
   Hivora — Little Helpers (Household › Helpers), 0.58.0.
   A weekly star chart for children: give a star (with a reason), tick daily jobs (a star each, once a day),
   a weekly goal and prize. Stars are never taken away; Undo on the toast only fixes a mis-tap.
   Free: the chart, jobs, goal and prize. Premium ('helpers-plus'): pocket money jar and past weeks.
   Shared with a partner like the meal planner (sync.js / mapping.js); pure helpers in helpers-logic.js.
   ========================================================================== */
import { EMOJIS, COLOURS, REASONS, JOB_IDEAS, DEFAULT_GOAL, normalise, children, weekStatus, jobsToday, pastWeeks, pocketMoney, lastWeek, weekDays } from './helpers-logic.js';
import { parseAmount, formatPence } from './money-logic.js';

export function initHelpers(DM) {
  const { Store, UI, Modal } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const premium = () => !!(DM.Entitlements && DM.Entitlements.has('helpers-plus'));
  const list = () => Store.state.helpers || [];
  const kids = () => children(list());
  const st = { starFor: '', editing: '', emoji: EMOJIS[0], colour: COLOURS[0] };
  const star = icon('star');
  const shortDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'narrow' }); };
  const weekLabel = (from) => { const [y, m, d] = from.split('-').map(Number); return `w/c ${new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`; };

  /* ---------------------------- the section ---------------------------- */
  function childCard(c, today, prem) {
    const w = weekStatus(list(), c, today), jobs = jobsToday(list(), c, today), lw = lastWeek(list(), c, today);
    const days = weekDays(today).map((d) => { const n = w.stars.filter((s) => s.date === d).length;
      return `<span class="lh-day${d === today ? ' is-today' : ''}${d > today ? ' is-future' : ''}"><small>${esc(shortDay(d))}</small><b>${n || ''}</b></span>`; }).join('');
    const shown = Math.min(w.count, Math.max(w.goal, 1));
    const stars = Array.from({ length: Math.min(w.goal, 30) }, (_, i) => `<span class="lh-s${i < shown ? ' is-on' : ''}">${star}</span>`).join('') + (w.count > w.goal ? `<span class="lh-extra">+${w.count - w.goal}</span>` : '');
    const prize = c.prize ? esc(c.prize) : 'the prize';
    const goalLine = w.reached ? `<p class="lh-goal is-done">🎉 Goal reached: <b>${prize}</b> earned!</p>` : `<p class="lh-goal"><b>${w.left}</b> more ${w.left === 1 ? 'star' : 'stars'} for ${prize}</p>`;
    const jobRow = jobs.length ? `<div class="lh-jobs" aria-label="Today’s jobs">${jobs.map((j) => `<button type="button" class="lh-job${j.star ? ' is-done' : ''}" data-action="lh-job" data-id="${esc(c.id)}" data-job="${esc(j.name)}" aria-pressed="${!!j.star}">${j.star ? icon('check') : ''}${esc(j.name)}</button>`).join('')}</div>` : '';
    let extras = '';
    if (prem) {
      const pm = pocketMoney(list(), c, today), past = pastWeeks(list(), c, today, 4);
      if (pm.on) extras += `<div class="lh-jar"><span>${icon('star')}<span><b>${esc(formatPence(pm.owed))}</b> pocket money to give${pm.thisWeek ? ` · ${esc(formatPence(pm.thisWeek))} earned this week` : ''}</span></span>${pm.owed ? `<button type="button" class="btn btn--sm" data-action="lh-paid" data-id="${esc(c.id)}">Paid</button>` : ''}</div>`;
      if (past.length) extras += `<div class="lh-past"><small>Past weeks</small>${past.map((p) => `<span class="lh-pw${p.reached ? ' is-won' : ''}" title="${esc(weekLabel(p.from))}">${p.count}${p.reached ? ' 🏆' : ''}<em>${esc(weekLabel(p.from))}</em></span>`).join('')}</div>`;
    }
    return `<li class="card lh-card lh-c--${esc(c.colour)}" data-id="${esc(c.id)}">
      <div class="lh-top"><span class="lh-ava" aria-hidden="true">${esc(c.emoji)}</span>
        <div class="lh-who"><h3>${esc(c.name)}</h3><small>${w.count} ${w.count === 1 ? 'star' : 'stars'} this week · goal ${w.goal}</small></div>
        <button type="button" class="icon-btn lh-edit" data-action="lh-edit" data-id="${esc(c.id)}" aria-label="Edit ${esc(c.name)}">${icon('pencil')}</button></div>
      ${lw ? `<p class="lh-last">${lw.reached ? '🏆' : '⭐'} Last week: ${lw.count} ${lw.count === 1 ? 'star' : 'stars'}${lw.reached ? ` and ${c.prize ? esc(c.prize) : 'the prize'}. Well done!` : '. Great effort!'}</p>` : ''}
      <div class="lh-stars" role="img" aria-label="${w.count} of ${w.goal} stars">${stars}</div>
      <div class="lh-bar" aria-hidden="true"><span style="width:${w.pct}%"></span></div>
      ${goalLine}
      <div class="lh-week" aria-label="Stars each day this week">${days}</div>
      ${jobRow}
      <button type="button" class="btn btn--primary lh-give" data-action="lh-star" data-id="${esc(c.id)}">${star} Give ${esc(c.name)} a star</button>
      ${extras}
    </li>`;
  }

  function sectionHtml() {
    const today = todayStr(), cs = kids(), prem = premium();
    const head = `<div class="section__head"><h2 id="hh-h-helpers">Little Helpers</h2>${cs.length ? '<button type="button" class="chip-btn" data-action="lh-add">+ Add a helper</button>' : ''}</div>`;
    if (!cs.length) {
      return `${head}<div class="card hh-empty lh-empty"><p class="lh-empty__big">⭐</p><p><b>A star chart for your kids.</b> Give stars for being kind, helpful or doing their jobs. Reach the weekly goal and they win a prize you choose.</p>
        <button type="button" class="btn btn--primary" data-action="lh-add">Add your first helper</button></div>`;
    }
    const upsell = !prem && DM.Account.showUpsell() ? `<button type="button" class="lh-upsell" data-action="open-premium" data-feature="helpers-plus">${icon('star')}<span><b>Pocket money and past weeks</b><small>Track what you owe each child and see how every week went, with Premium.</small></span></button>` : '';
    return `${head}<ul class="lh-list">${cs.map((c) => childCard(c, today, prem)).join('')}</ul>${upsell}
      <p class="fine lh-note">Stars are never taken away. A new chart starts every Monday.</p>`;
  }
  function draw() { const host = $('#hhHelpers'); if (!host) return; const html = sectionHtml(); if (host.dataset.html === html) return; host.dataset.html = html; host.innerHTML = html; }
  DM.onRender(() => { if ($('#hhHelpers')) draw(); });

  /* ---------------------------- stars ---------------------------- */
  function giveStar(childId, name, source = '') {
    const c = Store.get('helpers', childId); if (!c) return null;
    const s = Store.add('helpers', { kind: 'star', childId, date: todayStr(), name: String(name || '').slice(0, 60), source, ...(c.circleId ? { circleId: c.circleId } : {}) });
    DM.views.renderAll();
    return s;
  }
  const undoStar = (id) => { if (Store.get('helpers', id)) { Store.remove('helpers', id); DM.views.renderAll(); } };
  function cheer(c) {
    const w = weekStatus(list(), c, todayStr());
    if (w.count === w.goal) return ` 🎉 ${c.name} reached the goal${c.prize ? `: ${c.prize}` : ''}!`;
    return '';
  }

  const starForm = $('#starForm');
  if (starForm) {
    $('#starReasons').innerHTML = REASONS.map((r) => `<button type="button" class="chip" data-action="lh-reason" data-name="${esc(r)}">${esc(r)}</button>`).join('');
    starForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const picked = starForm.querySelector('.lh-reasons .chip.is-on'), typed = ($('#starOther').value || '').trim();
      const reason = typed || (picked && picked.dataset.name) || '';
      if (!reason) { $('#starError').textContent = 'Pick what it’s for, or type it.'; return; }
      const c = Store.get('helpers', st.starFor); if (!c) { Modal.close('m-star'); return; }
      const s = giveStar(c.id, reason);
      Modal.close('m-star');
      if (s) UI.toast(`⭐ Star for ${c.name}: ${reason}.${cheer(c)}`, { action: { label: 'Undo', fn: () => undoStar(s.id) } });
    });
  }

  /* ---------------------------- child sheet ---------------------------- */
  const childForm = $('#childForm');
  function paintPickers() {
    $('#childEmojis').innerHTML = EMOJIS.map((e) => `<button type="button" class="lh-emo${e === st.emoji ? ' is-on' : ''}" role="radio" aria-checked="${e === st.emoji}" data-action="lh-emoji" data-v="${e}">${e}</button>`).join('');
    $('#childColours').innerHTML = COLOURS.map((c) => `<button type="button" class="lh-col lh-c--${c}${c === st.colour ? ' is-on' : ''}" role="radio" aria-checked="${c === st.colour}" aria-label="${c}" data-action="lh-colour" data-v="${c}"></button>`).join('');
  }
  function openChild(id = '') {
    const c = id ? Store.get('helpers', id) : null;
    st.editing = c ? c.id : ''; st.emoji = c ? c.emoji : EMOJIS[kids().length % EMOJIS.length]; st.colour = c ? c.colour : COLOURS[kids().length % COLOURS.length];
    $('#childTitle').textContent = c ? `Edit ${c.name}` : 'Add a helper';
    $('#childName').value = c ? c.name : '';
    $('#childGoal').value = c ? c.goal : DEFAULT_GOAL;
    $('#childPrize').value = c ? c.prize : '';
    $('#childJobs').value = c ? c.jobs.join('\n') : '';
    $('#childJobs').placeholder = JOB_IDEAS.slice(0, 3).join('\n');
    const prem = premium();
    $('#childStarPence').value = c && c.starPence ? c.starPence : '';
    $('#childBonus').value = c && c.moneyPence ? (c.moneyPence / 100).toFixed(2) : '';
    $('#childStarPence').disabled = !prem; $('#childBonus').disabled = !prem;
    $('#childMoney').classList.toggle('is-locked', !prem);
    $('#childDelete').hidden = !c; $('#childError').textContent = '';
    paintPickers();
    Modal.open('m-child', { focus: '#childName' });
  }
  if (childForm) {
    childForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const err = $('#childError');
      const goal = parseInt($('#childGoal').value, 10);
      const sp = $('#childStarPence').value.trim(), bonus = $('#childBonus').value.trim();
      const starPence = sp ? parseInt(sp, 10) : null, moneyPence = bonus ? parseAmount(bonus) : null;
      if (sp && !(Number.isInteger(starPence) && starPence >= 0 && starPence <= 10000)) { err.textContent = 'Per star should be a number of pence, like 10.'; return; }
      if (bonus && moneyPence === null) { err.textContent = 'Enter the goal money like 2 or 2.50.'; return; }
      const prev = st.editing ? Store.get('helpers', st.editing) : null;
      const rec = normalise({ kind: 'child', name: $('#childName').value, emoji: st.emoji, colour: st.colour, goal: Number.isInteger(goal) ? Math.min(100, Math.max(1, goal)) : DEFAULT_GOAL,
        prize: $('#childPrize').value, jobs: $('#childJobs').value.split('\n'),
        starPence: premium() ? starPence : (prev ? prev.starPence : null), moneyPence: premium() ? moneyPence : (prev ? prev.moneyPence : null) });
      if (!rec) { err.textContent = 'Add their first name.'; $('#childName').focus(); return; }
      if (prev) Store.update('helpers', prev.id, rec);
      else { const c = DM.Account.circle; Store.add('helpers', { ...rec, ...(c && c.id ? { circleId: c.id } : {}) }); }
      Modal.close('m-child');
      UI.toast(prev ? `${rec.name} updated` : `${rec.name} added. Give them their first star!`);
      DM.views.renderAll();
    });
  }

  DM.registerActions({
    'lh-add': () => openChild(''),
    'lh-edit': (el) => openChild(el.dataset.id),
    'lh-emoji': (el) => { st.emoji = el.dataset.v; paintPickers(); },
    'lh-colour': (el) => { st.colour = el.dataset.v; paintPickers(); },
    'lh-delete': async () => {
      const c = Store.get('helpers', st.editing); if (!c) return;
      const yes = await DM.confirmDialog({ title: `Remove ${c.name}?`, message: `This removes ${c.name}’s star chart and all their stars. It can’t be undone.`, okLabel: 'Remove' });
      if (!yes) return;
      list().filter((x) => x.childId === c.id).map((x) => x.id).forEach((id) => Store.remove('helpers', id));
      Store.remove('helpers', c.id);
      Modal.close('m-child'); UI.toast(`${c.name} removed`); DM.views.renderAll();
    },
    'lh-star': (el) => {
      const c = Store.get('helpers', el.dataset.id); if (!c) return;
      st.starFor = c.id; starForm.reset(); $('#starError').textContent = '';
      starForm.querySelectorAll('.lh-reasons .chip').forEach((x) => x.classList.remove('is-on'));
      $('#starTitle').textContent = `Give ${c.name} a star`;
      Modal.open('m-star');
    },
    'lh-reason': (el) => { starForm.querySelectorAll('.lh-reasons .chip').forEach((x) => x.classList.toggle('is-on', x === el)); $('#starOther').value = ''; $('#starError').textContent = ''; },
    'lh-job': (el) => {
      const c = Store.get('helpers', el.dataset.id); if (!c) return;
      const j = jobsToday(list(), c, todayStr()).find((x) => x.name === el.dataset.job); if (!j) return;
      if (j.star) { undoStar(j.star.id); UI.toast(`${j.name} unticked`); return; }      // un-ticking a job today is fixing a mis-tap
      const s = giveStar(c.id, j.name, 'job');
      if (s) UI.toast(`⭐ ${c.name}: ${j.name} done!${cheer(c)}`, { action: { label: 'Undo', fn: () => undoStar(s.id) } });
    },
    'lh-paid': (el) => {
      const c = Store.get('helpers', el.dataset.id); if (!c || !premium()) return;
      const pm = pocketMoney(list(), c, todayStr()); if (!pm.owed) return;
      const p = Store.add('helpers', { kind: 'payout', childId: c.id, date: todayStr(), pence: pm.owed, ...(c.circleId ? { circleId: c.circleId } : {}) });
      DM.views.renderAll();
      UI.toast(`${formatPence(pm.owed)} given to ${c.name}`, { action: { label: 'Undo', fn: () => { Store.remove('helpers', p.id); DM.views.renderAll(); } } });
    },
  });
}
