/* ==========================================================================
   DAYMATE — Wellbeing routines
   A "Routines" card at the top of Wellbeing (today's routines, one-tap steps), a full page at #/wellbeing/routines
   (all routines, history, edit / pause / delete) and an editor sheet. Everything goes through the normal Store
   (local-first, synced as the `routines` collection). Reminder times show in the in-app Notification centre only.
   Not a medical tool: it just remembers the person's own steps and which ones they ticked.
   ========================================================================== */
import { LIMITS, DAY_ORDER, DAY_SHORT, STARTERS, newStepId, normalise, scheduledOn, progress, doneIds, withStep, withAll, history, streak, summaryToday, describeSchedule } from './routines-logic.js';

/** Set once initRoutines has run, so the Home dashboard can show the same card. */
export let routinesApi = null;

export function initRoutines(DM) {
  const { Store, UI, Modal, confirmDialog } = DM;
  const { $, esc, icon, plural, todayStr } = DM.helpers;
  const editor = $('#m-routine'), body = $('#rtBody');
  if (!editor || !body) return { card: () => '', page: () => '', isPage: () => false };

  const list = () => Store.state.routines.slice().sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const get = (id) => Store.get('routines', id);
  const expanded = new Map();                                   // routine id → true/false (unset = auto: first unfinished one is open)
  let draft = null, err = '';

  /* ---------------- shared bits ---------------- */
  const bar = (p) => `<div class="rt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${p.total}" aria-valuenow="${p.done}" aria-label="Steps done today"><i style="width:${p.pct}%"></i></div>`;
  function stepRows(r, day, interactive) {
    const done = doneIds(r, day);
    return `<ul class="rt-steps">${r.steps.map((s) => interactive
      ? `<li class="rt-step${done.has(s.id) ? ' is-done' : ''}"><button type="button" class="check" role="checkbox" aria-checked="${done.has(s.id)}" data-action="rt-step" data-sid="${esc(s.id)}" aria-label="${done.has(s.id) ? 'Untick' : 'Tick'}: ${esc(s.text)}">${icon('check')}</button><span>${esc(s.text)}</span></li>`
      : `<li class="rt-step rt-step--plain"><span>${esc(s.text)}</span></li>`).join('')}</ul>`;
  }
  function dots(r, today) {
    const h = history(r, today, 14); const n = h.filter((d) => d.scheduled && d.complete).length;
    return `<div class="rt-hist" role="img" aria-label="Last 14 days: ${plural(n, 'day', 'days')} completed">${h.map((d) => `<i class="rt-dot ${!d.scheduled ? 'is-off' : d.complete ? 'is-done' : d.done ? 'is-part' : 'is-miss'}" title="${esc(d.day)}"></i>`).join('')}</div>`;
  }
  function isOpen(r, firstOpenId) { return expanded.has(r.id) ? expanded.get(r.id) : r.id === firstOpenId; }

  /** One routine as a card. `full` adds history + manage buttons (the Routines page). */
  function block(r, { day, full = false, firstOpenId = '' }) {
    const due = scheduledOn(r, day); const p = progress(r, day); const open = full ? true : isOpen(r, firstOpenId);
    const st = streak(r, day);
    const head = `<div class="rt__head"><span class="rt__name"><strong>${esc(r.name)}</strong><small>${esc(describeSchedule(r))}${st >= 2 && !r.paused ? ` · ${st}-day streak` : ''}</small></span>
      ${due && r.steps.length ? `<span class="rt__count${p.complete ? ' is-done' : ''}">${p.complete ? icon('check') : ''}${p.done}/${p.total}</span>` : ''}</div>`;
    const top = full ? `<div class="rt__top">${head}</div>` : `<button type="button" class="rt__top" data-action="rt-toggle" aria-expanded="${open}">${head}</button>`;
    let inner = '';
    if (!r.steps.length) inner = '<p class="wb-muted">No steps yet. Tap Edit to add some.</p>';
    else if (due) inner = `${bar(p)}${open ? stepRows(r, day, true) : ''}`;
    else if (open) inner = stepRows(r, day, false);
    const act = [];
    if (due && r.steps.length && (open || full)) act.push(p.complete ? '<button type="button" class="btn btn--ghost btn--sm" data-action="rt-reset">Start again</button>' : '<button type="button" class="btn btn--primary btn--sm" data-action="rt-all">Mark all done</button>');
    if (full) act.push('<button type="button" class="btn btn--ghost btn--sm" data-action="rt-edit">Edit</button>', `<button type="button" class="btn btn--ghost btn--sm" data-action="rt-pause">${r.paused ? 'Resume' : 'Pause'}</button>`, '<button type="button" class="btn btn--ghost btn--sm rt-del" data-action="rt-del">Delete</button>');
    return `<li class="rt${p.complete && due ? ' is-complete' : ''}${r.paused ? ' is-paused' : ''}" data-rid="${esc(r.id)}">${top}${inner}${full && !r.paused && r.steps.length ? dots(r, day) : ''}${act.length ? `<div class="rt__actions">${act.join('')}</div>` : ''}</li>`;
  }

  /* ---------------- Wellbeing card ---------------- */
  function card(idp = 'rt-h') {
    const day = todayStr(); const all = list(); const due = all.filter((r) => scheduledOn(r, day));
    if (!all.length) return `<section class="card rt-card" aria-labelledby="${idp}"><div class="wb-today__top"><span class="wb-ico wb-ico--rt">${icon('list')}</span><div><h2 id="${idp}">Routines</h2><p>Small steps, in order, one tap each.</p></div></div>
      <p class="wb-muted">Build a morning, evening or bedtime routine and tick it off through the day.</p>
      <div class="rt-card__foot"><button type="button" class="btn btn--primary" data-action="rt-new">${icon('plus')}Create routine</button></div></section>`;
    const s = summaryToday(all, day);
    const firstOpen = (due.find((r) => r.steps.length && !progress(r, day).complete) || {}).id || '';
    const sub = !due.length ? 'Nothing scheduled today' : s.routines && s.complete === s.routines ? 'All done today — well done' : `${s.complete} of ${plural(s.routines, 'routine', 'routines')} done today`;
    return `<section class="card rt-card" aria-labelledby="${idp}"><div class="wb-today__top"><span class="wb-ico wb-ico--rt">${icon('list')}</span><div><h2 id="${idp}">Routines</h2><p>${esc(sub)}</p></div></div>
      ${due.length ? `<ul class="rt-list">${due.map((r) => block(r, { day, firstOpenId: firstOpen })).join('')}</ul>` : '<p class="wb-muted">Rest day. Your other routines are on the Routines page.</p>'}
      <div class="rt-card__foot"><a class="btn btn--ghost" href="#/wellbeing/routines">Manage routines</a><button type="button" class="btn btn--ghost" data-action="rt-new">${icon('plus')}New</button></div></section>`;
  }

  /* ---------------- Routines page ---------------- */
  function page() {
    const day = todayStr(); const all = list();
    const today = all.filter((r) => scheduledOn(r, day)), later = all.filter((r) => !r.paused && !scheduledOn(r, day)), paused = all.filter((r) => r.paused);
    const sec = (title, rs) => rs.length ? `<section class="section"><div class="section__head"><h2>${title}</h2></div><ul class="rt-list">${rs.map((r) => block(r, { day, full: true })).join('')}</ul></section>` : '';
    const empty = `<section class="card rt-empty"><span class="wb-ico wb-ico--rt">${icon('list')}</span><h2>No routines yet</h2><p class="wb-muted">A routine is a short list of steps you repeat. Start from an idea or make your own.</p>
      <div class="hh-starters">${STARTERS.slice(0, 4).map((s, i) => `<button type="button" class="chip" data-action="rt-new" data-starter="${i}">${esc(s.name)}</button>`).join('')}</div>
      <button type="button" class="btn btn--primary" data-action="rt-new">${icon('plus')}Create routine</button></section>`;
    return `<div class="wb rt-page"><div class="rt-pagehead"><a class="chip-btn" href="#/wellbeing" aria-label="Back to Wellbeing"><span aria-hidden="true">‹</span>Wellbeing</a>
        <button type="button" class="btn btn--primary btn--sm" data-action="rt-new"${all.length >= LIMITS.routines ? ' disabled' : ''}>${icon('plus')}Create routine</button></div>
      <h2 class="rt-title">Routines</h2>
      ${all.length ? `${sec('Today', today)}${sec('Other days', later)}${sec('Paused', paused)}
        <p class="fine">Reminder times appear in your DAYMATE notifications while the app is open. They aren’t phone alerts. Routines are private to your account and never sent to Daymate AI. DAYMATE isn’t a medical tool.</p>` : empty}</div>`;
  }

  /* ---------------- editor ---------------- */
  function openEditor(id, starterIdx) {
    err = '';
    const r = id ? get(id) : null;
    if (r) draft = { id: r.id, name: r.name, repeat: r.repeat, days: r.days.slice(), time: r.time, steps: r.steps.map((s) => ({ ...s })), paused: r.paused };
    else {
      const s = starterIdx !== undefined && STARTERS[starterIdx];
      draft = { id: '', name: s ? s.name : '', repeat: s ? s.repeat : 'daily', days: s && s.days ? s.days.slice() : [1, 2, 3, 4, 5], time: s && s.time ? s.time : '', steps: (s ? s.steps : ['']).map((t) => ({ id: newStepId(), text: t })), paused: false };
    }
    drawEditor(); Modal.open('m-routine', { focus: '#rtName' });
  }
  function drawEditor() {
    $('#rtTitle').textContent = draft.id ? 'Edit routine' : 'New routine';
    const starters = !draft.id ? `<div class="field"><span class="field__label">Start from an idea</span><div class="chips">${STARTERS.map((s, i) => `<button type="button" class="chip" data-action="rt-starter" data-i="${i}">${esc(s.name.replace(' routine', ''))}</button>`).join('')}</div></div>` : '';
    body.innerHTML = `${starters}
      <div class="field"><label class="field__label" for="rtName">Name</label><input class="input" id="rtName" type="text" maxlength="${LIMITS.name}" value="${esc(draft.name)}" placeholder="e.g. Morning routine" autocomplete="off" enterkeyhint="next"></div>
      <div class="field"><span class="field__label" id="rtRepLbl">Repeats</span><div class="chips" role="group" aria-labelledby="rtRepLbl">
        <button type="button" class="chip" data-action="rt-repeat" data-v="daily" aria-pressed="${draft.repeat === 'daily'}">Every day</button>
        <button type="button" class="chip" data-action="rt-repeat" data-v="weekly" aria-pressed="${draft.repeat === 'weekly'}">Chosen days</button></div>
        ${draft.repeat === 'weekly' ? `<div class="chips rt-days" role="group" aria-label="Days of the week">${DAY_ORDER.map((d) => `<button type="button" class="chip" data-action="rt-day" data-d="${d}" aria-pressed="${draft.days.includes(d)}">${DAY_SHORT[d]}</button>`).join('')}</div>` : ''}</div>
      <div class="field"><span class="field__label" id="rtStepsLbl">Steps <small>(${draft.steps.length}/${LIMITS.steps})</small></span><ol class="rt-edsteps" aria-labelledby="rtStepsLbl">${draft.steps.map((s, i) => `<li><input class="input" type="text" data-step="${esc(s.id)}" maxlength="${LIMITS.step}" value="${esc(s.text)}" placeholder="Step ${i + 1}" aria-label="Step ${i + 1}" autocomplete="off" enterkeyhint="next"><button type="button" class="icon-btn" data-action="rt-step-del" data-sid="${esc(s.id)}" aria-label="Remove step ${i + 1}">${icon('x')}</button></li>`).join('')}</ol>
        <button type="button" class="chip-btn" data-action="rt-step-add"${draft.steps.length >= LIMITS.steps ? ' disabled' : ''}>${icon('plus')}Add step</button></div>
      <div class="field"><label class="field__label" for="rtTime">Reminder time <small>(optional)</small></label><div class="field__row"><input class="input" id="rtTime" type="time" value="${esc(draft.time)}"><button type="button" class="btn btn--ghost btn--sm" data-action="rt-time-clear"${draft.time ? '' : ' disabled'}>No reminder</button></div>
        <p class="field__hint">Shows in your DAYMATE notifications while the app is open. It isn’t a phone alert.</p></div>
      <p class="field__error" id="rtErr" role="alert"${err ? '' : ' hidden'}>${esc(err)}</p>
      <div class="sheet__actions"><button type="button" class="btn btn--primary" data-action="rt-save">Save routine</button>${draft.id ? '<button type="button" class="btn btn--ghost rt-del" data-action="rt-del-editor">Delete</button>' : ''}</div>`;
  }
  const readDraft = () => { if (!draft) return; draft.name = ($('#rtName') || {}).value ?? draft.name; draft.time = ($('#rtTime') || {}).value ?? draft.time; body.querySelectorAll('[data-step]').forEach((i) => { const s = draft.steps.find((x) => x.id === i.dataset.step); if (s) s.text = i.value; }); };
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-step]')) return;
    e.preventDefault(); readDraft();
    if (draft.steps.length < LIMITS.steps) { draft.steps.push({ id: newStepId(), text: '' }); drawEditor(); const ins = body.querySelectorAll('[data-step]'); ins[ins.length - 1].focus(); }
  });
  function save() {
    readDraft();
    const rec = normalise({ ...draft, log: draft.id ? (get(draft.id) || {}).log : {} }, todayStr());
    if (!rec) { err = draft.repeat === 'weekly' && !draft.days.length && draft.name.trim() ? 'Choose at least one day.' : 'Give your routine a name.'; drawEditor(); const e = $('#rtName'); if (e && !draft.name.trim()) e.focus(); return; }
    if (!rec.steps.length) { err = 'Add at least one step.'; drawEditor(); return; }
    if (draft.id && get(draft.id)) { Store.update('routines', draft.id, { ...rec, paused: draft.paused }); UI.toast('Routine saved'); }
    else {
      if (Store.state.routines.length >= LIMITS.routines) { UI.toast(`You can keep up to ${LIMITS.routines} routines. Delete one first.`); return; }
      Store.add('routines', rec); UI.toast('Routine created');
    }
    Modal.close('m-routine'); draft = null;
  }
  async function remove(id, fromEditor) {
    const r = get(id); if (!r) return;
    const yes = await confirmDialog({ title: `Delete “${r.name}”?`, message: 'This routine and its history will be removed.', okLabel: 'Delete routine' }); if (!yes) return;
    const res = Store.remove('routines', id);
    if (fromEditor) { Modal.close('m-routine'); draft = null; }
    if (res) UI.toast(`Deleted “${res.item.name}”`, { action: { label: 'Undo', fn: () => Store.restore('routines', res.item, res.index) } });
  }

  /* ---------------- actions ---------------- */
  const rid = (el) => (el.closest('[data-rid]') || {}).dataset?.rid;
  const setLog = (id, fn) => { const r = get(id); if (!r) return; const log = fn(r); Store.update('routines', id, { log }); return get(id); };
  DM.registerActions({
    'rt-toggle': (el) => { const id = rid(el); if (!id) return; const open = el.getAttribute('aria-expanded') === 'true'; expanded.set(id, !open); DM.views.renderAll(); },
    'rt-step': (el) => {
      const id = rid(el), day = todayStr(); const r = id && get(id); if (!r) return;
      const on = !doneIds(r, day).has(el.dataset.sid); const was = progress(r, day).complete;
      const willFinish = on && !was && progress({ ...r, log: withStep(r, day, el.dataset.sid, true) }, day).complete;
      if (willFinish) expanded.set(id, false);                // set before the write so the re-render already collapses it
      const n = setLog(id, (x) => withStep(x, day, el.dataset.sid, on));
      if (n && willFinish) UI.toast(`${n.name} done. Well done!`);
    },
    'rt-all': (el) => { const id = rid(el), day = todayStr(); if (!id) return; expanded.set(id, false); const n = setLog(id, (x) => withAll(x, day, true)); if (n) UI.toast(`${n.name} done. Well done!`); },
    'rt-reset': (el) => { const id = rid(el), day = todayStr(); if (!id) return; expanded.set(id, true); setLog(id, (x) => withAll(x, day, false)); },
    'rt-new': (el) => { if (Store.state.routines.length >= LIMITS.routines) { UI.toast(`You can keep up to ${LIMITS.routines} routines. Delete one first.`); return; } openEditor('', el.dataset.starter !== undefined ? Number(el.dataset.starter) : undefined); },
    'rt-edit': (el) => { const id = rid(el); if (id) openEditor(id); },
    'rt-pause': (el) => { const id = rid(el); const r = id && get(id); if (!r) return; Store.update('routines', id, { paused: !r.paused }); UI.toast(r.paused ? `${r.name} resumed` : `${r.name} paused`); },
    'rt-del': (el) => { const id = rid(el); if (id) remove(id, false); },
    'rt-del-editor': () => { if (draft && draft.id) remove(draft.id, true); },
    'rt-save': save,
    'rt-starter': (el) => { readDraft(); const s = STARTERS[Number(el.dataset.i)]; if (!s) return; draft = { ...draft, name: s.name, repeat: s.repeat, days: s.days ? s.days.slice() : draft.days, time: s.time || '', steps: s.steps.map((t) => ({ id: newStepId(), text: t })) }; drawEditor(); },
    'rt-repeat': (el) => { readDraft(); draft.repeat = el.dataset.v === 'weekly' ? 'weekly' : 'daily'; err = ''; drawEditor(); },
    'rt-day': (el) => { readDraft(); const d = Number(el.dataset.d); draft.days = draft.days.includes(d) ? draft.days.filter((x) => x !== d) : [...draft.days, d]; err = ''; drawEditor(); const b = body.querySelector(`[data-d="${d}"]`); if (b) b.focus(); },
    'rt-step-add': () => { readDraft(); if (draft.steps.length >= LIMITS.steps) return; draft.steps.push({ id: newStepId(), text: '' }); drawEditor(); const ins = body.querySelectorAll('[data-step]'); ins[ins.length - 1].focus(); },
    'rt-step-del': (el) => { readDraft(); draft.steps = draft.steps.filter((s) => s.id !== el.dataset.sid); drawEditor(); },
    'rt-time-clear': () => { readDraft(); draft.time = ''; drawEditor(); },
  });

  routinesApi = { card, page, isPage: () => /^#\/wellbeing\/routines/.test(location.hash) };
  return routinesApi;
}
