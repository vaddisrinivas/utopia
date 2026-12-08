import { hex, str, tool, unhex, utf8, type Field, type Inputs, type Tool } from "./kit";
import { bin, binIn, concat, decode, encode, FORMATS, out, outIn, withDefaults } from "./chef-a-f-lib";

// Byte arithmetic, checksums, statistics, binary serialisation formats and number/text encodings.

const DELIMS: Record<string, string> = { Space: " ", Comma: ",", "Semi-colon": ";", Colon: ":", "Line feed": "\n", CRLF: "\r\n", None: "" };
const delimIn = (value = "Space", options = Object.keys(DELIMS)): Field => ({ name: "delimiter", kind: "choice", options, value });
const split = (s: string, d?: string) => (d && d !== "Auto" ? s.split(DELIMS[d] ?? d) : s.split(/[\s,;:]+/)).map((x) => x.trim()).filter(Boolean);
const textIn: Field = { name: "input", kind: "long" };
const hexOut = (n: number | bigint, w: number) => n.toString(16).padStart(w, "0");

// ---- checksums
const crcPresets: Record<string, [number, string, string, boolean, boolean, string]> = {
  "CRC-32": [32, "04C11DB7", "FFFFFFFF", true, true, "FFFFFFFF"], "CRC-32C": [32, "1EDC6F41", "FFFFFFFF", true, true, "FFFFFFFF"], "CRC-32/BZIP2": [32, "04C11DB7", "FFFFFFFF", false, false, "FFFFFFFF"],
  "CRC-32/MPEG-2": [32, "04C11DB7", "FFFFFFFF", false, false, "0"], "CRC-32/CKSUM": [32, "04C11DB7", "0", false, false, "FFFFFFFF"], "CRC-32/JAMCRC": [32, "04C11DB7", "FFFFFFFF", true, true, "0"],
  "CRC-16/ARC": [16, "8005", "0", true, true, "0"], "CRC-16/MODBUS": [16, "8005", "FFFF", true, true, "0"], "CRC-16/USB": [16, "8005", "FFFF", true, true, "FFFF"],
  "CRC-16/CCITT-FALSE": [16, "1021", "FFFF", false, false, "0"], "CRC-16/XMODEM": [16, "1021", "0", false, false, "0"], "CRC-16/KERMIT": [16, "1021", "0", true, true, "0"],
  "CRC-16/X-25": [16, "1021", "FFFF", true, true, "FFFF"], "CRC-16/GENIBUS": [16, "1021", "FFFF", false, false, "FFFF"], "CRC-16/DNP": [16, "3D65", "0", true, true, "FFFF"],
  "CRC-8": [8, "07", "0", false, false, "0"], "CRC-8/MAXIM-DOW": [8, "31", "0", true, true, "0"], "CRC-8/AUTOSAR": [8, "2F", "FF", false, false, "FF"],
  "CRC-24/OPENPGP": [24, "864CFB", "B704CE", false, false, "0"], "CRC-64/ECMA-182": [64, "42F0E1EBA9EA3693", "0", false, false, "0"],
  "CRC-64/XZ": [64, "42F0E1EBA9EA3693", "FFFFFFFFFFFFFFFF", true, true, "FFFFFFFFFFFFFFFF"], "CRC-64/GO-ISO": [64, "1B", "FFFFFFFFFFFFFFFF", true, true, "FFFFFFFFFFFFFFFF"],
};
/** Bit-at-a-time CRC over any width (BigInt keeps it simple for 64-bit). */
function crc(data: Uint8Array, width: number, poly: bigint, init: bigint, refin: boolean, refout: boolean, xorout: bigint) {
  const W = BigInt(width), top = 1n << (W - 1n), mask = (1n << W) - 1n;
  const reflect = (v: bigint, n: number) => { let r = 0n; for (let k = 0; k < n; k++) (r = (r << 1n) | (v & 1n)), (v >>= 1n); return r; };
  let c = init;
  for (const byte of data) {
    const b = BigInt(refin ? Number(reflect(BigInt(byte), 8)) : byte);
    for (let k = 7; k >= 0; k--) {
      const bit = ((b >> BigInt(k)) & 1n) === 1n, hi = (c & top) !== 0n;
      c = (c << 1n) & mask;
      if (hi !== bit) c ^= poly;
    }
  }
  if (refout) c = reflect(c, width);
  return hexOut((c ^ xorout) & mask, Math.ceil(width / 4));
}
const fletcher = (data: Uint8Array, word: number) => {
  // Wikipedia definitions: 8 = bytes mod 15 (4-bit sums), 16 = bytes mod 255, 32/64 = little-endian 16/32-bit words.
  const m = word === 0 ? 15 : word === 1 ? 255 : word === 2 ? 65535 : 4294967295, step = Math.max(1, word === 3 ? 4 : word === 2 ? 2 : 1);
  let a = 0, b = 0;
  for (let i = 0; i < data.length; i += step) {
    let v = 0;
    for (let k = step - 1; k >= 0; k--) v = v * 256 + (data[i + k] ?? 0);
    a = (a + v) % m; b = (b + a) % m;
  }
  const bits = [4, 8, 16, 32][word];
  return hexOut((BigInt(b) << BigInt(bits)) | BigInt(a), bits / 2);
};

// ---- statistics
const counts = (b: Uint8Array) => { const c = new Array(256).fill(0); for (const x of b) c[x]++; return c; };
const entropy = (b: Uint8Array) => (b.length ? -counts(b).reduce((s, n) => (n ? s + (n / b.length) * Math.log2(n / b.length) : s), 0) : 0);

// ---- AMF0 / AMF3
class W { b: number[] = []; u8(...v: number[]) { this.b.push(...v); } u16(n: number) { this.u8(n >> 8, n & 255); } u32(n: number) { this.u16(n >>> 16); this.u16(n & 0xffff); } f64(n: number) { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, n); this.u8(...new Uint8Array(d.buffer)); } raw(a: Uint8Array) { for (const x of a) this.b.push(x); } }
class R {
  p = 0; v: DataView;
  constructor(public b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.length); }
  need(n: number) { if (this.p + n > this.b.length) throw new Error("Unexpected end of data"); const p = this.p; this.p += n; return p; }
  u8() { return this.b[this.need(1)]; } u16() { return this.v.getUint16(this.need(2)); } u32() { return this.v.getUint32(this.need(4)); }
  i32() { return this.v.getInt32(this.need(4)); } f32() { return this.v.getFloat32(this.need(4)); } f64() { return this.v.getFloat64(this.need(8)); }
  bytes(n: number) { const p = this.need(n); return this.b.slice(p, p + n); } str(n: number) { return str(this.bytes(n)); }
  get done() { return this.p >= this.b.length; }
}
type J = null | boolean | number | string | J[] | { [k: string]: J };
function amf0Enc(w: W, v: J) {
  if (v === null) w.u8(5);
  else if (typeof v === "number") (w.u8(0), w.f64(v));
  else if (typeof v === "boolean") w.u8(1, v ? 1 : 0);
  else if (typeof v === "string") { const s = utf8(v); if (s.length > 0xffff) (w.u8(0x0c), w.u32(s.length)); else (w.u8(2), w.u16(s.length)); w.raw(s); }
  else if (Array.isArray(v)) { w.u8(0x0a); w.u32(v.length); v.forEach((x) => amf0Enc(w, x)); }
  else { w.u8(3); for (const [k, x] of Object.entries(v)) { const s = utf8(k); w.u16(s.length); w.raw(s); amf0Enc(w, x); } w.u8(0, 0, 9); }
}
function amf0Dec(r: R): J {
  const t = r.u8(), obj = () => { const o: Record<string, J> = {}; for (;;) { const k = r.str(r.u16()); if (!k && r.b[r.p] === 9) { r.p++; return o; } o[k] = amf0Dec(r); } };
  switch (t) {
    case 0: return r.f64();
    case 1: return r.u8() !== 0;
    case 2: return r.str(r.u16());
    case 3: return obj();
    case 5: case 6: return null;
    case 8: r.u32(); return obj();
    case 0x0a: return Array.from({ length: r.u32() }, () => amf0Dec(r));
    case 0x0b: { const ms = r.f64(); r.u16(); return new Date(ms).toISOString(); }
    case 0x0c: return r.str(r.u32());
    case 0x10: { r.str(r.u16()); return obj(); }
    default: throw new Error(`Unsupported AMF0 type 0x${t.toString(16)} at byte ${r.p - 1}`);
  }
}
const u29 = (w: W, n: number) => {
  n &= 0x1fffffff;
  if (n < 0x80) w.u8(n);
  else if (n < 0x4000) w.u8((n >> 7) | 128, n & 127);
  else if (n < 0x200000) w.u8((n >> 14) | 128, ((n >> 7) & 127) | 128, n & 127);
  else w.u8((n >> 22) | 128, ((n >> 15) & 127) | 128, ((n >> 8) & 127) | 128, n & 255);
};
const amf3Str = (w: W, s: string) => { const b = utf8(s); u29(w, (b.length << 1) | 1); w.raw(b); };
function amf3Enc(w: W, v: J) {
  if (v === null) w.u8(1);
  else if (typeof v === "boolean") w.u8(v ? 3 : 2);
  else if (typeof v === "number") { if (Number.isInteger(v) && v >= -(2 ** 28) && v < 2 ** 28) (w.u8(4), u29(w, v)); else (w.u8(5), w.f64(v)); }
  else if (typeof v === "string") (w.u8(6), amf3Str(w, v));
  else if (Array.isArray(v)) { w.u8(9); u29(w, (v.length << 1) | 1); w.u8(1); v.forEach((x) => amf3Enc(w, x)); }
  else { w.u8(0x0a, 0x0b, 1); for (const [k, x] of Object.entries(v)) (amf3Str(w, k), amf3Enc(w, x)); w.u8(1); }
}
function amf3Dec(r: R, refs = { s: [] as string[], o: [] as J[], t: [] as { dyn: boolean; keys: string[] }[] }): J {
  const U = () => { let n = 0; for (let k = 0; k < 4; k++) { const b = r.u8(); if (k === 3) return (n << 8) | b; n = (n << 7) | (b & 127); if (!(b & 128)) return n; } return n; };
  const S = () => { const h = U(); if (!(h & 1)) return refs.s[h >> 1]; const s = r.str(h >> 1); if (s) refs.s.push(s); return s; };
  const t = r.u8();
  switch (t) {
    case 0: case 1: return null;
    case 2: return false;
    case 3: return true;
    case 4: { const n = U(); return n & 0x10000000 ? n - 0x20000000 : n; }
    case 5: return r.f64();
    case 6: case 7: case 0x0b: return S();
    case 8: { const h = U(); if (!(h & 1)) return refs.o[h >> 1]; const d = new Date(r.f64()).toISOString(); refs.o.push(d); return d; }
    case 9: {
      const h = U(); if (!(h & 1)) return refs.o[h >> 1];
      const assoc: Record<string, J> = {}, arr: J[] = [];
      refs.o.push(arr);
      for (let k = S(); k; k = S()) assoc[k] = amf3Dec(r, refs);
      for (let n = h >> 1; n > 0; n--) arr.push(amf3Dec(r, refs));
      return Object.keys(assoc).length ? Object.assign(assoc, Object.fromEntries(arr.map((x, i) => [i, x]))) : arr;
    }
    case 0x0a: {
      const h = U(); if (!(h & 1)) return refs.o[h >> 1];
      let tr: { dyn: boolean; keys: string[] };
      if (!(h & 2)) tr = refs.t[h >> 2];
      else { if (h & 4) throw new Error("Externalizable AMF3 objects are not supported"); S(); tr = { dyn: !!(h & 8), keys: [] }; for (let n = h >> 4; n > 0; n--) tr.keys.push(S()); refs.t.push(tr); }
      const o: Record<string, J> = {};
      refs.o.push(o);
      for (const k of tr.keys) o[k] = amf3Dec(r, refs);
      if (tr.dyn) for (let k = S(); k; k = S()) o[k] = amf3Dec(r, refs);
      return o;
    }
    case 0x0c: { const h = U(); if (!(h & 1)) return refs.o[h >> 1]; return hex(r.bytes(h >> 1)); }
    default: throw new Error(`Unsupported AMF3 type 0x${t.toString(16)} at byte ${r.p - 1}`);
  }
}

