// Tiny images built in code for the image tools' own tests, plus checks on tool output.
import { Buf, newImg, type Img, type RGBA } from "./image-core";
import { decodeImage } from "./image-formats";
import { encodeGif } from "./image-gif";
import { encodeJpeg } from "./image-jpeg";
import { encodePng } from "./image-png";
import { encodeWebp, encodeWebpAnim, loadWebp } from "./image-webp";
import { file, isBytes, type Bytes, type Out } from "./kit";

export const paintImg = (w: number, h: number, f: (x: number, y: number) => RGBA): Img => { const im = newImg(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) im.d.set(f(x, y), (y * w + x) * 4); return im; };
const memo = <T>(f: () => T) => { let v: T | undefined; return () => (v ??= f()); };
export const RED: RGBA = [255, 0, 0, 255], BLUE: RGBA = [0, 0, 255, 255], WHITE: RGBA = [255, 255, 255, 255], BLACK: RGBA = [0, 0, 0, 255];
export const pngOf = (im: Img, name = "test.png") => file(name, encodePng(im), "image/png");
export const solid = (w: number, h: number, c: RGBA) => pngOf(paintImg(w, h, () => c), "solid.png");
/** Left half red, right half blue. */
export const halves = memo(() => pngOf(paintImg(8, 4, (x) => (x < 4 ? RED : BLUE)), "halves.png"));
/** Smooth colour gradient with a dark disc: a stand-in for a photo. */
export const photoImg = memo(() => paintImg(32, 24, (x, y) => (Math.hypot(x - 20, y - 12) < 6 ? [30, 30, 40, 255] : [x * 8, y * 10, 255 - x * 4, 255])));
export const photo = memo(() => pngOf(photoImg(), "photo.png"));
export const photoJpg = memo(() => file("photo.jpg", encodeJpeg(photoImg(), 95), "image/jpeg"));
/** A dark square on white with a white margin (for trim, trace, signature). */
export const inked = memo(() => pngOf(paintImg(20, 20, (x, y) => (x >= 5 && x < 15 && y >= 6 && y < 14 ? BLACK : WHITE)), "ink.png"));
/** 32×16 JPEG, left half red, right half blue (whole 16×16 MCUs, for lossless rotation). */
export const quadJpg = memo(() => file("quad.jpg", encodeJpeg(paintImg(32, 16, (x) => (x < 16 ? RED : BLUE)), 90), "image/jpeg"));
export const gif2 = memo(() => file("anim.gif", encodeGif([{ img: paintImg(8, 6, () => RED), delay: 10 }, { img: paintImg(8, 6, (x) => (x < 4 ? RED : BLUE)), delay: 20 }], { optimize: true }), "image/gif"));
export const webpFx = memo(async () => (await loadWebp(), file("pic.webp", encodeWebp(photoImg()), "image/webp")));
/** Animated WebP, 4×4: a blue frame then a red one. */
export const webpAnim = memo(async () => (await loadWebp(), file("anim.webp", encodeWebpAnim([{ img: paintImg(4, 4, () => BLUE), delay: 10 }, { img: paintImg(4, 4, () => RED), delay: 30 }], 0), "image/webp")));
export const svgFx = (body = '<rect x="0" y="0" width="10" height="10" fill="#ff0000"/><circle cx="15" cy="5" r="4" fill="blue"/>') => file("pic.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" width="20" height="10">${body}</svg>`, "image/svg+xml");

/** A JPEG carrying EXIF: camera make/model, orientation, a capture date and GPS. */
export const exifJpg = memo(() => {
  const ascii = (s: string) => [...s, "\0"].map((c) => c.charCodeAt(0));
  type E = [number, number, number[]]; // tag, type, raw values (bytes for ASCII, else numbers)
  const ifd = (entries: E[], at: number, extra: Buf) => {
    const b = new Buf(), data = at + 2 + entries.length * 12 + 4;
    b.u16(entries.length, true);
    for (const [tag, type, v] of entries) {
      const size = type === 2 ? v.length : type === 3 ? 2 * v.length : type === 5 ? 4 * v.length : 4 * v.length, cnt = type === 5 ? v.length / 2 : v.length;
      b.u16(tag, true).u16(type, true).u32(cnt, true);
      if (size <= 4) { const t = new Buf(); for (const x of v) type === 2 ? t.u8(x) : type === 3 ? t.u16(x, true) : t.u32(x, true); const p = t.done(); b.bytes(p); for (let k = p.length; k < 4; k++) b.u8(0); }
      else { b.u32(data + extra.n, true); for (const x of v) type === 2 ? extra.u8(x) : extra.u32(x, true); }
    }
    return b.u32(0, true).done();
  };
  // Layout: header(8) | IFD0 | its data | Exif IFD | its data | GPS IFD | its data
  const build = () => {
    const out = new Buf().str("II").u16(42, true).u32(8, true);
    const ifd0 = (exifAt: number, gpsAt: number) => [[0x10f, 2, ascii("Utopia")], [0x110, 2, ascii("TestCam 1")], [0x112, 3, [6]], [0x8769, 4, [exifAt]], [0x8825, 4, [gpsAt]]] as E[];
    let x0 = new Buf(), b0 = ifd(ifd0(0, 0), 8, x0);
    const exifAt = 8 + b0.length + x0.n;
    const x1 = new Buf(), b1 = ifd([[0x829d, 5, [28, 10]], [0x9003, 2, ascii("2026:12:06 10:30:00")]], exifAt, x1);
    const gpsAt = exifAt + b1.length + x1.n;
    const x2 = new Buf(), b2 = ifd([[1, 2, ascii("N")], [2, 5, [37, 1, 46, 1, 30, 1]], [3, 2, ascii("W")], [4, 5, [122, 1, 25, 1, 9, 1]]], gpsAt, x2);
    x0 = new Buf(); b0 = ifd(ifd0(exifAt, gpsAt), 8, x0);
    return out.bytes(b0).bytes(x0.done()).bytes(b1).bytes(x1.done()).bytes(b2).bytes(x2.done()).done();
  };
  const tiff = build(), seg = { marker: 0xe1, data: new Uint8Array([69, 120, 105, 102, 0, 0, ...tiff]) };
  return file("exif.jpg", encodeJpeg(paintImg(16, 8, (x) => (x < 8 ? RED : BLUE)), 92, { segments: [seg, { marker: 0xfe, data: new TextEncoder().encode("hello") }] }), "image/jpeg");
});

/** A minimal HEIF container (no image data): primary 640×480 HEVC item, a 160×120 thumbnail and EXIF. */
export const heifFx = memo(() => {
  const box = (type: string, body: number[] | Uint8Array, full?: [number, number]) => { const b = new Buf(), inner = new Buf(); if (full) inner.u8(full[0]).u8(0).u16(full[1]); inner.bytes(body); const d = inner.done(); return b.u32(d.length + 8).str(type).bytes(d).done(); };
  const cat = (...p: Uint8Array[]) => p.reduce((a, c) => new Uint8Array([...a, ...c]), new Uint8Array());
  const s = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const infe = (id: number, t: string) => box("infe", [0, id, 0, 0, ...s(t), 0], [2, 0]);
  const u32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const ftyp = box("ftyp", [...s("heic"), 0, 0, 0, 0, ...s("mif1"), ...s("heic")]);
  const meta = box("meta", cat(
    box("hdlr", [0, 0, 0, 0, ...s("pict"), ...Array(12).fill(0), 0], [0, 0]),
    box("pitm", [0, 1], [0, 0]),
    box("iinf", cat(new Uint8Array([0, 3]), infe(1, "hvc1"), infe(2, "hvc1"), infe(3, "Exif")), [0, 0]),
    box("iref", box("thmb", [0, 2, 0, 1, 0, 1]), [0, 0]),
    box("iprp", cat(box("ipco", cat(box("ispe", [...u32(640), ...u32(480)], [0, 0]), box("ispe", [...u32(160), ...u32(120)], [0, 0]), box("pixi", [3, 8, 8, 8], [0, 0]))), box("ipma", [0, 0, 0, 2, 0, 1, 2, 0x81, 3, 0, 2, 1, 2], [0, 0]))),
  ), [0, 0]);
  return file("photo.heic", cat(ftyp, meta), "image/heic");
});

// ---- Checks on output

export const firstFile = (o: Out): Bytes | undefined => (isBytes(o) ? o : Array.isArray(o) && isBytes(o[0]) ? (o[0] as Bytes) : undefined);
export const pic = (o: Out): Img | null => { const f = firstFile(o); try { return f ? decodeImage(f.data) : null; } catch { return null; } };
/** Output is an image of this size (0 = any) passing an optional pixel check. */
export const isImg = (w = 0, h = 0, f?: (im: Img) => boolean) => (o: Out) => { const im = pic(o); return !!im && (!w || im.w === w) && (!h || im.h === h) && (!f || f(im)); };
export const at = (im: Img, x: number, y: number) => Array.from(im.d.subarray((y * im.w + x) * 4, (y * im.w + x) * 4 + 4));
export const count = (im: Img, f: (p: number[]) => boolean) => { let c = 0; for (let i = 0; i < im.d.length; i += 4) if (f(Array.from(im.d.subarray(i, i + 4)))) c++; return c; };
export const near = (a: number[], b: number[], tol = 3) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);
export const isFiles = (n: number, f?: (fs: Bytes[]) => boolean) => (o: Out) => Array.isArray(o) && o.length === n && o.every(isBytes) && (!f || f(o as Bytes[]));
