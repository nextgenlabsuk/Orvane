/* ==========================================================================
   DAYMATE — Home dashboard layout (edit mode, widget library, new widgets)
   The Home sections that already exist are wrapped (not rebuilt) in a container so they can be reordered, hidden, restored and
   resized; four more widgets (Household, Wellbeing, Daily routines, Notes) show real data from existing collections.
   The layout is saved in Store.state.settings.personalisation.layout, so it syncs with the account like the other settings.
   Edit mode: drag a handle (mouse or touch), or use the Up/Down buttons or the arrow keys on the handle. All of them do the same thing.
   ========================================================================== */
import { WIDGETS, SIZE_LABEL, meta, normaliseLayout, defaultLayout, sizeOf as sizeIn, visibleIds, hiddenIds, isHidden, move, setVisibleOrder, hide, show, setSize, nextSize, isDefaultLayout } from './widgets-logic.js';
import { getPref, setPref } from './prefs.js';
import { readP, writeP, resetLookNow } from './look.js';
import { routinesApi } from './routines.js';
import { overview, sortChores, choreStatus, whenLabel, dateInfo } from './household-logic.js';
import { MOODS, DEFAULT_GOALS, today as wbToday, habits as wbHabits, fmtSleep } from './wellbeing-logic.js';

let saved = defaultLayout(); let draft = null; let started = false;
const current = () => draft || saved;
/** The size chosen for a widget (read by the widgets that show more or less). 'l' = how they always looked. */
export const sizeOf = (id) => sizeIn(current(), id);

