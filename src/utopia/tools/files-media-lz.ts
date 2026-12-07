// LZ4 (frame format) and LZMA (.lzma, and LZMA2 inside .xz): compressors and decompressors written from the format specs.
import { sha256 } from "@noble/hashes/sha2.js";
import { Buf, crc32, crc64, xxh32 } from "./files-media-codec";

const rd32 = (d: Uint8Array, i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------- LZ4 ----------

/** One LZ4 block: greedy matches found with a 64K-entry hash of 4-byte sequences. */
function lz4Block(src: Uint8Array, out: Buf) {
  const n = src.length, head = new Int32Array(1 << 16).fill(-1), lastMatch = n - 12, mfLimit = n - 5;
  const h = (i: number) => (Math.imul(src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24), 2654435761) >>> 16);
  const lits = (from: number, to: number, match: number) => {
    const L = to - from, M = match - 4;
    out.byte((Math.min(L, 15) << 4) | (match ? Math.min(M, 15) : 0));
    if (L >= 15) { let r = L - 15; for (; r >= 255; r -= 255) out.byte(255); out.byte(r); }
    out.bytes(src.subarray(from, to));
  };
  let anchor = 0, i = 0;
  while (i < lastMatch) {
    const k = h(i), c = head[k];
    head[k] = i;
    if (c >= 0 && i - c < 65536 && src[c] === src[i] && src[c + 1] === src[i + 1] && src[c + 2] === src[i + 2] && src[c + 3] === src[i + 3]) {
      let len = 4;
      while (i + len < mfLimit && src[c + len] === src[i + len]) len++;
      lits(anchor, i, len);
      out.u16(i - c);
      if (len - 4 >= 15) { let r = len - 19; for (; r >= 255; r -= 255) out.byte(255); out.byte(r); }
      i += len;
      anchor = i;
    } else i++;
  }
  lits(anchor, n, 0);
}

function lz4DecodeBlock(d: Uint8Array, from: number, to: number, out: Buf) {
  let i = from;
  while (i < to) {
    const t = d[i++];
    let L = t >> 4;
    if (L === 15) for (let b = 255; b === 255; ) { b = d[i++]; L += b; }
    out.bytes(d.subarray(i, i + L));
    i += L;
    if (i >= to) break;
    const off = d[i] | (d[i + 1] << 8);
    i += 2;
    let M = (t & 15) + 4;
    if ((t & 15) === 15) for (let b = 255; b === 255; ) { b = d[i++]; M += b; }
    out.copy(off, M);
  }
}

/** LZ4 frame with independent 4 MB blocks and a content checksum (what `lz4` writes). */
export function lz4(src: Uint8Array) {
  const out = new Buf(src.length / 2 + 64), BS = 4 << 20;
  out.u32(0x184d2204);
  const desc = Uint8Array.of(0x64, 0x70);
  out.bytes(desc);
  out.byte((xxh32(desc) >>> 8) & 255);
  for (let p = 0; p < src.length; p += BS) {
    const part = src.subarray(p, p + BS), blk = new Buf(part.length + 16);
    lz4Block(part, blk);
    if (blk.n < part.length) { out.u32(blk.n); out.bytes(blk.a.subarray(0, blk.n)); }
    else { out.u32((part.length | 0x80000000) >>> 0); out.bytes(part); }
  }
  out.u32(0);
  out.u32(xxh32(src));
  return out.done();
}

