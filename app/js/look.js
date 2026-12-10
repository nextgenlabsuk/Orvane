/* ==========================================================================
   Hivora — Personalisation (themes, accent colour, backgrounds)
   The look lives in Store.state.settings.personalisation (so it syncs with the account like the other settings and works signed
   out) and is mirrored to localStorage so the page can be painted in the right colours before any script runs (see index.html).
   Colours are CSS custom properties set on <html>; nothing here touches the Liquid Glass structure, it only changes tokens.
   ========================================================================== */
import { PALETTES, THEME_GROUPS, BACKGROUNDS, BG_IDS, ACCENT_SWATCHES, DEFAULT_LOOK, normaliseLook, buildTokens, isDefaultLook, paletteAccent, sceneUrl, isPremiumTheme, isPremiumBg, inSeason, FREE_THEME_COUNT } from './look-logic.js';
import { getThemePref, setThemePref } from './theme.js';
import { hexMark } from './hexmark.js';

const KEY = 'daymate:look';
const IMG_KEY = 'orvane:bgphoto';   // the person's own background picture: this device only, never synced or uploaded
export const readPhoto = () => { try { return localStorage.getItem(IMG_KEY) || ''; } catch (_) { return ''; } };
const savePhoto = (d) => { try { localStorage.setItem(IMG_KEY, d); return true; } catch (_) { return false; } };
const clearPhoto = () => { try { localStorage.removeItem(IMG_KEY); } catch (_) { /* ignore */ } };
/** Shrink a picked image to a phone-sized JPEG (long side <= 1400px) so it is quick to paint and small to keep. */
function downscale(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 1400 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.72));
      } catch (e) { URL.revokeObjectURL(url); reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); }; img.src = url;
  });
}
const STOCK = { dark: { page: 'linear-gradient(180deg, #0d1d5c 0%, #060a2a 100%)', accent: 'linear-gradient(145deg, #1764ff, #6b54ff)', text: '#ffffff', card: 'rgba(130, 160, 255, 0.22)' }, light: { page: 'linear-gradient(165deg, #eaf1ff 0%, #e0eaff 50%, #d6e3ff 100%)', accent: 'linear-gradient(145deg, #2458f0, #5b3cf0)', text: '#0a1540', card: 'rgba(255, 255, 255, 0.8)' } };

export const readP = (DM) => { const p = DM.Store.state.settings.personalisation; return p && typeof p === 'object' ? p : {}; };
export const writeP = (DM, patch) => DM.Store.setSettings({ personalisation: { ...readP(DM), ...patch } });
const variantNow = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export const currentLook = (DM) => { const p = readP(DM); return normaliseLook({ ...p, mode: p.mode || getThemePref() }); };
/** Premium themes and the photo background: allowed with Premium, or when it's what you already use (nobody loses their look). */
const unlocked = (DM) => !!(DM.Entitlements && DM.Entitlements.has('themes-all'));
export const themeLocked = (DM, id) => isPremiumTheme(id) && !unlocked(DM) && currentLook(DM).palette !== id;

