/* ==========================================================================
   Hivora — Kitchen Display (/app/display/).
   A full-screen "today at a glance" page for a kitchen tablet, laptop, monitor or TV. It is its own small page:
   no app navigation, no Settings, Money or account screens are loaded here at all.
   Stage 3: real data from the Hivora account signed in on this device (js/display-data.js), refreshed every minute;
   ticking a chore saves it like the app does. Not signed in: sample data, clearly labelled.
   Testing helpers in the address: ?theme=day|night  ?at=17:30 (pretend it's that time)  ?sample (always show sample data)
   ========================================================================== */
import { mealFocus, MEALS, clockParts, longDate, shortTime, binMessage, resolveTheme, capList, choresSummary, atTime } from './display-logic.js';
import { fakeData } from './display-fake.js';
import { connect, loadAll, setChoreDone, loadWeather } from './display-data.js';
import { ymd } from './display-logic.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ICONS = {
  meal: '<path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 0-3 2-3 5s1 4 3 4v9"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  bin: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  cart: '<path d="M3 4h2l2.5 11h10L20 8H7"/><circle cx="9.5" cy="19.5" r="1.5"/><circle cx="16.5" cy="19.5" r="1.5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
};
const icon = (n, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

const params = new URLSearchParams(location.search);
const fixedAt = params.get('at');
const now = () => (fixedAt ? atTime(fixedAt) : new Date());
let data = fakeData(now());
let conn = null;                 // { client, user } when this device is signed in to Hivora
let status = { kind: 'sample' }; // sample | live | stale | saving-failed
let lastOk = null;               // when real data last arrived
const undo = new Map();          // chore id -> the chore as it was before a tick on this screen (so a second tap can undo it)

/* ---------- look ---------- */
function applyTheme() {
  let saved = null; try { saved = localStorage.getItem('daymate:theme'); } catch (_) { /* private mode */ }
  const prefersLight = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches;
  const theme = resolveTheme(params.get('theme'), saved, prefersLight);
  document.documentElement.dataset.kd = theme;
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = theme === 'day' ? '#eaf1ff' : '#060a2a';
}

/* ---------- pieces ---------- */
function clockHtml(d) {
  const c = clockParts(d);
  return `<span class="kd-clock__hm">${c.hm}</span><span class="kd-clock__ampm">${c.ampm}</span>`;
}
function headerHtml(d) {
  const w = data.weather; const bin = binMessage(data.bin, d);
  return `<div class="kd-when">
      <div class="kd-clock" id="kdClock" role="timer" aria-live="off">${clockHtml(d)}</div>
      <div class="kd-date"><span id="kdDate">${esc(longDate(d))}</span>${w ? `<span class="kd-weather">${icon(w.icon || 'cloud')}${esc(`${Math.round(w.temp)}° · ${w.text}`)}</span>` : ''}</div>
    </div>
    ${bin ? `<div class="kd-bin" role="status">${icon('bin', 'ic kd-bin__ic')}<span><strong>${esc(bin.title)}</strong>${bin.sub ? `<small>${esc(bin.sub)}</small>` : ''}</span></div>` : ''}`;
}
function card(id, ic, title, inner, side = '') {
  return `<section class="kd-card kd-card--${id}" aria-labelledby="kd-${id}-h"><h2 id="kd-${id}-h">${icon(ic)}<span>${esc(title)}</span>${side ? `<small>${side}</small>` : ''}</h2>${inner}</section>`;
}
function mealsHtml(d) {
  const focus = mealFocus(d); const meals = data.meals || {};
  const tiles = MEALS.map(([k, name]) => {
    const m = meals[k]; const big = k === focus;
    const dish = m && m.title ? esc(m.title) : 'Nothing planned yet';
    const note = m && m.note ? esc(m.note) : (m ? '' : 'Add meals on your phone');
    return `<div class="kd-meal${big ? ' is-focus' : ''}${m ? '' : ' is-empty'}">
      <span class="kd-meal__when">${big ? (focus === 'dinner' ? 'Tonight · ' : 'Now · ') : ''}${name}</span>
      <strong class="kd-meal__dish">${dish}</strong>${note ? `<span class="kd-meal__note">${note}</span>` : ''}</div>`;
  });
  // the focus tile goes first so it is always the big one at the top
  const order = MEALS.map(([k]) => k); const fi = order.indexOf(focus);
  const sorted = [tiles[fi], ...tiles.filter((_, i) => i !== fi)];
  return card('meals', 'meal', 'Today’s meals', `<div class="kd-meals">${sorted.join('')}</div>`, data.meals ? '' : '<span class="kd-soon">Coming soon</span>');
}
function choresHtml() {
  const { shown, more } = capList(data.chores, 5);
  const rows = shown.map((c) => `<li><button type="button" class="kd-chore${c.done ? ' is-done' : ''}" data-chore="${esc(c.id)}" aria-pressed="${c.done}">
      <span class="kd-tick" aria-hidden="true">${c.done ? icon('check', 'ic kd-tick__ic') : ''}</span><span class="kd-chore__t">${esc(c.title)}</span>${c.who ? `<span class="kd-who">${esc(c.who)}</span>` : ''}</button></li>`).join('');
  const body = shown.length ? `<ul class="kd-list kd-chores">${rows}</ul>${more ? `<p class="kd-more">+${more} more</p>` : ''}` : '<p class="kd-empty">No chores today.</p>';
  return card('chores', 'check', 'Chores today', body, esc(choresSummary(data.chores)));
}
function upcomingHtml() {
  const { shown } = capList(data.upcoming, 3);
  const body = shown.length ? `<ul class="kd-list kd-up">${shown.map((u) => `<li><span class="kd-up__t">${esc(u.day ? `${u.day} ${shortTime(u.time)}` : shortTime(u.time))}</span><span class="kd-up__l">${esc(u.label)}</span></li>`).join('')}</ul>`
    : '<p class="kd-empty">Nothing else today.</p>';
  return card('up', 'cal', 'Coming up', body);
}
function shoppingHtml() {
  const items = data.shopping || []; const left = items.filter((i) => !i.got).length;
  const sorted = [...items.filter((i) => !i.got), ...items.filter((i) => i.got)];
  const { shown, more } = capList(sorted, 7);
  const body = shown.length ? `<ul class="kd-list kd-shop">${shown.map((i) => `<li class="${i.got ? 'is-got' : ''}"><span class="kd-dot" aria-hidden="true"></span>${esc(i.name)}${i.got ? '<span class="sr-only"> (got it)</span>' : ''}</li>`).join('')}</ul>${more ? `<p class="kd-more">+${more} more</p>` : ''}`
    : '<p class="kd-empty">The list is empty.</p>';
  return card('shop', 'cart', 'Shopping list', body, left ? `${left} to get` : '');
}
function helpersHtml() {
  const kids = data.helpers;
  if (!kids || !kids.length) {
    const ph = ['Star chart for the kids', 'Ticked jobs earn stars'].map((t) => `<li>${icon('star', 'ic kd-star')}<span>${t}</span></li>`).join('');
    return card('kids', 'star', 'Little Helpers', `<ul class="kd-list kd-kids-ph">${ph}</ul>`, '<span class="kd-soon">Coming soon</span>');
  }
  const rows = kids.map((k) => `<li><span class="kd-kid">${esc(k.name)}</span><span class="kd-stars" aria-label="${k.stars} of ${k.goal} stars">${Array.from({ length: k.goal }, (_, i) => icon('star', `ic kd-star${i < k.stars ? ' is-on' : ''}`)).join('')}</span></li>`).join('');
  return card('kids', 'star', 'Little Helpers', `<ul class="kd-list kd-kids">${rows}</ul>`);
}

/* ---------- render ---------- */
function render() {
  const d = now();
  $('#kdHead').innerHTML = headerHtml(d);
  $('#kdGrid').innerHTML = `<div class="kd-col kd-col--meals">${mealsHtml(d)}</div>
    <div class="kd-col">${choresHtml()}${upcomingHtml()}</div>
    <div class="kd-col">${shoppingHtml()}${helpersHtml()}</div>`;
  $('#kdPlace').textContent = data.place || 'Our kitchen';
  $('#kdStatus').innerHTML = statusHtml();
}
function statusHtml() {
  const t = lastOk ? clockParts(lastOk) : null; const at = t ? `${t.hm}${t.ampm}` : '';
  if (status.kind === 'live') return '<span class="kd-live" aria-hidden="true"></span>Live · updated just now';
  if (status.kind === 'stale') return lastOk ? `<span class="kd-live is-off" aria-hidden="true"></span>Can’t reach Hivora · showing ${at}, trying again` : '<span class="kd-live is-off" aria-hidden="true"></span>Connecting to Hivora…';
  if (status.kind === 'save') return '<span class="kd-live is-warn" aria-hidden="true"></span>Couldn’t save that tick. Try again.';
  return '<span class="kd-live is-off" aria-hidden="true"></span>Sample data · sign in to Hivora on this device to see yours';
}

/* ---------- real data ---------- */
let loading = false;
async function refresh() {
  if (!conn || loading) return; loading = true;
  try {
    const real = await loadAll(conn, now());
    data = { ...data, ...real, place: data.place, weather: data.weather };
    lastOk = new Date(); status = { kind: 'live' };
  } catch (_) { status = { kind: 'stale' }; }
  finally { loading = false; }
  render();
}
async function refreshWeather() {
  if (!conn) return;
  try { const w = await loadWeather(data.home); if (w) { data.weather = w; render(); } } catch (_) { /* keep the last one */ }
}

/* the clock ticks every second but only repaints when the minute (or the day) changes */
let lastMin = '', lastDay = '', lastFocus = '';
function tick() {
  const d = now(); const key = `${d.getHours()}:${d.getMinutes()}`;
  if (key !== lastMin) {
    lastMin = key; const c = $('#kdClock'); if (c) c.innerHTML = clockHtml(d);
    const day = d.toDateString(); const f = mealFocus(d);
    if (day !== lastDay || f !== lastFocus) { lastDay = day; lastFocus = f; if (!conn && !fixedAt) data = fakeData(d); render(); }
  }
}

/* ---------- chores: tap to tick. Live: saved like the app (the screen updates first, and goes back if it can't save). ---------- */
const refocus = (id) => { const again = document.querySelector(`[data-chore="${CSS.escape(id)}"]`); if (again) again.focus({ preventScroll: true }); };
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-chore]'); if (!b) return;
  const c = (data.chores || []).find((x) => x.id === b.dataset.chore); if (!c) return;
  const want = !c.done;
  c.done = want; render(); refocus(c.id);
  if (!conn) return;                                         // sample data: this screen only
  const item = (data.household || []).find((x) => x.id === c.id); if (!item) return;
  try {
    const prev = undo.get(c.id);
    const saved = await setChoreDone(conn, item, want, ymd(now()), prev);
    if (want) undo.set(c.id, item); else undo.delete(c.id);
    data.household = data.household.map((x) => (x.id === saved.id ? saved : x));
    if (status.kind === 'save') status = { kind: 'live' };
  } catch (_) {
    c.done = !want; status = { kind: 'save' };
  }
  render(); refocus(c.id);
});

