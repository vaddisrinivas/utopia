// Metadata: EXIF (camera, dates, GPS), PNG text, HEIF/AVIF box structure, per-format info, and lossless metadata stripping.
import { ascii, be16, be32, Buf, le16, le32 } from "./image-core";
import { decodeGif } from "./image-gif";
import { encodeTiff, decodeTiff, icoEntries, sniff, tiffTags, type Format } from "./image-formats";
import { jpegQuality, jpegSegments, parseJpeg } from "./image-jpeg";
import { pngChunks, pngHeader, writeChunks } from "./image-png";
import { webpChunks, webpInfo } from "./image-webp";
import { unzlibSync } from "fflate";

const TAGS: Record<number, string> = {
  0x100: "ImageWidth", 0x101: "ImageHeight", 0x10e: "ImageDescription", 0x10f: "Make", 0x110: "Model", 0x112: "Orientation", 0x11a: "XResolution", 0x11b: "YResolution", 0x128: "ResolutionUnit",
  0x131: "Software", 0x132: "DateTime", 0x13b: "Artist", 0x213: "YCbCrPositioning", 0x8298: "Copyright", 0x829a: "ExposureTime", 0x829d: "FNumber", 0x8822: "ExposureProgram", 0x8827: "ISO",
  0x9000: "ExifVersion", 0x9003: "DateTimeOriginal", 0x9004: "DateTimeDigitized", 0x9010: "OffsetTime", 0x9011: "OffsetTimeOriginal", 0x9101: "ComponentsConfiguration", 0x9201: "ShutterSpeedValue",
  0x9202: "ApertureValue", 0x9203: "BrightnessValue", 0x9204: "ExposureBiasValue", 0x9205: "MaxApertureValue", 0x9207: "MeteringMode", 0x9209: "Flash", 0x920a: "FocalLength", 0x9286: "UserComment",
  0x9290: "SubSecTime", 0x9291: "SubSecTimeOriginal", 0xa000: "FlashpixVersion", 0xa001: "ColorSpace", 0xa002: "PixelXDimension", 0xa003: "PixelYDimension", 0xa217: "SensingMethod", 0xa402: "ExposureMode",
  0xa403: "WhiteBalance", 0xa404: "DigitalZoomRatio", 0xa405: "FocalLengthIn35mmFilm", 0xa406: "SceneCaptureType", 0xa420: "ImageUniqueID", 0xa430: "CameraOwnerName", 0xa431: "BodySerialNumber",
  0xa432: "LensSpecification", 0xa433: "LensMake", 0xa434: "LensModel", 0x201: "ThumbnailOffset", 0x202: "ThumbnailLength",
};
const GPS: Record<number, string> = { 0: "GPSVersionID", 1: "GPSLatitudeRef", 2: "GPSLatitude", 3: "GPSLongitudeRef", 4: "GPSLongitude", 5: "GPSAltitudeRef", 6: "GPSAltitude", 7: "GPSTimeStamp", 12: "GPSSpeedRef", 13: "GPSSpeed", 16: "GPSImgDirectionRef", 17: "GPSImgDirection", 18: "GPSMapDatum", 29: "GPSDateStamp" };
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

