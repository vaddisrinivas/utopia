// BMP, PNM (PBM/PGM/PPM/PAM), TIFF and ICO codecs, format sniffing, and decode/encode for any supported format.
import { unzlibSync, zlibSync } from "fflate";
import { ascii, be16, be32, Buf, le16, le32, newImg, opaque, type Img } from "./image-core";
import { decodeGif, encodeGif } from "./image-gif";
import { decodeJpeg, encodeJpeg } from "./image-jpeg";
import { decodePng, encodePng, isPng } from "./image-png";
import { decodeWebp, encodeWebp } from "./image-webp";

export type Format = "png" | "jpeg" | "gif" | "bmp" | "webp" | "tiff" | "ico" | "pnm" | "heif" | "avif" | "jxl" | "svg";
export const MIME: Record<Format, string> = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", webp: "image/webp", tiff: "image/tiff", ico: "image/x-icon", pnm: "image/x-portable-anymap", heif: "image/heic", avif: "image/avif", jxl: "image/jxl", svg: "image/svg+xml" };
export const EXT: Record<Format, string> = { png: "png", jpeg: "jpg", gif: "gif", bmp: "bmp", webp: "webp", tiff: "tif", ico: "ico", pnm: "ppm", heif: "heic", avif: "avif", jxl: "jxl", svg: "svg" };

export function sniff(b: Uint8Array): Format | null {
  if (isPng(b)) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  const head = ascii(b, 0, 12);
  if (head.startsWith("GIF8")) return "gif";
  if (head.startsWith("BM")) return "bmp";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "webp";
  if (head.startsWith("II*\0") || head.startsWith("MM\0*")) return "tiff";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "ico";
  if (/^P[1-7]\s/.test(head)) return "pnm";
  if (head.slice(4, 8) === "ftyp") { const brands = ascii(b, 8, Math.min(64, be32(b, 0) - 8)); return /avi[fs]/.test(brands) ? "avif" : /hei[cxms]|hev[cx]|mif1|msf1/.test(brands) ? "heif" : null; }
  if ((b[0] === 0xff && b[1] === 0x0a) || head === "\0\0\0\fJXL \r\n") return "jxl";
  if (/<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 4096)))) return "svg";
  return null;
}

/** Decode any supported raster format (first frame of animations). */
export function decodeImage(b: Uint8Array): Img {
  const f = sniff(b);
  switch (f) {
    case "png": return decodePng(b);
    case "jpeg": return decodeJpeg(b);
    case "gif": return decodeGif(b, 1).frames[0].img;
    case "bmp": return decodeBmp(b);
    case "webp": return decodeWebp(b);
    case "tiff": return decodeTiff(b);
    case "ico": return decodeIco(b);
    case "pnm": return decodePnm(b);
    case "heif": case "avif": case "jxl": throw new Error(`${f.toUpperCase()} images can't be decoded on-device (no ${f === "jxl" ? "JPEG XL" : f === "avif" ? "AV1" : "HEVC"} decoder); convert it to JPEG or PNG first`);
    case "svg": throw new Error("This is an SVG; use SVG to PNG");
    default: throw new Error("Not a recognised image (PNG, JPEG, GIF, BMP, WebP, TIFF, ICO or PBM/PGM/PPM)");
  }
}

export type OutFormat = "png" | "jpeg" | "gif" | "bmp" | "webp" | "tiff" | "ico";
export const OUT_FORMATS: OutFormat[] = ["png", "jpeg", "webp", "gif", "bmp", "tiff", "ico"];
export function encodeImage(im: Img, f: OutFormat, quality = 90): Uint8Array {
  switch (f) {
    case "png": return encodePng(im);
    case "jpeg": return encodeJpeg(im, quality);
    case "gif": return encodeGif([{ img: im, delay: 0 }], { dither: true });
    case "bmp": return encodeBmp(im);
    case "webp": return encodeWebp(im, quality);
    case "tiff": return encodeTiff(im);
    case "ico": return encodeIco([im]);
  }
}
export const normFormat = (s: unknown, dflt: OutFormat = "png"): OutFormat => { const t = String(s ?? "").toLowerCase().replace(/^\./, ""), u = ({ jpg: "jpeg", tif: "tiff" } as Record<string, string>)[t] ?? t; return (OUT_FORMATS as string[]).includes(u) ? (u as OutFormat) : dflt; };

