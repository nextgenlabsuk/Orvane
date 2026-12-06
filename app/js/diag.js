/* ==========================================================================
   Orvane — js/diag.js
   Private, on-device diagnostics. Nothing here ever leaves the phone by itself.

   - Keeps the last 50 technical events (start-up, errors, going offline/online) in this browser only.
   - Records the KIND of problem, the file name and line number, and the app version. It never records error messages,
     task titles, names, notes, addresses, or anything the person typed.
   - "Copy diagnostics" in Settings → Help puts a short report on the clipboard. The person decides whether to paste
     it into an email to support. No network calls, no analytics, no database.
   ========================================================================== */
const KEY = 'daymate:diagnostics';
const MAX = 50;

export function cleanEvent(ev) {
  // Only short, known-safe fields survive. Anything else is dropped, so free text can't sneak in.
  const out = {};
  const str = (v, n) => (typeof v === 'string' ? v.replace(/[^\w .:/@+-]/g, '').slice(0, n) : '');
  out.t = typeof ev.t === 'string' ? ev.t.slice(0, 24) : '';
  out.type = str(ev.type, 20);
  if (ev.name) out.name = str(ev.name, 40);
  if (ev.file) out.file = str(String(ev.file).split(/[\\/]/).pop().split('?')[0], 40);
  if (Number.isFinite(ev.line)) out.line = ev.line | 0;
  if (Number.isFinite(ev.col)) out.col = ev.col | 0;
  if (ev.code) out.code = str(ev.code, 40);
  return out;
}

// Set by initDiag. Exported so other modules (and tests) can import them; window.DAYMATE is frozen so they can't hang off it.
export let recordNote = () => {};
export let buildReport = async () => '{}';
export let listEvents = () => [];

export function initDiag(DM) {
  const { safeLS } = DM.helpers;
  let events = [];
  try { const a = JSON.parse(safeLS.get(KEY) || '[]'); if (Array.isArray(a)) events = a.slice(-MAX).map(cleanEvent); } catch (_) { events = []; }

  function save() { try { safeLS.set(KEY, JSON.stringify(events)); } catch (_) { /* storage full or blocked: diagnostics are best-effort */ } }
  function record(ev) {
    try { events.push(cleanEvent({ t: new Date().toISOString(), ...ev })); if (events.length > MAX) events = events.slice(-MAX); save(); } catch (_) { /* never let diagnostics cause a problem */ }
  }

  window.addEventListener('error', (e) => record({ type: 'error', name: (e.error && e.error.name) || 'Error', file: e.filename, line: e.lineno, col: e.colno }));
  window.addEventListener('unhandledrejection', (e) => record({ type: 'rejection', name: (e.reason && e.reason.name) || typeof e.reason }));
  window.addEventListener('offline', () => record({ type: 'offline' }));
  window.addEventListener('online', () => record({ type: 'online' }));
  record({ type: 'start', code: DM.APP.version });

  async function report() {
    let cacheNames = []; let swState = 'unsupported';
    try { cacheNames = (await caches.keys()).filter((k) => k.startsWith('daymate-')); } catch (_) { /* not available */ }
    try { if ('serviceWorker' in navigator) swState = navigator.serviceWorker.controller ? 'controlling this page' : 'not controlling'; } catch (_) { /* ignore */ }
    return JSON.stringify({
      about: 'Orvane diagnostics. Technical details only: no tasks, names, notes or messages are included.',
      generated: new Date().toISOString(),
      app: { name: DM.APP.name, version: DM.APP.version },
      device: {
        userAgent: navigator.userAgent, language: navigator.language, online: navigator.onLine,
        installedApp: DM.helpers.isStandalone(), screen: `${window.screen.width}x${window.screen.height}`, pixelRatio: window.devicePixelRatio || 1,
      },
      serviceWorker: swState, caches: cacheNames,
      signedIn: !!DM.Account.user,
      events,
    }, null, 2);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* fall back below */ }
    try { const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } catch (_) { return false; }
  }

  DM.registerActions({
    'copy-diagnostics': async () => {
      const ok = await copy(await report());
      DM.UI.toast(ok ? 'Diagnostics copied. Paste them into an email to support.' : 'Couldn’t copy. Please try again.');
    },
  });
  recordNote = (code) => record({ type: 'note', code: String(code) });
  buildReport = report;
  listEvents = () => events.slice();
}
