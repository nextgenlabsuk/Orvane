/* ==========================================================================
   Hivora — appearance (Auto / Light / Dark)
   The choice lives on this device only (localStorage). An inline script in index.html applies it
   before the first paint so there's no flash; this module keeps it in step with the phone's setting
   and the Settings control.
   ========================================================================== */
const KEY = 'daymate:theme';
const COLORS = { light: '#f2f7f5', dark: '#08141a' };
const read = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' || v === 'auto' ? v : 'dark'; } catch (_) { return 'dark'; } };
const write = (v) => { try { localStorage.setItem(KEY, v); } catch (_) { /* applies for this visit only */ } };
const prefersLight = () => !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
export const resolve = (pref) => (pref === 'light' || (pref === 'auto' && prefersLight()) ? 'light' : 'dark');

export function applyTheme(pref = read()) {
  const t = resolve(pref);
  document.documentElement.dataset.theme = t;
  document.documentElement.dataset.themePref = pref;
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', COLORS[t]);
  const cs = document.querySelector('meta[name="color-scheme"]'); if (cs) cs.setAttribute('content', t);
  return t;
}

export function initTheme(DM) {
  applyTheme();
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => { if (read() === 'auto') applyTheme('auto'); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  /* Header sun/moon button: flips Day <-> Night through the same radio the Settings control uses, so the choice syncs like any other. */
  const tog = document.getElementById('themeToggle'), togUse = document.getElementById('themeToggleUse');
  const paintToggle = () => {
    if (!tog) return; const night = document.documentElement.dataset.theme !== 'light';
    tog.setAttribute('aria-label', night ? 'Switch to day mode' : 'Switch to night mode'); tog.title = night ? 'Day mode' : 'Night mode';
    if (togUse) togUse.setAttribute('href', night ? '#i-sun' : '#i-moon');
  };
  if (tog) {
    tog.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      const r = document.querySelector('#themeSeg input[name="theme"][value="' + next + '"]');
      if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } else setThemePref(next);
    });
    new MutationObserver(paintToggle).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    paintToggle();
  }
  const radios = () => [...document.querySelectorAll('#themeSeg input[name="theme"]')];
  const show = () => { const v = read(); radios().forEach((r) => { r.checked = r.value === v; }); };
  document.addEventListener('change', (e) => {
    if (e.target && e.target.name === 'theme' && e.target.closest('#themeSeg')) { write(e.target.value); applyTheme(e.target.value); }
  });
  if (DM && DM.onSettingsOpen) DM.onSettingsOpen(show);
  show();
}

export const getThemePref = read;
export const setThemePref = (v) => { const t = v === 'light' || v === 'dark' ? v : 'auto'; write(t); applyTheme(t); };