export function initLook(DM) {
  const root = document.documentElement; let applied = []; let pv = null;       // pv: a palette/accent/bg being previewed, not yet saved
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* the look just won't be pre-painted next time */ } };

  function paint(look) {
    const variant = variantNow(); const photo = look.bg === 'custom' ? readPhoto() : '';
    const t = buildTokens(look.bg === 'custom' && !photo ? { ...look, bg: 'default' } : look, variant);   // no photo on this device -> the normal glow
    if (photo) t['--scene'] = `url("${photo}")`;
    applied.forEach((k) => { if (!(k in t)) root.style.removeProperty(k); });
    Object.keys(t).forEach((k) => root.style.setProperty(k, t[k]));
    applied = Object.keys(t); root.dataset.palette = look.palette; root.dataset.bg = look.bg;
    const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', t['--navy-900'] || (variant === 'light' ? '#eaf1ff' : '#060a2a'));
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
  function showBar(text, locked = false) {
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'lookPreviewBar'; bar.className = 'look-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Preview');
      bar.innerHTML = '<span class="look-bar__txt" id="lookPreviewTxt" aria-live="polite"></span><button type="button" class="btn btn--ghost btn--sm" data-action="look-cancel">Cancel</button><button type="button" class="btn btn--primary btn--sm" data-action="look-apply">Apply</button>';
      document.body.appendChild(bar);
    }
    bar.hidden = false; bar.querySelector('#lookPreviewTxt').textContent = text;
    const ap = bar.querySelector('[data-action="look-apply"], [data-action="look-unlock"]');
    ap.dataset.action = locked ? 'look-unlock' : 'look-apply'; ap.textContent = locked ? 'Get Premium' : 'Apply';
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
  document.addEventListener('change', async (e) => {
    if (!e.target || e.target.id !== 'lookPhotoInput') return;
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    if (!/^image\//.test(f.type)) { DM.UI.toast('Please pick a picture'); return; }
    try { const d = await downscale(f); if (!savePhoto(d)) { DM.UI.toast('Not enough space to keep that photo'); return; } commit({ bg: 'custom' }); DM.UI.toast('Background set'); }
    catch (_) { DM.UI.toast('Couldn’t read that picture'); }
  });
  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'lookAccent') commit({ accent: e.target.value }); });

  DM.registerActions({
    'look-palette': (el) => {
      const id = el.dataset.id; if (!PALETTES[id]) return;
      if (id === currentLook(DM).palette && !pv) return;
      const locked = themeLocked(DM, id);
      pv = { palette: id }; show(); showBar(locked ? `${PALETTES[id].name} is a Premium theme` : `Previewing ${PALETTES[id].name}`, locked); refreshPage();
    },
    'look-apply': () => { if (!pv) return; if (pv.palette && themeLocked(DM, pv.palette)) { DM.Entitlements.guard('themes-all', () => commit({ ...pv })); return; } commit({ ...pv }); },
    'look-unlock': () => { const keep = pv; cancelPreview(); DM.Entitlements.guard('themes-all', () => { if (keep) commit({ ...keep }); }); },
    'look-cancel': cancelPreview,
    'look-accent': (el) => commit({ accent: el.dataset.v }),
    'look-accent-reset': () => commit({ accent: '' }),
    'look-bg': (el) => { if (BACKGROUNDS[el.dataset.id]) commit({ bg: el.dataset.id }); },
    'look-photo': () => { const go = () => { const i = document.getElementById('lookPhotoInput'); if (i) i.click(); }; if (isPremiumBg('custom') && !unlocked(DM) && currentLook(DM).bg !== 'custom') DM.Entitlements.guard('themes-all', go); else go(); },
    'look-photo-remove': () => { clearPhoto(); commit({ bg: 'default' }); DM.UI.toast('Photo removed'); },
    'look-reset-theme': () => { commit({ palette: 'default', accent: '', bg: 'default' }); DM.UI.toast('Back to the Hivora theme'); },
  });
  sync();
}

/* ---------------- live preview (0.37.0) ----------------
   A tiny Home screen drawn only with the app's own CSS variables, so it changes the moment a theme, accent or background is
   previewed (look.js paints the variables on <html>). It sticks to the top while the theme list scrolls under it. */
function livePreviewHtml(DM) {
  const { esc } = DM.helpers; const name = (DM.Store.state.settings.name || '').trim() || 'there';
  return `<div class="lp" id="lookLive" aria-hidden="true">
    <div class="lp__bg"></div>
    <div class="lp__in">
      <p class="lp__hi">Good morning, <span>${esc(name.split(' ')[0])}</span></p>
      <div class="lp__today"><b class="lp__day">TODAY</b><strong>2 tasks to go</strong><i class="lp__bar"><i></i></i></div>
      <div class="lp__row"><span class="lp__tick"></span><span class="lp__txt">Pick up the shopping</span><span class="lp__chip">5pm</span></div>
      <div class="lp__btns"><span class="lp__btn">Add a task</span><span class="lp__ghost">Plan my week</span></div>
    </div>
  </div>`;
}

