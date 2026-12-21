// Metadata: EXIF/GPS/XMP/PNG text via exifr; our own HEIF/AVIF item structure, per-format info, and lossless metadata stripping.
import { UserError } from "@utopia/util/say";
import exifr from "exifr";
import { ascii, be16, be32, Buf, le16, le32 } from "./image-core";
import { decodeGif } from "./image-gif";
import { encodeTiff, decodeTiff, icoEntries, sniff, tiffTags, type Format } from "./image-formats";
import { jpegQuality, jpegSegments, parseJpeg } from "./image-jpeg";
import { pngChunks, pngHeader, writeChunks } from "./image-png";
import { webpChunks, webpInfo } from "./image-webp";

type Exif = { exif?: Record<string, unknown>; gps?: Record<string, unknown>; xmp?: unknown; jfif?: Record<string, number>; ihdr?: Record<string, unknown>; icc?: unknown };
/** exifr on the file (WebP: on its EXIF chunk): IFD0 + Exif + thumbnail IFD as `exif`, GPS with decimal latitude/longitude. */
export async function readExif(b: Uint8Array): Promise<Exif> {
  const f = sniff(b), w = f === "webp" ? webpChunks(b).find((x) => x.id === "EXIF")?.data : b, src = w && ascii(w, 0, 6) === "Exif\0\0" ? w.subarray(6) : w;
  if (!src || (f !== "jpeg" && f !== "png" && f !== "tiff" && f !== "webp" && f !== "heif" && f !== "avif")) return {};
  const m = await exifr.parse(src, { mergeOutput: false, translateValues: false, reviveValues: false, ifd1: true, jfif: true, ihdr: true, xmp: true, icc: true }).catch(() => null);
  if (!m) return {};
  const exif = { ...m.ifd0, ...m.exif, ...(m.ifd1 && { Thumbnail: m.ifd1 }) };
  return { ...m, ...(Object.keys(exif).length ? { exif } : {}) };
}
export const exifOrientation = async (b: Uint8Array) => (sniff(b) === "tiff" ? 1 : Number((await readExif(b)).exif?.Orientation) || 1);

// ---- HEIF / AVIF (ISO base media file format boxes)

