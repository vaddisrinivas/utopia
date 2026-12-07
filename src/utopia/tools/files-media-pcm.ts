// Audio in and out: WAV (PCM 8-32 bit, float, A-law/µ-law, extensible), AIFF/AIFC and FLAC (decoder and encoder),
// all into planar Float32 channels. Also the small PNG encoder the audio pictures use.
import { md5 } from "@noble/hashes/legacy.js";
import { zlibSync } from "fflate";
import { BitWM, Buf, crc32 } from "./files-media-codec";

export type Audio = { rate: number; ch: Float32Array[]; bits: number; float?: boolean };
export type AudioFormat = "wav" | "aiff" | "flac";
export const frames = (a: Audio) => a.ch[0]?.length ?? 0;
export const seconds = (a: Audio) => frames(a) / a.rate;

const tag = (d: Uint8Array, i: number) => String.fromCharCode(d[i], d[i + 1], d[i + 2], d[i + 3]);
const le32 = (d: Uint8Array, i: number) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const be32 = (d: Uint8Array, i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const le16 = (d: Uint8Array, i: number) => d[i] | (d[i + 1] << 8);
const be16 = (d: Uint8Array, i: number) => (d[i] << 8) | d[i + 1];

export function audioFormat(d: Uint8Array): AudioFormat | null {
  if ((tag(d, 0) === "RIFF" || tag(d, 0) === "RF64") && tag(d, 8) === "WAVE") return "wav";
  if (tag(d, 0) === "FORM" && (tag(d, 8) === "AIFF" || tag(d, 8) === "AIFC")) return "aiff";
  if (tag(d, 0) === "fLaC" || (tag(d, 0).startsWith("ID3") && flacStart(d) >= 0)) return "flac";
  return null;
}

/** Decodes WAV, AIFF or FLAC. */
export function decodeAudio(d: Uint8Array): Audio {
  const f = audioFormat(d);
  if (f === "wav") return readWav(d);
  if (f === "aiff") return readAiff(d);
  if (f === "flac") return readFlac(d);
  throw new Error("Audio must be WAV, AIFF or FLAC (MP3/AAC/Opus decoding isn't available)");
}
export function encodeAudio(a: Audio, f: AudioFormat, bits = a.float ? 32 : a.bits): Uint8Array {
  if (f === "flac") return writeFlac(a, a.float || bits > 24 ? 24 : Math.max(8, bits));
  if (f === "aiff") return writeAiff(a, bits > 24 ? 24 : bits <= 8 ? 8 : bits <= 16 ? 16 : 24);
  return writeWav(a, bits);
}

const ulaw = (u: number) => { u = ~u & 255; const t = (((u & 15) << 3) + 0x84) << ((u & 0x70) >> 4); return (u & 0x80 ? 0x84 - t : t - 0x84) / 32768; };
const alaw = (a: number) => { a ^= 0x55; let t = (a & 15) << 4; const seg = (a & 0x70) >> 4; t = seg === 0 ? t + 8 : seg === 1 ? t + 0x108 : (t + 0x108) << (seg - 1); return (a & 0x80 ? t : -t) / 32768; };

function planar(n: number, chs: number, get: (i: number) => number): Float32Array[] {
  const ch = Array.from({ length: chs }, () => new Float32Array(n));
  for (let i = 0, k = 0; i < n; i++) for (let c = 0; c < chs; c++) ch[c][i] = get(k++);
  return ch;
}

function readWav(d: Uint8Array): Audio {
  let fmt = -1, data = -1, size = 0, p = 12;
  while (p + 8 <= d.length) {
    const id = tag(d, p), n = le32(d, p + 4);
    if (id === "fmt ") fmt = p + 8;
    if (id === "data") { data = p + 8; size = n === 0xffffffff || p + 8 + n > d.length ? d.length - p - 8 : n; break; }
    p += 8 + n + (n & 1);
  }
  if (fmt < 0 || data < 0) throw new Error("WAV file has no fmt or data chunk");
  let code = le16(d, fmt);
  const chs = le16(d, fmt + 2), rate = le32(d, fmt + 4), bits = le16(d, fmt + 14), bytes = Math.ceil(bits / 8);
  if (code === 0xfffe) code = le16(d, fmt + 24);
  const n = Math.floor(size / (bytes * chs)), v = new DataView(d.buffer, d.byteOffset + data, n * bytes * chs);
  let get: (k: number) => number;
  if (code === 3 && bits === 32) get = (k) => v.getFloat32(k * 4, true);
  else if (code === 3 && bits === 64) get = (k) => v.getFloat64(k * 8, true);
  else if (code === 6) get = (k) => alaw(v.getUint8(k));
  else if (code === 7) get = (k) => ulaw(v.getUint8(k));
  else if (code !== 1) throw new Error(`Unsupported WAV encoding (format ${code})`);
  else if (bytes === 1) get = (k) => (v.getUint8(k) - 128) / 128;
  else if (bytes === 2) get = (k) => v.getInt16(k * 2, true) / 32768;
  else if (bytes === 3) get = (k) => (((v.getUint8(k * 3 + 2) << 24) | (v.getUint8(k * 3 + 1) << 16) | (v.getUint8(k * 3) << 8)) >> 8) / 8388608;
  else get = (k) => v.getInt32(k * 4, true) / 2147483648;
  return { rate, ch: planar(n, chs, get), bits: code === 6 || code === 7 ? 16 : bits, float: code === 3 };
}

const clip = (x: number) => (x > 1 ? 1 : x < -1 ? -1 : x);
/** Float sample to an integer of `bits` (rounded, clipped). */
export const toInt = (x: number, bits: number) => { const m = 2 ** (bits - 1); return Math.max(-m, Math.min(m - 1, Math.round(clip(x) * m))); };

export function writeWav(a: Audio, bits = 16): Uint8Array {
  const float = bits === 32 && (a.float ?? true) ? true : bits === 64, b = float ? bits / 8 : Math.ceil(bits / 8), n = frames(a), chs = a.ch.length;
  const out = new Uint8Array(44 + n * chs * b), v = new DataView(out.buffer);
  out.set([82, 73, 70, 70]); v.setUint32(4, 36 + n * chs * b, true); out.set([87, 65, 86, 69, 102, 109, 116, 32], 8);
  v.setUint32(16, 16, true); v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, chs, true); v.setUint32(24, a.rate, true);
  v.setUint32(28, a.rate * chs * b, true); v.setUint16(32, chs * b, true); v.setUint16(34, b * 8, true); out.set([100, 97, 116, 97], 36); v.setUint32(40, n * chs * b, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < chs; c++, o += b) {
    const x = a.ch[c][i];
    if (float) { if (b === 4) v.setFloat32(o, x, true); else v.setFloat64(o, x, true); }
    else if (b === 1) out[o] = toInt(x, 8) + 128;
    else if (b === 2) v.setInt16(o, toInt(x, 16), true);
    else if (b === 3) { const s = toInt(x, 24); out[o] = s & 255; out[o + 1] = (s >> 8) & 255; out[o + 2] = (s >> 16) & 255; }
    else v.setInt32(o, toInt(x, 32), true);
  }
  return out;
}