/** Parse a TIFF-structured EXIF block (starting at "II*\0" / "MM\0*"). */
export function parseExif(t: Uint8Array): { exif: Record<string, unknown>; gps?: { latitude?: number; longitude?: number; altitude?: number } } {
  const le = t[0] === 0x49, u16 = (o: number) => (le ? le16(t, o) : be16(t, o)), u32 = (o: number) => (le ? le32(t, o) : be32(t, o));
  const exif: Record<string, unknown> = {}, gpsRaw: Record<string, unknown> = {}, seen = new Set<number>();
  const ifd = (at: number, names: Record<number, string>, into: Record<string, unknown>, first = false) => {
    if (!at || at + 2 > t.length || seen.has(at)) return;
    seen.add(at);
    const n = u16(at);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > t.length) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4), size = (SIZE[type] ?? 1) * count, vo = size <= 4 ? e + 8 : u32(e + 8);
      if (tag === 0x8769 || tag === 0x8825) { ifd(u32(e + 8), tag === 0x8825 ? GPS : TAGS, tag === 0x8825 ? gpsRaw : exif); continue; }
      const name = names[tag];
      if (!name || vo + size > t.length) continue;
      let v: unknown;
      if (type === 2) v = ascii(t, vo, count).replace(/\0+$/, "").trim();
      else if (type === 7) { const raw = t.subarray(vo, vo + Math.min(count, 64)); v = name === "UserComment" ? ascii(raw, 8, raw.length - 8).replace(/\0+$/, "").trim() : /^[\x20-\x7e]*$/.test(ascii(raw, 0, raw.length)) ? ascii(raw, 0, raw.length) : Array.from(raw); }
      else {
        const vals: number[] = [];
        for (let k = 0; k < Math.min(count, 32); k++) {
          const o = vo + k * (SIZE[type] ?? 1);
          vals.push(type === 3 ? u16(o) : type === 4 ? u32(o) : type === 8 ? (u16(o) << 16) >> 16 : type === 9 ? u32(o) | 0 : type === 5 ? u32(o) / (u32(o + 4) || 1) : type === 10 ? (u32(o) | 0) / ((u32(o + 4) | 0) || 1) : t[o]);
        }
        v = vals.length === 1 ? +vals[0].toFixed(6) : vals.map((x) => +x.toFixed(6));
      }
      into[name] = v;
    }
    if (first) { const next = u32(at + 2 + n * 12); if (next) ifd(next, TAGS, (exif.Thumbnail = {}) as Record<string, unknown>); }
  };
  ifd(u32(4), TAGS, exif, true);
  if (typeof exif.ExposureTime === "number" && exif.ExposureTime < 1) exif.ExposureTime = `1/${Math.round(1 / exif.ExposureTime)}`;
  const dms = (v: unknown, ref: unknown) => (Array.isArray(v) && v.length === 3 ? +((v[0] + v[1] / 60 + v[2] / 3600) * (ref === "S" || ref === "W" ? -1 : 1)).toFixed(7) : undefined);
  const gps = Object.keys(gpsRaw).length ? { latitude: dms(gpsRaw.GPSLatitude, gpsRaw.GPSLatitudeRef), longitude: dms(gpsRaw.GPSLongitude, gpsRaw.GPSLongitudeRef), altitude: typeof gpsRaw.GPSAltitude === "number" ? (gpsRaw.GPSAltitudeRef === 1 ? -1 : 1) * gpsRaw.GPSAltitude : undefined, ...gpsRaw } : undefined;
  return { exif, ...(gps && { gps }) };
}

/** The raw EXIF (TIFF) block of a JPEG, PNG, WebP or HEIF file, if any. */
export function exifBlock(b: Uint8Array): Uint8Array | null {
  const f = sniff(b);
  if (f === "jpeg") { const s = jpegSegments(b).segments.find((x) => x.marker === 0xe1 && ascii(x.data, 0, 6) === "Exif\0\0"); return s ? s.data.subarray(6) : null; }
  if (f === "png") return pngChunks(b).find((c) => c.type === "eXIf")?.data ?? null;
  if (f === "webp") { const c = webpChunks(b).find((x) => x.id === "EXIF"); return c ? (ascii(c.data, 0, 6) === "Exif\0\0" ? c.data.subarray(6) : c.data) : null; }
  if (f === "tiff") return b;
  if (f === "heif" || f === "avif") { const h = heifInfo(b), it = h.items.find((i) => i.type === "Exif"); if (!it?.extent) return null; const [o, n] = it.extent, d = b.subarray(o, o + n); return d.subarray(4 + be32(d, 0)); }
  return null;
}
export const exifOrientation = (b: Uint8Array) => { const e = exifBlock(b); if (!e || sniff(b) === "tiff") return 1; try { return Number(parseExif(e).exif.Orientation) || 1; } catch { return 1; } };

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
  if (!ftyp || !meta) throw new Error("Not a HEIF/AVIF file");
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
      return { ...base, width: j.w, height: j.h, bitDepth: 8, colorspace: j.comps.length === 1 ? "grayscale" : j.comps.length === 4 ? "CMYK" : "YCbCr", components: j.comps.length, chromaSubsampling: sub, progressive: j.progressive, estimatedQuality: jpegQuality(j), hasExif: !!exifBlock(b) };
    }
    case "gif": { const g = decodeGif(b); return { ...base, width: g.w, height: g.h, version: g.version, frames: g.frames.length, globalColors: g.globalColors, loop: g.loop === null ? "once" : g.loop || "forever", delays: g.raw.map((r) => r.delay) }; }
    case "webp": return { ...base, ...webpInfo(b) };
    case "bmp": return { ...base, width: le32(b, 18) | 0, height: Math.abs(le32(b, 22) | 0), bitDepth: le16(b, 28), compression: ["none", "RLE8", "RLE4", "bitfields"][le32(b, 30)] ?? le32(b, 30) };
    case "tiff": { const { tags } = tiffTags(b), t = (k: number) => tags.get(k); return { ...base, width: t(256)?.[0], height: t(257)?.[0], bitsPerSample: t(258), samplesPerPixel: t(277)?.[0] ?? 1, compression: ({ 1: "none", 5: "LZW", 7: "JPEG", 8: "Deflate", 32946: "Deflate", 32773: "PackBits" } as Record<number, string>)[t(259)?.[0] ?? 1] ?? t(259)?.[0] }; }
    case "ico": return { ...base, images: icoEntries(b).map((e) => ({ width: e.w, height: e.h, bitDepth: e.bpp, png: ascii(b, e.offset + 1, 3) === "PNG" })) };
    case "heif": case "avif": { const h = heifInfo(b), p = h.items.find((i) => i.primary); return { ...base, brand: h.brand, width: p?.width, height: p?.height, bitDepth: p?.bits?.[0], images: h.items.filter((i) => /hvc1|av01|grid|jpeg/.test(i.type)).length }; }
    default: throw new Error("Not a recognised image");
  }
}

