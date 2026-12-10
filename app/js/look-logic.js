/* ==========================================================================
   Hivora — Personalisation: pure logic (no DOM, no storage; tests/look_logic_test.mjs)
   A "look" is { mode: 'auto'|'light'|'dark', palette, accent: ''|'#rrggbb', bg }.
   buildTokens(look, variant) turns it into a flat map of CSS custom properties that are applied on <html>; every pair that
   carries text (text/page, muted/card, accent-text/page, on-accent/accent, text over a background scene) is nudged until it
   reaches WCAG AA (4.5:1), so a theme or a custom accent can't make something unreadable.
   ========================================================================== */
export const PALETTES = {
  default:  { name: 'Classic Golden Hive', note: 'Deep navy, cobalt and honey gold', accent: '#2f6bff', honey: '#F5C249', iris: '#7B6EF2', dark: { top: '#0d1d5c', bottom: '#060a2a', tint: '130,160,255', accent: '#4a86ff' }, light: { top: '#eaf1ff', bottom: '#d6e3ff', ink: '#0a1540', accent: '#2458f0' } },   // painted by styles.css; the definition is for previews
  jade:     { name: 'Jade', note: 'The original jade and ink', accent: '#2bb39a', dark: { top: '#0b2a2c', bottom: '#061416', tint: '150,230,210', accent: '#2fd0b0' }, light: { top: '#e9f7f2', bottom: '#d6eee6', ink: '#0b2420', accent: '#0d7f6a' } },
  ocean:    { name: 'Ocean Blue', note: 'Clean blue, light and airy', accent: '#0b7fd6', dark: { top: '#06263d', bottom: '#041a2b', tint: '150,205,255', accent: '#4bb4ff' }, light: { top: '#eaf6ff', bottom: '#d6ebff', ink: '#082a45', accent: '#0b6fc0' } },
  midnight: { name: 'Midnight', note: 'Deep navy and dark blue', accent: '#6f8cff', dark: { top: '#070d26', bottom: '#030616', tint: '140,160,255', accent: '#7b95ff' }, light: { top: '#eef0fb', bottom: '#dfe3f6', ink: '#12183a', accent: '#3a4fd0' } },
  sunset:   { name: 'Sunset', note: 'Warm orange, peach and cream', accent: '#e8641e', dark: { top: '#2a1410', bottom: '#190b0a', tint: '255,190,150', accent: '#ff8f55' }, light: { top: '#fff4ea', bottom: '#ffe1cc', ink: '#431c0c', accent: '#c4480f' } },
  forest:   { name: 'Forest', note: 'Natural greens', accent: '#2f9a63', dark: { top: '#0b2418', bottom: '#06150d', tint: '160,230,190', accent: '#4fd68c' }, light: { top: '#eff7ee', bottom: '#d9ecd7', ink: '#10301f', accent: '#1f7a49' } },
  lavender: { name: 'Lavender Dream', note: 'Soft purple', accent: '#8a62f0', dark: { top: '#1c1440', bottom: '#100a2a', tint: '200,180,255', accent: '#ab8bff' }, light: { top: '#f5f1ff', bottom: '#e6dcff', ink: '#2a1860', accent: '#6a3fd8' } },
  rose:     { name: 'Rose', note: 'Pink and warm neutrals', accent: '#d9427a', dark: { top: '#2b1220', bottom: '#190a13', tint: '255,185,205', accent: '#ff7aa8' }, light: { top: '#fff2f4', bottom: '#fbe0e4', ink: '#4a1428', accent: '#c02362' } },
  minimal:  { name: 'Minimal', note: 'Monochrome and distraction-free', accent: '#3a3a3a', dark: { top: '#141414', bottom: '#0a0a0a', tint: '230,230,230', accent: '#e8e8e8' }, light: { top: '#f7f7f7', bottom: '#ececec', ink: '#161616', accent: '#2b2b2b' } },
  obsidian: { name: 'Obsidian Gold', note: 'Near-black with warm gold', accent: '#c99a2e', dark: { top: '#0e0c08', bottom: '#070604', tint: '242,196,106', accent: '#f2c46a' }, light: { top: '#faf6ec', bottom: '#efe6d0', ink: '#2a2110', accent: '#8f6408' } },
  graphite: { name: 'Graphite', note: 'Cool grey with a silver-blue accent', accent: '#6f8fb8', dark: { top: '#14171b', bottom: '#0a0c0e', tint: '190,205,225', accent: '#9db4d4' }, light: { top: '#f1f3f6', bottom: '#e2e6ec', ink: '#171b22', accent: '#3d5a80' } },
  northern: { name: 'Northern Lights', note: 'Deep violet with an aurora-green accent', accent: '#3fb88a', dark: { top: '#150f2a', bottom: '#080614', tint: '190,170,255', accent: '#7be0b5' }, light: { top: '#f2effb', bottom: '#e3ddf5', ink: '#1e1540', accent: '#1c7a5c' } },
  copper:   { name: 'Copper', note: 'Warm charcoal with a copper accent', accent: '#c9683a', dark: { top: '#1a1210', bottom: '#0b0706', tint: '240,170,130', accent: '#e0865a' }, light: { top: '#fbf2ed', bottom: '#f0ddd2', ink: '#2e160d', accent: '#a8431a' } },
  sage:     { name: 'Sage', note: 'Soft, calm green-grey', accent: '#5f9a6b', dark: { top: '#101611', bottom: '#080b09', tint: '180,210,185', accent: '#9cc9a4' }, light: { top: '#f1f5ef', bottom: '#e1e9dd', ink: '#18241b', accent: '#3f7a4c' } },
  electric: { name: 'Electric Blue', note: 'Vivid cobalt with a bright cyan accent', accent: '#1f6bff', dark: { top: '#0b2a8f', bottom: '#050f4a', tint: '130,175,255', accent: '#4fd8ff' }, light: { top: '#dcebff', bottom: '#b9d4ff', ink: '#06205c', accent: '#0a50d6' } },
  berry:    { name: 'Berry Pop', note: 'Bold magenta and hot pink', accent: '#e0239a', dark: { top: '#5a0f55', bottom: '#2a0630', tint: '255,160,225', accent: '#ff6fd0' }, light: { top: '#ffe3f4', bottom: '#ffc6e8', ink: '#4a0a40', accent: '#b8137a' } },
  tropical: { name: 'Tropical', note: 'Bright teal with a coral accent', accent: '#ff6b57', dark: { top: '#006b6e', bottom: '#023a47', tint: '150,240,225', accent: '#ff8a76' }, light: { top: '#d6fbf3', bottom: '#aeeedf', ink: '#04383d', accent: '#d83f2c' } },
  ember:    { name: 'Ember', note: 'Fiery red and orange', accent: '#f23d1c', dark: { top: '#7a1608', bottom: '#340a05', tint: '255,175,120', accent: '#ff7a45' }, light: { top: '#ffe6d9', bottom: '#ffc9ae', ink: '#4a1005', accent: '#c82a0a' } },
  /* 0.63.0 Hive collection: each has a honey highlight and a supporting third colour for the hex accents and widgets (--hive-*). */
  forestsage: { name: 'Forest & Sage', note: 'Deep forest and sage with warm ochre', accent: '#4f8a5f', honey: '#D9A441', iris: '#9DB89A', dark: { top: '#17301f', bottom: '#0b1a11', tint: '175,215,185', accent: '#8cc79a' }, light: { top: '#f3f2e8', bottom: '#e2e7d4', ink: '#1c3324', accent: '#3b6e4a' } },
  amethyst: { name: 'Amethyst Dusk', note: 'Deep plum with violet and warm gold', accent: '#7259d6', honey: '#F5B940', iris: '#C9A8F0', dark: { top: '#251641', bottom: '#110a20', tint: '205,185,255', accent: '#9a8ae0' }, light: { top: '#f5f1fc', bottom: '#e6ddf7', ink: '#26173f', accent: '#5f4bb8' } },
  nordic:   { name: 'Nordic Sand & Ochre', note: 'Warm cream and sand with soft ochre', accent: '#c0703f', honey: '#EEC15A', iris: '#9FA8DC', dark: { top: '#2a231d', bottom: '#16120e', tint: '240,215,185', accent: '#e2a273' }, light: { top: '#fbf6ee', bottom: '#efe4d2', ink: '#3b2f24', accent: '#a85a2c' } },
  citrus:   { name: 'Citrus', note: 'Fresh lime and sunny yellow', accent: '#7bc000', dark: { top: '#3b6a05', bottom: '#173003', tint: '225,250,130', accent: '#c6ee3a' }, light: { top: '#f4ffd0', bottom: '#e0f69a', ink: '#233a02', accent: '#4f7d00' } },
};
export const PALETTE_IDS = Object.keys(PALETTES);
/** How the theme picker groups the themes (0.37.0). Every theme is in exactly one group (tests/look_logic_test.mjs). */
export const THEME_GROUPS = [
  { id: 'hive', name: 'Hive collection', note: 'Hivora’s own looks, with honey-gold highlights', ids: ['default', 'forestsage', 'amethyst', 'nordic'], hive: true },
  { id: 'recommended', name: 'Blues', note: 'Close cousins of the Hivora look', ids: ['electric', 'midnight', 'northern'] },
  { id: 'calm', name: 'Calm', note: 'Soft and easy on the eyes', ids: ['ocean', 'jade', 'forest', 'sage', 'lavender', 'graphite', 'minimal'] },
  { id: 'warm', name: 'Warm', note: 'Cosy oranges, pinks and gold', ids: ['sunset', 'copper', 'rose', 'obsidian'], premium: true },
  { id: 'bold', name: 'Bold', note: 'Bright colours that stand out', ids: ['berry', 'tropical', 'ember', 'citrus'], premium: true },
];
/** Premium (0.38.0): the Warm and Bold themes and your own photo background. Free keeps the Hive collection, Blues and Calm (14 themes from 0.63.0), every built-in
 *  background and any accent colour. Someone who already uses a Premium theme keeps it; they just can't switch to another one. */
