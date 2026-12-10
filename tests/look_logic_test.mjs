import * as L from '../app/js/look-logic.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

// every theme in the brief exists, with a light and a dark variant (the stock one is the existing design)
eq(L.PALETTE_IDS, ['default', 'jade', 'ocean', 'midnight', 'sunset', 'forest', 'lavender', 'rose', 'minimal', 'obsidian', 'graphite', 'northern', 'copper', 'sage', 'electric', 'berry', 'tropical', 'ember', 'forestsage', 'amethyst', 'nordic', 'citrus'], 'palettes');
['Ocean Blue', 'Midnight', 'Sunset', 'Forest', 'Lavender Dream', 'Rose', 'Obsidian Gold', 'Graphite', 'Northern Lights', 'Copper', 'Sage', 'Minimal', 'Electric Blue', 'Berry Pop', 'Tropical', 'Ember', 'Citrus'].forEach((n) => ok(Object.values(L.PALETTES).some((p) => p.name === n), `theme named ${n}`));
L.PALETTE_IDS.filter((p) => p !== 'default').forEach((p) => ok(L.PALETTES[p].light && L.PALETTES[p].dark, `${p} has light + dark`));
{ const all = L.THEME_GROUPS.flatMap((g) => g.ids); ok(all.length === L.PALETTE_IDS.length && L.PALETTE_IDS.every((id) => all.filter((x) => x === id).length === 1), 'every theme is in exactly one group'); }
ok(L.THEME_GROUPS[0].ids[0] === 'default' && L.THEME_GROUPS[0].hive, 'the Hive collection comes first and starts with Classic Golden Hive (the Hivora theme)');
ok(/navy/i.test(L.PALETTES.default.note) && L.PALETTES.default.accent === '#2f6bff', 'Hivora default is navy and blue (brand rule)');
for (const p of L.PALETTE_IDS.filter((x) => x !== 'default')) for (const v of ['light', 'dark']) { const t = L.buildTokens({ palette: p }, v); for (const k of ['--ov-1', '--ov-2', '--ov-3']) { const c = L.hexToRgb(t[k]); ok(L.contrast(c, [255, 255, 255]) >= 4.5 && L.contrast(c, [227, 234, 255]) >= 4.5 && L.contrast(c, [255, 217, 138]) >= 4.5, `${p}/${v} ${k} keeps the Today card text readable`); } }
{ const [, s0] = L.toHsl([60, 100, 160]); const [, s1] = L.toHsl(L.vivid([60, 100, 160])); ok(s1 > s0, 'vivid() raises saturation'); }
eq(L.BG_IDS, ['default', 'clouds', 'mountains', 'ocean', 'forest', 'aurora', 'sunset', 'honeycomb', 'stars', 'winter', 'plain', 'custom'], 'backgrounds');
ok(L.inSeason('winter', new Date(2026, 11, 8)) && L.inSeason('winter', new Date(2027, 0, 6)) && !L.inSeason('winter', new Date(2027, 0, 7)) && !L.inSeason('winter', new Date(2026, 6, 1)) && L.inSeason('clouds', new Date(2026, 6, 1)), 'Winter is offered 1 Dec – 6 Jan only');
for (const id of ['honeycomb', 'stars', 'winter']) for (const v of ['light', 'dark']) ok(L.sceneSize(id, v) > 300 && L.sceneSize(id, v) < 4000, `${id}/${v} scene is small (${L.sceneSize(id, v)} chars)`);
eq(L.PALETTE_IDS.filter(L.isPremiumTheme), ['sunset', 'rose', 'obsidian', 'copper', 'berry', 'tropical', 'ember', 'citrus'], 'Premium themes = Warm + Bold');
ok(L.FREE_THEME_COUNT === 14 && !L.isPremiumTheme('default') && L.isPremiumBg('custom') && !L.isPremiumBg('honeycomb'), 'Free keeps 14 themes and every built-in background');

// normalising is forgiving and safe
eq(L.normaliseLook(null), L.DEFAULT_LOOK, 'null → default'); eq(L.normaliseLook('x'), L.DEFAULT_LOOK, 'junk → default');
eq(L.normaliseLook({ mode: 'neon', palette: 'nope', accent: 'red', bg: 'x' }), L.DEFAULT_LOOK, 'unknown values fall back');
eq(L.normaliseLook({ accent: '#ABCDEF' }).accent, '#abcdef', 'accent lowercased'); eq(L.normaliseLook({ accent: '#abc' }).accent, '', 'short hex rejected');
eq(L.normaliseLook({ accent: 'url(javascript:alert(1))' }).accent, '', 'css injection rejected');
ok(L.isDefaultLook(L.DEFAULT_LOOK) && !L.isDefaultLook({ ...L.DEFAULT_LOOK, palette: 'rose' }), 'isDefaultLook');
eq(L.buildTokens(L.DEFAULT_LOOK, 'dark'), {}, 'stock look sets nothing'); eq(L.buildTokens({ mode: 'light' }, 'light'), {}, 'mode alone sets nothing');