/* ---------- full screen ---------- */
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
const canFs = () => !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
function syncFs() {
  const b = $('#kdFull'); if (!b) return;
  const standalone = window.matchMedia && (matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches);
  b.hidden = !canFs() || (standalone && !fsEl());   // installed apps are already full screen; iPhone/iPad Safari has no API
  b.innerHTML = fsEl() ? `${icon('shrink')}Exit full screen` : `${icon('full')}Go full screen`;
}
$('#kdFull').addEventListener('click', async () => {
  try {
    if (fsEl()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else { const el = document.documentElement; await (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' }); }
  } catch (_) { /* the browser said no (e.g. not from a tap); F11 still works */ }
});
document.addEventListener('fullscreenchange', syncFs); document.addEventListener('webkitfullscreenchange', syncFs);

/* ---------- offline + updates: the display uses the app's own service worker, and updates itself (no one taps "Update") ---------- */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))) {
  navigator.serviceWorker.register('../service-worker.js', { scope: '../' }).then((reg) => {
    const take = (w) => w && w.postMessage({ type: 'SKIP_WAITING' });
    if (reg.waiting) take(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) take(w); }); });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);   // check hourly
  }).catch(() => {});
  // Reload only when a newer version takes over from an older one, not when the very first copy installs.
  let reloaded = false; const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}