export const isPremiumTheme = (id) => THEME_GROUPS.some((g) => g.premium && g.ids.includes(id));
export const isPremiumBg = (id) => id === 'custom';
export const FREE_THEME_COUNT = THEME_GROUPS.filter((g) => !g.premium).reduce((n, g) => n + g.ids.length, 0);
export const themeGroupOf = (id) => (THEME_GROUPS.find((g) => g.ids.includes(id)) || THEME_GROUPS[0]).id;
export const MODES = ['auto', 'light', 'dark'];
export const BACKGROUNDS = {
  default: { name: 'Default glow' },
  clouds: { name: 'Clouds' }, mountains: { name: 'Mountains' }, ocean: { name: 'Ocean' }, forest: { name: 'Forest' },
  aurora: { name: 'Aurora' }, sunset: { name: 'Sunset' }, honeycomb: { name: 'Honeycomb' }, stars: { name: 'Night sky' },
  winter: { name: 'Winter', seasonal: true }, plain: { name: 'Plain' },
  custom: { name: 'Your photo' },   // the picture itself stays on this device (see look.js); only this choice syncs
};
export const BG_IDS = Object.keys(BACKGROUNDS);
/** Seasonal backgrounds are offered only in their season (Winter: 1 December to 6 January). Whoever already picked one keeps it. */
export function inSeason(id, d = new Date()) {
  if (!BACKGROUNDS[id] || !BACKGROUNDS[id].seasonal) return true;
  const m = d.getMonth() + 1, day = d.getDate();
  return id === 'winter' ? (m === 12 || (m === 1 && day <= 6)) : true;
}
export const DEFAULT_LOOK = { mode: 'auto', palette: 'default', accent: '', bg: 'default' };
export const ACCENT_SWATCHES = ['#2f6bff', '#00b4ff', '#2bb39a', '#6bb23a', '#f0a020', '#e8641e', '#e0457b', '#8a62f0'];