// ---- BMP

export function decodeBmp(b: Uint8Array): Img {
  if (ascii(b, 0, 2) !== "BM") throw new Error("Not a BMP");
  return decodeDib(b, 14, le32(b, 10), false);
}
/** A device-independent bitmap at `o` (header), pixels at `po`. In icons the height is doubled and an AND mask follows. */
function decodeDib(b: Uint8Array, o: number, po: number, ico: boolean): Img {
  const hs = le32(b, o), core = hs === 12;
  const w = core ? le16(b, o + 4) : le32(b, o + 4) | 0, rh = core ? le16(b, o + 6) : le32(b, o + 8) | 0;
  const bpp = le16(b, o + (core ? 10 : 14)), comp = core ? 0 : le32(b, o + 16), down = rh < 0, h = Math.abs(rh) / (ico ? 2 : 1);
  const used = core ? 0 : le32(b, o + 32), palN = bpp <= 8 ? used || 1 << bpp : 0, pe = core ? 3 : 4;
  let po2 = po;
  let masks = bpp === 16 ? [0x7c00, 0x3e0, 0x1f, 0] : [0xff0000, 0xff00, 0xff, 0];
  if (comp === 3 || comp === 6) { const mo = hs >= 52 ? o + 40 : o + hs; masks = [le32(b, mo), le32(b, mo + 4), le32(b, mo + 8), hs >= 56 || comp === 6 ? le32(b, mo + 12) : 0]; if (hs === 40) po2 = Math.max(po2, o + 52); }
  const palO = o + hs + (hs === 40 && (comp === 3 || comp === 6) ? 12 : 0);
  if (ico) po2 = palO + palN * pe;
  const pal = (i: number) => [b[palO + i * pe + 2], b[palO + i * pe + 1], b[palO + i * pe]];
  const im = newImg(w, h), d = im.d, stride = Math.ceil((w * bpp) / 32) * 4;
  const put = (x: number, y: number, r: number, g: number, bl: number, a = 255) => { const yy = down ? y : h - 1 - y, i = (yy * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = bl; d[i + 3] = a; };
  if (comp === 1 || comp === 2) {
    // RLE8 / RLE4
    let x = 0, y = 0, p = po2;
    const px = (v: number) => { if (x < w && y < h) { const [r, g, bl] = pal(v); put(x, y, r, g, bl); } x++; };
    while (p < b.length && y < h) {
      const n = b[p++], v = b[p++];
      if (n) { for (let i = 0; i < n; i++) px(comp === 1 ? v : i & 1 ? v & 15 : v >> 4); continue; }
      if (v === 0) { x = 0; y++; } else if (v === 1) break; else if (v === 2) { x += b[p++]; y += b[p++]; }
      else { for (let i = 0; i < v; i++) px(comp === 1 ? b[p + i] : (b[p + (i >> 1)] >> (i & 1 ? 0 : 4)) & 15); const nb = comp === 1 ? v : (v + 1) >> 1; p += nb + (nb & 1); }
    }
    return im;
  }
  const shift = masks.map((m) => (m ? 31 - Math.clz32(m & -m) : 0)), max = masks.map((m, i) => (m ? m >>> shift[i] : 0));
  let anyAlpha = false;
  for (let y = 0; y < h; y++) {
    const r = po2 + y * stride;
    for (let x = 0; x < w; x++) {
      if (bpp <= 8) { const bit = x * bpp, v = (b[r + (bit >> 3)] >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1), [cr, cg, cb] = pal(v); put(x, y, cr, cg, cb); continue; }
      if (bpp === 24) { const i = r + x * 3; put(x, y, b[i + 2], b[i + 1], b[i]); continue; }
      const v = bpp === 16 ? le16(b, r + x * 2) : le32(b, r + x * 4), c = (k: number) => (max[k] ? Math.round(((v & masks[k]) >>> shift[k]) * 255 / max[k]) : 255);
      const a = bpp === 32 && (comp === 0 || !masks[3]) ? b[r + x * 4 + 3] : c(3);
      if (a) anyAlpha = true;
      put(x, y, c(0), c(1), c(2), a);
    }
  }
  if (bpp === 32 && !anyAlpha) for (let i = 3; i < d.length; i += 4) d[i] = 255; // 32-bit BMPs often leave alpha at 0
  if (ico && bpp < 32) {
    const ms = Math.ceil(w / 32) * 4, mo = po2 + stride * h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((b[mo + y * ms + (x >> 3)] >> (7 - (x & 7))) & 1) d[((h - 1 - y) * w + x) * 4 + 3] = 0;
  }
  return im;
}
export function encodeBmp(im: Img): Uint8Array {
  const { w, h, d } = im, alpha = !opaque(im), bpp = alpha ? 32 : 24, stride = Math.ceil((w * bpp) / 32) * 4, hs = alpha ? 108 : 40, off = 14 + hs;
  const o = new Buf().str("BM").u32(off + stride * h, true).u32(0, true).u32(off, true);
  o.u32(hs, true).u32(w, true).u32(h, true).u16(1, true).u16(bpp, true).u32(alpha ? 3 : 0, true).u32(stride * h, true).u32(2835, true).u32(2835, true).u32(0, true).u32(0, true);
  if (alpha) { o.u32(0xff0000, true).u32(0xff00, true).u32(0xff, true).u32(0xff000000, true).str("BGRs"); for (let i = 0; i < 12; i++) o.u32(0, true); }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; o.u8(d[i + 2]).u8(d[i + 1]).u8(d[i]); if (alpha) o.u8(d[i + 3]); }
    for (let p = w * (bpp >> 3); p < stride; p++) o.u8(0);
  }
  return o.done();
}

