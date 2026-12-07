// WebP: RIFF container (simple, extended, animated) and the lossless VP8L codec — decode (all four transforms,
// colour cache, meta prefix codes, LZ77) and encode (palette or subtract-green + predictor, LZ77, Huffman).
// Lossy VP8 is not implemented: it needs RFC 6386's ~3,000 fixed probability tables.
import { ascii, Buf, le16, le32, newImg, type Img } from "./image-core";

const PLANE = [0x18, 0x07, 0x17, 0x19, 0x28, 0x06, 0x27, 0x29, 0x16, 0x1a, 0x26, 0x2a, 0x38, 0x05, 0x37, 0x39, 0x15, 0x1b, 0x36, 0x3a, 0x25, 0x2b, 0x48, 0x04, 0x47, 0x49, 0x14, 0x1c, 0x35, 0x3b, 0x46, 0x4a, 0x24, 0x2c, 0x58, 0x45, 0x4b, 0x34, 0x3c, 0x03, 0x57, 0x59, 0x13, 0x1d, 0x56, 0x5a, 0x23, 0x2d, 0x44, 0x4c, 0x55, 0x5b, 0x33, 0x3d, 0x68, 0x02, 0x67, 0x69, 0x12, 0x1e, 0x66, 0x6a, 0x22, 0x2e, 0x54, 0x5c, 0x43, 0x4d, 0x65, 0x6b, 0x32, 0x3e, 0x78, 0x01, 0x77, 0x79, 0x53, 0x5d, 0x11, 0x1f, 0x64, 0x6c, 0x42, 0x4e, 0x76, 0x7a, 0x21, 0x2f, 0x75, 0x7b, 0x31, 0x3f, 0x63, 0x6d, 0x52, 0x5e, 0x00, 0x74, 0x7c, 0x41, 0x4f, 0x10, 0x20, 0x62, 0x6e, 0x30, 0x73, 0x7d, 0x51, 0x5f, 0x40, 0x72, 0x7e, 0x61, 0x6f, 0x50, 0x71, 0x7f, 0x60, 0x70];
const planeDist = (xs: number, code: number) => { if (code > 120) return code - 120; const v = PLANE[code - 1], d = (v >> 4) * xs + (8 - (v & 15)); return d >= 1 ? d : 1; };
const CL_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const argbToRgba = (p: Uint32Array, im: Img) => { const d = im.d; for (let i = 0; i < p.length; i++) { const v = p[i]; d[i * 4] = (v >>> 16) & 255; d[i * 4 + 1] = (v >>> 8) & 255; d[i * 4 + 2] = v & 255; d[i * 4 + 3] = v >>> 24; } return im; };

class Bits {
  p = 0; acc = 0; n = 0;
  constructor(private b: Uint8Array) {}
  read(k: number): number {
    if (k > 16) return this.read(16) + this.read(k - 16) * 65536;
    while (this.n < k) { this.acc |= (this.b[this.p++] ?? 0) << this.n; this.n += 8; }
    const v = this.acc & ((1 << k) - 1);
    this.acc >>>= k; this.n -= k;
    return v;
  }
  peek8() { while (this.n < 8) { this.acc |= (this.b[this.p++] ?? 0) << this.n; this.n += 8; } return this.acc & 255; }
}

