// Barcode reader: QR codes (finder detection, perspective sampling, Reed–Solomon correction) and
// 1-D EAN-13/UPC-A/EAN-8, Code 128 and Code 39 by scan lines. Pure TypeScript over decoded pixels.
import { type Bytes, type Tool } from "./kit";
import { fils, T } from "./devutil-lib";
import { decodeImage, encodeImage } from "./image-formats";
import { type Img } from "./image-core";
import { rotate, resize } from "./image-ops";
import { ALNUM, alignPos, C128, C39, ECC_PER_BLOCK, L, NUM_BLOCKS, PAR, pngGrid, qr, rawModules, symbol, type Grid } from "./devutil-codes";

// ---- binarization (local mean over a window, via an integral image)
type Bin = { w: number; h: number; dark: Uint8Array };
function binarize(im: Img, invert = false): Bin {
  const { w, h, d } = im, g = new Float64Array(w * h), I = new Float64Array((w + 1) * (h + 1));
  for (let k = 0; k < w * h; k++) { const a = d[k * 4 + 3] / 255; g[k] = (0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2]) * a + 255 * (1 - a); }
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
  const r = Math.max(7, Math.round(Math.min(w, h) / 12)), dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    const mean = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    const v = g[y * w + x], isDark = v < Math.min(mean - 4, 200) || (v < 90 && v <= mean + 10);
    dark[y * w + x] = +(invert ? !isDark : isDark);
  }
  return { w, h, dark };
}
const at = (b: Bin, x: number, y: number) => { const xi = Math.floor(x), yi = Math.floor(y); return xi >= 0 && yi >= 0 && xi < b.w && yi < b.h && b.dark[yi * b.w + xi] === 1; };

// ---- QR: finder patterns
type Pt = { x: number; y: number };
type Finder = Pt & { m: number; n: number };
const ratioOk = (c: number[]) => {
  const t = c.reduce((a, b) => a + b, 0);
  if (t < 7 || c.some((x) => !x)) return false;
  const m = t / 7, v = m / 1.6;
  return Math.abs(m - c[0]) < v && Math.abs(m - c[1]) < v && Math.abs(3 * m - c[2]) < 3 * v && Math.abs(m - c[3]) < v && Math.abs(m - c[4]) < v;
};
/** Runs B W B W B through (x, y) along direction (dx, dy); returns the centre offset and module size, or null. */
function cross(b: Bin, x: number, y: number, dx: number, dy: number, max: number): { c: number; m: number } | null {
  const c = [0, 0, 0, 0, 0];
  let i = 0;
  while (at(b, x - dx * i, y - dy * i)) { c[2]++; i++; }
  for (const [k, want] of [[1, false], [0, true]] as const) { while (i < max * 4 && at(b, x - dx * i, y - dy * i) === want) { c[k]++; i++; } }
  i = 1;
  while (at(b, x + dx * i, y + dy * i)) { c[2]++; i++; }
  const s2 = i;
  for (const [k, want] of [[3, false], [4, true]] as const) { while (i < max * 4 && at(b, x + dx * i, y + dy * i) === want) { c[k]++; i++; } }
  if (!ratioOk(c)) return null;
  const end = s2 + c[3] + c[4]; // offset after the last run
  return { c: end - c[4] - c[3] - c[2] / 2, m: c.reduce((a, v) => a + v, 0) / 7 };
}
function finders(b: Bin): Finder[] {
  const found: Finder[] = [], step = Math.max(1, Math.floor(b.h / 300));
  for (let y = 0; y < b.h; y += step) {
    const c = [0, 0, 0, 0, 0];
    let k = 0;
    for (let x = 0; x <= b.w; x++) {
      const d = x < b.w && at(b, x, y);
      if (d === (k % 2 === 0)) { c[k]++; continue; }
      if (k < 4) { if (k === 0 && !c[0]) continue; k++; c[k] = 1; continue; }
      if (ratioOk(c)) {
        const cx = x - c[4] - c[3] - c[2] / 2, v = cross(b, cx, y, 0, 1, c[2]);
        if (v) {
          const cy = y + v.c, hz = cross(b, cx, cy, 1, 0, c[2]);
          if (hz) {
            const fx = cx + hz.c, m = (hz.m + v.m) / 2, f = found.find((p) => Math.abs(p.x - fx) < p.m * 2 && Math.abs(p.y - cy) < p.m * 2 && Math.abs(p.m - m) < p.m);
            if (f) { f.x = (f.x * f.n + fx) / (f.n + 1); f.y = (f.y * f.n + cy) / (f.n + 1); f.m = (f.m * f.n + m) / (f.n + 1); f.n++; }
            else found.push({ x: fx, y: cy, m, n: 1 });
          }
        }
      }
      c[0] = c[2]; c[1] = c[3]; c[2] = c[4]; c[3] = 1; c[4] = 0; k = 3;
    }
  }
  return found;
}
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** All plausible (top-left, top-right, bottom-left) triples, best first. */
function triples(fs: Finder[]): [Finder, Finder, Finder][] {
  const c = fs.filter((f) => f.n >= 2).sort((a, b) => b.n - a.n).slice(0, 12), out: [number, [Finder, Finder, Finder]][] = [];
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) for (let k = j + 1; k < c.length; k++) {
    const p = [c[i], c[j], c[k]], ms = p.map((f) => f.m);
    if (Math.max(...ms) > 1.6 * Math.min(...ms)) continue;
    const ds: [number, number][] = [[dist(p[1], p[2]), 0], [dist(p[0], p[2]), 1], [dist(p[0], p[1]), 2]];
    ds.sort((a, b) => b[0] - a[0]);
    const tl = p[ds[0][1]], [a, b2] = p.filter((_, q) => q !== ds[0][1]), s1 = dist(tl, a), s2 = dist(tl, b2);
    if (Math.abs(s1 - s2) > 0.25 * Math.max(s1, s2) || s1 < 7 * tl.m) continue;
    const crossZ = (a.x - tl.x) * (b2.y - tl.y) - (a.y - tl.y) * (b2.x - tl.x), [tr, bl] = crossZ > 0 ? [a, b2] : [b2, a];
    out.push([Math.abs(ds[0][0] - Math.hypot(s1, s2)) / ds[0][0], [tl, tr, bl]]);
  }
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