/** Decodes LZ4 frames (also legacy frames, skippable frames, linked blocks), checking checksums. */
export function unlz4(d: Uint8Array) {
  const out = new Buf(d.length * 3);
  let i = 0;
  while (i + 4 <= d.length) {
    const magic = rd32(d, i);
    i += 4;
    if (magic >>> 4 === 0x184d2a5) { i += 4 + rd32(d, i); continue; }
    if (magic === 0x184c2102) { // legacy: compressed blocks until EOF or the next frame
      while (i + 4 <= d.length) {
        const sz = rd32(d, i);
        if (sz === 0x184c2102 || sz === 0x184d2204) break;
        lz4DecodeBlock(d, i + 4, i + 4 + sz, out);
        i += 4 + sz;
      }
      continue;
    }
    if (magic !== 0x184d2204) throw new Error("Not an LZ4 file");
    const flg = d[i], hasSize = flg & 8, blockSum = flg & 16, contentSum = flg & 4, dict = flg & 1, start = out.n;
    const hdr = 2 + (hasSize ? 8 : 0) + (dict ? 4 : 0);
    if ((xxh32(d.subarray(i, i + hdr)) >>> 8 & 255) !== d[i + hdr]) throw new Error("LZ4 header checksum mismatch");
    i += hdr + 1;
    for (;;) {
      const sz = rd32(d, i);
      i += 4;
      if (sz === 0) break;
      const len = sz & 0x7fffffff;
      if (i + len > d.length) throw new Error("LZ4 data is truncated");
      if (sz & 0x80000000) out.bytes(d.subarray(i, i + len));
      else lz4DecodeBlock(d, i, i + len, out);
      i += len + (blockSum ? 4 : 0);
    }
    if (contentSum) {
      if (xxh32(out.a.subarray(start, out.n)) !== rd32(d, i)) throw new Error("LZ4 content checksum mismatch");
      i += 4;
    }
  }
  return out.done();
}

// ---------- LZMA ----------

const BITS = 11, ONE = 1 << BITS;
const probs = (n: number) => new Uint16Array(n).fill(ONE >> 1);
const LEN_PROBS = 2 + 16 * 8 * 2 + 256; // choice, choice2, low[16][8], mid[16][8], high[256]

class Model {
  isMatch = probs(192); isRep = probs(12); isRepG0 = probs(12); isRepG1 = probs(12); isRepG2 = probs(12); isRep0Long = probs(192);
  posSlot = probs(256); posSpec = probs(115); align = probs(16); len = probs(LEN_PROBS); repLen = probs(LEN_PROBS);
  lit: Uint16Array;
  state = 0; reps = [0, 0, 0, 0];
  constructor(public lc: number, public lp: number, public pb: number) { this.lit = probs(0x300 << (lc + lp)); }
}
const nextLit = (s: number) => (s < 4 ? 0 : s < 10 ? s - 3 : s - 6);

class RangeDec {
  range = 0xffffffff; code = 0;
  constructor(public d: Uint8Array, public i: number) {
    if (d[i] !== 0) throw new Error("Corrupt LZMA data");
    for (let k = 1; k < 5; k++) this.code = ((this.code << 8) | d[i + k]) >>> 0;
    this.i += 5;
  }
  bit(p: Uint16Array, k: number) {
    const bound = (this.range >>> BITS) * p[k];
    let b: number;
    if (this.code < bound) { this.range = bound; p[k] += (ONE - p[k]) >> 5; b = 0; }
    else { this.range -= bound; this.code -= bound; p[k] -= p[k] >> 5; b = 1; }
    if (this.range < 0x1000000) { this.range = (this.range << 8) >>> 0; this.code = ((this.code << 8) | (this.d[this.i++] ?? 0)) >>> 0; }
    return b;
  }
  tree(p: Uint16Array, off: number, n: number) { let m = 1; for (let k = 0; k < n; k++) m = (m << 1) | this.bit(p, off + m); return m - (1 << n); }
  rtree(p: Uint16Array, off: number, n: number) { let m = 1, s = 0; for (let k = 0; k < n; k++) { const b = this.bit(p, off + m); m = (m << 1) | b; s |= b << k; } return s; }
  direct(n: number) {
    let r = 0;
    for (; n > 0; n--) {
      this.range >>>= 1;
      let b = 0;
      if (this.code >= this.range) { this.code -= this.range; b = 1; }
      r = r * 2 + b;
      if (this.range < 0x1000000) { this.range = (this.range << 8) >>> 0; this.code = ((this.code << 8) | (this.d[this.i++] ?? 0)) >>> 0; }
    }
    return r;
  }
  len(p: Uint16Array, ps: number) {
    if (!this.bit(p, 0)) return this.tree(p, 2 + ps * 8, 3);
    if (!this.bit(p, 1)) return 8 + this.tree(p, 2 + 128 + ps * 8, 3);
    return 16 + this.tree(p, 2 + 256, 8);
  }
}