/** Canonical prefix code: an 8-bit fast table plus a slow path for longer codes. */
type Code = { single: number; fast: Int32Array; count: Int32Array; sym: Int32Array };
function makeCode(lens: ArrayLike<number>): Code {
  const count = new Int32Array(16), syms: number[] = [];
  let nz = 0, last = 0;
  for (let i = 0; i < lens.length; i++) if (lens[i]) (count[lens[i]]++, nz++, (last = i));
  if (nz <= 1) return { single: last, fast: new Int32Array(0), count, sym: new Int32Array(0) };
  for (let l = 1; l < 16; l++) for (let i = 0; i < lens.length; i++) if (lens[i] === l) syms.push(i);
  let left = 1; for (let l = 1; l < 16; l++) { left = left * 2 - count[l]; if (left < 0) throw new Error("Bad WebP prefix code"); }
  if (left) throw new Error("Incomplete WebP prefix code");
  const fast = new Int32Array(256);
  let code = 0, k = 0;
  for (let l = 1; l < 16; l++, code <<= 1)
    for (let i = 0; i < count[l]; i++, code++, k++) {
      if (l > 8) continue;
      let r = 0; for (let b = 0; b < l; b++) r |= ((code >> b) & 1) << (l - 1 - b); // bits arrive LSB-first
      for (let f = r; f < 256; f += 1 << l) fast[f] = (l << 16) | syms[k] | 0x8000000;
    }
  return { single: -1, fast, count, sym: Int32Array.from(syms) };
}
function readSym(br: Bits, c: Code): number {
  if (c.single >= 0) return c.single;
  const f = c.fast[br.peek8()];
  if (f) { br.read(f >> 16 & 31); return f & 0xffff; }
  let code = 0, first = 0, index = 0;
  for (let l = 1; l < 16; l++) {
    code |= br.read(1);
    const n = c.count[l];
    if (code - n < first) return c.sym[index + code - first];
    index += n; first = (first + n) << 1; code <<= 1;
  }
  throw new Error("Bad WebP data");
}
function readCode(br: Bits, size: number): Code {
  const lens = new Uint8Array(size);
  if (br.read(1)) {
    const two = br.read(1), s0 = br.read(br.read(1) ? 8 : 1);
    lens[s0] = 1;
    if (two) lens[br.read(8)] = 1;
    if (!two) return { single: s0, fast: new Int32Array(0), count: new Int32Array(16), sym: new Int32Array(0) };
    return makeCode(lens);
  }
  const cl = new Uint8Array(19), n = 4 + br.read(4);
  for (let i = 0; i < n; i++) cl[CL_ORDER[i]] = br.read(3);
  const clc = makeCode(cl);
  let max = size;
  if (br.read(1)) max = 2 + br.read(2 + 2 * br.read(3));
  for (let s = 0, prev = 8; s < size; ) {
    if (max-- === 0) break;
    const c = readSym(br, clc);
    if (c < 16) { lens[s++] = c; if (c) prev = c; continue; }
    const rep = br.read([2, 3, 7][c - 16]) + [3, 3, 11][c - 16], v = c === 16 ? prev : 0;
    if (s + rep > size) throw new Error("Bad WebP code lengths");
    for (let i = 0; i < rep; i++) lens[s++] = v;
  }
  return makeCode(lens);
}
const prefixVal = (br: Bits, s: number) => { if (s < 4) return s + 1; const e = (s - 2) >> 1; return ((2 + (s & 1)) << e) + br.read(e) + 1; };

function readImage(br: Bits, w: number, h: number, top: boolean): Uint32Array {
  const ts: { t: number; bits: number; data: Uint32Array; w: number; pal?: Uint32Array }[] = [];
  let xs = w;
  if (top)
    while (br.read(1)) {
      const t = br.read(2);
      if (t === 0 || t === 1) { const bits = br.read(3) + 2, bw = Math.ceil(xs / (1 << bits)); ts.push({ t, bits, w: xs, data: readImage(br, bw, Math.ceil(h / (1 << bits)), false) }); }
      else if (t === 2) ts.push({ t, bits: 0, w: xs, data: new Uint32Array(0) });
      else {
        const n = br.read(8) + 1, pal = readImage(br, n, 1, false);
        for (let i = 1; i < n; i++) { const a = pal[i - 1], b = pal[i]; pal[i] = ((((a >>> 24) + (b >>> 24)) & 255) << 24 | (((a >> 16) + (b >> 16)) & 255) << 16 | (((a >> 8) + (b >> 8)) & 255) << 8 | ((a + b) & 255)) >>> 0; }
        const bits = n <= 2 ? 3 : n <= 4 ? 2 : n <= 16 ? 1 : 0;
        ts.push({ t, bits, w: xs, data: new Uint32Array(0), pal });
        xs = Math.ceil(xs / (1 << bits));
      }
    }
  const cacheBits = br.read(1) ? br.read(4) : 0, cache = cacheBits ? new Uint32Array(1 << cacheBits) : null;
  if (cacheBits > 11) throw new Error("Bad WebP colour cache");
  let metaBits = 0, meta: Uint32Array | null = null, groups = 1, mw = 0;
  if (top && br.read(1)) {
    metaBits = br.read(3) + 2; mw = Math.ceil(xs / (1 << metaBits));
    meta = readImage(br, mw, Math.ceil(h / (1 << metaBits)), false);
    for (let i = 0; i < meta.length; i++) { meta[i] = (meta[i] >> 8) & 0xffff; groups = Math.max(groups, meta[i] + 1); }
  }
  const G = Array.from({ length: groups }, () => [256 + 24 + (cacheBits ? 1 << cacheBits : 0), 256, 256, 256, 40].map((s) => readCode(br, s)));
  const px = new Uint32Array(xs * h), total = px.length;
  let last = 0;
  const flush = (to: number) => { if (cache) for (; last < to; last++) cache[Math.imul(px[last], 0x1e35a7bd) >>> (32 - cacheBits)] = px[last]; };
  for (let p = 0; p < total; ) {
    const x = p % xs, y = (p / xs) | 0, g = G[meta ? meta[(y >> metaBits) * mw + (x >> metaBits)] : 0];
    const s = readSym(br, g[0]);
    if (s < 256) { const r = readSym(br, g[1]), b = readSym(br, g[2]), a = readSym(br, g[3]); px[p++] = ((a << 24) | (r << 16) | (s << 8) | b) >>> 0; }
    else if (s < 280) {
      const len = prefixVal(br, s - 256), dist = planeDist(xs, prefixVal(br, readSym(br, g[4])));
      if (dist > p || p + len > total) throw new Error("Bad WebP back-reference");
      for (let i = 0; i < len; i++, p++) px[p] = px[p - dist];
    } else { flush(p); px[p++] = cache![s - 280]; }
    flush(p);
  }
  // Undo transforms, last read first.
  let cur = px;
  for (let k = ts.length - 1; k >= 0; k--) {
    const T = ts[k], W = T.w;
    if (T.t === 2) { for (let i = 0; i < cur.length; i++) { const v = cur[i], g = (v >> 8) & 255; cur[i] = ((v & 0xff00ff00) | (((v >> 16) + g) & 255) << 16 | ((v + g) & 255)) >>> 0; } }
    else if (T.t === 3) {
      const out = new Uint32Array(W * h), bits = T.bits, per = 1 << bits, bpp = 8 >> bits, mask = (1 << bpp) - 1, pal = T.pal!, sw = Math.ceil(W / per);
      for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) { const i = (cur[y * sw + (x >> bits)] >> 8 >> ((x & (per - 1)) * bpp)) & mask; out[y * W + x] = i < pal.length ? pal[i] : 0; }
      cur = out;
    } else if (T.t === 0) predictInverse(cur, W, h, T.bits, T.data);
    else colorInverse(cur, W, h, T.bits, T.data);
  }
  return cur;
}