export function initHomeWidgets(DM) {
  const { Store, UI, Modal, confirmDialog } = DM;
  const { $, esc, icon, plural, todayStr } = DM.helpers;
  const home = $('#view-home'); const col = home && home.querySelector('.home-grid .col');
  if (!home || !col) return;

  /* ---- gather the existing sections + build the new ones ---- */
  const mk = (id, label) => { const s = document.createElement('section'); s.className = 'section hw-w'; s.dataset.hw = id; s.setAttribute('aria-label', label); return s; };
  const els = {
    overview: home.querySelector('.overview'), weather: home.querySelector('.wxsec'), quick: home.querySelector('.quick'), ask: home.querySelector('.askbar'),
    schedule: home.querySelector('[aria-labelledby="schedHeading"]'), tasks: home.querySelector('[aria-labelledby="myDayHeading"]'), upcoming: home.querySelector('[aria-labelledby="upHeading"]'),
    shopping: home.querySelector('[aria-labelledby="shopHeading"]'), summary: home.querySelector('[aria-labelledby="sumHeading"]'),
    household: mk('household', 'Household'), wellbeing: mk('wellbeing', 'Wellbeing'), routines: mk('routines', 'Daily routines'), notes: mk('notes', 'Notes'),
  };
  const avail = WIDGETS.filter((w) => els[w.id]);
  const first = avail.map((w) => els[w.id]).find((e) => e.parentNode === col) || col.firstChild;
  const host = document.createElement('div'); host.className = 'hw'; host.id = 'homeWidgets';
  const tools = document.createElement('div'); tools.className = 'hw-tools';
  tools.innerHTML = `<button type="button" class="chip-btn" data-action="hw-edit">${icon('sliders')}Edit dashboard</button>`;
  col.insertBefore(tools, first); col.insertBefore(host, first);
  const wraps = {};
  avail.forEach((w) => {
    const wrap = document.createElement('div'); wrap.className = 'hw-item'; wrap.dataset.wid = w.id;
    wrap.innerHTML = `<div class="hw-ctl" hidden role="group" aria-label="Edit ${esc(w.title)}">
      <button type="button" class="hw-grip" data-action="hw-grip" aria-label="Reorder ${esc(w.title)}: drag, or use the up and down arrow keys" aria-describedby="hwHelp">${icon('grid')}</button>
      <span class="hw-name">${esc(w.title)}</span>
      <button type="button" class="hw-btn" data-action="hw-up" aria-label="Move ${esc(w.title)} up"><svg class="icon hw-up" aria-hidden="true"><use href="#i-chevron"/></svg></button>
      <button type="button" class="hw-btn" data-action="hw-down" aria-label="Move ${esc(w.title)} down"><svg class="icon hw-down" aria-hidden="true"><use href="#i-chevron"/></svg></button>
      ${w.sizes ? `<button type="button" class="hw-btn hw-btn--txt" data-action="hw-size" aria-label="Size of ${esc(w.title)}"></button>` : ''}
      <button type="button" class="hw-btn hw-btn--txt" data-action="hw-hide" aria-label="Hide ${esc(w.title)}">Hide</button></div>`;
    wrap.appendChild(els[w.id]); wraps[w.id] = wrap; host.appendChild(wrap);
  });
  const metaOf = (id) => avail.find((w) => w.id === id) || meta(id);

  /* ---- keep Settings' old Home switches and the layout in step ---- */
  const loadSaved = () => {
    const raw = readP(DM).layout; let l = normaliseLayout(raw);
    if (!raw) WIDGETS.filter((w) => w.legacy && getPref(w.legacy) === false).forEach((w) => { l = hide(l, w.id); });   // existing users who had switched one off keep it off
    saved = l;
  };
  const persist = (l) => {
    const p = { ...readP(DM) };
    if (isDefaultLayout(l)) delete p.layout; else p.layout = { order: l.order, hidden: l.hidden, sizes: l.sizes };
    Store.setSettings({ personalisation: p });
    WIDGETS.filter((w) => w.legacy).forEach((w) => { const v = !isHidden(l, w.id); if (getPref(w.legacy) !== v) setPref(w.legacy, v); });
  };

  /* ---- paint the layout ---- */
  const live = $('#hwLive');
  function apply() {
    const l = current(); const editing = !!draft;
    const order = l.order.filter((id) => wraps[id]);
    order.forEach((id) => host.appendChild(wraps[id]));
    order.forEach((id) => {
      const w = wraps[id]; const hid = isHidden(l, id); w.hidden = hid; w.dataset.size = sizeOf(id);
      const ctl = w.firstElementChild; ctl.hidden = !editing || hid; els[id].inert = editing;
      if (editing && !hid) {
        const vis = visibleIds(l).filter((x) => wraps[x]); const i = vis.indexOf(id);
        ctl.querySelector('[data-action="hw-up"]').disabled = i <= 0; ctl.querySelector('[data-action="hw-down"]').disabled = i >= vis.length - 1;
        const sz = ctl.querySelector('[data-action="hw-size"]'); if (sz) { sz.textContent = SIZE_LABEL[sizeOf(id)]; sz.setAttribute('aria-label', `Size of ${metaOf(id).title}: ${SIZE_LABEL[sizeOf(id)]}. Tap to change`); }
      }
    });
    host.classList.toggle('is-editing', editing);
    tools.hidden = editing;
    window.dispatchEvent(new CustomEvent('daymate:widgets'));
  }
  const announce = (msg) => { if (live) { live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); } };
  const posText = (id) => { const vis = visibleIds(current()).filter((x) => wraps[x]); return `${metaOf(id).title} is now ${vis.indexOf(id) + 1} of ${vis.length}`; };

  /* ---- edit mode ---- */
  const bar = $('#hwBar');
  function enter() {
    if (draft || DM.route !== 'home') return;
    draft = { order: saved.order.slice(), hidden: saved.hidden.slice(), sizes: { ...saved.sizes } };
    bar.hidden = false; document.body.classList.add('is-editing-home'); host.classList.remove('is-previewing'); $('#hwPreview').setAttribute('aria-pressed', 'false'); apply();
    announce('Editing your dashboard. Drag the handles, or use the arrow buttons.');
    const g = host.querySelector('.hw-item:not([hidden]) .hw-grip'); if (g) g.focus();
  }
  function leave(message) {
    draft = null; bar.hidden = true; document.body.classList.remove('is-editing-home'); host.classList.remove('is-previewing'); apply(); if (Modal && !$('#m-widgets').hidden) Modal.close('m-widgets');
    if (message) UI.toast(message);
  }
  const refocus = (id, action) => { const b = wraps[id] && wraps[id].querySelector(`[data-action="${action}"]`); if (b && !b.disabled) b.focus(); else if (wraps[id]) { const g = wraps[id].querySelector('.hw-grip'); if (g) g.focus(); } };
  const edit = (fn, id, action) => { draft = fn(draft); apply(); if (id) { refocus(id, action); announce(posText(id)); } };

  /* ---- drag (pointer events: mouse and touch) ---- */
  let drag = null;
  function dragMove(e) { if (!drag) return; e.preventDefault(); place(e.clientY); }
  function place(y) {
    drag.y = y;
    const others = [...host.children].filter((c) => c !== drag.wrap && !c.hidden);
    const before = others.find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (before) { if (drag.wrap.nextElementSibling !== before) host.insertBefore(drag.wrap, before); }
    else if (host.lastElementChild !== drag.wrap) host.appendChild(drag.wrap);
  }
  function dragEnd() {
    if (!drag) return; const { wrap } = drag; wrap.classList.remove('is-dragging'); cancelAnimationFrame(drag.raf);
    document.removeEventListener('pointermove', dragMove); document.removeEventListener('pointerup', dragEnd); document.removeEventListener('pointercancel', dragEnd);
    const ids = [...host.children].filter((c) => !c.hidden).map((c) => c.dataset.wid); drag = null;
    draft = setVisibleOrder(draft, ids); apply(); announce(posText(wrap.dataset.wid)); refocus(wrap.dataset.wid, 'hw-grip');
  }
  const scrollLoop = () => { if (!drag) return; const h = window.innerHeight; const dy = drag.y < 90 ? -14 : drag.y > h - 140 ? 14 : 0; if (dy) { window.scrollBy(0, dy); place(drag.y); } drag.raf = requestAnimationFrame(scrollLoop); };
  document.addEventListener('pointerdown', (e) => {
    const g = e.target.closest && e.target.closest('.hw-grip'); if (!g || !draft || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); const wrap = g.closest('.hw-item'); drag = { wrap, y: e.clientY, raf: 0 }; wrap.classList.add('is-dragging');
    try { g.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events: document listeners still work */ }
    document.addEventListener('pointermove', dragMove, { passive: false }); document.addEventListener('pointerup', dragEnd); document.addEventListener('pointercancel', dragEnd);
    drag.raf = requestAnimationFrame(scrollLoop);
  });
  document.addEventListener('keydown', (e) => {
    const g = e.target.closest && e.target.closest('.hw-grip'); if (!g || !draft || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault(); const id = g.closest('.hw-item').dataset.wid; edit((l) => move(l, id, e.key === 'ArrowUp' ? -1 : 1), id, 'hw-grip');
  });

  /* ---- widget library ---- */
  const libBody = $('#hwLibBody');
  function drawLibrary() {
    const l = current(); const hid = hiddenIds(l).filter((id) => wraps[id]); const vis = visibleIds(l).filter((id) => wraps[id]);
    const row = (id, on) => { const w = metaOf(id); return `<li class="hwlib"><span class="row__icon">${icon(w.icon)}</span><span class="row__text"><strong>${esc(w.title)}</strong><small>${esc(w.desc)}</small></span>
      <button type="button" class="btn ${on ? 'btn--ghost' : 'btn--primary'} btn--sm" data-action="${on ? 'hw-lib-hide' : 'hw-lib-add'}" data-id="${id}" aria-label="${on ? 'Hide' : 'Add'} ${esc(w.title)}">${on ? 'Hide' : 'Add'}</button></li>`; };
    libBody.innerHTML = `${hid.length ? `<h3 class="group-title">Available to add</h3><ul class="hwlibs">${hid.map((id) => row(id, false)).join('')}</ul>` : '<p class="wb-muted">Everything available is already on your dashboard.</p>'}
      ${vis.length ? `<h3 class="group-title">On your dashboard</h3><ul class="hwlibs">${vis.map((id) => row(id, true)).join('')}</ul>` : ''}
      <p class="field__hint">Only widgets that show your real DAYMATE data are listed.</p>`;
  }

  /* ---- the new widgets ---- */
  const dayStr = () => todayStr();
  function renderHousehold() {
    const el = els.household; if (isHidden(current(), 'household')) return;
    const today = dayStr(); const items = Store.state.household; const o = overview(items, today); const sz = sizeOf('household');
    let body;
    if (o.empty) body = '<p class="wb-muted">Nothing here yet. Add chores, key dates and home notes in Household.</p>';
    else {
      const chores = sortChores(items.filter((i) => i.kind === 'chore' && !i.done), today).slice(0, sz === 'l' ? 4 : 2);
      const nd = o.nextDate ? `<li>${icon('calendar')}<span><small>Next key date</small><strong>${esc(o.nextDate.d.title)}</strong> · ${esc(whenLabel(o.nextDate.info.days))}</span></li>` : '';
      body = `<ul class="hwlist"><li>${icon('check')}<span><small>Chores</small><strong>${o.open ? plural(o.open, 'to do', 'to do') : 'All done'}</strong>${o.overdue ? ` · <em class="hw-warn">${o.overdue} overdue</em>` : ''}${o.dueToday ? ` · ${o.dueToday} due today` : ''}</span></li>${nd}
        ${sz === 'l' ? chores.map((c) => { const st = choreStatus(c, today); return `<li class="hwlist__sub"><span>${esc(c.title)}</span><small>${esc(st.state === 'anytime' ? '' : whenLabel(st.days))}</small></li>`; }).join('') : ''}</ul>`;
    }
    el.innerHTML = `<div class="section__head"><h2 id="hwHhH">Household</h2><a class="chip-btn" href="#/household">${icon('home')}Open</a></div><div class="card hw-card" aria-labelledby="hwHhH">${body}</div>`;
  }
  function renderWellbeing() {
    const el = els.wellbeing; if (isHidden(current(), 'wellbeing')) return;
    const day = dayStr(); const t = wbToday(Store.state.wellbeing, day); const sz = sizeOf('wellbeing');
    const g = Number(getPref('wbWater')); const goal = Number.isFinite(g) && g >= 1 && g <= 20 ? Math.round(g) : DEFAULT_GOALS.water;
    const moods = MOODS.map(([v, label, face]) => `<button type="button" class="wb-mood${t.mood === v ? ' is-on' : ''}" data-action="wb-mood" data-v="${v}" aria-pressed="${t.mood === v}" aria-label="${label}"><span aria-hidden="true">${face}</span>${sz === 'l' ? `<small>${label}</small>` : ''}</button>`).join('');
    const habs = wbHabits(Store.state.wellbeing);
    el.innerHTML = `<div class="section__head"><h2 id="hwWbH">Wellbeing</h2><a class="chip-btn" href="#/wellbeing">${icon('heart')}Open</a></div>
      <div class="card hw-card" aria-labelledby="hwWbH"><div class="wb-moods" role="group" aria-label="How are you today?">${moods}</div>
      <div class="hw-water"><span><strong>Water</strong> ${t.water} / ${goal} glasses</span><span class="wb-stepper"><button type="button" class="btn btn--ghost" data-action="wb-water" data-d="-1" aria-label="One glass less"${t.water ? '' : ' disabled'}>−</button><button type="button" class="btn btn--primary" data-action="wb-water" data-d="1" aria-label="One more glass">+ Glass</button></span></div>
      ${sz === 'l' ? `<p class="hw-line">Sleep: ${t.sleep ? esc(fmtSleep(t.sleep)) : 'not logged'}${habs.length ? ` · Habits: ${t.habitsDone.size} of ${habs.length} done` : ''}</p>` : ''}</div>`;
  }
  function renderRoutines() {
    const el = els.routines; if (isHidden(current(), 'routines') || !routinesApi) return;
    el.innerHTML = routinesApi.card('hwRtH');
  }
  function renderNotes() {
    const el = els.notes; if (isHidden(current(), 'notes')) return;
    const all = Store.state.household.filter((i) => i.kind === 'note').slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const n = sizeOf('notes') === 'l' ? 4 : 2;
    const body = all.length ? `<ul class="hh-notes">${all.slice(0, n).map((x) => `<li class="hh-note" data-id="${esc(x.id)}"><button type="button" class="hh-note__btn" data-action="hh-edit" aria-label="Open note: ${esc(x.title)}"><strong>${esc(x.title)}</strong><span>${esc(x.text)}</span></button></li>`).join('')}</ul>${all.length > n ? `<a class="link-btn" href="#/household">${plural(all.length - n, 'more note', 'more notes')}</a>` : ''}`
      : '<div class="card hw-card"><p class="wb-muted">No notes yet. Add bin days, wifi details or handy numbers in Household.</p></div>';
    el.innerHTML = `<div class="section__head"><h2 id="hwNtH">Notes</h2><a class="chip-btn" href="#/household">${icon('home')}Open</a></div>${body}`;
  }
  const renderNew = () => { renderHousehold(); renderWellbeing(); renderRoutines(); renderNotes(); };

  /* ---- actions ---- */
  const wid = (el) => (el.closest('[data-wid]') || {}).dataset?.wid;
  DM.registerActions({
    'hw-edit': enter,
    'hw-grip': () => { /* pointer drag and arrow keys are handled above; a plain tap does nothing */ },
    'hw-up': (el) => { const id = wid(el); if (id) edit((l) => move(l, id, -1), id, 'hw-up'); },
    'hw-down': (el) => { const id = wid(el); if (id) edit((l) => move(l, id, 1), id, 'hw-down'); },
    'hw-size': (el) => { const id = wid(el); const s = id && nextSize(draft, id); if (s) { draft = setSize(draft, id, s); apply(); renderNew(); try { DM.views.renderAll(); } catch (_) { /* ignore */ } announce(`${metaOf(id).title} size: ${SIZE_LABEL[s]}`); refocus(id, 'hw-size'); } },
    'hw-hide': (el) => { const id = wid(el); if (!id) return; edit((l) => hide(l, id)); announce(`${metaOf(id).title} hidden. Add it back from Add widgets.`); const g = host.querySelector('.hw-item:not([hidden]) .hw-grip'); if (g) g.focus(); },
    'hw-library': () => { drawLibrary(); Modal.open('m-widgets'); },
    'hw-lib-add': (el) => { draft = show(draft, el.dataset.id); apply(); renderNew(); drawLibrary(); announce(`${metaOf(el.dataset.id).title} added`); },
    'hw-lib-hide': (el) => { draft = hide(draft, el.dataset.id); apply(); drawLibrary(); announce(`${metaOf(el.dataset.id).title} hidden`); },
    'hw-preview': (el) => { const on = !host.classList.contains('is-previewing'); host.classList.toggle('is-previewing', on); el.setAttribute('aria-pressed', String(on)); el.textContent = on ? 'Keep editing' : 'Preview'; announce(on ? 'Preview. This is how your dashboard will look.' : 'Editing again'); },
    'hw-reset-draft': () => { draft = defaultLayout(); apply(); renderNew(); announce('Default layout restored. Save to keep it.'); UI.toast('Default layout restored. Tap Save to keep it.'); },
    'hw-cancel': () => leave('Changes discarded'),
    'hw-save': () => { const l = draft; leave(); saved = normaliseLayout(l); persist(saved); apply(); renderNew(); UI.toast('Dashboard saved'); },
    'hw-toggle': (el) => { const id = el.dataset.id; if (!meta(id) || draft) return; saved = isHidden(saved, id) ? show(saved, id) : hide(saved, id); persist(saved); apply(); renderNew(); refreshSettings(); },
    'hw-edit-from-settings': () => { window.location.hash = '#/home'; setTimeout(enter, 450); },
    'hw-reset-saved': async () => {
      const yes = await confirmDialog({ title: 'Reset your dashboard layout?', message: 'Widgets go back to their default order, sizes and visibility. Your theme isn’t changed.', okLabel: 'Reset layout' }); if (!yes) return;
      saved = defaultLayout(); persist(saved); apply(); renderNew(); refreshSettings(); UI.toast('Dashboard reset');
    },
    'look-reset-all': async () => {
      const yes = await confirmDialog({ title: 'Reset all customisation?', message: 'Theme, accent colour, background and dashboard layout go back to the DAYMATE defaults.', okLabel: 'Reset everything' }); if (!yes) return;
      resetLookNow(DM); saved = defaultLayout(); persist(saved); const p = { ...readP(DM) }; delete p.layout; Store.setSettings({ personalisation: p }); apply(); renderNew(); refreshSettings(); UI.toast('Back to the defaults');
    },
  });
  const refreshSettings = () => window.dispatchEvent(new CustomEvent('daymate:prefs', { detail: { key: 'layout' } }));
  window.addEventListener('hashchange', () => { if (draft && DM.route !== 'home') leave('Changes discarded'); });
  window.addEventListener('daymate:prefs', (e) => {                       // the old Home switches (Weather page, etc.) keep working
    const k = e.detail && e.detail.key; const w = WIDGETS.find((x) => x.legacy === k); if (!w) return;
    const v = !!getPref(k); if (v === !isHidden(current(), w.id)) return;
    if (draft) { draft = v ? show(draft, w.id) : hide(draft, w.id); } else { saved = v ? show(saved, w.id) : hide(saved, w.id); persist(saved); }
    apply(); renderNew();
  });

  let lastSig = JSON.stringify(readP(DM).layout || null);
  Store.subscribe(() => { const sig = JSON.stringify(readP(DM).layout || null); if (sig !== lastSig) { lastSig = sig; if (!draft) { loadSaved(); apply(); } } });
  DM.onRender(renderNew);
  loadSaved(); apply(); renderNew(); started = true;
}