// ---- BSON
function bsonEnc(doc: Record<string, J> | J[]): Uint8Array {
  const parts: Uint8Array[] = [], cs = (s: string) => concat(utf8(s), Uint8Array.of(0));
  const le = (n: number, size: 4 | 8, f = false) => { const d = new DataView(new ArrayBuffer(size)); if (f) d.setFloat64(0, n, true); else if (size === 8) d.setBigInt64(0, BigInt(n), true); else d.setInt32(0, n, true); return new Uint8Array(d.buffer); };
  for (const [k, v] of Object.entries(doc)) {
    const key = cs(k);
    if (v === null) parts.push(Uint8Array.of(0x0a), key);
    else if (typeof v === "boolean") parts.push(Uint8Array.of(8), key, Uint8Array.of(v ? 1 : 0));
    else if (typeof v === "number") {
      if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) parts.push(Uint8Array.of(0x10), key, le(v, 4));
      else if (Number.isSafeInteger(v)) parts.push(Uint8Array.of(0x12), key, le(v, 8));
      else parts.push(Uint8Array.of(1), key, le(v, 8, true));
    } else if (typeof v === "string") { const s = cs(v); parts.push(Uint8Array.of(2), key, le(s.length, 4), s); }
    else parts.push(Uint8Array.of(Array.isArray(v) ? 4 : 3), key, bsonEnc(v));
  }
  const body = concat(...parts), len = body.length + 5, o = new Uint8Array(len);
  new DataView(o.buffer).setInt32(0, len, true);
  o.set(body, 4);
  return o;
}
function bsonDec(b: Uint8Array, p = 0, array = false): J {
  const d = new DataView(b.buffer, b.byteOffset, b.length), end = p + d.getInt32(p, true), o: Record<string, J> = {};
  if (end > b.length || end < 5) throw new Error("Bad BSON document length");
  const cstr = () => { const z = b.indexOf(0, p); const s = str(b.subarray(p, z)); p = z + 1; return s; };
  for (p += 4; p < end - 1; ) {
    const t = b[p++], k = cstr();
    switch (t) {
      case 1: o[k] = d.getFloat64(p, true); p += 8; break;
      case 2: case 0x0d: case 0x0e: { const n = d.getInt32(p, true); o[k] = str(b.subarray(p + 4, p + 3 + n)); p += 4 + n; break; }
      case 3: case 4: o[k] = bsonDec(b, p, t === 4); p += d.getInt32(p, true); break;
      case 5: { const n = d.getInt32(p, true); o[k] = { $binary: hex(b.subarray(p + 5, p + 5 + n)), subtype: b[p + 4] }; p += 5 + n; break; }
      case 6: case 0x7f: case 0xff: o[k] = t === 6 ? null : { [t === 0x7f ? "$maxKey" : "$minKey"]: 1 }; break;
      case 7: o[k] = { $oid: hex(b.subarray(p, p + 12)) }; p += 12; break;
      case 8: o[k] = b[p++] !== 0; break;
      case 9: o[k] = { $date: new Date(Number(d.getBigInt64(p, true))).toISOString() }; p += 8; break;
      case 0x0a: o[k] = null; break;
      case 0x0b: { const pat = cstr(); o[k] = { $regex: pat, $options: cstr() }; break; }
      case 0x10: o[k] = d.getInt32(p, true); p += 4; break;
      case 0x11: o[k] = { $timestamp: { t: d.getUint32(p + 4, true), i: d.getUint32(p, true) } }; p += 8; break;
      case 0x12: { const n = d.getBigInt64(p, true); o[k] = Number.isSafeInteger(Number(n)) ? Number(n) : n.toString(); p += 8; break; }
      case 0x13: o[k] = { $numberDecimal128: hex(b.subarray(p, p + 16)) }; p += 16; break;
      default: throw new Error(`Unsupported BSON type 0x${t.toString(16)}`);
    }
  }
  return array ? Object.values(o) : o;
}

