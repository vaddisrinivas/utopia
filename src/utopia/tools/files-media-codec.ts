// Shared plumbing for the hand-written codecs: growable output, bit readers/writers, CRCs, xxHash32, Huffman code lengths.

/** Growable byte output; also the LZ77 window (copy refers back into what was written). */
export class Buf {
  a: Uint8Array;
  n = 0;
  constructor(size = 1 << 16) { this.a = new Uint8Array(Math.max(16, size)); }
  need(k: number) {
    if (this.n + k <= this.a.length) return;
    const b = new Uint8Array(Math.max(this.a.length * 2, this.n + k));
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }
  byte(v: number) { if (this.n === this.a.length) this.need(1); this.a[this.n++] = v; }
  bytes(v: Uint8Array) { this.need(v.length); this.a.set(v, this.n); this.n += v.length; }
  u16(v: number) { this.byte(v & 255); this.byte((v >>> 8) & 255); }
  u32(v: number) { this.u16(v & 0xffff); this.u16(v >>> 16); }
  u32be(v: number) { this.u16be(v >>> 16); this.u16be(v & 0xffff); }
  u16be(v: number) { this.byte((v >>> 8) & 255); this.byte(v & 255); }
  copy(dist: number, len: number) {
    let s = this.n - dist;
    if (dist <= 0 || s < 0) throw new Error("Corrupt data: reference before start");
    this.need(len);
    const a = this.a;
    for (let e = this.n + len; this.n < e; ) a[this.n++] = a[s++];
  }
  done() { return this.a.slice(0, this.n); }
}

/** LSB-first bit reader (deflate, brotli, zstd headers). Reading past the end yields zeros; check `over`. */
export class BitR {
  pos: number;
  constructor(public d: Uint8Array, byte = 0) { this.pos = byte * 8; }
  get over() { return this.pos > this.d.length * 8; }
  bits(k: number): number {
    if (k > 24) { const lo = this.bits(16); return lo + this.bits(k - 16) * 65536; }
    if (!k) return 0;
    const i = this.pos >>> 3, d = this.d, s = this.pos & 7;
    const w = (d[i] ?? 0) | ((d[i + 1] ?? 0) << 8) | ((d[i + 2] ?? 0) << 16) | ((d[i + 3] ?? 0) << 24);
    this.pos += k;
    return (w >>> s) & ((1 << k) - 1);
  }
  peek(k: number) { const p = this.pos, v = this.bits(k); this.pos = p; return v; }
  align() { this.pos = (this.pos + 7) & ~7; }
  get byte() { return this.pos >>> 3; }
}

/** MSB-first bit reader (bzip2). */
export class BitRM {
  pos = 0;
  constructor(public d: Uint8Array) {}
  bits(k: number): number {
    let v = 0;
    while (k > 0) {
      const i = this.pos >>> 3, s = this.pos & 7, take = Math.min(k, 8 - s);
      if (i >= this.d.length) throw new Error("Unexpected end of data");
      v = v * (1 << take) + ((this.d[i] >>> (8 - s - take)) & ((1 << take) - 1));
      this.pos += take;
      k -= take;
    }
    return v;
  }
  bit() { const i = this.pos >>> 3; if (i >= this.d.length) throw new Error("Unexpected end of data"); return (this.d[i] >>> (7 - (this.pos++ & 7))) & 1; }
}

/** LSB-first bit writer. */
export class BitW {
  out = new Buf();
  acc = 0;
  n = 0;
  put(v: number, k: number) {
    while (k > 16) { this.put(v & 0xffff, 16); v = Math.floor(v / 65536); k -= 16; }
    this.acc |= (v & ((1 << k) - 1)) << this.n;
    this.n += k;
    while (this.n >= 8) { this.out.byte(this.acc & 255); this.acc >>>= 8; this.n -= 8; }
  }
  /** Huffman codes are sent most significant bit first. */
  code(c: number, len: number) { let r = 0; for (let i = 0; i < len; i++) r |= ((c >>> i) & 1) << (len - 1 - i); this.put(r, len); }
  align() { if (this.n) this.put(0, 8 - this.n); }
  done() { this.align(); return this.out.done(); }
}

