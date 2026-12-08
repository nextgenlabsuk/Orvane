// Our own QR encoder (app/js/qr.js), checked against published values and by reading every code back.
// Run: node tests/qr_test.mjs
const { qrMatrix, qrSvg, _qrInternals: Q } = await import('../app/js/qr.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };

// 1. Reed–Solomon: the worked "HELLO WORLD" 1-M example (thonky.com QR tutorial)
const hw = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
ok(Q.ecBytes(hw, 10).join(' ') === '196 35 39 119 235 215 231 226 93 23', 'Reed–Solomon matches the published example: ' + Q.ecBytes(hw, 10).join(' '));

// 2. Format bits for level M, masks 0–7 (the published table), read from both copies in the symbol
const FMT = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
for (let k = 0; k < 8; k++) {
  const m = qrMatrix('hello', { mask: k }); const n = m.length; const b = (x, y) => (m[y][x] ? '1' : '0');
  // copy 1: bit 14 (first) at (0,8) … per ISO 18004 figure 25
  const c1 = [b(0, 8), b(1, 8), b(2, 8), b(3, 8), b(4, 8), b(5, 8), b(7, 8), b(8, 8), b(8, 7), b(8, 5), b(8, 4), b(8, 3), b(8, 2), b(8, 1), b(8, 0)].join('');
  const c2 = [b(8, n - 1), b(8, n - 2), b(8, n - 3), b(8, n - 4), b(8, n - 5), b(8, n - 6), b(8, n - 7), b(n - 8, 8), b(n - 7, 8), b(n - 6, 8), b(n - 5, 8), b(n - 4, 8), b(n - 3, 8), b(n - 2, 8), b(n - 1, 8)].join('');
  ok(c1 === FMT[k] && c2 === FMT[k], `format bits, mask ${k}: ${c1} / ${c2}`);
  ok(m[n - 8][8] === true, `dark module, mask ${k}`);
}

// 3. Version 7 information = 0x07C94 (published), placed in both corners
{ const m = qrMatrix('x'.repeat(120), { mask: 0 }); const n = m.length; ok(n === 45, 'a 120-byte text needs version 7 (45×45): ' + n);
  let a = '', b = ''; for (let i = 17; i >= 0; i--) { const x = n - 11 + (i % 3), y = Math.floor(i / 3); a += m[y][x] ? 1 : 0; b += m[x][y] ? 1 : 0; }
  ok(a === '000111110010010100' && b === a, 'version 7 bits: ' + a + ' / ' + b); }

// 4. Finder patterns and timing
{ const m = qrMatrix('https://example.com'); const n = m.length; const row = (y, x0) => m[y].slice(x0, x0 + 7).map((v) => (v ? 1 : 0)).join('');
  ok(['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'].every((r, i) => row(i, 0) === r && row(i, n - 7) === r && row(n - 7 + i, 0) === r), 'three finder patterns');
  ok(m[6].slice(8, n - 8).every((v, i) => v === (i % 2 === 0)), 'timing row alternates'); }

// 5. Read every code back: undo the mask, walk the zig-zag, split the blocks, check every block's error correction
//    (all syndromes zero) and decode the text.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256); { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const syndromesZero = (cw, nec) => { for (let i = 0; i < nec; i++) { let s = 0; for (const c of cw) s = gmul(s, EXP[i]) ^ c; if (s) return false; } return true; };
const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];
function read(m) {
  const n = m.length; const v = (n - 17) / 4;
  const fmt = [0, 1, 2, 3, 4, 5, 7, 8].map((x) => m[8][x]).concat([7, 5, 4, 3, 2, 1, 0].map((y) => m[y][8])).map((b) => (b ? 1 : 0)).join('');
  const mask = FMT.indexOf(fmt); if (mask < 0) return { error: 'format ' + fmt };
  const isFn = (x, y) => {
    if ((x < 9 && y < 9) || (x >= n - 8 && y < 9) || (x < 9 && y >= n - 8) || x === 6 || y === 6) return true;
    if (v >= 7 && ((x >= n - 11 && y < 6) || (y >= n - 11 && x < 6))) return true;
    const al = ALIGN[v]; const last = al.length - 1;
    for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) { if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue; if (Math.abs(x - al[j]) <= 2 && Math.abs(y - al[i]) <= 2) return true; }
    return false;
  };
  const bits = [];
  for (let right = n - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) { const x = right - j; const y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert; if (isFn(x, y)) continue; bits.push(m[y][x] !== MASKS[mask](x, y) ? 1 : 0); } }
  const spec = Q.M[v]; const total = spec[0]; const cws = []; for (let i = 0; i < total; i++) cws.push(parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));
  const sizes = []; spec.slice(2).forEach(([b, d]) => { for (let i = 0; i < b; i++) sizes.push(d); });
  const blocks = sizes.map(() => []); let k = 0; const maxD = Math.max(...sizes);
  for (let i = 0; i < maxD; i++) sizes.forEach((d, bi) => { if (i < d) blocks[bi].push(cws[k++]); });
  for (let i = 0; i < spec[1]; i++) blocks.forEach((bl) => bl.push(cws[k++]));
  const rsOk = blocks.every((bl) => syndromesZero(bl, spec[1]));
  const data = blocks.flatMap((bl, bi) => bl.slice(0, sizes[bi]));
  const bs = data.map((c) => c.toString(2).padStart(8, '0')).join('');
  const mode = bs.slice(0, 4); const len = parseInt(bs.slice(4, 12), 2);
  const bytes = []; for (let i = 0; i < len; i++) bytes.push(parseInt(bs.slice(12 + i * 8, 20 + i * 8), 2));
  return { v, mask, mode, rsOk, text: new TextDecoder().decode(new Uint8Array(bytes)) };
}
const samples = ['a', 'https://nextgenlabsuk.github.io/orvane/app/#/pair/123456', 'Hivora · £2.99 · ✓', 'x'.repeat(40), 'y'.repeat(75), 'z'.repeat(100), 'q'.repeat(130), 'w'.repeat(178)];
for (const s of samples) for (let mk = -1; mk < 8; mk++) {
  const r = read(qrMatrix(s, { mask: mk }));
  ok(!r.error && r.mode === '0100' && r.rsOk && r.text === s, `read back "${s.slice(0, 20)}…" (${s.length} bytes, mask ${mk}): ${JSON.stringify({ ...r, text: r.text && r.text.slice(0, 20) })}`);
}
ok((() => { try { qrMatrix('x'.repeat(181)); return false; } catch (_) { return true; } })(), 'too long → clear error');
ok(/^<svg class="qr" viewBox="0 0 41 41"/.test(qrSvg('https://nextgenlabsuk.github.io/orvane/app/#/pair/123456')), 'the pairing link is version 4 (33 modules + quiet zone)');
console.log(`qr: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
