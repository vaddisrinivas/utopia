// Brotli (RFC 7932). Decoder: the whole format — block switching, context modelling, distance ring buffer, and
// references into the built-in dictionary with its word transforms.
// Encoder: LZ77 into one prefix-coded meta-block per MiB (no dictionary, no context modelling).
import { BitR, BitW, Huff, Buf, canonCodes, highbit, huffLengths } from "./files-media-codec";
import { DICT_XZ, TRANSFORMS } from "./files-media-brotli-dict";
import { unxz } from "./files-media-lz";
import { unb64 } from "./kit";

const LUT0 = [
  ...[0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 4, 0, 0, 4, 0, 0], ...new Array(16).fill(0),
  8, 12, 16, 12, 12, 20, 12, 16, 24, 28, 12, 12, 32, 12, 36, 12, 44, 44, 44, 44, 44, 44, 44, 44, 44, 44, 32, 32, 24, 40, 28, 12,
  12, 48, 52, 52, 52, 48, 52, 52, 52, 48, 52, 52, 52, 52, 52, 48, 52, 52, 52, 52, 52, 48, 52, 52, 52, 52, 52, 24, 12, 28, 12, 12,
  12, 56, 60, 60, 60, 56, 60, 60, 60, 56, 60, 60, 60, 60, 60, 56, 60, 60, 60, 60, 60, 56, 60, 60, 60, 60, 60, 24, 12, 28, 12, 0,
  ...Array.from({ length: 64 }, (_, i) => i & 1), ...Array.from({ length: 64 }, (_, i) => 2 + (i & 1)),
];
const LUT1 = [
  ...new Array(32).fill(0), 0, ...new Array(15).fill(1), ...new Array(10).fill(2), ...new Array(7).fill(1),
  ...new Array(26).fill(2), ...new Array(6).fill(1), ...new Array(26).fill(3), 1, 1, 1, 1, 0,
  ...new Array(96).fill(0), ...new Array(32).fill(2),
];
const LUT2 = Array.from({ length: 256 }, (_, i) => (i === 0 ? 0 : i < 16 ? 1 : i < 64 ? 2 : i < 128 ? 3 : i < 192 ? 4 : i < 240 ? 5 : i < 255 ? 6 : 7));
const NDBITS = [0, 0, 0, 0, 10, 10, 11, 11, 10, 10, 10, 10, 10, 9, 9, 8, 7, 7, 8, 7, 7, 6, 6, 5, 5];
let dict: { data: Uint8Array; offset: number[] } | undefined;
const dictionary = () => {
  if (dict) return dict;
  const offset = [0];
  for (let l = 0; l < 24; l++) offset.push(offset[l] + (NDBITS[l] ? l << NDBITS[l] : 0));
  return (dict = { data: unxz(unb64(DICT_XZ)), offset });
};
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const upper = (w: Uint8Array, i: number) => {
  if (w[i] < 0xc0) { if (w[i] >= 97 && w[i] <= 122) w[i] ^= 32; return 1; }
  if (w[i] < 0xe0) { if (i + 1 < w.length) w[i + 1] ^= 32; return 2; }
  if (i + 2 < w.length) w[i + 2] ^= 5;
  return 3;
};
/** A dictionary word with its transform applied. */
function dictWord(len: number, id: number) {
  const nb = NDBITS[len], t = TRANSFORMS[id >> nb];
  if (!nb || !t) throw new Error("Corrupt brotli data: bad dictionary reference");
  const { data, offset } = dictionary(), at = offset[len] + (id & ((1 << nb) - 1)) * len, [pre, type, suf] = t;
  let w = data.slice(at, at + len);
  if (type >= 1 && type <= 9) w = w.subarray(0, Math.max(0, len - type));
  else if (type >= 12) w = w.subarray(Math.min(len, type - 11));
  else if (type === 10) upper(w, 0);
  else if (type === 11) for (let i = 0; i < w.length; ) i += upper(w, i);
  return [latin1(pre), w, latin1(suf)];
}
const context = (mode: number, p1: number, p2: number) => (mode === 0 ? p1 & 63 : mode === 1 ? p1 >> 2 : mode === 2 ? LUT0[p1] | LUT1[p2] : (LUT2[p1] << 3) | LUT2[p2]);