/** MSB-first bit writer (bzip2). */
export class BitWM {
  out = new Buf();
  acc = 0;
  n = 0;
  put(v: number, k: number) {
    while (k > 16) { k -= 16; this.put(Math.floor(v / 2 ** k) & 0xffff, 16); v %= 2 ** k; }
    this.acc = (this.acc << k) | (v & ((1 << k) - 1));
    this.n += k;
    while (this.n >= 8) { this.n -= 8; this.out.byte((this.acc >>> this.n) & 255); }
    this.acc &= (1 << this.n) - 1;
  }
  done() { if (this.n) this.put(0, 8 - this.n); return this.out.done(); }
}

const table = (f: (c: number) => number) => Int32Array.from({ length: 256 }, (_, i) => f(i));
const CRC = table((c) => { for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const CRCB = table((i) => { let c = i << 24; for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; return c; });

/** CRC-32 (zip, gzip, png, xz). Pass the previous value to continue. */
export function crc32(d: Uint8Array, prev = 0) {
  let c = ~prev;
  for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
/** bzip2's big-endian CRC-32. */
export function crc32b(d: Uint8Array, from = 0, to = d.length) {
  let c = -1;
  for (let i = from; i < to; i++) c = (c << 8) ^ CRCB[((c >>> 24) ^ d[i]) & 255];
  return ~c >>> 0;
}

// CRC-64/XZ as two 32-bit halves (no BigInt needed).
const C64 = (() => {
  const hi = new Uint32Array(256), lo = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let h = 0, l = i;
    for (let k = 0; k < 8; k++) {
      const b = l & 1;
      l = ((l >>> 1) | (h << 31)) >>> 0;
      h >>>= 1;
      if (b) { h = (h ^ 0xc96c5795) >>> 0; l = (l ^ 0xd7870f42) >>> 0; }
    }
    hi[i] = h; lo[i] = l;
  }
  return { hi, lo };
})();
/** CRC-64 as 8 little-endian bytes. */
export function crc64(d: Uint8Array) {
  let h = 0xffffffff, l = 0xffffffff;
  for (let i = 0; i < d.length; i++) {
    const t = (l ^ d[i]) & 255;
    l = (((l >>> 8) | (h << 24)) ^ C64.lo[t]) >>> 0;
    h = ((h >>> 8) ^ C64.hi[t]) >>> 0;
  }
  const o = new Uint8Array(8), v = new DataView(o.buffer);
  v.setUint32(0, ~l >>> 0, true); v.setUint32(4, ~h >>> 0, true);
  return o;
}

/** xxHash32 (LZ4 frames). */
export function xxh32(d: Uint8Array, seed = 0) {
  const P1 = 2654435761, P2 = 2246822519, P3 = 3266489917, P4 = 668265263, P5 = 374761393;
  const r32 = (i: number) => d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24);
  const rotl = (x: number, r: number) => (x << r) | (x >>> (32 - r));
  const round = (a: number, v: number) => Math.imul(rotl((a + Math.imul(v, P2)) | 0, 13), P1);
  const n = d.length;
  let i = 0, h: number;
  if (n >= 16) {
    let v1 = (seed + P1 + P2) | 0, v2 = (seed + P2) | 0, v3 = seed | 0, v4 = (seed - P1) | 0;
    for (; i <= n - 16; i += 16) { v1 = round(v1, r32(i)); v2 = round(v2, r32(i + 4)); v3 = round(v3, r32(i + 8)); v4 = round(v4, r32(i + 12)); }
    h = (rotl(v1, 1) + rotl(v2, 7) + rotl(v3, 12) + rotl(v4, 18)) | 0;
  } else h = (seed + P5) | 0;
  h = (h + n) | 0;
  for (; i <= n - 4; i += 4) h = Math.imul(rotl((h + Math.imul(r32(i), P3)) | 0, 17), P4);
  for (; i < n; i++) h = Math.imul(rotl((h + Math.imul(d[i], P5)) | 0, 11), P1);
  h ^= h >>> 15; h = Math.imul(h, P2); h ^= h >>> 13; h = Math.imul(h, P3); h ^= h >>> 16;
  return h >>> 0;
}

/** Huffman code lengths no longer than maxLen (frequencies are flattened until they fit). */
export function huffLengths(freq: ArrayLike<number>, maxLen: number): Uint8Array {
  const n = freq.length, len = new Uint8Array(n);
  let f = Array.from(freq);
  for (;;) {
    const leaves = f.map((w, i) => [w, i]).filter(([w]) => w > 0).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (leaves.length === 0) return len;
    if (leaves.length === 1) { len[leaves[0][1]] = 1; return len; }
    const m = leaves.length, w = leaves.map((x) => x[0]), parent = new Int32Array(2 * m - 1);
    let li = 0, qi = m;
    const pick = () => (li < m && (qi >= w.length || w[li] <= w[qi]) ? li++ : qi++);
    while (w.length < 2 * m - 1) { const a = pick(), b = pick(); parent[a] = parent[b] = w.length; w.push(w[a] + w[b]); }
    const depth = new Int32Array(2 * m - 1);
    let max = 0;
    for (let k = 2 * m - 3; k >= 0; k--) { depth[k] = depth[parent[k]] + 1; if (k < m) max = Math.max(max, depth[k]); }
    if (max <= maxLen) { for (let k = 0; k < m; k++) len[leaves[k][1]] = depth[k]; return len; }
    f = f.map((x) => (x ? (x >> 1) + 1 : 0));
  }
}

/** Canonical codes (by length, then symbol) for a set of lengths. */
export function canonCodes(len: ArrayLike<number>): Uint32Array {
  const max = Math.max(0, ...Array.from(len)), count = new Uint32Array(max + 2), next = new Uint32Array(max + 2), code = new Uint32Array(len.length);
  for (let i = 0; i < len.length; i++) count[len[i]]++;
  count[0] = 0;
  for (let b = 1, c = 0; b <= max; b++) { c = (c + count[b - 1]) << 1; next[b] = c; }
  for (let i = 0; i < len.length; i++) if (len[i]) code[i] = next[len[i]]++;
  return code;
}

/** Canonical Huffman decoder over code lengths (puff-style; codes arrive most significant bit first). */
export class Huff {
  cnt: Uint16Array;
  sym: Uint16Array;
  only = -1;
  constructor(len: ArrayLike<number>) {
    let max = 0, used = 0, last = 0;
    for (let i = 0; i < len.length; i++) if (len[i]) { max = Math.max(max, len[i]); used++; last = i; }
    if (used === 1) this.only = last;
    this.cnt = new Uint16Array(max + 1);
    for (let i = 0; i < len.length; i++) this.cnt[len[i]]++;
    this.cnt[0] = 0;
    const offs = new Uint16Array(max + 2);
    for (let b = 1; b <= max; b++) offs[b + 1] = offs[b] + this.cnt[b];
    this.sym = new Uint16Array(used);
    for (let i = 0; i < len.length; i++) if (len[i]) this.sym[offs[len[i]]++] = i;
  }
  /** `bit` returns the next bit of the stream. */
  read(bit: () => number): number {
    if (this.only >= 0) return this.only;
    let code = 0, first = 0, index = 0;
    for (let l = 1; l < this.cnt.length; l++) {
      code |= bit();
      const c = this.cnt[l];
      if (code - c < first) return this.sym[index + code - first];
      index += c; first += c; first <<= 1; code <<= 1;
    }
    throw new Error("Corrupt data: bad Huffman code");
  }
}

export const highbit = (v: number) => 31 - Math.clz32(v);
