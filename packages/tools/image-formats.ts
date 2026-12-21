// BMP, PNM (PBM/PGM/PPM) and ICO codecs, TIFF via UTIF, format sniffing, and decode/encode for any supported format.
import { UserError } from "@utopia/util/say";
import UTIF from "utif";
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
  if (head.slice(4, 8) === "ftyp") { const brands = ascii(b, 8, Math.min(64, be32(b, 0) - 8)); return /avi[fs]/.test(brands) ? "avif" : /hei[cxms]|hev[cx]|mif1|msf1/.test(brands) ? "heif" : null; }  // error-ok: a regex test or fixed label, not an error message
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
    case "heif": case "avif": case "jxl": throw new UserError("{a0} images can't be decoded on-device (no {a1} decoder); convert it to JPEG or PNG first", { a0: f.toUpperCase(), a1: f === "jxl" ? "JPEG XL" : f === "avif" ? "AV1" : "HEVC" });
    case "svg": throw new UserError("This is an SVG; use SVG to PNG");
    default: throw new UserError("Not a recognised image (PNG, JPEG, GIF, BMP, WebP, TIFF, ICO or PBM/PGM/PPM)");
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
  if (ascii(b, 0, 2) !== "BM") throw new UserError("Not a BMP");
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
  if (t === 7) throw new UserError("PAM files aren't supported; use PBM/PGM/PPM");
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

// ---- TIFF (UTIF: strips/tiles, every common compression and colour model)

export const tiffTags = (b: Uint8Array) => { const [ifd] = UTIF.decode(b); if (!ifd) throw new UserError("Not a TIFF"); return ifd; };
export function decodeTiff(b: Uint8Array): Img { const ifd = tiffTags(b); UTIF.decodeImage(b, ifd); return { w: ifd.width, h: ifd.height, d: new Uint8ClampedArray(UTIF.toRGBA8(ifd).buffer) }; }
export const encodeTiff = (im: Img) => new Uint8Array(UTIF.encodeImage(im.d, im.w, im.h));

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
  if (!es.length) throw new UserError("Empty icon");
  const e = which !== undefined ? es[which] : es.reduce((a, c) => (c.w * c.h > a.w * a.h || (c.w * c.h === a.w * a.h && c.bpp > a.bpp) ? c : a));
  const data = b.subarray(e.offset, e.offset + e.size);
  return isPng(data) ? decodePng(data) : decodeDib(data, 0, 0, true);
}
