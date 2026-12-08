/* ==========================================================================
   Hivora — tiny QR code maker (for the Kitchen Display pairing screen).
   Byte mode, error correction M, versions 1–9 (up to 180 bytes: plenty for a link). No outside code.
   Follows ISO/IEC 18004: Reed–Solomon over GF(256) (0x11d), finder/timing/alignment patterns,
   format and version information, zig-zag placement and the 8 masks (lowest penalty wins).
   qrMatrix(text) → rows of booleans (true = dark).  qrSvg(text) → an <svg> string.
   ========================================================================== */

// [total codewords, ec codewords per block, [blocks, data codewords per block]...] for level M
const M = [null,
  [26, 10, [1, 16]], [44, 16, [1, 28]], [70, 26, [1, 44]], [100, 18, [2, 32]], [134, 24, [2, 43]],
  [172, 16, [4, 27]], [196, 18, [4, 31]], [242, 22, [2, 38], [2, 39]], [292, 22, [3, 36], [2, 37]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

const EXP = new Uint8Array(512); const LOG = new Uint8Array(256);
{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function ecBytes(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const ng = new Array(g.length + 1).fill(0); for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= mul(g[j], EXP[i]); } g = ng; }
  const r = new Array(n).fill(0);
  for (const d of data) { const f = d ^ r.shift(); r.push(0); if (f) for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f); }
  return r;
}
const dataCap = (v) => M[v].slice(2).reduce((s, [b, d]) => s + b * d, 0);

function codewords(bytes, v) {
  const cap = dataCap(v); const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let p = 0; data.length < cap; p++) data.push(p % 2 ? 0x11 : 0xec);
  const blocks = []; let k = 0;
  for (const [n, d] of M[v].slice(2)) for (let i = 0; i < n; i++) { const blk = data.slice(k, k + d); k += d; blocks.push([blk, ecBytes(blk, M[v][1])]); }
  const out = []; const maxD = Math.max(...blocks.map((b) => b[0].length));
  for (let i = 0; i < maxD; i++) blocks.forEach(([d]) => { if (i < d.length) out.push(d[i]); });
  for (let i = 0; i < M[v][1]; i++) blocks.forEach(([, e]) => out.push(e[i]));
  return out;
}

const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];

function build(v, cw, mask) {
  const size = 17 + 4 * v;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= size || y >= size) continue; const d = Math.max(Math.abs(dx), Math.abs(dy)); set(x, y, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const al = ALIGN[v]; const last = al.length - 1;
  al.forEach((ay, i) => al.forEach((ax, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  // format information (level M = 0)
  const data = mask; let rem = data; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const fbits = ((data << 10) | rem) ^ 0x5412; const fb = (i) => ((fbits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, fb(i));
  set(8, 7, fb(6)); set(8, 8, fb(7)); set(7, 8, fb(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, fb(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, fb(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, fb(i));
  set(8, size - 8, true);
  if (v >= 7) {
    let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const vb = (v << 12) | r;
    for (let i = 0; i < 18; i++) { const dark = ((vb >>> i) & 1) === 1; const a = size - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, dark); set(b, a, dark); }
  }
  let bit = 0; const total = cw.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j; const up = ((right + 1) & 2) === 0; const y = up ? size - 1 - vert : vert;
      if (fn[y][x]) continue;
      let dark = bit < total ? ((cw[bit >>> 3] >>> (7 - (bit & 7))) & 1) === 1 : false; bit++;
      if (MASKS[mask](x, y)) dark = !dark;
      m[y][x] = dark;
    }
  }
  return m;
}

function penalty(m) {
  const n = m.length; let p = 0; let dark = 0;
  const lines = [];
  for (let i = 0; i < n; i++) { lines.push(m[i]); lines.push(m.map((r) => r[i])); }
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) { if (i < n && line[i] === line[i - 1]) run++; else { if (run >= 5) p += run - 2; run = 1; } }
    const s = `0000${line.map((b) => (b ? 1 : 0)).join('')}0000`;   // the edge counts as light
    for (const pat of ['10111010000', '00001011101']) for (let i = s.indexOf(pat); i !== -1; i = s.indexOf(pat, i + 1)) p += 40;
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
  m.forEach((r) => r.forEach((b) => { if (b) dark++; }));
  p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

/** The QR code for `text` as rows of booleans (true = dark). `mask` forces a mask (tests); otherwise the best one is picked. */
export function qrMatrix(text, { mask = -1, version = 0 } = {}) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let v = version || 1; while (v <= 9 && dataCap(v) < bytes.length + 2) v++;
  if (v > 9) throw new Error('Too long for a QR code here');
  const cw = codewords(bytes, v);
  if (mask >= 0) return build(v, cw, mask);
  let best = null, bestP = Infinity;
  for (let k = 0; k < 8; k++) { const mm = build(v, cw, k); const pp = penalty(mm); if (pp < bestP) { best = mm; bestP = pp; } }
  return best;
}

/** An SVG of the QR code (dark on light, with the 4-module quiet zone scanners need). */
export function qrSvg(text, { label = 'QR code' } = {}) {
  const m = qrMatrix(text); const n = m.length; const q = 4; const s = n + q * 2;
  let d = '';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + q} ${y + q}h1v1h-1z`; }));
  return `<svg class="qr" viewBox="0 0 ${s} ${s}" role="img" aria-label="${label.replace(/"/g, '&quot;')}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/* for tests */
export const _qrInternals = { ecBytes, codewords, M };
