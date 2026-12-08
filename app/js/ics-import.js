/* ==========================================================================
   Hivora — Import a calendar (.ics) from Settings > Data & backup.
   The file is read on this device and shown first; nothing is added until the person taps Import.
   ========================================================================== */
import { parseCalendar, buildPlan, LIMITS } from './ics-logic.js';

export function initIcsImport(DM) {
  const { Store, UI, Modal } = DM;
  const { $, esc, icon, todayStr } = DM.helpers;
  const pl = (n, one) => `${n} ${n === 1 ? one : one + 's'}`;
  let parsed = null, name = '', includePast = false;
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_) { return 'UTC'; } };

  function ensureModal() {
    if ($('#m-ics')) return;
    const m = document.createElement('div');
    m.className = 'modal'; m.id = 'm-ics'; m.hidden = true;
    m.innerHTML = `<div class="modal__scrim" data-action="close-modal"></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="icsTitle">
        <div class="sheet__head"><span class="sheet__grab" aria-hidden="true"></span></div>
        <div class="sheet__form">
          <div class="sheet__titlebar"><h2 id="icsTitle">Import a calendar</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('x')}</button></div>
          <div class="sheet__scroll" id="icsBody"></div>
          <div class="sheet__actions sheet__actions--stack">
            <button type="button" class="btn btn--primary btn--solid" id="icsGo" data-action="ics-go">Import</button>
            <button type="button" class="btn btn--ghost" data-action="close-modal">Cancel</button>
          </div>
        </div>
      </section>`;
    document.body.appendChild(m);
  }

  const existing = () => Store.state.reminders.filter((r) => r.kind === 'event' && !r.deletedAt).map((r) => ({ title: r.title, date: r.date, time: r.time || '' }));
  const plan = () => buildPlan(parsed, { today: todayStr(), existing: existing(), includePast });
  const nice = (d) => { try { return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) === todayStr().slice(0, 4) ? undefined : 'numeric' }); } catch (_) { return d; } };

  function draw() {
    const p = plan(); const body = $('#icsBody'); const go = $('#icsGo'); if (!body || !go) return;
    const notes = [];
    if (p.duplicates) notes.push(`${pl(p.duplicates, 'event')} already in Hivora ${p.duplicates === 1 ? 'was' : 'were'} left out.`);
    if (p.cancelled) notes.push(`${pl(p.cancelled, 'cancelled event')} left out.`);
    if (p.past && !includePast) notes.push(`${pl(p.past, 'past event')} left out.`);
    if (p.expanded) notes.push(`${pl(p.expanded, 'repeating event')} written out as separate dates for the next year.`);
    if (p.unsupported) notes.push(`${pl(p.unsupported, 'repeat')} too unusual to copy (like “second Tuesday”), so only the first date came in.`);
    if (p.tzUnknown) notes.push(`${pl(p.tzUnknown, 'time')} in a time zone Hivora doesn’t know, so the clock time is used as written.`);
    if (p.truncated) notes.push(`Very long files are cut off at ${LIMITS.events} events.`);
    const list = p.items.slice(0, 6).map((i) => `<li class="ics__item"><strong>${esc(i.title)}</strong><small>${esc(nice(i.date))}${i.time ? ' · ' + esc(i.time) : ' · all day'}${i.repeat ? ' · repeats ' + esc(i.repeat) : ''}</small></li>`).join('');
    body.innerHTML = `<p class="ics__lead">${name ? `<strong>${esc(name)}</strong><br>` : ''}Found ${pl(p.found, 'event')} in the file. <strong>${pl(p.items.length, 'event')}</strong> will be added to your planner.</p>
      ${p.items.length ? `<ul class="ics__list">${list}</ul>${p.items.length > 6 ? `<p class="ics__more">…and ${p.items.length - 6} more</p>` : ''}` : ''}
      <label class="ics__check"><input type="checkbox" id="icsPast" ${includePast ? 'checked' : ''}> Include events that have already happened</label>
      ${notes.map((n) => `<p class="ics__note">${esc(n)}</p>`).join('')}
      <p class="ics__note">The file is read on your device. Nothing is added until you tap Import.</p>`;
    go.disabled = p.items.length === 0; go.textContent = p.items.length ? `Import ${pl(p.items.length, 'event')}` : 'Nothing to import';
  }

  function showError(msg) {
    ensureModal(); parsed = null;
    $('#icsBody').innerHTML = `<p class="ics__lead">${esc(msg)}</p>`;
    const go = $('#icsGo'); go.disabled = true; go.textContent = 'Import';
    Modal.open('m-ics');
  }

  async function onFile(file) {
    if (!file) return;
    if (file.size > LIMITS.bytes) return showError('That file is too big (over 2 MB). Try exporting a shorter date range from your calendar app.');
    let text = '';
    try { text = await file.text(); } catch (_) { return showError('Couldn’t read that file. Please try again.'); }
    const p = parseCalendar(text, tz());
    if (!/BEGIN:VCALENDAR/i.test(text) || !p.events.length) return showError(/BEGIN:VCALENDAR/i.test(text) ? 'No events were found in that calendar.' : 'That doesn’t look like a calendar (.ics) file.');
    ensureModal(); parsed = p; name = p.calendarName || ''; includePast = false; draw(); Modal.open('m-ics');
  }

  function pick() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.ics,.ical,text/calendar'; input.style.display = 'none'; input.id = 'icsFile';
    input.addEventListener('change', () => { const f = input.files && input.files[0]; input.remove(); onFile(f); });
    document.body.appendChild(input); input.click();
  }

  function doImport() {
    if (!parsed) return;
    const p = plan(); if (!p.items.length) return;
    p.items.forEach((i) => Store.add('reminders', { title: i.title, kind: 'event', category: 'personal', repeat: i.repeat, important: false, date: i.date, time: i.time, note: i.note, location: i.location, organisation: '', building: '', phone: '', parking: '', done: false }));
    Modal.close('m-ics'); parsed = null;
    UI.toast(`Added ${pl(p.items.length, 'event')} to your planner`);
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-action="ics-import"], [data-action="ics-go"]');
    if (!t) return;
    e.preventDefault();
    if (t.dataset.action === 'ics-import') pick(); else doImport();
  });
  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'icsPast') { includePast = e.target.checked; draw(); } });
}