// ---- CBOR (RFC 8949)
function cborEnc(v: J): Uint8Array {
  const head = (major: number, n: number | bigint) => {
    const m = major << 5, x = BigInt(n);
    if (x < 24n) return Uint8Array.of(m | Number(x));
    const [ai, size] = x < 256n ? [24, 1] : x < 65536n ? [25, 2] : x < 4294967296n ? [26, 4] : [27, 8];
    const o = new Uint8Array(1 + size); o[0] = m | ai;
    for (let k = 0; k < size; k++) o[size - k] = Number((x >> BigInt(8 * k)) & 255n);
    return o;
  };
  if (v === null) return Uint8Array.of(0xf6);
  if (v === true || v === false) return Uint8Array.of(v ? 0xf5 : 0xf4);
  if (typeof v === "number") {
    if (Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER && !Object.is(v, -0)) return v >= 0 ? head(0, v) : head(1, -1 - v);
    const d = new DataView(new ArrayBuffer(8));
    const half = toHalf(v);
    if (half !== undefined) { d.setUint16(0, half); return Uint8Array.of(0xf9, d.getUint8(0), d.getUint8(1)); }
    if (Math.fround(v) === v || Number.isNaN(v)) { d.setFloat32(0, v); return concat(Uint8Array.of(0xfa), new Uint8Array(d.buffer, 0, 4)); }
    d.setFloat64(0, v); return concat(Uint8Array.of(0xfb), new Uint8Array(d.buffer));
  }
  if (typeof v === "string") { const s = utf8(v); return concat(head(3, s.length), s); }
  if (Array.isArray(v)) return concat(head(4, v.length), ...v.map(cborEnc));
  const e = Object.entries(v);
  return concat(head(5, e.length), ...e.flatMap(([k, x]) => [cborEnc(k), cborEnc(x)]));
}
/** The exact 16-bit float for v, if there is one. */
function toHalf(v: number) {
  if (Number.isNaN(v)) return 0x7e00;
  if (!Number.isFinite(v)) return v > 0 ? 0x7c00 : 0xfc00;
  const s = v < 0 || Object.is(v, -0) ? 0x8000 : 0, a = Math.abs(v);
  if (a === 0) return s;
  let e = Math.floor(Math.log2(a));
  if (2 ** e > a) e--;
  if (e < -14) { const m = a / 2 ** -24; return Number.isInteger(m) && m < 1024 ? s | m : undefined; }
  const m = (a / 2 ** e - 1) * 1024;
  return e <= 15 && Number.isInteger(m) ? s | ((e + 15) << 10) | m : undefined;
}
function cborDec(r: R): J {
  const ib = r.u8(), major = ib >> 5, ai = ib & 31;
  const arg = (): number => {
    if (ai < 24) return ai;
    if (ai === 24) return r.u8();
    if (ai === 25) return r.u16();
    if (ai === 26) return r.u32();
    if (ai === 27) { const hi = r.u32(), lo = r.u32(), n = hi * 2 ** 32 + lo; if (!Number.isSafeInteger(n)) throw new Error("Integer too large"); return n; }
    if (ai === 31) return -1;
    throw new Error(`Reserved additional info ${ai}`);
  };
  const BREAK = 0xff;
  const chunks = (m: number): Uint8Array => { const parts: Uint8Array[] = []; while (r.b[r.p] !== BREAK) { const h = r.u8(); if (h >> 5 !== m) throw new Error("Bad indefinite string chunk"); r.p--; const x = cborRaw(r); parts.push(x); } r.p++; return concat(...parts); };
  const cborRaw = (rr: R) => { const h = rr.u8(), a = h & 31; const n = a < 24 ? a : a === 24 ? rr.u8() : a === 25 ? rr.u16() : rr.u32(); return rr.bytes(n); };
  switch (major) {
    case 0: return arg();
    case 1: return -1 - arg();
    case 2: { const n = arg(); return `h'${hex(n < 0 ? chunks(2) : r.bytes(n))}'`; }
    case 3: { const n = arg(); return str(n < 0 ? chunks(3) : r.bytes(n)); }
    case 4: { const n = arg(), a: J[] = []; if (n < 0) { while (r.b[r.p] !== BREAK) a.push(cborDec(r)); r.p++; } else for (let k = 0; k < n; k++) a.push(cborDec(r)); return a; }
    case 5: {
      const n = arg(), o: Record<string, J> = {}, one = () => { const k = cborDec(r); o[typeof k === "string" ? k : JSON.stringify(k)] = cborDec(r); };
      if (n < 0) { while (r.b[r.p] !== BREAK) one(); r.p++; } else for (let k = 0; k < n; k++) one();
      return o;
    }
    case 6: { const tag = arg(), v = cborDec(r); if ((tag === 2 || tag === 3) && typeof v === "string") { const big = BigInt("0x" + (v.slice(2, -1) || "0")); return (tag === 2 ? big : -1n - big).toString(); } return { tag, value: v }; }
    default:
      if (ai === 20) return false;
      if (ai === 21) return true;
      if (ai === 22 || ai === 23) return null;
      if (ai === 25) { const h = r.u16(), e = (h >> 10) & 31, m = h & 1023, s = h & 0x8000 ? -1 : 1; return s * (e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15)); }
      if (ai === 26) return r.f32();
      if (ai === 27) return r.f64();
      if (ai < 24) return `simple(${ai})`;
      if (ai === 24) return `simple(${r.u8()})`;
      throw new Error("Unexpected break");
  }
}

// ---- MessagePack decoding
function mpDec(r: R): J {
  const t = r.u8(), arr = (n: number) => Array.from({ length: n }, () => mpDec(r)), map = (n: number) => { const o: Record<string, J> = {}; for (let k = 0; k < n; k++) { const key = mpDec(r); o[typeof key === "string" ? key : JSON.stringify(key)] = mpDec(r); } return o; };
  const big = (signed: boolean) => { const v = signed ? r.v.getBigInt64(r.need(8)) : r.v.getBigUint64(r.need(8)); return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString(); };
  const ext = (n: number) => { const type = r.v.getInt8(r.need(1)), data = r.bytes(n); if (type === -1 && (n === 4 || n === 8 || n === 12)) { const d = new DataView(data.buffer); const s = n === 4 ? d.getUint32(0) : n === 8 ? d.getUint32(4) + (d.getUint32(0) & 3) * 2 ** 32 : Number(d.getBigInt64(4)); return new Date(s * 1000).toISOString(); } return { ext: type, data: hex(data) }; };
  if (t < 0x80) return t;
  if (t < 0x90) return map(t & 15);
  if (t < 0xa0) return arr(t & 15);
  if (t < 0xc0) return r.str(t & 31);
  if (t >= 0xe0) return t - 256;
  switch (t) {
    case 0xc0: return null;
    case 0xc2: return false;
    case 0xc3: return true;
    case 0xc4: return hex(r.bytes(r.u8()));
    case 0xc5: return hex(r.bytes(r.u16()));
    case 0xc6: return hex(r.bytes(r.u32()));
    case 0xc7: return ext(r.u8());
    case 0xc8: return ext(r.u16());
    case 0xc9: return ext(r.u32());
    case 0xca: return r.f32();
    case 0xcb: return r.f64();
    case 0xcc: return r.u8();
    case 0xcd: return r.u16();
    case 0xce: return r.u32();
    case 0xcf: return big(false);
    case 0xd0: return r.v.getInt8(r.need(1));
    case 0xd1: return r.v.getInt16(r.need(2));
    case 0xd2: return r.i32();
    case 0xd3: return big(true);
    case 0xd4: case 0xd5: case 0xd6: case 0xd7: case 0xd8: return ext(1 << (t - 0xd4));
    case 0xd9: return r.str(r.u8());
    case 0xda: return r.str(r.u16());
    case 0xdb: return r.str(r.u32());
    case 0xdc: return arr(r.u16());
    case 0xdd: return arr(r.u32());
    case 0xde: return map(r.u16());
    case 0xdf: return map(r.u32());
    default: throw new Error(`Invalid MessagePack byte 0x${t.toString(16)}`);
  }
}

// ---- CSV
function csv(s: string, d: string, q = "\"") {
  const rows: string[][] = [];
  let row: string[] = [], f = "", inq = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inq) { if (c === q && s[i + 1] === q) (f += q), i++; else if (c === q) inq = false; else f += c; }
    else if (c === q && !f) inq = true;
    else if (s.startsWith(d, i)) (row.push(f), (f = ""), (i += d.length - 1));
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) (row.push(f), rows.push(row));
  return rows;
}

// ---- base encodings
const bigOf = (digits: number[], base: number) => digits.reduce((n, x) => n * BigInt(base) + BigInt(x), 0n);
const bigBytes = (n: bigint) => { const o: number[] = []; for (; n > 0n; n >>= 8n) o.unshift(Number(n & 255n)); return o; };
function fromAlphabet(s: string, alpha: string, keepZeros: boolean) {
  const t = s.replace(/\s/g, ""), digits = [...t].map((c) => { const v = alpha.indexOf(c); if (v < 0) throw new Error(`"${c}" is not in the alphabet`); return v; });
  const zeros = keepZeros ? digits.findIndex((x) => x !== 0) : 0;
  return Uint8Array.from([...new Array(zeros < 0 ? digits.length : zeros).fill(0), ...bigBytes(bigOf(digits, alpha.length))]);
}
const B58: Record<string, string> = { Bitcoin: "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz", Ripple: "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz" };
const B45 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
function fromBase45(s: string) {
  const v = [...s.trim()].map((c) => { const x = B45.indexOf(c); if (x < 0) throw new Error(`"${c}" is not Base45`); return x; }), o: number[] = [];
  for (let i = 0; i < v.length; i += 3) {
    if (i + 1 >= v.length) throw new Error("Base45 length is wrong");
    const n = v[i] + v[i + 1] * 45 + (i + 2 < v.length ? v[i + 2] * 2025 : 0);
    if (i + 2 < v.length) { if (n > 0xffff) throw new Error("Invalid Base45 triplet"); o.push(n >> 8, n & 255); }
    else { if (n > 255) throw new Error("Invalid Base45 pair"); o.push(n); }
  }
  return Uint8Array.from(o);
}
const B85: Record<string, string> = {
  "Standard (Ascii85)": Array.from({ length: 85 }, (_, i) => String.fromCharCode(33 + i)).join(""),
  Z85: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#",
  "IPv6 (RFC 1924)": "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~",
};
function fromBase85(s: string, alphabet: string) {
  const alpha = B85[alphabet] ?? B85["Standard (Ascii85)"], std = alpha === B85["Standard (Ascii85)"];
  let t = s.replace(/\s/g, "");
  if (std) t = t.replace(/^<~/, "").replace(/~>$/, "").replace(/z/g, "!!!!!");
  const o: number[] = [];
  for (let i = 0; i < t.length; i += 5) {
    const g = t.slice(i, i + 5), n = g.length, v = [...g.padEnd(5, alpha[84])].reduce((a, c) => { const x = alpha.indexOf(c); if (x < 0) throw new Error(`"${c}" is not in the Base85 alphabet`); return a * 85 + x; }, 0);
    if (n === 1 || v > 0xffffffff) throw new Error("Invalid Base85 group");
    o.push(...[v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].slice(0, n - 1));
  }
  return Uint8Array.from(o);
}
function fromBase92(s: string) {
  const t = s.trim();
  if (t === "~") return new Uint8Array();
  const val = (c: string) => { const n = c.charCodeAt(0); if (c === "!") return 0; if (n >= 35 && n <= 95) return n - 34; if (n >= 97 && n <= 125) return n - 97 + 62; throw new Error(`"${c}" is not Base92`); };
  let bits = "";
  for (let i = 0; i + 1 < t.length; i += 2) bits += (val(t[i]) * 91 + val(t[i + 1])).toString(2).padStart(13, "0");
  if (t.length % 2) bits += val(t[t.length - 1]).toString(2).padStart(6, "0");
  return Uint8Array.from(bits.match(/.{8}/g) ?? [], (b) => parseInt(b, 2));
}

