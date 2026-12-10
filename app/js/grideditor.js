/* ==========================================================================
   Hivora — the widget grid editor, shared by Home and every other page (Planner, Money, Wellbeing, Household)
   One editor per page. Each page gives it: its widget rules (createLogic), where its grid is, its widget wrappers,
   how to load and save its layout. The editor does the rest, the same way everywhere:
     • the grid: --hw-cols from the width the page really has; each widget spans 1, 2 or all columns, Tall = 2 rows
     • press and hold a widget (~500ms, touch or mouse) → edit mode with that widget selected and its menu open
       (Resize · Move · Hide · Widget settings · Done). Moving, scrolling or lifting early cancels; the hold never
       "clicks" what was under the finger; text fields are left alone.
     • keyboard: Shift+F10 / Menu key inside a widget, or the page's focus-only "Customise" button
     • edit mode: tap to select, drag to move (mouse drag; touch hold-then-drag or the grip), edge handles resize,
       arrow keys move / resize. Nothing is saved until Save / Done; Cancel throws the draft away.
   The menu, the edit bar (#hwBar), the live region (#hwLive) and the "Add widgets" sheet are shared: only one page
   can be in edit mode at a time, and the bar's buttons go to whichever page is editing.
   Wrappers: <div class="hw-item" data-wid="id"> … the widget … </div>. The editor adds its own layer (.hw-edit) as the
   first child, so a page can rebuild its HTML at any time: call editor.apply() after it does.
   ========================================================================== */
import { colsFor } from './widgets-logic.js';

const HOLD_MS = 500;            // press-and-hold to start editing
const PICK_MS = 300;            // in edit mode, hold this long on touch to pick a widget up
const SLOP = 10;                // px a finger may wander before a hold counts as a scroll
const FIELD = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
const SIZE_LABEL = { s: 'Small', m: 'Medium', l: 'Large' };

let active = null;              // the editor that is in edit mode (one at a time)
let menu = null; let actionsReady = false;
const editors = [];

