// PNG: chunks, CRC, the five row filters, Adam7 interlace, every colour type and bit depth. zlib via fflate.
import { unzlibSync, zlibSync } from "fflate";
import { ascii, be32, Buf, concat, newImg, opaque, type Img } from "./image-core";

export const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
export const crc32 = (b: Uint8Array, s = 0, e = b.length, c = -1) => { for (let i = s; i < e; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };

export type Chunk = { type: string; data: Uint8Array };
export const isPng = (b: Uint8Array) => PNG_SIG.every((v, i) => b[i] === v);
export function pngChunks(b: Uint8Array): Chunk[] {
  if (!isPng(b)) throw new Error("Not a PNG");
  const out: Chunk[] = [];
  for (let o = 8; o + 8 <= b.length; ) {
    const len = be32(b, o), type = ascii(b, o + 4, 4);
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

export function decodePng(b: Uint8Array): Img {
  const chunks = pngChunks(b), hd = chunks.find((c) => c.type === "IHDR")?.data;
  if (!hd) throw new Error("PNG has no header");
  const w = be32(hd, 0), h = be32(hd, 4), bd = hd[8], ct = hd[9], il = hd[12], ch = CHANNELS[ct];
  if (!ch || ![1, 2, 4, 8, 16].includes(bd)) throw new Error(`Unsupported PNG (colour type ${ct}, depth ${bd})`);
  const plte = chunks.find((c) => c.type === "PLTE")?.data, trns = chunks.find((c) => c.type === "tRNS")?.data;
  const raw = unzlibSync(concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const im = newImg(w, h), bpp = Math.max(1, (ch * bd) >> 3), max = (1 << Math.min(bd, 8)) - 1;
  const key = trns && (ct === 0 || ct === 2) ? Array.from({ length: ct ? 3 : 1 }, (_, i) => (trns[i * 2] << 8) | trns[i * 2 + 1]) : null;
  let pos = 0;
  for (const [x0, y0, dx, dy] of il ? ADAM7 : [[0, 0, 1, 1]]) {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy);
    if (pw <= 0 || ph <= 0) continue;
    const stride = Math.ceil((pw * ch * bd) / 8);
    let prev = new Uint8Array(stride), cur = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[pos++];
      for (let x = 0; x < stride; x++) {
        const v = raw[pos + x], a = x >= bpp ? cur[x - bpp] : 0, up = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
        cur[x] = f === 0 ? v : f === 1 ? v + a : f === 2 ? v + up : f === 3 ? v + ((a + up) >> 1) : v + paeth(a, up, c);
      }
      pos += stride;
      const sample = bd === 8 ? (i: number) => cur[i] : bd === 16 ? (i: number) => cur[i * 2] : (i: number) => (cur[(i * bd) >> 3] >> (8 - bd - ((i * bd) & 7))) & max;
      const sample16 = bd === 16 ? (i: number) => (cur[i * 2] << 8) | cur[i * 2 + 1] : sample;
      for (let x = 0; x < pw; x++) {
        const o = (((y0 + y * dy) * w) + x0 + x * dx) * 4, s = x * ch, d = im.d;
        if (ct === 3) { const p = sample(x); if (plte) (d[o] = plte[p * 3], d[o + 1] = plte[p * 3 + 1], d[o + 2] = plte[p * 3 + 2]); d[o + 3] = trns && p < trns.length ? trns[p] : 255; continue; }
        const scale = (v: number) => (bd < 8 ? (v * 255) / max : v);
        if (ct === 0 || ct === 4) { const g = scale(sample(s)); d[o] = d[o + 1] = d[o + 2] = g; d[o + 3] = ct === 4 ? sample(s + 1) : key && sample16(s) === key[0] ? 0 : 255; }
        else { d[o] = sample(s); d[o + 1] = sample(s + 1); d[o + 2] = sample(s + 2); d[o + 3] = ct === 6 ? sample(s + 3) : key && sample16(s) === key[0] && sample16(s + 1) === key[1] && sample16(s + 2) === key[2] ? 0 : 255; }
      }
      [prev, cur] = [cur, prev];
    }
  }
  return im;
}

/** Filter rows: "adaptive" picks per row the filter with the smallest sum of |bytes|; a number forces one filter. */
function filterRows(raw: Uint8Array, h: number, stride: number, bpp: number, mode: "adaptive" | number): Uint8Array {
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
  return assemble(w, h, bd, 3, raw, stride, 1, extra, { ...o, palette: true });
}

function assemble(w: number, h: number, bd: number, ct: number, raw: Uint8Array, stride: number, bpp: number, extra: Chunk[], o: PngOpts & { palette?: boolean }): Uint8Array {
  const level = (o.level ?? 6) as 6;
  // Palette and low-bit images compress best unfiltered; effort ≥ 2 tries every strategy and keeps the smallest.
  const modes: ("adaptive" | number)[] = (o.effort ?? 0) >= 2 ? ["adaptive", 0, 1, 2, 4] : [o.palette || bd < 8 ? 0 : "adaptive"];
  let idat: Uint8Array | undefined;
  for (const m of modes) { const z = zlibSync(filterRows(raw, h, stride, bpp, m), { level }); if (!idat || z.length < idat.length) idat = z; }
  const ihdr = new Buf().u32(w).u32(h).u8(bd).u8(ct).u8(0).u8(0).u8(0).done();
  const chunks: Chunk[] = [{ type: "IHDR", data: ihdr }, ...extra];
  if (o.dpi) { const ppm = Math.round(o.dpi / 0.0254); chunks.push({ type: "pHYs", data: new Buf().u32(ppm).u32(ppm).u8(1).done() }); }
  for (const [k, v] of Object.entries(o.text ?? {})) chunks.push({ type: "tEXt", data: new Buf().str(k).u8(0).str(v).done() });
  chunks.push({ type: "IDAT", data: idat! }, { type: "IEND", data: new Uint8Array() });
  return writeChunks(chunks);
}
