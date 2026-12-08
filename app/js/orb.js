/* ==========================================================================
   Hivora — the Orb (phones and small tablets).
   One round button at the bottom centre. Tap it and every page, plus quick add, fans out in an
   arc around it. Wide screens keep the sidebar and the floating + button (see styles.css).
   Pure navigation: it only links to existing routes and fires the existing "qa-open" action.
   ========================================================================== */
export const ORB_ITEMS = [
  { id: 'home', label: 'Home', icon: 'home', href: '#/home' },
  { id: 'planner', label: 'Planner', icon: 'calendar', href: '#/planner' },
  { id: 'money', label: 'Money', icon: 'wallet', href: '#/money' },
  { id: 'add', label: 'Add', icon: 'plus', action: 'qa-open' },
  { id: 'household', label: 'Household', icon: 'sofa', href: '#/household' },
  { id: 'wellbeing', label: 'Wellbeing', icon: 'heart', href: '#/wellbeing' },
  { id: 'more', label: 'Settings', icon: 'grid', href: '#/more' },
];
/** Where each item sits on the arc: evenly spread from the left (≈13°) over the top to the right (≈167°), first item on the left. x grows right, y grows up. */
export function arcPositions(count, radius) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = Math.PI - ((i + 0.5) * Math.PI) / count;
    out.push({ x: Math.round(Math.cos(a) * radius), y: Math.round(Math.sin(a) * radius) });
  }
  return out;
}
/** The arc radius that keeps the outer items on screen: at most 136px, shrinking on narrow phones. */
export function arcRadius(viewWidth, count = ORB_ITEMS.length, itemSize = 54) {
  const edge = Math.cos(Math.PI - ((0.5) * Math.PI) / count);   // cos of the left-most angle (negative)
  const room = viewWidth / 2 - itemSize / 2 - 10;
  return Math.max(96, Math.min(136, Math.floor(room / Math.abs(edge))));
}
/** Which orb item stands for a route (Money's sub-pages and More's sub-pages belong to their parent). */
export const itemForRoute = (route) => (route === 'memory' || route === 'account' ? 'more' : ORB_ITEMS.some((i) => i.id === route) ? route : 'more');

export function initOrb(DM) {
  const { $, icon, esc } = DM.helpers;
  const host = document.getElementById('app'); if (!host || document.getElementById('orb')) return;
  const el = document.createElement('div');
  el.className = 'orb'; el.id = 'orb';
  el.innerHTML = `<div class="orb__scrim" data-orb-close></div>
    <ul class="orb__menu" id="orbMenu" role="menu" aria-label="Hivora menu" inert>${ORB_ITEMS.map((it) => it.href
      ? `<li role="none"><a class="orb__item" role="menuitem" href="${it.href}" data-orb="${it.id}"><span class="orb__ico">${icon(it.icon)}</span><span class="orb__label">${esc(it.label)}</span></a></li>`
      : `<li role="none"><button type="button" class="orb__item orb__item--add" role="menuitem" id="orbQuickAdd" data-action="${it.action}" data-orb="${it.id}"><span class="orb__ico">${icon(it.icon)}</span><span class="orb__label">${esc(it.label)}</span></button></li>`).join('')}</ul>
    <button type="button" class="orb__btn" id="orbBtn" aria-haspopup="menu" aria-expanded="false" aria-controls="orbMenu" aria-label="Open menu">
      <span class="orb__glow" aria-hidden="true"></span><span class="orb__cur" aria-hidden="true"></span><span class="orb__x" aria-hidden="true">${icon('x')}</span></button>`;
  host.appendChild(el);
  const btn = $('#orbBtn'), menu = $('#orbMenu'), cur = el.querySelector('.orb__cur');
  const items = () => [...menu.querySelectorAll('.orb__item')];
  let open = false;

  function place() {
    const r = arcRadius(window.innerWidth), pos = arcPositions(ORB_ITEMS.length, r);
    items().forEach((it, i) => { it.style.setProperty('--x', `${pos[i].x}px`); it.style.setProperty('--y', `${pos[i].y}px`); it.style.setProperty('--i', String(i));
      const L = Math.hypot(pos[i].x, pos[i].y) || 1;   // the label sits on the inside of the arc, so it never lands on a neighbour
      it.style.setProperty('--lx', `${Math.round((-pos[i].x / L) * 44)}px`);   // the top item's label goes above it instead
      it.style.setProperty('--ly', `${Math.round((pos[i].y / L) * 44) * (Math.abs(pos[i].x) < 2 ? -1 : 1)}px`); });
  }
  function sync() {
    const id = itemForRoute(DM.route), it = ORB_ITEMS.find((x) => x.id === id) || ORB_ITEMS[0];
    cur.innerHTML = icon(it.icon);
    btn.setAttribute('aria-label', open ? 'Close menu' : `Open menu. You are on ${it.label}`);
    items().forEach((a) => { if (a.dataset.orb === id && a.tagName === 'A') a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  function set(next, focusBack) {
    open = next; el.classList.toggle('is-open', open); document.body.classList.toggle('orb-open', open);
    btn.setAttribute('aria-expanded', String(open)); menu.inert = !open;
    if (open) { place(); const here = menu.querySelector('[aria-current="page"]') || items()[0]; setTimeout(() => here && here.focus({ preventScroll: true }), 60); }
    else if (focusBack) btn.focus({ preventScroll: true });
    sync();
  }
  btn.addEventListener('click', () => set(!open, false));
  el.addEventListener('click', (e) => { if (e.target.closest('[data-orb-close]')) set(false, true); else if (e.target.closest('.orb__item')) set(false, false); });
  // Add opens a sheet: make the Orb the thing that regains focus when the sheet closes
  el.addEventListener('click', (e) => { if (e.target.closest('.orb__item--add')) btn.focus({ preventScroll: true }); }, true);
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); set(false, true); return; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const list = items(), i = list.indexOf(document.activeElement); if (i < 0) return; e.preventDefault();
      list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length].focus();
    }
  });
  window.addEventListener('hashchange', () => { if (open) set(false, false); });
  window.addEventListener('resize', () => { if (open) place(); });
  new MutationObserver(() => { if (open && (document.body.classList.contains('is-locked') || document.body.classList.contains('ai-open'))) set(false, false); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  DM.onRender(sync);
  place(); sync();
}
