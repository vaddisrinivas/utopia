import { zlibSync } from "fflate";
import { file, utf8, type Bytes, type Tool } from "./kit";
import { bool, ch, N, nf, S, T, txt } from "./devutil-lib";
import { CODES } from "./devutil-fixtures";

// ================= PNG (8-bit grayscale or RGBA), written by hand over fflate's zlib =================
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const be32 = (n: number) => Uint8Array.of(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const chunk = (type: string, data: Uint8Array) => { const td = new Uint8Array(4 + data.length); td.set(utf8(type)); td.set(data, 4); const o = new Uint8Array(12 + data.length); o.set(be32(data.length)); o.set(td, 4); o.set(be32(crc32(td)), 8 + data.length); return o; };
/** px: w*h gray bytes (channels 1) or RGBA bytes (channels 4). */
export const png = (w: number, h: number, px: Uint8Array, channels: 1 | 4 = 1) => {
  const raw = new Uint8Array(h * (w * channels + 1));
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w * channels, (y + 1) * w * channels), y * (w * channels + 1) + 1);
  const ihdr = new Uint8Array(13); ihdr.set(be32(w)); ihdr.set(be32(h), 4); ihdr[8] = 8; ihdr[9] = channels === 1 ? 0 : 6;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", ihdr), chunk("IDAT", zlibSync(raw, { level: 9 })), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) (out.set(p, o), (o += p.length)); return out;
};

// ================= Reed–Solomon over GF(256) =================
const gf = (poly: number) => {
  const exp = new Uint8Array(512), log = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 256) x ^= poly; }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const mul = (a: number, b: number) => (a && b ? exp[log[a] + log[b]] : 0);
  /** ECC bytes for data with generator roots α^first … α^(first+n-1). */
  return (data: number[], n: number, first: number) => {
    let g = [1];
    for (let i = 0; i < n; i++) { const r = exp[i + first], ng = new Array(g.length + 1).fill(0); g.forEach((c, j) => { ng[j] ^= c; ng[j + 1] ^= mul(c, r); }); g = ng; }
    const rem = new Array(n).fill(0);
    for (const d of data) { const f = d ^ rem.shift()!; rem.push(0); if (f) for (let j = 0; j < n; j++) rem[j] ^= mul(g[j + 1], f); }
    return rem;
  };
};
const rsQR = gf(0x11d), rsDM = gf(0x12d);