/** Decodes LZMA symbols into `out` until `end` bytes or the end marker. `base` is where this dictionary starts. */
function lzmaRun(rc: RangeDec, m: Model, out: Buf, end: number, base: number) {
  const pbMask = (1 << m.pb) - 1, lpMask = (1 << m.lp) - 1, r = m.reps;
  while (out.n < end) {
    const pos = out.n - base, ps = pos & pbMask, st = m.state;
    if (!rc.bit(m.isMatch, (st << 4) | ps)) {
      const prev = pos > 0 ? out.a[out.n - 1] : 0, off = 0x300 * (((pos & lpMask) << m.lc) + (prev >> (8 - m.lc)));
      let sym = 1;
      if (st >= 7) {
        let mb = out.a[out.n - r[0] - 1];
        do {
          const mbit = (mb >> 7) & 1;
          mb <<= 1;
          const b = rc.bit(m.lit, off + ((1 + mbit) << 8) + sym);
          sym = (sym << 1) | b;
          if (mbit !== b) break;
        } while (sym < 0x100);
      }
      while (sym < 0x100) sym = (sym << 1) | rc.bit(m.lit, off + sym);
      out.byte(sym & 255);
      m.state = nextLit(st);
      continue;
    }
    let len: number;
    if (rc.bit(m.isRep, st)) {
      if (pos === 0) throw new Error("Corrupt LZMA data");
      if (!rc.bit(m.isRepG0, st)) {
        if (!rc.bit(m.isRep0Long, (st << 4) | ps)) { m.state = st < 7 ? 9 : 11; out.byte(out.a[out.n - r[0] - 1]); continue; }
      } else {
        let d: number;
        if (!rc.bit(m.isRepG1, st)) d = r[1];
        else { if (!rc.bit(m.isRepG2, st)) d = r[2]; else { d = r[3]; r[3] = r[2]; } r[2] = r[1]; }
        r[1] = r[0]; r[0] = d;
      }
      len = rc.len(m.repLen, ps);
      m.state = st < 7 ? 8 : 11;
    } else {
      r[3] = r[2]; r[2] = r[1]; r[1] = r[0];
      len = rc.len(m.len, ps);
      m.state = st < 7 ? 7 : 10;
      const slot = rc.tree(m.posSlot, Math.min(len, 3) << 6, 6);
      if (slot < 4) r[0] = slot;
      else {
        const nb = (slot >> 1) - 1;
        let dist = (2 | (slot & 1)) * 2 ** nb;
        if (slot < 14) dist += rc.rtree(m.posSpec, dist - slot - 1, nb);
        else { dist += rc.direct(nb - 4) * 16; dist += rc.rtree(m.align, 0, 4); }
        if (dist === 0xffffffff) return true; // end marker
        r[0] = dist;
      }
      if (r[0] >= pos) throw new Error("Corrupt LZMA data: distance too far");
    }
    out.copy(r[0] + 1, Math.min(len + 2, end - out.n));
  }
  return false;
}

const props = (b: number) => { if (b >= 225) throw new Error("Bad LZMA properties"); return [b % 9, Math.floor(b / 9) % 5, Math.floor(b / 45)]; };

