// PNG: decode via fast-png (plus the one case it misses); our encoder picks the smallest lossless kind and filters rows
// (fast-png writes unfiltered only), with chunks and CRC. zlib via fflate.
import { UserError } from "@utopia/util/say";
import { convertIndexedToRgb, decode, type DecodedPng } from "fast-png";
import { unzlibSync, zlibSync } from "fflate";
import { ascii, be16, be32, Buf, concat, newImg, opaque, type Img } from "./image-core";

export const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
export const crc32 = (b: Uint8Array, s = 0, e = b.length, c = -1) => { for (let i = s; i < e; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

export type Chunk = { type: string; data: Uint8Array };
export const isPng = (b: Uint8Array) => PNG_SIG.every((v, i) => b[i] === v);
export function pngChunks(b: Uint8Array): Chunk[] {
  if (!isPng(b)) throw new UserError("Not a PNG");
  const out: Chunk[] = [];
  for (let o = 8; o + 8 <= b.length; ) {
    const len = be32(b, o), type = ascii(b, o + 4, 4);
    if (o + 12 + len > b.length) throw new UserError("PNG is truncated");
    out.push({ type, data: b.subarray(o + 8, o + 8 + len) });
    o += 12 + len;
    if (type === "IEND") break;
  }
  return out;
}
export function writeChunks(chunks: Chunk[]): Uint8Array {
  const w = new Buf().bytes(PNG_SIG);
  for (const c of chunks) { w.u32(c.data.length).str(c.type).bytes(c.data); w.u32(crc32(w.b, w.n - c.data.length - 4, w.n)); }
  return w.done();
}

const CHANNELS = [1, 0, 3, 1, 2, 0, 4];
const paeth = (a: number, b: number, c: number) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

export type PngHeader = { w: number; h: number; depth: number; type: number; interlace: number };
export const pngHeader = (b: Uint8Array): PngHeader => { const h = pngChunks(b).find((c) => c.type === "IHDR")!.data; return { w: be32(h, 0), h: be32(h, 4), depth: h[8], type: h[9], interlace: h[12] }; };

/** fast-png can't read interlaced PNGs below 8 bits (grey or palette): unfilter the Adam7 passes here into 8-bit samples. */
function lowBitAdam7(b: Uint8Array, { w, h, depth: bd, type }: PngHeader): DecodedPng {
  const chunks = pngChunks(b), raw = unzlibSync(concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data))), data = new Uint8Array(w * h);
  const plte = chunks.find((c) => c.type === "PLTE")?.data, trns = chunks.find((c) => c.type === "tRNS")?.data, max = (1 << bd) - 1, grey = (v: number) => (type ? v : Math.round((v * 255) / max));
  let pos = 0;
  for (const [x0, y0, dx, dy] of ADAM7) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy), stride = Math.ceil((pw * bd) / 8);
    if (pw <= 0 || ph <= 0) continue;
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++, pos += stride + 1) {
      const f = raw[pos], cur = raw.slice(pos + 1, pos + 1 + stride);
      for (let x = 0; x < stride; x++) { const a = x ? cur[x - 1] : 0, up = prev[x]; cur[x] += f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? paeth(a, up, x ? prev[x - 1] : 0) : 0; }
      for (let x = 0; x < pw; x++) data[(y0 + y * dy) * w + x0 + x * dx] = grey((cur[(x * bd) >> 3] >> (8 - bd - ((x * bd) & 7))) & max);
      prev = cur;
    }
  }
  const palette = plte && Array.from({ length: plte.length / 3 }, (_, i) => [plte[i * 3], plte[i * 3 + 1], plte[i * 3 + 2], trns?.[i] ?? 255]);
  return { width: w, height: h, depth: 8, channels: 1, data, text: {}, palette, transparency: trns && !type ? Uint16Array.of(grey(be16(trns, 0))) : undefined };
}

