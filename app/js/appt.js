/* DAYMATE — appointment detail sheet: structured details with Call, Google Maps, Apple Maps and Copy address. */
import { sections, telHref, addressText } from './appt-logic.js';

export function initAppt(DM) {
  const { Store, Modal, UI } = DM; const { esc, icon, longDate, mapUrls } = DM.helpers;
  let openId = '';
  const body = () => document.getElementById('apptBody');

  function html(it) {
    const when = `${longDate(DM.helpers.parseDate(it.date))}${it.time ? ` · ${it.time}` : ' · all day'}`;
    const tel = telHref(it.phone); const u = it.location ? mapUrls(it.location) : null;
    const sec = sections(it).map((s) => `<section class="ad-sec ad-sec--${s.key}"><h3>${esc(s.label)}</h3>${s.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</section>`).join('');
    const btns = [
      tel ? `<a class="btn btn--primary" href="${esc(tel)}">${icon('phone')} Call</a>` : '',
      u ? `<a class="btn btn--ghost" href="${esc(u.google)}" target="_blank" rel="noopener noreferrer">${icon('pin')} Google Maps</a><a class="btn btn--ghost" href="${esc(u.apple)}" target="_blank" rel="noopener noreferrer">${icon('pin')} Apple Maps</a>` : '',
      it.location ? `<button type="button" class="btn btn--ghost" data-action="appt-copy">${icon('copy')} Copy address</button>` : '',
    ].join('');
    return `<h3 class="ad-title">${esc(it.title)}</h3><p class="ad-when">${icon('calendar')} ${esc(when)}</p>${sec}
      ${btns ? `<div class="ad-btns">${btns}</div>` : ''}
      <div class="ad-foot"><button type="button" class="btn btn--ghost" data-action="appt-edit">Edit appointment</button></div>`;
  }
  function open(id) {
    const it = Store.get('reminders', id); if (!it || it.kind !== 'event') return;
    openId = id; body().innerHTML = html(it); Modal.open('m-appt');
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* fall back below */ }
    try { const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } catch (_) { return false; }
  }
  DM.registerActions({
    'appt-open': (el) => open(el.dataset.id),
    'appt-copy': async () => { const it = Store.get('reminders', openId); const ok = it && await copy(addressText(it)); UI.toast(ok ? 'Address copied' : 'Couldn’t copy. Press and hold the address instead.'); },
    'appt-edit': () => { const id = openId; Modal.close('m-appt'); setTimeout(() => DM.views.openReminderSheet(id), 250); },
  });
}