const readExt = (d: Uint8Array, i: number) => { const e = ((d[i] & 0x7f) << 8) | d[i + 1], m = be32(d, i + 2) * 2 ** 32 + be32(d, i + 6); return (d[i] & 0x80 ? -1 : 1) * m * 2 ** (e - 16383 - 63); };
function writeExt(x: number) {
  const o = new Uint8Array(10), e = Math.floor(Math.log2(x)), m = x / 2 ** e;
  o[0] = ((e + 16383) >> 8) & 0x7f; o[1] = (e + 16383) & 255;
  const hi = Math.floor(m * 2 ** 31), lo = Math.floor((m * 2 ** 31 - hi) * 2 ** 32);
  new DataView(o.buffer).setUint32(2, hi >>> 0); new DataView(o.buffer).setUint32(6, lo >>> 0);
  return o;
}

function readAiff(d: Uint8Array): Audio {
  let chs = 0, n = 0, bits = 0, rate = 0, comp = "NONE", data = -1;
  for (let p = 12; p + 8 <= d.length; ) {
    const id = tag(d, p), len = be32(d, p + 4);
    if (id === "COMM") { chs = be16(d, p + 8); n = be32(d, p + 10); bits = be16(d, p + 14); rate = readExt(d, p + 16); if (tag(d, 8) === "AIFC") comp = tag(d, p + 26); }
    if (id === "SSND") data = p + 16 + be32(d, p + 8);
    p += 8 + len + (len & 1);
  }
  if (data < 0 || !chs) throw new Error("AIFF file has no COMM or SSND chunk");
  const v = new DataView(d.buffer, d.byteOffset + data), b = Math.ceil(bits / 8), le = comp === "sowt";
  let get: (k: number) => number;
  if (comp === "fl32" || comp === "FL32") get = (k) => v.getFloat32(k * 4);
  else if (comp === "fl64" || comp === "FL64") get = (k) => v.getFloat64(k * 8);
  else if (comp === "ulaw" || comp === "ULAW") get = (k) => ulaw(v.getUint8(k));
  else if (comp === "alaw" || comp === "ALAW") get = (k) => alaw(v.getUint8(k));
  else if (!["NONE", "twos", "sowt"].includes(comp)) throw new Error(`Unsupported AIFF compression ${comp}`);
  else if (b === 1) get = (k) => v.getInt8(k) / 128;
  else if (b === 2) get = (k) => v.getInt16(k * 2, le) / 32768;
  else if (b === 3) get = (k) => (le ? ((v.getUint8(k * 3 + 2) << 24) | (v.getUint8(k * 3 + 1) << 16) | (v.getUint8(k * 3) << 8)) : ((v.getUint8(k * 3) << 24) | (v.getUint8(k * 3 + 1) << 16) | (v.getUint8(k * 3 + 2) << 8))) / 2147483648;
  else get = (k) => v.getInt32(k * 4, le) / 2147483648;
  n = Math.min(n, Math.floor((d.length - data) / (b * chs)));
  return { rate: Math.round(rate), ch: planar(n, chs, get), bits, float: comp.toLowerCase().startsWith("fl") };
}