// ================= QR Code (ISO 18004), versions 1–40 =================
export type Grid = boolean[][];
const ECL = { L: 0, M: 1, Q: 2, H: 3 } as const;
type Ecl = keyof typeof ECL;
export const ECC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
export const NUM_BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];
export const rawModules = (v: number) => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; } return r; };
const dataCodewords = (v: number, e: number) => Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[e][v - 1] * NUM_BLOCKS[e][v - 1];
export const alignPos = (v: number) => {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, out = [6];
  for (let p = v * 4 + 17 - 7; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
};
export const ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
/** One segment in the densest single mode that fits the whole text. */
const qrBits = (text: string, v: number) => {
  const bits: number[] = [], put = (x: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
  const vi = v < 10 ? 0 : v < 27 ? 1 : 2;
  if (/^\d*$/.test(text)) {
    put(1, 4); put(text.length, [10, 12, 14][vi]);
    for (let i = 0; i < text.length; i += 3) { const g = text.slice(i, i + 3); put(+g, g.length * 3 + 1); }
  } else if ([...text].every((c) => ALNUM.includes(c))) {
    put(2, 4); put(text.length, [9, 11, 13][vi]);
    for (let i = 0; i < text.length; i += 2) i + 1 < text.length ? put(ALNUM.indexOf(text[i]) * 45 + ALNUM.indexOf(text[i + 1]), 11) : put(ALNUM.indexOf(text[i]), 6);
  } else { const b = utf8(text); if (b.some((x) => x > 127)) (put(7, 4), put(26, 8)); put(4, 4); put(b.length, [8, 16, 16][vi]); b.forEach((x) => put(x, 8)); } // ECI 26 = UTF-8
  return bits;
};
export const qr = (text: string, ecl: Ecl = "M", forceMask = -1): Grid => {
  const e = ECL[ecl];
  let v = 1, bits: number[] = [];
  for (; v <= 40; v++) { bits = qrBits(text, v); if (bits.length <= dataCodewords(v, e) * 8) break; }
  if (v > 40) throw new Error("Too much data for a QR code");
  const cap = dataCodewords(v, e) * 8;
  bits.push(...new Array(Math.min(4, cap - bits.length)).fill(0));
  while (bits.length % 8) bits.push(0);
  const data: number[] = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let p = 0; data.length < cap / 8; p ^= 1) data.push(p ? 0x11 : 0xec);
  // split into blocks, add ECC, interleave
  const nb = NUM_BLOCKS[e][v - 1], el = ECC_PER_BLOCK[e][v - 1], raw = Math.floor(rawModules(v) / 8), short = nb - (raw % nb), sl = Math.floor(raw / nb);
  const blocks: number[][] = [], eccs: number[][] = [];
  for (let i = 0, k = 0; i < nb; i++) { const len = sl - el + (i < short ? 0 : 1), d = data.slice(k, (k += len)); blocks.push(d); eccs.push(rsQR(d, el, 0)); }
  const cw: number[] = [];
  for (let i = 0; i <= sl - el; i++) blocks.forEach((b) => i < b.length && cw.push(b[i]));
  for (let i = 0; i < el; i++) eccs.forEach((b) => cw.push(b[i]));
  // function patterns
  const n = v * 4 + 17, m: Grid = Array.from({ length: n }, () => new Array(n).fill(false)), fn: Grid = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x: number, y: number, d: boolean) => { m[y][x] = d; fn[y][x] = true; };
  for (let i = 0; i < n; i++) (set(6, i, i % 2 === 0), set(i, 6, i % 2 === 0));
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4); }
  const ap = alignPos(v);
  ap.forEach((ax, i) => ap.forEach((ay, j) => { if ((i === 0 && j === 0) || (i === 0 && j === ap.length - 1) || (i === ap.length - 1 && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const drawFormat = (mask: number) => {
    const d = ([1, 0, 3, 2][e] << 3) | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412, bit = (i: number) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  drawFormat(0);
  if (v >= 7) { let r = v; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = (v << 12) | r; for (let i = 0; i < 18; i++) { const d = ((b >>> i) & 1) === 1, a = n - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, d); set(c, a, d); } }
  // codewords, zigzag
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
      if (!fn[y][x] && k < cw.length * 8) { m[y][x] = ((cw[k >>> 3] >>> (7 - (k & 7))) & 1) === 1; k++; }
    }
  }
  const MASKS = [(x: number, y: number) => (x + y) % 2 === 0, (_: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0, (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const apply = (mask: number) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fn[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x]; };
  const penalty = () => {
    let p = 0;
    const lines = [...m, ...m.map((_, x) => m.map((r) => r[x]))];
    for (const l of lines) {
      for (let i = 0, run = 1; i < n; i++, run++) if (i === n - 1 || l[i] !== l[i + 1]) { if (run >= 5) p += run - 2; run = 0; }
      const s = l.map((b) => (b ? "1" : "0")).join("");
      for (const pat of ["00001011101", "10111010000"]) for (let i = s.indexOf(pat); i >= 0; i = s.indexOf(pat, i + 1)) p += 40;
    }
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
    const dark = m.reduce((a, r) => a + r.filter(Boolean).length, 0);
    return p + Math.abs(Math.ceil((dark * 100) / (n * n) / 5) - 10) * 10;
  };
  let best = forceMask;
  if (best < 0) { let bp = Infinity; for (let mk = 0; mk < 8; mk++) { apply(mk); drawFormat(mk); const p = penalty(); if (p < bp) (bp = p), (best = mk); apply(mk); } }
  apply(best); drawFormat(best);
  return m;
};

// ================= Data Matrix ECC200 (ASCII encodation, square sizes 10–132) =================
const DM_SIZES: [number, number, number, number][] = [ // size, data codewords, ecc codewords, blocks
  [10, 3, 5, 1], [12, 5, 7, 1], [14, 8, 10, 1], [16, 12, 12, 1], [18, 18, 14, 1], [20, 22, 18, 1], [22, 30, 20, 1], [24, 36, 24, 1], [26, 44, 28, 1], [32, 62, 36, 1], [36, 86, 42, 1], [40, 114, 48, 1], [44, 144, 56, 1], [48, 174, 68, 1],
  [52, 204, 84, 2], [64, 280, 112, 2], [72, 368, 144, 4], [80, 456, 192, 4], [88, 576, 224, 4], [96, 696, 272, 4], [104, 816, 336, 6], [120, 1050, 408, 6], [132, 1304, 496, 8],
];
export const datamatrix = (text: string): Grid => {
  const b = utf8(text), cw: number[] = [];
  for (let i = 0; i < b.length; i++) {
    if (b[i] >= 48 && b[i] <= 57 && b[i + 1] >= 48 && b[i + 1] <= 57) (cw.push(130 + (b[i] - 48) * 10 + b[i + 1] - 48), i++);
    else if (b[i] < 128) cw.push(b[i] + 1);
    else cw.push(235, b[i] - 127);
  }
  const sz = DM_SIZES.find((s) => s[1] >= cw.length); if (!sz) throw new Error("Too much data for a Data Matrix");
  const [S_, nd, ne, nb] = sz;
  if (cw.length < nd) cw.push(129);
  while (cw.length < nd) { const r = 129 + ((149 * (cw.length + 1)) % 253) + 1; cw.push(r > 254 ? r - 254 : r); } // randomized padding
  const all = [...cw];
  const perBlock = ne / nb;
  for (let k = 0; k < nb; k++) { const ecc = rsDM(cw.filter((_, i) => i % nb === k), perBlock, 1); ecc.forEach((x, j) => (all[nd + k + j * nb] = x)); }
  const R = S_ <= 26 ? 1 : S_ <= 52 ? 2 : S_ <= 104 ? 4 : 6, d = (S_ - 2 * R) / R, nr = d * R, nc = d * R;
  const arr: number[][] = Array.from({ length: nr }, () => new Array(nc).fill(0));
  const mod = (r: number, c: number, ch: number, bit: number) => { if (r < 0) (r += nr), (c += 4 - ((nr + 4) % 8)); if (c < 0) (c += nc), (r += 4 - ((nc + 4) % 8)); arr[r][c] = ch * 10 + bit; };
  const utah = (r: number, c: number, ch: number) => { mod(r - 2, c - 2, ch, 1); mod(r - 2, c - 1, ch, 2); mod(r - 1, c - 2, ch, 3); mod(r - 1, c - 1, ch, 4); mod(r - 1, c, ch, 5); mod(r, c - 2, ch, 6); mod(r, c - 1, ch, 7); mod(r, c, ch, 8); };
  const corner = (ch: number, pts: [number, number][]) => pts.forEach(([r, c], i) => mod(r, c, ch, i + 1));
  let ch = 1, r = 4, c = 0;
  do {
    if (r === nr && c === 0) corner(ch++, [[nr - 1, 0], [nr - 1, 1], [nr - 1, 2], [0, nc - 2], [0, nc - 1], [1, nc - 1], [2, nc - 1], [3, nc - 1]]);
    if (r === nr - 2 && c === 0 && nc % 4) corner(ch++, [[nr - 3, 0], [nr - 2, 0], [nr - 1, 0], [0, nc - 4], [0, nc - 3], [0, nc - 2], [0, nc - 1], [1, nc - 1]]);
    if (r === nr - 2 && c === 0 && nc % 8 === 4) corner(ch++, [[nr - 3, 0], [nr - 2, 0], [nr - 1, 0], [0, nc - 2], [0, nc - 1], [1, nc - 1], [2, nc - 1], [3, nc - 1]]);
    if (r === nr + 4 && c === 2 && !(nc % 8)) corner(ch++, [[nr - 1, 0], [nr - 1, nc - 1], [0, nc - 3], [0, nc - 2], [0, nc - 1], [1, nc - 3], [1, nc - 2], [1, nc - 1]]);
    do { if (r < nr && c >= 0 && !arr[r][c]) utah(r, c, ch++); r -= 2; c += 2; } while (r >= 0 && c < nc);
    r += 1; c += 3;
    do { if (r >= 0 && c < nc && !arr[r][c]) utah(r, c, ch++); r += 2; c -= 2; } while (r < nr && c >= 0);
    r += 3; c += 1;
  } while (r < nr || c < nc);
  if (!arr[nr - 1][nc - 1]) arr[nr - 1][nc - 1] = arr[nr - 2][nc - 2] = 1;
  const bitAt = (v: number) => (v === 1 ? true : v < 10 ? false : ((all[Math.floor(v / 10) - 1] >> (8 - (v % 10))) & 1) === 1);
  return Array.from({ length: S_ }, (_, y) => Array.from({ length: S_ }, (_, x) => {
    const iy = y % (d + 2), ix = x % (d + 2);
    if (iy === d + 1 || ix === 0) return true; // solid L
    if (iy === 0) return ix % 2 === 0;
    if (ix === d + 1) return iy % 2 === 1;
    return bitAt(arr[Math.floor(y / (d + 2)) * d + iy - 1][Math.floor(x / (d + 2)) * d + ix - 1]);
  }));
};

// ================= 1-D barcodes → module strings ("1" = bar) =================
const runs = (w: string, startBar = true) => [...w].map((n, i) => ((i % 2 === 0) === startBar ? "1" : "0").repeat(+n)).join("");
export const C128 = "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(" ");
const code128 = (s: string) => {
  const vals: number[] = []; let set = "";
  const digits = (k: number) => { let n = 0; while (/\d/.test(s[k + n] ?? "")) n++; return n; };
  const useC = (i: number, d: number) => (d >= 4 && (i === 0 || i + d === s.length || d >= 6)) || (i === 0 && d === 2 && s.length === 2);
  const putAB = (c: number, i: number) => {
    if (c > 127) throw new Error("Code 128 takes ASCII only");
    const ahead = [...s.slice(i)].map((x) => x.charCodeAt(0)).find((x) => x < 32 || x >= 96) ?? 96; // A only if a control char comes before lowercase
    const need = c < 32 ? "A" : c >= 96 ? "B" : set === "A" || set === "B" ? set : ahead < 32 ? "A" : "B";
    if (set !== need) vals.push(set === "" ? (need === "A" ? 103 : 104) : need === "A" ? 101 : 100), (set = need);
    vals.push(need === "A" && c < 32 ? c + 64 : c - 32);
  };
  for (let i = 0; i < s.length; ) {
    const d = digits(i);
    if (set !== "C" && useC(i, d)) { vals.push(set === "" ? 105 : 99); set = "C"; for (let k = 0; k + 1 < d; k += 2, i += 2) vals.push(+s.slice(i, i + 2)); if (d % 2) (putAB(s.charCodeAt(i), i), i++); continue; }
    putAB(s.charCodeAt(i), i); i++;
  }
  if (!vals.length) throw new Error("Nothing to encode");
  vals.push(vals.reduce((a, v, k) => a + v * (k || 1), 0) % 103, 106);
  return vals.map((v) => runs(C128[v])).join("");
};
export const L = "0001101 0011001 0010011 0111101 0100011 0110001 0101111 0111011 0110111 0001011".split(" "), G = L.map((x) => [...x].reverse().map((b) => (b === "1" ? "0" : "1")).join("")), Rr = L.map((x) => [...x].map((b) => (b === "1" ? "0" : "1")).join(""));
export const PAR = "LLLLLL LLGLGG LLGGLG LLGGGL LGLLGG LGGLLG LGGGLL LGLGLG LGLGGL LGGLGL".split(" ");
export const gtinCheck = (d: string) => String((10 - ([...d].reverse().reduce((a, x, i) => a + +x * (i % 2 ? 1 : 3), 0) % 10)) % 10);
const withCheck = (s: string, len: number) => { if (!/^\d+$/.test(s)) throw new Error("Digits only"); if (s.length === len - 1) return s + gtinCheck(s); if (s.length === len) { if (gtinCheck(s.slice(0, -1)) !== s.slice(-1)) throw new Error(`Bad check digit (should be ${gtinCheck(s.slice(0, -1))})`); return s; } throw new Error(`Needs ${len - 1} or ${len} digits`); };
const ean = (s: string) => {
  if (s.length <= 8 && s.length >= 7) { const d = withCheck(s, 8); return "101" + [...d.slice(0, 4)].map((x) => L[+x]).join("") + "01010" + [...d.slice(4)].map((x) => Rr[+x]).join("") + "101"; }
  const d = withCheck(s, 13), p = PAR[+d[0]];
  return "101" + [...d.slice(1, 7)].map((x, i) => (p[i] === "L" ? L : G)[+x]).join("") + "01010" + [...d.slice(7)].map((x) => Rr[+x]).join("") + "101";
};
export const C39: Record<string, string> = Object.fromEntries("0:000110100 1:100100001 2:001100001 3:101100000 4:000110001 5:100110000 6:001110000 7:000100101 8:100100100 9:001100100 A:100001001 B:001001001 C:101001000 D:000011001 E:100011000 F:001011000 G:000001101 H:100001100 I:001001100 J:000011100 K:100000011 L:001000011 M:101000010 N:000010011 O:100010010 P:001010010 Q:000000111 R:100000110 S:001000110 T:000010110 U:110000001 V:011000001 W:111000000 X:010010001 Y:110010000 Z:011010000 -:010000101 .:110000100 _:011000100 *:010010100 $:010101000 /:010100010 +:010001010 %:000101010".split(" ").map((p) => [p[0] === "_" ? " " : p[0], p.slice(2)]));
const code39 = (s: string, check: boolean) => {
  const t = s.toUpperCase(); for (const c of t) if (!(c in C39) || c === "*") throw new Error(`Code 39 can't encode "${c}"`);
  const order = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%", full = `*${t}${check ? order[[...t].reduce((a, c) => a + order.indexOf(c), 0) % 43] : ""}*`;
  return [...full].map((c) => runs([...C39[c]].map((w) => (w === "1" ? "2" : "1")).join(""))).join("0");
};
const C93 = "131112 111213 111312 111411 121113 121212 121311 111114 131211 141111 211113 211212 211311 221112 221211 231111 112113 112212 112311 122112 132111 111123 111222 111321 121122 131121 212112 212211 211122 211221 221121 222111 112122 112221 122121 123111 121131 311112 311211 321111 112131 113121 211131 121221 312111 311121 122211".split(" ");
const code93 = (s: string) => {
  const ch = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%", t = s.toUpperCase(), v = [...t].map((c) => { const k = ch.indexOf(c); if (k < 0) throw new Error(`Code 93 can't encode "${c}"`); return k; });
  const chk = (a: number[], max: number) => a.reduceRight((acc, x, i) => acc + x * (((a.length - 1 - i) % max) + 1), 0) % 47;
  const c = chk(v, 20), k = chk([...v, c], 15);
  return [runs("111141"), ...[...v, c, k].map((x) => runs(C93[x])), runs("111141"), "1"].join("");
};
const ITF = "11331 31113 13113 33111 11313 31311 13311 11133 31131 13131".split(" ");
const itf14 = (s: string) => {
  const d = withCheck(s.replace(/\s/g, ""), 14); let out = runs("1111");
  for (let i = 0; i < 14; i += 2) { const a = ITF[+d[i]], b = ITF[+d[i + 1]]; for (let k = 0; k < 5; k++) out += "1".repeat(+a[k]) + "0".repeat(+b[k]); }
  return out + runs("311");
};
const CBAR: Record<string, string> = Object.fromEntries("0:0000011 1:0000110 2:0001001 3:1100000 4:0010010 5:1000010 6:0100001 7:0100100 8:0110000 9:1001000 -:0001100 $:0011000 ::1000101 /:1010001 .:1010100 +:0010101 A:0011010 B:0101001 C:0001011 D:0001110".split(" ").map((p) => [p[0], p.slice(2)]));
const codabar = (s: string) => {
  let t = s.toUpperCase(); if (!/^[ABCD]/.test(t)) t = "A" + t + "B"; if (!/^[ABCD][0-9\-$:/.+]*[ABCD]$/.test(t)) throw new Error("Codabar: digits and - $ : / . + between start/stop letters A–D");
  return [...t].map((c) => runs([...CBAR[c]].map((w) => (w === "1" ? "2" : "1")).join(""))).join("0");
};
const ONE_D: Record<string, (s: string) => string> = { CODE128: code128, EANX: ean, UPCA: (s) => ean("0" + s), CODE39: (s) => code39(s, false), CODE93: code93, ITF14: itf14, CODABAR: codabar };

// ================= Rendering =================
const svgGrid = (g: Grid, scale: number, quiet: number, fg = "#000", bg = "#fff") => {
  const n = g.length, w = g[0].length, W = (w + 2 * quiet) * scale, H = (n + 2 * quiet) * scale; let path = "";
  g.forEach((row, y) => { for (let x = 0; x < w; x++) if (row[x]) { let e = x; while (e + 1 < w && row[e + 1]) e++; path += `M${x + quiet} ${y + quiet}h${e - x + 1}v1h-${e - x + 1}z`; x = e; } });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${w + 2 * quiet} ${n + 2 * quiet}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${bg}"/><path fill="${fg}" d="${path}"/></svg>`;
};
export const pngGrid = (g: Grid, scale: number, quiet: number) => {
  const h = g.length, w = g[0].length, W = (w + 2 * quiet) * scale, H = (h + 2 * quiet) * scale, px = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x]) for (let dy = 0; dy < scale; dy++) px.fill(0, ((y + quiet) * scale + dy) * W + (x + quiet) * scale, ((y + quiet) * scale + dy) * W + (x + quiet + 1) * scale);
  return png(W, H, px);
};
const bars = (mods: string, height: number): Grid => { const row = [...mods].map((b) => b === "1"); return Array.from({ length: height }, () => row); };
export const symbol = (type: string, data: string): { grid: Grid; quiet: number } => {
  if (type === "QRCODE") return { grid: qr(data, "M"), quiet: 4 };
  if (type === "DATAMATRIX") return { grid: datamatrix(data), quiet: 1 };
  const f = ONE_D[type]; if (!f) throw new Error(`Unsupported barcode type ${type}`);
  const mods = f(data.trim()); return { grid: bars(mods, Math.max(20, Math.round(mods.length * 0.3))), quiet: 10 };
};
/** PNG, SVG, or TEXT (the modules as 0/1 rows; one row for 1-D codes). */
const out = (name: string, g: Grid, quiet: number, fmt: string, scale: number): Bytes | string =>
  fmt === "TEXT" ? gridText(g.every((r) => r === g[0]) ? [g[0]] : g) : fmt === "SVG" ? file(`${name}.svg`, svgGrid(g, scale, quiet), "image/svg+xml") : file(`${name}.png`, pngGrid(g, scale, quiet), "image/png");
const vEsc = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
const wEsc = (s: string) => s.replace(/[\\;,:"]/g, "\\$&");
const fit = (g: Grid, quiet: number, size: number) => Math.max(1, Math.floor(size / (g.length + 2 * quiet)));
const gridText = (g: Grid) => g.map((r) => r.map((b) => (b ? "1" : "0")).join("")).join("\n");
const isPng = (o: unknown) => { const d = (o as Bytes).data; return d[0] === 137 && d[1] === 80 && (o as Bytes).mime === "image/png"; };

export const tools: Tool[] = [
  T("util.qr", "QR Code", "image", "Render text or a URL as a QR code (PNG or SVG).", [txt("text", "https://example.com"), nf("size", 512, { label: "Size (px)" }), ch("ecc", ["M", "L", "Q", "H"], "M", { label: "Error correction" }), ch("format", ["PNG", "SVG", "TEXT"])],
    (i) => { const g = qr(S(i.text), S(i.ecc, "M") as Ecl); return out("qr", g, 4, S(i.format, "PNG"), fit(g, 4, N(i.size, 512))); },
    [[{ text: "HELLO WORLD", ecc: "M", format: "TEXT" }, CODES["QRCODE|HELLO WORLD"]], [{ text: "HELLO WORLD", ecc: "Q", format: "SVG", size: 29 }, (o) => str_((o as Bytes).data).includes('viewBox="0 0 29 29"')],
      [{ text: "https://example.com", size: 300 }, (o) => isPng(o) && new DataView((o as Bytes).data.buffer).getUint32(16) === 297]]),
  T("util.barcode", "Barcode Generator", "image", "Code 128, EAN-13/8, UPC-A, Code 39/93, ITF-14, Codabar, Data Matrix or QR as PNG or SVG.", [txt("data", "Hello-123"), ch("type", ["CODE128", "EANX", "UPCA", "CODE39", "CODE93", "ITF14", "CODABAR", "DATAMATRIX", "QRCODE"]), nf("scale", 4), ch("format", ["PNG", "SVG", "TEXT"])],
    (i) => { const t = S(i.type, "CODE128"), { grid, quiet } = symbol(t, S(i.data)); return out(t.toLowerCase(), grid, quiet, S(i.format, "PNG"), Math.min(40, Math.max(1, N(i.scale, 4)))); },
    [...Object.entries(CODES).map(([k, v]): [object, string] => [{ type: k.split("|")[0], data: k.split("|")[1], format: "TEXT" }, v]), [{ data: "Hello-123", type: "CODE128", format: "PNG", scale: 2 }, isPng], [{ data: "590123412345", type: "EANX", format: "SVG", scale: 1 }, (o) => str_((o as Bytes).data).startsWith("<svg") && str_((o as Bytes).data).includes('viewBox="0 0 115 ')]]),
  T("wifi-qr", "Wi-Fi QR Code", "image", "A QR code that joins a Wi-Fi network when scanned.", [txt("ssid", "", { label: "Network name" }), txt("password", ""), ch("security", ["WPA", "WEP", "none"]), bool("hidden"), ch("format", ["PNG", "SVG"])],
    (i) => {
      const sec = S(i.security, "WPA"), payload = `WIFI:T:${sec === "none" ? "nopass" : sec};S:${wEsc(S(i.ssid))};${sec === "none" ? "" : `P:${wEsc(S(i.password))};`}${i.hidden ? "H:true;" : ""};`;
      if (!S(i.ssid)) throw new Error("Enter the network name");
      const g = qr(payload, "M"); return [out("wifi", g, 4, S(i.format, "PNG"), fit(g, 4, 512)), file("wifi.txt", payload, "text/plain")];
    },
    [[{ ssid: "Cafe;Guest", password: 'p"w:1', security: "WPA", hidden: true }, (o) => str_((o as Bytes[])[1].data) === 'WIFI:T:WPA;S:Cafe\\;Guest;P:p\\"w\\:1;H:true;;' && isPng((o as Bytes[])[0])],
      [{ ssid: "Open", security: "none", format: "SVG" }, (o) => str_((o as Bytes[])[1].data) === "WIFI:T:nopass;S:Open;;"]]),
  T("util.vcard-qr", "Contact QR Code (vCard)", "image", "A QR code that adds a contact when scanned.", [txt("name", "Ada Lovelace"), txt("phone", ""), txt("email", ""), txt("org", "", { label: "Organization" }), ch("format", ["PNG", "SVG"])],
    (i) => {
      const nm = S(i.name).trim(); if (!nm) throw new Error("Enter a name");
      const parts = nm.split(/\s+/), last = parts.length > 1 ? parts.pop()! : "", first = parts.join(" ");
      const v = ["BEGIN:VCARD", "VERSION:3.0", `N:${vEsc(last)};${vEsc(first)};;;`, `FN:${vEsc(nm)}`, S(i.org) && `ORG:${vEsc(S(i.org))}`, S(i.phone) && `TEL;TYPE=CELL:${S(i.phone).trim()}`, S(i.email) && `EMAIL:${S(i.email).trim()}`, "END:VCARD"].filter(Boolean).join("\r\n");
      const g = qr(v, "M"); return [out("contact", g, 4, S(i.format, "PNG"), fit(g, 4, 512)), file("contact.vcf", v, "text/vcard")];
    },
    [[{ name: "Ada Lovelace", phone: "+44 20 7946 0000", email: "ada@example.com", format: "PNG" }, (o) => str_((o as Bytes[])[1].data) === "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Lovelace;Ada;;;\r\nFN:Ada Lovelace\r\nTEL;TYPE=CELL:+44 20 7946 0000\r\nEMAIL:ada@example.com\r\nEND:VCARD" && isPng((o as Bytes[])[0])]]),
];
const str_ = (b: Uint8Array) => new TextDecoder().decode(b);
