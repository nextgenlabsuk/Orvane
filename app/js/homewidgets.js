/* ==========================================================================
   Orvane — Home dashboard layout (Android-style widget grid, edit mode, widget library, new widgets)
   The Home sections that already exist are wrapped (not rebuilt) in a container so they can be reordered, hidden, restored and
   resized; four more widgets (Household, Wellbeing, Daily routines, Notes) show real data from existing collections.
   The layout is saved in Store.state.settings.personalisation.layout, so it syncs with the account like the other settings.

   Grid: the widgets sit on a 1, 2 or 4 column grid (colsFor, from the width the dashboard really has). Small = 1 column,
   Medium = 2, Large = full width, Tall = 2 rows. Placement is CSS grid's normal flow, so nothing can overlap.
   Editing (no permanent button):
     • press and hold a widget (~500ms, touch or mouse) → edit mode, that widget selected, its menu open
       (Resize · Move · Hide · Widget settings · Done). Moving the finger, scrolling or lifting early cancels it; the hold
       never "clicks" what was under the finger.
     • keyboard: Shift+F10 or the Menu key on anything inside a widget, or the "Customise dashboard" button that appears
       when tabbed to, or Settings › Personalisation › Edit dashboard.
     • in edit mode: tap a widget to select it; drag it (mouse: just drag; touch: hold then drag, or use its grip) to move;
       drag the right-edge handle to change the width and the bottom handle to make it tall; arrow keys do the same.
   Nothing is saved until Save / Done; Cancel throws the draft away.
   ========================================================================== */
import { WIDGETS, SIZE_LABEL, meta, normaliseLayout, defaultLayout, sizeOf as sizeIn, visibleIds, hiddenIds, isHidden, move, moveTo, hide, show, setSize, nextSize, stepSize, isDefaultLayout,
  isTall as tallIn, setTall, colsFor, spanOf, dimsLabel, fitSize } from './widgets-logic.js';
import { getPref, setPref } from './prefs.js';
import { readP, writeP, resetLookNow } from './look.js';
import { routinesApi } from './routines.js';
import { overview, sortChores, choreStatus, whenLabel, dateInfo } from './household-logic.js';
import { MOODS, DEFAULT_GOALS, today as wbToday, habits as wbHabits, fmtSleep } from './wellbeing-logic.js';

let saved = defaultLayout(); let draft = null; let started = false;
const current = () => draft || saved;
/** The size chosen for a widget (read by the widgets that show more or less). 'l' = how they always looked. */
export const sizeOf = (id) => sizeIn(current(), id);
/** Whether a widget is two rows high (list widgets show more). */
export const isTall = (id) => tallIn(current(), id);

const HOLD_MS = 500;            // press-and-hold to start editing
const PICK_MS = 300;            // in edit mode, hold this long on touch to pick a widget up
const SLOP = 10;                // px a finger may wander before a hold counts as a scroll
/** "Widget settings": where each widget's own settings live (only widgets that have some). */
const SETTINGS = {
  weather: { label: 'Weather location', hash: '#/more/weather' },
  schedule: { label: 'Open the planner', hash: '#/planner' },
  shopping: { label: 'Shopping list', action: 'open-shopping' },
  wellbeing: { label: 'Wellbeing targets', action: 'wb-targets' },
  routines: { label: 'Manage routines', hash: '#/wellbeing/routines' },
  household: { label: 'Open Household', hash: '#/household' },
  notes: { label: 'Open Household', hash: '#/household' },
};

