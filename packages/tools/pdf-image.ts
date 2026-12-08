// Image codecs for PDF work, all hand-written: PNG encode/decode, GIF and BMP decode, JPEG header parsing and a
// baseline + progressive JPEG decoder with a baseline encoder. Plus PDF image XObjects ⇄ RGB/gray rasters.
import { zlibSync } from "fflate";
import { concat, D, decodeParts, deflate, inflate, N, nm, PStr, Stream, unfilter, type Dict, type Obj, type PDF } from "./pdf-core";
import { cmyk2rgb, colorSpace, toRGB, type CS } from "./pdf-content";

/** Pixels: c = 1 (gray), 2 (gray+alpha), 3 (RGB) or 4 (RGBA), 8 bits each, rows top to bottom. */
export type Raster = { w: number; h: number; c: number; data: Uint8Array };

// ---- PNG
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
export const crc32 = (b: Uint8Array, c = -1) => { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const u32 = (v: number) => Uint8Array.of(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const chunk = (type: string, data: Uint8Array) => { const t = Uint8Array.from(type, (c) => c.charCodeAt(0)), td = concat([t, data]); return concat([u32(data.length), td, u32(crc32(td))]); };
/** PNG row filtering (per-row choice by minimum sum of absolute differences). */
export function pngFilter(data: Uint8Array, rowBytes: number, bpp: number): Uint8Array {
  const rows = data.length / rowBytes, out = new Uint8Array(rows * (rowBytes + 1)), cand = new Uint8Array(rowBytes);
  for (let y = 0; y < rows; y++) {
    const o = y * rowBytes;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      for (let x = 0; x < rowBytes; x++) {
        const v = data[o + x], a = x >= bpp ? data[o + x - bpp] : 0, b = y ? data[o - rowBytes + x] : 0, c = y && x >= bpp ? data[o - rowBytes + x - bpp] : 0;
        let p = v;
        if (f === 1) p = v - a; else if (f === 2) p = v - b; else if (f === 3) p = v - ((a + b) >> 1);
        else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = v - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
        cand[x] = p;
        const s = p & 255;
        sum += s < 128 ? s : 256 - s;
      }
      if (sum < bestSum) { bestSum = sum; out[y * (rowBytes + 1)] = f; out.set(cand, y * (rowBytes + 1) + 1); }
    }
  }
  return out;
}
export function encodePNG(r: Raster): Uint8Array {
  const type = [0, 0, 4, 2, 6][r.c];
  const ihdr = concat([u32(r.w), u32(r.h), Uint8Array.of(8, type, 0, 0, 0)]);
  return concat([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", ihdr), chunk("IDAT", zlibSync(pngFilter(r.data, r.w * r.c, r.c), { level: 9 })), chunk("IEND", new Uint8Array(0))]);
}
const rd32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
export function decodePNG(b: Uint8Array): Raster {
  if (rd32(b, 0) !== 0x89504e47) throw new Error("Not a PNG");
  let w = 0, h = 0, depth = 8, type = 0, interlace = 0, pal: Uint8Array | undefined, trns: Uint8Array | undefined;
  const idat: Uint8Array[] = [];
  for (let i = 8; i + 8 <= b.length; ) {
    const len = rd32(b, i), t = String.fromCharCode(...b.subarray(i + 4, i + 8)), d = b.subarray(i + 8, i + 8 + len);
    if (t === "IHDR") { w = rd32(d, 0); h = rd32(d, 4); depth = d[8]; type = d[9]; interlace = d[12]; }
    else if (t === "PLTE") pal = d;
    else if (t === "tRNS") trns = d;
    else if (t === "IDAT") idat.push(d);
    else if (t === "IEND") break;
    i += 12 + len;
  }
  const ch = [1, 0, 3, 1, 2, 0, 4][type], raw = inflate(concat(idat)), bppBits = ch * depth, bpp = Math.max(1, bppBits >> 3);
  const samples = new Uint16Array(w * h * ch), max = (1 << depth) - 1;
  const readPass = (src: Uint8Array, pw: number, ph: number, put: (x: number, y: number, k: number, v: number) => void) => {
    const rowBytes = Math.ceil((pw * bppBits) / 8), rows = unfilter(src, rowBytes, bpp, ph);
    for (let y = 0; y < ph; y++)
      for (let x = 0; x < pw; x++)
        for (let k = 0; k < ch; k++) {
          const bit = (x * ch + k) * depth, o = y * rowBytes;
          const v = depth === 8 ? rows[o + (bit >> 3)] : depth === 16 ? (rows[o + (bit >> 3)] << 8) | rows[o + (bit >> 3) + 1] : (rows[o + (bit >> 3)] >> (8 - depth - (bit & 7))) & max;
          put(x, y, k, v);
        }
    return ph * (rowBytes + 1);
  };
  if (!interlace) readPass(raw, w, h, (x, y, k, v) => (samples[(y * w + x) * ch + k] = v));
  else {
    let at = 0;
    for (const [x0, y0, dx, dy] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]) {
      const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy);
      if (pw > 0 && ph > 0) at += readPass(raw.subarray(at), pw, ph, (x, y, k, v) => (samples[((y0 + y * dy) * w + x0 + x * dx) * ch + k] = v));
    }
  }
  const to8 = (v: number) => (depth === 16 ? v >> 8 : type === 3 ? v : Math.round((v * 255) / max));
  if (type === 3) {
    const alpha = !!trns, out = new Uint8Array(w * h * (alpha ? 4 : 3));
    for (let i = 0; i < w * h; i++) { const p = samples[i]; out.set([pal?.[p * 3] ?? 0, pal?.[p * 3 + 1] ?? 0, pal?.[p * 3 + 2] ?? 0], i * (alpha ? 4 : 3)); if (alpha) out[i * 4 + 3] = trns![p] ?? 255; }
    return { w, h, c: alpha ? 4 : 3, data: out };
  }
  if (trns && (type === 0 || type === 2)) {
    const key = type === 0 ? [(trns[0] << 8) | trns[1]] : [0, 2, 4].map((o) => (trns![o] << 8) | trns![o + 1]), c = type === 0 ? 2 : 4, out = new Uint8Array(w * h * c);
    for (let i = 0; i < w * h; i++) { let same = true; for (let k = 0; k < ch; k++) { out[i * c + k] = to8(samples[i * ch + k]); if (samples[i * ch + k] !== key[k]) same = false; } out[i * c + ch] = same ? 0 : 255; }
    return { w, h, c, data: out };
  }
  return { w, h, c: ch, data: Uint8Array.from(samples, to8) };
}

// ---- GIF (first frame) and BMP
export function decodeGIF(b: Uint8Array): Raster {
  if (String.fromCharCode(...b.subarray(0, 3)) !== "GIF") throw new Error("Not a GIF");
  const w = b[6] | (b[7] << 8), h = b[8] | (b[9] << 8);
  let p = 13, gct: Uint8Array | undefined, trans = -1;
  if (b[10] & 0x80) { const n = 3 << ((b[10] & 7) + 1); gct = b.subarray(p, p + n); p += n; }
  const out = new Uint8Array(w * h * 4);
  while (p < b.length) {
    const t = b[p++];
    if (t === 0x21) { const label = b[p++]; if (label === 0xf9 && b[p + 1] & 1) trans = b[p + 4]; while (b[p]) p += b[p] + 1; p++; continue; }
    if (t !== 0x2c) break;
    const ix = b[p] | (b[p + 1] << 8), iy = b[p + 2] | (b[p + 3] << 8), iw = b[p + 4] | (b[p + 5] << 8), ih = b[p + 6] | (b[p + 7] << 8), fl = b[p + 8];
    p += 9;
    let ct = gct;
    if (fl & 0x80) { const n = 3 << ((fl & 7) + 1); ct = b.subarray(p, p + n); p += n; }
    const minCode = b[p++], data: number[] = [];
    while (b[p]) { for (let k = 1; k <= b[p]; k++) data.push(b[p + k]); p += b[p] + 1; }
    // LSB-first LZW
    const idx: number[] = [], clear = 1 << minCode;
    let size = minCode + 1, dict: number[][] = [], prev: number[] | null = null, bits = 0, buf = 0;
    const reset = () => { dict = Array.from({ length: clear + 2 }, (_, i) => [i]); size = minCode + 1; prev = null; };
    reset();
    for (let i = 0; i < data.length && idx.length < iw * ih; i++) {
      buf |= data[i] << bits; bits += 8;
      while (bits >= size) {
        const code = buf & ((1 << size) - 1);
        buf >>>= size; bits -= size;
        if (code === clear) { reset(); continue; }
        if (code === clear + 1) { i = data.length; break; }
        const e: number[] = code < dict.length ? dict[code] : prev ? [...prev, prev[0]] : [0];
        idx.push(...e);
        if (prev && dict.length < 4096) dict.push([...prev, e[0]]);
        if (dict.length === 1 << size && size < 12) size++;
        prev = e;
      }
    }
    const interlaced = (fl & 0x40) !== 0, rowsOrder: number[] = [];
    if (interlaced) for (const [s, d] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s; y < ih; y += d) rowsOrder.push(y);
    for (let r = 0; r < ih; r++)
      for (let x = 0; x < iw; x++) {
        const v = idx[r * iw + x] ?? 0, y = interlaced ? rowsOrder[r] : r, o = ((iy + y) * w + ix + x) * 4;
        if (ix + x >= w || iy + y >= h) continue;
        out.set([ct?.[v * 3] ?? 0, ct?.[v * 3 + 1] ?? 0, ct?.[v * 3 + 2] ?? 0, v === trans ? 0 : 255], o);
      }
    break;
  }
  return { w, h, c: 4, data: out };
}
export function decodeBMP(b: Uint8Array): Raster {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] !== 0x42 || b[1] !== 0x4d) throw new Error("Not a BMP");
  const off = dv.getUint32(10, true), w = dv.getInt32(18, true), hh = dv.getInt32(22, true), bpp = dv.getUint16(28, true), comp = dv.getUint32(30, true), hdr = dv.getUint32(14, true);
  if (comp !== 0 && comp !== 3) throw new Error("Compressed BMP isn't supported");
  const h = Math.abs(hh), stride = Math.ceil((w * bpp) / 32) * 4, out = new Uint8Array(w * h * 3), pal = b.subarray(14 + hdr);
  for (let y = 0; y < h; y++) {
    const row = off + (hh > 0 ? h - 1 - y : y) * stride;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3;
      if (bpp === 24 || bpp === 32) out.set([b[row + x * (bpp / 8) + 2], b[row + x * (bpp / 8) + 1], b[row + x * (bpp / 8)]], o);
      else if (bpp === 16) { const v = dv.getUint16(row + x * 2, true); out.set([((v >> 10) & 31) * 8, ((v >> 5) & 31) * 8, (v & 31) * 8], o); }
      else { const v = bpp === 8 ? b[row + x] : bpp === 4 ? (b[row + (x >> 1)] >> (x & 1 ? 0 : 4)) & 15 : (b[row + (x >> 3)] >> (7 - (x & 7))) & 1; out.set([pal[v * 4 + 2], pal[v * 4 + 1], pal[v * 4]], o); }
    }
  }
  return { w, h, c: 3, data: out };
}

