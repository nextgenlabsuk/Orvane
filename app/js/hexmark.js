/* ==========================================================================
   Hivora — the three-hex mark (0.63.0)
   The cluster from the app icon (honey on top, cobalt and iris below), as a tiny inline SVG for badges, corners and headings.
   By default it paints with the current theme's hive colours (--hive-gold / --hive-cool / --hive-iris), so it follows the theme.
   Pass `colors` to draw it in fixed colours (e.g. a theme preview that isn't applied yet). Decorative: hidden from screen readers.
   ========================================================================== */
const hex = (cx, cy, r) => { let d = ''; for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 90); d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`; } return `${d}Z`; };
const R = 5.4;                                    // pointy-top hexes, touching edge to edge with a hairline gap, like the icon
const W = R * Math.sqrt(3);
const CELLS = [[12, 6.2], [12 - W / 2 - 0.35, 6.2 + R * 1.5 + 0.4], [12 + W / 2 + 0.35, 6.2 + R * 1.5 + 0.4]];
const SAFE = /^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]+\)|rgba?\([\d.,\s%]+\))$/i;

/** `size` in px (width; height follows), `colors` = [top, bottom-left, bottom-right], `mono` = one colour for all three. */
export function hexMark({ size = 16, colors = null, mono = '', className = '' } = {}) {
  const c = mono ? [mono, mono, mono] : (colors || ['var(--hive-gold)', 'var(--hive-cool)', 'var(--hive-iris)']);
  const fill = c.map((x) => (SAFE.test(String(x)) ? x : 'currentColor'));
  const h = Math.round(size * 22 / 24 * 10) / 10;
  return `<svg class="hexmark${className ? ` ${className}` : ''}" width="${size}" height="${h}" viewBox="0 0 24 22" aria-hidden="true" focusable="false">${CELLS.map(([x, y], i) => `<path d="${hex(x, y, R)}" fill="${fill[i]}"/>`).join('')}</svg>`;
}