const avg = (a: number, b: number) => (((a ^ b) & 0xfefefefe) >>> 1) + (a & b);
const ch = (v: number, s: number) => (v >>> s) & 255;
const select = (L: number, T: number, TL: number) => { let pl = 0, pt = 0; for (let s = 0; s < 32; s += 8) { const p = ch(L, s) + ch(T, s) - ch(TL, s); pl += Math.abs(p - ch(L, s)); pt += Math.abs(p - ch(T, s)); } return pl < pt ? L : T; };
const clip = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const mix = (f: (s: number) => number) => ((clip(f(24)) << 24) | (clip(f(16)) << 16) | (clip(f(8)) << 8) | clip(f(0))) >>> 0;
export function predict(mode: number, L: number, T: number, TR: number, TL: number): number {
  switch (mode) {
    case 1: return L; case 2: return T; case 3: return TR; case 4: return TL;
    case 5: return avg(avg(L, TR), T); case 6: return avg(L, TL); case 7: return avg(L, T); case 8: return avg(TL, T); case 9: return avg(T, TR);
    case 10: return avg(avg(L, TL), avg(T, TR)); case 11: return select(L, T, TL);
    case 12: return mix((s) => ch(L, s) + ch(T, s) - ch(TL, s));
    case 13: { const a = avg(L, T); return mix((s) => ch(a, s) + Math.trunc((ch(a, s) - ch(TL, s)) / 2)); }
    default: return 0xff000000;
  }
}
const addPx = (a: number, b: number) => ((((a >>> 24) + (b >>> 24)) & 255) << 24 | (((a >> 16) + (b >> 16)) & 255) << 16 | (((a >> 8) + (b >> 8)) & 255) << 8 | ((a + b) & 255)) >>> 0;
const subPx = (a: number, b: number) => ((((a >>> 24) - (b >>> 24)) & 255) << 24 | (((a >> 16) - (b >> 16)) & 255) << 16 | (((a >> 8) - (b >> 8)) & 255) << 8 | ((a - b) & 255)) >>> 0;
function predictInverse(p: Uint32Array, w: number, h: number, bits: number, modes: Uint32Array) {
  const bw = Math.ceil(w / (1 << bits));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const pred = !y ? (x ? p[i - 1] : 0xff000000) : !x ? p[i - w] : predict((modes[(y >> bits) * bw + (x >> bits)] >> 8) & 15, p[i - 1], p[i - w], p[i - w + 1], p[i - w - 1]);
      p[i] = addPx(p[i], pred);
    }
}
const delta = (t: number, c: number) => (((t << 24) >> 24) * ((c << 24) >> 24)) >> 5;
function colorInverse(p: Uint32Array, w: number, h: number, bits: number, el: Uint32Array) {
  const bw = Math.ceil(w / (1 << bits));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, e = el[(y >> bits) * bw + (x >> bits)], v = p[i], g = (v >> 8) & 255;
      const r = ((v >> 16) + delta(e, g)) & 255, b = ((v + delta(e >> 8, g) + delta(e >> 16, r)) & 255);
      p[i] = ((v & 0xff00ff00) | (r << 16) | b) >>> 0;
    }
}

