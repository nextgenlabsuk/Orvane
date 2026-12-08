/* ==========================================================================
   Hivora — Kitchen Display pairing screen (Stage 5).
   The display makes its own long random secret and keeps it on this device. It shows a 6-digit code and a QR code;
   someone signed in to Hivora approves it on their phone. No password is ever typed on the display.
   The secret only ever leaves the device to call the display_* database functions (which store just its hash).
   ========================================================================== */
import { rpc } from './display-data.js';
import { qrSvg } from './qr.js';

export const TOKEN_KEY = 'hivora:display-token';

export function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; } }
export function forgetToken() { try { localStorage.removeItem(TOKEN_KEY); } catch (_) { /* private mode */ } }
export function makeToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');   // 43 characters
}
function savedOrNewToken() {
  let t = getToken();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(t)) { t = makeToken(); try { localStorage.setItem(TOKEN_KEY, t); } catch (_) { /* private mode: lasts until reload */ } }
  return t;
}
export const spacedCode = (c) => `${String(c).slice(0, 3)} ${String(c).slice(3)}`;
/** The link in the QR code: opens Hivora on the phone with the code filled in. */
export const pairLink = (code, here = location.href) => new URL(`../#/pair/${code}`, here).href;

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Show the pairing screen until this display is approved, then call onPaired(token). */
export function showPairing(host, onPaired) {
  const token = savedOrNewToken();
  let code = '', expires = 0, timer = 0, poll = 0, stopped = false;
  const stop = () => { stopped = true; clearTimeout(timer); clearInterval(poll); };

  function draw(state, msg = '') {
    if (stopped) return;
    const mins = expires ? Math.max(1, Math.ceil((expires - Date.now()) / 60000)) : 0;
    host.hidden = false;
    host.innerHTML = `<div class="kd-pair__box">
      <img class="kd-pair__logo" src="../assets/logo-mark.svg" alt="" width="56" height="56">
      <h1>Set up this kitchen display</h1>
      ${state === 'code' ? `<div class="kd-pair__main">
        <div class="kd-pair__qr">${qrSvg(pairLink(code), { label: 'QR code to pair this display' })}</div>
        <div class="kd-pair__how">
          <p class="kd-pair__step"><strong>Scan the code with your phone’s camera</strong>, or open Hivora on your phone, go to <strong>Household › Kitchen display</strong>, and type:</p>
          <p class="kd-pair__code" id="kdPairCode" aria-label="Code ${esc(code.split('').join(' '))}">${esc(spacedCode(code))}</p>
          <p class="kd-pair__fine">This code changes in <span id="kdPairMins">${mins}</span> min. You don’t need to sign in here.</p>
        </div></div>`
        : `<p class="kd-pair__msg" role="status">${esc(msg)}</p>`}
      <p class="kd-pair__links"><a href="?sample">See it with sample data</a></p>
    </div>`;
  }

  async function begin() {
    if (stopped) return;
    clearInterval(poll);
    try {
      const r = await rpc('display_pair_start', { p_token: token });
      if (r && r.ok && r.paired) { stop(); onPaired(token); return; }
      if (!r || !r.ok || !r.code) throw new Error((r && r.error) || 'offline');
      code = r.code; expires = Date.parse(r.expires_at) || Date.now() + 10 * 60000;
      draw('code');
      poll = setInterval(check, 3000);
      timer = setTimeout(begin, Math.max(30000, expires - Date.now() - 5000));   // a fresh code just before this one runs out
    } catch (e) {
      draw('msg', e.message === 'unavailable' ? 'Kitchen display pairing isn’t switched on yet. It’s coming soon.' : 'Can’t reach Hivora. Check the internet connection. Trying again…');
      timer = setTimeout(begin, e.message === 'unavailable' ? 5 * 60000 : 15000);
    }
  }
  let checking = false;
  async function check() {
    if (checking || stopped) return; checking = true;
    try {
      const r = await rpc('display_pair_status', { p_token: token });
      if (r && r.ok && r.state === 'paired') { stop(); host.hidden = true; host.innerHTML = ''; onPaired(token); }
      else if (r && r.ok && r.state === 'expired') begin();
      else if (expires) { const el = host.querySelector('#kdPairMins'); if (el) el.textContent = String(Math.max(1, Math.ceil((expires - Date.now()) / 60000))); }
    } catch (_) { /* keep showing the code; try again in a moment */ }
    finally { checking = false; }
  }
  draw('msg', 'Getting a code…');
  begin();
  return stop;
}