// ---- JPEG
export type JpegInfo = { w: number; h: number; comps: number; progressive: boolean; adobe: number };
export function jpegInfo(b: Uint8Array): JpegInfo {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error("Not a JPEG");
  let adobe = -1;
  for (let i = 2; i + 4 < b.length; ) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m === 0xee && b[i + 4] === 0x41 && b[i + 5] === 0x64) adobe = b[i + 15] ?? 0;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9], progressive: m === 0xc2 || m === 0xc6, adobe };
    i += 2 + len;
  }
  throw new Error("JPEG has no frame header");
}

const ZZ = Int32Array.from([0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]);
type Huff = { lookup: Map<number, number> };
type Comp = { id: number; h: number; v: number; tq: number; bw: number; bh: number; coef: Int16Array; dc: Huff | null; ac: Huff | null; pred: number };
function buildHuff(counts: Uint8Array, syms: Uint8Array): Huff {
  const lookup = new Map<number, number>();
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) { for (let i = 0; i < counts[len - 1]; i++) lookup.set((len << 16) | code++, syms[k++]); code <<= 1; }
  return { lookup };
}
const COS = Array.from({ length: 64 }, (_, i) => { const x = i >> 3, u = i & 7; return Math.cos(((2 * x + 1) * u * Math.PI) / 16) * (u ? 1 : Math.SQRT1_2) / 2; });
function idct(inp: Float64Array, out: Uint8Array, o: number, stride: number) {
  const t = new Float64Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let s = 0; for (let u = 0; u < 8; u++) s += COS[x * 8 + u] * inp[y * 8 + u]; t[y * 8 + x] = s; }
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { let s = 0; for (let v = 0; v < 8; v++) s += COS[y * 8 + v] * t[v * 8 + x]; const r = Math.round(s + 128); out[o + y * stride + x] = r < 0 ? 0 : r > 255 ? 255 : r; }
}