const BL_BASE = [1, 5, 9, 13, 17, 25, 33, 41, 49, 65, 81, 97, 113, 145, 177, 209, 241, 305, 369, 497, 753, 1265, 2289, 4337, 8433, 16625];
const BL_BITS = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 7, 8, 9, 10, 11, 12, 13, 24];
const INS_BASE = [0, 1, 2, 3, 4, 5, 6, 8, 10, 14, 18, 26, 34, 50, 66, 98, 130, 194, 322, 578, 1090, 2114, 6210, 22594];
const INS_BITS = [0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14, 24];
const CP_BASE = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 18, 22, 30, 38, 54, 70, 102, 134, 198, 326, 582, 1094, 2118];
const CP_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 24];
const CELL_INS = [0, 0, 0, 0, 8, 8, 0, 16, 8, 16, 16], CELL_CP = [0, 8, 0, 8, 0, 8, 16, 0, 16, 8, 16];
const CL_ORDER = [1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const CL_LEN = [2, 2, 2, 3, 2, 2, 2, 4, 2, 2, 2, 3, 2, 2, 2, 4], CL_VAL = [0, 4, 3, 2, 0, 4, 3, 1, 0, 4, 3, 2, 0, 4, 3, 5];

function prefixCode(br: BitR, alpha: number): Huff {
  const len = new Uint8Array(alpha), hskip = br.bits(2);
  if (hskip === 1) {
    const n = br.bits(2) + 1, w = highbit(alpha - 1) + 1, s: number[] = [];
    for (let k = 0; k < n; k++) { const v = br.bits(w); if (v >= alpha || s.includes(v)) throw new Error("Corrupt brotli data"); s.push(v); }
    const lens = n === 1 ? [1] : n === 2 ? [1, 1] : n === 3 ? [1, 2, 2] : br.bits(1) ? [1, 2, 3, 3] : [2, 2, 2, 2];
    s.forEach((v, k) => (len[v] = lens[k]));
    return new Huff(len);
  }
  const cl = new Uint8Array(18);
  let space = 32, codes = 0;
  for (let i = hskip; i < 18 && space > 0; i++) {
    const p = br.peek(4), v = CL_VAL[p];
    br.pos += CL_LEN[p];
    cl[CL_ORDER[i]] = v;
    if (v) { space -= 32 >> v; codes++; }
  }
  if (codes !== 1 && space !== 0) throw new Error("Corrupt brotli data: bad code lengths");
  const clh = new Huff(cl), bit = () => br.bits(1);
  let sym = 0, prev = 8, rep = 0, repLen = 0;
  space = 32768;
  while (sym < alpha && space > 0) {
    const c = clh.read(bit);
    if (c < 16) { rep = 0; len[sym++] = c; if (c) { prev = c; space -= 32768 >> c; } continue; }
    const extra = c === 16 ? 2 : 3, nl = c === 16 ? prev : 0;
    if (repLen !== nl) { rep = 0; repLen = nl; }
    const old = rep;
    if (rep > 0) rep = (rep - 2) << extra;
    rep += br.bits(extra) + 3;
    const delta = rep - old;
    if (sym + delta > alpha) throw new Error("Corrupt brotli data");
    len.fill(repLen, sym, sym + delta);
    sym += delta;
    if (repLen) space -= delta * (32768 >> repLen);
  }
  if (space !== 0) throw new Error("Corrupt brotli data: incomplete code");
  return new Huff(len);
}

const varLen8 = (br: BitR) => { if (!br.bits(1)) return 1; const n = br.bits(3); return n ? br.bits(n) + (1 << n) + 1 : 2; };

function contextMap(br: BitR, size: number, trees: number) {
  const map = new Uint8Array(size);
  if (trees < 2) return map;
  const rleMax = br.bits(1) ? br.bits(4) + 1 : 0, code = prefixCode(br, trees + rleMax), bit = () => br.bits(1);
  for (let i = 0; i < size; ) {
    const s = code.read(bit);
    if (s === 0) i++;
    else if (s <= rleMax) i += (1 << s) + br.bits(s);
    else map[i++] = s - rleMax;
    if (i > size) throw new Error("Corrupt brotli data");
  }
  if (br.bits(1)) { const mtf = Array.from({ length: 256 }, (_, i) => i); for (let i = 0; i < size; i++) { const k = map[i], v = mtf[k]; map[i] = v; mtf.splice(k, 1); mtf.unshift(v); } }
  return map;
}

type Blocks = { n: number; type: Huff | null; count: Huff | null; left: number; cur: number; last2: number };
function blocks(br: BitR): Blocks {
  const n = varLen8(br), bit = () => br.bits(1);
  if (n < 2) return { n, type: null, count: null, left: Infinity, cur: 0, last2: 1 };
  const type = prefixCode(br, n + 2), count = prefixCode(br, 26), c = count.read(bit);
  return { n, type, count, left: BL_BASE[c] + br.bits(BL_BITS[c]), cur: 0, last2: 1 };
}
function switchBlock(b: Blocks, br: BitR) {
  const bit = () => br.bits(1), s = b.type!.read(bit);
  let t = s === 0 ? b.last2 : s === 1 ? b.cur + 1 : s - 2;
  if (t >= b.n) t -= b.n;
  b.last2 = b.cur; b.cur = t;
  const c = b.count!.read(bit);
  b.left = BL_BASE[c] + br.bits(BL_BITS[c]);
}

/** Decodes a .br stream. */
export function unbrotli(d: Uint8Array) {
  const br = new BitR(d), out = new Buf(d.length * 4), bit = () => br.bits(1);
  let wbits = 16;
  if (br.bits(1)) { const n = br.bits(3); if (n) wbits = 17 + n; else { const m = br.bits(3); if (m === 1) throw new Error("Large-window brotli is not supported"); wbits = m ? 8 + m : 17; } }
  const maxBack = (1 << wbits) - 16, rb = [16, 15, 11, 4];
  let ri = 4;
  for (let last = 0; !last; ) {
    if (br.over) throw new Error("brotli data is truncated");
    last = br.bits(1);
    if (last && br.bits(1)) break;
    const nibbles = br.bits(2);
    if (nibbles === 3) { // metadata: skip it
      if (br.bits(1)) throw new Error("Corrupt brotli data");
      const nb = br.bits(2), len = nb ? br.bits(nb * 8) + 1 : 0;
      br.align(); br.pos += len * 8;
      continue;
    }
    const mlen = br.bits((nibbles + 4) * 4) + 1, end = out.n + mlen;
    if (!last && br.bits(1)) { br.align(); out.bytes(d.subarray(br.byte, br.byte + mlen)); br.pos += mlen * 8; continue; }
    const L = blocks(br), I = blocks(br), D = blocks(br);
    const npost = br.bits(2), ndirect = br.bits(4) << npost, pmask = (1 << npost) - 1;
    const modes = Array.from({ length: L.n }, () => br.bits(2));
    const treesL = varLen8(br), cmapL = contextMap(br, 64 * L.n, treesL), treesD = varLen8(br), cmapD = contextMap(br, 4 * D.n, treesD);
    const lit = Array.from({ length: treesL }, () => prefixCode(br, 256)), cmd = Array.from({ length: I.n }, () => prefixCode(br, 704));
    const dist = Array.from({ length: treesD }, () => prefixCode(br, 16 + ndirect + (48 << npost)));
    while (out.n < end) {
      if (br.over) throw new Error("brotli data is truncated");
      if (!I.left--) { switchBlock(I, br); I.left--; }
      const c = cmd[I.cur].read(bit), cell = c >> 6, ic = CELL_INS[cell] + ((c >> 3) & 7), cc = CELL_CP[cell] + (c & 7);
      const ins = INS_BASE[ic] + br.bits(INS_BITS[ic]), copy = CP_BASE[cc] + br.bits(CP_BITS[cc]);
      for (let k = 0; k < ins; k++) {
        if (!L.left--) { switchBlock(L, br); L.left--; }
        const p1 = out.n ? out.a[out.n - 1] : 0, p2 = out.n > 1 ? out.a[out.n - 2] : 0;
        out.byte(lit[cmapL[L.cur * 64 + context(modes[L.cur], p1, p2)]].read(bit));
      }
      if (out.n >= end) break;
      let dcode = 0, distance: number;
      if (cell >= 2) {
        if (!D.left--) { switchBlock(D, br); D.left--; }
        dcode = dist[cmapD[D.cur * 4 + (copy > 4 ? 3 : copy - 2)]].read(bit);
      }
      const r = (k: number) => rb[(ri - k) & 3];
      if (dcode < 16) distance = dcode < 4 ? r(1 + dcode) : (dcode < 10 ? r(1) : r(2)) + [-1, 1, -2, 2, -3, 3][(dcode - 4) % 6];
      else if (dcode < 16 + ndirect) distance = dcode - 15;
      else {
        const x = dcode - ndirect - 16, nb = 1 + (x >> (npost + 1)), off = ((2 + ((x >> npost) & 1)) << nb) - 4;
        distance = ((off + br.bits(nb)) << npost) + (x & pmask) + ndirect + 1;
      }
      if (distance <= 0) throw new Error("Corrupt brotli data");
      const max = Math.min(maxBack, out.n);
      if (distance > max) { for (const part of dictWord(copy, distance - max - 1)) out.bytes(part); continue; }
      if (dcode) rb[ri++ & 3] = distance;
      out.copy(distance, Math.min(copy, end - out.n));
    }
  }
  return out.done();
}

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