// ---- PNM

export function decodePnm(b: Uint8Array): Img {
  let p = 0;
  const tok = () => { for (;;) { while (p < b.length && /\s/.test(String.fromCharCode(b[p]))) p++; if (b[p] === 35) while (p < b.length && b[p] !== 10) p++; else break; } const s = p; while (p < b.length && !/\s/.test(String.fromCharCode(b[p]))) p++; return ascii(b, s, p - s); };
  const magic = tok(), t = +magic[1];
  if (t === 7) throw new Error("PAM files aren't supported; use PBM/PGM/PPM");
  const w = +tok(), h = +tok(), max = t === 1 || t === 4 ? 1 : +tok();
  p++;
  const im = newImg(w, h), d = im.d, n = w * h, ch = t === 3 || t === 6 ? 3 : 1, wide = max > 255;
  const ascii1 = t <= 3, scale = (v: number) => Math.round((v * 255) / max);
  for (let i = 0, bit = 0; i < n; i++) {
    const v: number[] = [];
    for (let c = 0; c < ch; c++) {
      if (t === 1) { while (b[p] !== 48 && b[p] !== 49 && p < b.length) p++; v.push(b[p++] === 49 ? 0 : 255); }
      else if (t === 4) { const x = i % w; if (x === 0 && i) bit = Math.ceil(bit / 8) * 8; v.push((b[p + (bit >> 3)] >> (7 - (bit & 7))) & 1 ? 0 : 255); bit++; }
      else if (ascii1) v.push(scale(+tok()));
      else { v.push(scale(wide ? be16(b, p) : b[p])); p += wide ? 2 : 1; }
    }
    d.set(ch === 3 ? [v[0], v[1], v[2], 255] : [v[0], v[0], v[0], 255], i * 4);
  }
  return im;
}

// ---- TIFF (strips or tiles; none, LZW, Deflate or PackBits; 1–16-bit grey/RGB/palette/CMYK, with alpha)