function writeAiff(a: Audio, bits: number): Uint8Array {
  const b = bits / 8, n = frames(a), chs = a.ch.length, size = n * chs * b, out = new Uint8Array(54 + size), v = new DataView(out.buffer);
  out.set([70, 79, 82, 77]); v.setUint32(4, 46 + size); out.set([65, 73, 70, 70, 67, 79, 77, 77], 8); v.setUint32(16, 18);
  v.setUint16(20, chs); v.setUint32(22, n); v.setUint16(26, bits); out.set(writeExt(a.rate), 28);
  out.set([83, 83, 78, 68], 38); v.setUint32(42, size + 8);
  let o = 54;
  for (let i = 0; i < n; i++) for (let c = 0; c < chs; c++, o += b) {
    const s = toInt(a.ch[c][i], bits);
    if (b === 1) v.setInt8(o, s); else if (b === 2) v.setInt16(o, s); else { out[o] = (s >> 16) & 255; out[o + 1] = (s >> 8) & 255; out[o + 2] = s & 255; }
  }
  return out;
}

// ---------- FLAC ----------

const CRC8 = Uint8Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 255 : (c << 1) & 255; return c; });
const CRC16 = Uint16Array.from({ length: 256 }, (_, i) => { let c = i << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff; return c; });
const crc8 = (d: Uint8Array, a: number, b: number) => { let c = 0; for (let i = a; i < b; i++) c = CRC8[c ^ d[i]]; return c; };
const crc16 = (d: Uint8Array, a: number, b: number) => { let c = 0; for (let i = a; i < b; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ d[i]]; return c; };