/** Decodes a legacy .lzma (LZMA-alone) file. */
export function unlzma(d: Uint8Array) {
  const [lc, lp, pb] = props(d[0]);
  const lo = rd32(d, 5), hi = rd32(d, 9), known = !(lo === 0xffffffff && hi === 0xffffffff), size = lo + hi * 2 ** 32;
  const out = new Buf(known ? size : d.length * 4), rc = new RangeDec(d, 13);
  lzmaRun(rc, new Model(lc, lp, pb), out, known ? size : Infinity, 0);
  return out.done();
}

/** Raw LZMA data as stored in zip (method 14) and 7z: props byte given, size known. */
export function lzmaRaw(d: Uint8Array, at: number, propsByte: number, size: number) {
  const [lc, lp, pb] = props(propsByte), out = new Buf(size);
  lzmaRun(new RangeDec(d, at), new Model(lc, lp, pb), out, size, 0);
  return out.done();
}

/** Decodes an LZMA2 stream starting at `i`; returns the bytes and where the stream ended. */
function unlzma2(d: Uint8Array, i: number, out: Buf) {
  let m: Model | undefined, base = out.n;
  for (;;) {
    const c = d[i++];
    if (c === undefined) throw new Error("LZMA2 data is truncated");
    if (c === 0) return i;
    if (c < 0x80) {
      if (c > 2) throw new Error("Corrupt LZMA2 data");
      if (c === 1) base = out.n;
      const n = ((d[i] << 8) | d[i + 1]) + 1;
      out.bytes(d.subarray(i + 2, i + 2 + n));
      i += 2 + n;
      continue;
    }
    const un = ((c & 31) << 16) + ((d[i] << 8) | d[i + 1]) + 1, packed = ((d[i + 2] << 8) | d[i + 3]) + 1, mode = (c >> 5) & 3;
    i += 4;
    if (mode === 3) base = out.n;
    if (mode >= 2) { const [lc, lp, pb] = props(d[i++]); m = new Model(lc, lp, pb); }
    else if (!m) throw new Error("Corrupt LZMA2 data");
    else if (mode === 1) m = new Model(m.lc, m.lp, m.pb);
    lzmaRun(new RangeDec(d, i), m, out, out.n + un, base);
    i += packed;
  }
}

class RangeEnc {
  out = new Buf(); low = 0; range = 0xffffffff; cache = 0; cacheSize = 1;
  shift() {
    if (this.low < 0xff000000 || this.low >= 0x100000000) {
      const carry = this.low >= 0x100000000 ? 1 : 0;
      let t = this.cache;
      do { this.out.byte((t + carry) & 255); t = 255; } while (--this.cacheSize !== 0);
      this.cache = Math.floor(this.low / 0x1000000) & 255;
    }
    this.cacheSize++;
    this.low = (this.low % 0x1000000) * 256;
  }
  bit(p: Uint16Array, k: number, b: number) {
    const bound = (this.range >>> BITS) * p[k];
    if (!b) { this.range = bound; p[k] += (ONE - p[k]) >> 5; }
    else { this.low += bound; this.range -= bound; p[k] -= p[k] >> 5; }
    while (this.range < 0x1000000) { this.range = (this.range << 8) >>> 0; this.shift(); }
  }
  tree(p: Uint16Array, off: number, n: number, v: number) { let m = 1; for (let k = n - 1; k >= 0; k--) { const b = (v >> k) & 1; this.bit(p, off + m, b); m = (m << 1) | b; } }
  rtree(p: Uint16Array, off: number, n: number, v: number) { let m = 1; for (let k = 0; k < n; k++) { const b = (v >> k) & 1; this.bit(p, off + m, b); m = (m << 1) | b; } }
  direct(v: number, n: number) {
    for (let k = n - 1; k >= 0; k--) {
      this.range >>>= 1;
      if (Math.floor(v / 2 ** k) & 1) this.low += this.range;
      while (this.range < 0x1000000) { this.range = (this.range << 8) >>> 0; this.shift(); }
    }
  }
  len(p: Uint16Array, ps: number, l: number) {
    if (l < 8) { this.bit(p, 0, 0); this.tree(p, 2 + ps * 8, 3, l); }
    else if (l < 16) { this.bit(p, 0, 1); this.bit(p, 1, 0); this.tree(p, 2 + 128 + ps * 8, 3, l - 8); }
    else { this.bit(p, 0, 1); this.bit(p, 1, 1); this.tree(p, 2 + 256, 8, l - 16); }
  }
  flush() { for (let k = 0; k < 5; k++) this.shift(); return this.out; }
}

