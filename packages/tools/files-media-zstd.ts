// Zstandard: decoding is fzstd's; the encoder (an LZ77 match finder writing raw literals with the predefined FSE
// sequence tables) stays ours, as the permissive encoders need wasm fetched from a URL.
import { decompress } from "fzstd";
import { BitW, Buf, highbit } from "./files-media-codec";

const range = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const LL_BITS = [...range(16, () => 0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const ML_BITS = [...range(32, () => 0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const bases = (bits: number[], first: number) => { const b = [first]; for (let i = 1; i < bits.length; i++) b.push(b[i - 1] + (1 << bits[i - 1])); return b; };
const LL_BASE = bases(LL_BITS, 0), ML_BASE = bases(ML_BITS, 3);
const LL_DEF = [4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1];
const ML_DEF = [1, 4, 3, 2, 2, 2, 2, 2, 2, ...range(37, () => 1), ...range(7, () => -1)];
const OF_DEF = [1, 1, 1, 1, 1, 1, 2, 2, 2, ...range(15, () => 1), ...range(5, () => -1)];

/** Symbol spread of an FSE table. */
function spread(norm: number[], log: number) {
  const size = 1 << log, sym = new Uint8Array(size);
  let high = size - 1, pos = 0;
  norm.forEach((n, s) => { if (n === -1) sym[high--] = s; });
  const step = (size >> 1) + (size >> 3) + 3;
  norm.forEach((n, s) => { for (let k = 0; k < n; k++) { sym[pos] = s; do pos = (pos + step) & (size - 1); while (pos > high); } });
  return sym;
}

/** Decodes .zst files (one or more frames; skippable frames ignored). */
export const unzstd = (d: Uint8Array) => decompress(d);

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