/* ---------------- colour helpers ---------------- */
export const HEX = /^#[0-9a-f]{6}$/i;
export const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgbToHex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
export const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
}
export function fromHsl([h, s, l]) {
  h = ((h % 360) + 360) % 360; const k = (n) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
const shiftL = (c, d) => { const [h, s, l] = toHsl(c); return fromHsl([h, s, Math.max(0, Math.min(1, l + d))]); };
const shiftH = (c, d) => { const [h, s, l] = toHsl(c); return fromHsl([h + d, s, l]); };
const rgba = (c, a) => `rgba(${c.map(Math.round).join(', ')}, ${a})`;
const rgbStr = (c) => c.map(Math.round).join(', ');
/** Move `fg` lighter or darker (in the direction away from `bg`) until it reaches `min` contrast against every colour in `bgs`. */
export function fit(fg, bgs, min) {
  const list = Array.isArray(bgs[0]) ? bgs : [bgs];
  const ok = (c) => list.every((b) => contrast(c, b) >= min);
  if (ok(fg)) return fg;
  const avg = list.reduce((s, b) => s + lum(b), 0) / list.length; const dir = avg > 0.4 ? -1 : 1;
  let c = fg;
  for (let i = 0; i < 60; i++) { c = shiftL(c, dir * 0.02); if (ok(c)) return c; }
  const end = dir > 0 ? [255, 255, 255] : [0, 0, 0]; return ok(end) ? end : (dir > 0 ? [0, 0, 0] : [255, 255, 255]);
}
const WHITE = [255, 255, 255], INK = [11, 16, 32];
const OV_TEXT = [WHITE, [227, 234, 255], [255, 217, 138]];   // white, the soft white and the gold used on the Today card (styles.css .overview)
/** Push a colour's saturation up (0.37.0 vivid pass). Lightness is left alone, so the contrast fitting still decides readability. */
export const VIVID = 1.22;
export function vivid(c, k = VIVID) { const [h, s, l] = toHsl(c); return fromHsl([h, Math.min(1, s * k), l]); }

/* ---------------- accent ---------------- */
/** Everything derived from one accent colour, for one variant. Button fill + its text, link-coloured text and focus colour all clear AA. */
export function accentTokens(hex, variant, page, card, soft = false) {   // soft (Hive themes): calmer Today-card gradient, no neon
  const surf = card ? [page, card] : [page];
  const base = hexToRgb(HEX.test(hex) ? hex : '#2f6bff'); const dark = variant === 'dark';
  const lightAccent = lum(base) > 0.42;                                 // a light accent gets dark text on its buttons
  const onAccent = lightAccent ? INK : WHITE;
  let a1 = fit(base, [onAccent], 4.6); let a2 = fit(shiftH(shiftL(base, dark ? 0.04 : -0.03), 28), [onAccent], 4.6);
  if (lightAccent) { a1 = fit(base, [onAccent], 4.6); a2 = fit(shiftH(base, 28), [onAccent], 4.6); }
  const accentText = fit(dark ? shiftL(base, 0.12) : base, surf, 4.6);
  const focus = fit(dark ? shiftL(base, 0.18) : shiftL(base, 0.04), surf, 3.2);
  const sec = shiftH(base, -28);
  return {
    '--blue': rgbToHex(fit(base, [page], 3)), '--blue-rgb': rgbStr(fit(base, [page], 3)), '--blue2-rgb': rgbStr(shiftH(fit(base, [page], 3), 14)),
    '--blue-400': rgbToHex(focus), '--cyan': rgbToHex(dark ? shiftL(sec, 0.12) : shiftL(sec, 0.02)), '--violet': rgbToHex(shiftH(base, 30)), '--lavender': rgbToHex(shiftL(shiftH(base, 40), dark ? 0.18 : 0.1)),
    ...(soft
      ? { '--ov-1': rgbToHex(fit(shiftL(base, -0.04), OV_TEXT, 4.6)), '--ov-2': rgbToHex(fit(shiftH(base, 7), OV_TEXT, 4.6)), '--ov-3': rgbToHex(fit(shiftH(shiftL(base, -0.07), 14), OV_TEXT, 4.6)) }
      : { '--ov-1': rgbToHex(fit(vivid(shiftL(base, -0.03)), OV_TEXT, 4.6)), '--ov-2': rgbToHex(fit(vivid(shiftH(base, 18)), OV_TEXT, 4.6)), '--ov-3': rgbToHex(fit(vivid(shiftH(shiftL(base, -0.05), 40)), OV_TEXT, 4.6)) }),
    '--accent-text': rgbToHex(accentText), '--on-accent': rgbToHex(onAccent), '--chip-on-text': rgbToHex(onAccent), '--ring-1': rgbToHex(shiftL(fit(base, [page], 3), 0.14)),
    '--grad-accent': `linear-gradient(145deg, ${rgbToHex(a1)} 0%, ${rgbToHex(a2)} 100%)`,
    '--chip-on-bg': `linear-gradient(135deg, ${rgbToHex(a1)}, ${rgbToHex(a2)})`,
    '--sel-bg': dark ? `linear-gradient(145deg, ${rgba(a1, 0.62)}, ${rgba(a2, 0.4)})` : `linear-gradient(145deg, ${rgbToHex(a1)}, ${rgbToHex(a2)})`,
    _fill: [a1, a2], _on: onAccent, _text: accentText, _focus: focus,
  };
}

/* ---------------- hive accents (0.63.0) ----------------
   The three-hex brand colours, for the hex motif, widget highlights, progress bars and stars. Every theme gets them:
   --hive-gold is the honey fill (text on it uses --on-gold); --hive-gold-mark, --hive-cool and --hive-iris are versions that stand out
   from the page and cards (3:1, for bars, lines and icons); --gold-text (Hive themes only) is honey that's readable as text (4.5:1). */
export const HONEY = '#F5C249', IRIS = '#7B6EF2';
export function hiveTokens(pal, variant, page, card, accent) {
  const surf = [page, card], honey = hexToRgb((pal && pal.honey) || HONEY), iris = hexToRgb((pal && pal.iris) || IRIS), cool = hexToRgb(HEX.test(accent) ? accent : '#3B73F5');
  const onGold = contrast(INK, honey) >= contrast(WHITE, honey) ? INK : WHITE;
  const out = {
    '--hive-gold': rgbToHex(honey), '--on-gold': rgbToHex(fit(onGold, [honey], 4.6)),
    '--hive-gold-mark': rgbToHex(fit(honey, surf, 3)), '--hive-cool': rgbToHex(fit(cool, surf, 3)), '--hive-iris': rgbToHex(fit(iris, surf, 3)),
  };
  if (pal && pal.honey) out['--gold-text'] = rgbToHex(fit(variant === 'dark' ? shiftL(honey, 0.06) : shiftL(honey, -0.22), surf, 4.6));
  return out;
}

/* ---------------- surfaces ---------------- */
function surfaces(pal, variant) {
  const d = pal[variant]; if (!d) return null;
  if (variant === 'dark') {
    const top = vivid(hexToRgb(d.top)), bottom = vivid(hexToRgb(d.bottom)), tint = vivid(d.tint.split(',').map(Number)); const T = rgbToHex(top), B = rgbToHex(bottom);
    const page = mix(top, bottom, 0.5); const cardBg = mix(page, tint, 0.115 + 0.03);
    const text = WHITE; const soft = fit(mix(WHITE, tint, 0.2), [cardBg, page], 7); const muted = fit(mix(WHITE, page, 0.3), [cardBg, page], 4.8); const faint = fit(mix(WHITE, page, 0.38), [cardBg, page], 4.6);
    return {
      page, cardBg, text, muted, faint,
      vars: {
        '--navy-950': rgbToHex(shiftL(bottom, -0.012)), '--navy-900': rgbToHex(bottom), '--navy-850': rgbToHex(shiftL(bottom, 0.03)), '--navy-800': rgbToHex(shiftL(bottom, 0.055)), '--navy-700': rgbToHex(shiftL(bottom, 0.11)),
        '--page-bg': `linear-gradient(180deg, ${T} 0%, ${B} 100%)`,
        '--card-a': rgba(tint, 0.13), '--card-b': rgba(mix(tint, [120, 135, 235], 0.4), 0.06), '--line': rgba(mix(tint, WHITE, 0.4), 0.14), '--line-strong': rgba(mix(tint, WHITE, 0.4), 0.26),
        '--sheet-bg': `linear-gradient(180deg, ${rgba(shiftL(top, 0.1), 0.88)} 0%, ${rgba(shiftL(bottom, 0.03), 0.95)} 100%)`,
        '--toast-bg': rgba(shiftL(top, 0.08), 0.9), '--bar-bg': rgba(shiftL(page, 0.02), 0.7), '--inset': rgba(shiftL(bottom, -0.02), 0.42),
        '--text': rgbToHex(text), '--text-soft': rgbToHex(soft), '--muted': rgbToHex(muted), '--faint': rgbToHex(faint),
        '--glow-1': rgba(vivid(hexToRgb(d.accent)), 0.34), '--glow-2': rgba(vivid(shiftH(hexToRgb(d.accent), -30)), 0.14), '--glow-3': rgba(vivid(shiftH(hexToRgb(d.accent), 40)), 0.24), '--glow-4': rgba(shiftL(hexToRgb(d.accent), 0.15), 0.1),
      },
    };
  }
  const top = vivid(hexToRgb(d.top), 1.35), bottom = vivid(hexToRgb(d.bottom), 1.35), ink = hexToRgb(d.ink); const page = mix(top, bottom, 0.5); const cardBg = mix(page, WHITE, 0.7); const T = rgbToHex(top), B = rgbToHex(bottom);
  const text = fit(ink, [cardBg, page], 9); const soft = fit(mix(ink, page, 0.2), [cardBg, page], 7); const muted = fit(mix(ink, page, 0.42), [cardBg, page], 4.8); const faint = fit(mix(ink, page, 0.5), [cardBg, page], 4.6);
  return {
    page, cardBg, text, muted, faint,
    vars: {
      '--navy-950': rgbToHex(shiftL(bottom, -0.02)), '--navy-900': rgbToHex(top), '--navy-850': '#ffffff', '--navy-800': '#ffffff', '--navy-700': rgbToHex(shiftL(bottom, 0.0)),
      '--page-bg': `linear-gradient(165deg, ${T} 0%, ${rgbToHex(page)} 50%, ${B} 100%)`,
      '--line': rgba(ink, 0.13), '--line-strong': rgba(ink, 0.22), '--ov': rgbStr(ink),
      '--sheet-bg': `linear-gradient(180deg, rgba(255,255,255,0.93) 0%, ${rgba(mix(top, WHITE, 0.5), 0.97)} 100%)`, '--toast-bg': rgba(shiftL(ink, -0.02), 0.92), '--inset': rgba(ink, 0.06),
      '--text': rgbToHex(text), '--text-soft': rgbToHex(soft), '--muted': rgbToHex(muted), '--faint': rgbToHex(faint),
      '--shadow-card': `0 14px 32px -18px ${rgba(ink, 0.32)}, inset 0 1px 0 var(--glass-hi)`, '--shadow-soft': `0 8px 18px -14px ${rgba(ink, 0.3)}, inset 0 1px 0 var(--glass-hi)`, '--pop-shadow': `0 18px 50px ${rgba(ink, 0.22)}`,
      '--glow-1': rgba(vivid(hexToRgb(d.accent)), 0.22), '--glow-2': rgba(vivid(shiftH(hexToRgb(d.accent), -30)), 0.14), '--glow-3': rgba(vivid(shiftH(hexToRgb(d.accent), 40)), 0.18), '--glow-4': rgba(shiftL(hexToRgb(d.accent), 0.15), 0.08),
    },
  };
}

/* ---------------- background scenes (tiny inline SVGs: no image files, so nothing to download and they work offline) ---------------- */
const SCENES = {
  clouds: { dark: ['#1b3b6b', '#30609e', '#8fb4e6'], light: ['#9fd0ff', '#d6ecff', '#ffffff'] },
  mountains: { dark: ['#1a2a55', '#2a3f6e', '#455d8c', '#6a80a8'], light: ['#bcd7f5', '#8fb0d6', '#6f93bd', '#4f739c'] },
  ocean: { dark: ['#073a5c', '#0a5c86', '#1585b0', '#4cb8dd'], light: ['#bfe6f7', '#7fcbe8', '#3fa7d0', '#1e86b3'] },
  forest: { dark: ['#0d3320', '#14522f', '#1f7a46', '#34a368'], light: ['#cfe8cf', '#9fd1a4', '#5fae72', '#2f8a50'] },
  aurora: { dark: ['#06142e', '#0d6a5a', '#27c2a0', '#7c5cff'], light: ['#cfe6f5', '#8fe0c8', '#6fd3b4', '#b59cff'] },
  sunset: { dark: ['#3a1747', '#8a2f58', '#e0653a', '#ffb25a'], light: ['#ffd6b0', '#ffb089', '#f58a6b', '#d8607e'] },
  honeycomb: { dark: ['#071036', '#1a3aa8', '#4a7dff', '#ffc94d'], light: ['#e6eeff', '#b8ccff', '#6f93ff', '#ffc94d'] },
  stars: { dark: ['#040822', '#1b1f6e', '#ffffff', '#a9c0ff'], light: ['#cfdcff', '#a7b2ff', '#ffffff', '#6f78f0'] },
  winter: { dark: ['#0a1a4a', '#21408f', '#eef4ff', '#9fb8e8'], light: ['#dce8ff', '#b7cdf3', '#ffffff', '#8aa6d8'] },
};
/* Small deterministic generators so the scenes stay tiny and identical on every device. */
const rand = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const hexPath = (cx, cy, r) => { let d = ''; for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 90); d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`; } return d + 'Z'; };
function honeycombSvg(c) {          // one tile as an SVG pattern (keeps the data URL small) + a few filled cells
  const r = 26, w = +(r * Math.sqrt(3)).toFixed(2), h = r * 3;
  const tile = `<pattern id='hx' width='${w}' height='${h}' patternUnits='userSpaceOnUse'><g fill='none' stroke='${c[2]}' stroke-opacity='.3' stroke-width='1.4'><path d='${hexPath(w / 2, r, r - 2)}'/><path d='${hexPath(0, r * 2.5, r - 2)}'/><path d='${hexPath(w, r * 2.5, r - 2)}'/></g></pattern>`;
  const R = rand(7); let lit = '';
  for (let i = 0; i < 9; i++) { const col = Math.floor(R() * 8), row = Math.floor(R() * 10); const x = col * w + (row % 2 ? 0 : w / 2), y = row * (r * 1.5) + r; lit += `<path d='${hexPath(x, y, r - 2)}' fill='${i % 3 ? c[2] : c[3]}' fill-opacity='${i % 3 ? 0.22 : 0.5}'/>`; }
  return { defs: tile, body: `<rect width='400' height='800' fill='url(#hx)'/>${lit}` };
}
function starsSvg(c) {
  const R = rand(42); let st = '';
  for (let i = 0; i < 48; i++) { const x = (R() * 400).toFixed(0), y = (R() * 620).toFixed(0), rr = (R() * 1.6 + 0.4).toFixed(1); st += `<circle cx='${x}' cy='${y}' r='${rr}' fill='${i % 7 ? c[2] : c[3]}' opacity='${(R() * 0.6 + 0.35).toFixed(1)}'/>`; }
  return st;
}
function snowSvg(c) {
  const R = rand(11); let f = '';
  for (let i = 0; i < 40; i++) { const x = (R() * 400).toFixed(0), y = (R() * 600).toFixed(0), rr = (R() * 2.6 + 1).toFixed(1); f += `<circle cx='${x}' cy='${y}' r='${rr}' fill='${c[2]}' opacity='${(R() * 0.5 + 0.4).toFixed(1)}'/>`; }
  return f;
}
function sceneSvg(id, v) {
  if (!SCENES[id]) return '';
  const c = SCENES[id][v];
  const wrap = (inner, defs = '') => `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 800' preserveAspectRatio='xMidYMid slice'><defs>${defs}</defs>${inner}</svg>`;
  const grad = (n, a, b) => `<linearGradient id='${n}' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient>`;
  switch (id) {
    case 'clouds': return wrap(`<rect width='400' height='800' fill='url(#s)'/><g fill='${c[2]}' opacity='.55'><ellipse cx='90' cy='150' rx='90' ry='28'/><ellipse cx='150' cy='130' rx='60' ry='30'/><ellipse cx='320' cy='320' rx='100' ry='30'/><ellipse cx='260' cy='300' rx='60' ry='28'/><ellipse cx='70' cy='520' rx='100' ry='28'/><ellipse cx='140' cy='500' rx='55' ry='26'/><ellipse cx='330' cy='680' rx='90' ry='26'/></g>`, grad('s', c[0], c[1]));
    case 'mountains': return wrap(`<rect width='400' height='800' fill='url(#s)'/><path d='M0 520 L90 400 L170 500 L260 360 L400 520 V800 H0Z' fill='${c[1]}' opacity='.8'/><path d='M0 620 L110 480 L200 600 L300 470 L400 600 V800 H0Z' fill='${c[2]}' opacity='.85'/><path d='M0 720 L120 610 L230 700 L330 620 L400 700 V800 H0Z' fill='${c[3]}'/>`, grad('s', c[0], c[1]));
    case 'ocean': return wrap(`<rect width='400' height='800' fill='url(#s)'/><path d='M0 430 Q100 400 200 430 T400 430 V800 H0Z' fill='${c[1]}' opacity='.7'/><path d='M0 520 Q100 490 200 520 T400 520 V800 H0Z' fill='${c[2]}' opacity='.8'/><path d='M0 620 Q100 590 200 620 T400 620 V800 H0Z' fill='${c[3]}' opacity='.9'/>`, grad('s', c[0], c[1]));
    case 'forest': return wrap(`<rect width='400' height='800' fill='url(#s)'/><g fill='${c[1]}' opacity='.8'><path d='M20 560 L60 440 L100 560Z M90 580 L140 430 L190 580Z M230 560 L275 440 L320 560Z M300 590 L350 430 L400 590Z'/></g><g fill='${c[2]}' opacity='.9'><path d='M-10 700 L40 540 L90 700Z M70 720 L130 520 L190 720Z M170 700 L230 530 L290 700Z M270 720 L335 520 L400 720Z'/></g><rect y='700' width='400' height='100' fill='${c[3]}'/>`, grad('s', c[0], c[1]));
    case 'aurora': return wrap(`<rect width='400' height='800' fill='${c[0]}'/><path d='M-20 260 C80 140 160 380 260 240 S380 160 420 220 V420 C340 360 260 520 160 400 S40 330 -20 400Z' fill='${c[1]}' opacity='.6'/><path d='M-20 340 C90 240 170 460 270 330 S390 280 420 330 V520 C330 470 250 610 150 500 S30 440 -20 500Z' fill='${c[2]}' opacity='.45'/><path d='M-20 180 C60 100 140 260 230 170 S360 90 420 150 V300 C330 250 250 360 150 280 S20 240 -20 290Z' fill='${c[3]}' opacity='.4'/>`);
    case 'honeycomb': { const hc = honeycombSvg(c); return wrap(`<rect width='400' height='800' fill='url(#s)'/><circle cx='330' cy='120' r='160' fill='${c[2]}' opacity='.18'/>${hc.body}`, grad('s', c[0], c[1]) + hc.defs); }
    case 'stars': return wrap(`<rect width='400' height='800' fill='url(#s)'/>${starsSvg(c)}<circle cx='310' cy='130' r='34' fill='${c[2]}' opacity='.92'/><circle cx='326' cy='120' r='30' fill='${c[0]}'/><path d='M0 640 Q120 590 220 640 T400 620 V800 H0Z' fill='${c[0]}' opacity='.85'/>`, grad('s', c[0], c[1]));
    case 'winter': return wrap(`<rect width='400' height='800' fill='url(#s)'/>${snowSvg(c)}<path d='M0 560 Q110 500 210 560 T400 540 V800 H0Z' fill='${c[3]}' opacity='.75'/><path d='M0 640 Q120 590 230 650 T400 630 V800 H0Z' fill='${c[2]}' opacity='.92'/><g fill='${c[1]}' opacity='.9'><path d='M60 600 L80 540 L100 600Z M300 590 L322 520 L344 590Z M340 600 L356 556 L372 600Z'/></g>`, grad('s', c[0], c[1]));
    case 'sunset': return wrap(`<rect width='400' height='800' fill='url(#s)'/><circle cx='200' cy='520' r='80' fill='${c[3]}' opacity='.9'/><path d='M0 560 Q100 540 200 560 T400 560 V800 H0Z' fill='${c[0]}' opacity='.9'/><path d='M0 660 Q100 640 200 660 T400 660 V800 H0Z' fill='${c[1]}' opacity='.95'/>`, `<linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${c[0]}'/><stop offset='.55' stop-color='${c[1]}'/><stop offset='1' stop-color='${c[2]}'/></linearGradient>`);
    default: return '';
  }
}
export const sceneUrl = (id, variant) => { const s = sceneSvg(id, variant); return s ? `url("data:image/svg+xml,${encodeURIComponent(s).replace(/'/g, '%27')}")` : 'none'; };
export const sceneSize = (id, variant) => (sceneSvg(id, variant) || '').length;
export const sceneColors = (id, variant) => id === 'custom' ? [[0, 0, 0], [255, 255, 255]] : (SCENES[id] ? SCENES[id][variant].map(hexToRgb) : []);
/** Smallest overlay opacity (0.5–0.92) at which muted text still clears 4.5:1 on a card over the brightest/darkest scene colour. */
export function scrimAlpha(id, variant, s) {
  const cols = sceneColors(id, variant); if (!cols.length) return 0;
  for (let a = 0.5; a <= 0.921; a += 0.02) {
    const ok = cols.every((c) => { const under = mix(c, s.page, a); const card = variant === 'dark' ? mix(under, s.cardBg, 0.5) : mix(under, WHITE, 0.6); return contrast(s.muted, card) >= 4.5 && contrast(s.text, card) >= 4.5 && (!s.accent || contrast(s.accent, card) >= 4.5); });
    if (ok) return Math.round(a * 100) / 100;
  }
  return 0.92;
}