function lzwTiff(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size), dict: Uint8Array[] = [];
  for (let i = 0; i < 256; i++) dict[i] = Uint8Array.of(i);
  let bits = 9, acc = 0, nb = 0, p = 0, o = 0, prev: Uint8Array | null = null, next = 258;
  while (o < size) {
    while (nb < bits && p < src.length) (acc = ((acc << 8) | src[p++]) >>> 0), (nb += 8);
    if (nb < bits) break;
    const code = (acc >>> (nb - bits)) & ((1 << bits) - 1);
    nb -= bits;
    if (code === 257) break;
    if (code === 256) { dict.length = 258; next = 258; bits = 9; prev = null; continue; }
    let e = dict[code];
    if (!e) { if (!prev) break; e = new Uint8Array(prev.length + 1); e.set(prev); e[prev.length] = prev[0]; }
    out.set(e.subarray(0, Math.min(e.length, size - o)), o); o += e.length;
    if (prev) { const ne = new Uint8Array(prev.length + 1); ne.set(prev); ne[prev.length] = e[0]; dict[next++] = ne; }
    prev = e;
    if (next + 1 >= 1 << bits && bits < 12) bits++;
  }
  return out;
}
function packBits(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let p = 0, o = 0; p < src.length && o < size; ) {
    const n = (src[p++] << 24) >> 24;
    if (n >= 0) { out.set(src.subarray(p, p + n + 1), o); o += n + 1; p += n + 1; }
    else if (n !== -128) { out.fill(src[p++], o, o + 1 - n); o += 1 - n; }
  }
  return out;
}
export function tiffTags(b: Uint8Array, ifd?: number) {
  const le = b[0] === 0x49, u16 = (o: number) => (le ? le16(b, o) : be16(b, o)), u32 = (o: number) => (le ? le32(b, o) : be32(b, o));
  const at = ifd ?? u32(4), n = u16(at), tags = new Map<number, number[]>();
  const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  for (let i = 0; i < n; i++) {
    const e = at + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4), sz = SIZE[type] ?? 1;
    const vo = sz * count <= 4 ? e + 8 : u32(e + 8), vals: number[] = [];
    for (let k = 0; k < Math.min(count, 1 << 20); k++) {
      const o = vo + k * sz;
      vals.push(type === 3 || type === 8 ? u16(o) : type === 4 || type === 9 ? u32(o) : type === 5 || type === 10 ? u32(o) / (u32(o + 4) || 1) : b[o]);
    }
    tags.set(tag, vals);
  }
  return { tags, u16, u32, next: u32(at + 2 + n * 12) };
}
export function decodeTiff(b: Uint8Array): Img {
  const { tags } = tiffTags(b), t = (k: number, d = 0) => tags.get(k)?.[0] ?? d;
  const w = t(256), h = t(257), bps = tags.get(258) ?? [1], spp = t(277, 1), comp = t(259, 1), photo = t(262, 2), pred = t(317, 1), bits = bps[0];
  if (t(284, 1) === 2 && spp > 1) throw new Error("Planar TIFF isn't supported");
  if (![1, 5, 8, 32946, 32773].includes(comp)) throw new Error(`TIFF compression ${comp} isn't supported (only none, LZW, Deflate, PackBits)`);
  const tiled = tags.has(322), tw = tiled ? t(322) : w, th = tiled ? t(323) : Math.min(h, t(278, h)), offs = tags.get(tiled ? 324 : 273) ?? [], lens = tags.get(tiled ? 325 : 279) ?? [];
  const across = Math.ceil(w / tw), rowBytes = Math.ceil((tw * spp * bits) / 8), cmap = tags.get(320), extra = tags.get(338)?.[0] ?? 0, le = b[0] === 0x49;
  const im = newImg(w, h), d = im.d, maxv = (1 << Math.min(bits, 16)) - 1;
  offs.forEach((off, k) => {
    const raw = b.subarray(off, off + (lens[k] ?? 0)), size = rowBytes * th;
    let data = comp === 1 ? raw : comp === 5 ? lzwTiff(raw, size) : comp === 32773 ? packBits(raw, size) : unzlibSync(raw);
    if (data.length < size) { const p = new Uint8Array(size); p.set(data); data = p; }
    if (pred === 2 && bits === 8) for (let y = 0; y < th; y++) for (let x = spp; x < tw * spp; x++) data[y * rowBytes + x] += data[y * rowBytes + x - spp];
    const X0 = (k % across) * tw, Y0 = Math.floor(k / across) * th;
    const sample = (row: number, i: number) => { const r = row * rowBytes; if (bits === 8) return data[r + i]; if (bits === 16) { const v = le ? data[r + i * 2] | (data[r + i * 2 + 1] << 8) : (data[r + i * 2] << 8) | data[r + i * 2 + 1]; return v; } return (data[r + ((i * bits) >> 3)] >> (8 - bits - ((i * bits) & 7))) & maxv; };
    for (let y = 0; y < th && Y0 + y < h; y++)
      for (let x = 0; x < tw && X0 + x < w; x++) {
        const s = x * spp, o = ((Y0 + y) * w + X0 + x) * 4, sc = (v: number) => (v * 255) / maxv;
        let r: number, g: number, bl: number, a = 255;
        if (photo === 3 && cmap) { const v = sample(y, s), n = 1 << bits; r = cmap[v] >> 8; g = cmap[n + v] >> 8; bl = cmap[2 * n + v] >> 8; }
        else if (photo <= 1) { const v = sc(sample(y, s)); r = g = bl = photo === 0 ? 255 - v : v; if (spp > 1) a = sc(sample(y, s + 1)); }
        else if (photo === 5) { const k2 = 255 - sc(sample(y, s + 3)); r = ((255 - sc(sample(y, s))) * k2) / 255; g = ((255 - sc(sample(y, s + 1))) * k2) / 255; bl = ((255 - sc(sample(y, s + 2))) * k2) / 255; }
        else { r = sc(sample(y, s)); g = sc(sample(y, s + 1)); bl = sc(sample(y, s + 2)); if (spp > 3) a = sc(sample(y, s + 3)); }
        if (extra === 1 && a > 0 && a < 255) (r = (r * 255) / a), (g = (g * 255) / a), (bl = (bl * 255) / a); // associated (premultiplied) alpha
        d[o] = r; d[o + 1] = g; d[o + 2] = bl; d[o + 3] = a;
      }
  });
  return im;
}
export function encodeTiff(im: Img): Uint8Array {
  const { w, h, d } = im, rows = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = w * 4 - 1; x >= 0; x--) { const i = y * w * 4 + x; rows[i] = x >= 4 ? d[i] - d[i - 4] : d[i]; } // horizontal predictor
  const data = zlibSync(rows, { level: 6 }), ifd = 8 + data.length + (data.length & 1);
  const entries: [number, number, number, number[]][] = [[256, 4, 1, [w]], [257, 4, 1, [h]], [258, 3, 4, [8, 8, 8, 8]], [259, 3, 1, [8]], [262, 3, 1, [2]], [273, 4, 1, [8]], [277, 3, 1, [4]], [278, 4, 1, [h]], [279, 4, 1, [data.length]], [282, 5, 1, [72, 1]], [283, 5, 1, [72, 1]], [284, 3, 1, [1]], [296, 3, 1, [2]], [317, 3, 1, [2]], [338, 3, 1, [2]]];
  const o = new Buf().str("II").u16(42, true).u32(ifd, true).bytes(data);
  if (data.length & 1) o.u8(0);
  let extraAt = ifd + 2 + entries.length * 12 + 4;
  const extras: number[][] = [];
  o.u16(entries.length, true);
  for (const [tag, type, count, vals] of entries) {
    o.u16(tag, true).u16(type, true).u32(count, true);
    const size = (type === 3 ? 2 : type === 5 ? 8 : 4) * count;
    if (size <= 4) { if (type === 3) { o.u16(vals[0], true).u16(vals[1] ?? 0, true); } else o.u32(vals[0], true); }
    else { o.u32(extraAt, true); extras.push(type === 3 ? vals.flatMap((v) => [v & 255, v >> 8]) : vals.flatMap((v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24])); extraAt += size; }
  }
  o.u32(0, true);
  for (const e of extras) o.bytes(e);
  return o.done();
}

