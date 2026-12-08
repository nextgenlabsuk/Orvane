/* ==========================================================================
   Hivora — Share with a partner (Settings). Stage 2: the shopping list and the Household section (chores, key dates, notes).
   Two people can share a shopping list and household chores, key dates and notes. One makes a one-time code (valid 24 hours), the other types it in.
   Everything is decided by the database (see supabase/migrations/020_circles.sql); this file only asks and shows.
   If the database does not have sharing yet, the section explains that instead of failing.
   ========================================================================== */
import { session } from './session.js';

const ERRORS = {
  invalid_code: 'That code isn’t right, or it has expired. Ask for a new one.',
  too_many_attempts: 'Too many wrong tries. Please wait an hour and try again.',
  already_in_circle: 'You’re already sharing with someone. Leave that first.',
  circle_full: 'That circle already has two people.',
  not_signed_in: 'Please sign in first.',
};
export const prettyCode = (c) => { const s = String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); return s.length > 5 ? `${s.slice(0, 5)}-${s.slice(5)}` : s; };
export const sharingError = (code) => ERRORS[code] || 'Something went wrong. Please try again.';

export function initSharing(DM) {
  const { Account, UI, confirmDialog } = DM;
  const { $, esc, icon } = DM.helpers;
  let code = '';              // the code just made on this device (the server only ever shows it once)
  let joining = false, opening = false, busy = false, message = '';   // opening: switch flipped on, choosing invite or join

  async function rpc(name, args) {
    const client = session.client;
    if (!client) return { ok: false, error: 'not_signed_in' };
    try {
      const { data, error } = await client.rpc(name, args);
      if (error) return { ok: false, error: /could not find the function|PGRST202|404/i.test(`${error.code} ${error.message}`) ? 'unavailable' : 'failed' };
      return data && typeof data === 'object' ? data : { ok: true };
    } catch (_) { return { ok: false, error: 'failed' }; }
  }
  const refresh = async () => { if (session.sync) { await session.sync.refreshCircle(); await session.sync.sync(); } render(); };

  function render() {
    const host = $('#shareSection');
    if (!host) return;
    if (!Account.user) { host.innerHTML = ''; return; }
    const c = Account.circle;
    const others = c ? c.members.filter((m) => !m.me) : [];
    // One compact panel with a switch at the top (0.38.2). On = sharing (or waiting for a partner); turning it off asks first.
    const swRow = (o) => `<button type="button" class="row sp-switch share__sw" role="switch" aria-checked="${o.on}" data-action="${o.action}"><span class="row__icon row__icon--green">${icon('share')}</span><span class="row__text"><strong>${esc(o.title)}</strong><small>${esc(o.sub)}</small></span><span class="sw${o.on ? ' is-on' : ''}" aria-hidden="true"></span></button>`;
    const btnRow = (action, ic, title, sub) => `<button type="button" class="row" data-action="${action}"><span class="row__icon">${icon(ic)}</span><span class="row__text"><strong>${title}</strong>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
    let rows;
    if (c && others.length) {
      opening = false;
      rows = swRow({ on: true, action: 'share-leave', title: `Sharing with ${others[0].name || 'your partner'}`, sub: 'Shopping, household and more' })
        + `<details class="share__more"><summary>What’s shared?</summary><p>You share the shopping list and Household chores, key dates and notes, and can both add, tick off and remove things.${c.eventsBills ? ` Calendar events and bills${c.incomeShare ? ' and pay' : ''} are shared one at a time: switch on Share when you add or edit one.` : ''} Money and everything else stay private. A <span class="shared-dot" aria-hidden="true"></span> green dot marks what you share.</p></details>`;
    } else if (c) {
      opening = false;
      rows = swRow({ on: true, action: 'share-leave', title: 'Waiting for your partner', sub: code ? 'Give them this code. It works once, for 24 hours.' : 'Make a code to give them. Codes last 24 hours.' })
        + (code ? `<p class="share__code" id="shareCode" aria-live="polite">${esc(prettyCode(code))}</p>${btnRow('share-copy', 'copy', 'Copy the code', '')}` : '')
        + btnRow('share-invite', 'repeat', 'Make a new code', code ? 'The old one stops working' : '');
    } else {
      rows = swRow({ on: opening, action: opening ? 'share-close' : 'share-open', title: 'Share with a partner', sub: 'Shopping lists, household and more' })
        + (opening ? btnRow('share-invite', 'share', 'Invite someone', 'Get a one-time code to give them')
          + (joining ? `<div class="share__join" id="shareJoinForm"><label class="field__label" for="shareCodeInput">Their code</label>
          <div class="share__joinrow"><input class="input" id="shareCodeInput" type="text" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="14" placeholder="ABCDE-12345" aria-describedby="shareMsg"><button type="button" class="btn btn--primary" data-action="share-join-go">Join</button></div></div>`
            : btnRow('share-join-open', 'user', 'I have a code', 'Join someone else’s shared lists')) : '');
    }
    const html = `<h3 class="group-title sp-sec">Share with a partner</h3><div class="rows share">${rows}</div>${message ? `<p class="share__msg" id="shareMsg" role="status" aria-live="polite">${esc(message)}</p>` : '<p class="share__msg" id="shareMsg" role="status" aria-live="polite" hidden></p>'}`;
    if (host.dataset.html === html) return;                    // nothing changed: leave the screen (and anything being typed) alone
    const typed = $('#shareCodeInput'); const keep = typed ? { v: typed.value, focus: document.activeElement === typed } : null;
    host.dataset.html = html; host.innerHTML = html;
    if (keep) { const again = $('#shareCodeInput'); if (again) { again.value = keep.v; if (keep.focus) again.focus(); } }
    const field = $('#shareCodeInput');
    if (field) field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
  }

  async function invite() {
    if (busy) return; busy = true; message = '';
    const r = await rpc('circle_create_invite');
    busy = false;
    if (r.ok && r.code) { code = r.code; await refresh(); }
    else { message = r.error === 'unavailable' ? 'Sharing isn’t switched on yet.' : sharingError(r.error); render(); }
  }
  async function join() {
    if (busy) return;
    const input = $('#shareCodeInput'); const v = input ? input.value.trim() : '';
    if (!v) { message = 'Type the code they gave you.'; render(); return; }
    busy = true; message = '';
    const r = await rpc('circle_join', { p_code: v });
    busy = false;
    if (r.ok) { joining = false; code = ''; UI.toast('You’re now sharing your lists and household'); await refresh(); }
    else { message = r.error === 'unavailable' ? 'Sharing isn’t switched on yet.' : sharingError(r.error); render(); const i = $('#shareCodeInput'); if (i) { i.value = v; i.focus(); } }
  }
  async function leave() {
    const c = Account.circle; const waiting = c && c.members.length < 2;
    const yes = await confirmDialog(waiting
      ? { title: 'Turn off sharing?', message: 'The code will stop working.', okLabel: 'Turn off' }
      : { title: 'Stop sharing?', message: 'You’ll keep everything you added, and get a copy of the items your partner added. They keep their own items. Events, bills and pay you shared go back to being private to whoever added them. You’ll no longer see each other’s changes.', okLabel: 'Stop sharing' });
    if (!yes || busy) { render(); return; }      // Cancel: the switch stays on
    busy = true;
    const r = await rpc('circle_leave');
    busy = false; code = ''; message = '';
    if (r.ok) { opening = false; UI.toast(waiting ? 'Cancelled' : 'You’ve stopped sharing'); await refresh(); }
    else { message = sharingError(r.error); render(); }
  }
  async function copy() {
    const text = prettyCode(code);
    try { await navigator.clipboard.writeText(text); UI.toast('Code copied'); }
    catch (_) { UI.toast('Select the code and copy it'); }
  }

  DM.registerActions({
    'share-invite': () => invite(),
    'share-join-open': () => { joining = true; message = ''; render(); const i = $('#shareCodeInput'); if (i) i.focus(); },
    'share-open': () => { opening = true; message = ''; render(); },
    'share-close': () => { opening = false; joining = false; message = ''; render(); },
    'share-join-go': () => join(),
    'share-leave': () => leave(),
    'share-copy': () => copy(),
  });
  // The card lives on the main Settings screen (More). It is redrawn whenever that screen is drawn.
  let lastAsk = 0;
  window.addEventListener('daymate:hub-drawn', () => {
    joining = false; opening = false; render();
    if (session.sync && Date.now() - lastAsk > 5000) { lastAsk = Date.now(); session.sync.refreshCircle().then(render, () => {}); }   // at most every 5 s
  });
  DM.onRender(() => { if ($('#shareSection')) render(); });
}