/** Any PNG → 8-bit RGBA, decoded by fast-png. */
export function decodePng(b: Uint8Array): Img {
  const hd = pngHeader(b), p = hd.interlace && hd.depth < 8 ? lowBitAdam7(b, hd) : decode(b), { width: w, height: h, depth: bd, channels: ch, palette, transparency: key } = p, im = newImg(w, h), d = im.d;
  if (palette) { const rgb = convertIndexedToRgb(p), k = palette[0].length; for (let i = 0; i < w * h; i++) d.set(k === 4 ? rgb.subarray(i * 4, i * 4 + 4) : [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], 255], i * 4); return im; }
  const src = p.data, stride = Math.ceil((w * ch * bd) / 8), max = 2 ** bd - 1;
  const raw = (y: number, i: number) => (bd >= 8 ? src[y * w * ch + i] : (src[y * stride + ((i * bd) >> 3)] >> (8 - bd - ((i * bd) & 7))) & max);
  const keyed = (y: number, s: number) => !!key?.length && [...key].every((k, c) => raw(y, s + c) === k);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = x * ch, o = (y * w + x) * 4, v = (c: number) => (bd === 16 ? raw(y, s + c) >> 8 : (raw(y, s + c) * 255) / max);
      d[o] = v(0); d[o + 1] = v(ch < 3 ? 0 : 1); d[o + 2] = v(ch < 3 ? 0 : 2); d[o + 3] = ch === 2 || ch === 4 ? v(ch - 1) : keyed(y, s) ? 0 : 255;
    }
  return im;
}

/** Filter rows: "adaptive" picks per row the filter with the smallest sum of |bytes|; a number forces one filter. */
export function filterRows(raw: Uint8Array, h: number, stride: number, bpp: number, mode: "adaptive" | number): Uint8Array {
  const out = new Uint8Array(h * (stride + 1)), tmp = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const r = y * stride, p = r - stride, o = y * (stride + 1);
    let bestF = 0, best = Infinity;
    for (let f = 0; f < 5; f++) {
      if (mode !== "adaptive" && f !== mode) continue;
      let s = 0;
      for (let x = 0; x < stride; x++) {
        const v = raw[r + x], a = x >= bpp ? raw[r + x - bpp] : 0, up = y ? raw[p + x] : 0, c = y && x >= bpp ? raw[p + x - bpp] : 0;
        const t = (f === 0 ? v : f === 1 ? v - a : f === 2 ? v - up : f === 3 ? v - ((a + up) >> 1) : v - paeth(a, up, c)) & 255;
        tmp[x] = t; s += t < 128 ? t : 256 - t;
      }
      if (s < best) { best = s; bestF = f; out.set(tmp, o + 1); }
    }
    out[o] = bestF;
  }
  return out;
}

export type PngOpts = { level?: number; dpi?: number; effort?: number; text?: Record<string, string> };

/** Encode RGBA as the smallest lossless PNG kind: palette (≤256 colours), grey, grey+alpha, RGB or RGBA. */
export function encodePng(im: Img, o: PngOpts = {}): Uint8Array {
  const d = im.d, n = im.w * im.h, isOpaque = opaque(im);
  let gray = true;
  for (let i = 0; i < d.length && gray; i += 4) gray = d[i] === d[i + 1] && d[i] === d[i + 2];
  const seen = new Map<number, number>(), u = new Uint32Array(d.buffer, d.byteOffset, n);
  for (let i = 0; i < n && seen.size <= 256; i++) if (!seen.has(u[i])) seen.set(u[i], seen.size);
  if (seen.size <= 256 && !(gray && isOpaque && seen.size > 16)) {
    const colors = new Uint8Array(seen.size * 4);
    for (const [c, i] of seen) (colors[i * 4] = c & 255), (colors[i * 4 + 1] = (c >> 8) & 255), (colors[i * 4 + 2] = (c >> 16) & 255), (colors[i * 4 + 3] = c >>> 24);
    const idx = new Uint8Array(n);
    for (let i = 0; i < n; i++) idx[i] = seen.get(u[i])!;
    return encodeIndexed(im.w, im.h, idx, colors, o);
  }
  const ct = gray ? (isOpaque ? 0 : 4) : isOpaque ? 2 : 6, ch = CHANNELS[ct], raw = new Uint8Array(n * ch);
  for (let i = 0, j = 0; i < n; i++) {
    const s = i * 4;
    if (ch === 1) raw[j++] = d[s];
    else if (ch === 2) (raw[j++] = d[s]), (raw[j++] = d[s + 3]);
    else { raw[j++] = d[s]; raw[j++] = d[s + 1]; raw[j++] = d[s + 2]; if (ch === 4) raw[j++] = d[s + 3]; }
  }
  return assemble(im.w, im.h, 8, ct, raw, im.w * ch, ch, [], o);
}