type Box = { type: string; start: number; data: number; end: number };
const boxes = (b: Uint8Array, s: number, e: number): Box[] => {
  const out: Box[] = [];
  for (let o = s; o + 8 <= e; ) {
    let size = be32(b, o), hdr = 8;
    if (size === 1) (size = be32(b, o + 8) * 2 ** 32 + be32(b, o + 12)), (hdr = 16); else if (size === 0) size = e - o;
    if (size < hdr) break;
    out.push({ type: ascii(b, o + 4, 4), start: o, data: o + hdr, end: Math.min(e, o + size) });
    o += size;
  }
  return out;
};
export function heifInfo(b: Uint8Array) {
  const top = boxes(b, 0, b.length), ftyp = top.find((x) => x.type === "ftyp"), meta = top.find((x) => x.type === "meta");
  if (!ftyp || !meta) throw new UserError("Not a HEIF/AVIF file");
  const brands = [ascii(b, ftyp.data, 4), ...Array.from({ length: (ftyp.end - ftyp.data - 8) / 4 }, (_, i) => ascii(b, ftyp.data + 8 + i * 4, 4))];
  const mb = boxes(b, meta.data + 4, meta.end), find = (t: string) => mb.find((x) => x.type === t);
  type Item = { id: number; type: string; name?: string; width?: number; height?: number; bits?: number[]; aux?: string; rotation?: number; refs: Record<string, number[]>; extent?: [number, number] };
  const items = new Map<number, Item>();
  const pitm = find("pitm"), primary = pitm ? (b[pitm.data] ? be32(b, pitm.data + 4) : be16(b, pitm.data + 4)) : 0;
  const iinf = find("iinf");
  if (iinf) {
    const v = b[iinf.data], first = iinf.data + 4 + (v ? 4 : 2);
    for (const e of boxes(b, first, iinf.end).filter((x) => x.type === "infe")) {
      const ver = b[e.data], p = e.data + 4, id = ver >= 3 ? be32(b, p) : be16(b, p), q = p + (ver >= 3 ? 4 : 2) + 2;
      if (ver < 2) continue;
      const type = ascii(b, q, 4); let z = q + 4; while (z < e.end && b[z]) z++;
      items.set(id, { id, type, name: ascii(b, q + 4, z - q - 4) || undefined, refs: {} });
    }
  }
  const iprp = find("iprp");
  if (iprp) {
    const ib = boxes(b, iprp.data, iprp.end), ipco = ib.find((x) => x.type === "ipco"), props = ipco ? boxes(b, ipco.data, ipco.end) : [];
    for (const ipma of ib.filter((x) => x.type === "ipma")) {
      const ver = b[ipma.data], flags = b[ipma.data + 3], n = be32(b, ipma.data + 4);
      let p = ipma.data + 8;
      for (let i = 0; i < n; i++) {
        const id = ver < 1 ? be16(b, p) : be32(b, p); p += ver < 1 ? 2 : 4;
        const cnt = b[p++], it = items.get(id);
        for (let k = 0; k < cnt; k++) {
          const idx = flags & 1 ? be16(b, p) & 0x7fff : b[p] & 0x7f; p += flags & 1 ? 2 : 1;
          const pr = props[idx - 1];
          if (!pr || !it) continue;
          if (pr.type === "ispe") (it.width = be32(b, pr.data + 4)), (it.height = be32(b, pr.data + 8));
          else if (pr.type === "pixi") it.bits = Array.from(b.subarray(pr.data + 5, pr.data + 5 + b[pr.data + 4]));
          else if (pr.type === "auxC") { let z = pr.data + 4; while (z < pr.end && b[z]) z++; const urn = ascii(b, pr.data + 4, z - pr.data - 4); it.aux = /alpha/.test(urn) ? "alpha" : /depth/.test(urn) ? "depth" : /hdrgainmap/.test(urn) ? "HDR gain map" : urn; }
          else if (pr.type === "irot") it.rotation = (b[pr.data] & 3) * 90;
        }
      }
    }
  }
  const iref = find("iref");
  if (iref) {
    const big = b[iref.data] === 1;
    for (const r of boxes(b, iref.data + 4, iref.end)) {
      let p = r.data; const from = big ? be32(b, p) : be16(b, p); p += big ? 4 : 2;
      const n = be16(b, p); p += 2;
      const to = Array.from({ length: n }, (_, i) => (big ? be32(b, p + i * 4) : be16(b, p + i * 2)));
      const it = items.get(from); if (it) it.refs[r.type] = to;
    }
  }
  const iloc = find("iloc");
  if (iloc) {
    const ver = b[iloc.data], p0 = iloc.data + 4, os = b[p0] >> 4, ls = b[p0] & 15, bs = b[p0 + 1] >> 4, is = ver ? b[p0 + 1] & 15 : 0;
    const rd = (o: number, n: number) => (n === 8 ? be32(b, o) * 2 ** 32 + be32(b, o + 4) : n === 4 ? be32(b, o) : n === 2 ? be16(b, o) : 0);
    let p = p0 + 2, cnt = ver < 2 ? be16(b, p) : be32(b, p); p += ver < 2 ? 2 : 4;
    while (cnt-- > 0) {
      const id = ver < 2 ? be16(b, p) : be32(b, p); p += ver < 2 ? 2 : 4;
      if (ver) p += 2;
      p += 2; const base = rd(p, bs); p += bs;
      const ne = be16(b, p); p += 2;
      for (let k = 0; k < ne; k++) { p += is; const off = rd(p, os); p += os; const len = rd(p, ls); p += ls; const it = items.get(id); if (it && !k) it.extent = [base + off, len]; }
    }
  }
  const list = [...items.values()];
  const kind = (t: string) => ({ hvc1: "HEVC image", av01: "AV1 image", grid: "tiled grid", iden: "derived (identity)", Exif: "EXIF metadata", mime: "XMP / MIME metadata", jpeg: "JPEG image", tmap: "tone map", iovl: "overlay" })[t] ?? t;
  return {
    brand: brands[0], compatible: brands.slice(1), primary,
    items: list.map((i) => ({
      ...i, kind: kind(i.type), primary: i.id === primary || undefined,
      thumbnailOf: i.refs.thmb, auxiliaryOf: i.refs.auxl, describes: i.refs.cdsc, tiles: i.refs.dimg?.length,
    })),
  };
}