// ---- BCD
const BCD: Record<string, number[]> = {
  "8421": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], "7421": [0, 1, 2, 3, 4, 5, 6, 8, 9, 10], "Aiken/2421": [0, 1, 2, 3, 4, 11, 12, 13, 14, 15],
  "4221": [0, 1, 2, 3, 8, 7, 12, 13, 14, 15], "Excess-3": [3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
};

// ---- Bech32 / Bech32m
const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function bech32Decode(s: string) {
  const t = s.trim();
  if (t !== t.toLowerCase() && t !== t.toUpperCase()) throw new Error("Bech32 strings must not mix upper and lower case");
  const l = t.toLowerCase(), at = l.lastIndexOf("1");
  if (at < 1 || at + 7 > l.length) throw new Error("No valid separator / too short");
  const hrp = l.slice(0, at), data = [...l.slice(at + 1)].map((c) => { const v = BECH.indexOf(c); if (v < 0) throw new Error(`"${c}" is not a Bech32 character`); return v; });
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31), ...data]) { const b = chk >>> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let k = 0; k < 5; k++) if ((b >> k) & 1) chk ^= G[k]; }
  const enc = chk === 1 ? "Bech32" : chk === 0x2bc830a3 ? "Bech32m" : undefined;
  if (!enc) throw new Error("Invalid checksum");
  return { hrp, enc, words: data.slice(0, -6) };
}
const regroup = (w: number[], from: number, to: number) => { let acc = 0, bits = 0; const o: number[] = []; for (const v of w) { acc = (acc << from) | v; bits += from; while (bits >= to) { bits -= to; o.push((acc >> bits) & ((1 << to) - 1)); } acc &= (1 << bits) - 1; } return o; };

// ---- IP and MAC formats
function ipToInt(s: string, f: string) {
  const t = s.trim();
  if (f === "Dotted Decimal") { const p = t.split("."); if (p.length !== 4 || p.some((x) => !/^\d+$/.test(x) || +x > 255)) throw new Error(`"${t}" is not a dotted-decimal IPv4 address`); return p.reduce((n, x) => n * 256 + +x, 0); }
  const n = f === "Decimal" ? Number(t) : f === "Hex" ? parseInt(t.replace(/^0x/i, "").replace(/[.:]/g, ""), 16) : parseInt(t.replace(/^0o?/i, ""), 8);
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new Error(`"${t}" is not a valid ${f} IPv4 address`);
  return n;
}
const intToIp = (n: number, f: string) => (f === "Dotted Decimal" ? [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".") : f === "Decimal" ? String(n) : f === "Hex" ? n.toString(16).padStart(8, "0") : "0" + n.toString(8));