/** Encode palette indices (colors = RGBA × n ≤ 256) at the smallest bit depth that fits. */
export function encodeIndexed(w: number, h: number, idx: Uint8Array, colors: Uint8Array, o: PngOpts = {}): Uint8Array {
  const n = colors.length / 4, bd = n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8, stride = Math.ceil((w * bd) / 8), raw = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const bit = x * bd; raw[y * stride + (bit >> 3)] |= idx[y * w + x] << (8 - bd - (bit & 7)); }
  const plte = new Uint8Array(n * 3);
  let lastAlpha = -1;
  for (let i = 0; i < n; i++) { plte.set(colors.subarray(i * 4, i * 4 + 3), i * 3); if (colors[i * 4 + 3] !== 255) lastAlpha = i; }
  const extra: Chunk[] = [{ type: "PLTE", data: plte }];
  if (lastAlpha >= 0) extra.push({ type: "tRNS", data: Uint8Array.from({ length: lastAlpha + 1 }, (_, i) => colors[i * 4 + 3]) });
  return assemble(w, h, bd, 3, raw, stride, 1, extra, { ...o, unfiltered: true });
}

/** 8-bit grey (ch 1) or RGBA (ch 4) bytes as an unfiltered PNG. */
export const rawPng = (w: number, h: number, px: Uint8Array, ch: 1 | 4 = 4, level = 6) => assemble(w, h, 8, ch === 1 ? 0 : 6, px, w * ch, ch, [], { level, unfiltered: true });

export function assemble(w: number, h: number, bd: number, ct: number, raw: Uint8Array, stride: number, bpp: number, extra: Chunk[], o: PngOpts & { unfiltered?: boolean }): Uint8Array {
  const level = (o.level ?? 6) as 6;
  // Palette and low-bit images compress best unfiltered; effort ≥ 2 tries every strategy and keeps the smallest.
  const modes: ("adaptive" | number)[] = (o.effort ?? 0) >= 2 ? ["adaptive", 0, 1, 2, 4] : [o.unfiltered || bd < 8 ? 0 : "adaptive"];
  let idat: Uint8Array | undefined;
  for (const m of modes) { const z = zlibSync(filterRows(raw, h, stride, bpp, m), { level }); if (!idat || z.length < idat.length) idat = z; }
  const ihdr = new Buf().u32(w).u32(h).u8(bd).u8(ct).u8(0).u8(0).u8(0).done();
  const chunks: Chunk[] = [{ type: "IHDR", data: ihdr }, ...extra];
  if (o.dpi) { const ppm = Math.round(o.dpi / 0.0254); chunks.push({ type: "pHYs", data: new Buf().u32(ppm).u32(ppm).u8(1).done() }); }
  for (const [k, v] of Object.entries(o.text ?? {})) chunks.push({ type: "tEXt", data: new Buf().str(k).u8(0).str(v).done() });
  chunks.push({ type: "IDAT", data: idat! }, { type: "IEND", data: new Uint8Array() });
  return writeChunks(chunks);
}
