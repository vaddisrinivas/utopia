// QR code encoder (ISO/IEC 18004): numeric/alphanumeric/byte modes, versions 1–40, levels L/M/Q/H, Reed–Solomon, masking.

const ECC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];
export const LEVELS = ["L", "M", "Q", "H"] as const;
const FORMAT_BITS = [1, 0, 3, 2]; // L, M, Q, H
const ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

const rawModules = (v: number) => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const a = Math.floor(v / 7) + 2; r -= (25 * a - 10) * a - 55; if (v >= 7) r -= 36; } return r; };
const dataCodewords = (v: number, l: number) => Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[l][v - 1] * BLOCKS[l][v - 1];
const alignPos = (v: number) => { if (v === 1) return []; const n = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, r = [6]; for (let p = v * 4 + 10; r.length < n; p -= step) r.splice(1, 0, p); return r; };

// GF(256) with x^8 + x^4 + x^3 + x^2 + 1
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const gmul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function rsRemainder(data: number[], deg: number): number[] {
  let gen = [1];
  for (let i = 0; i < deg; i++) { const ng = new Array(gen.length + 1).fill(0); gen.forEach((c, j) => { ng[j] ^= c; ng[j + 1] ^= gmul(c, EXP[i]); }); gen = ng; }
  const res = new Array(deg).fill(0);
  for (const b of data) { const f = b ^ res.shift()!; res.push(0); for (let j = 0; j < deg; j++) res[j] ^= gmul(gen[j + 1], f); }
  return res;
}

/** Encode text as a QR matrix (true = dark), smallest version that fits at the given level. */
export function qr(text: string, level: (typeof LEVELS)[number] = "M", forceMask = -1): boolean[][] {
  const l = LEVELS.indexOf(level);
  if (l < 0) throw new Error("Error correction must be L, M, Q or H");
  const bytes = new TextEncoder().encode(text), mode = /^\d*$/.test(text) ? 1 : [...text].every((c) => ALNUM.includes(c)) ? 2 : 4;
  const ccBits = (v: number) => (mode === 1 ? [10, 12, 14] : mode === 2 ? [9, 11, 13] : [8, 16, 16])[v < 10 ? 0 : v < 27 ? 1 : 2];
  const payloadBits = mode === 1 ? Math.floor(text.length / 3) * 10 + [0, 4, 7][text.length % 3] : mode === 2 ? Math.floor(text.length / 2) * 11 + (text.length % 2) * 6 : bytes.length * 8;
  let ver = 1;
  while (ver <= 40 && 4 + ccBits(ver) + payloadBits > dataCodewords(ver, l) * 8) ver++;
  if (ver > 40) throw new Error("Too much data for a QR code");
  const bits: number[] = [], put = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(mode, 4); put(mode === 4 ? bytes.length : text.length, ccBits(ver));
  if (mode === 1) for (let i = 0; i < text.length; i += 3) { const g = text.slice(i, i + 3); put(+g, g.length * 3 + 1); }
  else if (mode === 2) for (let i = 0; i < text.length; i += 2) { const a = ALNUM.indexOf(text[i]); if (i + 1 < text.length) put(a * 45 + ALNUM.indexOf(text[i + 1]), 11); else put(a, 6); }
  else for (const b of bytes) put(b, 8);
  const cap = dataCodewords(ver, l) * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let p = 0xec; bits.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
  const data = Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));
  // Split into blocks, add error correction, interleave.
  const nb = BLOCKS[l][ver - 1], ecl = ECC_PER_BLOCK[l][ver - 1], raw = Math.floor(rawModules(ver) / 8), short = nb - (raw % nb), slen = Math.floor(raw / nb), blocks: number[][] = [];
  for (let i = 0, k = 0; i < nb; i++) { const dat = data.slice(k, k + slen - ecl + (i < short ? 0 : 1)); k += dat.length; const ecc = rsRemainder(dat, ecl); if (i < short) dat.push(0); blocks.push([...dat, ...ecc]); }
  const words: number[] = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== slen - ecl || j >= short) words.push(b[i]); });
  // Function patterns.
  const size = ver * 4 + 17, mod = Array.from({ length: size }, () => new Array<boolean>(size).fill(false)), fn = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, v: boolean) => { mod[y][x] = v; fn[y][x] = true; };
  for (let i = 0; i < size; i++) (set(6, i, i % 2 === 0), set(i, 6, i % 2 === 0));
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, dd = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, dd !== 2 && dd !== 4); }
  const ap = alignPos(ver);
  ap.forEach((ax, i) => ap.forEach((ay, j) => { if ((i === 0 && j === 0) || (i === 0 && j === ap.length - 1) || (i === ap.length - 1 && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask: number) => {
    const d = (FORMAT_BITS[l] << 3) | mask; let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412, bit = (i: number) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (ver >= 7) {
    let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (ver << 12) | r;
    for (let i = 0; i < 18; i++) { const v = ((b >>> i) & 1) === 1, a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, v); set(c, a, v); }
  }
  // Data in the zig-zag.
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fn[y][x] && bi < words.length * 8) { mod[y][x] = ((words[bi >>> 3] >>> (7 - (bi & 7))) & 1) === 1; bi++; }
    }
  }
  const MASK = [(x: number, y: number) => (x + y) % 2 === 0, (_: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0, (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const apply = (k: number) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASK[k](x, y)) mod[y][x] = !mod[y][x]; };
  let best = forceMask, bestP = Infinity;
  if (best < 0)
    for (let k = 0; k < 8; k++) { apply(k); format(k); const p = penalty(mod); if (p < bestP) (bestP = p), (best = k); apply(k); }
  apply(best); format(best);
  return mod;
}
function penalty(m: boolean[][]): number {
  const n = m.length, at = (x: number, y: number, t: boolean) => (t ? m[x][y] : m[y][x]);
  let p = 0, dark = 0;
  for (const t of [false, true])
    for (let y = 0; y < n; y++) {
      let run = 1, bitsW = 0;
      for (let x = 0; x < n; x++) {
        const v = at(x, y, t);
        if (x && v === at(x - 1, y, t)) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else if (x) run = 1;
        bitsW = ((bitsW << 1) & 0x7ff) | (v ? 1 : 0);
        if (x >= 10 && (bitsW === 0x5d0 || bitsW === 0x05d)) p += 40;
      }
    }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (m[y][x]) dark++; if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3; }
  return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** SVG of a QR matrix with a quiet zone, as one path. */
export function qrSvg(m: boolean[][], px = 8, dark = "#000", light = "#fff", quiet = 4): string {
  const n = m.length + quiet * 2, d: string[] = [];
  m.forEach((row, y) => { for (let x = 0; x < row.length; ) { if (!row[x]) { x++; continue; } let e = x; while (e < row.length && row[e]) e++; d.push(`M${x + quiet} ${y + quiet}h${e - x}v1h${x - e}z`); x = e; } });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * px}" height="${n * px}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path fill="${dark}" d="${d.join("")}"/></svg>`;
}