// ---- ICO

export function encodeIco(images: Img[]): Uint8Array {
  const pngs = images.map((im) => encodePng(im)), o = new Buf().u16(0, true).u16(1, true).u16(images.length, true);
  let off = 6 + 16 * images.length;
  images.forEach((im, i) => { o.u8(im.w >= 256 ? 0 : im.w).u8(im.h >= 256 ? 0 : im.h).u8(0).u8(0).u16(1, true).u16(32, true).u32(pngs[i].length, true).u32(off, true); off += pngs[i].length; });
  for (const p of pngs) o.bytes(p);
  return o.done();
}
export function icoEntries(b: Uint8Array) {
  return Array.from({ length: le16(b, 4) }, (_, i) => { const e = 6 + i * 16; return { w: b[e] || 256, h: b[e + 1] || 256, bpp: le16(b, e + 6), size: le32(b, e + 8), offset: le32(b, e + 12) }; });
}
export function decodeIco(b: Uint8Array, which?: number): Img {
  const es = icoEntries(b);
  if (!es.length) throw new Error("Empty icon");
  const e = which !== undefined ? es[which] : es.reduce((a, c) => (c.w * c.h > a.w * a.h || (c.w * c.h === a.w * a.h && c.bpp > a.bpp) ? c : a));
  const data = b.subarray(e.offset, e.offset + e.size);
  return isPng(data) ? decodePng(data) : decodeDib(data, 0, 0, true);
}