export function decodeVp8l(b: Uint8Array): Img {
  if (b[0] !== 0x2f) throw new Error("Bad VP8L signature");
  const br = new Bits(b.subarray(1)), w = br.read(14) + 1, h = br.read(14) + 1;
  br.read(1); if (br.read(3)) throw new Error("Unknown VP8L version");
  return argbToRgba(readImage(br, w, h, true), newImg(w, h));
}

// ---- Container

export type WebpChunk = { id: string; data: Uint8Array };
export function webpChunks(b: Uint8Array): WebpChunk[] {
  if (ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") throw new Error("Not a WebP");
  const out: WebpChunk[] = [], end = Math.min(b.length, le32(b, 4) + 8);
  for (let o = 12; o + 8 <= end; ) { const n = le32(b, o + 4); out.push({ id: ascii(b, o, 4), data: b.subarray(o + 8, o + 8 + n) }); o += 8 + n + (n & 1); }
  return out;
}
const u24 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const lossy = () => new Error("Lossy (VP8) WebP isn't supported on-device yet; lossless WebP is");
const frameImage = (chunks: WebpChunk[]) => { const l = chunks.find((c) => c.id === "VP8L"); if (l) return decodeVp8l(l.data); if (chunks.some((c) => c.id === "VP8 ")) throw lossy(); throw new Error("WebP has no image data"); };

export type WebpAnim = { w: number; h: number; loop: number; frames: { img: Img; delay: number }[] };
export function decodeWebpAnim(b: Uint8Array): WebpAnim {
  const cs = webpChunks(b), x = cs.find((c) => c.id === "VP8X");
  if (!x || !(x.data[0] & 2)) { const img = frameImage(cs); return { w: img.w, h: img.h, loop: 0, frames: [{ img, delay: 0 }] }; }
  const W = u24(x.data, 4) + 1, H = u24(x.data, 7) + 1, anim = cs.find((c) => c.id === "ANIM"), canvas = newImg(W, H), frames: WebpAnim["frames"] = [];
  let dispose: number[] | null = null;
  for (const f of cs.filter((c) => c.id === "ANMF")) {
    const d = f.data, fx = u24(d, 0) * 2, fy = u24(d, 3) * 2, dur = u24(d, 12), flags = d[15];
    if (dispose) for (let y = dispose[1]; y < dispose[3]; y++) canvas.d.fill(0, (y * W + dispose[0]) * 4, (y * W + dispose[2]) * 4);
    const sub: WebpChunk[] = [];
    for (let o = 16; o + 8 <= d.length; ) { const n = le32(d, o + 4); sub.push({ id: ascii(d, o, 4), data: d.subarray(o + 8, o + 8 + n) }); o += 8 + n + (n & 1); }
    const im = frameImage(sub), blend = !(flags & 2);
    for (let y = 0; y < im.h && fy + y < H; y++)
      for (let xx = 0; xx < im.w && fx + xx < W; xx++) {
        const s = (y * im.w + xx) * 4, t = ((fy + y) * W + fx + xx) * 4, a = im.d[s + 3] / 255;
        if (!blend || a === 1) canvas.d.set(im.d.subarray(s, s + 4), t);
        else if (a > 0) { const da = canvas.d[t + 3] / 255, oa = a + da * (1 - a); for (let c = 0; c < 3; c++) canvas.d[t + c] = (im.d[s + c] * a + canvas.d[t + c] * da * (1 - a)) / oa; canvas.d[t + 3] = oa * 255; }
      }
    frames.push({ img: { w: W, h: H, d: canvas.d.slice() }, delay: dur / 10 });
    dispose = flags & 1 ? [fx, fy, Math.min(W, fx + im.w), Math.min(H, fy + im.h)] : null;
  }
  return { w: W, h: H, loop: anim ? le16(anim.data, 4) : 0, frames };
}
export const decodeWebp = (b: Uint8Array) => decodeWebpAnim(b).frames[0].img;

export function webpInfo(b: Uint8Array) {
  const cs = webpChunks(b), x = cs.find((c) => c.id === "VP8X"), l = cs.find((c) => c.id === "VP8L"), v = cs.find((c) => c.id === "VP8 ");
  let w = 0, h = 0, alpha = false;
  if (x) (w = u24(x.data, 4) + 1), (h = u24(x.data, 7) + 1), (alpha = !!(x.data[0] & 16));
  else if (l) (w = ((l.data[1] | (l.data[2] << 8)) & 0x3fff) + 1), (h = ((le32(l.data, 1) >>> 14) & 0x3fff) + 1), (alpha = !!(l.data[4] & 16));
  else if (v) (w = le16(v.data, 6) & 0x3fff), (h = le16(v.data, 8) & 0x3fff);
  const frames = cs.filter((c) => c.id === "ANMF"), anim = cs.find((c) => c.id === "ANIM");
  return {
    width: w, height: h, alpha, animated: frames.length > 0, frames: frames.length || 1,
    ...(anim && { loop: le16(anim.data, 4) || "forever", durationsMs: frames.map((f) => u24(f.data, 12)) }),
    compression: l || frames.some((f) => ascii(f.data, 16, 4) === "VP8L") ? "lossless (VP8L)" : "lossy (VP8)",
    chunks: cs.map((c) => ({ id: c.id.trim(), size: c.data.length })),
  };
}

// ---- VP8L encoder

class BitW {
  out = new Buf(); acc = 0; n = 0;
  put(v: number, k: number) { while (k > 16) (this.put(v & 0xffff, 16), (v = Math.floor(v / 65536)), (k -= 16)); this.acc |= (v & ((1 << k) - 1)) << this.n; this.n += k; while (this.n >= 8) { this.out.u8(this.acc & 255); this.acc >>>= 8; this.n -= 8; } }
  done() { if (this.n) this.out.u8(this.acc & 255); return this.out.done(); }
}

/** Code lengths (≤ max) from symbol counts: Huffman, then lengths clamped and the code made exactly complete. */
function lengths(freq: ArrayLike<number>, max: number): Uint8Array {
  const n = freq.length, lens = new Uint8Array(n), used: number[] = [];
  for (let i = 0; i < n; i++) if (freq[i]) used.push(i);
  if (used.length === 1) { lens[used[0]] = 1; return lens; }
  if (!used.length) return lens;
  type Node = { f: number; s: number; l?: Node; r?: Node };
  let q: Node[] = used.map((s) => ({ f: freq[s], s })).sort((a, b) => a.f - b.f);
  const q2: Node[] = [];
  const take = () => (q2.length && (!q.length || q2[0].f < q[0].f) ? q2.shift()! : q.shift()!);
  while (q.length + q2.length > 1) { const a = take(), b = take(); q2.push({ f: a.f + b.f, s: -1, l: a, r: b }); }
  const walk = (nd: Node, d: number) => { if (nd.s >= 0) lens[nd.s] = Math.max(1, d); else (walk(nd.l!, d + 1), walk(nd.r!, d + 1)); };
  walk(q2[0] ?? q[0], 0);
  q = [];
  let kraft = 0;
  for (const s of used) { if (lens[s] > max) lens[s] = max; kraft += 1 << (max - lens[s]); }
  const byLen = () => used.slice().sort((a, b) => lens[b] - lens[a] || freq[a] - freq[b]);
  while (kraft > 1 << max) for (const s of byLen()) if (lens[s] < max) { kraft -= 1 << (max - lens[s] - 1); lens[s]++; break; }
  while (kraft < 1 << max) for (const s of byLen()) { const gain = 1 << (max - lens[s]); if (lens[s] > 1 && kraft + gain <= 1 << max) { kraft += gain; lens[s]--; break; } }
  return lens;
}
/** Canonical codes, bit-reversed so they can be written LSB-first. */
function codes(lens: Uint8Array): Int32Array {
  const count = new Int32Array(16), next = new Int32Array(16), out = new Int32Array(lens.length);
  for (const l of lens) if (l) count[l]++;
  for (let l = 1, c = 0; l < 16; l++) { c = (c + count[l - 1]) << 1; next[l] = c; }
  for (let i = 0; i < lens.length; i++) { const l = lens[i]; if (!l) continue; const c = next[l]++; let r = 0; for (let b = 0; b < l; b++) r |= ((c >> b) & 1) << (l - 1 - b); out[i] = r; }
  return out;
}
function writeCode(bw: BitW, freq: Uint32Array): { lens: Uint8Array; codes: Int32Array } {
  const lens = lengths(freq, 15), used: number[] = [];
  for (let i = 0; i < lens.length; i++) if (lens[i]) used.push(i);
  if (used.length <= 2 && used.every((s) => s < 256)) {
    const s = used.length ? used : [0];
    bw.put(1, 1); bw.put(s.length - 1, 1);
    if (s[0] < 2) (bw.put(0, 1), bw.put(s[0], 1)); else (bw.put(1, 1), bw.put(s[0], 8));
    if (s.length === 2) bw.put(s[1], 8);
    const single = new Uint8Array(lens.length); if (s.length === 2) (single[s[0]] = 1), (single[s[1]] = 1);
    return { lens: single, codes: codes(single) };
  }
  // Run-length the lengths with codes 16 (repeat previous), 17/18 (zeros).
  const toks: [number, number, number][] = [];
  let prev = 8;
  for (let i = 0; i < lens.length; ) {
    const v = lens[i]; let run = 1;
    while (i + run < lens.length && lens[i + run] === v) run++;
    if (v === 0 && run >= 3) { const r = Math.min(run, 138); toks.push(r >= 11 ? [18, r - 11, 7] : [17, r - 3, 3]); i += r; continue; }
    if (v && v === prev && run >= 3) { const r = Math.min(run, 6); toks.push([16, r - 3, 2]); i += r; continue; }
    toks.push([v, 0, 0]); if (v) prev = v; i++;
  }
  const cf = new Uint32Array(19); for (const t of toks) cf[t[0]]++;
  let cl = lengths(cf, 7);
  if (toks.every((t) => t[0] === toks[0][0])) (cl = new Uint8Array(19)), (cl[toks[0][0]] = 1), (cl[toks[0][0] === 0 ? 1 : 0] = 1); // a lone symbol still needs a 1-bit code here
  const cc = codes(cl);
  let nc = 19; while (nc > 4 && !cl[CL_ORDER[nc - 1]]) nc--;
  bw.put(0, 1); bw.put(nc - 4, 4);
  for (let i = 0; i < nc; i++) bw.put(cl[CL_ORDER[i]], 3);
  bw.put(0, 1);
  for (const [s, e, eb] of toks) { bw.put(cc[s], cl[s]); if (eb) bw.put(e, eb); }
  return { lens: used.length === 1 ? new Uint8Array(lens.length) : lens, codes: codes(lens) }; // a lone symbol takes no bits
}
const prefixOf = (v: number): [number, number, number] => { const n = v - 1; if (n < 4) return [n, 0, 0]; const hb = 31 - Math.clz32(n), sec = (n >> (hb - 1)) & 1, e = hb - 1; return [2 * hb + sec, e, n & ((1 << e) - 1)]; };

/** Entropy-code an ARGB image (one prefix-code group, LZ77 with hash chains). */
function writeImage(bw: BitW, px: Uint32Array, w: number, top: boolean, effort = 16) {
  bw.put(0, 1); // no colour cache
  if (top) bw.put(0, 1); // no meta prefix codes
  const n = px.length, toks: number[] = []; // literal: [-1, argb]; copy: [len, dist]
  const head = new Int32Array(1 << 16).fill(-1), chain = new Int32Array(n);
  const plane = new Map<number, number>();
  for (let c = 120; c >= 1; c--) plane.set(planeDist(w, c), c);
  const hash = (i: number) => (Math.imul(px[i], 0x1e35a7bd) ^ Math.imul(px[i + 1], 0x9e3779b1)) >>> 16;
  for (let i = 0; i < n; ) {
    let best = 0, bd = 0;
    if (i + 1 < n) {
      const tryAt = (j: number) => { if (j < 0 || j >= i) return; let l = 0; const lim = Math.min(4096, n - i); while (l < lim && px[j + l] === px[i + l]) l++; if (l > best || (l === best && plane.has(i - j) && !plane.has(i - bd))) (best = l), (bd = i - j); };
      tryAt(i - 1); tryAt(i - w);
      for (let j = head[hash(i)], k = 0; j >= 0 && k < effort; j = chain[j], k++) tryAt(j);
    }
    const step = best >= 3 ? best : 1;
    if (best >= 3) toks.push(best, bd); else toks.push(-1, px[i]);
    for (let k = 0; k < step; k++, i++) if (i + 1 < n) { const hh = hash(i); chain[i] = head[hh]; head[hh] = i; }
  }
  const f = [new Uint32Array(280), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(40)];
  const dcode = (d: number) => plane.get(d) ?? d + 120;
  for (let t = 0; t < toks.length; t += 2) {
    if (toks[t] < 0) { const v = toks[t + 1]; f[0][(v >> 8) & 255]++; f[1][(v >> 16) & 255]++; f[2][v & 255]++; f[3][v >>> 24]++; }
    else { f[0][256 + prefixOf(toks[t])[0]]++; f[4][prefixOf(dcode(toks[t + 1]))[0]]++; }
  }
  const c = f.map((fr) => writeCode(bw, fr));
  const sym = (k: number, s: number) => { if (c[k].lens[s]) bw.put(c[k].codes[s], c[k].lens[s]); };
  for (let t = 0; t < toks.length; t += 2) {
    if (toks[t] < 0) { const v = toks[t + 1]; sym(0, (v >> 8) & 255); sym(1, (v >> 16) & 255); sym(2, v & 255); sym(3, v >>> 24); continue; }
    const [lp, le, lb] = prefixOf(toks[t]), [dp, de, db] = prefixOf(dcode(toks[t + 1]));
    sym(0, 256 + lp); if (le) bw.put(lb, le);
    sym(4, dp); if (de) bw.put(db, de);
  }
}

const PRED_MODES = [1, 2, 11, 12, 13, 5, 7];
/** Lossless WebP bitstream. `nearBits` > 0 drops that many low bits per channel first (near-lossless). */
export function encodeVp8l(im: Img, nearBits = 0): Uint8Array {
  const { w, h, d } = im, n = w * h, px = new Uint32Array(n);
  const m = nearBits ? (0xff << nearBits) & 0xff : 0xff, round = nearBits ? 1 << (nearBits - 1) : 0;
  let alpha = false;
  for (let i = 0; i < n; i++) {
    const q = (v: number) => Math.min(255, v + round) & m;
    px[i] = ((d[i * 4 + 3] << 24) | (q(d[i * 4]) << 16) | (q(d[i * 4 + 1]) << 8) | q(d[i * 4 + 2])) >>> 0;
    if (d[i * 4 + 3] !== 255) alpha = true;
  }
  const bw = new BitW();
  bw.put(0x2f, 8); bw.put(w - 1, 14); bw.put(h - 1, 14); bw.put(alpha ? 1 : 0, 1); bw.put(0, 3);
  const pal = new Map<number, number>();
  for (let i = 0; i < n && pal.size <= 256; i++) if (!pal.has(px[i])) pal.set(px[i], pal.size);
  if (pal.size <= 256) {
    const colors = [...pal.keys()], k = colors.length, bits = k <= 2 ? 3 : k <= 4 ? 2 : k <= 16 ? 1 : 0, per = 1 << bits, bpp = 8 >> bits, sw = Math.ceil(w / per);
    bw.put(1, 1); bw.put(3, 2); bw.put(k - 1, 8);
    writeImage(bw, Uint32Array.from(colors, (c, i) => (i ? subPx(c, colors[i - 1]) : c)), k, false);
    const packed = new Uint32Array(sw * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) packed[y * sw + (x >> bits)] |= pal.get(px[y * w + x])! << (8 + (x & (per - 1)) * bpp);
    for (let i = 0; i < packed.length; i++) packed[i] = (packed[i] | 0xff000000) >>> 0;
    bw.put(0, 1);
    writeImage(bw, packed, sw, true);
    return bw.done();
  }
  // Subtract green, then a predictor chosen per 16×16 block (smallest absolute residual).
  for (let i = 0; i < n; i++) { const v = px[i], g = (v >> 8) & 255; px[i] = ((v & 0xff00ff00) | ((((v >> 16) - g) & 255) << 16) | ((v - g) & 255)) >>> 0; }
  bw.put(1, 1); bw.put(2, 2);
  const bits = 4, bwid = Math.ceil(w / 16), bh = Math.ceil(h / 16), modes = new Uint32Array(bwid * bh), res = new Uint32Array(n);
  const predAt = (mode: number, x: number, y: number) => { const i = y * w + x; return !y ? (x ? px[i - 1] : 0xff000000) : !x ? px[i - w] : predict(mode, px[i - 1], px[i - w], px[i - w + 1], px[i - w - 1]); };
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bwid; bx++) {
      let bestM = 1, bestS = Infinity;
      for (const mode of PRED_MODES) {
        let s = 0;
        for (let y = by * 16; y < Math.min(h, by * 16 + 16); y++) for (let x = bx * 16; x < Math.min(w, bx * 16 + 16); x++) { const r = subPx(px[y * w + x], predAt(mode, x, y)); for (let sh = 0; sh < 32; sh += 8) { const c = (r >>> sh) & 255; s += c < 128 ? c : 256 - c; } }
        if (s < bestS) (bestS = s), (bestM = mode);
      }
      modes[by * bwid + bx] = (0xff000000 | (bestM << 8)) >>> 0;
      for (let y = by * 16; y < Math.min(h, by * 16 + 16); y++) for (let x = bx * 16; x < Math.min(w, bx * 16 + 16); x++) res[y * w + x] = subPx(px[y * w + x], predAt(bestM, x, y));
    }
  bw.put(1, 1); bw.put(0, 2); bw.put(bits - 2, 3);
  writeImage(bw, modes, bwid, false);
  bw.put(0, 1);
  writeImage(bw, res, w, true);
  return bw.done();
}