export function initHomeWidgets(DM) {
  const { Store, UI, Modal, confirmDialog } = DM;
  const { $, esc, icon, plural, todayStr } = DM.helpers;
  const home = $('#view-home'); const col = home && home.querySelector('.home-grid .col');
  if (!home || !col) return;
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  // Keyboard way in. It is invisible until it gets focus, so Home looks exactly as clean as before.
  const tools = document.createElement('div'); tools.className = 'hw-tools';
  tools.innerHTML = `<button type="button" class="chip-btn" data-action="hw-edit" aria-describedby="hwTip">${icon('sliders')}Customise dashboard</button><span class="sr-only" id="hwTip">Or press and hold any widget</span>`;
  col.insertBefore(tools, first); col.insertBefore(host, first);
  const wraps = {};
  avail.forEach((w) => {
    const wrap = document.createElement('div'); wrap.className = 'hw-item'; wrap.dataset.wid = w.id;
    wrap.appendChild(els[w.id]);
    const ed = document.createElement('div'); ed.className = 'hw-edit'; ed.hidden = true;
    ed.innerHTML = `<button type="button" class="hw-sel" data-action="hw-select" aria-describedby="hwHelp"></button>
      <span class="hw-dims" aria-hidden="true"></span>
      <button type="button" class="hw-grip" data-action="hw-grip" aria-label="Move ${esc(w.title)}: drag, or use the arrow keys">${icon('grid')}</button>
      ${w.sizes && w.sizes.length > 1 ? `<button type="button" class="hw-rs hw-rs--x" data-action="hw-rs-x" aria-label="Width of ${esc(w.title)}"><i aria-hidden="true"></i></button>` : ''}
      ${w.tall ? `<button type="button" class="hw-rs hw-rs--y" data-action="hw-rs-y" aria-label="Height of ${esc(w.title)}"><i aria-hidden="true"></i></button>` : ''}`;
    wrap.insertBefore(ed, els[w.id]); wraps[w.id] = wrap; host.appendChild(wrap);          // first child, like the old control bar, so the widget's own CSS (e.g. :first-child margins) is unchanged
  });
  const metaOf = (id) => avail.find((w) => w.id === id) || meta(id);
  const visible = () => visibleIds(current()).filter((x) => wraps[x]);

  /* ---- the contextual menu (one, shared; positioned next to the selected widget) ---- */
  const menu = document.createElement('div'); menu.className = 'hw-menu'; menu.id = 'hwMenu'; menu.hidden = true;
  menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-modal', 'false'); menu.setAttribute('aria-labelledby', 'hwMenuTitle');
  document.body.appendChild(menu);

  /* ---- keep Settings' old Home switches and the layout in step ---- */
  const loadSaved = () => {
    const raw = readP(DM).layout; let l = normaliseLayout(raw);
    if (!raw) WIDGETS.filter((w) => w.legacy && getPref(w.legacy) === false).forEach((w) => { l = hide(l, w.id); });   // existing users who had switched one off keep it off
    saved = l;
  };
  const persist = (l) => {
    const p = { ...readP(DM) };
    if (isDefaultLayout(l)) delete p.layout; else { p.layout = { order: l.order, hidden: l.hidden, sizes: l.sizes }; if (l.tall && l.tall.length) p.layout.tall = l.tall; }
    Store.setSettings({ personalisation: p });
    WIDGETS.filter((w) => w.legacy).forEach((w) => { const v = !isHidden(l, w.id); if (getPref(w.legacy) !== v) setPref(w.legacy, v); });
  };

  /* ---- paint the layout ---- */
  const live = $('#hwLive');
  let cols = 1; let selected = null; let view = 'main';
  const measureCols = () => { const w = host.clientWidth || col.clientWidth || 0; return colsFor(w); };
  const rectsOf = () => { const r = {}; Object.keys(wraps).forEach((id) => { if (!wraps[id].hidden) r[id] = wraps[id].getBoundingClientRect(); }); return r; };
  /** Slide widgets from where they were to where they are now (FLIP). */
  function slide(before, skip) {
    if (!before || reduceMotion()) return;
    Object.keys(before).forEach((id) => {
      const w = wraps[id]; if (w.hidden || id === skip) return; const a = before[id], b = w.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top; if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      w.style.transition = 'none'; w.style.transform = `translate(${dx}px, ${dy}px)`; w.getBoundingClientRect();
      w.style.transition = ''; w.style.transform = '';
    });
  }
  function apply(animate) {
    const before = animate ? rectsOf() : null;
    const l = current(); const editing = !!draft; cols = measureCols();
    host.style.setProperty('--hw-cols', String(cols)); host.dataset.cols = String(cols);
    const order = l.order.filter((id) => wraps[id]);
    order.forEach((id) => { if (host.lastElementChild !== wraps[id]) host.appendChild(wraps[id]); });
    const vis = visible();
    order.forEach((id) => {
      const w = wraps[id]; const hid = isHidden(l, id); w.hidden = hid; const sz = sizeIn(l, id); w.dataset.size = sz;
      const sp = spanOf(l, id, cols); w.style.gridColumn = sp.w >= cols ? '1 / -1' : `span ${sp.w}`; w.style.gridRow = sp.h > 1 ? `span ${sp.h}` : '';
      w.classList.toggle('is-tall', sp.h > 1); w.classList.toggle('is-narrow', sp.w < cols);
      const ed = w.querySelector(':scope > .hw-edit'); ed.hidden = !editing || hid; els[id].inert = editing;
      const isSel = editing && selected === id; w.classList.toggle('is-selected', isSel);
      if (editing && !hid) {
        const t = metaOf(id).title; const i = vis.indexOf(id); const dims = dimsLabel(l, id, cols);
        ed.querySelector('.hw-dims').textContent = `${SIZE_LABEL[sz]}${sp.h > 1 ? ' · Tall' : ''} · ${dims}`;
        ed.querySelector('.hw-sel').setAttribute('aria-label', `${t}, ${SIZE_LABEL[sz]}${sp.h > 1 ? ', tall' : ''}, ${i + 1} of ${vis.length}. Press to edit. Arrow keys move it.`);
        ed.querySelector('.hw-sel').setAttribute('aria-expanded', String(isSel && !menu.hidden));
        const rx = ed.querySelector('.hw-rs--x'); if (rx) rx.setAttribute('aria-label', `Width of ${t}: ${SIZE_LABEL[sz]}. Drag sideways, or use the left and right arrow keys`);
        const ry = ed.querySelector('.hw-rs--y'); if (ry) ry.setAttribute('aria-label', `Height of ${t}: ${sp.h > 1 ? 'tall' : 'normal'}. Drag down or up, or use the up and down arrow keys`);
      }
    });
    host.classList.toggle('is-editing', editing);
    host.classList.toggle('has-selection', editing && !!selected);
    window.dispatchEvent(new CustomEvent('daymate:widgets'));
    slide(before, drag && drag.id);
    if (!menu.hidden) placeMenu();
  }
  const announce = (msg) => { if (live) { live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); } };
  const posText = (id) => { const vis = visible(); return `${metaOf(id).title} is now ${vis.indexOf(id) + 1} of ${vis.length}`; };
  const sizeText = (id) => { const l = current(); return `${metaOf(id).title}: ${SIZE_LABEL[sizeIn(l, id)]}${tallIn(l, id) ? ', tall' : ''}, ${dimsLabel(l, id, cols).replace(' × ', ' by ')}`; };
  const rerenderContent = () => { renderNew(); try { DM.views.renderAll(); } catch (_) { /* ignore */ } };

  /* ---- menu ---- */
  function drawMenu() {
    const id = selected; if (!id) return; const w = metaOf(id); const l = current(); const sz = sizeIn(l, id); const st = SETTINGS[id];
    const vis = visible(); const i = vis.indexOf(id); const tall = tallIn(l, id);
    const head = `<div class="hw-menu__head"><span class="hw-menu__icon">${icon(w.icon)}</span><span><strong id="hwMenuTitle">${esc(w.title)}</strong><small>${SIZE_LABEL[sz]}${tall ? ' · Tall' : ''} · ${dimsLabel(l, id, cols)}</small></span></div>`;
    let body;
    if (view === 'resize') {
      body = `<div class="hw-menu__seg" role="group" aria-label="Size">${['s', 'm', 'l'].map((s) => { const okS = w.sizes && w.sizes.includes(s);
        return `<button type="button" class="hw-seg${s === sz ? ' is-on' : ''}" data-action="hw-setsize" data-size="${s}" aria-pressed="${s === sz}"${okS ? '' : ' disabled'}>${SIZE_LABEL[s]}<small>${okS ? `${Math.min(s === 'l' ? cols : s === 'm' ? 2 : 1, cols)} wide` : 'Not for this widget'}</small></button>`; }).join('')}</div>
        ${w.tall ? `<button type="button" class="hw-mi sp-switch" role="switch" aria-checked="${tall}" data-action="hw-tall">${icon('list')}<span>Tall (2 rows)</span><span class="sw${tall ? ' is-on' : ''}" aria-hidden="true"></span></button>` : ''}
        <p class="hw-menu__hint">Or drag the handles on the widget’s edges.</p>
        <button type="button" class="hw-mi hw-mi--back" data-action="hw-menu-back">${icon('chevron')}<span>Back</span></button>`;
    } else if (view === 'move') {
      body = `<p class="hw-menu__hint">Drag the widget to a new place, or:</p>
        <div class="hw-menu__row"><button type="button" class="hw-mi" data-action="hw-up"${i <= 0 ? ' disabled' : ''}><svg class="icon hw-up" aria-hidden="true"><use href="#i-chevron"/></svg><span>Earlier</span></button>
        <button type="button" class="hw-mi" data-action="hw-down"${i >= vis.length - 1 ? ' disabled' : ''}><svg class="icon hw-down" aria-hidden="true"><use href="#i-chevron"/></svg><span>Later</span></button></div>
        <p class="hw-menu__hint" aria-live="polite">${i + 1} of ${vis.length}</p>
        <button type="button" class="hw-mi hw-mi--back" data-action="hw-menu-back">${icon('chevron')}<span>Back</span></button>`;
    } else {
      body = `<button type="button" class="hw-mi" data-action="hw-menu-resize">${icon('grid')}<span>Resize</span></button>
        <button type="button" class="hw-mi" data-action="hw-menu-move">${icon('repeat')}<span>Move</span></button>
        <button type="button" class="hw-mi" data-action="hw-hide">${icon('x')}<span>Hide</span></button>
        ${st ? `<button type="button" class="hw-mi" data-action="hw-widget-settings">${icon('sliders')}<span>Widget settings<small>${esc(st.label)}</small></span></button>` : ''}
        <button type="button" class="hw-mi hw-mi--done" data-action="hw-save">${icon('check')}<span>Done</span></button>`;
    }
    menu.innerHTML = head + `<div class="hw-menu__body" data-view="${view}">${body}</div>`;
    menu.dataset.view = view;
  }
  function placeMenu() {
    if (menu.hidden || !selected || !wraps[selected]) return;
    const r = wraps[selected].getBoundingClientRect(); const vw = window.innerWidth, vh = window.innerHeight;
    const barTop = bar && !bar.hidden ? bar.getBoundingClientRect().top : vh; const topMin = 8;
    const mw = Math.min(300, vw - 24); menu.style.width = `${mw}px`; const mh = menu.offsetHeight;
    let left = Math.min(Math.max(12, r.left + 8), vw - mw - 12);
    const below = r.bottom + 8, above = r.top - 8 - mh, maxTop = Math.max(topMin, barTop - 8 - mh);
    let top = below <= maxTop ? below : above >= topMin ? above : maxTop;                  // below the widget, else above it, else as low as fits
    top = Math.min(Math.max(top, topMin), maxTop);                                         // never off screen, even if the widget is scrolled away
    menu.style.left = `${Math.round(left)}px`; menu.style.top = `${Math.round(top)}px`;
  }
  let menuRaf = 0; const onScroll = () => { if (menu.hidden || menuRaf) return; menuRaf = requestAnimationFrame(() => { menuRaf = 0; placeMenu(); }); };
  window.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('resize', onScroll);
  function openMenu(id, v = 'main', focus = true) {
    selected = id; view = v; drawMenu(); menu.hidden = false; apply(); placeMenu();
    if (focus) { const b = menu.querySelector('.hw-menu__body button:not([disabled])'); if (b) b.focus({ preventScroll: true }); }
  }
  function closeMenu(refocus) {
    if (menu.hidden) return; menu.hidden = true; const id = selected; apply();
    if (refocus && id && wraps[id]) { const s = wraps[id].querySelector('.hw-sel'); if (s) s.focus({ preventScroll: true }); }
  }
  const redraw = () => { if (!menu.hidden) { const f = document.activeElement && menu.contains(document.activeElement) ? document.activeElement.dataset.action + '|' + (document.activeElement.dataset.size || '') : ''; drawMenu(); placeMenu();
    if (f) { const [a, s] = f.split('|'); const b = menu.querySelector(`[data-action="${a}"]${s ? `[data-size="${s}"]` : ''}`); if (b && !b.disabled) b.focus({ preventScroll: true }); else { const x = menu.querySelector('.hw-menu__body button:not([disabled])'); if (x) x.focus({ preventScroll: true }); } } } };

  /* ---- edit mode ---- */
  const bar = $('#hwBar');
  function enter(id) {
    if (DM.route !== 'home') return;
    if (!draft) {
      draft = normaliseLayout(JSON.parse(JSON.stringify(saved)));
      bar.hidden = false; document.body.classList.add('is-editing-home'); host.classList.remove('is-previewing');
      const pv = $('#hwPreview'); if (pv) { pv.setAttribute('aria-pressed', 'false'); pv.textContent = 'Preview'; }
      announce('Editing your dashboard. Tap a widget to resize, move or hide it.');
    }
    if (id && wraps[id] && !isHidden(draft, id)) openMenu(id);
    else { selected = null; apply(); const s = host.querySelector('.hw-item:not([hidden]) .hw-sel'); if (s) s.focus({ preventScroll: true }); }
  }
  function leave(message) {
    endDrag(true); endResize();
    draft = null; selected = null; menu.hidden = true; bar.hidden = true; document.body.classList.remove('is-editing-home'); host.classList.remove('is-previewing'); apply();
    if (Modal && !$('#m-widgets').hidden) Modal.close('m-widgets');
    if (message) UI.toast(message);
  }
  const refocus = (id, action) => {
    const inMenu = menu.querySelector(`[data-action="${action}"]`); if (inMenu && !inMenu.disabled && !menu.hidden) { inMenu.focus({ preventScroll: true }); return; }
    const b = wraps[id] && wraps[id].querySelector(`[data-action="${action}"]`); if (b && !b.disabled) b.focus({ preventScroll: true }); else if (wraps[id]) { const g = wraps[id].querySelector('.hw-sel'); if (g) g.focus({ preventScroll: true }); }
  };
  const edit = (fn, id, action, sizeChange) => {
    draft = fn(draft); apply(true); if (sizeChange) rerenderContent(); redraw();
    if (id) { refocus(id, action); announce(sizeChange ? sizeText(id) : posText(id)); }
  };

  /* ---- press and hold (normal mode) ---- */
  let hold = null; let swallowClickUntil = 0;
  const FIELD = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
  const clearHold = () => { if (!hold) return; clearTimeout(hold.t); if (hold.item) hold.item.classList.remove('is-pressing'); host.classList.remove('is-pressing'); hold = null; };
  function fireHold() {
    if (!hold) return; const { id } = hold; hold.fired = true; hold.item.classList.remove('is-pressing');
    swallowClickUntil = Date.now() + 1500;
    try { const s = window.getSelection && window.getSelection(); if (s && s.removeAllRanges) s.removeAllRanges(); } catch (_) { /* ignore */ }
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) { /* ignore */ }
    if (document.activeElement && host.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
    enter(id);
  }
  host.addEventListener('pointerdown', (e) => {
    if (draft || hold || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const item = e.target.closest('.hw-item'); if (!item || item.hidden || !host.contains(item)) return;
    if (e.target.closest(FIELD) || home.classList.contains('is-first-run') || DM.route !== 'home') return;
    hold = { id: item.dataset.wid, item, x: e.clientX, y: e.clientY, pid: e.pointerId, type: e.pointerType, fired: false, t: setTimeout(fireHold, HOLD_MS) };
    item.classList.add('is-pressing'); host.classList.add('is-pressing');
  });
  document.addEventListener('pointermove', (e) => {
    if (!hold || e.pointerId !== hold.pid) return;
    const far = Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > SLOP;
    if (!hold.fired) { if (far) clearHold(); return; }
    if (far && draft && !drag) { const { id } = hold; clearHold(); startDrag(id, e); }      // keep holding and drag: like a launcher, the widget lifts and moves
  }, { passive: true });
  const holdEnd = (e) => { if (hold && e.pointerId === hold.pid) { if (hold.fired) swallowClickUntil = Date.now() + 400; clearHold(); } };
  document.addEventListener('pointerup', holdEnd); document.addEventListener('pointercancel', holdEnd);
  window.addEventListener('scroll', () => { if (hold && !hold.fired) clearHold(); }, { passive: true, capture: true });
  // the hold must not also "tap" the button or link under the finger
  document.addEventListener('click', (e) => { if (Date.now() < swallowClickUntil && host.contains(e.target)) { e.preventDefault(); e.stopPropagation(); swallowClickUntil = 0; } }, true);
  // no browser menu / link preview while holding (Android Chrome fires contextmenu on a long touch: treat it as the hold)
  host.addEventListener('contextmenu', (e) => {
    if (hold && !hold.fired && hold.type !== 'mouse') { e.preventDefault(); clearTimeout(hold.t); fireHold(); return; }
    if (hold || draft) e.preventDefault();
  });
  // a held finger should not scroll the page once the widget has lifted
  document.addEventListener('touchmove', (e) => { if ((hold && hold.fired) || drag || resize || (pick && pick.armed)) { if (e.cancelable) e.preventDefault(); } }, { passive: false });
  // keyboard: Shift+F10 / Menu key on anything in a widget opens its editor
  host.addEventListener('keydown', (e) => {
    if (draft || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return;
    const item = e.target.closest('.hw-item'); if (!item) return; e.preventDefault(); enter(item.dataset.wid);
  });

  /* ---- drag and drop (edit mode) ---- */
  let drag = null; let pick = null;
  function startDrag(id, e) {
    if (!draft || !wraps[id] || isHidden(draft, id)) return;
    if (pick) { clearTimeout(pick.t); pick = null; }
    selected = id; menu.hidden = true;
    const wrap = wraps[id]; const r = wrap.getBoundingClientRect();
    const ghost = wrap.cloneNode(true); ghost.removeAttribute('data-wid'); ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id')); ghost.querySelectorAll('[data-action]').forEach((n) => n.removeAttribute('data-action'));
    ghost.className = 'hw-item hw-ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
    const k = Math.min(1, 320 / r.width); ghost.style.width = `${r.width}px`; ghost.style.height = `${r.height}px`;
    document.body.appendChild(ghost);
    drag = { id, wrap, ghost, dx: e.clientX - r.left, dy: e.clientY - r.top, k, x: e.clientX, y: e.clientY, raf: 0, last: '', until: 0, pid: e.pointerId };
    wrap.classList.add('is-dragging'); document.body.classList.add('is-dragging-widget'); moveGhost(); apply();
    document.addEventListener('pointermove', dragMove, { passive: false }); document.addEventListener('pointerup', dragEnd); document.addEventListener('pointercancel', dragEnd);
    drag.raf = requestAnimationFrame(scrollLoop);
    announce(`Moving ${metaOf(id).title}. Release to drop it.`);
  }
  function moveGhost() { const { ghost, x, y, dx, dy, k } = drag; ghost.style.transform = `translate(${Math.round(x - dx * k)}px, ${Math.round(y - dy * k)}px) scale(${k * 1.03})`; }
  function dragMove(e) { if (!drag || (drag.pid != null && e.pointerId !== drag.pid)) return; e.preventDefault(); drag.x = e.clientX; drag.y = e.clientY; moveGhost(); place(); }
  /** Work out where the dragged widget should go from the widget under the pointer. */
  function place() {
    if (!drag || Date.now() < drag.until) return;
    const { id } = drag; const hr = host.getBoundingClientRect(); const x = Math.min(Math.max(drag.x, hr.left + 2), hr.right - 2); const { y } = drag;   // a finger just past the edge still counts
    const vis = visible(); const others = vis.filter((v) => v !== id);
    if (!others.length) return;
    let target = null; let after = false;
    for (const o of others) {
      const r = wraps[o].getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      target = o; const full = spanOf(current(), o, cols).w >= cols;
      after = full ? y > r.top + r.height / 2 : x > r.left + r.width / 2; break;
    }
    if (!target) {
      const self = wraps[id].getBoundingClientRect(); if (x >= self.left && x <= self.right && y >= self.top && y <= self.bottom) return;   // over its own spot: stay
      const firstR = wraps[others[0]].getBoundingClientRect(); const lastR = wraps[others[others.length - 1]].getBoundingClientRect();
      if (y < firstR.top) { target = others[0]; after = false; } else if (y > lastR.bottom) { target = others[others.length - 1]; after = true; } else return;
    }
    const without = vis.filter((v) => v !== id); let idx = without.indexOf(target) + (after ? 1 : 0);
    const key = `${target}|${after}`; if (key === drag.last && vis.indexOf(id) === idx) return;
    if (vis.indexOf(id) === idx) { drag.last = key; return; }
    drag.last = key; drag.until = Date.now() + 140;
    draft = moveTo(draft, id, idx); apply(true);
  }
  function endDrag(silent) {
    if (!drag) return; const { wrap, ghost, id } = drag; cancelAnimationFrame(drag.raf);
    document.removeEventListener('pointermove', dragMove); document.removeEventListener('pointerup', dragEnd); document.removeEventListener('pointercancel', dragEnd);
    drag = null; ghost.remove(); wrap.classList.remove('is-dragging'); document.body.classList.remove('is-dragging-widget');
    if (!silent && draft) { swallowClickUntil = Date.now() + 400; apply(); announce(posText(id)); openMenu(id, view === 'resize' ? 'main' : view, false); const g = wrap.querySelector('.hw-sel'); if (g) g.focus({ preventScroll: true }); }
  }
  function dragEnd() { endDrag(false); }
  const scrollLoop = () => { if (!drag) return; const h = window.innerHeight; const low = (bar && !bar.hidden ? bar.getBoundingClientRect().top : h - 110) - 50; const dy = drag.y < 90 ? -14 : drag.y > low ? 14 : 0; /* near the top, or near the edit bar: scroll */ if (dy) { window.scrollBy(0, dy); place(); } drag.raf = requestAnimationFrame(scrollLoop); };

  /* ---- resize handles (edit mode) ---- */
  let resize = null;
  function resizeMove(e) {
    if (!resize || e.pointerId !== resize.pid) return; e.preventDefault();
    const { id, axis } = resize; const moved = Math.hypot(e.clientX - resize.x0, e.clientY - resize.y0) > 6; if (moved) resize.moved = true;
    if (axis === 'x') {
      const left = wraps[id].getBoundingClientRect().left; const gap = parseFloat(getComputedStyle(host).columnGap) || 0;
      const unit = (host.clientWidth + gap) / cols; const want = Math.max(1, Math.min(cols, Math.round((e.clientX - left + gap) / unit)));
      const s = fitSize(draft, id, want, cols); if (s && s !== sizeIn(draft, id)) { draft = setSize(draft, id, s); apply(true); rerenderContent(); announce(sizeText(id)); }
    } else {
      const dy = e.clientY - resize.y0; const want = resize.tall0 ? dy > -60 : dy > 60;
      if (want !== tallIn(draft, id)) { draft = setTall(draft, id, want); apply(true); rerenderContent(); announce(sizeText(id)); }
    }
  }
  function endResize(e) {
    if (!resize) return; const r = resize; resize = null;
    document.removeEventListener('pointermove', resizeMove); document.removeEventListener('pointerup', endResize); document.removeEventListener('pointercancel', endResize);
    wraps[r.id].classList.remove('is-resizing');
    if (e && !r.moved && e.type === 'pointerup') {                     // a tap on a handle steps the size
      if (r.axis === 'x') { const s = nextSize(draft, r.id); if (s) edit((l) => setSize(l, r.id, s), r.id, 'hw-rs-x', true); }
      else edit((l) => setTall(l, r.id, !tallIn(l, r.id)), r.id, 'hw-rs-y', true);
    }
    if (e) swallowClickUntil = Date.now() + 400;
    redraw();
  }

  document.addEventListener('pointerdown', (e) => {
    if (!draft || drag || resize || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target; if (!t.closest) return;
    const rs = t.closest('.hw-rs'); const grip = t.closest('.hw-grip'); const sel = t.closest('.hw-sel');
    if (rs) {
      e.preventDefault(); const id = rs.closest('.hw-item').dataset.wid;
      resize = { id, axis: rs.classList.contains('hw-rs--x') ? 'x' : 'y', pid: e.pointerId, x0: e.clientX, y0: e.clientY, tall0: tallIn(draft, id), moved: false };
      wraps[id].classList.add('is-resizing'); try { rs.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
      document.addEventListener('pointermove', resizeMove, { passive: false }); document.addEventListener('pointerup', endResize); document.addEventListener('pointercancel', endResize);
      return;
    }
    if (grip) { e.preventDefault(); try { grip.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events: document listeners still work */ } startDrag(grip.closest('.hw-item').dataset.wid, e); return; }
    if (sel) {
      const id = sel.closest('.hw-item').dataset.wid;
      pick = { id, x: e.clientX, y: e.clientY, pid: e.pointerId, type: e.pointerType, armed: e.pointerType === 'mouse', t: 0 };
      if (e.pointerType !== 'mouse') pick.t = setTimeout(() => { if (pick) { pick.armed = true; wraps[id].classList.add('is-pressing'); try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) { /* ignore */ } } }, PICK_MS);
    }
  });
  document.addEventListener('pointermove', (e) => {
    if (!pick || e.pointerId !== pick.pid) return;
    const d = Math.hypot(e.clientX - pick.x, e.clientY - pick.y);
    if (!pick.armed) { if (d > SLOP) { clearTimeout(pick.t); pick = null; } return; }       // touch moved before the hold: it's a scroll
    if (d > 6) { const { id } = pick; wraps[id].classList.remove('is-pressing'); startDrag(id, e); }
  }, { passive: true });
  const pickEnd = (e) => { if (pick && e.pointerId === pick.pid) { clearTimeout(pick.t); if (wraps[pick.id]) wraps[pick.id].classList.remove('is-pressing'); pick = null; } };
  document.addEventListener('pointerup', pickEnd); document.addEventListener('pointercancel', pickEnd);

  /* ---- keyboard in edit mode ---- */
  document.addEventListener('keydown', (e) => {
    if (!draft) return;
    if (e.key === 'Escape' && !Modal.top()) {
      if (drag) { e.preventDefault(); endDrag(false); return; }
      if (!menu.hidden) { e.preventDefault(); if (view !== 'main') { view = 'main'; redraw(); } else closeMenu(true); return; }
      return;
    }
    const t = e.target; if (!t.closest) return; const item = t.closest('#homeWidgets .hw-item'); if (!item) return; const id = item.dataset.wid;
    const k = e.key;
    if (t.closest('.hw-rs--x') && (k === 'ArrowLeft' || k === 'ArrowRight')) { e.preventDefault(); const s = stepSize(draft, id, k === 'ArrowLeft' ? -1 : 1); if (s) edit((l) => setSize(l, id, s), id, 'hw-rs-x', true); return; }
    if (t.closest('.hw-rs--y') && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); edit((l) => setTall(l, id, k === 'ArrowDown'), id, 'hw-rs-y', true); return; }
    if ((t.closest('.hw-sel') || t.closest('.hw-grip')) && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
      e.preventDefault(); const back = k === 'ArrowUp' || k === 'ArrowLeft'; edit((l) => move(l, id, back ? -1 : 1), id, t.closest('.hw-grip') ? 'hw-grip' : 'hw-select');
    }
  });
  // tapping empty space in edit mode closes the menu
  document.addEventListener('click', (e) => {
    if (!draft || menu.hidden) return; const t = e.target;
    if (menu.contains(t) || (t.closest && (t.closest('.hw-edit') || t.closest('#hwBar') || t.closest('.modal')))) return;
    closeMenu(false);
  }, true);                                                            // capture: decide before an action redraws the menu
  new ResizeObserver(() => { const c = measureCols(); if (c !== cols) { apply(); redraw(); } }).observe(host);

  /* ---- widget library ---- */
  const libBody = $('#hwLibBody');
  function drawLibrary() {
    const l = current(); const hid = hiddenIds(l).filter((id) => wraps[id]); const vis = visibleIds(l).filter((id) => wraps[id]);
    const row = (id, on) => { const w = metaOf(id); return `<li class="hwlib"><span class="row__icon">${icon(w.icon)}</span><span class="row__text"><strong>${esc(w.title)}</strong><small>${esc(w.desc)}</small></span>
      <button type="button" class="btn ${on ? 'btn--ghost' : 'btn--primary'} btn--sm" data-action="${on ? 'hw-lib-hide' : 'hw-lib-add'}" data-id="${id}" aria-label="${on ? 'Hide' : 'Add'} ${esc(w.title)}">${on ? 'Hide' : 'Add'}</button></li>`; };
    libBody.innerHTML = `${hid.length ? `<h3 class="group-title">Available to add</h3><ul class="hwlibs">${hid.map((id) => row(id, false)).join('')}</ul>` : '<p class="wb-muted">Everything available is already on your dashboard.</p>'}
      ${vis.length ? `<h3 class="group-title">On your dashboard</h3><ul class="hwlibs">${vis.map((id) => row(id, true)).join('')}</ul>` : ''}
      <p class="field__hint">Only widgets that show your real Orvane data are listed.</p>`;
  }

  /* ---- the new widgets ---- */
  const dayStr = () => todayStr();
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
  const renderNew = () => { renderHousehold(); renderWellbeing(); renderRoutines(); renderNotes(); };

  /* ---- actions ---- */
  const wid = (el) => (el.closest('[data-wid]') || {}).dataset?.wid;
  const save = () => { const l = draft; leave(); saved = normaliseLayout(l); persist(saved); apply(); renderNew(); UI.toast('Dashboard saved'); };
  DM.registerActions({
    'hw-edit': () => enter(),
    'hw-select': (el) => { const id = wid(el); if (!id || !draft) return; if (selected === id && !menu.hidden) closeMenu(true); else openMenu(id); },
    'hw-grip': () => { /* pointer drag and arrow keys are handled above; a plain tap does nothing */ },
    'hw-rs-x': () => { /* handled by the pointer and keyboard code */ },
    'hw-rs-y': () => { /* handled by the pointer and keyboard code */ },
    'hw-menu-resize': () => { view = 'resize'; drawMenu(); placeMenu(); const b = menu.querySelector('.hw-seg.is-on') || menu.querySelector('.hw-menu__body button:not([disabled])'); if (b) b.focus({ preventScroll: true }); },
    'hw-menu-move': () => { view = 'move'; drawMenu(); placeMenu(); const b = menu.querySelector('.hw-menu__body button:not([disabled])'); if (b) b.focus({ preventScroll: true }); announce('Drag the widget, or use Earlier and Later.'); },
    'hw-menu-back': () => { view = 'main'; drawMenu(); placeMenu(); const b = menu.querySelector('.hw-menu__body button'); if (b) b.focus({ preventScroll: true }); },
    'hw-up': (el) => { const id = wid(el) || selected; if (id) edit((l) => move(l, id, -1), id, 'hw-up'); },
    'hw-down': (el) => { const id = wid(el) || selected; if (id) edit((l) => move(l, id, 1), id, 'hw-down'); },
    'hw-size': (el) => { const id = wid(el) || selected; const s = id && nextSize(draft, id); if (s) edit((l) => setSize(l, id, s), id, 'hw-size', true); },
    'hw-setsize': (el) => { const id = selected; const s = el.dataset.size; if (id && s && s !== sizeIn(draft, id)) edit((l) => setSize(l, id, s), id, 'hw-setsize', true); },
    'hw-tall': () => { const id = selected; if (id) edit((l) => setTall(l, id, !tallIn(l, id)), id, 'hw-tall', true); },
    'hw-hide': (el) => {
      const id = wid(el) || selected; if (!id) return; menu.hidden = true; selected = null; edit((l) => hide(l, id)); announce(`${metaOf(id).title} hidden. Add it back from Add widgets.`);
      const g = host.querySelector('.hw-item:not([hidden]) .hw-sel'); if (g) g.focus({ preventScroll: true });
    },
    'hw-widget-settings': () => {
      const id = selected; const st = id && SETTINGS[id]; if (!st) return;
      save();                                                         // keep what was changed, then open the widget's own settings
      if (st.hash) window.location.hash = st.hash; else if (st.action) { const b = document.createElement('button'); b.dataset.action = st.action; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); }
    },
    'hw-library': () => { closeMenu(false); drawLibrary(); Modal.open('m-widgets'); },
    'hw-lib-add': (el) => { draft = show(draft, el.dataset.id); apply(); renderNew(); drawLibrary(); announce(`${metaOf(el.dataset.id).title} added`); },
    'hw-lib-hide': (el) => { draft = hide(draft, el.dataset.id); if (selected === el.dataset.id) { selected = null; menu.hidden = true; } apply(); drawLibrary(); announce(`${metaOf(el.dataset.id).title} hidden`); },
    'hw-preview': (el) => { const on = !host.classList.contains('is-previewing'); if (on) closeMenu(false); host.classList.toggle('is-previewing', on); el.setAttribute('aria-pressed', String(on)); el.textContent = on ? 'Keep editing' : 'Preview'; announce(on ? 'Preview. This is how your dashboard will look.' : 'Editing again'); },
    'hw-reset-draft': () => { draft = defaultLayout(); apply(true); renderNew(); redraw(); announce('Default layout restored. Save to keep it.'); UI.toast('Default layout restored. Tap Save to keep it.'); },
    'hw-cancel': () => leave('Changes discarded'),
    'hw-save': save,
    'hw-toggle': (el) => { const id = el.dataset.id; if (!meta(id) || draft) return; saved = isHidden(saved, id) ? show(saved, id) : hide(saved, id); persist(saved); apply(); renderNew(); refreshSettings(); },
    'hw-edit-from-settings': () => { window.location.hash = '#/home'; setTimeout(() => enter(), 450); },
    'hw-reset-saved': async () => {
      const yes = await confirmDialog({ title: 'Reset your dashboard layout?', message: 'Widgets go back to their default order, sizes and visibility. Your theme isn’t changed.', okLabel: 'Reset layout' }); if (!yes) return;
      saved = defaultLayout(); persist(saved); apply(); renderNew(); refreshSettings(); UI.toast('Dashboard reset');
    },
    'look-reset-all': async () => {
      const yes = await confirmDialog({ title: 'Reset all customisation?', message: 'Theme, accent colour, background and dashboard layout go back to the Orvane defaults.', okLabel: 'Reset everything' }); if (!yes) return;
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
    <div class="rows"><button type="button" class="row" data-action="hw-edit-from-settings"><span class="row__icon">${icon('sliders')}</span><span class="row__text"><strong>Edit dashboard</strong><small>Resize, move, hide and add widgets. Tip: press and hold any widget on Home</small></span>${icon('chevron', 'row__chev')}</button>
    <button type="button" class="row" data-action="hw-reset-saved"${isDefaultLayout(l) ? ' disabled' : ''}><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>Reset layout</strong><small>${isDefaultLayout(l) ? 'Already the default layout' : 'Back to the default order and sizes'}</small></span></button></div>`;
}