const MAXLEN = 273;
/** Greedy LZMA encoder over src[from, to) with hash chains; state persists in `m` (for LZMA2 chunking). */
class LzmaEnc {
  head = new Int32Array(1 << 16).fill(-1);
  prev: Int32Array;
  m = new Model(3, 0, 2);
  constructor(public src: Uint8Array, public depth: number) { this.prev = new Int32Array(src.length); }
  private hash(i: number) { const s = this.src; return (Math.imul(s[i] | (s[i + 1] << 8) | (s[i + 2] << 16), 506832829) >>> 16); }
  private insert(i: number) { if (i + 2 < this.src.length) { const h = this.hash(i); this.prev[i] = this.head[h]; this.head[h] = i; } }
  private matchLen(i: number, j: number, max: number) { const s = this.src; let l = 0; while (l < max && s[i + l] === s[j + l]) l++; return l; }
  /** Encodes from position `i` until `stop(rc, i)` says so; returns the new position. */
  run(rc: RangeEnc, i: number, end: number, stop: () => boolean) {
    const { src, m } = this, r = m.reps;
    while (i < end && !stop()) {
      const max = Math.min(MAXLEN, end - i), ps = i & 3, st = m.state;
      let best = 0, dist = 0, rep = -1;
      for (let k = 0; k < 4 && i > 0; k++) {
        if (r[k] >= i) continue;
        const l = this.matchLen(i, i - r[k] - 1, max);
        if (l > best) { best = l; rep = k; }
      }
      if (max >= 3) {
        let c = this.head[this.hash(i)], tries = this.depth;
        while (c >= 0 && tries-- > 0) {
          const l = this.matchLen(i, c, max);
          if (l > best + (rep >= 0 ? 1 : 0)) { best = l; dist = i - c - 1; rep = -1; if (l === max) break; }
          c = this.prev[c];
        }
      }
      if (best < 2 || (rep < 0 && best === 2 && dist >= 128)) {
        rc.bit(m.isMatch, (st << 4) | ps, 0);
        const prev = i > 0 ? src[i - 1] : 0, off = 0x300 * (prev >> 5), sym = src[i] | 0x100;
        if (st >= 7) {
          let mb = src[i - r[0] - 1], c = 1, same = true;
          for (let k = 7; k >= 0; k--) {
            const b = (sym >> k) & 1;
            if (same) { const mbit = (mb >> 7) & 1; mb <<= 1; rc.bit(m.lit, off + ((1 + mbit) << 8) + c, b); same = mbit === b; }
            else rc.bit(m.lit, off + c, b);
            c = (c << 1) | b;
          }
        } else rc.tree(m.lit, off, 8, src[i]);
        m.state = nextLit(st);
        this.insert(i++);
        continue;
      }
      rc.bit(m.isMatch, (st << 4) | ps, 1);
      if (rep >= 0) {
        rc.bit(m.isRep, st, 1);
        if (rep === 0) { rc.bit(m.isRepG0, st, 0); rc.bit(m.isRep0Long, (st << 4) | ps, 1); }
        else {
          rc.bit(m.isRepG0, st, 1);
          const d = r[rep];
          if (rep === 1) rc.bit(m.isRepG1, st, 0);
          else { rc.bit(m.isRepG1, st, 1); rc.bit(m.isRepG2, st, rep - 2); if (rep === 3) r[3] = r[2]; r[2] = r[1]; }
          r[1] = r[0]; r[0] = d;
        }
        rc.len(m.repLen, ps, best - 2);
        m.state = st < 7 ? 8 : 11;
      } else {
        rc.bit(m.isRep, st, 0);
        rc.len(m.len, ps, best - 2);
        const slot = dist < 4 ? dist : 2 * (31 - Math.clz32(dist)) + ((dist >>> (30 - Math.clz32(dist))) & 1);
        rc.tree(m.posSlot, Math.min(best - 2, 3) << 6, 6, slot);
        if (slot >= 4) {
          const nb = (slot >> 1) - 1, base = (2 | (slot & 1)) * 2 ** nb, red = dist - base;
          if (slot < 14) rc.rtree(m.posSpec, base - slot - 1, nb, red);
          else { rc.direct(red >>> 4, nb - 4); rc.rtree(m.align, 0, 4, red & 15); }
        }
        r[3] = r[2]; r[2] = r[1]; r[1] = r[0]; r[0] = dist;
        m.state = st < 7 ? 7 : 10;
      }
      for (let e = i + best; i < e; ) this.insert(i++);
    }
    return i;
  }
}