export function createGridEditor(DM, cfg) {
  const { UI, Modal } = DM;
  const { $, esc, icon } = DM.helpers;
  const L = cfg.logic;
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!menu) {
    menu = document.createElement('div'); menu.className = 'hw-menu'; menu.id = 'hwMenu'; menu.hidden = true;
    menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-modal', 'false'); menu.setAttribute('aria-labelledby', 'hwMenuTitle');
    document.body.appendChild(menu);
  }
  const bar = $('#hwBar'); const live = $('#hwLive');
  const H = () => { const h = cfg.host(); return h && h.isConnected ? h : null; };
  const W = () => { const h = H(); const out = {}; if (h) h.querySelectorAll(':scope > .hw-item[data-wid]').forEach((w) => { out[w.dataset.wid] = w; }); return out; };
  const metaOf = (id) => L.meta(id) || { id, title: id, icon: 'grid' };
  const onPage = () => !!H() && cfg.route();

  let saved = L.defaultLayout(); let draft = null;
  const current = () => draft || saved;
  let cols = 1; let selected = null; let view = 'main'; let ro = null; let observed = null;
  const visible = () => { const w = W(); return L.visibleIds(current()).filter((x) => w[x]); };
  const titleOf = (id) => metaOf(id).title;

  /* ---- paint ---- */
  const rectsOf = () => { const r = {}; const w = W(); Object.keys(w).forEach((id) => { if (!w[id].hidden) r[id] = w[id].getBoundingClientRect(); }); return r; };
  function slide(before, skip) {
    if (!before || reduceMotion()) return; const w = W();
    Object.keys(before).forEach((id) => {
      const el = w[id]; if (!el || el.hidden || id === skip) return; const a = before[id], b = el.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top; if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.style.transition = 'none'; el.style.transform = `translate(${dx}px, ${dy}px)`; el.getBoundingClientRect();
      el.style.transition = ''; el.style.transform = '';
    });
  }
  function ensureLayer(wrap, id) {
    let ed = wrap.querySelector(':scope > .hw-edit'); if (ed) return ed;
    const m = metaOf(id); const t = esc(m.title);
    ed = document.createElement('div'); ed.className = 'hw-edit'; ed.hidden = true;
    ed.innerHTML = `<button type="button" class="hw-sel" data-action="hw-select" aria-describedby="hwHelp"></button>
      <span class="hw-dims" aria-hidden="true"></span>
      <button type="button" class="hw-grip" data-action="hw-grip" aria-label="Move ${t}: drag, or use the arrow keys">${icon('grid')}</button>
      ${m.sizes && m.sizes.length > 1 ? `<button type="button" class="hw-rs hw-rs--x" data-action="hw-rs-x" aria-label="Width of ${t}"><i aria-hidden="true"></i></button>` : ''}
      ${m.tall ? `<button type="button" class="hw-rs hw-rs--y" data-action="hw-rs-y" aria-label="Height of ${t}"><i aria-hidden="true"></i></button>` : ''}`;
    wrap.insertBefore(ed, wrap.firstChild); return ed;
  }
  function apply(animate) {
    const host = H(); if (!host) return;
    if (observed !== host) { if (ro) ro.disconnect(); ro = new ResizeObserver(() => { if (measure() !== cols) { apply(); redraw(); } }); ro.observe(host); observed = host; }
    const before = animate ? rectsOf() : null;
    const l = current(); const editing = !!draft; cols = measure(); const wraps = W();
    host.style.setProperty('--hw-cols', String(cols)); host.dataset.cols = String(cols); host.classList.add('hw');
    const order = l.order.filter((id) => wraps[id]);
    const tail = cfg.tail ? cfg.tail() : null;                      // things pinned after the widgets (they stay last)
    order.forEach((id) => { const w = wraps[id]; if (tail && tail.parentNode === host) host.insertBefore(w, tail); else if (host.lastElementChild !== w) host.appendChild(w); });
    const vis = order.filter((id) => !L.isHidden(l, id));
    order.forEach((id) => {
      const w = wraps[id]; const hid = L.isHidden(l, id); w.hidden = hid; const sz = L.sizeOf(l, id); w.dataset.size = sz;
      const sp = L.spanOf(l, id, cols); w.style.gridColumn = sp.w >= cols ? '1 / -1' : `span ${sp.w}`; w.style.gridRow = sp.h > 1 ? `span ${sp.h}` : '';
      w.classList.toggle('is-tall', sp.h > 1); w.classList.toggle('is-narrow', sp.w < cols);
      const ed = ensureLayer(w, id); ed.hidden = !editing || hid;
      [...w.children].forEach((c) => { if (c !== ed) c.inert = editing; });
      const isSel = editing && selected === id; w.classList.toggle('is-selected', isSel);
      if (editing && !hid) {
        const t = titleOf(id); const i = vis.indexOf(id); const dims = L.dimsLabel(l, id, cols); const shown = SIZE_LABEL[L.shownSize(l, id, cols)];
        ed.querySelector('.hw-dims').textContent = `${shown}${sp.h > 1 ? ' · Tall' : ''} · ${dims}`;
        const sel = ed.querySelector('.hw-sel'); sel.setAttribute('aria-label', `${t}, ${shown}${sp.h > 1 ? ', tall' : ''}, ${i + 1} of ${vis.length}. Press to edit. Arrow keys move it.`);
        sel.setAttribute('aria-expanded', String(isSel && !menu.hidden));
        const rx = ed.querySelector('.hw-rs--x'); if (rx) { rx.hidden = new Set(L.widthChoices(l, id, cols).map((c) => c.w)).size < 2; rx.setAttribute('aria-label', `Width of ${t}: ${shown}. Drag sideways, or use the left and right arrow keys`); }   // no width handle when every size looks the same on this screen
        const ry = ed.querySelector('.hw-rs--y'); if (ry) ry.setAttribute('aria-label', `Height of ${t}: ${sp.h > 1 ? 'tall' : 'normal'}. Drag down or up, or use the up and down arrow keys`);
      }
    });
    host.classList.toggle('is-editing', editing);
    host.classList.toggle('has-selection', editing && !!selected);
    if (cfg.onApply) cfg.onApply();
    slide(before, drag && drag.id);
    if (draft && active === api && !menu.hidden) placeMenu();
  }
  const measure = () => { const h = H(); return colsFor(h ? h.clientWidth : 0); };
  const announce = (msg) => { if (live) { live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); } };
  const posText = (id) => { const vis = visible(); return `${titleOf(id)} is now ${vis.indexOf(id) + 1} of ${vis.length}`; };
  const sizeText = (id) => { const l = current(); return `${titleOf(id)}: ${SIZE_LABEL[L.shownSize(l, id, cols)]}${L.isTall(l, id) ? ', tall' : ''}, ${L.dimsLabel(l, id, cols).replace(' × ', ' by ')}`; };
  const sizeChanged = () => { if (cfg.onSize) cfg.onSize(); };

  /* ---- menu ---- */
  function drawMenu() {
    const id = selected; if (!id) return; const w = metaOf(id); const l = current(); const sz = L.sizeOf(l, id); const st = cfg.settings && cfg.settings[id];
    const vis = visible(); const i = vis.indexOf(id); const tall = L.isTall(l, id);
    const choices = L.widthChoices(l, id, cols);                  // only sizes that look different on this screen
    const canResize = choices.length > 1 || !!w.tall; if (view === 'resize' && !canResize) view = 'main';
    const head = `<div class="hw-menu__head"><span class="hw-menu__icon">${icon(w.icon || 'grid')}</span><span><strong id="hwMenuTitle">${esc(w.title)}</strong><small>${SIZE_LABEL[L.shownSize(l, id, cols)]}${tall ? ' · Tall' : ''} · ${L.dimsLabel(l, id, cols)}</small></span></div>`;
    let body;
    if (view === 'resize') {
      const cur = L.shownSize(l, id, cols); const twin = (c) => choices.some((x) => x !== c && x.w === c.w);
      body = `${choices.length > 1 ? `<div class="hw-menu__seg" role="group" aria-label="Size">${choices.map((c) => { const on = c.size === cur;
        const sub = twin(c) ? (c.size === 'l' ? 'Full width, all of it' : 'Full width, compact') : c.w >= cols ? 'Full width' : `${c.w} wide`;
        return `<button type="button" class="hw-seg${on ? ' is-on' : ''}" data-action="hw-setsize" data-size="${c.size}" aria-pressed="${on}">${SIZE_LABEL[c.size]}<small>${sub}</small></button>`; }).join('')}</div>` : ''}
        ${w.tall ? `<button type="button" class="hw-mi sp-switch" role="switch" aria-checked="${tall}" data-action="hw-tall">${icon('list')}<span>Tall (2 rows)</span><span class="sw${tall ? ' is-on' : ''}" aria-hidden="true"></span></button>` : ''}
        ${new Set(choices.map((c) => c.w)).size > 1 || w.tall ? `<p class="hw-menu__hint">Or drag the ${new Set(choices.map((c) => c.w)).size > 1 && w.tall ? 'handles on the widget’s edges' : new Set(choices.map((c) => c.w)).size > 1 ? 'handle on the widget’s side' : 'handle on the widget’s bottom edge'}.</p>` : ''}
        <button type="button" class="hw-mi hw-mi--back" data-action="hw-menu-back">${icon('chevron')}<span>Back</span></button>`;
    } else if (view === 'move') {
      body = `<p class="hw-menu__hint">Drag the widget to a new place, or:</p>
        <div class="hw-menu__row"><button type="button" class="hw-mi" data-action="hw-up"${i <= 0 ? ' disabled' : ''}><svg class="icon hw-up" aria-hidden="true"><use href="#i-chevron"/></svg><span>Earlier</span></button>
        <button type="button" class="hw-mi" data-action="hw-down"${i >= vis.length - 1 ? ' disabled' : ''}><svg class="icon hw-down" aria-hidden="true"><use href="#i-chevron"/></svg><span>Later</span></button></div>
        <p class="hw-menu__hint" aria-live="polite">${i + 1} of ${vis.length}</p>
        <button type="button" class="hw-mi hw-mi--back" data-action="hw-menu-back">${icon('chevron')}<span>Back</span></button>`;
    } else {
      body = `${canResize ? `<button type="button" class="hw-mi" data-action="hw-menu-resize">${icon('grid')}<span>Resize</span></button>` : ''}
        <button type="button" class="hw-mi" data-action="hw-menu-move">${icon('repeat')}<span>Move</span></button>
        <button type="button" class="hw-mi" data-action="hw-hide">${icon('x')}<span>Hide</span></button>
        ${st ? `<button type="button" class="hw-mi" data-action="hw-widget-settings">${icon('sliders')}<span>Widget settings<small>${esc(st.label)}</small></span></button>` : ''}
        <button type="button" class="hw-mi hw-mi--done" data-action="hw-save">${icon('check')}<span>Done</span></button>`;
    }
    menu.innerHTML = head + `<div class="hw-menu__body" data-view="${view}">${body}</div>`;
    menu.dataset.view = view;
  }
  function placeMenu() {
    const wraps = W(); if (menu.hidden || !selected || !wraps[selected]) return;
    const r = wraps[selected].getBoundingClientRect(); const vw = window.innerWidth, vh = window.innerHeight;
    const barTop = bar && !bar.hidden ? bar.getBoundingClientRect().top : vh; const topMin = 8;
    const mw = Math.min(300, vw - 24); menu.style.width = `${mw}px`; const mh = menu.offsetHeight;
    const left = Math.min(Math.max(12, r.left + 8), vw - mw - 12);
    const below = r.bottom + 8, above = r.top - 8 - mh, maxTop = Math.max(topMin, barTop - 8 - mh);
    let top = below <= maxTop ? below : above >= topMin ? above : maxTop;                  // below the widget, else above it, else as low as fits
    top = Math.min(Math.max(top, topMin), maxTop);                                         // never off screen, even if the widget is scrolled away
    menu.style.left = `${Math.round(left)}px`; menu.style.top = `${Math.round(top)}px`;
  }
  function openMenu(id, v = 'main', focus = true) {
    selected = id; view = v; drawMenu(); menu.hidden = false; apply(); placeMenu();
    if (focus) { const b = menu.querySelector('.hw-menu__body button:not([disabled])'); if (b) b.focus({ preventScroll: true }); }
  }
  function closeMenu(refocus) {
    if (menu.hidden) return; menu.hidden = true; const id = selected; apply();
    const w = W()[id]; if (refocus && w) { const s = w.querySelector('.hw-sel'); if (s) s.focus({ preventScroll: true }); }
  }
  function redraw() {
    if (menu.hidden || active !== api) return;
    const ae = document.activeElement; const f = ae && menu.contains(ae) ? `${ae.dataset.action}|${ae.dataset.size || ''}` : '';
    drawMenu(); placeMenu();
    if (f) { const [a, s] = f.split('|'); const b = menu.querySelector(`[data-action="${a}"]${s ? `[data-size="${s}"]` : ''}`); if (b && !b.disabled) b.focus({ preventScroll: true }); else { const x = menu.querySelector('.hw-menu__body button:not([disabled])'); if (x) x.focus({ preventScroll: true }); } }
  }

  /* ---- edit mode ---- */
  function enter(id) {
    if (!onPage()) return;
    if (active && active !== api) active.leave();
    if (!draft) {
      draft = L.normaliseLayout(JSON.parse(JSON.stringify(saved))); active = api;
      bar.hidden = false; document.body.classList.add('is-editing-home'); H().classList.remove('is-previewing');
      const pv = $('#hwPreview'); if (pv) { pv.setAttribute('aria-pressed', 'false'); pv.textContent = 'Preview'; }
      announce(`Editing ${cfg.name}. Tap a widget to resize, move or hide it.`);
    }
    if (id && W()[id] && !L.isHidden(draft, id)) openMenu(id);
    else { selected = null; menu.hidden = true; apply(); const h = H(); const s = h && h.querySelector('.hw-item:not([hidden]) .hw-sel'); if (s) s.focus({ preventScroll: true }); }
  }
  function leave(message) {
    endDrag(true); endResize();
    const had = !!draft; draft = null; selected = null; if (active === api) { active = null; menu.hidden = true; bar.hidden = true; document.body.classList.remove('is-editing-home'); }
    const h = H(); if (h) h.classList.remove('is-previewing');
    apply(); if (had) sizeChanged();
    if (Modal && $('#m-widgets') && !$('#m-widgets').hidden) Modal.close('m-widgets');
    if (message) UI.toast(message);
  }
  const refocus = (id, action) => {
    const inMenu = menu.querySelector(`[data-action="${action}"]`); if (inMenu && !inMenu.disabled && !menu.hidden) { inMenu.focus({ preventScroll: true }); return; }
    const w = W()[id]; const b = w && w.querySelector(`[data-action="${action}"]`); if (b && !b.disabled) b.focus({ preventScroll: true }); else if (w) { const g = w.querySelector('.hw-sel'); if (g) g.focus({ preventScroll: true }); }
  };
  const edit = (fn, id, action, sizeChange) => {
    draft = fn(draft); apply(true); if (sizeChange) sizeChanged(); redraw();
    if (id) { refocus(id, action); announce(sizeChange ? sizeText(id) : posText(id)); }
  };
  const save = () => { const l = draft; leave(); saved = L.normaliseLayout(l); cfg.save(saved); apply(); sizeChanged(); UI.toast(cfg.savedToast || 'Layout saved'); };

  /* ---- press and hold (normal mode) ---- */
  let hold = null; let swallowClickUntil = 0;
  const inHost = (t) => { const h = H(); return !!(h && t && h.contains(t)); };
  const clearHold = () => { if (!hold) return; clearTimeout(hold.t); if (hold.item) hold.item.classList.remove('is-pressing'); const h = H(); if (h) h.classList.remove('is-pressing'); hold = null; };
  function fireHold() {
    if (!hold) return; const { id } = hold; hold.fired = true; hold.item.classList.remove('is-pressing');
    swallowClickUntil = Date.now() + 1500;
    try { const s = window.getSelection && window.getSelection(); if (s && s.removeAllRanges) s.removeAllRanges(); } catch (_) { /* ignore */ }
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) { /* ignore */ }
    if (document.activeElement && inHost(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
    enter(id);
  }
  document.addEventListener('pointerdown', (e) => {
    if (draft || hold || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0) || !e.target.closest) return;
    if (!inHost(e.target) || !onPage() || (active && active !== api)) return;
    const item = e.target.closest('.hw-item'); if (!item || item.hidden || item.parentNode !== H()) return;
    if (e.target.closest(FIELD) || (cfg.noHold && e.target.closest(cfg.noHold)) || (cfg.blocked && cfg.blocked())) return;
    hold = { id: item.dataset.wid, item, x: e.clientX, y: e.clientY, pid: e.pointerId, type: e.pointerType, fired: false, t: setTimeout(fireHold, HOLD_MS) };
    item.classList.add('is-pressing'); H().classList.add('is-pressing');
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
  document.addEventListener('click', (e) => { if (Date.now() < swallowClickUntil && inHost(e.target)) { e.preventDefault(); e.stopPropagation(); swallowClickUntil = 0; } }, true);
  document.addEventListener('contextmenu', (e) => {
    if (!inHost(e.target)) return;
    if (hold && !hold.fired && hold.type !== 'mouse') { e.preventDefault(); clearTimeout(hold.t); fireHold(); return; }
    if (hold || draft) e.preventDefault();
  });
  document.addEventListener('touchmove', (e) => { if ((hold && hold.fired) || drag || resize || (pick && pick.armed)) { if (e.cancelable) e.preventDefault(); } }, { passive: false });
  document.addEventListener('keydown', (e) => {
    if (draft || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) || !inHost(e.target) || !onPage()) return;
    const item = e.target.closest('.hw-item'); if (!item || item.parentNode !== H()) return; e.preventDefault(); enter(item.dataset.wid);
  });

  /* ---- drag and drop (edit mode) ---- */
  let drag = null; let pick = null;
  function startDrag(id, e) {
    const wrap = W()[id]; if (!draft || !wrap || L.isHidden(draft, id)) return;
    if (pick) { clearTimeout(pick.t); pick = null; }
    selected = id; menu.hidden = true;
    const r = wrap.getBoundingClientRect();
    const ghost = wrap.cloneNode(true); ghost.removeAttribute('data-wid'); ghost.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id')); ghost.querySelectorAll('[data-action]').forEach((n) => n.removeAttribute('data-action'));
    ghost.className = 'hw-item hw-ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
    const k = Math.min(1, 320 / r.width); ghost.style.width = `${r.width}px`; ghost.style.height = `${r.height}px`;
    document.body.appendChild(ghost);
    drag = { id, ghost, dx: e.clientX - r.left, dy: e.clientY - r.top, k, x: e.clientX, y: e.clientY, raf: 0, last: '', until: 0, pid: e.pointerId };
    wrap.classList.add('is-dragging'); document.body.classList.add('is-dragging-widget'); moveGhost(); apply();
    document.addEventListener('pointermove', dragMove, { passive: false }); document.addEventListener('pointerup', dragEnd); document.addEventListener('pointercancel', dragEnd);
    drag.raf = requestAnimationFrame(scrollLoop);
    announce(`Moving ${titleOf(id)}. Release to drop it.`);
  }
  function moveGhost() { const { ghost, x, y, dx, dy, k } = drag; ghost.style.transform = `translate(${Math.round(x - dx * k)}px, ${Math.round(y - dy * k)}px) scale(${k * 1.03})`; }
  function dragMove(e) { if (!drag || (drag.pid != null && e.pointerId !== drag.pid)) return; e.preventDefault(); drag.x = e.clientX; drag.y = e.clientY; moveGhost(); place(); }
  function place() {
    if (!drag || Date.now() < drag.until) return; const host = H(); if (!host) return;
    const { id } = drag; const hr = host.getBoundingClientRect(); const x = Math.min(Math.max(drag.x, hr.left + 2), hr.right - 2); const { y } = drag;   // a finger just past the edge still counts
    const wraps = W(); if (wraps[id]) wraps[id].classList.add('is-dragging');
    const vis = visible(); const others = vis.filter((v) => v !== id); if (!others.length || !wraps[id]) return;
    let target = null; let after = false;
    for (const o of others) {
      const r = wraps[o].getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      target = o; const full = L.spanOf(current(), o, cols).w >= cols;
      after = full ? y > r.top + r.height / 2 : x > r.left + r.width / 2; break;
    }
    if (!target) {
      const self = wraps[id].getBoundingClientRect(); if (x >= self.left && x <= self.right && y >= self.top && y <= self.bottom) return;   // over its own spot: stay
      const firstR = wraps[others[0]].getBoundingClientRect(); const lastR = wraps[others[others.length - 1]].getBoundingClientRect();
      if (y < firstR.top) { target = others[0]; after = false; } else if (y > lastR.bottom) { target = others[others.length - 1]; after = true; } else return;
    }
    const idx = others.indexOf(target) + (after ? 1 : 0);
    const key = `${target}|${after}`; if (vis.indexOf(id) === idx) { drag.last = key; return; }
    drag.last = key; drag.until = Date.now() + 140;
    draft = L.moveTo(draft, id, idx); apply(true);
  }
  function endDrag(silent) {
    if (!drag) return; const { ghost, id } = drag; cancelAnimationFrame(drag.raf);
    document.removeEventListener('pointermove', dragMove); document.removeEventListener('pointerup', dragEnd); document.removeEventListener('pointercancel', dragEnd);
    drag = null; ghost.remove(); const wrap = W()[id]; if (wrap) wrap.classList.remove('is-dragging'); document.body.classList.remove('is-dragging-widget');
    if (!silent && draft) { swallowClickUntil = Date.now() + 400; apply(); announce(posText(id)); openMenu(id, view === 'resize' ? 'main' : view, false); const g = wrap && wrap.querySelector('.hw-sel'); if (g) g.focus({ preventScroll: true }); }
  }
  function dragEnd() { endDrag(false); }
  const scrollLoop = () => { if (!drag) return; const h = window.innerHeight; const low = (bar && !bar.hidden ? bar.getBoundingClientRect().top : h - 110) - 50; const dy = drag.y < 90 ? -14 : drag.y > low ? 14 : 0; if (dy) { window.scrollBy(0, dy); place(); } drag.raf = requestAnimationFrame(scrollLoop); };

  /* ---- resize handles ---- */
  let resize = null;
  function resizeMove(e) {
    if (!resize || e.pointerId !== resize.pid) return; e.preventDefault();
    const { id, axis } = resize; if (Math.hypot(e.clientX - resize.x0, e.clientY - resize.y0) > 6) resize.moved = true;
    const w = W()[id]; const host = H(); if (!w || !host) return;
    if (axis === 'x') {
      const left = w.getBoundingClientRect().left; const gap = parseFloat(getComputedStyle(host).columnGap) || 0;
      const unit = (host.clientWidth + gap) / cols; const want = Math.max(1, Math.min(cols, Math.round((e.clientX - left + gap) / unit)));
      const s = L.fitSize(draft, id, want, cols); if (s && s !== L.sizeOf(draft, id)) { draft = L.setSize(draft, id, s); apply(true); sizeChanged(); announce(sizeText(id)); }
    } else {
      const dy = e.clientY - resize.y0; const want = resize.tall0 ? dy > -60 : dy > 60;
      if (want !== L.isTall(draft, id)) { draft = L.setTall(draft, id, want); apply(true); sizeChanged(); announce(sizeText(id)); }
    }
  }
  function endResize(e) {
    if (!resize) return; const r = resize; resize = null;
    document.removeEventListener('pointermove', resizeMove); document.removeEventListener('pointerup', endResize); document.removeEventListener('pointercancel', endResize);
    const w = W()[r.id]; if (w) w.classList.remove('is-resizing');
    if (e && !r.moved && e.type === 'pointerup') {                     // a tap on a handle steps the size
      if (r.axis === 'x') { const s = L.nextSize(draft, r.id, cols); if (s) edit((l) => L.setSize(l, r.id, s), r.id, 'hw-rs-x', true); }
      else edit((l) => L.setTall(l, r.id, !L.isTall(l, r.id)), r.id, 'hw-rs-y', true);
    }
    if (e) swallowClickUntil = Date.now() + 400;
    redraw();
  }
  document.addEventListener('pointerdown', (e) => {
    if (!draft || drag || resize || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target; if (!t.closest || !inHost(t)) return;
    const rs = t.closest('.hw-rs'); const grip = t.closest('.hw-grip'); const sel = t.closest('.hw-sel');
    if (rs) {
      e.preventDefault(); const id = rs.closest('.hw-item').dataset.wid;
      resize = { id, axis: rs.classList.contains('hw-rs--x') ? 'x' : 'y', pid: e.pointerId, x0: e.clientX, y0: e.clientY, tall0: L.isTall(draft, id), moved: false };
      W()[id].classList.add('is-resizing'); try { rs.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
      document.addEventListener('pointermove', resizeMove, { passive: false }); document.addEventListener('pointerup', endResize); document.addEventListener('pointercancel', endResize);
      return;
    }
    if (grip) { e.preventDefault(); try { grip.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events: document listeners still work */ } startDrag(grip.closest('.hw-item').dataset.wid, e); return; }
    if (sel) {
      const id = sel.closest('.hw-item').dataset.wid;
      pick = { id, x: e.clientX, y: e.clientY, pid: e.pointerId, armed: e.pointerType === 'mouse', t: 0 };
      if (e.pointerType !== 'mouse') pick.t = setTimeout(() => { if (pick) { pick.armed = true; const w = W()[id]; if (w) w.classList.add('is-pressing'); try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) { /* ignore */ } } }, PICK_MS);
    }
  });
  document.addEventListener('pointermove', (e) => {
    if (!pick || e.pointerId !== pick.pid) return;
    const d = Math.hypot(e.clientX - pick.x, e.clientY - pick.y);
    if (!pick.armed) { if (d > SLOP) { clearTimeout(pick.t); pick = null; } return; }       // touch moved before the hold: it's a scroll
    if (d > 6) { const { id } = pick; const w = W()[id]; if (w) w.classList.remove('is-pressing'); startDrag(id, e); }
  }, { passive: true });
  const pickEnd = (e) => { if (pick && e.pointerId === pick.pid) { clearTimeout(pick.t); const w = W()[pick.id]; if (w) w.classList.remove('is-pressing'); pick = null; } };
  document.addEventListener('pointerup', pickEnd); document.addEventListener('pointercancel', pickEnd);

  /* ---- keyboard in edit mode ---- */
  document.addEventListener('keydown', (e) => {
    if (!draft) return;
    if (e.key === 'Escape' && !Modal.top()) {
      if (drag) { e.preventDefault(); endDrag(false); return; }
      if (!menu.hidden) { e.preventDefault(); if (view !== 'main') { view = 'main'; redraw(); } else closeMenu(true); }
      return;
    }
    const t = e.target; if (!t.closest || !inHost(t)) return; const item = t.closest('.hw-item'); if (!item || item.parentNode !== H()) return; const id = item.dataset.wid;
    const k = e.key;
    if (t.closest('.hw-rs--x') && (k === 'ArrowLeft' || k === 'ArrowRight')) { e.preventDefault(); const s = L.stepSize(draft, id, k === 'ArrowLeft' ? -1 : 1, cols); if (s) edit((l) => L.setSize(l, id, s), id, 'hw-rs-x', true); return; }
    if (t.closest('.hw-rs--y') && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); edit((l) => L.setTall(l, id, k === 'ArrowDown'), id, 'hw-rs-y', true); return; }
    if ((t.closest('.hw-sel') || t.closest('.hw-grip')) && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
      e.preventDefault(); const back = k === 'ArrowUp' || k === 'ArrowLeft'; edit((l) => L.move(l, id, back ? -1 : 1), id, t.closest('.hw-grip') ? 'hw-grip' : 'hw-select');
    }
  });
  document.addEventListener('click', (e) => {
    if (!draft || menu.hidden) return; const t = e.target;
    if (menu.contains(t) || (t.closest && (t.closest('.hw-edit') || t.closest('#hwBar') || t.closest('.modal')))) return;
    closeMenu(false);
  }, true);                                                            // capture: decide before an action redraws the menu

  /* ---- the widget library ("Add widgets") ---- */
  function drawLibrary() {
    const body = $('#hwLibBody'); const wraps = W(); const l = current();
    const known = (id) => wraps[id] || (cfg.always && cfg.always(id));
    const hid = L.hiddenIds(l).filter(known); const vis = L.visibleIds(l).filter(known);
    const row = (id, on) => { const w = metaOf(id); return `<li class="hwlib"><span class="row__icon">${icon(w.icon || 'grid')}</span><span class="row__text"><strong>${esc(w.title)}</strong><small>${esc(w.desc || '')}</small></span>
      <button type="button" class="btn ${on ? 'btn--ghost' : 'btn--primary'} btn--sm" data-action="${on ? 'hw-lib-hide' : 'hw-lib-add'}" data-id="${id}" aria-label="${on ? 'Hide' : 'Add'} ${esc(w.title)}">${on ? 'Hide' : 'Add'}</button></li>`; };
    body.innerHTML = `${hid.length ? `<h3 class="group-title">Available to add</h3><ul class="hwlibs">${hid.map((id) => row(id, false)).join('')}</ul>` : '<p class="wb-muted">Everything available is already showing.</p>'}
      ${vis.length ? `<h3 class="group-title">Showing on ${esc(cfg.name)}</h3><ul class="hwlibs">${vis.map((id) => row(id, true)).join('')}</ul>` : ''}
      ${cfg.libraryHint ? `<p class="field__hint">${esc(cfg.libraryHint)}</p>` : ''}`;
  }

  /* ---- what the shared actions call ---- */
  const api = {
    cfg, apply, enter, leave, save, current, place: () => placeMenu(), get saved() { return saved; }, isEditing: () => !!draft,
    load() { saved = L.normaliseLayout(cfg.load()); },
    setSaved(l) { saved = L.normaliseLayout(l); cfg.save(saved); apply(); sizeChanged(); },
    setDraft(l) { draft = l; apply(true); sizeChanged(); redraw(); },
    act: {
      select(el) { const it = el.closest('.hw-item'); const id = it && it.dataset.wid; if (!id || !draft) return; if (selected === id && !menu.hidden) closeMenu(true); else openMenu(id); },
      menuView(v) { view = v; drawMenu(); placeMenu(); const b = (v === 'resize' && menu.querySelector('.hw-seg.is-on')) || menu.querySelector('.hw-menu__body button:not([disabled])'); if (b) b.focus({ preventScroll: true }); if (v === 'move') announce('Drag the widget, or use Earlier and Later.'); },
      up(el) { const it = el.closest('.hw-item'); const id = (it && it.dataset.wid) || selected; if (id) edit((l) => L.move(l, id, -1), id, 'hw-up'); },
      down(el) { const it = el.closest('.hw-item'); const id = (it && it.dataset.wid) || selected; if (id) edit((l) => L.move(l, id, 1), id, 'hw-down'); },
      cycle(el) { const it = el.closest('.hw-item'); const id = (it && it.dataset.wid) || selected; const s = id && L.nextSize(draft, id, cols); if (s) edit((l) => L.setSize(l, id, s), id, 'hw-size', true); },
      setSize(el) { const id = selected; const s = el.dataset.size;
        if (id && s && s !== L.shownSize(draft, id, cols)) edit((l) => L.setSize(l, id, s), id, 'hw-setsize', true); },
      tall() { const id = selected; if (id) edit((l) => L.setTall(l, id, !L.isTall(l, id)), id, 'hw-tall', true); },
      hide(el) {
        const it = el.closest('.hw-item'); const id = (it && it.dataset.wid) || selected; if (!id) return; menu.hidden = true; selected = null; edit((l) => L.hide(l, id)); announce(`${titleOf(id)} hidden. Add it back from Add widgets.`);
        const h = H(); const g = h && h.querySelector('.hw-item:not([hidden]) .hw-sel'); if (g) g.focus({ preventScroll: true });
      },
      settings() {
        const id = selected; const st = id && cfg.settings && cfg.settings[id]; if (!st) return;
        save();                                                       // keep what was changed, then open the widget's own settings
        if (st.hash) window.location.hash = st.hash; else if (st.action) { const b = document.createElement('button'); b.dataset.action = st.action; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); }
      },
      library() { closeMenu(false); drawLibrary(); Modal.open('m-widgets'); },
      libAdd(el) { draft = L.show(draft, el.dataset.id); apply(); sizeChanged(); drawLibrary(); announce(`${titleOf(el.dataset.id)} added`); },
      libHide(el) { draft = L.hide(draft, el.dataset.id); if (selected === el.dataset.id) { selected = null; menu.hidden = true; } apply(); drawLibrary(); announce(`${titleOf(el.dataset.id)} hidden`); },
      preview(el) { const h = H(); const on = !h.classList.contains('is-previewing'); if (on) closeMenu(false); h.classList.toggle('is-previewing', on); el.setAttribute('aria-pressed', String(on)); el.textContent = on ? 'Keep editing' : 'Preview'; announce(on ? 'Preview. This is how it will look.' : 'Editing again'); },
      resetDraft() { draft = L.defaultLayout(); apply(true); sizeChanged(); redraw(); announce('Default layout restored. Save to keep it.'); UI.toast('Default layout restored. Tap Save to keep it.'); },
    },
  };
  editors.push(api);
  window.addEventListener('hashchange', () => { if (draft && !cfg.route()) leave('Changes discarded'); });
  ensureActions(DM);
  return api;
}