/** Decode a baseline or progressive JPEG to gray, RGB or CMYK (c = 4, un-inverted ink values). */
export function decodeJPEG(b: Uint8Array): Raster {
  const qt: Int32Array[] = [], dcT: Huff[] = [], acT: Huff[] = [];
  let comps: Comp[] = [], w = 0, h = 0, progressive = false, restart = 0, adobe = -1, mcux = 0, mcuy = 0, hmax = 1, vmax = 1, eobrun = 0;
  let p = 2;
  const u16 = () => ((b[p++] << 8) | b[p++]);
  while (p < b.length) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1];
    p += 2;
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { if (m === 0xff) p--; continue; }
    if (m === 0xd9) break;
    const start = p, len = u16(), end = start + len;
    if (m === 0xdb) while (p < end) { const pq = b[p] >> 4, tq = b[p++] & 15, t = new Int32Array(64); for (let i = 0; i < 64; i++) t[ZZ[i]] = pq ? u16() : b[p++]; qt[tq] = t; }
    else if (m === 0xc4) while (p < end) { const tc = b[p] >> 4, th = b[p++] & 15, counts = b.subarray(p, p + 16); p += 16; const n = counts.reduce((a, x) => a + x, 0), t = buildHuff(counts, b.subarray(p, p + n)); p += n; (tc ? acT : dcT)[th] = t; }
    else if (m === 0xdd) restart = u16();
    else if (m === 0xee) adobe = b[p + 11] ?? 0;
    else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      progressive = m === 0xc2; p++; h = u16(); w = u16();
      const n = b[p++];
      comps = [];
      for (let i = 0; i < n; i++) comps.push({ id: b[p], h: b[p + 1] >> 4, v: b[p + 1] & 15, tq: b[p + 2], bw: 0, bh: 0, coef: new Int16Array(0), dc: null, ac: null, pred: 0 }), (p += 3);
      hmax = Math.max(...comps.map((c) => c.h)); vmax = Math.max(...comps.map((c) => c.v));
      mcux = Math.ceil(w / (8 * hmax)); mcuy = Math.ceil(h / (8 * vmax));
      for (const c of comps) { c.bw = mcux * c.h; c.bh = mcuy * c.v; c.coef = new Int16Array(c.bw * c.bh * 64); }
    } else if (m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) throw new Error("Lossless/arithmetic JPEG isn't supported");
    else if (m === 0xda) {
      const ns = b[p++], sc: Comp[] = [];
      for (let i = 0; i < ns; i++) { const c = comps.find((x) => x.id === b[p])!; c.dc = dcT[b[p + 1] >> 4]; c.ac = acT[b[p + 1] & 15]; sc.push(c); p += 2; }
      const ss = b[p++], se = b[p++], ah = b[p] >> 4, al = b[p++] & 15;
      p = scan(sc, ss, se, ah, al);
      continue;
    }
    p = end;
  }
  // bit reader + scan decoding
  function scan(sc: Comp[], ss: number, se: number, ah: number, al: number): number {
    let bitBuf = 0, bitCnt = 0;
    const bit = () => {
      if (!bitCnt) {
        if (p >= b.length) return 0;
        const v = b[p];
        if (v === 0xff) { if (b[p + 1] !== 0) return 0; p += 2; } else p++;
        bitBuf = v; bitCnt = 8;
      }
      return (bitBuf >> --bitCnt) & 1;
    };
    const recv = (n: number) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | bit(); return v; };
    const ext = (v: number, n: number) => (n && v < 1 << (n - 1) ? v - (1 << n) + 1 : v);
    const huff = (t: Huff | null) => { let code = 0; for (let len = 1; len <= 16; len++) { code = (code << 1) | bit(); const s = t?.lookup.get((len << 16) | code); if (s !== undefined) return s; } return 0; };
    const block = (c: Comp, row: number, col: number) => {
      const o = (row * c.bw + col) * 64, z = c.coef;
      if (!progressive) {
        const t = huff(c.dc), d = t ? ext(recv(t), t) : 0;
        z[o] = c.pred += d;
        for (let k = 1; k < 64; ) { const rs = huff(c.ac), s = rs & 15, r = rs >> 4; if (!s) { if (r === 15) { k += 16; continue; } break; } k += r; if (k > 63) break; z[o + ZZ[k]] = ext(recv(s), s); k++; }
        return;
      }
      if (ss === 0) {
        if (!ah) { const t = huff(c.dc), d = t ? ext(recv(t), t) : 0; c.pred += d; z[o] = c.pred << al; }
        else if (bit()) z[o] |= 1 << al;
        return;
      }
      if (!ah) {
        if (eobrun > 0) { eobrun--; return; }
        for (let k = ss; k <= se; ) {
          const rs = huff(c.ac), s = rs & 15, r = rs >> 4;
          if (!s) { if (r < 15) { eobrun = (1 << r) - 1 + (r ? recv(r) : 0); break; } k += 16; continue; }
          k += r;
          if (k > 63) break;
          z[o + ZZ[k]] = ext(recv(s), s) * (1 << al);
          k++;
        }
        return;
      }
      // AC refinement (as libjpeg's decode_mcu_AC_refine)
      let k = ss;
      const p1 = 1 << al, m1 = -1 << al;
      const refine = (zi: number) => { if (z[zi] !== 0 && bit() && (z[zi] & p1) === 0) z[zi] += z[zi] >= 0 ? p1 : m1; };
      if (eobrun <= 0)
        for (; k <= se; k++) {
          const rs = huff(c.ac), s = rs & 15;
          let r = rs >> 4, val = 0;
          if (s) val = bit() ? p1 : m1;
          else if (r !== 15) { eobrun = (1 << r) + (r ? recv(r) : 0); break; }
          while (k <= se) { const zi = o + ZZ[k]; if (z[zi] !== 0) refine(zi); else if (--r < 0) break; k++; }
          if (val && k <= se) z[o + ZZ[k]] = val;
        }
      if (eobrun > 0) { for (; k <= se; k++) refine(o + ZZ[k]); eobrun--; }
    };
    const single = sc.length === 1;
    const total = single ? Math.ceil(Math.ceil((w * sc[0].h) / hmax) / 8) * Math.ceil(Math.ceil((h * sc[0].v) / vmax) / 8) : mcux * mcuy;
    eobrun = 0;
    for (const c of sc) c.pred = 0;
    for (let n = 0; n < total; n++) {
      if (restart && n && n % restart === 0) {
        bitCnt = 0;
        while (p < b.length && !(b[p] === 0xff && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7)) p++;
        p += 2; eobrun = 0;
        for (const c of sc) c.pred = 0;
      }
      if (single) { const c = sc[0], bpr = Math.ceil(Math.ceil((w * c.h) / hmax) / 8); block(c, Math.floor(n / bpr), n % bpr); }
      else { const my = Math.floor(n / mcux), mx = n % mcux; for (const c of sc) for (let v = 0; v < c.v; v++) for (let u = 0; u < c.h; u++) block(c, my * c.v + v, mx * c.h + u); }
    }
    while (p < b.length && !(b[p] === 0xff && b[p + 1] !== 0 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7))) p++;
    return p;
  }
  if (!comps.length) throw new Error("JPEG has no image data");
  // dequantize + IDCT per component plane
  const planes = comps.map((c) => {
    const pw = c.bw * 8, plane = new Uint8Array(pw * c.bh * 8), q = qt[c.tq] ?? new Int32Array(64).fill(1), blk = new Float64Array(64);
    for (let by = 0; by < c.bh; by++) for (let bx = 0; bx < c.bw; bx++) { const o = (by * c.bw + bx) * 64; for (let i = 0; i < 64; i++) blk[i] = c.coef[o + i] * q[i]; idct(blk, plane, by * 8 * pw + bx * 8, pw); }
    return { plane, pw, sx: c.h / hmax, sy: c.v / vmax };
  });
  const nc = comps.length, out = new Uint8Array(w * h * (nc === 4 ? 4 : nc === 1 ? 1 : 3));
  const transform = nc === 3 ? adobe !== 0 : nc === 4 ? adobe === 2 : false;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = planes.map((pl) => pl.plane[Math.floor(y * pl.sy) * pl.pw + Math.floor(x * pl.sx)]);
      const o = (y * w + x) * (nc === 4 ? 4 : nc === 1 ? 1 : 3);
      if (nc === 1) { out[o] = v[0]; continue; }
      let [r, g, bl] = v;
      if (transform) { const Y = v[0], cb = v[1] - 128, cr = v[2] - 128; r = Y + 1.402 * cr; g = Y - 0.344136 * cb - 0.714136 * cr; bl = Y + 1.772 * cb; }
      out[o] = clamp8(r); out[o + 1] = clamp8(g); out[o + 2] = clamp8(bl);
      if (nc === 4) out[o + 3] = v[3];
    }
  return { w, h, c: nc === 4 ? 4 : nc === 1 ? 1 : 3, data: out };
}
const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