/** Where "fLaC" starts (after an ID3 tag if there is one). */
export function flacStart(d: Uint8Array) {
  let p = 0;
  if (tag(d, 0).startsWith("ID3")) p = 10 + ((d[6] << 21) | (d[7] << 14) | (d[8] << 7) | d[9]);
  return tag(d, p) === "fLaC" ? p : -1;
}

/** FLAC metadata blocks: [type, start, length]. */
export function flacBlocks(d: Uint8Array) {
  const out: [number, number, number][] = [];
  let p = flacStart(d) + 4;
  for (let last = 0; !last && p + 4 <= d.length; ) {
    last = d[p] >> 7;
    const len = (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3];
    out.push([d[p] & 127, p + 4, len]);
    p += 4 + len;
  }
  return { blocks: out, audio: p };
}

class FlacBits {
  p = 0;
  constructor(public d: Uint8Array, byte: number) { this.p = byte * 8; }
  bits(n: number) {
    let v = 0;
    while (n > 0) {
      const i = this.p >>> 3, s = this.p & 7, take = Math.min(n, 8 - s);
      if (i >= this.d.length) throw new Error("FLAC data is truncated");
      v = v * (1 << take) + ((this.d[i] >>> (8 - s - take)) & ((1 << take) - 1));
      this.p += take; n -= take;
    }
    return v;
  }
  signed(n: number) { const v = this.bits(n); return n && v >= 2 ** (n - 1) ? v - 2 ** n : v; }
  unary() {
    let z = 0;
    for (;;) {
      const i = this.p >>> 3, s = this.p & 7, b = (this.d[i] << s) & 255;
      if (i >= this.d.length) throw new Error("FLAC data is truncated");
      if (!b) { z += 8 - s; this.p += 8 - s; continue; }
      const lead = Math.clz32(b) - 24;
      this.p += lead + 1;
      return z + lead;
    }
  }
}

function residual(br: FlacBits, out: Int32Array | Float64Array, n: number, order: number) {
  const method = br.bits(2), pb = method ? 5 : 4, esc = method ? 31 : 15, po = br.bits(4), parts = 1 << po;
  let i = order;
  for (let p = 0; p < parts; p++) {
    const cnt = (n >> po) - (p === 0 ? order : 0), k = br.bits(pb);
    if (k === esc) { const nb = br.bits(5); for (let j = 0; j < cnt; j++) out[i++] = br.signed(nb); continue; }
    for (let j = 0; j < cnt; j++) {
      const u = br.unary() * 2 ** k + (k ? br.bits(k) : 0);
      out[i++] = u % 2 ? -(u + 1) / 2 : u / 2;
    }
  }
}

function subframe(br: FlacBits, n: number, bps: number): Float64Array {
  br.bits(1);
  const type = br.bits(6);
  let wasted = 0;
  if (br.bits(1)) wasted = br.unary() + 1;
  bps -= wasted;
  const s = new Float64Array(n);
  if (type === 0) s.fill(br.signed(bps));
  else if (type === 1) for (let i = 0; i < n; i++) s[i] = br.signed(bps);
  else if (type >= 8 && type <= 12) {
    const order = type - 8;
    for (let i = 0; i < order; i++) s[i] = br.signed(bps);
    residual(br, s, n, order);
    for (let i = order; i < n; i++) s[i] += order === 0 ? 0 : order === 1 ? s[i - 1] : order === 2 ? 2 * s[i - 1] - s[i - 2] : order === 3 ? 3 * s[i - 1] - 3 * s[i - 2] + s[i - 3] : 4 * s[i - 1] - 6 * s[i - 2] + 4 * s[i - 3] - s[i - 4];
  } else if (type >= 32) {
    const order = type - 31;
    for (let i = 0; i < order; i++) s[i] = br.signed(bps);
    const prec = br.bits(4) + 1, shift = br.signed(5), c = Array.from({ length: order }, () => br.signed(prec)), div = 2 ** shift;
    residual(br, s, n, order);
    for (let i = order; i < n; i++) { let sum = 0; for (let j = 0; j < order; j++) sum += c[j] * s[i - 1 - j]; s[i] += Math.floor(sum / div); }
  } else throw new Error("Corrupt FLAC subframe");
  if (wasted) for (let i = 0; i < n; i++) s[i] *= 2 ** wasted;
  return s;
}