// ---- Whole-file info and metadata

export function imageInfo(b: Uint8Array): Record<string, unknown> {
  const f = sniff(b), base = { format: f ?? "unknown", fileSize: b.length };
  switch (f) {
    case "png": {
      const h = pngHeader(b), ch = pngChunks(b), types = ["grayscale", "", "RGB", "palette", "grayscale+alpha", "", "RGBA"];
      const plte = ch.find((c) => c.type === "PLTE");
      return { ...base, width: h.w, height: h.h, bitDepth: h.depth, colorType: types[h.type], alpha: h.type >= 4 || ch.some((c) => c.type === "tRNS"), interlaced: !!h.interlace, ...(plte && { paletteColors: plte.data.length / 3 }), chunks: [...new Set(ch.map((c) => c.type))] };
    }
    case "jpeg": {
      const j = parseJpeg(b), mh = Math.max(...j.comps.map((c) => c.h)), mv = Math.max(...j.comps.map((c) => c.v));
      const sub = j.comps.length < 3 ? "n/a" : mh === 2 && mv === 2 ? "4:2:0" : mh === 2 && mv === 1 ? "4:2:2" : mh === 1 && mv === 1 ? "4:4:4" : `${mh}x${mv}`;
      return { ...base, width: j.w, height: j.h, bitDepth: 8, colorspace: j.comps.length === 1 ? "grayscale" : j.comps.length === 4 ? "CMYK" : "YCbCr", components: j.comps.length, chromaSubsampling: sub, progressive: j.progressive, estimatedQuality: jpegQuality(j), hasExif: jpegSegments(b).segments.some((x) => x.marker === 0xe1 && ascii(x.data, 0, 6) === "Exif\0\0") };
    }
    case "gif": { const g = decodeGif(b); return { ...base, width: g.w, height: g.h, version: g.version, frames: g.frames.length, globalColors: g.globalColors, loop: g.loop === null ? "once" : g.loop || "forever", delays: g.raw.map((r) => r.delay) }; }
    case "webp": return { ...base, ...webpInfo(b) };
    case "bmp": return { ...base, width: le32(b, 18) | 0, height: Math.abs(le32(b, 22) | 0), bitDepth: le16(b, 28), compression: ["none", "RLE8", "RLE4", "bitfields"][le32(b, 30)] ?? le32(b, 30) };
    case "tiff": { const ifd = tiffTags(b), t = (k: number) => ifd[`t${k}`]; return { ...base, width: t(256)?.[0], height: t(257)?.[0], bitsPerSample: t(258), samplesPerPixel: t(277)?.[0] ?? 1, compression: ({ 1: "none", 5: "LZW", 7: "JPEG", 8: "Deflate", 32946: "Deflate", 32773: "PackBits" } as Record<number, string>)[t(259)?.[0] ?? 1] ?? t(259)?.[0] }; }
    case "ico": return { ...base, images: icoEntries(b).map((e) => ({ width: e.w, height: e.h, bitDepth: e.bpp, png: ascii(b, e.offset + 1, 3) === "PNG" })) };
    case "heif": case "avif": { const h = heifInfo(b), p = h.items.find((i) => i.primary); return { ...base, brand: h.brand, width: p?.width, height: p?.height, bitDepth: p?.bits?.[0], images: h.items.filter((i) => /hvc1|av01|grid|jpeg/.test(i.type)).length }; }  // error-ok: a regex test or fixed label, not an error message
    default: throw new UserError("Not a recognised image");
  }
}