// ---- perspective transform (unit square ↔ quadrilateral)
type M3 = number[];
const sq2q = (p: Pt[]): M3 => {
  const [a, b, c, d] = p, dx3 = a.x - b.x + c.x - d.x, dy3 = a.y - b.y + c.y - d.y;
  if (!dx3 && !dy3) return [b.x - a.x, c.x - b.x, a.x, b.y - a.y, c.y - b.y, a.y, 0, 0, 1];
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y, den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
};
const adj = (m: M3): M3 => [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]];
const mm = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
/** Maps points of quad `from` onto quad `to` (each: p0 p1 p2 p3 in order around). */
const quad2quad = (from: Pt[], to: Pt[]) => { const t = mm(sq2q(to), adj(sq2q(from))); return (x: number, y: number): Pt => { const z = t[6] * x + t[7] * y + t[8]; return { x: (t[0] * x + t[1] * y + t[2]) / z, y: (t[3] * x + t[4] * y + t[5]) / z }; }; };

// ---- GF(256) Reed–Solomon decoding (QR polynomial 0x11d, first root α^0)
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const gmul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0), ginv = (a: number) => EXP[255 - LOG[a]];
/** Corrects `cw` (data then ECC, highest degree first) in place; false when uncorrectable. */
function rsCorrect(cw: number[], ecc: number): boolean {
  const n = cw.length, S = Array.from({ length: ecc }, (_, j) => cw.reduce((acc, c) => gmul(acc, EXP[j]) ^ c, 0));
  if (S.every((s) => !s)) return true;
  // Berlekamp–Massey: error locator Λ (lowest degree first).
  let C = [1], B = [1], Ldeg = 0, m = 1, bb = 1;
  for (let k = 0; k < ecc; k++) {
    let dlt = S[k]; for (let i = 1; i <= Ldeg; i++) dlt ^= gmul(C[i] ?? 0, S[k - i]);
    if (!dlt) { m++; continue; }
    const T_ = C.slice(), coef = gmul(dlt, ginv(bb));
    for (let i = 0; i < B.length; i++) C[i + m] = (C[i + m] ?? 0) ^ gmul(coef, B[i]);
    if (2 * Ldeg <= k) { Ldeg = k + 1 - Ldeg; B = T_; bb = dlt; m = 1; } else m++;
  }
  if (Ldeg * 2 > ecc) return false;
  const evalP = (p: number[], x: number) => p.reduceRight((a, c) => gmul(a, x) ^ (c ?? 0), 0);
  // Ω = S·Λ mod x^ecc ; positions where Λ(X⁻¹) = 0 (Chien search), magnitudes by Forney.
  const Om = Array.from({ length: ecc }, (_, i) => { let s = 0; for (let j = 0; j <= i; j++) s ^= gmul(S[j], C[i - j] ?? 0); return s; });
  const dL = C.map((c, i) => (i % 2 ? c : 0)).slice(1);
  let found = 0;
  for (let pos = 0; pos < n; pos++) {
    const X = EXP[(n - 1 - pos) % 255], Xi = ginv(X);
    if (evalP(C, Xi)) continue;
    const den = evalP(dL, Xi);
    if (!den) return false;
    cw[pos] ^= gmul(X, gmul(evalP(Om, Xi), ginv(den)));
    found++;
  }
  return found === Ldeg && Array.from({ length: ecc }, (_, j) => cw.reduce((acc, c) => gmul(acc, EXP[j]) ^ c, 0)).every((s) => !s);
}