// Baseline JPEG encoder (standard Annex K tables, 4:4:4).
const STD_Q_L = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const STD_Q_C = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...new Array(32).fill(99)];
const H_DC_L = [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
const H_DC_C = [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
const H_AC_L = [[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d], "01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa"] as const;
const H_AC_C = [[0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77], "000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa"] as const;
const symsOf = (s: string | readonly number[]) => (typeof s === "string" ? Array.from({ length: s.length / 2 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16)) : [...s]);
function encTable(counts: readonly number[], syms: number[]) { const t = new Map<number, [number, number]>(); let code = 0, k = 0; for (let len = 1; len <= 16; len++) { for (let i = 0; i < counts[len - 1]; i++) t.set(syms[k++], [code++, len]); code <<= 1; } return t; }

/** Encode gray (c=1) or RGB (c=3) pixels as a baseline JPEG. */
export function encodeJPEG(r: Raster, quality = 80): Uint8Array {
  const gray = r.c === 1, q = quality < 50 ? 5000 / Math.max(1, quality) : 200 - quality * 2;
  const scaleQ = (t: number[]) => t.map((v) => Math.min(255, Math.max(1, Math.floor((v * q + 50) / 100))));
  const ql = scaleQ(STD_Q_L), qc = scaleQ(STD_Q_C);
  const tabs = [[H_DC_L, H_AC_L], [H_DC_C, H_AC_C]].map(([dc, ac]) => [encTable(dc[0] as number[], symsOf(dc[1] as number[])), encTable(ac[0] as readonly number[], symsOf(ac[1]))]);
  const out: number[] = [0xff, 0xd8];
  const seg = (m: number, data: number[]) => out.push(0xff, m, (data.length + 2) >> 8, (data.length + 2) & 255, ...data);
  seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  seg(0xdb, [0, ...ZZ_ORDER(ql), ...(gray ? [] : [1, ...ZZ_ORDER(qc)])]);
  const nc = gray ? 1 : 3;
  seg(0xc0, [8, r.h >> 8, r.h & 255, r.w >> 8, r.w & 255, nc, ...(gray ? [1, 0x11, 0] : [1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1])]);
  const dht = (cls: number, id: number, t: readonly (readonly number[] | string)[]) => [cls * 16 + id, ...(t[0] as number[]), ...symsOf(t[1] as string)];
  seg(0xc4, [...dht(0, 0, H_DC_L), ...dht(1, 0, H_AC_L), ...(gray ? [] : [...dht(0, 1, H_DC_C), ...dht(1, 1, H_AC_C)])]);
  seg(0xda, [nc, ...(gray ? [1, 0] : [1, 0, 2, 0x11, 3, 0x11]), 0, 63, 0]);
  let buf = 0, cnt = 0;
  const put = (code: number, len: number) => { for (let i = len - 1; i >= 0; i--) { buf = (buf << 1) | ((code >> i) & 1); if (++cnt === 8) { out.push(buf); if (buf === 0xff) out.push(0); buf = 0; cnt = 0; } } };
  const cat = (v: number) => { let a = Math.abs(v), n = 0; while (a) n++, (a >>= 1); return n; };
  const preds = [0, 0, 0], blk = new Float64Array(64), coef = new Int32Array(64);
  for (let by = 0; by < r.h; by += 8)
    for (let bx = 0; bx < r.w; bx += 8)
      for (let ci = 0; ci < nc; ci++) {
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) {
            const o = (Math.min(by + y, r.h - 1) * r.w + Math.min(bx + x, r.w - 1)) * r.c;
            const R = r.data[o], G = r.data[o + (gray ? 0 : 1)], B = r.data[o + (gray ? 0 : 2)];
            blk[y * 8 + x] = (gray ? R : ci === 0 ? 0.299 * R + 0.587 * G + 0.114 * B : ci === 1 ? -0.168736 * R - 0.331264 * G + 0.5 * B + 128 : 0.5 * R - 0.418688 * G - 0.081312 * B + 128) - 128;
          }
        const qt = ci ? qc : ql;
        for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { let s = 0; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) s += blk[y * 8 + x] * COS[x * 8 + u] * COS[y * 8 + v]; coef[v * 8 + u] = Math.round(s / qt[v * 8 + u]); }
        const [dcT, acT] = tabs[ci ? 1 : 0], d = coef[0] - preds[ci];
        preds[ci] = coef[0];
        const dn = cat(d), dcc = dcT.get(dn)!;
        put(dcc[0], dcc[1]);
        if (dn) put(d < 0 ? d - 1 + (1 << dn) : d, dn);
        let run = 0;
        for (let k = 1; k < 64; k++) {
          const v = coef[ZZ[k]];
          if (!v) { run++; continue; }
          while (run > 15) { const z = acT.get(0xf0)!; put(z[0], z[1]); run -= 16; }
          const n = cat(v), c = acT.get((run << 4) | n)!;
          put(c[0], c[1]); put(v < 0 ? v - 1 + (1 << n) : v, n);
          run = 0;
        }
        if (run) { const e = acT.get(0)!; put(e[0], e[1]); }
      }
  if (cnt) put((1 << (8 - cnt)) - 1, 8 - cnt);
  out.push(0xff, 0xd9);
  return Uint8Array.from(out);
}
function ZZ_ORDER(t: number[]) { return Array.from({ length: 64 }, (_, i) => t[ZZ[i]]); }