export async function metadata(b: Uint8Array): Promise<Record<string, unknown>> {
  const f = sniff(b), out: Record<string, unknown> = { ...imageInfo(b) }, { exif, gps, xmp, jfif, ihdr, icc } = await readExif(b);
  Object.assign(out, exif && { exif }, gps && { gps }, xmp ? { xmp } : {}, icc ? { iccProfile: true } : {}, jfif?.ResolutionUnit === 1 && { dpi: jfif.XResolution });
  const text = Object.fromEntries(Object.entries(ihdr ?? {}).filter(([k]) => !/^(ImageWidth|ImageHeight|BitDepth|ColorType|Compression|Filter|Interlace)$/.test(k)));
  if (Object.keys(text).length) out.text = text;
  const phys = f === "png" && pngChunks(b).find((c) => c.type === "pHYs" && c.data[8] === 1);
  if (phys) out.dpi = Math.round(be32(phys.data, 0) * 0.0254);
  const com = f === "jpeg" ? jpegSegments(b).segments.filter((s) => s.marker === 0xfe).map((s) => new TextDecoder().decode(s.data)) : f === "gif" ? decodeGif(b).comments : [];
  if (com.length) out.comments = com;
  if (f === "heif" || f === "avif") out.items = heifInfo(b).items;
  return out;
}

const KEEP_PNG = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "pHYs", "acTL", "fcTL", "fdAT"]);
/** Remove EXIF/XMP/comments/text without touching image data (JPEG, PNG, WebP, GIF); TIFF is rewritten. Colour profiles are kept. */
export function stripMetadata(b: Uint8Array): Uint8Array {
  const f: Format | null = sniff(b);
  if (f === "jpeg") {
    const { segments, sos } = jpegSegments(b), out = new Buf().u16(0xffd8);
    for (const s of segments) if (!((s.marker >= 0xe1 && s.marker <= 0xef && s.marker !== 0xe2 && s.marker !== 0xee) || s.marker === 0xfe)) out.bytes(b.subarray(s.at, s.end));
    return out.bytes(b.subarray(sos)).done();
  }
  if (f === "png") return writeChunks(pngChunks(b).filter((c) => KEEP_PNG.has(c.type)));
  if (f === "webp") {
    const cs = webpChunks(b).filter((c) => c.id !== "EXIF" && c.id !== "XMP "), body = new Buf().str("WEBP");
    for (const c of cs) { const data = c.id === "VP8X" ? Uint8Array.from(c.data, (v, i) => (i ? v : v & ~0x0c)) : c.data; body.str(c.id).u32(data.length, true).bytes(data); if (data.length & 1) body.u8(0); }
    const bb = body.done();
    return new Buf().str("RIFF").u32(bb.length, true).bytes(bb).done();
  }
  if (f === "gif") {
    let o = 13;
    if (b[10] & 0x80) o += 3 << ((b[10] & 7) + 1);
    const out = new Buf().bytes(b.subarray(0, o));
    const skipSub = (p: number) => { while (p < b.length && b[p]) p += b[p] + 1; return p + 1; };
    while (o < b.length) {
      if (b[o] === 0x21) { const end = skipSub(o + 2), keep = b[o + 1] === 0xf9 || (b[o + 1] === 0xff && ascii(b, o + 3, 8) === "NETSCAPE"); if (keep) out.bytes(b.subarray(o, end)); o = end; continue; }
      if (b[o] === 0x2c) { let p = o + 10; if (b[o + 9] & 0x80) p += 3 << ((b[o + 9] & 7) + 1); const end = skipSub(p + 1); out.bytes(b.subarray(o, end)); o = end; continue; }
      out.bytes(b.subarray(o)); break;
    }
    return out.done();
  }
  if (f === "tiff") return encodeTiff(decodeTiff(b));
  if (f === "bmp" || f === "ico" || f === "pnm") return b.slice();
  throw new UserError("Can't strip metadata from {a0}", { a0: f ?? "this file" });
}
