/* ==========================================================================
   Hivora — Kitchen displays on the phone (Stage 5).
   · Household page: a "Kitchen display" card (status + Set up display). Setting up = typing the 6-digit code the
     display shows (or scanning its QR code, which opens #/pair/<code> here with the code filled in).
   · Settings › Paired displays: rename, night hours (used by the display's night clock), remove.
   The database decides everything (supabase/migrations/026_kitchen_displays.sql); this file only asks and shows.
   If the database doesn't have displays yet, both places say so instead of failing.
   ========================================================================== */
import { session } from './session.js';
import { setPref } from './prefs.js';

const ERRORS = {
  invalid_code: 'That code isn’t right, or it has changed. Check the display for the current code.',
  too_many_attempts: 'Too many wrong codes. Please wait an hour and try again.',
  premium_required: 'The kitchen display is part of Hivora Premium. A Premium partner covers you too.',
  too_many_displays: 'You can pair up to 5 displays. Remove one in Settings › Paired displays first.',
  not_signed_in: 'Please sign in first.',
  unavailable: 'Kitchen display pairing isn’t switched on yet. It’s coming soon.',
};
export const pairError = (code) => ERRORS[code] || 'Something went wrong. Please try again.';
export const normaliseCode = (s) => String(s || '').replace(/\D/g, '').slice(0, 6);
export const minsToHm = (m) => { const n = Number(m); if (!Number.isFinite(n)) return ''; const h = Math.floor(n / 60) % 24, mm = n % 60; return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
export const hmToMins = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); if (!m) return null; const h = +m[1], mm = +m[2]; return h < 24 && mm < 60 ? h * 60 + mm : null; };
export function seenLabel(iso, now = Date.now()) {
  if (!iso) return 'Not used yet';
  const mins = Math.round((now - Date.parse(iso)) / 60000);
  if (!(mins >= 0)) return 'Not used yet';
  if (mins < 3) return 'Showing now';
  if (mins < 60) return `Last seen ${mins} min ago`;
  if (mins < 48 * 60) return `Last seen ${Math.round(mins / 60)} h ago`;
  return `Last seen ${Math.round(mins / 1440)} days ago`;
}
/** Step-by-step set-up for the common screens (shown on the phone). */
export function setupGuideHtml(address, esc = (s) => s) {
  const a = `<strong>${esc(address)}</strong>`;
  return `<details class="kd-guide"><summary>How to set up a tablet, laptop or TV</summary>
    <h4>Android tablet (best: Fully Kiosk Browser)</h4>
    <ol><li>Install <strong>Fully Kiosk Browser</strong> from the Play Store.</li><li>In its settings, set the Start URL to ${a}.</li><li>Turn on <strong>Keep screen on</strong>, then <strong>Kiosk mode</strong> so it can’t be closed.</li><li>Pair it with the code it shows.</li></ol>
    <h4>iPad</h4>
    <ol><li>Open ${a} in Safari, tap Share › <strong>Add to Home Screen</strong>, and open it from there.</li><li>Pair it with the code it shows.</li><li>Settings › Display &amp; Brightness › Auto-Lock › <strong>Never</strong> (or keep it plugged in).</li><li>To lock it to Hivora: Settings › Accessibility › <strong>Guided Access</strong> on, then triple-click the top (or Home) button in Hivora.</li></ol>
    <h4>Laptop, desktop or TV</h4>
    <ol><li>Open ${a} in Chrome or Edge and pair it.</li><li>Click <strong>Go full screen</strong> (or press F11), or install it from the address bar to open it like an app.</li></ol>
    <p class="fine">The screen stays on while the display is open, and dims to a night clock at the night hours you set here.</p></details>`;
}

