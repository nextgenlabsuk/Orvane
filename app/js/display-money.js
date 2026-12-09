/* ==========================================================================
   Hivora — Money on the kitchen display (0.56.0), the phone's side.
   Settings › Paired displays › "Money on the display": turn it on with a 4-digit PIN, change the PIN, or turn it off.
   While it's on, this phone saves five figures for the money month you're in (Money in, Bills, Spending, Left,
   Spare after budget) whenever they change. Nothing else from Money leaves the phone.
   The database keeps only a salted hash of the PIN and checks it itself (supabase/migrations/030_display_money.sql).
   ========================================================================== */
import { session } from './session.js';
import { readP } from './look.js';
import { amountMap, inheritAmounts, payCfg, displayFigures } from './money-logic.js';

const LAST_KEY = 'hivora:kdm-last';   // the figures last saved from this phone (so we only save when they change)
export const pinOk = (s) => /^[0-9]{4}$/.test(String(s || ''));
const MSG = { bad_pin: 'The PIN needs to be 4 numbers.', not_signed_in: 'Please sign in first.', unavailable: 'Money on the display isn’t switched on yet. It’s coming soon.', failed: 'Something went wrong. Check your connection and try again.' };

export function initDisplayMoney(DM) {
  const { Store, Account, Entitlements, UI, confirmDialog } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const st = { enabled: null, unavailable: false, form: false, busy: false, msg: '', uid: '' };
  const client = () => session.client;
  const missing = (error) => /could not find|PGRST202|PGRST205|42883|does not exist|404/i.test(`${error && error.code} ${error && error.message}`);
  async function call(name, args = {}) {
    const c = client(); if (!c) return { ok: false, error: 'not_signed_in' };
    try { const { data, error } = await c.rpc(name, args); if (error) return { ok: false, error: missing(error) ? 'unavailable' : 'failed' }; return data || { ok: false, error: 'failed' }; }
    catch (_) { return { ok: false, error: 'failed' }; }
  }

  /* ---------- the figures ---------- */
  function figures() {
    const P = readP(DM), items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items));
    return displayFigures(items, Store.state.reminders.filter((r) => r.kind === 'bill'), amounts, todayStr(), payCfg({ day: P.payDay, end: P.payEnd, dates: P.payDates }), Entitlements.has('budgeting'));
  }
  const lastSaved = () => { try { return localStorage.getItem(LAST_KEY) || ''; } catch (_) { return ''; } };
  const remember = (s) => { try { if (s) localStorage.setItem(LAST_KEY, s); else localStorage.removeItem(LAST_KEY); } catch (_) { /* fine */ } };
  let pushTimer = 0, pushing = false;
  async function push(force = false) {
    if (!st.enabled || !client() || pushing) return;
    const f = figures(), key = `${Account.user ? Account.user.id : ''}|${JSON.stringify(f)}`;
    if (!force && key === lastSaved()) return;
    pushing = true;
    const r = await call('money_display_put', { p_figures: f });
    pushing = false;
    if (r.ok) remember(key);
    else if (r.error === 'off') { st.enabled = false; remember(''); draw(); }
  }
  const pushSoon = () => { clearTimeout(pushTimer); pushTimer = setTimeout(() => push(), 3000); };

  /* ---------- Settings › Paired displays ---------- */
  function html() {
    if (!Account.user) return '';
    const head = `<h3 class="kdm__h">${icon('lock')} Money on the display</h3>`;
    if (st.unavailable) return `${head}<p class="fine">${esc(MSG.unavailable)}</p>`;
    if (st.enabled === null) return `${head}<p class="fine" role="status">Checking…</p>`;
    const form = st.form ? `<div class="kdm__form">
        <label class="field"><span class="field__label">Pick a 4-number PIN</span><input class="input kdm__pin" id="kdmPin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]*"></label>
        <label class="field"><span class="field__label">Type it again</span><input class="input kdm__pin" id="kdmPin2" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]*"></label>
        <p class="fine">Don’t use your bank card PIN. Anyone who knows it can see these figures on the display.</p>
        <div class="hh-kd__btns"><button type="button" class="btn btn--primary" data-action="kdm-save"${st.busy ? ' disabled' : ''}>${st.busy ? 'Saving…' : 'Save PIN'}</button><button type="button" class="btn btn--ghost" data-action="kdm-cancel">Cancel</button></div>
      </div>` : '';
    const msg = `<p class="share__msg" id="kdmMsg" role="status" aria-live="polite"${st.msg ? '' : ' hidden'}>${esc(st.msg)}</p>`;
    if (!st.enabled) {
      return `${head}<p class="fine">Add a locked Money button to your kitchen displays. With your PIN it shows Money in, Bills, Spending, Left and Spare for this month. No bill names, nothing else.</p>
        ${st.form ? form : '<div class="rows"><button type="button" class="row" data-action="kdm-on"><span class="row__icon">' + icon('lock') + '</span><span class="row__text"><strong>Turn on with a PIN</strong><small>The kids see a locked button, not your money</small></span></button></div>'}${msg}`;
    }
    return `${head}<p class="fine">On. Your kitchen displays have a locked Money button. 5 wrong PINs locks it for 15 minutes. It hides itself again after a minute.</p>
      ${st.form ? form : `<div class="rows">
        <button type="button" class="row" data-action="kdm-on"><span class="row__icon">${icon('lock')}</span><span class="row__text"><strong>Change PIN</strong></span></button>
        <button type="button" class="row row--danger" data-action="kdm-off"><span class="row__icon">${icon('trash')}</span><span class="row__text"><strong>Turn off</strong><small>Removes the Money button from your displays</small></span></button></div>`}${msg}`;
  }
  function draw() {
    const page = $('#displaysPage'); if (!page) return;
    let host = $('#kdMoney');
    if (!host) { host = document.createElement('div'); host.id = 'kdMoney'; host.className = 'kdm'; page.appendChild(host); }
    const h = html(); if (host.dataset.html === h) return;
    if (host.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // don't wipe a PIN being typed
    host.dataset.html = h; host.innerHTML = h;
  }
  async function load() {
    const r = await call('money_display_status');
    if (r.ok) { st.enabled = !!r.enabled; st.unavailable = false; if (st.enabled) push(); }
    else if (r.error === 'unavailable') { st.unavailable = true; st.enabled = false; }
    draw();
  }
  async function save() {
    const a = ($('#kdmPin') || {}).value || '', b = ($('#kdmPin2') || {}).value || '';
    if (!pinOk(a)) { st.msg = MSG.bad_pin; return redraw('#kdmPin'); }
    if (a !== b) { st.msg = 'Those two PINs don’t match. Try again.'; return redraw('#kdmPin2'); }
    st.busy = true; st.msg = ''; redraw();
    const r = await call('money_display_set_pin', { p_pin: a });
    st.busy = false;
    if (!r.ok) { st.msg = MSG[r.error] || MSG.failed; return redraw(); }
    const was = st.enabled; st.enabled = true; st.form = false; st.msg = '';
    redraw(); await push(true);
    UI.toast(was ? 'PIN changed' : 'Money is on your kitchen displays, behind your PIN');
  }
  function redraw(focus) { const host = $('#kdMoney'); if (host) host.dataset.html = ''; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); draw(); if (focus) { const el = $(focus); if (el) el.focus(); } }
  async function off() {
    const yes = await confirmDialog({ title: 'Turn off Money on the display?', message: 'The Money button disappears from your kitchen displays, and the PIN and saved figures are deleted.', okLabel: 'Turn off' });
    if (!yes) return;
    const r = await call('money_display_off');
    if (!r.ok) { UI.toast(MSG[r.error] || MSG.failed); return; }
    st.enabled = false; remember(''); redraw(); UI.toast('Money removed from your displays');
  }

  DM.registerActions({
    'kdm-on': () => { st.form = true; st.msg = ''; redraw('#kdmPin'); },
    'kdm-cancel': () => { st.form = false; st.msg = ''; redraw(); },
    'kdm-save': () => save(),
    'kdm-off': () => off(),
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && ['kdmPin', 'kdmPin2'].includes(e.target.id)) { e.preventDefault(); save(); } });

  let lastAsk = 0;
  function tickle() {
    const uid = Account.user ? Account.user.id : '';
    if (uid !== st.uid) { st.uid = uid; st.enabled = null; st.unavailable = false; st.form = false; st.msg = ''; lastAsk = 0; }
    if (!uid || !client()) return;
    if (st.enabled === null && Date.now() - lastAsk > 30000) { lastAsk = Date.now(); load(); }
    else if (st.enabled) pushSoon();
  }
  DM.onRender(() => { tickle(); if ($('#displaysPage')) draw(); });
  window.addEventListener('daymate:hub-drawn', () => { if ($('#displaysPage')) draw(); });
  window.HivoraDisplayMoney = { figures, push: () => push(true), get state() { return st; } };   // for tests
}