function readFlac(d: Uint8Array): Audio {
  const { blocks, audio } = flacBlocks(d), si = blocks.find((b) => b[0] === 0);
  if (!si) throw new Error("FLAC file has no STREAMINFO");
  const q = si[1], rate = (d[q + 10] << 12) | (d[q + 11] << 4) | (d[q + 12] >> 4), chs = ((d[q + 12] >> 1) & 7) + 1, bps = (((d[q + 12] & 1) << 4) | (d[q + 13] >> 4)) + 1;
  const total = (d[q + 13] & 15) * 2 ** 32 + be32(d, q + 14), outs = Array.from({ length: chs }, () => new Float32Array(total || 1 << 20));
  let pos = 0, p = audio;
  const scale = 1 / 2 ** (bps - 1);
  while (p + 2 < d.length) {
    if (d[p] !== 0xff || (d[p + 1] & 0xfe) !== 0xf8) { p++; continue; }
    const br = new FlacBits(d, p + 2), bsCode = br.bits(4), srCode = br.bits(4), chCode = br.bits(4), ssCode = br.bits(3);
    br.bits(1);
    let b = br.bits(8);
    for (let extra = b < 0x80 ? 0 : b < 0xe0 ? 1 : b < 0xf0 ? 2 : b < 0xf8 ? 3 : b < 0xfc ? 4 : b < 0xfe ? 5 : 6; extra > 0; extra--) b = br.bits(8);
    const n = bsCode === 1 ? 192 : bsCode <= 5 ? 576 << (bsCode - 2) : bsCode === 6 ? br.bits(8) + 1 : bsCode === 7 ? br.bits(16) + 1 : 256 << (bsCode - 8);
    if (srCode === 12) br.bits(8); else if (srCode === 13 || srCode === 14) br.bits(16);
    const hdrEnd = br.p >> 3;
    if (bsCode === 0 || crc8(d, p, hdrEnd) !== d[hdrEnd]) { p++; continue; } // false sync
    br.p += 8;
    const fbps = [bps, 8, 12, 0, 16, 20, 24, 32][ssCode] || bps, nch = chCode < 8 ? chCode + 1 : 2;
    const sub = Array.from({ length: nch }, (_, c) => subframe(br, n, fbps + ((chCode === 8 && c === 1) || (chCode === 9 && c === 0) || (chCode === 10 && c === 1) ? 1 : 0)));
    if (chCode === 8) for (let i = 0; i < n; i++) sub[1][i] = sub[0][i] - sub[1][i];
    else if (chCode === 9) for (let i = 0; i < n; i++) sub[0][i] += sub[1][i];
    else if (chCode === 10) for (let i = 0; i < n; i++) { const side = sub[1][i], mid = sub[0][i] * 2 + (side & 1); sub[0][i] = (mid + side) / 2; sub[1][i] = (mid - side) / 2; }
    const end = (br.p + 7) >> 3;
    if (crc16(d, p, end) !== be16(d, end)) throw new Error("FLAC frame CRC mismatch");
    if (pos + n > outs[0].length) for (let c = 0; c < chs; c++) { const g = new Float32Array(Math.max(outs[c].length * 2, pos + n)); g.set(outs[c]); outs[c] = g; }
    for (let c = 0; c < Math.min(chs, nch); c++) for (let i = 0; i < n; i++) outs[c][pos + i] = sub[c][i] * scale;
    pos += n;
    p = end + 2;
  }
  return { rate, ch: outs.map((c) => c.slice(0, total ? Math.min(total, pos) : pos)), bits: bps };
}