const riff = (chunks: [string, Uint8Array][]) => {
  const body = new Buf().str("WEBP");
  for (const [id, data] of chunks) { body.str(id).u32(data.length, true).bytes(data); if (data.length & 1) body.u8(0); }
  const b = body.done();
  return new Buf().str("RIFF").u32(b.length, true).bytes(b).done();
};
export const encodeWebp = (im: Img, quality = 100) => riff([["VP8L", encodeVp8l(im, quality >= 100 ? 0 : quality >= 85 ? 1 : quality >= 60 ? 2 : 3)]]);

/** Animated lossless WebP. Opaque animations store only each frame's changed rectangle (unchanged pixels transparent, blended). */
export function encodeWebpAnim(frames: { img: Img; delay: number }[], loop = 0, quality = 100): Uint8Array {
  const { w, h } = frames[0].img, near = quality >= 100 ? 0 : quality >= 85 ? 1 : quality >= 60 ? 2 : 3;
  const allOpaque = frames.every((f) => { for (let i = 3; i < f.img.d.length; i += 4) if (f.img.d[i] !== 255) return false; return true; });
  const chunks: [string, Uint8Array][] = [
    ["VP8X", new Buf().u8(0x12).u8(0).u8(0).u8(0).u8((w - 1) & 255).u8(((w - 1) >> 8) & 255).u8((w - 1) >> 16).u8((h - 1) & 255).u8(((h - 1) >> 8) & 255).u8((h - 1) >> 16).done()],
    ["ANIM", new Buf().u32(0, true).u16(loop, true).done()],
  ];
  let prev: Img | null = null;
  for (const f of frames) {
    let x0 = 0, y0 = 0, x1 = w, y1 = h;
    const a = prev && new Uint32Array(prev.d.buffer, prev.d.byteOffset, w * h), c = new Uint32Array(f.img.d.buffer, f.img.d.byteOffset, w * h);
    if (a && allOpaque) {
      (x0 = w), (y0 = h), (x1 = 0), (y1 = 0);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] !== c[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = y + 1; }
      if (!x1) (x0 = y0 = 0), (x1 = y1 = 1);
      x0 &= ~1; y0 &= ~1;
    }
    const sub = newImg(x1 - x0, y1 - y0);
    for (let y = 0; y < sub.h; y++) for (let x = 0; x < sub.w; x++) { const s = (y + y0) * w + x + x0; if (!(a && allOpaque && a[s] === c[s])) sub.d.set(f.img.d.subarray(s * 4, s * 4 + 4), (y * sub.w + x) * 4); }
    const bits = encodeVp8l(sub, near), ms = Math.round(f.delay * 10);
    const hdr = new Buf().u8((x0 / 2) & 255).u8((x0 / 2) >> 8).u8(0).u8((y0 / 2) & 255).u8((y0 / 2) >> 8).u8(0);
    for (const v of [sub.w - 1, sub.h - 1, ms]) hdr.u8(v & 255).u8((v >> 8) & 255).u8(v >> 16);
    hdr.u8(a && allOpaque ? 0 : 2).str("VP8L").u32(bits.length, true).bytes(bits);
    if (bits.length & 1) hdr.u8(0);
    chunks.push(["ANMF", hdr.done()]);
    prev = f.img;
  }
  return riff(chunks);
}