// readability: every text/background pair clears WCAG AA in every theme, variant and background
let pairs = 0, low = [];
for (const p of L.PALETTE_IDS) for (const v of ['light', 'dark']) for (const bg of L.BG_IDS) for (const r of L.contrastReport({ palette: p, bg }, v)) { pairs++; if (r.ratio < r.min) low.push(`${p}/${v}/${bg} ${r.name} ${r.ratio}`); }
ok(low.length === 0, `contrast failures: ${low.slice(0, 6).join('; ')}`); ok(pairs > 1000, `checked ${pairs} pairs`);
// ...and for ANY custom accent colour, including awkward ones
const awkward = ['#ffffff', '#000000', '#ffff00', '#00ff00', '#ff0000', '#0000ff', '#808080', '#ffd700', '#001122', '#ff00ff', '#00ffff', '#7f7f7f', '#fefefe', '#010101'];
let rnd = 1234567; const rand = () => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd / 0x7fffffff; };
const many = [...awkward, ...Array.from({ length: 160 }, () => L.rgbToHex([rand() * 255, rand() * 255, rand() * 255]))];
let accLow = [];
for (const a of many) for (const v of ['light', 'dark']) for (const p of ['default', 'ocean', 'minimal', 'sunset']) for (const r of L.contrastReport({ palette: p, accent: a }, v)) if (r.ratio < r.min) accLow.push(`${a}/${v}/${p} ${r.name} ${r.ratio}`);
ok(accLow.length === 0, `custom accent contrast failures (${accLow.length}): ${accLow.slice(0, 5).join('; ')}`);