applyTheme();
if (window.matchMedia) matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyTheme);
render(); syncFs(); tick(); setInterval(tick, 1000);
if (!params.has('sample')) {
  // Signed in on this device? (The sign-in is remembered under daymate:auth; reaching Supabase needs the internet.)
  let signedIn = false; try { signedIn = !!localStorage.getItem('daymate:auth'); } catch (_) { /* private mode */ }
  let started = false;
  const start = (c) => {
    if (started || !c) return; started = true; conn = c;
    refresh().then(refreshWeather);
    setInterval(refresh, 60 * 1000);                          // Stage 4 swaps this for live updates
    setInterval(refreshWeather, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    window.addEventListener('online', refresh);
  };
  const tryConnect = () => (window.__hivoraDisplayConn ? Promise.resolve(window.__hivoraDisplayConn) : connect()).then(start);
  if (signedIn || window.__hivoraDisplayConn) {
    data = { ...data, chores: [], upcoming: [], shopping: [], bin: null, weather: null };   // never mix sample items with real ones
    status = { kind: 'stale' }; render();
    tryConnect().then(() => { if (!started) { const t = setInterval(() => { if (started) clearInterval(t); else tryConnect(); }, 60 * 1000); window.addEventListener('online', tryConnect); } });
  } else { render(); }
}
window.HivoraDisplay = { get data() { return data; }, render };   // for tests
