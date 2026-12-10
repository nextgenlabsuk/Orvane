/* ==========================================================================
   Hivora — Home dashboard widgets
   The Home sections that already exist are wrapped (not rebuilt) so they can be reordered, hidden, restored and
   resized; four more widgets (Household, Wellbeing, Daily routines, Notes) show real data from existing collections.
   The layout is saved in Store.state.settings.personalisation.layout, so it syncs with the account like the other settings.
   Editing (press and hold, resize handles, drag and drop, keyboard) is the shared grid editor in grideditor.js,
   the same one every other page uses (pagewidgets.js).
   ========================================================================== */
import { WIDGETS, meta, normaliseLayout, defaultLayout, sizeOf as sizeIn, isHidden, hide, show, isDefaultLayout, isTall as tallIn, STARTERS, starterLayout } from './widgets-logic.js';
import * as HomeLogic from './widgets-logic.js';
import { createGridEditor } from './grideditor.js';
import { getPref, setPref } from './prefs.js';
import { readP, resetLookNow } from './look.js';
import { routinesApi } from './routines.js';
import { overview, sortChores, choreStatus, whenLabel } from './household-logic.js';
import { MOODS, DEFAULT_GOALS, today as wbToday, habits as wbHabits, fmtSleep } from './wellbeing-logic.js';
import { makeToday } from './today.js';

let editor = null; let started = false;
const current = () => (editor ? editor.current() : defaultLayout());
/** The size chosen for a widget (read by the widgets that show more or less). 'l' = how they always looked. */
export const sizeOf = (id) => sizeIn(current(), id);
/** Whether a widget is two rows high (list widgets show more). */
export const isTall = (id) => tallIn(current(), id);

/** "Widget settings": where each widget's own settings live (only widgets that have some). */
const SETTINGS = {
  today: { label: 'Open the planner', hash: '#/planner' },
  weather: { label: 'Weather location', hash: '#/more/weather' },
  schedule: { label: 'Open the planner', hash: '#/planner' },
  shopping: { label: 'Shopping list', action: 'open-shopping' },
  wellbeing: { label: 'Wellbeing targets', action: 'wb-targets' },
  routines: { label: 'Manage routines', hash: '#/wellbeing/routines' },
  household: { label: 'Open Household', hash: '#/household' },
  notes: { label: 'Open Household', hash: '#/household' },
};

