/* ==========================================================================
   Orvane — Search everything + calendar export (.ics)
   Search reads the same Store as every other screen (nothing leaves the device). Calendar export builds a standard
   .ics file from your dated tasks, reminders and appointments, so it can be opened in Apple, Google or Outlook calendar.
   ========================================================================== */
const pad = (n) => String(n).padStart(2, '0');

/* ---------- pure helpers (tested in tests/search_test.mjs) ---------- */
export function searchStore(state, query, limit = 40) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hit = (...parts) => { const hay = parts.filter(Boolean).join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); };
  const out = [];
  for (const t of state.tasks || []) if (hit(t.title, t.category)) out.push({ type: 'task', id: t.id, title: t.title, sub: `${t.completed ? 'Done' : 'Task'}${t.date ? ' · ' + t.date : ''}`, date: t.date || '' });
  for (const r of state.reminders || []) if (hit(r.title, r.note, r.location, r.organisation, r.building, r.phone)) out.push({ type: r.kind === 'event' ? 'event' : 'reminder', id: r.id, title: r.title, sub: `${r.kind === 'event' ? 'Appointment' : 'Reminder'}${r.date ? ' · ' + r.date : ''}${r.time ? ' ' + r.time : ''}`, date: r.date || '' });
  for (const s of state.shopping || []) if (hit(s.name, s.category)) out.push({ type: 'shopping', id: s.id, title: s.name, sub: s.checked ? 'Shopping · ticked off' : 'Shopping list', date: '' });
  for (const h of state.household || []) if (hit(h.title, h.text, h.name, h.label)) out.push({ type: 'household', id: h.id, title: h.title || h.name || h.label || 'Household', sub: 'Household', date: '' });
  for (const m of state.memories || []) if (hit(m.title, m.content)) out.push({ type: 'memory', id: m.id, title: m.title || String(m.content || '').slice(0, 60), sub: 'Memory', date: '' });
  return out.slice(0, limit);
}

const esc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line) => { const parts = []; let s = line; while (s.length > 74) { parts.push(s.slice(0, 74)); s = ' ' + s.slice(74); } parts.push(s); return parts.join('\r\n'); };
const ymd = (d) => d.replace(/-/g, '');
export function buildIcs(state, now = new Date()) {
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Orvane//Planner//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Orvane'];
  const add = (uid, date, time, summary, desc, loc) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return;
    L.push('BEGIN:VEVENT', `UID:${uid}@orvane.app`, `DTSTAMP:${stamp}`);
    if (/^\d{2}:\d{2}$/.test(time || '')) {
      const [h, m] = time.split(':').map(Number); const end = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8), h + 1, m));
      L.push(`DTSTART:${ymd(date)}T${pad(h)}${pad(m)}00`, `DTEND:${end.getUTCFullYear()}${pad(end.getUTCMonth() + 1)}${pad(end.getUTCDate())}T${pad(end.getUTCHours())}${pad(end.getUTCMinutes())}00`);
    } else {
      const nx = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8) + 1));
      L.push(`DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${nx.getUTCFullYear()}${pad(nx.getUTCMonth() + 1)}${pad(nx.getUTCDate())}`);
    }
    L.push(`SUMMARY:${esc(summary)}`); if (desc) L.push(`DESCRIPTION:${esc(desc)}`); if (loc) L.push(`LOCATION:${esc(loc)}`); L.push('END:VEVENT');
  };
  for (const r of state.reminders || []) if (!r.done) add(r.id, r.date, r.time, r.title || 'Reminder', [r.note, r.phone && `Tel: ${r.phone}`, r.parking && `Parking: ${r.parking}`].filter(Boolean).join('\n'), r.location);
  for (const t of state.tasks || []) if (!t.completed) add(t.id, t.date, t.time, `Task: ${t.title || ''}`, '', '');
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/* ---------- UI ---------- */
export function initSearch(DM) {
  const { Store, Modal, UI } = DM; const { esc: h, icon, todayStr } = DM.helpers;
  const topbar = document.querySelector('.topbar__actions'); if (!topbar) return;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'bell'; btn.id = 'searchBtn'; btn.setAttribute('aria-label', 'Search'); btn.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-search"/></svg>`;
  topbar.prepend(btn);
  const modal = document.createElement('div');
  modal.className = 'modal'; modal.id = 'm-search'; modal.hidden = true;
  modal.innerHTML = `<div class="modal__scrim" data-action="close-modal"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="searchTitle">
      <div class="sheet__head"><span class="sheet__grab" aria-hidden="true"></span>
        <div class="sheet__titlebar"><h2 id="searchTitle">Search</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('x')}</button></div></div>
      <div class="sheet__body">
        <input class="input" id="searchInput" type="search" placeholder="Search tasks, appointments, lists, notes…" autocomplete="off" enterkeyhint="search" aria-label="Search">
        <ul class="rows search-results" id="searchResults" aria-live="polite"></ul>
      </div></section>`;
  document.body.appendChild(modal);
  const input = modal.querySelector('#searchInput'), list = modal.querySelector('#searchResults');
  const ICON = { task: 'check', event: 'calendar', reminder: 'bell', shopping: 'basket', household: 'home', memory: 'sparkles' };
  const draw = () => {
    const q = input.value.trim();
    if (!q) { list.innerHTML = `<li class="search-hint fine">Type to search across everything you’ve saved.</li>`; return; }
    const res = searchStore(Store.state, q);
    list.innerHTML = res.length ? res.map((r, i) => `<li><button type="button" class="row" data-search="${i}"><span class="row__icon">${icon(ICON[r.type] || 'check')}</span><span class="row__text"><strong>${h(r.title)}</strong><small>${h(r.sub)}</small></span></button></li>`).join('') : `<li class="search-hint fine">Nothing found for “${h(q)}”.</li>`;
    list._res = res;
  };
  const go = (r) => {
    Modal.close('m-search');
    setTimeout(() => {
      if (r.type === 'task') DM.views.openTaskSheet(r.id);
      else if (r.type === 'event' || r.type === 'reminder') DM.views.openReminderSheet(r.id);
      else if (r.type === 'shopping') { const b = document.createElement('button'); b.dataset.action = 'open-shopping'; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); }
      else if (r.type === 'household') location.hash = '#/household';
      else location.hash = '#/more/memory';
    }, 250);
  };
  btn.addEventListener('click', () => { input.value = ''; draw(); Modal.open('m-search', { focus: '#searchInput' }); });
  input.addEventListener('input', draw);
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-search]'); if (b && list._res) go(list._res[+b.dataset.search]); });
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); btn.click(); } });

  DM.registerActions({
    'export-ics': () => {
      const ics = buildIcs(Store.state);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = `orvane-calendar-${todayStr()}.ics`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      UI.toast('Calendar file saved');
    },
  });
}