// ---- QR: sampling and decoding
const FMT = Array.from({ length: 32 }, (_, d) => { let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); return ((d << 10) | r) ^ 0x5412; });
const pop = (x: number) => { let c = 0; while (x) { c += x & 1; x >>>= 1; } return c; };
const MASK = [(x: number, y: number) => (x + y) % 2 === 0, (_: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0, (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
const isFunction = (v: number, n: number) => {
  const f = Array.from({ length: n }, () => new Uint8Array(n)), ap = alignPos(v);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x < 9 && y < 9) || (x >= n - 8 && y < 9) || (x < 9 && y >= n - 8) || x === 6 || y === 6 || (v >= 7 && ((x >= n - 11 && x < n - 8 && y < 6) || (y >= n - 11 && y < n - 8 && x < 6)))) f[y][x] = 1;
  ap.forEach((ax, i) => ap.forEach((ay, j) => { if ((!i && !j) || (!i && j === ap.length - 1) || (i === ap.length - 1 && !j)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) f[ay + dy][ax + dx] = 1; }));
  return f;
};
function decodeGrid(g: Grid): string | null {
  const n = g.length, v = (n - 17) / 4;
  if (v < 1 || v > 40 || !Number.isInteger(v)) return null;
  const b = (x: number, y: number) => +g[y][x];
  let c1 = 0, c2 = 0;
  for (let i = 0; i <= 5; i++) c1 |= b(8, i) << i;
  c1 |= (b(8, 7) << 6) | (b(8, 8) << 7) | (b(7, 8) << 8);
  for (let i = 9; i < 15; i++) c1 |= b(14 - i, 8) << i;
  for (let i = 0; i < 8; i++) c2 |= b(n - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) c2 |= b(8, n - 15 + i) << i;
  let best = -1, bd = 99;
  FMT.forEach((f, d) => { const e = Math.min(pop(f ^ c1), pop(f ^ c2)); if (e < bd) { bd = e; best = d; } });
  if (bd > 3) return null;
  const e = [1, 0, 3, 2][best >> 3], mask = MASK[best & 7], fn = isFunction(v, n), bits: number[] = [];
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
      if (!fn[y][x]) bits.push(b(x, y) ^ +mask(x, y));
    }
  }
  const raw = Math.floor(rawModules(v) / 8), cw = Array.from({ length: raw }, (_, k) => bits.slice(k * 8, k * 8 + 8).reduce((a, x) => (a << 1) | x, 0));
  const nb = NUM_BLOCKS[e][v - 1], el = ECC_PER_BLOCK[e][v - 1], short = nb - (raw % nb), sl = Math.floor(raw / nb);
  const blocks = Array.from({ length: nb }, (_, i) => new Array<number>(sl + (i < short ? 0 : 1)).fill(0));
  let k = 0;
  for (let i = 0; i <= sl - el; i++) for (let j = 0; j < nb; j++) if (i < blocks[j].length - el) blocks[j][i] = cw[k++];
  for (let i = 0; i < el; i++) for (let j = 0; j < nb; j++) blocks[j][blocks[j].length - el + i] = cw[k++];
  const data: number[] = [];
  for (const bl of blocks) { if (!rsCorrect(bl, el)) return null; data.push(...bl.slice(0, bl.length - el)); }
  return parseSegments(data, v);
}
function parseSegments(data: number[], v: number): string | null {
  let p = 0, out = "", eci = 26;
  const total = data.length * 8, read = (n: number) => { let x = 0; for (let i = 0; i < n; i++, p++) x = (x << 1) | ((data[p >> 3] >> (7 - (p & 7))) & 1); return x; };
  const vi = v < 10 ? 0 : v < 27 ? 1 : 2;
  while (p + 4 <= total) {
    const mode = read(4);
    if (mode === 0) break;
    if (mode === 7) { const a = read(8); eci = a < 128 ? a : a < 192 ? ((a & 63) << 8) | read(8) : ((a & 31) << 16) | read(16); continue; }
    if (mode === 3) { read(16); continue; }
    if (mode === 5) continue;
    if (mode === 9) { read(8); continue; }
    if (mode === 1) { let n = read([10, 12, 14][vi]); for (; n >= 3; n -= 3) out += String(read(10)).padStart(3, "0"); if (n === 2) out += String(read(7)).padStart(2, "0"); if (n === 1) out += String(read(4)); }
    else if (mode === 2) { let n = read([9, 11, 13][vi]); for (; n >= 2; n -= 2) { const x = read(11); out += ALNUM[Math.floor(x / 45)] + ALNUM[x % 45]; } if (n) out += ALNUM[read(6)]; }
    else if (mode === 4) {
      const n = read([8, 16, 16][vi]), bytes = Uint8Array.from({ length: n }, () => read(8));
      try { out += new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { out += eci === 26 ? "�" : String.fromCharCode(...bytes); }
    } else if (mode === 8) {
      const n = read([8, 10, 12][vi]), bytes: number[] = [];
      for (let i = 0; i < n; i++) { const x = read(13), a = Math.floor(x / 0xc0), c = (a << 8 | (x % 0xc0)) + (x < 0x1f00 ? 0x8140 : 0xc140); bytes.push(c >> 8, c & 255); }
      try { out += new TextDecoder("shift_jis").decode(Uint8Array.from(bytes)); } catch { return null; }
    } else return out || null;
  }
  return out;
}
/** Locate the bottom-right alignment pattern near its expected spot; returns its centre or null. */
function alignment(b: Bin, tl: Pt, u: Pt, w: Pt, ax: number, ms: number): Pt | null {
  const guess = { x: tl.x + u.x * (ax - 3.5) + w.x * (ax - 3.5), y: tl.y + u.y * (ax - 3.5) + w.y * (ax - 3.5) };
  let best: Pt | null = null, bs = 0;
  const r = Math.ceil(ms * 5), st = Math.max(1, ms / 4);
  for (let oy = -r; oy <= r; oy += st) for (let ox = -r; ox <= r; ox += st) {
    let s = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (at(b, guess.x + ox + u.x * dx + w.x * dy, guess.y + oy + u.y * dx + w.y * dy) === (Math.max(Math.abs(dx), Math.abs(dy)) !== 1)) s++;
    if (s > bs || (s === bs && best && Math.hypot(ox, oy) < dist(best, guess))) { bs = s; best = { x: guess.x + ox, y: guess.y + oy }; }
  }
  return bs >= 23 ? best : null;
}
function readQr(b: Bin): string[] {
  const out: string[] = [];
  for (const [tl, tr, bl] of triples(finders(b)).slice(0, 6)) {
    // Module size measured along the code's own axes (row runs are stretched when the code is rotated).
    const along = (f: Finder, o: Pt) => { const d = dist(f, o), r = cross(b, f.x, f.y, (o.x - f.x) / d, (o.y - f.y) / d, f.m * 2); return r ? r.m : f.m; };
    const ms = (along(tl, tr) + along(tr, tl) + along(tl, bl) + along(bl, tl)) / 4, est = Math.round((dist(tl, tr) + dist(tl, bl)) / 2 / ms) + 7;
    for (const dim of [0, 4, -4, 8, -8].map((d) => est - ((est - 17) % 4 + 4) % 4 + (((est - 17) % 4 + 4) % 4 >= 2 ? 4 : 0) + d).filter((d) => d >= 21 && d <= 177)) {
      const s = dim - 7, u = { x: (tr.x - tl.x) / s, y: (tr.y - tl.y) / s }, w = { x: (bl.x - tl.x) / s, y: (bl.y - tl.y) / s }, v = (dim - 17) / 4;
      const al = v >= 2 ? alignment(b, tl, u, w, dim - 6.5, ms) : null;
      const from = al ? [{ x: 3.5, y: 3.5 }, { x: dim - 3.5, y: 3.5 }, { x: dim - 6.5, y: dim - 6.5 }, { x: 3.5, y: dim - 3.5 }] : [{ x: 3.5, y: 3.5 }, { x: dim - 3.5, y: 3.5 }, { x: dim - 3.5, y: dim - 3.5 }, { x: 3.5, y: dim - 3.5 }];
      const to = [tl, tr, al ?? { x: tr.x + bl.x - tl.x, y: tr.y + bl.y - tl.y }, bl], map = quad2quad(from, to);
      const g: Grid = Array.from({ length: dim }, (_, y) => Array.from({ length: dim }, (_, x) => { const p = map(x + 0.5, y + 0.5); return at(b, p.x, p.y); }));
      const t = decodeGrid(g);
      if (t !== null) { out.push(t); break; }
    }
    if (out.length) break;
  }
  return out;
}

// ---- 1-D codes along scan lines
const C128W = C128.map((p) => [...p].map(Number));
const EANW = (pat: string) => pat.match(/0+|1+/g)!.map((r) => r.length);
const LW = L.map(EANW), GW = L.map((x) => [...x].reverse().map((c) => (c === "1" ? "0" : "1")).join("")).map(EANW), RW = L.map((x) => [...x].map((c) => (c === "1" ? "0" : "1")).join("")).map(EANW);
/** Closest pattern by normalised run-width error. */
const best = (runs: number[], pats: number[][], modules: number) => {
  const t = runs.reduce((a, b) => a + b, 0);
  let bi = -1, be = Infinity;
  pats.forEach((p, i) => { if (p.length !== runs.length) return; const e = p.reduce((a, w, k) => a + Math.abs((runs[k] * modules) / t - w), 0); if (e < be) { be = e; bi = i; } });
  return be < modules * 0.3 ? bi : -1;
};
function ean(r: number[], s: number): string | null {
  for (const digits of [12, 7]) {
    const half = digits === 12 ? 6 : 4, need = 3 + half * 4 + 5 + half * 4 + 3;
    if (s + need > r.length) continue;
    const m = (r[s] + r[s + 1] + r[s + 2]) / 3, near = (x: number, k: number) => x > k * m * 0.6 && x < k * m * 1.45;
    const mid = s + 3 + half * 4, end = mid + 5 + half * 4, sum = (a: number, b: number) => r.slice(a, b).reduce((x, y) => x + y, 0);
    // Guards of single modules, every digit 7 modules wide, and a quiet zone before the start.
    if (![0, 1, 2].every((k) => near(r[s + k], 1) && near(r[end + k], 1)) || ![0, 1, 2, 3, 4].every((k) => near(r[mid + k], 1)) || (s > 0 && r[s - 1] < 5 * m)) continue;
    if (Array.from({ length: half * 2 }, (_, k) => (k < half ? s + 3 + k * 4 : mid + 5 + (k - half) * 4)).some((a) => !near(sum(a, a + 4), 7))) continue;
    let d = "", par = "", ok = true;
    for (let k = 0; k < half && ok; k++) {
      const x = best(r.slice(s + 3 + k * 4, s + 7 + k * 4), digits === 7 ? LW : [...LW, ...GW], 7);
      if (x < 0) ok = false; else { d += x % 10; par += x < 10 ? "L" : "G"; }
    }
    for (let k = 0; k < half && ok; k++) { const x = best(r.slice(mid + 5 + k * 4, mid + 9 + k * 4), RW, 7); if (x < 0) ok = false; else d += x; }
    if (!ok) continue;
    const full = digits === 12 ? (PAR.indexOf(par) >= 0 ? String(PAR.indexOf(par)) + d : null) : d;
    if (!full) continue;
    const chk = (10 - ([...full.slice(0, -1)].reverse().reduce((a, x, i) => a + +x * (i % 2 ? 1 : 3), 0) % 10)) % 10;
    if (chk === +full.slice(-1)) return digits === 7 ? `EAN-8:${full}` : full[0] === "0" ? `UPC-A:${full.slice(1)}` : `EAN-13:${full}`;
  }
  return null;
}
const quiet = (r: number[], s: number, narrow: number) => s === 0 || r[s - 1] >= 5 * narrow;
function code128(r: number[], s: number): string | null {
  if (!quiet(r, s, (r[s] + r[s + 1] + r[s + 2] + r[s + 3] + r[s + 4] + r[s + 5]) / 11)) return null;
  const vals: number[] = [];
  for (let p = s; p + 6 <= r.length; p += 6) {
    if (r.length - p <= 8) { if (best(r.slice(p, p + 7), [C128W[106]], 13) === 0) vals.push(106); break; }
    const v = best(r.slice(p, p + 6), C128W.slice(0, 106), 11);
    if (v < 0) return null;
    vals.push(v);
  }
  if (vals.length < 3 || vals[vals.length - 1] !== 106 || vals[0] < 103) return null;
  const body = vals.slice(0, -2), chk = vals[vals.length - 2];
  if (body.reduce((a, v, k) => a + v * (k || 1), 0) % 103 !== chk) return null;
  let set = "ABC"[vals[0] - 103], out = "", shift = false;
  for (const v of body.slice(1)) {
    const cs = shift ? (set === "A" ? "B" : "A") : set;
    shift = false;
    if (cs === "C") { if (v < 100) out += String(v).padStart(2, "0"); else if (v === 100) set = "B"; else if (v === 101) set = "A"; else if (v === 102) out += "\x1d"; continue; }
    if (v < 96) out += String.fromCharCode(cs === "A" ? (v < 64 ? v + 32 : v - 64) : v + 32);
    else if (v === 98) shift = true;
    else if (v === 99) set = "C";
    else if (v === 100 && cs === "A") set = "B";
    else if (v === 101 && cs === "B") set = "A";
    else if (v === 102) out += "\x1d";
  }
  return `CODE-128:${out}`;
}
const C39P = Object.entries(C39);
function code39(r: number[], s: number): string | null {
  if (!quiet(r, s, Math.min(...r.slice(s, s + 9)))) return null;
  let out = "";
  for (let p = s; p + 9 <= r.length; p += 10) {
    const q = r.slice(p, p + 9), sorted = [...q].sort((a, b) => a - b), thr = (sorted[5] + sorted[6]) / 2;
    if (sorted[6] < sorted[5] * 1.3) return null;
    const pat = q.map((x) => (x > thr ? "1" : "0")).join(""), hit = C39P.find(([, v]) => v === pat);
    if (!hit) return null;
    if (hit[0] === "*") { if (p === s) continue; return out ? `CODE-39:${out}` : null; }
    if (p === s) return null;
    out += hit[0];
  }
  return null;
}
function readLinear(b: Bin): string[] {
  const found = new Map<string, number>();
  for (let k = 1; k < 24; k++) {
    const y = Math.floor((b.h * k) / 24), row = Array.from({ length: b.w }, (_, x) => at(b, x, y)), runs: number[] = [];
    const first = row.indexOf(true);
    if (first < 0) continue;
    for (let x = first, cur = true, n = 0; x <= b.w; x++) { if (x < b.w && row[x] === cur) { n++; continue; } runs.push(n); n = 1; cur = !cur; }
    for (const rs of [runs, [...runs].reverse().slice(runs.length % 2 ? 0 : 1)]) for (let s = 0; s < rs.length; s += 2) {
      const t = code128(rs, s) ?? code39(rs, s) ?? ean(rs, s);
      if (t) { found.set(t, (found.get(t) ?? 0) + 1); break; }
    }
  }
  return [...found].filter(([, n]) => n >= 2).map(([t]) => t);
}

/** Decode every code in an image: tries the image as is, inverted, and enlarged when tiny. */
export function scanImage(im: Img): string[] {
  if (im.w * im.h > 4e6) { const f = Math.sqrt(4e6 / (im.w * im.h)); im = resize(im, im.w * f, im.h * f); }
  if (Math.min(im.w, im.h) < 60) { const f = 120 / Math.min(im.w, im.h); im = resize(im, im.w * f, im.h * f); }
  for (const inv of [false, true]) {
    const b = binarize(im, inv), res = [...readQr(b).map((t) => `QR-Code:${t}`), ...readLinear(b)];
    if (res.length) return res;
  }
  return [];
}

// ---- fixtures: codes rendered by our own encoder
const grayPng = (g: Grid, scale: number, quiet: number) => ({ name: "code.png", mime: "image/png", data: pngGrid(g, scale, quiet) });
const flip = (g: Grid, cells: [number, number][]) => { const c = g.map((r) => r.slice()); for (const [x, y] of cells) c[y][x] = !c[y][x]; return c; };
const rotated = (g: Grid, deg: number) => { const im = decodeImage(pngGrid(g, 6, 4)), r = rotate(im, deg, [255, 255, 255, 255]); return r; };
const imgFile = (im: Img) => ({ name: "photo.png", mime: "image/png", data: encodeImage(im, "png") });
const oneD = (type: string, data: string) => { const { grid, quiet } = symbol(type, data); return grayPng(grid, 2, quiet); };

export const tools: Tool[] = [
  T("util.barcode-scan", "Scan Barcodes in an Image", "image", "Read every QR code and EAN/UPC, Code 128 or Code 39 barcode in a picture; one result per line as TYPE:text.",
    [fils("images", "image/*")],
    (i) => {
      const list = (Array.isArray(i.images) ? i.images : [i.images]).filter(Boolean) as Bytes[];
      if (!list.length) throw new Error("Pick an image first");
      const lines = list.flatMap((b) => scanImage(decodeImage(b.data)).map((t) => (list.length > 1 ? `${b.name}: ${t}` : t)));
      if (!lines.length) throw new Error("No barcode found. Try a sharper, closer, evenly lit photo.");
      return lines.join("\n");
    },
    () => [[{ images: [grayPng(qr("HELLO WORLD", "M"), 4, 4)] }, "QR-Code:HELLO WORLD"],
      [{ images: [grayPng(flip(qr("https://example.com/ß?q=1", "H"), [[9, 9], [10, 12], [14, 15], [20, 20], [11, 22], [16, 24]]), 3, 4)] }, "QR-Code:https://example.com/ß?q=1"],
      [{ images: [grayPng(qr("0123456789".repeat(30), "Q"), 2, 4)] }, `QR-Code:${"0123456789".repeat(30)}`],
      [{ images: [imgFile(rotated(qr("Grüße 👋 from Utopia — a longer line so the code needs alignment patterns", "M"), 17))] }, "QR-Code:Grüße 👋 from Utopia — a longer line so the code needs alignment patterns"],
      [{ images: [oneD("EANX", "590123412345")] }, "EAN-13:5901234123457"],
      [{ images: [oneD("UPCA", "03600029145")] }, "UPC-A:036000291452"],
      [{ images: [oneD("EANX", "9638507")] }, "EAN-8:96385074"],
      [{ images: [oneD("CODE128", "Hello-123 x9")] }, "CODE-128:Hello-123 x9"],
      [{ images: [oneD("CODE39", "CODE-39")] }, "CODE-39:CODE-39"]]),
];