/* ---------------- the look ---------------- */
export function normaliseLook(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    mode: MODES.includes(r.mode) ? r.mode : DEFAULT_LOOK.mode,
    palette: PALETTE_IDS.includes(r.palette) ? r.palette : 'default',
    accent: typeof r.accent === 'string' && HEX.test(r.accent) ? r.accent.toLowerCase() : '',
    bg: BG_IDS.includes(r.bg) ? r.bg : 'default',
  };
}
export const isDefaultLook = (l) => l.mode === 'auto' && l.palette === 'default' && !l.accent && l.bg === 'default';
export const paletteAccent = (id, variant) => { const p = PALETTES[id] || PALETTES.default; return (p[variant] && p[variant].accent) || p.accent; };

/** All CSS variables to set on <html> for this look in this variant ('light' | 'dark'). Empty for the stock look. */
export function buildTokens(look, variant) {
  const l = normaliseLook(look); const out = {}; const pal = PALETTES[l.palette];
  let s = l.palette !== 'default' ? surfaces(pal, variant) : null;
  const pageRgb = s ? s.page : (variant === 'dark' ? [10, 20, 67] : [224, 234, 255]);
  if (s) Object.assign(out, s.vars);
  const accent = l.accent || (l.palette !== 'default' ? paletteAccent(l.palette, variant) : '');
  const cardRgb = s ? s.cardBg : (variant === 'dark' ? mix(pageRgb, [168, 190, 255], 0.14) : mix(pageRgb, WHITE, 0.7));
  if (accent) { const a = accentTokens(accent, variant, pageRgb, cardRgb, !!(s && pal.honey)); Object.keys(a).forEach((k) => { if (k[0] !== '_') out[k] = a[k]; }); }
  if (s) Object.assign(out, hiveTokens(pal, variant, pageRgb, cardRgb, accent));   // the stock look's hive colours live in styles.css
  if (!s && (l.bg !== 'default')) s = { page: pageRgb, cardBg: variant === 'dark' ? mix(pageRgb, [168, 190, 255], 0.14) : mix(pageRgb, WHITE, 0.7), muted: variant === 'dark' ? [179, 192, 230] : [76, 88, 128], text: variant === 'dark' ? WHITE : [10, 21, 64] };
  if (l.bg !== 'default') {
    if (accent) s.accent = accentTokens(accent, variant, pageRgb, cardRgb)._text;
    if (l.bg === 'custom') { out['--scene'] = 'none'; out['--scrim-rgb'] = rgbStr(s.page); out['--scene-scrim'] = `rgba(${rgbStr(s.page)}, ${scrimAlpha('custom', variant, s)})`; out['--glow-off'] = '1'; }   // look.js swaps in the photo
    else if (l.bg === 'plain') { out['--scene'] = 'none'; out['--scene-scrim'] = 'transparent'; out['--glow-off'] = '1'; }
    else { out['--scene'] = sceneUrl(l.bg, variant); out['--scrim-rgb'] = rgbStr(s.page); out['--scene-scrim'] = `rgba(${rgbStr(s.page)}, ${scrimAlpha(l.bg, variant, s)})`; out['--glow-off'] = '1'; }
  }
  return out;
}
/** Used by tests: every text/background pair that matters for this look in this variant. */
export function contrastReport(look, variant) {
  const l = normaliseLook(look); const pal = PALETTES[l.palette]; const s = l.palette !== 'default' ? surfaces(pal, variant) : null;
  const page = s ? s.page : (variant === 'dark' ? [10, 20, 67] : [224, 234, 255]);     // the stock Hivora theme (styles.css)
  const card = s ? s.cardBg : (variant === 'dark' ? mix(page, [168, 190, 255], 0.14) : mix(page, WHITE, 0.7));
  const t = buildTokens(l, variant); const get = (k, d) => (t[k] && /^#/.test(t[k]) ? hexToRgb(t[k]) : d);
  const dText = variant === 'dark' ? WHITE : [10, 21, 64], dMuted = variant === 'dark' ? [179, 192, 230] : [76, 88, 128];
  const acc = l.accent || (l.palette !== 'default' ? paletteAccent(l.palette, variant) : (variant === 'dark' ? '#4a86ff' : '#2458f0'));
  const A = accentTokens(acc, variant, page, card);
  const rows = [
    ['text on page', contrast(get('--text', dText), page)], ['text on card', contrast(get('--text', dText), card)],
    ['muted on card', contrast(get('--muted', dMuted), card)], ['muted on page', contrast(get('--muted', dMuted), page)],
    ['accent text on page', contrast(A._text, page)], ['accent text on card', contrast(A._text, card)],
    ...(s ? (() => { const h = hiveTokens(pal, variant, page, card, acc); const g = hexToRgb(h['--hive-gold']); return [['text on honey', contrast(hexToRgb(h['--on-gold']), g)], ...(h['--gold-text'] ? [['gold text on card', contrast(hexToRgb(h['--gold-text']), card)], ['gold text on page', contrast(hexToRgb(h['--gold-text']), page)]] : []), ['honey mark on card', contrast(hexToRgb(h['--hive-gold-mark']), card)]]; })() : []),
    ['button text on fill 1', contrast(A._on, A._fill[0])], ['button text on fill 2', contrast(A._on, A._fill[1])], ['focus ring on page', Math.max(0, contrast(A._focus, page) - 0.0)],
  ];
  if (l.bg !== 'default' && l.bg !== 'plain') {
    const cols = sceneColors(l.bg, variant); const a = scrimAlpha(l.bg, variant, { page, cardBg: card, muted: get('--muted', dMuted), text: get('--text', dText), accent: A._text });
    const worst = (fg) => Math.min(...cols.map((c) => { const under = mix(c, page, a); const cd = variant === 'dark' ? mix(under, card, 0.5) : mix(under, WHITE, 0.6); return contrast(fg, cd); }));
    rows.push(['muted over scene', worst(get('--muted', dMuted))], ['text over scene', worst(get('--text', dText))], ['accent text over scene', worst(A._text)]);
  }
  return rows.map(([name, ratio]) => ({ name, ratio: Math.round(ratio * 100) / 100, min: name === 'focus ring on page' || name === 'honey mark on card' ? 3 : 4.5 }));
}