const zig = (e: number) => (e >= 0 ? 2 * e : -2 * e - 1);
type Plan = { bits: number; write: (w: BitWM) => void };

/** Best Rice partitioning for residuals e[order..n). */
function ricePlan(e: Float64Array, n: number, order: number): Plan {
  let best: { bits: number; po: number; ks: number[] } | null = null;
  for (let po = 0; po <= 8; po++) {
    if (n % (1 << po) || (n >> po) <= order) break;
    const parts = 1 << po, size = n >> po, ks: number[] = [];
    let bits = 0;
    for (let p = 0; p < parts; p++) {
      const a = p === 0 ? order : p * size, b = (p + 1) * size;
      let sum = 0;
      for (let i = a; i < b; i++) sum += zig(e[i]);
      const cnt = b - a, k0 = Math.max(0, Math.min(30, Math.floor(Math.log2(Math.max(1, sum / Math.max(1, cnt))))));
      let bk = 0, bb = Infinity;
      for (let k = Math.max(0, k0 - 1); k <= Math.min(30, k0 + 1); k++) {
        let c = cnt * (k + 1);
        for (let i = a; i < b; i++) c += Math.floor(zig(e[i]) / 2 ** k);
        if (c < bb) { bb = c; bk = k; }
      }
      ks.push(bk);
      bits += bb + 5;
    }
    if (!best || bits < best.bits) best = { bits, po, ks };
  }
  const { po, ks } = best!, wide = ks.some((k) => k > 14);
  return {
    bits: best!.bits + 6,
    write: (w) => {
      w.put(wide ? 1 : 0, 2); w.put(po, 4);
      const size = n >> po;
      ks.forEach((k, p) => {
        w.put(k, wide ? 5 : 4);
        for (let i = p === 0 ? order : p * size; i < (p + 1) * size; i++) {
          const u = zig(e[i]), q = Math.floor(u / 2 ** k);
          for (let z = q; z > 0; z -= 16) w.put(0, Math.min(16, z));
          w.put(1, 1);
          if (k) w.put(u % 2 ** k, k);
        }
      });
    },
  };
}

/** Cheapest subframe for one channel: constant, fixed predictor 0-4, or verbatim. */
function encSub(s: Float64Array, bps: number): Plan {
  const n = s.length, signed = (v: number) => (v < 0 ? v + 2 ** bps : v);
  if (s.every((x) => x === s[0])) return { bits: 8 + bps, write: (w) => { w.put(0, 8); w.put(signed(s[0]), bps); } };
  let best: Plan = { bits: 8 + n * bps, write: (w) => { w.put(2, 8); for (let i = 0; i < n; i++) w.put(signed(s[i]), bps); } };
  const e = new Float64Array(n);
  for (let order = 0; order <= Math.min(4, n - 1); order++) {
    for (let i = order; i < n; i++) e[i] = s[i] - (order === 0 ? 0 : order === 1 ? s[i - 1] : order === 2 ? 2 * s[i - 1] - s[i - 2] : order === 3 ? 3 * s[i - 1] - 3 * s[i - 2] + s[i - 3] : 4 * s[i - 1] - 6 * s[i - 2] + 4 * s[i - 3] - s[i - 4]);
    const r = ricePlan(e.slice(), n, order), bits = 8 + order * bps + r.bits;
    if (bits < best.bits) best = { bits, write: (w) => { w.put((8 + order) << 1, 8); for (let i = 0; i < order; i++) w.put(signed(s[i]), bps); r.write(w); } };
  }
  return best;
}

const SR_CODES: Record<number, number> = { 88200: 1, 176400: 2, 192000: 3, 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 };
const utf8num = (v: number) => { if (v < 0x80) return [v]; const out: number[] = []; let n = 1; while (v >= 2 ** (5 * n + 6)) n++; for (let k = 0; k < n; k++) { out.unshift(0x80 | (v & 63)); v = Math.floor(v / 64); } out.unshift(((0xff00 >> (n + 1)) & 0xff) | v); return out; };

