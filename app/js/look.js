/* ==========================================================================
   Orvane — Personalisation (themes, accent colour, backgrounds)
   The look lives in Store.state.settings.personalisation (so it syncs with the account like the other settings and works signed
   out) and is mirrored to localStorage so the page can be painted in the right colours before any script runs (see index.html).
   Colours are CSS custom properties set on <html>; nothing here touches the Liquid Glass structure, it only changes tokens.
   ========================================================================== */
import { PALETTES, PALETTE_IDS, BACKGROUNDS, BG_IDS, ACCENT_SWATCHES, DEFAULT_LOOK, normaliseLook, buildTokens, isDefaultLook, paletteAccent, sceneUrl } from './look-logic.js';
import { getThemePref, setThemePref } from './theme.js';

const KEY = 'daymate:look';
const STOCK = { dark: { page: 'linear-gradient(180deg, #0a1a20 0%, #060f14 100%)', accent: 'linear-gradient(145deg, #0d7f6a, #17708f)', text: '#ffffff', card: 'rgba(168, 190, 255, 0.18)' }, light: { page: 'linear-gradient(165deg, #eef6f3 0%, #e6f0ed 48%, #eaf2f6 100%)', accent: 'linear-gradient(145deg, #0d7f6a, #17708f)', text: '#0b2420', card: 'rgba(255, 255, 255, 0.78)' } };

export const readP = (DM) => { const p = DM.Store.state.settings.personalisation; return p && typeof p === 'object' ? p : {}; };
export const writeP = (DM, patch) => DM.Store.setSettings({ personalisation: { ...readP(DM), ...patch } });
const variantNow = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export const currentLook = (DM) => { const p = readP(DM); return normaliseLook({ ...p, mode: p.mode || getThemePref() }); };

export function initLook(DM) {
  const root = document.documentElement; let applied = []; let pv = null;       // pv: a palette/accent/bg being previewed, not yet saved
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* the look just won't be pre-painted next time */ } };

  function paint(look) {
    const variant = variantNow(); const t = buildTokens(look, variant);
    applied.forEach((k) => { if (!(k in t)) root.style.removeProperty(k); });
    Object.keys(t).forEach((k) => root.style.setProperty(k, t[k]));
    applied = Object.keys(t); root.dataset.palette = look.palette; root.dataset.bg = look.bg;
    const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', t['--navy-900'] || (variant === 'light' ? '#f2f7f5' : '#08141a'));
  }
  function mirror(look) {
    if (isDefaultLook({ ...look, mode: 'auto' })) { try { localStorage.removeItem(KEY); } catch (_) { /* ignore */ } return; }
    safeSet(KEY, JSON.stringify({ p: look.palette, bg: look.bg, css: { light: buildTokens(look, 'light'), dark: buildTokens(look, 'dark') } }));
  }
  const show = () => paint(pv ? normaliseLook({ ...currentLook(DM), ...pv }) : currentLook(DM));
  let last = '';
  function sync() {
    const look = currentLook(DM); const sig = JSON.stringify(look);
    if (look.mode !== getThemePref()) setThemePref(look.mode);              // device copy of the mode follows the account
    if (sig !== last) { last = sig; mirror(look); }
    show();
  }
  function commit(patch) {
    const look = { ...currentLook(DM), ...patch }; pv = null; hideBar();
    writeP(DM, { mode: look.mode, palette: look.palette, accent: look.accent, bg: look.bg }); sync(); refreshPage();
  }
  const refreshPage = () => window.dispatchEvent(new CustomEvent('daymate:prefs', { detail: { key: 'look' } }));

  /* ---- preview bar ---- */
  let bar = null;
  function showBar(text) {
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'lookPreviewBar'; bar.className = 'look-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Preview');
      bar.innerHTML = '<span class="look-bar__txt" id="lookPreviewTxt" aria-live="polite"></span><button type="button" class="btn btn--ghost btn--sm" data-action="look-cancel">Cancel</button><button type="button" class="btn btn--primary btn--sm" data-action="look-apply">Apply</button>';
      document.body.appendChild(bar);
    }
    bar.hidden = false; bar.querySelector('#lookPreviewTxt').textContent = text;
  }
  function hideBar() { if (bar) bar.hidden = true; }
  function cancelPreview() { if (!pv) return; pv = null; hideBar(); show(); refreshPage(); }

  /* ---- observers ---- */
  new MutationObserver(show).observe(root, { attributes: true, attributeFilter: ['data-theme'] });   // light/dark flipped (Auto follows the phone)
  DM.Store.subscribe(sync);
  window.addEventListener('hashchange', () => { if (pv) cancelPreview(); });
  document.addEventListener('change', (e) => { if (e.target && ((e.target.name === 'theme' && e.target.closest && e.target.closest('#themeSeg')) || e.target.name === 'lookmode')) commit({ mode: e.target.value }); });
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'lookAccent') { pv = { accent: e.target.value }; show(); showBar('Previewing your colour'); }
  });
  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'lookAccent') commit({ accent: e.target.value }); });

  DM.registerActions({
    'look-palette': (el) => {
      const id = el.dataset.id; if (!PALETTES[id]) return;
      if (id === currentLook(DM).palette && !pv) return;
      pv = { palette: id }; show(); showBar(`Previewing ${PALETTES[id].name}`); refreshPage();
    },
    'look-apply': () => { if (pv) commit({ ...pv }); },
    'look-cancel': cancelPreview,
    'look-accent': (el) => commit({ accent: el.dataset.v }),
    'look-accent-reset': () => commit({ accent: '' }),
    'look-bg': (el) => { if (BACKGROUNDS[el.dataset.id]) commit({ bg: el.dataset.id }); },
    'look-reset-theme': () => { commit({ palette: 'default', accent: '', bg: 'default' }); DM.UI.toast('Back to the Orvane theme'); },
  });
  sync();
}

