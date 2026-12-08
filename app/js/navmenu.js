/* ==========================================================================
   Hivora — navigation styles (0.38.0).
   Phones can move between pages with the Orb (the default, orb.js) or a Menu: a ☰ button beside the logo that slides in a
   panel listing every page, with Add at the top. Swiping in from the left edge opens it too. The choice is saved in
   settings.personalisation.nav ('orb' | 'menu'), so it follows a signed-in user to their other phones. Computers and
   tablets (900px and wider) always keep the sidebar, whatever is chosen.
   Pure navigation: it only links to existing routes and fires the existing "qa-open" action.
   ========================================================================== */
import { billGroups } from './money-logic.js';
import { readP, writeP } from './look.js';

export const NAV_STYLES = [
  { id: 'orb', name: 'Orb', desc: 'One round button at the bottom. Tap it and every page fans out around it.' },
  { id: 'menu', name: 'Menu', desc: 'A ☰ button beside the logo opens a list of every page. You can also swipe in from the left edge.' },
];
export const MENU_ITEMS = [
  { id: 'home', label: 'Home', icon: 'home', href: '#/home' },
  { id: 'planner', label: 'Planner', icon: 'calendar', href: '#/planner' },
  { id: 'money', label: 'Money', icon: 'wallet', href: '#/money' },
  { id: 'household', label: 'Household', icon: 'sofa', href: '#/household' },
  { id: 'wellbeing', label: 'Wellbeing', icon: 'heart', href: '#/wellbeing' },
  { id: 'assistant', label: 'Ask Hivora', icon: 'sparkles', href: '#/assistant' },
  { id: 'more', label: 'Settings', icon: 'grid', href: '#/more' },
];
export const normaliseNav = (v) => (NAV_STYLES.some((s) => s.id === v) ? v : 'orb');
export const navStyle = (DM) => normaliseNav(readP(DM).nav);
export const navName = (DM) => NAV_STYLES.find((s) => s.id === navStyle(DM)).name;
/** Which menu row is "here": sub-pages (Settings › …, Notification centre, Memory) belong to Settings. */
export function itemForRoute(route) {
  if (MENU_ITEMS.some((m) => m.id === route)) return route;
  return ['notifications', 'memory'].includes(route) ? 'more' : 'home';
}
/** A swipe that opens the menu: starts within 20px of the left edge and moves right more than it moves up or down. */
export const isEdgeSwipe = (x0, y0, x1, y1) => x0 <= 20 && x1 - x0 >= 56 && Math.abs(y1 - y0) < (x1 - x0) * 0.7;