/** FLAC with 4096-sample frames, fixed predictors, stereo decorrelation and MD5. */
export function writeFlac(a: Audio, bps = 16): Uint8Array {
  const n = frames(a), chs = a.ch.length, BS = 4096, out = new Buf(n * chs * 2 + 1024);
  if (chs > 8) throw new Error("FLAC holds at most 8 channels");
  const ints = a.ch.map((c) => Float64Array.from(c, (x) => toInt(x, bps)));
  const sum = new Uint8Array(n * chs * Math.ceil(bps / 8));
  for (let i = 0, o = 0; i < n; i++) for (let c = 0; c < chs; c++) { const v = ints[c][i]; for (let k = 0; k < Math.ceil(bps / 8); k++) sum[o++] = Math.floor(v / 2 ** (8 * k)) & 255; }
  out.bytes(Uint8Array.of(0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 34));
  const si = new BitWM();
  si.put(BS, 16); si.put(BS, 16); si.put(0, 24); si.put(0, 24); si.put(a.rate, 20); si.put(chs - 1, 3); si.put(bps - 1, 5); si.put(Math.floor(n / 2 ** 32), 4); si.put(n >>> 0, 32);
  out.bytes(si.done()); out.bytes(md5(sum));
  const vendor = new TextEncoder().encode("Utopia FLAC encoder");
  out.byte(0x84); out.byte(0); out.byte(0); out.byte(vendor.length + 8); out.u32(vendor.length); out.bytes(vendor); out.u32(0);
  for (let f = 0, start = 0; start < n; f++, start += BS) {
    const len = Math.min(BS, n - start), w = new BitWM();
    w.put(0xfff8, 16); w.put(len === BS ? 12 : 7, 4); w.put(SR_CODES[a.rate] ?? 0, 4);
    const blk = ints.map((c) => c.subarray(start, start + len));
    let assign = chs - 1, subs: Plan[];
    if (chs === 2) {
      const side = blk[0].map((x, i) => x - blk[1][i]), mid = blk[0].map((x, i) => Math.floor((x + blk[1][i]) / 2));
      const L = encSub(blk[0], bps), R = encSub(blk[1], bps), S = encSub(side, bps + 1), M = encSub(mid, bps);
      const opts: [number, Plan[]][] = [[1, [L, R]], [8, [L, S]], [9, [S, R]], [10, [M, S]]];
      [assign, subs] = opts.reduce((x, y) => (y[1][0].bits + y[1][1].bits < x[1][0].bits + x[1][1].bits ? y : x));
    } else subs = blk.map((c) => encSub(c, bps));
    w.put(assign, 4); w.put({ 8: 1, 12: 2, 16: 4, 20: 5, 24: 6, 32: 7 }[bps] ?? 0, 3); w.put(0, 1);
    for (const b of utf8num(f)) w.put(b, 8);
    if (len !== BS) w.put(len - 1, 16);
    const hdr = w.out.a.subarray(0, w.out.n);
    w.put(crc8(hdr, 0, hdr.length), 8);
    for (const s of subs) s.write(w);
    const frame = w.done();
    out.bytes(frame); out.u16be(crc16(frame, 0, frame.length));
  }
  return out.done();
}

// ---------- PNG ----------

/** RGBA pixels to PNG. */
export function png(w: number, h: number, rgba: Uint8Array): Uint8Array {
  const raw = new Uint8Array(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const out = new Buf(raw.length / 4 + 100);
  out.bytes(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10));
  const chunk = (t: string, body: Uint8Array) => { const c = new Uint8Array(4 + body.length); c.set([...t].map((x) => x.charCodeAt(0))); c.set(body, 4); out.u32be(body.length); out.bytes(c); out.u32be(crc32(c)); };
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, w); v.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  chunk("IHDR", ihdr); chunk("IDAT", zlibSync(raw, { level: 6 })); chunk("IEND", new Uint8Array(0));
  return out.done();
}