/** The bar, menu and library buttons are shared; they act on whichever page is in edit mode. */
function ensureActions(DM) {
  if (actionsReady) return; actionsReady = true;
  const on = (fn) => (el, e) => { if (active) fn(active, el, e); };
  DM.registerActions({
    'hw-select': on((a, el) => a.act.select(el)),
    'hw-grip': () => { /* pointer drag and arrow keys are handled by the editor; a plain tap does nothing */ },
    'hw-rs-x': () => { /* handled by the pointer and keyboard code */ },
    'hw-rs-y': () => { /* handled by the pointer and keyboard code */ },
    'hw-menu-resize': on((a) => a.act.menuView('resize')),
    'hw-menu-move': on((a) => a.act.menuView('move')),
    'hw-menu-back': on((a) => a.act.menuView('main')),
    'hw-up': on((a, el) => a.act.up(el)),
    'hw-down': on((a, el) => a.act.down(el)),
    'hw-size': on((a, el) => a.act.cycle(el)),
    'hw-setsize': on((a, el) => a.act.setSize(el)),
    'hw-tall': on((a) => a.act.tall()),
    'hw-hide': on((a, el) => a.act.hide(el)),
    'hw-widget-settings': on((a) => a.act.settings()),
    'hw-library': on((a) => a.act.library()),
    'hw-lib-add': on((a, el) => a.act.libAdd(el)),
    'hw-lib-hide': on((a, el) => a.act.libHide(el)),
    'hw-preview': on((a, el) => a.act.preview(el)),
    'hw-reset-draft': on((a) => a.act.resetDraft()),
    'hw-cancel': on((a) => a.leave('Changes discarded')),
    'hw-save': on((a) => a.save()),
  });
  let raf = 0; window.addEventListener('scroll', () => { if (!active || !menu || menu.hidden || raf) return; raf = requestAnimationFrame(() => { raf = 0; if (active) active.place(); }); }, { passive: true });
  window.addEventListener('resize', () => { if (active) active.apply(); });
}
/** The editor for the page that is showing, if any. */
export const editorFor = (pred) => editors.find(pred) || null;
