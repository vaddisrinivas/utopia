// Brotli (RFC 7932). Decoding is brotli.js's (MIT: Google's decoder ported to JS, built-in dictionary included).
// Encoder (ours, as brotli.js's asm.js encoder is 4 MB and brotli-wasm fetches its wasm): LZ77 into one prefix-coded
// meta-block per MiB (no dictionary, no context modelling).
import { decompress } from "brotli/decompress";
import { BitW, canonCodes, highbit, huffLengths } from "./files-media-codec";

const INS_BASE = [0, 1, 2, 3, 4, 5, 6, 8, 10, 14, 18, 26, 34, 50, 66, 98, 130, 194, 322, 578, 1090, 2114, 6210, 22594];
const INS_BITS = [0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14, 24];
const CP_BASE = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 18, 22, 30, 38, 54, 70, 102, 134, 198, 326, 582, 1094, 2118];
const CP_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 24];
const CL_ORDER = [1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/** Decodes a .br stream. */
export const unbrotli = (d: Uint8Array) => decompress(d);

// ---------- encoder ----------

function writeCode(w: BitW, freq: Uint32Array) {
  const used = [...freq.keys()].filter((i) => freq[i]), alphaBits = highbit(freq.length - 1) + 1;
  if (used.length < 2) { w.put(1, 2); w.put(0, 2); w.put(used[0] ?? 0, alphaBits); return { len: new Uint8Array(freq.length), code: new Uint32Array(freq.length) }; }
  const len = huffLengths(freq, 15), lastSym = used[used.length - 1], cls: [number, number][] = [];
  for (let s = 0; s <= lastSym; ) {
    if (len[s] === 0) {
      let run = 0;
      while (s + run <= lastSym && len[s + run] === 0 && run < 10) run++;
      if (run >= 3) { cls.push([17, run - 3]); s += run; if (s <= lastSym && len[s] === 0) cls.push([0, 0]), s++; continue; }
    }
    cls.push([len[s], 0]); s++;
  }
  const cf = new Uint32Array(18);
  for (const [c] of cls) cf[c]++;
  const cll = huffLengths(cf, 5), clc = canonCodes(cll), one = cf.filter((x) => x).length === 1; // a lone code-length symbol takes 0 bits
  w.put(0, 2);
  const VLC: [number, number][] = [[0, 2], [7, 4], [3, 3], [2, 2], [1, 2], [15, 4]];
  let space = 32;
  for (const s of CL_ORDER) {
    w.put(...VLC[cll[s]]);
    if (cll[s]) space -= 32 >> cll[s];
    if (space <= 0) break;
  }
  for (const [c, x] of cls) { if (!one) w.code(clc[c], cll[c]); if (c === 17) w.put(x, 3); }
  return { len, code: canonCodes(len) };
}

const lenCode = (base: number[], v: number) => { let k = base.length - 1; while (base[k] > v) k--; return k; };
const CELL = [[2, 3, 6], [4, 5, 8], [7, 9, 10]];

/** Brotli stream; quality (0-11) sets how hard the match finder looks. */
export function brotli(src: Uint8Array, quality = 11) {
  const w = new BitW(), WB = 22, maxDist = (1 << WB) - 16, depth = 1 + Math.max(0, Math.min(11, quality)) * 6, MB = 1 << 20;
  w.put(1, 1); w.put(WB - 17, 3);
  const head = new Int32Array(1 << 16).fill(-1), prev = new Int32Array(src.length);
  const hash = (i: number) => Math.imul(src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24), 2654435761) >>> 16;
  const insert = (i: number) => { if (i + 3 < src.length) { const h = hash(i); prev[i] = head[h]; head[h] = i; } };
  for (let a = 0; a < src.length; a += MB) {
    const b = Math.min(src.length, a + MB), cmds: [number, number, number, number][] = []; // literal start, insert, copy, distance
    let i = a, anchor = a;
    while (i + 4 <= b) {
      let best = 0, dist = 0;
      for (let c = head[hash(i)], t = depth; c >= 0 && t-- > 0 && i - c <= maxDist; c = prev[c]) {
        let l = 0;
        while (i + l < b && l < 65536 && src[c + l] === src[i + l]) l++;
        if (l > best) { best = l; dist = i - c; }
      }
      if (best < 4) { insert(i++); continue; }
      cmds.push([anchor, i - anchor, best, dist]);
      for (const e = i + best; i < e; ) insert(i++);
      anchor = i;
    }
    for (; i < b; i++) insert(i);
    if (anchor < b) cmds.push([anchor, b - anchor, 2, 0]);
    const lf = new Uint32Array(256), cf = new Uint32Array(704), df = new Uint32Array(64);
    const coded = cmds.map(([, ins, copy, dist]) => {
      const ic = lenCode(INS_BASE, ins), cc = lenCode(CP_BASE, copy), c = CELL[ic >> 3][cc >> 3] * 64 + ((ic & 7) << 3) + (cc & 7);
      const v = dist + 3, nb = highbit(v) - 1, hi = (v >> nb) & 1, dc = 16 + 2 * (nb - 1) + hi;
      cf[c]++;
      if (dist) df[dc]++;
      return { c, ic, cc, dc, dx: v - ((2 + hi) << nb), nb };
    });
    for (let k = a; k < b; k++) lf[src[k]]++;
    const mlen = b - a - 1, nibbles = mlen < 1 << 16 ? 4 : mlen < 1 << 20 ? 5 : 6;
    w.put(0, 1); w.put(nibbles - 4, 2); w.put(mlen, nibbles * 4); w.put(0, 1);
    w.put(0, 3); // one block type each for literals, commands, distances
    w.put(0, 6); // NPOSTFIX = 0, NDIRECT = 0
    w.put(0, 2); // literal context mode LSB6
    w.put(0, 2); // one literal tree, one distance tree
    const L = writeCode(w, lf), C = writeCode(w, cf), D = writeCode(w, df);
    cmds.forEach(([at, ins, copy, dist], k) => {
      const x = coded[k];
      w.code(C.code[x.c], C.len[x.c]);
      w.put(ins - INS_BASE[x.ic], INS_BITS[x.ic]);
      w.put(copy - CP_BASE[x.cc], CP_BITS[x.cc]);
      for (let j = at; j < at + ins; j++) w.code(L.code[src[j]], L.len[src[j]]);
      if (dist) { w.code(D.code[x.dc], D.len[x.dc]); w.put(x.dx, x.nb); }
    });
  }
  w.put(1, 1); w.put(1, 1); // last, empty
  return w.done();
}