// ---- PDF image XObjects ⇄ rasters
export type ImageInfo = { w: number; h: number; bpc: number; cs: CS; filters: string[]; mask: boolean };
export function imageInfo(pdf: PDF, d: Dict, res?: Dict): ImageInfo {
  const g = (a: string, b: string) => d.get(a) ?? d.get(b);
  const mask = pdf.r(g("ImageMask", "IM")) === true, { filters } = { filters: [...(Array.isArray(pdf.r(g("Filter", "F"))) ? (pdf.r(g("Filter", "F")) as Obj[]) : [pdf.r(g("Filter", "F"))])].map((f) => nm(f) ?? "").filter(Boolean) };
  return { w: pdf.n(g("Width", "W")), h: pdf.n(g("Height", "H")), bpc: mask ? 1 : pdf.n(g("BitsPerComponent", "BPC"), 8), cs: mask ? { kind: "DeviceGray", n: 1 } : colorSpace(pdf, g("ColorSpace", "CS") ?? N("DeviceGray"), res), filters, mask };
}
/** Decode a PDF image to gray/RGB pixels (null when the codec isn't supported: JPX, JBIG2, CCITT). */
export function imageRaster(pdf: PDF, s: Stream, res?: Dict): Raster | null {
  const info = imageInfo(pdf, s.dict, res), { data, rest } = decodeParts(s, pdf), { w, h } = info;
  if (!w || !h) return null;
  if (rest.length) {
    if (rest[0] !== "DCTDecode") return null;
    const j = decodeJPEG(data);
    if (j.c !== 4) return j;
    const inv = jpegInfo(data).adobe >= 0, out = new Uint8Array(j.w * j.h * 3);
    for (let i = 0; i < j.w * j.h; i++) { const k = (v: number) => (inv ? 255 - j.data[i * 4 + v] : j.data[i * 4 + v]) / 255; out.set(cmyk2rgb(k(0), k(1), k(2), k(3)).map((v) => Math.round(v * 255)), i * 3); }
    return { w: j.w, h: j.h, c: 3, data: out };
  }
  const bpc = info.bpc, n = info.mask ? 1 : info.cs.n || 1, row = Math.ceil((w * n * bpc) / 8), max = (1 << bpc) - 1;
  const dec = pdf.a(s.dict.get("Decode") ?? s.dict.get("D")).map((x) => pdf.n(x));
  const gray = info.cs.kind === "DeviceGray" || info.cs.kind === "CalGray" || info.mask || (info.cs.kind === "ICCBased" && n === 1);
  const out = new Uint8Array(w * h * (gray ? 1 : 3)), comp = new Array<number>(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < n; k++) {
        const bit = (x * n + k) * bpc, o = y * row + (bit >> 3);
        let v = bpc === 8 ? data[o] : bpc === 16 ? data[o] : (data[o] >> (8 - bpc - (bit & 7))) & max;
        v = (v ?? 0) / (bpc === 16 ? 255 : max);
        if (dec.length >= 2 * (k + 1)) v = dec[2 * k] + v * (dec[2 * k + 1] - dec[2 * k]);
        else if (info.cs.kind === "Indexed") v = v * (bpc === 16 ? 255 : max);
        comp[k] = v;
      }
      if (info.mask) { out[y * w + x] = comp[0] > 0.5 ? 255 : 0; continue; }
      if (info.cs.kind === "Indexed" && dec.length >= 2) comp[0] = Math.round(comp[0]);
      const rgb = toRGB(info.cs, comp);
      if (gray) out[y * w + x] = Math.round(rgb[0] * 255);
      else out.set([Math.round(rgb[0] * 255), Math.round(rgb[1] * 255), Math.round(rgb[2] * 255)], (y * w + x) * 3);
    }
  return { w, h, c: gray ? 1 : 3, data: out };
}