/* ---------------- the Settings › Personalisation sections (Theme · Accent · Background) ---------------- */
export function lookSettingsHtml(DM) {
  const { esc, icon } = DM.helpers; const look = currentLook(DM); const variant = variantNow();
  const eff = (() => { const el = document.getElementById('lookPreviewBar'); return el && !el.hidden; })();
  const modeBtn = (v, l) => `<label class="seg__opt"><input type="radio" name="lookmode" value="${v}"${look.mode === v ? ' checked' : ''}><span>${l}</span></label>`;
  const card = (id) => {
    const p = PALETTES[id]; const t = id === 'default' ? {} : buildTokens({ palette: id }, variant); const s = STOCK[variant];
    const page = t['--page-bg'] || s.page, accent = t['--grad-accent'] || s.accent, text = t['--text'] || s.text, cardBg = t['--card-a'] ? (variant === 'dark' ? t['--card-a'].replace(/[\d.]+\)$/, '0.22)') : s.card) : s.card;
    const on = look.palette === id; const lock = themeLocked(DM, id);
    return `<li><button type="button" class="pal${on ? ' is-on' : ''}${lock ? ' is-locked' : ''}" data-action="look-palette" data-id="${id}" aria-pressed="${on}" aria-label="${esc(p.name)}${on ? ', in use' : lock ? ', Premium' : ''}">${lock ? `<span class="pal__lock">${icon('sparkles')}Premium</span>` : ''}
      <span class="pal__preview" style="background:${esc(page)}" aria-hidden="true"><i class="pal__card" style="background:${esc(cardBg)}"><b style="background:${esc(text)}"></b><b style="background:${esc(text)};width:46%;opacity:.55"></b></i><i class="pal__dot" style="background:${esc(accent)}"></i>${p.honey ? `<i class="pal__hex">${hexMark({ size: 16, colors: [p.honey, paletteAccent(id, variant), p.iris || p.honey] })}</i>` : ''}</span>
      <span class="pal__name">${esc(p.name)}</span><small>${on ? 'In use' : esc(p.note)}</small></button></li>`;
  };
  const acc = look.accent;
  const sw = ACCENT_SWATCHES.map((c) => `<button type="button" class="swatch${acc === c ? ' is-on' : ''}" style="--sw:${c}" data-action="look-accent" data-v="${c}" aria-label="Accent ${c}" aria-pressed="${acc === c}"></button>`).join('');
  const bgs = BG_IDS.filter((id) => (id !== 'custom' || readPhoto()) && (inSeason(id) || look.bg === id)).map((id) => {
    const thumb = id === 'custom' ? (readPhoto() ? `url("${readPhoto()}")` : 'var(--navy-800)') : id === 'default' ? 'var(--page-bg)' : id === 'plain' ? 'var(--navy-900)' : sceneUrl(id, variant);
    const on = look.bg === id;
    return `<li><button type="button" class="bgopt${on ? ' is-on' : ''}" data-action="look-bg" data-id="${id}" aria-pressed="${on}" aria-label="${esc(BACKGROUNDS[id].name)}${on ? ', in use' : ''}"><span class="bgopt__thumb" style="background:${esc(thumb)};background-size:cover;background-position:center" aria-hidden="true"></span><span>${esc(BACKGROUNDS[id].name)}${BACKGROUNDS[id].seasonal ? ' <small class="bgopt__new">Seasonal</small>' : ''}</span></button></li>`;
  }).join('');
  const colour = acc || paletteAccent(look.palette, variant);
  return `<h3 class="group-title">Theme</h3>
    <div class="seg" role="radiogroup" aria-label="Light, dark or automatic" id="lookModeSeg">${modeBtn('auto', 'Automatic')}${modeBtn('light', 'Day (light)')}${modeBtn('dark', 'Night (dark)')}</div>
    <p class="field__hint">Automatic follows your phone’s light or dark setting.</p>
    ${livePreviewHtml(DM)}
    ${THEME_GROUPS.map((g) => `<h4 class="pal-group" id="palGroup-${g.id}">${g.hive ? hexMark({ size: 15 }) : ''}${esc(g.name)}${g.premium && !unlocked(DM) ? ' <span class="pal-group__tag">Premium</span>' : ''} <small>${esc(g.note)}</small></h4>
    <ul class="pals" aria-labelledby="palGroup-${g.id}">${g.ids.map(card).join('')}</ul>`).join('')}
    <p class="field__hint">Tap a theme and the preview above changes straight away, then Apply. Each theme has its own light and dark version.${unlocked(DM) ? '' : ` ${FREE_THEME_COUNT} themes are free; you can try the Premium ones here too.`}</p>
    <h3 class="group-title">Accent colour</h3>
    <div class="swatches" role="group" aria-label="Accent colour">${sw}
      <label class="swatch swatch--pick${acc && !ACCENT_SWATCHES.includes(acc) ? ' is-on' : ''}" style="--sw:${esc(acc || colour)}"><span class="sr-only">Pick any colour</span><input type="color" id="lookAccent" value="${esc(acc || colour)}"></label></div>
    <div class="rows">${acc ? `<button type="button" class="row" data-action="look-accent-reset"><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>Use the theme’s colour</strong><small>Remove your custom accent</small></span></button>` : ''}</div>
    <p class="field__hint">Buttons, highlights and links use this colour. Hivora adjusts the shade a little where needed so text stays easy to read.</p>
    <h3 class="group-title">Background</h3>
    <ul class="bgopts" aria-label="Backgrounds">${bgs}</ul>
    <div class="rows"><button type="button" class="row" data-action="look-photo"><span class="row__icon">${icon('image')}</span><span class="row__text"><strong>${readPhoto() ? 'Choose a different photo' : 'Use your own photo'}</strong><small>${!unlocked(DM) && look.bg !== 'custom' ? 'Premium · ' : ''}Stays on this phone only</small></span></button>${readPhoto() ? `<button type="button" class="row" data-action="look-photo-remove"><span class="row__icon">${icon('trash')}</span><span class="row__text"><strong>Remove my photo</strong></span></button>` : ''}</div>
    <input type="file" id="lookPhotoInput" accept="image/*" hidden>
    <p class="field__hint">Built-in backgrounds load instantly and work offline. Your own photo is shrunk and kept on this device only — it isn’t uploaded or synced. A soft overlay keeps text readable.</p>${eff ? '' : ''}`;
}
export const lookSummary = (DM) => { const l = currentLook(DM); return `${PALETTES[l.palette].name} · ${{ auto: 'Auto', light: 'Day', dark: 'Night' }[l.mode]}`; };
export const resetLookNow = (DM) => { DM.Store.setSettings({ personalisation: { ...readP(DM), mode: 'auto', palette: 'default', accent: '', bg: 'default' } }); };