const depthFor = (level: number) => [4, 8, 12, 16, 24, 32, 48, 64, 128, 256][Math.max(0, Math.min(9, level))];
const dictByte = (n: number) => { let b = 0; while (b < 40 && (2 | (b & 1)) * 2 ** ((b >> 1) + 11) < n) b++; return b; };
const dictSize = (b: number) => (2 | (b & 1)) * 2 ** ((b >> 1) + 11);

/** Legacy .lzma file (lc=3 lp=0 pb=2, size in the header). */
export function lzma(src: Uint8Array, level = 6) {
  const out = new Buf(src.length / 2 + 64), dict = dictSize(dictByte(Math.max(src.length, 4096)));
  out.byte(0x5d); out.u32(dict); out.u32(src.length >>> 0); out.u32(Math.floor(src.length / 2 ** 32));
  const rc = new RangeEnc();
  new LzmaEnc(src, depthFor(level)).run(rc, 0, src.length, () => false);
  out.bytes(rc.flush().done());
  return out.done();
}

/** LZMA2 chunks: each holds ≤2 MiB of input and ≤64 KiB packed; state carries between chunks. */
function lzma2(src: Uint8Array, level: number, out: Buf) {
  const enc = new LzmaEnc(src, depthFor(level));
  let i = 0, first = true;
  while (i < src.length) {
    const rc = new RangeEnc(), start = i;
    i = enc.run(rc, i, Math.min(src.length, start + (2 << 20) - MAXLEN), () => rc.out.n + rc.cacheSize > 60000);
    const packed = rc.flush().done(), un = i - start - 1;
    out.byte(0x80 | (first ? 0x60 : 0) | (un >>> 16)); out.u16be(un & 0xffff); out.u16be(packed.length - 1);
    if (first) out.byte(0x5d);
    out.bytes(packed);
    first = false;
  }
  out.byte(0);
}

const varint = (out: Buf, v: number) => { while (v >= 0x80) { out.byte((v % 128) | 0x80); v = Math.floor(v / 128); } out.byte(v); };
const pad4 = (out: Buf, from: number) => { while ((out.n - from) % 4) out.byte(0); };

/** .xz with one LZMA2 block and a CRC-64 check (as `xz` writes by default). */
export function xz(src: Uint8Array, level = 6) {
  const out = new Buf(src.length / 2 + 128), idx = new Buf(32);
  out.bytes(Uint8Array.of(0xfd, 0x37, 0x7a, 0x58, 0x5a, 0, 0, 4));
  out.u32(crc32(Uint8Array.of(0, 4)));
  idx.byte(0);
  if (src.length) xzBlock(src, level, out, idx);
  else idx.byte(0);
  pad4(idx, 0);
  const index = idx.done();
  out.bytes(index); out.u32(crc32(index));
  const foot = new Buf(6);
  foot.u32((index.length + 4) / 4 - 1); foot.byte(0); foot.byte(4);
  const f = foot.done();
  out.u32(crc32(f)); out.bytes(f); out.byte(0x59); out.byte(0x5a);
  return out.done();
}