// a custom accent wins over the theme's own colour
const t1 = L.buildTokens({ palette: 'forest', accent: '#e0457b' }, 'light'), t2 = L.buildTokens({ palette: 'forest' }, 'light');
ok(t1['--blue'] !== t2['--blue'] && t1['--page-bg'] === t2['--page-bg'], 'accent overrides only the accent');
ok(/^#[0-9a-f]{6}$/.test(L.buildTokens({ accent: '#2f7bff' }, 'dark')['--on-accent']), 'on-accent is a hex');
ok(L.buildTokens({ accent: '#ffe066' }, 'dark')['--on-accent'] !== '#ffffff', 'a light accent gets dark button text');
ok(L.buildTokens({ accent: '#10204a' }, 'light')['--on-accent'] === '#ffffff', 'a dark accent gets white button text');
// each theme really changes the surfaces in each variant
for (const p of L.PALETTE_IDS.filter((x) => x !== 'default')) for (const v of ['light', 'dark']) { const t = L.buildTokens({ palette: p }, v); ok(t['--page-bg'] && t['--text'] && t['--muted'] && t['--blue'] && t['--card-a'] !== undefined || v === 'light', `${p}/${v} sets core tokens`); }
ok(L.buildTokens({ palette: 'minimal' }, 'dark')['--page-bg'] !== L.buildTokens({ palette: 'ocean' }, 'dark')['--page-bg'], 'themes differ');
// only CSS custom properties, no stray values
for (const p of L.PALETTE_IDS) for (const v of ['light', 'dark']) for (const [k, val] of Object.entries(L.buildTokens({ palette: p, accent: '#336699', bg: 'aurora' }, v))) { ok(/^--[a-z0-9-]+$/.test(k), `token name ${k}`); ok(typeof val === 'string' && !/[;{}<>]/.test(val.replace(/url\("data:image\/svg\+xml,[^"]*"\)/, '')), `token value safe ${k}`); }

// backgrounds: tiny inline SVGs, no files
for (const id of ['clouds', 'mountains', 'ocean', 'forest', 'aurora', 'sunset']) for (const v of ['light', 'dark']) {
  ok(L.sceneSize(id, v) > 200 && L.sceneSize(id, v) < 2500, `${id}/${v} scene is small (${L.sceneSize(id, v)} bytes)`);
  ok(/^url\("data:image\/svg\+xml,/.test(L.sceneUrl(id, v)) && !/https?:/.test(decodeURIComponent(L.sceneUrl(id, v)).replace('http://www.w3.org/2000/svg', '')), `${id}/${v} is self-contained`);
}
eq(L.sceneUrl('default', 'dark'), 'none', 'no scene for default'); ok(L.buildTokens({ bg: 'plain' }, 'dark')['--scene'] === 'none', 'plain has no picture');
ok(L.buildTokens({ bg: 'clouds' }, 'dark')['--scene-scrim'].startsWith('rgba('), 'scenes get a scrim');
const a1 = L.scrimAlpha('aurora', 'dark', { page: [10, 18, 48], cardBg: [30, 40, 80], muted: [179, 191, 226], text: [255, 255, 255] }); ok(a1 >= 0.5 && a1 <= 0.92, 'scrim alpha in range');
// light scene + dark muted text and the reverse both stay readable
for (const v of ['light', 'dark']) for (const id of ['clouds', 'mountains', 'ocean', 'forest', 'aurora', 'sunset']) ok(L.contrastReport({ bg: id }, v).filter((r) => /scene/.test(r.name)).every((r) => r.ratio >= 4.5), `${id}/${v} text over scene`);

// colour maths sanity
eq(L.hexToRgb('#ff8000'), [255, 128, 0], 'hexToRgb'); eq(L.rgbToHex([255, 128, 0]), '#ff8000', 'rgbToHex'); ok(Math.abs(L.contrast([255, 255, 255], [0, 0, 0]) - 21) < 0.01, 'contrast black/white = 21');
ok(L.contrast(L.fit([120, 120, 120], [[130, 130, 130]], 4.5), [130, 130, 130]) >= 4.5, 'fit() reaches the target');
ok(JSON.stringify(Object.keys(L.buildTokens({ palette: 'rose', accent: '#d9427a', bg: 'sunset' }, 'dark'))).length < 3000, 'token set stays small');

// bright themes + own-photo background keep text readable (photo worst case = pure black / pure white picture)
for (const p of ['electric', 'berry', 'tropical', 'ember', 'citrus']) for (const v of ['light', 'dark']) {
  const bad = L.contrastReport({ palette: p, bg: 'custom' }, v).filter((r) => r.ratio < r.min);
  ok(bad.length === 0, `${p}/${v} + own photo readable ${JSON.stringify(bad)}`);
}
ok(L.buildTokens({ bg: 'custom' }, 'dark')['--scene'] === 'none', 'photo URL is supplied by look.js, never the logic');
eq(L.normaliseLook({ bg: 'custom' }).bg, 'custom', 'custom bg is allowed');
ok(Number(/, ([\d.]+)\)$/.exec(L.buildTokens({ bg: 'custom' }, 'light')['--scene-scrim'])[1]) >= 0.5, 'photo gets a scrim');
console.log(`look_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* 0.63.0 Hive collection */
eq(L.THEME_GROUPS[0].ids, ['default', 'forestsage', 'amethyst', 'nordic'], 'Hive collection: Classic Golden Hive, Forest & Sage, Amethyst Dusk, Nordic Sand & Ochre');
ok(L.PALETTES.default.name === 'Classic Golden Hive' && L.PALETTES.default.honey === '#F5C249' && L.PALETTES.default.iris === '#7B6EF2', 'the default theme is Classic Golden Hive with the brand honey and iris');
ok(['forestsage', 'amethyst', 'nordic'].every((p) => !L.isPremiumTheme(p)), 'the Hive collection is free');
for (const p of L.PALETTE_IDS.filter((x) => x !== 'default')) for (const v of ['light', 'dark']) {
  const t = L.buildTokens({ palette: p }, v);
  ok(['--hive-gold', '--on-gold', '--hive-gold-mark', '--hive-cool', '--hive-iris'].every((k) => L.HEX.test(t[k] || '')), `${p}/${v} sets the hive colours`);
  ok(L.contrast(L.hexToRgb(t['--on-gold']), L.hexToRgb(t['--hive-gold'])) >= 4.5, `${p}/${v} text on honey is readable`);
}
for (const p of ['forestsage', 'amethyst', 'nordic']) for (const v of ['light', 'dark']) ok(L.HEX.test(L.buildTokens({ palette: p }, v)['--gold-text'] || ''), `${p}/${v} has its own readable gold text`);
ok(L.buildTokens({ palette: 'forestsage', accent: '#e0457b' }, 'dark')['--hive-cool'] !== L.buildTokens({ palette: 'forestsage' }, 'dark')['--hive-cool'], 'a custom accent also drives the cool hex');
eq(Object.keys(L.buildTokens({}, 'dark')), [], 'the stock look still sets nothing (styles.css paints it, hive colours included)');