/** Settings › Personalisation: which widgets show, and layout actions. */
export function widgetsSettingsHtml(DM) {
  const { esc, icon } = DM.helpers; const l = current(); const sw = (w) => { const on = !isHidden(l, w.id);
    return `<button type="button" class="row sp-switch" role="switch" aria-checked="${on}" data-action="hw-toggle" data-id="${w.id}"><span class="row__icon">${icon(w.icon || 'sliders')}</span><span class="row__text"><strong>${esc(w.title)}</strong><small>${esc(w.desc)}</small></span><span class="sw${on ? ' is-on' : ''}" aria-hidden="true"></span></button>`; };
  const list = WIDGETS.filter((w) => !started || document.querySelector(`#homeWidgets [data-wid="${w.id}"]`));
  return `<h3 class="group-title">Dashboard widgets</h3><div class="rows">${list.map(sw).join('')}</div>
    <p class="field__hint">Choose what appears on Home. Only widgets that show your real data are listed.</p>
    <h3 class="group-title">Widget layout</h3>
    <div class="rows"><button type="button" class="row" data-action="hw-edit-from-settings"><span class="row__icon">${icon('sliders')}</span><span class="row__text"><strong>Edit dashboard</strong><small>Reorder, resize, hide and add widgets on Home</small></span>${icon('chevron', 'row__chev')}</button>
    <button type="button" class="row" data-action="hw-reset-saved"${isDefaultLayout(l) ? ' disabled' : ''}><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>Reset layout</strong><small>${isDefaultLayout(l) ? 'Already the default layout' : 'Back to the default order and sizes'}</small></span></button></div>`;
}