function xzBlock(src: Uint8Array, level: number, out: Buf, idx: Buf) {
  const bh = new Buf(16);
  bh.byte(0); bh.byte(0); bh.byte(0x21); bh.byte(1); bh.byte(dictByte(Math.max(src.length, 4096)));
  pad4(bh, 0);
  bh.a[0] = (bh.n + 4) / 4 - 1;
  const hdr = bh.done(), blockStart = out.n;
  out.bytes(hdr); out.u32(crc32(hdr));
  lzma2(src, level, out);
  const unpadded = out.n - blockStart + 8;
  pad4(out, blockStart);
  out.bytes(crc64(src));
  varint(idx, 1); varint(idx, unpadded); varint(idx, src.length);
}

const readVar = (d: Uint8Array, p: { i: number }) => { let v = 0, m = 1, b: number; do { b = d[p.i++]; v += (b & 127) * m; m *= 128; } while (b & 0x80); return v; };

/** Decodes .xz (LZMA2 blocks, optional delta filter; CRC32/CRC64/SHA-256 checks verified; concatenated streams). */
export function unxz(d: Uint8Array) {
  const out = new Buf(d.length * 4);
  let i = 0;
  while (i < d.length) {
    if (d[i] === 0) { i++; continue; } // stream padding
    if (!(d[i] === 0xfd && d[i + 1] === 0x37 && d[i + 2] === 0x7a && d[i + 3] === 0x58 && d[i + 4] === 0x5a && d[i + 5] === 0)) throw new Error("Not an xz file");
    const check = d[i + 7] & 15, checkLen = check === 0 ? 0 : check === 1 ? 4 : check === 4 ? 8 : check === 10 ? 32 : 4 << ((check - 1) / 3 | 0);
    i += 12;
    while (d[i] !== 0) {
      const hsize = (d[i] + 1) * 4, p = { i: i + 1 }, flags = d[p.i++], nf = (flags & 3) + 1;
      if (crc32(d.subarray(i, i + hsize - 4)) !== rd32(d, i + hsize - 4)) throw new Error("xz block header is damaged");
      if (flags & 0x40) readVar(d, p);
      if (flags & 0x80) readVar(d, p);
      const filters: [number, Uint8Array][] = [];
      for (let k = 0; k < nf; k++) { const id = readVar(d, p), n = readVar(d, p); filters.push([id, d.subarray(p.i, p.i + n)]); p.i += n; }
      if (filters[filters.length - 1][0] !== 0x21) throw new Error("This xz file uses a filter other than LZMA2");
      for (const [id] of filters.slice(0, -1)) if (id !== 3) throw new Error(`This xz file uses filter 0x${id.toString(16)} (only LZMA2 and delta are supported)`);
      const blockStart = i, start = out.n;
      i = unlzma2(d, i + hsize, out);
      for (const [, pr] of filters.slice(0, -1).reverse()) { // delta filter
        const dist = pr[0] + 1, a = out.a;
        for (let k = start + dist; k < out.n; k++) a[k] = (a[k] + a[k - dist]) & 255;
      }
      while ((i - blockStart) % 4) i++;
      const data = out.a.subarray(start, out.n), sum = d.subarray(i, i + checkLen);
      if ((check === 1 && crc32(data) !== rd32(sum, 0)) || (check === 4 && !eq(crc64(data), sum)) || (check === 10 && !eq(sha256(data), sum))) throw new Error("xz integrity check failed");
      i += checkLen;
    }
    const p = { i: i + 1 }, records = readVar(d, p);
    for (let k = 0; k < records * 2; k++) readVar(d, p);
    i = p.i;
    while (i % 4) i++;
    i += 4 + 12; // index CRC + stream footer
  }
  return out.done();
}