export function initNavMenu(DM) {
  const { esc, icon, todayStr } = DM.helpers;

  /* the ☰ button, just before the logo (hidden unless the Menu style is on, and on phones only: see styles.css) */
  const row = document.querySelector('.topbar__row');
  const brand = row && row.querySelector('.brand');
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'navmenu-btn'; btn.id = 'navMenuBtn';
  btn.setAttribute('aria-label', 'Open menu'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'navDrawer');
  btn.innerHTML = icon('menu');
  if (row) { const left = document.createElement('span'); left.className = 'topbar__left'; row.insertBefore(left, brand || row.firstChild); left.appendChild(btn); if (brand) left.appendChild(brand); }

  /* the panel */
  const host = document.createElement('div');
  host.className = 'navdrawer'; host.id = 'navDrawerHost';
  host.innerHTML = `<div class="navdrawer__scrim" data-nav-close></div>
    <aside class="navdrawer__panel" id="navDrawer" role="dialog" aria-modal="true" aria-label="Hivora menu" inert>
      <div class="navdrawer__head"><span class="logo"><img class="on-dark" src="assets/brand/hivora-logo-dark.svg" alt="Hivora" width="123" height="30"><img class="on-light" src="assets/brand/hivora-logo-light.svg" alt="" width="123" height="30"></span>
        <button type="button" class="icon-btn navdrawer__x" data-nav-close aria-label="Close menu">${icon('x')}</button></div>
      <button type="button" class="navdrawer__add" data-action="qa-open">${icon('plus')}<span>Add something</span></button>
      <nav aria-label="Pages"><ul class="navdrawer__list">${MENU_ITEMS.map((m) => `<li><a class="navdrawer__item" href="${m.href}" data-nav="${m.id}">${icon(m.icon)}<span class="navdrawer__label">${esc(m.label)}</span><span class="navdrawer__badge" hidden></span></a></li>`).join('')}</ul></nav>
      <a class="navdrawer__me" href="#/more/account" data-nav="me"><span class="navdrawer__av" aria-hidden="true"></span><span class="navdrawer__who"><strong></strong><small></small></span></a>
    </aside>`;
  document.body.appendChild(host);
  const panel = host.querySelector('#navDrawer');
  let open = false;

  function apply() {
    const on = navStyle(DM) === 'menu';
    document.body.classList.toggle('nav-menu', on);
    if (!on && open) set(false, false);
  }
  function sync() {
    const here = itemForRoute(DM.route);
    host.querySelectorAll('.navdrawer__item').forEach((a) => { if (a.dataset.nav === here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    // Money: overdue bills, so the menu shows something needs doing
    let overdue = 0; try { overdue = billGroups(DM.Store.state.reminders, todayStr()).overdue.length; } catch (_) { overdue = 0; }
    const b = host.querySelector('[data-nav="money"] .navdrawer__badge');
    if (b) { b.hidden = !overdue; b.textContent = overdue ? `${overdue} overdue` : ''; }
    const name = (DM.Store.state.settings.name || '').trim();
    const acct = DM.Account || {};
    host.querySelector('.navdrawer__av').textContent = (name || 'You').charAt(0).toUpperCase();
    host.querySelector('.navdrawer__who strong').textContent = name || 'Your profile';
    host.querySelector('.navdrawer__who small').textContent = acct.user ? (acct.user.email || 'Signed in') : 'Not signed in · Profile & settings';
  }
  function set(next, focusBack) {
    if (next && document.body.classList.contains('is-locked')) return;
    open = next; host.classList.toggle('is-open', open); document.body.classList.toggle('navdrawer-open', open);
    btn.setAttribute('aria-expanded', String(open)); panel.inert = !open;
    if (open) { sync(); const here = panel.querySelector('[aria-current="page"]') || panel.querySelector('.navdrawer__item'); setTimeout(() => here && here.focus({ preventScroll: true }), 80); }
    else if (focusBack) btn.focus({ preventScroll: true });
  }
  btn.addEventListener('click', () => set(!open, false));
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-nav-close]')) { set(false, true); return; }
    if (e.target.closest('.navdrawer__item, .navdrawer__me')) set(false, false);
    if (e.target.closest('.navdrawer__add')) set(false, false);   // the Add sheet opens from the same click (data-action)
  });
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); set(false, true); return; }
    if (e.key === 'Tab') {   // keep focus inside the panel while it is open
      const f = [...panel.querySelectorAll('a[href], button:not([disabled])')]; if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  /* swipe in from the left edge (phones, Menu style, nothing else open) */
  let t0 = null;
  document.addEventListener('touchstart', (e) => {
    if (open || !document.body.classList.contains('nav-menu') || window.innerWidth >= 900) return;
    if (document.querySelector('.modal.is-open, .sheet.is-open') || document.body.classList.contains('ai-open') || document.body.classList.contains('is-editing-home')) return;
    const p = e.touches[0]; t0 = p && p.clientX <= 20 ? { x: p.clientX, y: p.clientY } : null;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!t0) return; const p = e.touches[0];
    if (isEdgeSwipe(t0.x, t0.y, p.clientX, p.clientY)) { t0 = null; set(true, false); }
  }, { passive: true });
  document.addEventListener('touchend', () => { t0 = null; }, { passive: true });

  window.addEventListener('hashchange', () => { if (open) set(false, false); });
  DM.onRender(() => { apply(); sync(); });
  DM.registerActions({
    'nav-style': (el) => {
      const v = normaliseNav(el.dataset.v); if (v === navStyle(DM)) return;
      writeP(DM, { nav: v }); apply();
      DM.UI.toast(v === 'menu' ? 'Menu on. Tap ☰ beside the logo.' : 'Orb on. Tap the round button at the bottom.');
      window.dispatchEvent(new CustomEvent('daymate:prefs'));
    },
  });
  apply(); sync();
  return { set: (v) => set(!!v, false), get open() { return open; } };
}

/** Settings › Navigation: two big choices with a small drawing of each. */
export function navSettingsHtml(DM) {
  const { esc } = DM.helpers; const cur = navStyle(DM);
  const pic = (id) => id === 'orb'
    ? '<span class="navpick__pic navpick__pic--orb" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><b></b></span>'
    : '<span class="navpick__pic navpick__pic--menu" aria-hidden="true"><b></b><i></i><i></i><i></i><i></i><i></i></span>';
  return `<div class="navpick" role="radiogroup" aria-label="Navigation style">${NAV_STYLES.map((s) => `<button type="button" class="navpick__opt${s.id === cur ? ' is-on' : ''}" role="radio" aria-checked="${s.id === cur}" data-action="nav-style" data-v="${s.id}">${pic(s.id)}<span class="navpick__txt"><strong>${esc(s.name)}</strong><small>${esc(s.desc)}</small></span><span class="navpick__tick" aria-hidden="true"></span></button>`).join('')}</div>
  <p class="fine">On a computer or tablet Hivora always shows the sidebar. This choice is for phones.</p>`;
}