// ---- UUIDs
function uuidInfo(s: string) {
  const h = s.trim().replace(/^urn:uuid:/i, "").replace(/[{}-]/g, "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(h)) throw new Error("Not a UUID");
  const v = parseInt(h[12], 16), vb = parseInt(h[16], 16), variant = vb < 8 ? "NCS (reserved)" : vb < 12 ? "RFC 9562 (RFC 4122)" : vb < 14 ? "Microsoft (reserved)" : "Future (reserved)";
  const info: Record<string, unknown> = { uuid: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`, version: v, variant };
  const desc: Record<number, string> = { 1: "time-based (Gregorian, MAC node)", 2: "DCE security", 3: "name-based (MD5)", 4: "random", 5: "name-based (SHA-1)", 6: "reordered time-based", 7: "Unix-time-based", 8: "custom" };
  info.description = h === "0".repeat(32) ? "nil UUID" : h === "f".repeat(32) ? "max UUID" : desc[v] ?? "unknown version";
  const greg = (t: bigint) => new Date(Number((t - 122192928000000000n) / 10000n)).toISOString();
  if (v === 1 || v === 6) {
    const t = v === 1 ? BigInt("0x" + h.slice(13, 16) + h.slice(8, 12) + h.slice(0, 8)) : BigInt("0x" + h.slice(0, 12) + h.slice(13, 16));
    Object.assign(info, { timestamp: greg(t), clockSequence: parseInt(h.slice(16, 20), 16) & 0x3fff, node: h.slice(20).match(/../g)!.join(":") });
  }
  if (v === 7) info.timestamp = new Date(parseInt(h.slice(0, 12), 16)).toISOString();
  return info;
}

// ---- tools
const bytesTool = (id: string, name: string, summary: string, group: Tool["group"], extra: Field[], f: (b: Uint8Array, i: Inputs) => Uint8Array, outFmt: string, tests: Tool["tests"]): Tool =>
  tool({ id, name, summary, group, in: [...binIn(), ...extra, outIn(outFmt)], run: (i) => out(f(bin(i), i), i), tests });
const checksum = (id: string, name: string, summary: string, f: (b: Uint8Array) => string, tests: [string, string][]): Tool =>
  tool({ id, name, summary, group: "crypto", in: binIn(), run: (i) => f(bin(i)), tests: tests.map(([a, b]) => [{ input: a }, b]) });
const decoder = (id: string, name: string, summary: string, extra: Field[], f: (s: string, i: Inputs) => Uint8Array, outFmt: string, tests: Tool["tests"]): Tool =>
  tool({ id, name, summary, group: "encode", in: [textIn, ...extra, outIn(outFmt)], run: (i) => out(f(String(i.input ?? ""), i), i), tests });
const UNITS: Record<string, number> = { bits: 1 / 8, bytes: 1, kB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, PB: 1e15, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4, PiB: 1024 ** 5, kbit: 125, Mbit: 125e3, Gbit: 125e6, Kibit: 128, Mibit: 131072 };

export const tools: Tool[] = ([
  bytesTool("add", "ADD", "Add a repeating key to every byte (mod 256).", "crypto", [{ name: "key", value: "01" }, { name: "keyFormat", label: "Key format", kind: "choice", options: FORMATS, value: "Hex" }],
    (b, i) => { const k = decode(String(i.key ?? ""), i.keyFormat ?? "Hex"); return k.length ? b.map((x, n) => (x + k[n % k.length]) & 255) : b; }, "Hex",
    [[{ input: "abc", key: "01" }, "626364"], [{ input: "ff00", inputFormat: "Hex", key: "0102", output: "Hex" }, "0002"]]),
  tool({
    id: "divide", name: "Divide", group: "number", summary: "Divide a list of numbers in turn (non-numbers are skipped).", in: [textIn, delimIn("Space", ["Auto", ...Object.keys(DELIMS)])],
    run: (i) => { const n = split(String(i.input ?? ""), i.delimiter).map(Number).filter((x) => !Number.isNaN(x)); return n.length ? n.reduce((a, b) => a / b) : ""; },
    tests: [[{ input: "100 2 5" }, 10], [{ input: "1,x,4", delimiter: "Comma" }, 0.25]],
  }),
  checksum("adler32-checksum", "Adler-32 Checksum", "Adler-32 checksum (as used by zlib).", (b) => { let a = 1, s = 0; for (const x of b) (a = (a + x) % 65521), (s = (s + a) % 65521); return hexOut(((s << 16) | a) >>> 0, 8); }, [["Wikipedia", "11e60398"], ["", "00000001"]]),
  checksum("fletcher8-checksum", "Fletcher-8 Checksum", "Fletcher checksum with 4-bit sums (mod 15).", (b) => fletcher(b, 0), [["abcde", "50"], ["", "00"]]),
  checksum("fletcher16-checksum", "Fletcher-16 Checksum", "Fletcher checksum over bytes (mod 255).", (b) => fletcher(b, 1), [["abcde", "c8f0"], ["abcdefgh", "0627"]]),
  checksum("fletcher32-checksum", "Fletcher-32 Checksum", "Fletcher checksum over 16-bit little-endian words (mod 65535).", (b) => fletcher(b, 2), [["abcde", "f04fc729"], ["abcdef", "56502d2a"], ["abcdefgh", "ebe19591"]]),
  checksum("fletcher64-checksum", "Fletcher-64 Checksum", "Fletcher checksum over 32-bit little-endian words (mod 2³²−1).", (b) => fletcher(b, 3), [["abcde", "c8c6c527646362c6"], ["abcdef", "c8c72b276463c8c6"], ["abcdefgh", "312e2b28cccac8c6"]]),
  tool({
    id: "crcchecksum", name: "CRC Checksum", group: "crypto", summary: "Any CRC: common presets (CRC-8/16/24/32/64) or your own width, polynomial, init, reflection and XOR-out.",
    in: [...binIn(), { name: "algorithm", kind: "choice", options: [...Object.keys(crcPresets), "Custom"], value: "CRC-32" }, { name: "width", label: "Custom width (bits)", kind: "number", value: 32 },
      { name: "poly", label: "Custom polynomial (hex)", value: "04C11DB7" }, { name: "init", label: "Custom init (hex)", value: "FFFFFFFF" }, { name: "refin", label: "Custom reflect in", kind: "bool", value: true },
      { name: "refout", label: "Custom reflect out", kind: "bool", value: true }, { name: "xorout", label: "Custom XOR out (hex)", value: "FFFFFFFF" }],
    run: (i) => {
      const p = i.algorithm === "Custom" ? [Number(i.width), i.poly, i.init, !!i.refin, !!i.refout, i.xorout] as const : crcPresets[i.algorithm ?? "CRC-32"];
      if (!p) throw new Error("Unknown CRC");
      const h = (s: string) => BigInt("0x" + (String(s ?? "0").replace(/^0x/i, "") || "0"));
      return crc(bin(i), p[0], h(p[1]), h(p[2]), p[3], p[4], h(p[5]));
    },
    tests: [
      [{ input: "123456789" }, "cbf43926"],
      ...([["CRC-32C", "e3069283"], ["CRC-32/BZIP2", "fc891918"], ["CRC-32/MPEG-2", "0376e6e7"], ["CRC-32/CKSUM", "765e7680"], ["CRC-32/JAMCRC", "340bc6d9"], ["CRC-16/ARC", "bb3d"], ["CRC-16/MODBUS", "4b37"],
        ["CRC-16/USB", "b4c8"], ["CRC-16/CCITT-FALSE", "29b1"], ["CRC-16/XMODEM", "31c3"], ["CRC-16/KERMIT", "2189"], ["CRC-16/X-25", "906e"], ["CRC-16/GENIBUS", "d64e"], ["CRC-16/DNP", "ea82"],
        ["CRC-8", "f4"], ["CRC-8/MAXIM-DOW", "a1"], ["CRC-8/AUTOSAR", "df"], ["CRC-24/OPENPGP", "21cf02"], ["CRC-64/ECMA-182", "6c40df5f0b497347"], ["CRC-64/XZ", "995dc9bbdf1939fa"], ["CRC-64/GO-ISO", "b90956c775a41001"]] as const)
        .map(([algorithm, v]) => [{ input: "123456789", algorithm }, v] as Tool["tests"][number]),
      [{ input: "123456789", algorithm: "Custom", width: 12, poly: "80F", init: "0", refin: false, refout: true, xorout: "0" }, "daf"],
    ],
  }),
  bytesTool("bit-shift-left", "Bit Shift Left", "Shift every byte left by a number of bits (bits fall off the end).", "data", [{ name: "amount", kind: "number", value: 1 }],
    (b, i) => b.map((x) => (x << Number(i.amount ?? 1)) & 255), "Hex", [[{ input: "81ff", inputFormat: "Hex", amount: 1 }, "02fe"], [{ input: "A", amount: 4 }, "10"]]),
  bytesTool("bit-shift-right", "Bit Shift Right", "Shift every byte right, logically (fill with 0) or arithmetically (keep the sign bit).", "data",
    [{ name: "amount", kind: "number", value: 1 }, { name: "type", kind: "choice", options: ["Logical shift", "Arithmetic shift"], value: "Logical shift" }],
    (b, i) => b.map((x) => (i.type === "Arithmetic shift" ? ((x << 24) >> (24 + Number(i.amount ?? 1))) & 255 : x >> Number(i.amount ?? 1))), "Hex",
    [[{ input: "81fe", inputFormat: "Hex", amount: 1 }, "407f"], [{ input: "81fe", inputFormat: "Hex", amount: 1, type: "Arithmetic shift" }, "c0ff"]]),
  bytesTool("drop-bytes", "Drop Bytes", "Remove a run of bytes at a given position (optionally on every line).", "data",
    [{ name: "start", kind: "number", value: 0 }, { name: "length", kind: "number", value: 5 }, { name: "eachLine", label: "Apply to each line", kind: "bool", value: false }],
    (b, i) => {
      const s = Number(i.start ?? 0), n = Number(i.length ?? 5), cut = (x: Uint8Array) => concat(x.slice(0, s), x.slice(s + n));
      if (!i.eachLine) return cut(b);
      const parts: Uint8Array[] = []; let p = 0;
      for (let k = 0; k <= b.length; k++) if (k === b.length || b[k] === 10) { parts.push(cut(b.slice(p, k))); if (k < b.length) parts.push(Uint8Array.of(10)); p = k + 1; }
      return concat(...parts);
    }, "UTF-8", [[{ input: "Hello World", start: 0, length: 6 }, "World"], [{ input: "abc\ndef", start: 1, length: 1, eachLine: true }, "ac\ndf"]]),
  bytesTool("drop-nth-bytes", "Drop Nth Bytes", "Remove every nth byte, starting from a given position.", "data",
    [{ name: "every", label: "Drop every", kind: "number", value: 4 }, { name: "start", label: "Starting at", kind: "number", value: 0 }],
    (b, i) => { const n = Math.max(1, Number(i.every ?? 4)), s = Number(i.start ?? 0); return b.filter((_, k) => k < s || (k - s) % n !== 0); }, "UTF-8",
    [[{ input: "abcdefgh", every: 2, start: 0 }, "bdfh"], [{ input: "abcdefgh", every: 3, start: 1 }, "acdfg"]]),
  tool({
    id: "chi-square", name: "Chi Square", group: "data", summary: "Chi-squared statistic of the byte distribution against uniform randomness.", in: binIn(),
    run: (i) => { const b = bin(i), e = b.length / 256; return b.length ? counts(b).reduce((s, n) => s + (n - e) ** 2 / e, 0) : 0; },
    tests: [[{ input: "aaaa" }, 1020], [{ input: Array.from({ length: 256 }, (_, k) => k.toString(16).padStart(2, "0")).join(""), inputFormat: "Hex" }, 0]],
  }),
  tool({
    id: "entropy", name: "Entropy", group: "data", summary: "Shannon entropy in bits per byte (0 = uniform, 8 = random-looking).", in: binIn(),
    run: (i) => { const b = bin(i), h = entropy(b); return `Shannon entropy: ${+h.toFixed(6)} bits/byte\nLength: ${b.length} bytes\nDistinct bytes: ${counts(b).filter(Boolean).length}`; },
    tests: [[{ input: "aabb" }, "Shannon entropy: 1 bits/byte\nLength: 4 bytes\nDistinct bytes: 2"], [{ input: "" }, "Shannon entropy: 0 bits/byte\nLength: 0 bytes\nDistinct bytes: 0"], [{ input: "abc" }, "Shannon entropy: 1.584963 bits/byte\nLength: 3 bytes\nDistinct bytes: 3"]],
  }),
  tool({
    id: "frequency-distribution", name: "Frequency Distribution", group: "data", summary: "How often each byte value occurs, with percentages.", in: [...binIn(), { name: "zeros", label: "Show 0%s", kind: "bool", value: false }],
    run: (i) => {
      const b = bin(i), c = counts(b), rows = c.map((n, k) => [n, k] as const).filter(([n]) => n || i.zeros);
      return [`Total data length: ${b.length}`, `Number of bytes represented: ${c.filter(Boolean).length}`, `Number of bytes not represented: ${c.filter((n) => !n).length}`, "", "Byte    Percentage  Count",
        ...rows.map(([n, k]) => `${k >= 32 && k < 127 ? `'${String.fromCharCode(k)}'` : `0x${hexOut(k, 2)}`}`.padEnd(8) + `${(b.length ? (n / b.length) * 100 : 0).toFixed(2)}%`.padEnd(12) + n)].join("\n");
    },
    tests: [[{ input: "aab" }, "Total data length: 3\nNumber of bytes represented: 2\nNumber of bytes not represented: 254\n\nByte    Percentage  Count\n'a'     66.67%      2\n'b'     33.33%      1"],
      [{ input: "0a", inputFormat: "Hex" }, (o) => String(o).endsWith("0x0a    100.00%     1")]],
  }),
  tool({
    id: "amfencode", name: "AMF Encode", group: "data", summary: "Encode JSON as Action Message Format (AMF0 or AMF3), as used by Flash/Flex remoting.",
    in: [{ name: "input", kind: "long", label: "JSON" }, { name: "format", kind: "choice", options: ["AMF3", "AMF0"], value: "AMF3" }, outIn("Hex")],
    run: (i) => { const w = new W(), v = JSON.parse(String(i.input ?? "null")); (i.format === "AMF0" ? amf0Enc : amf3Enc)(w, v); return out(Uint8Array.from(w.b), i); },
    tests: [[{ input: "{\"a\":1}" }, "0a0b010361040101"], [{ input: "{\"a\":1}", format: "AMF0" }, "03000161003ff0000000000000000009"], [{ input: "[\"hi\",-1,0.5,true,null]" }, "090b0106056869" + "04ffffffff" + "053fe0000000000000" + "0301"]],
  }),
  tool({
    id: "amfdecode", name: "AMF Decode", group: "data", summary: "Decode Action Message Format (AMF0 or AMF3) data into JSON.",
    in: [...binIn("input", "Hex"), { name: "format", kind: "choice", options: ["AMF3", "AMF0"], value: "AMF3" }],
    run: (i) => { const r = new R(bin(i)); return (i.format === "AMF0" ? amf0Dec : amf3Dec)(r) as never; },
    tests: [[{ input: "0a0b010361040101" }, { a: 1 }], [{ input: "03000161003ff0000000000000000009", format: "AMF0" }, { a: 1 }], [{ input: "090b010605686904ffffffff053fe00000000000000301" }, ["hi", -1, 0.5, true, null]], [{ input: "09050106056869" + "0600" }, ["hi", "hi"]]],
  }),
  tool({
    id: "bsonserialise", name: "BSON Serialise", group: "data", summary: "Turn a JSON object into BSON (MongoDB's binary JSON).", in: [{ name: "input", kind: "long", label: "JSON" }, outIn("Hex")],
    run: (i) => { const v = JSON.parse(String(i.input ?? "{}")); if (!v || typeof v !== "object") throw new Error("BSON needs a JSON object or array"); return out(bsonEnc(v), i); },
    tests: [[{ input: "{\"hello\":\"world\"}" }, "160000000268656c6c6f0006000000776f726c640000"], [{ input: "{\"BSON\":[\"awesome\",5.05,1986]}" }, "310000000442534f4e002600000002300008000000617765736f6d65000131003333333333331440103200c20700000000"]],
  }),
  tool({
    id: "bsondeserialise", name: "BSON Deserialise", group: "data", summary: "Read BSON (MongoDB's binary JSON) as JSON.", in: binIn("input", "Hex"),
    run: (i) => bsonDec(bin(i)) as never,
    tests: [[{ input: "160000000268656c6c6f0006000000776f726c640000" }, { hello: "world" }], [{ input: "310000000442534f4e002600000002300008000000617765736f6d65000131003333333333331440103200c20700000000" }, { BSON: ["awesome", 5.05, 1986] }],
      [{ input: "2400000007696400" + "0102030405060708090a0b0c" + "08740001" + "126e00ffffffffffffffff" + "00" }, { id: { $oid: "0102030405060708090a0b0c" }, t: true, n: -1 }]],
  }),
  tool({
    id: "cborencode", name: "CBOR Encode", group: "data", summary: "Encode JSON as CBOR (RFC 8949), using the shortest exact float size.", in: [{ name: "input", kind: "long", label: "JSON" }, outIn("Hex")],
    run: (i) => out(cborEnc(JSON.parse(String(i.input ?? "null"))), i),
    tests: [[{ input: "{\"a\":1,\"b\":[2,3]}" }, "a26161016162820203"], [{ input: "[0,100,1000000,-1,1.5,3.4028234663852886e+38,1.1,\"ü\",null,true]" }, "8a0018641a000f424020f93e00fa7f7ffffffb3ff199999999999a62c3bcf6f5"]],
  }),
  tool({
    id: "cbordecode", name: "CBOR Decode", group: "data", summary: "Decode CBOR (RFC 8949) into JSON; byte strings show as h'…'.", in: binIn("input", "Hex"),
    run: (i) => { const r = new R(bin(i)), v = cborDec(r); if (!r.done) throw new Error(`${r.b.length - r.p} trailing bytes`); return v as never; },
    tests: [[{ input: "a26161016162820203" }, { a: 1, b: [2, 3] }], [{ input: "9f018202039f0405ffff" }, [1, [2, 3], [4, 5]]], [{ input: "c249010000000000000000" }, "18446744073709551616"], [{ input: "8343010203f97c00c11a514b67b0" }, ["h'010203'", null, { tag: 1, value: 1363896240 }]]],
  }),
  tool({
    id: "from-message-pack", name: "From MessagePack", group: "data", summary: "Decode MessagePack binary into JSON.", in: binIn("input", "Hex"),
    run: (i) => mpDec(new R(bin(i))) as never,
    tests: [[{ input: "82a7636f6d70616374c3a6736368656d6100" }, { compact: true, schema: 0 }], [{ input: "93ff cc ff cd 0100".replace(/ /g, "") }, [-1, 255, 256]], [{ input: "92cb3ff8000000000000c403010203" }, [1.5, "010203"]]],
  }),
  tool({
    id: "csvto-json", name: "CSV to JSON", group: "data", summary: "Convert CSV to JSON: an array of objects (first row as keys) or of arrays.",
    in: [textIn, { name: "delimiter", label: "Cell delimiter", value: "," }, { name: "format", kind: "choice", options: ["Array of dictionaries", "Array of arrays"], value: "Array of dictionaries" }],
    run: (i) => {
      const rows = csv(String(i.input ?? ""), String(i.delimiter || ","));
      if (i.format === "Array of arrays") return rows;
      const [head = [], ...rest] = rows;
      return rest.map((r) => Object.fromEntries(head.map((h, k) => [h, r[k] ?? ""])));
    },
    tests: [[{ input: "name,age\nAda,36\n\"Smith, J\",\"say \"\"hi\"\"\"" }, [{ name: "Ada", age: "36" }, { name: "Smith, J", age: "say \"hi\"" }]], [{ input: "a;b\r\n1;2", delimiter: ";", format: "Array of arrays" }, [["a", "b"], ["1", "2"]]]],
  }),
  tool({
    id: "cartesian-product", name: "Cartesian Product", group: "data", summary: "Every combination of one item from each set.",
    in: [textIn, { name: "setDelimiter", label: "Set delimiter", value: "\\n\\n" }, { name: "itemDelimiter", label: "Item delimiter", value: "," }],
    run: (i) => {
      const un = (s: string) => s.replace(/\\n/g, "\n").replace(/\\t/g, "\t");
      const sets = String(i.input ?? "").split(un(i.setDelimiter ?? "\\n\\n")).map((s) => s.split(un(i.itemDelimiter ?? ",")).map((x) => x.trim()));
      return sets.reduce<string[][]>((acc, set) => acc.flatMap((a) => set.map((x) => [...a, x])), [[]]).map((t) => `(${t.join(",")})`).join("\n");
    },
    tests: [[{ input: "1,2\n\na,b" }, "(1,a)\n(1,b)\n(2,a)\n(2,b)"], [{ input: "x|y;z", setDelimiter: ";", itemDelimiter: "|" }, "(x,z)\n(y,z)"]],
  }),
  tool({
    id: "dechunk-httpresponse", name: "Dechunk HTTP Response", group: "network", summary: "Reassemble an HTTP body sent with Transfer-Encoding: chunked.", in: [textIn],
    run: (i) => {
      let s = String(i.input ?? "").replace(/\r?\n/g, "\r\n");
      const h = s.indexOf("\r\n\r\n");
      if (/^HTTP\//.test(s) && h >= 0) s = s.slice(h + 4);
      let o = "", p = 0;
      for (;;) {
        const e = s.indexOf("\r\n", p);
        if (e < 0) break;
        const n = parseInt(s.slice(p, e).split(";")[0], 16);
        if (Number.isNaN(n)) throw new Error(`Bad chunk size at ${p}`);
        if (n === 0) break;
        o += s.slice(e + 2, e + 2 + n); p = e + 2 + n + 2;
      }
      return o;
    },
    tests: [[{ input: "4\r\nWiki\r\n5\r\npedia\r\nE\r\n in\r\n\r\nchunks.\r\n0\r\n\r\n" }, "Wikipedia in\r\n\r\nchunks."], [{ input: "HTTP/1.1 200 OK\nTransfer-Encoding: chunked\n\n3;x=y\nabc\n0\n\n" }, "abc"]],
  }),
  tool({
    id: "encode-net-biosname", name: "Encode NetBIOS Name", group: "network", summary: "NetBIOS first-level encoding: pad to 16 bytes, each nibble becomes a letter.",
    in: [textIn, { name: "offset", kind: "number", value: 65 }],
    run: (i) => { const b = utf8(String(i.input ?? "")).slice(0, 16), p = new Uint8Array(16).fill(32), off = Number(i.offset ?? 65); p.set(b); return String.fromCharCode(...[...p].flatMap((x) => [(x >> 4) + off, (x & 15) + off])); },
    tests: [[{ input: "FRED" }, "EGFCEFEECACACACACACACACACACACACA"], [{ input: "a", offset: 48 }, "61" + "20".repeat(15)]],
  }),
  tool({
    id: "decode-net-biosname", name: "Decode NetBIOS Name", group: "network", summary: "Reverse NetBIOS first-level encoding (letter pairs → bytes).", in: [textIn, { name: "offset", kind: "number", value: 65 }],
    run: (i) => { const s = String(i.input ?? "").trim(), off = Number(i.offset ?? 65); if (s.length % 2) throw new Error("Encoded name must have an even length"); return str(Uint8Array.from({ length: s.length / 2 }, (_, k) => ((s.charCodeAt(2 * k) - off) << 4) | ((s.charCodeAt(2 * k + 1) - off) & 15))).replace(/ +$/, ""); },
    tests: [[{ input: "EGFCEFEECACACACACACACACACACACACA" }, "FRED"], [{ input: "FDEFFCFGEFFCCACACACACACACACACAAA" }, "SERVER         \u0000"]],
  }),
  tool({
    id: "change-ipformat", name: "Change IP Format", group: "network", summary: "Convert IPv4 addresses between dotted decimal, decimal, hex and octal.",
    in: [textIn, { name: "from", kind: "choice", options: ["Dotted Decimal", "Decimal", "Hex", "Octal"], value: "Dotted Decimal" }, { name: "to", kind: "choice", options: ["Dotted Decimal", "Decimal", "Hex", "Octal"], value: "Decimal" }],
    run: (i) => String(i.input ?? "").split(/\r?\n/).filter((l) => l.trim()).map((l) => intToIp(ipToInt(l, i.from ?? "Dotted Decimal"), i.to ?? "Decimal")).join("\n"),
    tests: [[{ input: "192.168.1.1\n10.0.0.255" }, "3232235777\n167772415"], [{ input: "c0a80101", from: "Hex", to: "Octal" }, "030052000401"], [{ input: "030052000401", from: "Octal", to: "Dotted Decimal" }, "192.168.1.1"]],
  }),
  tool({
    id: "format-macaddresses", name: "Format MAC Addresses", group: "network", summary: "Show MAC addresses with colons, dashes, Cisco dots or none, plus the IPv6 interface ID.",
    in: [textIn, { name: "case", kind: "choice", options: ["Upper", "Lower"], value: "Upper" }, { name: "ipv6", label: "Include IPv6 interface ID", kind: "bool", value: false }],
    run: (i) => String(i.input ?? "").split(/[\s,]+/).filter(Boolean).map((m) => {
      const h = m.replace(/[^0-9a-f]/gi, ""), c = i.case === "Lower" ? h.toLowerCase() : h.toUpperCase();
      if (h.length !== 12) throw new Error(`"${m}" is not a MAC address`);
      const p = c.match(/../g)!, eui = [(parseInt(p[0], 16) ^ 2).toString(16).padStart(2, "0") + p[1], p[2] + "ff", "fe" + p[3], p[4] + p[5]].join(":").toLowerCase();
      return [c, p.join("-"), p.join(":"), c.match(/..../g)!.join("."), ...(i.ipv6 ? [eui] : [])].join("\n");
    }).join("\n\n"),
    tests: [[{ input: "01:23:45:67:89:ab" }, "0123456789AB\n01-23-45-67-89-AB\n01:23:45:67:89:AB\n0123.4567.89AB"], [{ input: "0123.4567.89ab", case: "Lower", ipv6: true }, "0123456789ab\n01-23-45-67-89-ab\n01:23:45:67:89:ab\n0123.4567.89ab\n0323:45ff:fe67:89ab"]],
  }),
  tool({
    id: "from-base", name: "From Base", group: "number", summary: "Convert a number written in any base (2–36) to decimal.", in: [{ name: "input" }, { name: "radix", kind: "number", value: 36 }],
    run: (i) => {
      const r = Number(i.radix ?? 36), s = String(i.input ?? "").trim().toLowerCase(), neg = s.startsWith("-"), [w, f = ""] = s.replace(/^[-+]/, "").split(".");
      if (r < 2 || r > 36) throw new Error("Radix must be 2–36");
      const dig = (c: string) => { const d = parseInt(c, 36); if (Number.isNaN(d) || d >= r) throw new Error(`"${c}" is not a base-${r} digit`); return d; };
      const whole = [...w].reduce((n, c) => n * BigInt(r) + BigInt(dig(c)), 0n), frac = [...f].reduce((v, c, k) => v + dig(c) / r ** (k + 1), 0);
      return (neg ? "-" : "") + (frac ? String(Number(whole) + frac) : whole.toString());
    },
    tests: [[{ input: "ff", radix: 16 }, "255"], [{ input: "-101.1", radix: 2 }, "-5.5"], [{ input: "zzzzzzzzzzzzzzz", radix: 36 }, "221073919720733357899775"]],
  }),
  decoder("from-base45", "From Base45", "Decode Base45 (RFC 9285, used in EU COVID QR codes).", [], (s) => fromBase45(s), "UTF-8",
    [[{ input: "BB8" }, "AB"], [{ input: "%69 VD92EX0" }, "Hello!!"], [{ input: "QED8WEX0" }, "ietf!"]]),
  decoder("from-base58", "From Base58", "Decode Base58 (Bitcoin or Ripple alphabet); leading 1s become zero bytes.", [{ name: "alphabet", kind: "choice", options: Object.keys(B58), value: "Bitcoin" }],
    (s, i) => fromAlphabet(s, B58[i.alphabet ?? "Bitcoin"], true), "UTF-8", [[{ input: "2NEpo7TZRRrLZSi2U" }, "Hello World!"], [{ input: "11233QC4", output: "Hex" }, "0000287fb4cd"]]),
  decoder("from-base62", "From Base62", "Decode Base62 (a big number in digits 0-9, A-Z, a-z).", [{ name: "alphabet", value: "0-9A-Za-z" }],
    (s, i) => fromAlphabet(s, String(i.alphabet ?? "0-9A-Za-z").replace(/(.)-(.)/g, (_, a: string, b: string) => Array.from({ length: b.charCodeAt(0) - a.charCodeAt(0) + 1 }, (_x, k) => String.fromCharCode(a.charCodeAt(0) + k)).join("")), false), "UTF-8",
    [[{ input: "5TP3P3v" }, "Hello"], [{ input: "1", output: "Hex" }, "01"]]),
  decoder("from-base85", "From Base85", "Decode Base85: Ascii85 (with z and <~ ~>), Z85 or RFC 1924.", [{ name: "alphabet", kind: "choice", options: Object.keys(B85), value: "Standard (Ascii85)" }],
    (s, i) => fromBase85(s, i.alphabet), "UTF-8", [[{ input: "87cURD_*#4DfTZ)+T" }, "Hello, World!"], [{ input: "<~z@:B~>", output: "Hex" }, "000000006162"], [{ input: "HelloWorld", alphabet: "Z85", output: "Hex" }, "864fd26fb559f75b"], [{ input: "NM&qnZ!92JZ*pv8Ap", alphabet: "IPv6 (RFC 1924)" }, "Hello, World!"]]),
  decoder("from-base92", "From Base92", "Decode Base92 text.", [], (s) => fromBase92(s), "UTF-8", [[{ input: "Fc_$aOTdKnsM*k" }, "hello world"], [{ input: "~" }, ""]]),
  tool({
    id: "from-bcd", name: "From BCD", group: "number", summary: "Decode binary-coded decimal (8421, 7421, Aiken, 4221, Excess-3; packed or not; signed).",
    in: [textIn, { name: "scheme", kind: "choice", options: Object.keys(BCD), value: "8421" }, { name: "packed", kind: "bool", value: true }, { name: "signed", kind: "bool", value: false },
      { name: "format", label: "Input format", kind: "choice", options: ["Nibbles", "Hex"], value: "Nibbles" }],
    run: (i) => {
      const s = String(i.input ?? ""), table = BCD[i.scheme ?? "8421"];
      let nib = i.format === "Hex" ? [...s.replace(/[^0-9a-f]/gi, "")].map((c) => parseInt(c, 16)) : (s.replace(/[^01]/g, "").match(/.{4}/g) ?? []).map((b) => parseInt(b, 2));
      if (i.packed === false) nib = nib.filter((_, k) => k % 2 === 1);
      let sign = "";
      if (i.signed) { const t = nib.pop(); if (t === 0xd || t === 0xb) sign = "-"; else if (t === undefined || t < 10) throw new Error("No sign nibble (C/A/E/F = +, D/B = −)"); }
      return sign + nib.map((n) => { const d = table.indexOf(n); if (d < 0) throw new Error(`Nibble ${n.toString(2).padStart(4, "0")} is not valid ${i.scheme ?? "8421"}`); return d; }).join("");
    },
    tests: [[{ input: "0001 0010 0011 0100" }, "1234"], [{ input: "12 3d", format: "Hex", signed: true }, "-123"], [{ input: "0100 1011 1100", scheme: "Aiken/2421" }, "456"], [{ input: "f1f2", format: "Hex", packed: false }, "12"]],
  }),
  tool({
    id: "from-bech32", name: "From Bech32", group: "encode", summary: "Decode Bech32 / Bech32m strings (e.g. SegWit addresses), checking the checksum.",
    in: [{ name: "input" }, { name: "segwit", label: "Treat first word as SegWit version", kind: "choice", options: ["Auto", "Yes", "No"], value: "Auto" }, outIn("Hex")],
    run: (i) => {
      const { hrp, enc, words } = bech32Decode(String(i.input ?? "")), sw = i.segwit === "Yes" || (i.segwit !== "No" && /^(bc|tb|bcrt|ltc|tltc)$/.test(hrp) && words.length > 0 && words[0] <= 16);
      const prog = Uint8Array.from(regroup(sw ? words.slice(1) : words, 5, 8));
      return { hrp, encoding: enc, ...(sw && { witnessVersion: words[0] }), data: out(prog, i) };
    },
    tests: [
      [{ input: "BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4" }, { hrp: "bc", encoding: "Bech32", witnessVersion: 0, data: "751e76e8199196d454941c45d1b3a323f1433bd6" }],
      [{ input: "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0" }, { hrp: "bc", encoding: "Bech32m", witnessVersion: 1, data: "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798" }],
      [{ input: "a12uel5l" }, { hrp: "a", encoding: "Bech32", data: "" }],
    ],
  }),
  decoder("from-binary", "From Binary", "Turn groups of 0s and 1s back into bytes.", [delimIn("Auto", ["Auto", ...Object.keys(DELIMS)]), { name: "bits", label: "Bits per byte", kind: "number", value: 8 }],
    (s, i) => { const n = Number(i.bits ?? 8), t = i.delimiter === "Auto" || i.delimiter === "None" || !i.delimiter ? [s.replace(/[^01]/g, "")] : split(s, i.delimiter); return Uint8Array.from(t.flatMap((g) => g.replace(/[^01]/g, "").match(new RegExp(`.{1,${n}}`, "g")) ?? []), (b) => parseInt(b, 2)); }, "UTF-8",
    [[{ input: "01001000 01101001" }, "Hi"], [{ input: "0100100001101001" }, "Hi"]]),
  tool({
    id: "from-charcode", name: "From Charcode", group: "encode", summary: "Turn character codes (in any base) back into text.",
    in: [textIn, delimIn("Space", ["Auto", ...Object.keys(DELIMS)]), { name: "base", kind: "number", value: 16 }],
    run: (i) => String.fromCodePoint(...split(String(i.input ?? ""), i.delimiter).map((x) => { const n = parseInt(x.replace(/^(0x|\\u|u\+)/i, ""), Number(i.base ?? 16)); if (Number.isNaN(n) || n > 0x10ffff) throw new Error(`"${x}" is not a character code`); return n; })),
    tests: [[{ input: "48 65 6c 6c 6f" }, "Hello"], [{ input: "963,1f600", delimiter: "Comma", base: 16 }, "ॣ😀"], [{ input: "72 105", base: 10 }, "Hi"]],
  }),
  decoder("from-cobs", "From COBS", "Decode Consistent Overhead Byte Stuffing (zero-free framing).", [],
    (s) => {
      const b = unhex(s), o: number[] = [];
      for (let p = 0; p < b.length && b[p]; ) { const n = b[p]; if (p + n > b.length) throw new Error("COBS block runs past the end"); o.push(...b.slice(p + 1, p + n)); p += n; if (n < 255 && p < b.length && b[p]) o.push(0); }
      return Uint8Array.from(o);
    }, "Hex", [[{ input: "03 11 22 02 33" }, "11220033"], [{ input: "0101" }, "00"], [{ input: "0211" + "0101" + "00" }, "110000"]]),
  decoder("from-decimal", "From Decimal", "Turn decimal byte values back into data.", [delimIn("Space", ["Auto", ...Object.keys(DELIMS)]), { name: "signed", label: "Support signed values", kind: "bool", value: false }],
    (s, i) => Uint8Array.from(split(s, i.delimiter).map((x) => { let n = Number(x); if (!Number.isInteger(n) || n > 255 || n < (i.signed ? -128 : 0)) throw new Error(`"${x}" is not a byte value`); if (n < 0) n += 256; return n; })), "UTF-8",
    [[{ input: "72 101 108 108 111" }, "Hello"], [{ input: "-1,0,127", delimiter: "Comma", signed: true, output: "Hex" }, "ff007f"]]),
  tool({
    id: "from-float", name: "From Float", group: "number", summary: "Write numbers as IEEE 754 float or double bytes.",
    in: [textIn, { name: "size", kind: "choice", options: ["Double (64-bit)", "Float (32-bit)"], value: "Double (64-bit)" }, { name: "endian", kind: "choice", options: ["Big Endian", "Little Endian"], value: "Big Endian" }, delimIn("Space", ["Auto", ...Object.keys(DELIMS)]), outIn("Hex")],
    run: (i) => {
      const d = (i.size ?? "Double (64-bit)").startsWith("Double"), le = i.endian === "Little Endian", nums = split(String(i.input ?? ""), i.delimiter).map(Number), b = new Uint8Array(nums.length * (d ? 8 : 4)), v = new DataView(b.buffer);
      nums.forEach((n, k) => (d ? v.setFloat64(k * 8, n, le) : v.setFloat32(k * 4, n, le)));
      return out(b, i);
    },
    tests: [[{ input: "1 -2.5" }, "3ff0000000000000c004000000000000"], [{ input: "0.1", size: "Float (32-bit)", endian: "Little Endian" }, "cdcccc3d"]],
  }),
  decoder("from-hex-content", "From Hex Content", "Decode Snort-style |hex| sections inside text, e.g. foo|41 42|bar.", [],
    (s) => concat(...s.split("|").map((part, k) => (k % 2 ? unhex(part) : utf8(part)))), "UTF-8", [[{ input: "foo|41 42|bar" }, "fooABbar"], [{ input: "|00|x", output: "Hex" }, "0078"]]),
  decoder("from-modhex", "From Modhex", "Decode YubiKey modhex (cbdefghijklnrtuv = 0–f).", [],
    (s) => { const t = s.replace(/\s/g, "").toLowerCase(), A = "cbdefghijklnrtuv"; if (t.length % 2 || [...t].some((c) => !A.includes(c))) throw new Error("Modhex uses only cbdefghijklnrtuv, in pairs"); return unhex([...t].map((c) => A.indexOf(c).toString(16)).join("")); }, "Hex",
    [[{ input: "hknhfjbb" }, "69b64811"], [{ input: "fjhghrhrhvdb", output: "UTF-8" }, "Hello!"]]),
  decoder("from-octal", "From Octal", "Turn octal byte values back into data.", [delimIn("Space", ["Auto", ...Object.keys(DELIMS)])],
    (s, i) => Uint8Array.from(split(s, i.delimiter).map((x) => { const n = parseInt(x, 8); if (Number.isNaN(n) || n > 255) throw new Error(`"${x}" is not an octal byte`); return n; })), "UTF-8",
    [[{ input: "110 151" }, "Hi"], [{ input: "377,0", delimiter: "Comma", output: "Hex" }, "ff00"]]),
  tool({
    id: "analyse-uuid", name: "Analyse UUID", group: "dev", summary: "Show a UUID's version, variant and, for time-based UUIDs, when it was made.", in: [{ name: "input", label: "UUID" }],
    run: (i) => uuidInfo(String(i.input ?? "")) as never,
    tests: [
      [{ input: "C232AB00-9414-11EC-B3C8-9F6BDECED846" }, { uuid: "c232ab00-9414-11ec-b3c8-9f6bdeced846", version: 1, variant: "RFC 9562 (RFC 4122)", description: "time-based (Gregorian, MAC node)", timestamp: "2022-02-22T19:22:22.000Z", clockSequence: 13256, node: "9f:6b:de:ce:d8:46" }],
      [{ input: "017F22E2-79B0-7CC3-98C4-DC0C0C07398F" }, { uuid: "017f22e2-79b0-7cc3-98c4-dc0c0c07398f", version: 7, variant: "RFC 9562 (RFC 4122)", description: "Unix-time-based", timestamp: "2022-02-22T19:22:22.000Z" }],
      [{ input: "1EC9414C-232A-6B00-B3C8-9F6BDECED846" }, (o) => (o as { timestamp: string }).timestamp === "2022-02-22T19:22:22.000Z"],
    ],
  }),
  tool({
    id: "extended-gcd", name: "Extended GCD", group: "number", summary: "Greatest common divisor of a and b, plus x and y with a·x + b·y = gcd.", in: [{ name: "a", value: "240" }, { name: "b", value: "46" }],
    run: (i) => {
      let [r0, r1] = [BigInt(String(i.a ?? "0").trim()), BigInt(String(i.b ?? "0").trim())], [s0, s1, t0, t1] = [1n, 0n, 0n, 1n];
      while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; [t0, t1] = [t1, t0 - q * t1]; }
      if (r0 < 0n) [r0, s0, t0] = [-r0, -s0, -t0];
      return `GCD: ${r0}\nx: ${s0}\ny: ${t0}`;
    },
    tests: [[{ a: "240", b: "46" }, "GCD: 2\nx: -9\ny: 47"], [{ a: "123456789012345678901234567890", b: "987654321" }, (o) => String(o).startsWith("GCD: 9\n")]],
  }),
  tool({
    id: "convert-data-units", name: "Convert Data Units", group: "number", summary: "Convert between bits, bytes and decimal (kB, MB…) or binary (KiB, MiB…) units.",
    in: [{ name: "value", kind: "number", value: 1 }, { name: "from", kind: "choice", options: Object.keys(UNITS), value: "GiB" }, { name: "to", kind: "choice", options: Object.keys(UNITS), value: "bytes" }],
    run: (i) => { const v = (Number(i.value ?? 0) * UNITS[i.from ?? "GiB"]) / UNITS[i.to ?? "bytes"]; return Number(v.toPrecision(15)); },
    tests: [[{ value: 1, from: "GiB", to: "bytes" }, 1073741824], [{ value: 1, from: "MB", to: "bits" }, 8000000], [{ value: 1536, from: "KiB", to: "MiB" }, 1.5]],
  }),
] as Tool[]).map(withDefaults);