/** Image XObject (plus soft mask) for an image file: JPEG passes through; PNG/GIF/BMP become Flate. */
export function imageXObject(bytes: Uint8Array): { img: Stream; smask?: Stream; w: number; h: number } {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const j = jpegInfo(bytes);
    const cs = j.comps === 1 ? "DeviceGray" : j.comps === 4 ? "DeviceCMYK" : "DeviceRGB";
    return { w: j.w, h: j.h, img: new Stream(D({ Type: N("XObject"), Subtype: N("Image"), Width: j.w, Height: j.h, ColorSpace: N(cs), BitsPerComponent: 8, Filter: N("DCTDecode"), Decode: j.comps === 4 && j.adobe >= 0 ? [1, 0, 1, 0, 1, 0, 1, 0] : undefined }), bytes) };
  }
  const r = bytes[0] === 0x89 && bytes[1] === 0x50 ? decodePNG(bytes) : bytes[0] === 0x47 && bytes[1] === 0x49 ? decodeGIF(bytes) : bytes[0] === 0x42 && bytes[1] === 0x4d ? decodeBMP(bytes) : null;
  if (!r) throw new Error("Unsupported image (use JPEG, PNG, GIF or BMP)");
  return rasterXObject(r);
}
/** Raster → Flate image XObject (alpha becomes an SMask; fully opaque alpha is dropped). */
export function rasterXObject(r: Raster): { img: Stream; smask?: Stream; w: number; h: number } {
  const alpha = r.c === 2 || r.c === 4, cc = alpha ? r.c - 1 : r.c, n = r.w * r.h, col = new Uint8Array(n * cc), a = new Uint8Array(n);
  let opaque = true;
  for (let i = 0; i < n; i++) { for (let k = 0; k < cc; k++) col[i * cc + k] = r.data[i * r.c + k]; if (alpha) { a[i] = r.data[i * r.c + cc]; if (a[i] !== 255) opaque = false; } }
  const flate = (data: Uint8Array, c: number) => ({ Filter: N("FlateDecode"), DecodeParms: D({ Predictor: 15, Colors: c, BitsPerComponent: 8, Columns: r.w }), raw: deflate(pngFilter(data, r.w * c, c)) });
  const mk = (data: Uint8Array, c: number, cs: string) => { const f = flate(data, c); return new Stream(D({ Type: N("XObject"), Subtype: N("Image"), Width: r.w, Height: r.h, ColorSpace: N(cs), BitsPerComponent: 8, Filter: f.Filter, DecodeParms: f.DecodeParms }), f.raw); };
  return { w: r.w, h: r.h, img: mk(col, cc, cc === 1 ? "DeviceGray" : "DeviceRGB"), smask: alpha && !opaque ? mk(a, 1, "DeviceGray") : undefined };
}
/** Average-downsample by an integer factor. */
export function downsample(r: Raster, f: number): Raster {
  const w = Math.max(1, Math.floor(r.w / f)), h = Math.max(1, Math.floor(r.h / f)), out = new Uint8Array(w * h * r.c);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < r.c; k++) { let s = 0; for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) s += r.data[((y * f + j) * r.w + x * f + i) * r.c + k]; out[(y * w + x) * r.c + k] = Math.round(s / (f * f)); }
  return { w, h, c: r.c, data: out };
}
export const toGray = (r: Raster): Raster => r.c === 1 ? r : { w: r.w, h: r.h, c: 1, data: Uint8Array.from({ length: r.w * r.h }, (_, i) => Math.round(0.299 * r.data[i * r.c] + 0.587 * r.data[i * r.c + 1] + 0.114 * r.data[i * r.c + 2])) };
export const strOf = (b: Uint8Array) => new PStr(b);