export function initHomeWidgets(DM) {
  const { Store, UI, confirmDialog } = DM;
  const { $, esc, icon, plural, todayStr } = DM.helpers;
  const home = $('#view-home'); const col = home && home.querySelector('.home-grid .col');
  if (!home || !col) return;

  /* ---- gather the existing sections + build the new ones ---- */
  const mk = (id, label) => { const s = document.createElement('section'); s.className = 'section hw-w'; s.dataset.hw = id; s.setAttribute('aria-label', label); return s; };
  const els = {
    today: mk('today', 'Today'),
    overview: home.querySelector('.overview'), weather: home.querySelector('.wxsec'), quick: home.querySelector('.quick'), ask: home.querySelector('.askbar'),
    schedule: home.querySelector('[aria-labelledby="schedHeading"]'), tasks: home.querySelector('[aria-labelledby="myDayHeading"]'), upcoming: home.querySelector('[aria-labelledby="upHeading"]'),
    shopping: home.querySelector('[aria-labelledby="shopHeading"]'), summary: home.querySelector('[aria-labelledby="sumHeading"]'),
    household: mk('household', 'Household'), wellbeing: mk('wellbeing', 'Wellbeing'), routines: mk('routines', 'Daily routines'), notes: mk('notes', 'Notes'),
  };
  const avail = WIDGETS.filter((w) => els[w.id]);
  const first = avail.map((w) => els[w.id]).find((e) => e.parentNode === col) || col.firstChild;
  const host = document.createElement('div'); host.className = 'hw'; host.id = 'homeWidgets';
  // Keyboard way in. It is invisible until it gets focus, so Home looks exactly as clean as before.
  const tools = document.createElement('div'); tools.className = 'hw-tools';
  tools.innerHTML = `<button type="button" class="chip-btn" data-action="hw-edit" aria-describedby="hwTip">${icon('sliders')}Customise dashboard</button><span class="sr-only" id="hwTip">Or press and hold any widget</span>`;
  col.insertBefore(tools, first); col.insertBefore(host, first);
  avail.forEach((w) => { const wrap = document.createElement('div'); wrap.className = 'hw-item'; wrap.dataset.wid = w.id; wrap.appendChild(els[w.id]); host.appendChild(wrap); });

  /* ---- load / save (and keep Settings' old Home switches in step) ---- */
  const loadRaw = () => {
    const raw = readP(DM).layout; let l = normaliseLayout(raw);
    if (!raw) WIDGETS.filter((w) => w.legacy && getPref(w.legacy) === false).forEach((w) => { l = hide(l, w.id); });   // existing users who had switched one off keep it off
    return l;
  };
  const persist = (l) => {
    const p = { ...readP(DM) };
    if (isDefaultLayout(l)) delete p.layout; else { p.layout = { order: l.order, hidden: l.hidden, sizes: l.sizes }; if (l.tall && l.tall.length) p.layout.tall = l.tall; }
    Store.setSettings({ personalisation: p });
    WIDGETS.filter((w) => w.legacy).forEach((w) => { const v = !isHidden(l, w.id); if (getPref(w.legacy) !== v) setPref(w.legacy, v); });
  };

  editor = createGridEditor(DM, {
    name: 'your dashboard', logic: HomeLogic, host: () => host, route: () => DM.route === 'home',
    load: loadRaw, save: persist, savedToast: 'Dashboard saved', settings: SETTINGS,
    blocked: () => home.classList.contains('is-first-run'),
    onApply: () => window.dispatchEvent(new CustomEvent('daymate:widgets')),
    onSize: () => { renderNew(); try { DM.views.renderAll(); } catch (_) { /* ignore */ } },
    libraryHint: 'Only widgets that show your real Hivora data are listed.',
  });

  /* ---- the new widgets ---- */
  const dayStr = () => todayStr();
  const todayCard = makeToday(DM);
  function renderToday() { if (isHidden(current(), 'today')) return; els.today.innerHTML = todayCard.html(); }
  function renderHousehold() {
    const el = els.household; if (isHidden(current(), 'household')) return;
    const today = dayStr(); const items = Store.state.household; const o = overview(items, today); const sz = sizeOf('household');
    let body;
    if (o.empty) body = '<p class="wb-muted">Nothing here yet. Add chores, key dates and home notes in Household.</p>';
    else {
      const chores = sortChores(items.filter((i) => i.kind === 'chore' && !i.done), today).slice(0, isTall('household') ? 8 : sz === 'l' ? 4 : 2);
      const nd = o.nextDate ? `<li>${icon('calendar')}<span><small>Next key date</small><strong>${esc(o.nextDate.d.title)}</strong> · ${esc(whenLabel(o.nextDate.info.days))}</span></li>` : '';
      body = `<ul class="hwlist"><li>${icon('check')}<span><small>Chores</small><strong>${o.open ? plural(o.open, 'to do', 'to do') : 'All done'}</strong>${o.overdue ? ` · <em class="hw-warn">${o.overdue} overdue</em>` : ''}${o.dueToday ? ` · ${o.dueToday} due today` : ''}</span></li>${nd}
        ${sz === 'l' || isTall('household') ? chores.map((c) => { const st = choreStatus(c, today); return `<li class="hwlist__sub"><span>${esc(c.title)}</span><small>${esc(st.state === 'anytime' ? '' : whenLabel(st.days))}</small></li>`; }).join('') : ''}</ul>`;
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
    const n = (sizeOf('notes') === 'l' ? 4 : 2) * (isTall('notes') ? 2 : 1);
    const body = all.length ? `<ul class="hh-notes">${all.slice(0, n).map((x) => `<li class="hh-note" data-id="${esc(x.id)}"><button type="button" class="hh-note__btn" data-action="hh-edit" aria-label="Open note: ${esc(x.title)}"><strong>${esc(x.title)}</strong><span>${esc(x.text)}</span></button></li>`).join('')}</ul>${all.length > n ? `<a class="link-btn" href="#/household">${plural(all.length - n, 'more note', 'more notes')}</a>` : ''}`
      : '<div class="card hw-card"><p class="wb-muted">No notes yet. Add bin days, wifi details or handy numbers in Household.</p></div>';
    el.innerHTML = `<div class="section__head"><h2 id="hwNtH">Notes</h2><a class="chip-btn" href="#/household">${icon('home')}Open</a></div>${body}`;
  }
  const renderNew = () => { renderToday(); renderHousehold(); renderWellbeing(); renderRoutines(); renderNotes(); };

  /* ---- Home-only actions (Settings › Personalisation) ---- */
  const refreshSettings = () => window.dispatchEvent(new CustomEvent('daymate:prefs', { detail: { key: 'layout' } }));
  const setSaved = (l) => { editor.setSaved(l); renderNew(); refreshSettings(); };
  DM.registerActions({
    'hw-edit': () => editor.enter(),
    'hw-toggle': (el) => { const id = el.dataset.id; if (!meta(id) || editor.isEditing()) return; const s = editor.saved; setSaved(isHidden(s, id) ? show(s, id) : hide(s, id)); },
    'hw-edit-from-settings': () => { window.location.hash = '#/home'; setTimeout(() => editor.enter(), 450); },
    'hw-starter': async (el) => {
      const st = STARTERS.find((x) => x.id === el.dataset.id); const l = st && starterLayout(st.id); if (!l) return;
      const yes = await confirmDialog({ title: `Use “${st.name}”?`, message: 'This replaces your Home layout. You can still move, resize and hide widgets afterwards, or reset to the default.', okLabel: 'Use this layout' }); if (!yes) return;
      setSaved(l); UI.toast(`Home set to ${st.name}`);
    },
    'hw-reset-saved': async () => {
      const yes = await confirmDialog({ title: 'Reset your dashboard layout?', message: 'Widgets go back to their default order, sizes and visibility. Your theme isn’t changed.', okLabel: 'Reset layout' }); if (!yes) return;
      setSaved(defaultLayout()); UI.toast('Dashboard reset');
    },
    'look-reset-all': async () => {
      const yes = await confirmDialog({ title: 'Reset all customisation?', message: 'Theme, accent colour, background, and the layout of Home and every page go back to the Hivora defaults.', okLabel: 'Reset everything' }); if (!yes) return;
      resetLookNow(DM); editor.setSaved(defaultLayout()); const p = { ...readP(DM) }; delete p.layout; delete p.pages; Store.setSettings({ personalisation: p });
      window.dispatchEvent(new CustomEvent('daymate:pages-reset')); renderNew(); refreshSettings(); UI.toast('Back to the defaults');
    },
  });
  window.addEventListener('daymate:prefs', (e) => {                       // the old Home switches (Weather page, etc.) keep working
    const k = e.detail && e.detail.key; const w = WIDGETS.find((x) => x.legacy === k); if (!w) return;
    const v = !!getPref(k); if (v === !isHidden(current(), w.id)) return;
    if (editor.isEditing()) editor.setDraft(v ? show(editor.current(), w.id) : hide(editor.current(), w.id)); else editor.setSaved(v ? show(editor.saved, w.id) : hide(editor.saved, w.id));
    renderNew();
  });

  let lastSig = JSON.stringify(readP(DM).layout || null);
  Store.subscribe(() => { const sig = JSON.stringify(readP(DM).layout || null); if (sig !== lastSig) { lastSig = sig; if (!editor.isEditing()) { editor.load(); editor.apply(); } } });
  DM.onRender(renderNew);

  /* ---- 0.65.0: Medium = compact. Lists show their first few items and a "+ N more" button that opens the rest in place. ---- */
  const CAPS = { today: ['.td-list > li', 3], tasks: ['#taskList > .task', 3], upcoming: ['#upcomingList .up', 3] };
  const opened = new Set();
  let capQueued = false;
  function capLists() {
    capQueued = false;
    Object.keys(CAPS).forEach((id) => {
      const wrap = host.querySelector(`.hw-item[data-wid="${id}"]`); if (!wrap) return;
      const [sel, n] = CAPS[id]; const items = [...wrap.querySelectorAll(sel)];
      const on = wrap.dataset.size === 'm' && !wrap.classList.contains('is-tall') && !opened.has(id) && items.length > n + 1;   // never hide just one
      items.forEach((el, i) => el.classList.toggle('hw-cut', on && i >= n));
      let more = wrap.querySelector(':scope .hw-more');
      if (!on) { if (more) more.remove(); return; }
      const label = `+ ${plural(items.length - n, 'more', 'more')}`;
      if (!more) { more = document.createElement('button'); more.type = 'button'; more.className = 'link-btn hw-more'; more.dataset.action = 'hw-more'; more.dataset.id = id; }
      if (more.textContent !== label) more.textContent = label;
      const last = items[n - 1]; const list = last.closest('ul,ol,#taskList,#upcomingList') || last.parentNode;
      const anchor = id === 'upcoming' ? wrap.querySelector('#upcomingList') : list;
      if (anchor.nextElementSibling !== more) anchor.after(more);
    });
  }
  const queueCaps = () => { if (!capQueued) { capQueued = true; requestAnimationFrame(capLists); } };
  new MutationObserver((recs) => { if (recs.some((r) => r.type === 'attributes' || ![...r.addedNodes, ...r.removedNodes].every((x) => x.classList && x.classList.contains('hw-more')))) queueCaps(); })
    .observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-size'] });
  DM.registerActions({ 'hw-more': (el) => { opened.add(el.dataset.id); capLists(); } });
  window.addEventListener('daymate:widgets', () => { opened.clear(); queueCaps(); });
  editor.load(); editor.apply(); renderNew(); capLists(); started = true;
}

/** Settings › Personalisation: which widgets show, and layout actions. */
export function widgetsSettingsHtml(DM) {
  const { esc, icon } = DM.helpers; const l = current(); const sw = (w) => { const on = !isHidden(l, w.id);
    return `<button type="button" class="row sp-switch" role="switch" aria-checked="${on}" data-action="hw-toggle" data-id="${w.id}"><span class="row__icon">${icon(w.icon || 'sliders')}</span><span class="row__text"><strong>${esc(w.title)}</strong><small>${esc(w.desc)}</small></span><span class="sw${on ? ' is-on' : ''}" aria-hidden="true"></span></button>`; };
  const list = WIDGETS.filter((w) => !started || document.querySelector(`#homeWidgets [data-wid="${w.id}"]`));
  return `<h3 class="group-title">Dashboard widgets</h3><div class="rows">${list.map(sw).join('')}</div>
    <p class="field__hint">Choose what appears on Home. Only widgets that show your real data are listed.</p>
    <h3 class="group-title">Starter layouts</h3>
    <ul class="starters">${STARTERS.map((st) => `<li><button type="button" class="starter" data-action="hw-starter" data-id="${st.id}"><span class="starter__mini" aria-hidden="true">${st.order.slice(0, 5).map((id) => `<i class="${['shopping', 'household', 'weather'].includes(id) && st.sizes[id] === 'm' ? 'is-half' : ''}">${icon((meta(id) || {}).icon || 'grid')}</i>`).join('')}</span><span class="starter__txt"><strong>${esc(st.name)}</strong><small>${esc(st.desc)}</small></span></button></li>`).join('')}</ul>
    <p class="field__hint">A starting point you can still change. It replaces your current Home layout.</p>
    <h3 class="group-title">Widget layout</h3>
    <div class="rows"><button type="button" class="row" data-action="hw-edit-from-settings"><span class="row__icon">${icon('sliders')}</span><span class="row__text"><strong>Edit dashboard</strong><small>Resize, move, hide and add widgets. Tip: press and hold any widget on Home</small></span>${icon('chevron', 'row__chev')}</button>
    <button type="button" class="row" data-action="hw-reset-saved"${isDefaultLayout(l) ? ' disabled' : ''}><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>Reset layout</strong><small>${isDefaultLayout(l) ? 'Already the default layout' : 'Back to the default order and sizes'}</small></span></button></div>`;
}
