// Zstandard (RFC 8878): a full decoder (Huffman literals, FSE sequences, repeat offsets) and an LZ77 encoder
// that writes raw literals with predefined FSE sequence tables.
import { BitR, BitW, Buf, highbit } from "./files-media-codec";

const range = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const LL_BITS = [...range(16, () => 0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const ML_BITS = [...range(32, () => 0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const bases = (bits: number[], first: number) => { const b = [first]; for (let i = 1; i < bits.length; i++) b.push(b[i - 1] + (1 << bits[i - 1])); return b; };
const LL_BASE = bases(LL_BITS, 0), ML_BASE = bases(ML_BITS, 3);
const LL_DEF = [4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1];
const ML_DEF = [1, 4, 3, 2, 2, 2, 2, 2, 2, ...range(37, () => 1), ...range(7, () => -1)];
const OF_DEF = [1, 1, 1, 1, 1, 1, 2, 2, 2, ...range(15, () => 1), ...range(5, () => -1)];

type Fse = { sym: Uint8Array; nb: Uint8Array; base: Uint16Array; log: number };

/** Symbol spread shared by the decoder and the encoder. */
function spread(norm: number[], log: number) {
  const size = 1 << log, sym = new Uint8Array(size);
  let high = size - 1, pos = 0;
  norm.forEach((n, s) => { if (n === -1) sym[high--] = s; });
  const step = (size >> 1) + (size >> 3) + 3;
  norm.forEach((n, s) => { for (let k = 0; k < n; k++) { sym[pos] = s; do pos = (pos + step) & (size - 1); while (pos > high); } });
  return sym;
}

function fse(norm: number[], log: number): Fse {
  const size = 1 << log, sym = spread(norm, log), nb = new Uint8Array(size), base = new Uint16Array(size), next = norm.map((n) => (n === -1 ? 1 : n));
  for (let u = 0; u < size; u++) { const x = next[sym[u]]++; nb[u] = log - highbit(x); base[u] = (x << nb[u]) - size; }
  return { sym, nb, base, log };
}
const rle = (s: number): Fse => ({ sym: Uint8Array.of(s), nb: new Uint8Array(1), base: new Uint16Array(1), log: 0 });

/** FSE table description (normalized counts). */
function readNorm(br: BitR, maxSym: number, maxLog: number) {
  const log = br.bits(4) + 5;
  if (log > maxLog) throw new Error("Corrupt zstd data: table too large");
  const norm: number[] = [];
  let remaining = (1 << log) + 1, threshold = 1 << log, nbBits = log + 1;
  while (remaining > 1 && norm.length <= maxSym) {
    const max = 2 * threshold - 1 - remaining, v = br.peek(nbBits);
    let count: number;
    if ((v & (threshold - 1)) < max) { count = v & (threshold - 1); br.pos += nbBits - 1; }
    else { count = v & (2 * threshold - 1); if (count >= threshold) count -= max; br.pos += nbBits; }
    count--;
    remaining -= Math.abs(count);
    norm.push(count);
    if (count === 0) for (let r = 3; r === 3; ) { r = br.bits(2); for (let k = 0; k < r; k++) norm.push(0); }
    while (remaining < threshold) { nbBits--; threshold >>= 1; }
  }
  if (remaining !== 1) throw new Error("Corrupt zstd data: bad table");
  return { norm, log };
}

/** Reads a bitstream backwards from its end marker; bits before the start read as zero. */
class BackR {
  pos: number;
  constructor(public d: Uint8Array, public start: number, end: number) {
    const last = d[end - 1];
    if (!last) throw new Error("Corrupt zstd data: bad bitstream");
    this.pos = (end - 1 - start) * 8 + highbit(last);
  }
  private get(p: number, n: number): number {
    if (n <= 0) return 0;
    if (p < 0) return p + n <= 0 ? 0 : this.get(0, n + p) * 2 ** -p;
    if (n > 24) return this.get(p, 16) + this.get(p + 16, n - 16) * 65536;
    const d = this.d, i = this.start + (p >> 3);
    return (((d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> (p & 7)) & ((1 << n) - 1)) >>> 0;
  }
  bits(n: number) { this.pos -= n; return this.get(this.pos, n); }
}

type Huf = { sym: Uint8Array; nb: Uint8Array; max: number };

function readHuff(d: Uint8Array, i: number): [Huf, number] {
  const h = d[i++], w: number[] = [];
  if (h < 128) {
    const br = new BitR(d, i), { norm, log } = readNorm(br, 255, 6), t = fse(norm, log), back = new BackR(d, (br.pos + 7) >> 3, i + h);
    let s1 = back.bits(log), s2 = back.bits(log);
    for (;;) {
      w.push(t.sym[s1]); s1 = t.base[s1] + back.bits(t.nb[s1]);
      if (back.pos < 0) { w.push(t.sym[s2]); break; }
      w.push(t.sym[s2]); s2 = t.base[s2] + back.bits(t.nb[s2]);
      if (back.pos < 0) { w.push(t.sym[s1]); break; }
      if (w.length > 255) throw new Error("Corrupt zstd data");
    }
    i += h;
  } else {
    const n = h - 127;
    for (let k = 0; k < n; k++) w.push(k & 1 ? d[i + (k >> 1)] & 15 : d[i + (k >> 1)] >> 4);
    i += (n + 1) >> 1;
  }
  let total = 0;
  for (const x of w) if (x) total += 1 << (x - 1);
  const max = highbit(total) + 1, rest = (1 << max) - total;
  if (rest & (rest - 1)) throw new Error("Corrupt zstd data: bad Huffman weights");
  w.push(highbit(rest) + 1);
  const bits = w.map((x) => (x ? max + 1 - x : 0)), count = new Array(max + 2).fill(0), idx = new Array(max + 2).fill(0);
  for (const b of bits) count[b]++;
  for (let b = max; b >= 1; b--) idx[b - 1] = idx[b] + count[b] * (1 << (max - b));
  const sym = new Uint8Array(1 << max), nb = new Uint8Array(1 << max);
  bits.forEach((b, s) => { if (!b) return; const n = 1 << (max - b); sym.fill(s, idx[b], idx[b] + n); nb.fill(b, idx[b], idx[b] + n); idx[b] += n; });
  return [{ sym, nb, max }, i];
}

function huffStream(t: Huf, d: Uint8Array, a: number, b: number, out: Uint8Array, at: number, n: number) {
  const br = new BackR(d, a, b), mask = (1 << t.max) - 1;
  let st = br.bits(t.max);
  for (let k = 0; k < n; k++) { out[at + k] = t.sym[st]; const nb = t.nb[st]; st = ((st << nb) + br.bits(nb)) & mask; }
}

type Ctx = { huf?: Huf; ll?: Fse; of?: Fse; ml?: Fse; reps: number[] };

function literals(d: Uint8Array, i: number, ctx: Ctx): [Uint8Array, number] {
  const b0 = d[i], type = b0 & 3, sf = (b0 >> 2) & 3;
  if (type < 2) {
    let size: number;
    if (!(sf & 1)) { size = b0 >> 3; i += 1; }
    else if (sf === 1) { size = (b0 >> 4) + (d[i + 1] << 4); i += 2; }
    else { size = (b0 >> 4) + (d[i + 1] << 4) + (d[i + 2] << 12); i += 3; }
    if (type === 0) return [d.slice(i, i + size), i + size];
    return [new Uint8Array(size).fill(d[i]), i + 1];
  }
  const b1 = d[i + 1], b2 = d[i + 2];
  let regen: number, comp: number;
  if (sf < 2) { regen = (b0 >> 4) | ((b1 & 0x3f) << 4); comp = (b1 >> 6) | (b2 << 2); i += 3; }
  else if (sf === 2) { regen = (b0 >> 4) | (b1 << 4) | ((b2 & 3) << 12); comp = (b2 >> 2) | (d[i + 3] << 6); i += 4; }
  else { regen = (b0 >> 4) | (b1 << 4) | ((b2 & 0x3f) << 12); comp = (b2 >> 6) | (d[i + 3] << 2) | (d[i + 4] << 10); i += 5; }
  const end = i + comp;
  let p = i;
  if (type === 2) [ctx.huf, p] = readHuff(d, i);
  if (!ctx.huf) throw new Error("Corrupt zstd data: no Huffman table");
  const out = new Uint8Array(regen);
  if (sf === 0) huffStream(ctx.huf, d, p, end, out, 0, regen);
  else {
    const s1 = d[p] | (d[p + 1] << 8), s2 = d[p + 2] | (d[p + 3] << 8), s3 = d[p + 4] | (d[p + 5] << 8), seg = (regen + 3) >> 2;
    let a = p + 6;
    [s1, s2, s3, end - a - s1 - s2 - s3].forEach((s, k) => { huffStream(ctx.huf!, d, a, a + s, out, k * seg, k < 3 ? seg : regen - 3 * seg); a += s; });
  }
  return [out, end];
}

function block(d: Uint8Array, i: number, end: number, ctx: Ctx, out: Buf) {
  const [lits, j] = literals(d, i, ctx);
  i = j;
  let n = d[i++];
  if (n >= 128) n = n < 255 ? ((n - 128) << 8) + d[i++] : d[i++] + (d[i++] << 8) + 0x7f00;
  if (!n) { out.bytes(lits); return; }
  const modes = d[i++];
  const table = (mode: number, def: number[], log: number, maxSym: number, maxLog: number, prev?: Fse): Fse => {
    if (mode === 0) return fse(def, log);
    if (mode === 1) return rle(d[i++]);
    if (mode === 2) { const br = new BitR(d, i), t = readNorm(br, maxSym, maxLog); i = (br.pos + 7) >> 3; return fse(t.norm, t.log); }
    if (!prev) throw new Error("Corrupt zstd data: no table to repeat");
    return prev;
  };
  const LL = (ctx.ll = table(modes >> 6, LL_DEF, 6, 35, 9, ctx.ll)), OF = (ctx.of = table((modes >> 4) & 3, OF_DEF, 5, 31, 8, ctx.of)), ML = (ctx.ml = table((modes >> 2) & 3, ML_DEF, 6, 52, 9, ctx.ml));
  const br = new BackR(d, i, end), r = ctx.reps;
  let ls = br.bits(LL.log), os = br.bits(OF.log), ms = br.bits(ML.log), lp = 0;
  for (let k = 0; k < n; k++) {
    const oc = OF.sym[os], mc = ML.sym[ms], lc = LL.sym[ls];
    const ov = 2 ** oc + br.bits(oc), ml = ML_BASE[mc] + br.bits(ML_BITS[mc]), ll = LL_BASE[lc] + br.bits(LL_BITS[lc]);
    let off: number;
    if (ov > 3) { off = ov - 3; r[2] = r[1]; r[1] = r[0]; r[0] = off; }
    else {
      const idx = ov - 1 + (ll === 0 ? 1 : 0);
      if (idx === 0) off = r[0];
      else { off = idx < 3 ? r[idx] : r[0] - 1; if (idx !== 1) r[2] = r[1]; r[1] = r[0]; r[0] = off; }
    }
    if (k < n - 1) { ls = LL.base[ls] + br.bits(LL.nb[ls]); ms = ML.base[ms] + br.bits(ML.nb[ms]); os = OF.base[os] + br.bits(OF.nb[os]); }
    if (lp + ll > lits.length) throw new Error("Corrupt zstd data: literals overrun");
    out.bytes(lits.subarray(lp, lp + ll));
    lp += ll;
    out.copy(off, ml);
  }
  out.bytes(lits.subarray(lp));
}

const rd32 = (d: Uint8Array, i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;

/** Decodes .zst files (one or more frames; skippable frames ignored). */
export function unzstd(d: Uint8Array) {
  const out = new Buf(d.length * 4);
  let i = 0;
  while (i + 4 <= d.length) {
    const magic = rd32(d, i);
    if (magic >>> 4 === 0x184d2a5) { i += 8 + rd32(d, i + 4); continue; }
    if (magic !== 0xfd2fb528) throw new Error("Not a zstd file");
    const fhd = d[i + 4], single = (fhd >> 5) & 1, dictBytes = [0, 1, 2, 4][fhd & 3], fcsBytes = [single, 2, 4, 8][fhd >> 6];
    i += 5 + (single ? 0 : 1);
    let dict = 0;
    for (let k = 0; k < dictBytes; k++) dict |= d[i + k] << (8 * k);
    if (dict) throw new Error("This zstd file needs a dictionary");
    i += dictBytes + fcsBytes;
    const ctx: Ctx = { reps: [1, 4, 8] };
    for (let last = 0; !last; ) {
      const h = d[i] | (d[i + 1] << 8) | (d[i + 2] << 16), type = (h >> 1) & 3, size = h >>> 3;
      last = h & 1;
      i += 3;
      if (i + (type === 1 ? 1 : size) > d.length) throw new Error("zstd data is truncated");
      if (type === 0) { out.bytes(d.subarray(i, i + size)); i += size; }
      else if (type === 1) { out.need(size); out.a.fill(d[i], out.n, out.n + size); out.n += size; i += 1; }
      else if (type === 2) { block(d, i, i + size, ctx, out); i += size; }
      else throw new Error("Corrupt zstd data: reserved block type");
    }
    if ((fhd >> 2) & 1) i += 4; // content checksum (XXH64) present
  }
  return out.done();
}

// ---------- encoder ----------

type Enc = { table: Uint16Array; dNb: Int32Array; dFS: Int32Array; log: number };
function fseEnc(norm: number[], log: number): Enc {
  const size = 1 << log, sym = spread(norm, log), cum = [0];
  norm.forEach((n, s) => cum.push(cum[s] + (n === -1 ? 1 : Math.max(n, 0))));
  const table = new Uint16Array(size), at = cum.slice();
  for (let u = 0; u < size; u++) table[at[sym[u]]++] = size + u;
  const dNb = new Int32Array(norm.length), dFS = new Int32Array(norm.length);
  norm.forEach((n, s) => {
    if (n === -1 || n === 1) { dNb[s] = (log << 16) - size; dFS[s] = cum[s] - 1; }
    else if (n > 1) { const mb = log - highbit(n - 1); dNb[s] = (mb << 16) - (n << mb); dFS[s] = cum[s] - n; }
  });
  return { table, dNb, dFS, log };
}
const LLE = fseEnc(LL_DEF, 6), MLE = fseEnc(ML_DEF, 6), OFE = fseEnc(OF_DEF, 5);
const init = (e: Enc, s: number) => { const nb = (e.dNb[s] + (1 << 15)) >> 16; return e.table[(((nb << 16) - e.dNb[s]) >> nb) + e.dFS[s]]; };
const put = (w: BitW, e: Enc, st: number, s: number) => { const nb = (st + e.dNb[s]) >>> 16; w.put(st & ((1 << nb) - 1), nb); return e.table[(st >> nb) + e.dFS[s]]; };
const code = (base: number[], v: number) => { let k = base.length - 1; while (base[k] > v) k--; return k; };

/** One compressed block, or null when it would not be smaller than the input. */
function encBlock(src: Uint8Array, a: number, b: number, head: Int32Array, prev: Int32Array, depth: number): Uint8Array | null {
  const seqs: number[][] = [], lits = new Buf(b - a + 8);
  const hash = (i: number) => Math.imul(src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24), 2654435761) >>> 15;
  const insert = (i: number) => { if (i + 3 < src.length) { const h = hash(i); prev[i] = head[h]; head[h] = i; } };
  let i = a, anchor = a;
  while (i + 4 <= b) {
    let best = 0, dist = 0;
    for (let c = head[hash(i)], t = depth; c >= 0 && t-- > 0; c = prev[c]) {
      let l = 0;
      while (i + l < b && src[c + l] === src[i + l]) l++;
      if (l > best) { best = l; dist = i - c; }
    }
    if (best < 4) { insert(i++); continue; }
    seqs.push([i - anchor, best, dist]);
    lits.bytes(src.subarray(anchor, i));
    for (const e = i + best; i < e; ) insert(i++);
    anchor = i;
  }
  for (; i < b; i++) insert(i);
  lits.bytes(src.subarray(anchor, b));
  const out = new Buf(b - a + 16), L = lits.n;
  if (L < 32) out.byte(L << 3);
  else if (L < 4096) { out.byte(((L & 15) << 4) | 4); out.byte(L >> 4); }
  else { out.byte(((L & 15) << 4) | 12); out.byte((L >> 4) & 255); out.byte(L >> 12); }
  out.bytes(lits.a.subarray(0, L));
  const n = seqs.length;
  if (n < 128) out.byte(n);
  else if (n < 0x7f00) { out.byte((n >> 8) + 128); out.byte(n & 255); }
  else { out.byte(255); out.u16(n - 0x7f00); }
  if (n) {
    out.byte(0);
    const w = new BitW(), cs = seqs.map(([ll, ml, off]) => [code(LL_BASE, ll), code(ML_BASE, ml), highbit(off + 3)]);
    const extra = (k: number) => {
      const [ll, ml, off] = seqs[k], [lc, mc, oc] = cs[k];
      w.put(ll - LL_BASE[lc], LL_BITS[lc]); w.put(ml - ML_BASE[mc], ML_BITS[mc]); w.put(off + 3 - 2 ** oc, oc);
    };
    let ms = init(MLE, cs[n - 1][1]), os = init(OFE, cs[n - 1][2]), ls = init(LLE, cs[n - 1][0]);
    extra(n - 1);
    for (let k = n - 2; k >= 0; k--) { os = put(w, OFE, os, cs[k][2]); ms = put(w, MLE, ms, cs[k][1]); ls = put(w, LLE, ls, cs[k][0]); extra(k); }
    w.put(ms & 63, 6); w.put(os & 31, 5); w.put(ls & 63, 6); w.put(1, 1);
    out.bytes(w.done());
  }
  return out.n < b - a ? out.done() : null;
}

/** Single-segment zstd frame of ≤128 KiB blocks. */
export function zstd(src: Uint8Array, level = 3) {
  const out = new Buf(src.length / 2 + 32), n = src.length, depth = Math.max(1, Math.min(22, level)) * 4;
  out.u32(0xfd2fb528);
  const flag = n < 256 ? 0 : n < 65792 ? 1 : n < 2 ** 32 ? 2 : 3;
  out.byte((flag << 6) | 0x20);
  if (flag === 0) out.byte(n);
  else if (flag === 1) out.u16(n - 256);
  else if (flag === 2) out.u32(n);
  else { out.u32(n % 2 ** 32); out.u32(Math.floor(n / 2 ** 32)); }
  const head = new Int32Array(1 << 17).fill(-1), prev = new Int32Array(n);
  let a = 0;
  do {
    const b = Math.min(n, a + (128 << 10)), last = b === n ? 1 : 0, c = encBlock(src, a, b, head, prev, depth);
    const hdr = ((c ? c.length : b - a) * 8) | ((c ? 2 : 0) << 1) | last;
    out.byte(hdr & 255); out.byte((hdr >> 8) & 255); out.byte(hdr >>> 16);
    out.bytes(c ?? src.subarray(a, b));
    a = b;
  } while (a < n);
  return out.done();
}