/* ---------------- the Settings › Personalisation sections (Theme · Accent · Background) ---------------- */
export function lookSettingsHtml(DM) {
  const { esc, icon } = DM.helpers; const look = currentLook(DM); const variant = variantNow();
  const eff = (() => { const el = document.getElementById('lookPreviewBar'); return el && !el.hidden; })();
  const modeBtn = (v, l) => `<label class="seg__opt"><input type="radio" name="lookmode" value="${v}"${look.mode === v ? ' checked' : ''}><span>${l}</span></label>`;
  const card = (id) => {
    const p = PALETTES[id]; const t = id === 'default' ? {} : buildTokens({ palette: id }, variant); const s = STOCK[variant];
    const page = t['--page-bg'] || s.page, accent = t['--grad-accent'] || s.accent, text = t['--text'] || s.text, cardBg = t['--card-a'] ? (variant === 'dark' ? t['--card-a'].replace(/[\d.]+\)$/, '0.22)') : s.card) : s.card;
    const on = look.palette === id;
    return `<li><button type="button" class="pal${on ? ' is-on' : ''}" data-action="look-palette" data-id="${id}" aria-pressed="${on}" aria-label="${esc(p.name)}${on ? ', in use' : ''}">
      <span class="pal__preview" style="background:${esc(page)}" aria-hidden="true"><i class="pal__card" style="background:${esc(cardBg)}"><b style="background:${esc(text)}"></b><b style="background:${esc(text)};width:46%;opacity:.55"></b></i><i class="pal__dot" style="background:${esc(accent)}"></i></span>
      <span class="pal__name">${esc(p.name)}</span><small>${on ? 'In use' : esc(p.note)}</small></button></li>`;
  };
  const acc = look.accent;
  const sw = ACCENT_SWATCHES.map((c) => `<button type="button" class="swatch${acc === c ? ' is-on' : ''}" style="--sw:${c}" data-action="look-accent" data-v="${c}" aria-label="Accent ${c}" aria-pressed="${acc === c}"></button>`).join('');
  const bgs = BG_IDS.map((id) => {
    const thumb = id === 'default' ? 'var(--page-bg)' : id === 'plain' ? 'var(--navy-900)' : sceneUrl(id, variant);
    const on = look.bg === id;
    return `<li><button type="button" class="bgopt${on ? ' is-on' : ''}" data-action="look-bg" data-id="${id}" aria-pressed="${on}" aria-label="${esc(BACKGROUNDS[id].name)}${on ? ', in use' : ''}"><span class="bgopt__thumb" style="background:${esc(thumb)};background-size:cover;background-position:center" aria-hidden="true"></span><span>${esc(BACKGROUNDS[id].name)}</span></button></li>`;
  }).join('');
  const colour = acc || paletteAccent(look.palette, variant);
  return `<h3 class="group-title">Theme</h3>
    <div class="seg" role="radiogroup" aria-label="Light, dark or automatic" id="lookModeSeg">${modeBtn('auto', 'Automatic')}${modeBtn('light', 'Day (light)')}${modeBtn('dark', 'Night (dark)')}</div>
    <p class="field__hint">Automatic follows your phone’s light or dark setting.</p>
    <ul class="pals" aria-label="Themes">${PALETTE_IDS.map(card).join('')}</ul>
    <p class="field__hint">Tap a theme to preview it across the app, then Apply. Each one has its own light and dark version.</p>
    <h3 class="group-title">Accent colour</h3>
    <div class="swatches" role="group" aria-label="Accent colour">${sw}
      <label class="swatch swatch--pick${acc && !ACCENT_SWATCHES.includes(acc) ? ' is-on' : ''}" style="--sw:${esc(acc || colour)}"><span class="sr-only">Pick any colour</span><input type="color" id="lookAccent" value="${esc(acc || colour)}"></label></div>
    <div class="rows">${acc ? `<button type="button" class="row" data-action="look-accent-reset"><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>Use the theme’s colour</strong><small>Remove your custom accent</small></span></button>` : ''}</div>
    <p class="field__hint">Buttons, highlights and links use this colour. Orvane adjusts the shade a little where needed so text stays easy to read.</p>
    <h3 class="group-title">Background</h3>
    <ul class="bgopts" aria-label="Backgrounds">${bgs}</ul>
    <p class="field__hint">Backgrounds are tiny built-in pictures, so they load instantly and work offline. A soft overlay keeps text readable.</p>${eff ? '' : ''}`;
}
export const lookSummary = (DM) => { const l = currentLook(DM); return `${PALETTES[l.palette].name} · ${{ auto: 'Auto', light: 'Day', dark: 'Night' }[l.mode]}`; };
export const resetLookNow = (DM) => { DM.Store.setSettings({ personalisation: { ...readP(DM), mode: 'auto', palette: 'default', accent: '', bg: 'default' } }); };