export function metadata(b: Uint8Array): Record<string, unknown> {
  const f = sniff(b), out: Record<string, unknown> = { ...imageInfo(b) };
  const ex = exifBlock(b);
  if (ex) Object.assign(out, f === "tiff" ? { exif: parseExif(b).exif } : parseExif(ex));
  if (f === "png") {
    const text: Record<string, string> = {};
    for (const c of pngChunks(b)) {
      const z = c.data.indexOf(0), key = ascii(c.data, 0, Math.max(0, z));
      if (c.type === "tEXt") text[key] = new TextDecoder("latin1").decode(c.data.subarray(z + 1));
      else if (c.type === "zTXt") text[key] = new TextDecoder("latin1").decode(unzlibSync(c.data.subarray(z + 2)));
      else if (c.type === "iTXt") { let p = z + 3; p = c.data.indexOf(0, p) + 1; p = c.data.indexOf(0, p) + 1; const body = c.data.subarray(p); text[key] = new TextDecoder().decode(c.data[z + 1] ? unzlibSync(body) : body); }
      else if (c.type === "pHYs" && c.data[8] === 1) out.dpi = Math.round(be32(c.data, 0) * 0.0254);
      else if (c.type === "tIME") out.modified = `${be16(c.data, 0)}-${String(c.data[2]).padStart(2, "0")}-${String(c.data[3]).padStart(2, "0")} ${c.data[4]}:${String(c.data[5]).padStart(2, "0")}`;
    }
    if (Object.keys(text).length) out.text = text;
  }
  if (f === "jpeg") {
    const segs = jpegSegments(b).segments, jfif = segs.find((s) => s.marker === 0xe0 && ascii(s.data, 0, 4) === "JFIF");
    if (jfif && jfif.data[7]) out.dpi = be16(jfif.data, 8);
    const com = segs.filter((s) => s.marker === 0xfe).map((s) => new TextDecoder().decode(s.data));
    if (com.length) out.comments = com;
    const xmp = segs.find((s) => s.marker === 0xe1 && ascii(s.data, 0, 28) === "http://ns.adobe.com/xap/1.0/");
    if (xmp) out.xmp = new TextDecoder().decode(xmp.data.subarray(29)).slice(0, 4000);
    if (segs.some((s) => s.marker === 0xe2 && ascii(s.data, 0, 11) === "ICC_PROFILE")) out.iccProfile = true;
  }
  if (f === "gif") { const c = decodeGif(b).comments; if (c.length) out.comments = c; }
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
  throw new Error(`Can't strip metadata from ${f ?? "this file"}`);
}