/** The address people open on the display (shown without https://). */
export const displayAddress = (here = location.href) => new URL('../display/', new URL('.', here)).href.replace(/^https?:\/\//, '');

export function initDisplays(DM) {
  const { Account, UI, confirmDialog } = DM;
  const { $, esc, icon } = DM.helpers;
  const st = { list: null, unavailable: false, loading: false, open: false, busy: false, msg: '', code: '', name: 'Kitchen display' };

  const client = () => session.client;
  const missing = (error) => /could not find|PGRST202|PGRST205|42P01|does not exist|404/i.test(`${error && error.code} ${error && error.message}`);

  async function load() {
    const c = client(); if (!c || st.loading) return;
    st.loading = true;
    try {
      const { data, error } = await c.from('display_devices').select('id,name,night_start,night_end,created_at,last_seen_at').order('created_at', { ascending: true });
      if (error) { if (missing(error)) { st.unavailable = true; st.list = []; } }
      else { st.unavailable = false; st.list = data || []; }
    } catch (_) { /* offline: keep what we had */ }
    st.loading = false; draw();
  }

  /* ---------- Household card ---------- */
  function cardHtml() {
    const head0 = `<div class="hh-kd__top"><span class="hh-kd__ico">${icon('device')}</span><div><h2>Kitchen display</h2><p>Your day on a kitchen tablet, laptop or TV: chores, shopping and what’s coming up.</p></div></div>`;
    const head = head0;
    if (!Account.user) return `${head}<button type="button" class="btn btn--primary btn--sm" data-action="open-auth" data-mode="signin">Sign in to set one up</button>`;
    const list = st.list || [];
    if (Account.planKnown() && Account.getPlan() !== 'premium') {
      return `${head}<p class="hh-kd__prem">${icon('lock')}The kitchen display is part of Hivora Premium. A Premium partner covers you too.</p>
        <div class="hh-kd__row"><button type="button" class="btn btn--primary btn--sm" data-action="open-premium" data-feature="kitchen-display">See Premium</button>${list.length ? '<a class="btn btn--ghost btn--sm" href="#/more/displays">Manage displays</a>' : ''}</div>
        ${list.length ? `<p class="fine">${list.length === 1 ? 'Your display is' : 'Your displays are'} paused until Premium is on again. Nothing has been deleted.</p>` : ''}`;
    }
    const status = st.unavailable ? 'Coming soon' : st.list === null ? 'Checking…' : list.length ? `${list.length} paired · ${list.map((d) => d.name).join(', ')}` : 'Not set up yet';
    const form = st.open ? `<div class="hh-kd__form" id="hhKdForm">
        <p class="fine">On the tablet, laptop or TV, open <strong>${esc(displayAddress())}</strong>. It shows a 6-digit code. Scan its QR code with this phone, or type the code here.</p>
        <label class="field"><span class="field__label">Code on the display</span><input class="input hh-kd__code" id="hhKdCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" value="${esc(st.code)}"></label>
        <label class="field"><span class="field__label">Name it</span><input class="input" id="hhKdName" maxlength="40" value="${esc(st.name)}"></label>
        <p class="fine">It will show your chores, shopping list and calendar (no notes or settings, and Money only behind a PIN if you turn it on), and can tick chores and add shopping and events. Remove it any time in Settings.</p>
        ${setupGuideHtml(displayAddress(), esc)}
        <div class="hh-kd__btns"><button type="button" class="btn btn--primary" data-action="kd-approve"${st.busy ? ' disabled' : ''}>${st.busy ? 'Pairing…' : 'Pair display'}</button><button type="button" class="btn btn--ghost" data-action="kd-cancel">Cancel</button></div>
      </div>` : '';
    return `${head}<div class="hh-kd__row"><span class="hh-kd__status" id="hhKdStatus">${esc(status)}</span>
      ${st.open || st.unavailable ? '' : `<button type="button" class="btn btn--primary btn--sm" data-action="kd-setup">Set up display</button>`}
      ${list.length ? '<a class="btn btn--ghost btn--sm" href="#/more/displays">Manage</a>' : ''}</div>
      ${form}<p class="share__msg" id="hhKdMsg" role="status" aria-live="polite"${st.msg ? '' : ' hidden'}>${esc(st.msg)}</p>`;
  }
  function drawCard() {
    const host = $('#hhDisplay'); if (!host) return;
    const html = cardHtml();
    if (host.dataset.html === html) return;
    const typing = document.activeElement && ['hhKdCode', 'hhKdName'].includes(document.activeElement.id) ? document.activeElement.id : '';
    host.dataset.html = html; host.innerHTML = html;
    if (typing) { const el = document.getElementById(typing); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
  }

  /* ---------- Settings › Paired displays ---------- */
  function pageHtml() {
    if (!Account.user) return '<p class="fine">Sign in to pair a kitchen display.</p>';
    if (st.unavailable) return `<p class="fine">${esc(ERRORS.unavailable)}</p>`;
    if (st.list === null) return '<p class="fine" role="status">Checking…</p>';
    const rows = st.list.map((d) => `<div class="rows kd-dev" data-dev="${esc(d.id)}">
        <div class="kd-dev__head"><span class="row__icon row__icon--blue">${icon('device')}</span><label class="kd-dev__name"><span class="sr-only">Name</span><input class="input" data-kd-field="name" maxlength="40" value="${esc(d.name)}"></label></div>
        <p class="fine kd-dev__seen">${esc(seenLabel(d.last_seen_at))}</p>
        <div class="kd-dev__night"><span class="kd-dev__nl">Night clock</span><label>From <input class="input" type="time" data-kd-field="night_start" value="${minsToHm(d.night_start)}" aria-label="Night clock starts"></label><label>To <input class="input" type="time" data-kd-field="night_end" value="${minsToHm(d.night_end)}" aria-label="Night clock ends"></label></div>
        <button type="button" class="row row--danger" data-action="kd-remove" data-id="${esc(d.id)}"><span class="row__icon">${icon('trash')}</span><span class="row__text"><strong>Remove this display</strong><small>It stops showing your things straight away</small></span></button>
      </div>`).join('');
    return `${rows || '<p class="fine">No displays yet.</p>'}
      <div class="rows"><a class="row" href="#/household"><span class="row__icon">${icon('plus')}</span><span class="row__text"><strong>Set up a display</strong><small>From the Kitchen display card on Household</small></span>${icon('chevron', 'row__chev')}</a></div>
      <p class="fine">Night clock: between these times the display shows a dim clock (tap it to see everything for 2 minutes).</p>
      ${setupGuideHtml(displayAddress(), esc)}`;
  }
  function drawPage() { const host = $('#displaysPage'); if (!host) return; const html = pageHtml(); if (host.dataset.html === html) return; if (host.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; const km = host.querySelector('#kdMoney'); host.dataset.html = html; host.innerHTML = html; if (km) host.appendChild(km); }

  function draw() { drawCard(); drawPage(); const v = $('#displaysCount'); if (v) v.textContent = st.list && st.list.length ? String(st.list.length) : ''; }

  /* ---------- actions ---------- */
  async function approve() {
    const code = normaliseCode(($('#hhKdCode') || {}).value);
    const name = String(($('#hhKdName') || {}).value || '').trim().slice(0, 40) || 'Kitchen display';
    st.code = code; st.name = name;
    if (code.length !== 6) { st.msg = 'Type the 6-digit code shown on the display.'; draw(); const i = $('#hhKdCode'); if (i) i.focus(); return; }
    const c = client(); if (!c) { st.msg = pairError('not_signed_in'); draw(); return; }
    st.busy = true; st.msg = ''; draw();
    let r;
    try { const { data, error } = await c.rpc('display_pair_approve', { p_code: code, p_name: name }); r = error ? { ok: false, error: missing(error) ? 'unavailable' : 'failed' } : data; }
    catch (_) { r = { ok: false, error: 'failed' }; }
    st.busy = false;
    if (r && r.ok) { Object.assign(st, { open: false, code: '', name: 'Kitchen display', msg: '' }); UI.toast(`${name} paired. It will show your day in a few seconds.`); st.list = null; load(); }
    else { st.msg = pairError(r && r.error); draw(); }
  }
  async function update(id, patch) {
    const c = client(); if (!c) return;
    const { error } = await c.from('display_devices').update(patch).eq('id', id);
    if (error) UI.toast('Couldn’t save that. Try again.'); else { const d = (st.list || []).find((x) => x.id === id); if (d) Object.assign(d, patch); UI.toast('Saved'); }
  }
  async function remove(id) {
    const d = (st.list || []).find((x) => x.id === id);
    const yes = await confirmDialog({ title: 'Remove this display?', message: `${d ? d.name : 'It'} will stop showing your chores, shopping and calendar straight away. You can pair it again with a new code.`, okLabel: 'Remove' });
    if (!yes) return;
    const c = client(); if (!c) return;
    const { error } = await c.from('display_devices').delete().eq('id', id);
    if (error) { UI.toast('Couldn’t remove it. Try again.'); return; }
    st.list = (st.list || []).filter((x) => x.id !== id); UI.toast('Display removed'); draw();
  }

  DM.registerActions({
    'kd-setup': () => { st.open = true; st.msg = ''; draw(); const i = $('#hhKdCode'); if (i) i.focus(); },
    'kd-cancel': () => { Object.assign(st, { open: false, msg: '', code: '' }); draw(); },
    'kd-approve': () => approve(),
    'kd-remove': (el) => remove(el.dataset.id),
  });
  document.addEventListener('input', (e) => { if (e.target && e.target.id === 'hhKdCode') st.code = e.target.value; if (e.target && e.target.id === 'hhKdName') st.name = e.target.value; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && ['hhKdCode', 'hhKdName'].includes(e.target.id)) { e.preventDefault(); approve(); } });
  document.addEventListener('change', (e) => {
    const f = e.target && e.target.dataset && e.target.dataset.kdField; if (!f) return;
    const id = e.target.closest('[data-dev]').dataset.dev;
    if (f === 'name') { const v = e.target.value.trim().slice(0, 40); if (v) update(id, { name: v }); }
    else { const m = hmToMins(e.target.value); if (m !== null) update(id, { [f]: m }); }
  });

  /* The QR code on a display opens #/pair/<code>: go to Household with the code filled in. */
  function fromLink() {
    const m = /^#\/pair\/(\d{3}\s?\d{3})/.exec(decodeURIComponent(window.location.hash));
    if (!m) return;
    Object.assign(st, { open: true, code: normaliseCode(m[1]), msg: Account.user ? 'Check the name, then tap Pair display.' : 'Sign in first, then come back to this screen.' });
    setPref('hhTab', 'overview');                      // the Kitchen display card is on Household › Overview
    window.location.replace('#/household');
    setTimeout(() => { draw(); const b = $('#hhDisplay'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'center' }); }, 60);
  }
  fromLink(); window.addEventListener('hashchange', fromLink);

  let lastAsk = 0;
  const maybeLoad = () => {
    const uid = Account.user ? Account.user.id : '';
    if (uid !== st.uid) { st.uid = uid; st.list = null; st.unavailable = false; }      // signed in or out, or another account
    if (Account.user && client() && (st.list === null || Date.now() - lastAsk > 30000)) { lastAsk = Date.now(); load(); } };
  DM.onRender(() => { if ($('#hhDisplay') || $('#displaysPage')) { draw(); maybeLoad(); } });
  window.addEventListener('daymate:hub-drawn', () => { if ($('#displaysPage') || $('#displaysCount')) { draw(); maybeLoad(); } });
}
