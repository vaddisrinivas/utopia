// Barcode reader: QR, Data Matrix, Aztec, PDF417, EAN/UPC, Code 128/39/93, ITF, Codabar and more via @zxing/library.
import { UserError } from "@utopia/util/say";
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, InvertedLuminanceSource, type LuminanceSource, MultiFormatReader, type Result, RGBLuminanceSource } from "@zxing/library";
import { type Bytes, type Tool } from "./kit";
import { fils, T } from "./devutil-lib";
import { decodeImage, encodeImage } from "./image-formats";
import { luma, newImg, type Img } from "./image-core";
import { over, rotate, resize } from "./image-ops";
import { pngGrid, qr, symbol, type Grid } from "./devutil-codes";

/** Decode every code in an image (as is, then inverted), as TYPE:text; tiny images are enlarged first.
 *  After each hit the parts of the image left of, right of, above and below the code are searched again
 *  (ZXing's GenericMultipleBarcodeReader, which the JS port lacks). When nothing decodes, overlapping halves are
 *  tried once, since two QR codes in one picture confuse the single-code QR detector. */
export function scanImage(im: Img): string[] {
  if (im.w * im.h > 4e6) { const f = Math.sqrt(4e6 / (im.w * im.h)); im = resize(im, im.w * f, im.h * f); }
  if (Math.min(im.w, im.h) < 60) { const f = 120 / Math.min(im.w, im.h); im = resize(im, im.w * f, im.h * f); }
  const lum = new Uint8ClampedArray(im.w * im.h), d = im.d, reader = new MultiFormatReader();
  for (let i = 0; i < lum.length; i++) { const a = d[i * 4 + 3] / 255; lum[i] = luma(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) * a + 255 * (1 - a); }
  reader.setHints(new Map([[DecodeHintType.TRY_HARDER, true]]));
  const found = new Map<string, true>(), MIN = 100;
  const walk = (s: LuminanceSource, depth: number) => {
    let r: Result;
    const w = s.getWidth(), h = s.getHeight();
    try { r = reader.decode(new BinaryBitmap(new HybridBinarizer(s))); } catch {
      if (depth) return;
      const cw = Math.round(w * 0.6), chh = Math.round(h * 0.6);
      if (w > 2 * MIN) { walk(s.crop(0, 0, cw, h), 1); walk(s.crop(w - cw, 0, cw, h), 1); }
      if (h > 2 * MIN) { walk(s.crop(0, 0, w, chh), 1); walk(s.crop(0, h - chh, w, chh), 1); }
      return;
    }
    const f = BarcodeFormat[r.getBarcodeFormat()];
    found.set(`${f === "QR_CODE" ? "QR-Code" : f.replace(/_/g, "-")}:${r.getText()}`, true);
    const pts = r.getResultPoints().filter(Boolean);
    if (!pts.length || depth >= 4) return;
    const xs = pts.map((p) => p.getX()), ys = pts.map((p) => p.getY());
    const minX = Math.max(0, Math.floor(Math.min(...xs))), maxX = Math.min(w, Math.ceil(Math.max(...xs))), minY = Math.max(0, Math.floor(Math.min(...ys))), maxY = Math.min(h, Math.ceil(Math.max(...ys)));
    if (minX > MIN) walk(s.crop(0, 0, minX, h), depth + 1);
    if (minY > MIN) walk(s.crop(0, 0, w, minY), depth + 1);
    if (maxX < w - MIN) walk(s.crop(maxX, 0, w - maxX, h), depth + 1);
    if (maxY < h - MIN) walk(s.crop(0, maxY, w, h - maxY), depth + 1);
  };
  const src = new RGBLuminanceSource(lum, im.w, im.h);
  for (const s of [src, new InvertedLuminanceSource(src)]) { walk(s, 0); if (found.size) break; }
  return [...found.keys()];
}

// ---- fixtures: codes rendered by our own encoder
const grayPng = (g: Grid, scale: number, quiet: number) => ({ name: "code.png", mime: "image/png", data: pngGrid(g, scale, quiet) });
const flip = (g: Grid, cells: [number, number][]) => { const c = g.map((r) => r.slice()); for (const [x, y] of cells) c[y][x] = !c[y][x]; return c; };
const rotated = (g: Grid, deg: number) => { const im = decodeImage(pngGrid(g, 6, 4)), r = rotate(im, deg, [255, 255, 255, 255]); return r; };
const imgFile = (im: Img) => ({ name: "photo.png", mime: "image/png", data: encodeImage(im, "png") });
const oneD = (type: string, data: string) => { const { grid, quiet } = symbol(type, data); return grayPng(grid, 2, quiet); };
/** Several codes side by side on one white canvas. */
const sheet = (...parts: { data: Uint8Array }[]) => {
  const ims = parts.map((p) => decodeImage(p.data)), gap = 120, im = newImg(ims.reduce((s, x) => s + x.w + gap, gap), Math.max(...ims.map((x) => x.h)) + 2 * gap, [255, 255, 255, 255]);
  let x = gap; for (const p of ims) { over(im, p, x, gap); x += p.w + gap; }
  return imgFile(im);
};

export const tools: Tool[] = [
  T("util.barcode-scan", "Scan Barcodes in an Image", "image", "Read the QR code, Data Matrix or EAN/UPC, Code 128, Code 39 or other barcode in each picture; one result per line as TYPE:text.",
    [fils("images", "image/*")],
    (i) => {
      const list = (Array.isArray(i.images) ? i.images : [i.images]).filter(Boolean) as Bytes[];
      if (!list.length) throw new UserError("Pick an image first");
      const lines = list.flatMap((b) => scanImage(decodeImage(b.data)).map((t) => (list.length > 1 ? `${b.name}: ${t}` : t)));
      if (!lines.length) throw new UserError("No barcode found. Try a sharper, closer, evenly lit photo.");
      return lines.join("\n");
    },
    () => [[{ images: [grayPng(qr("HELLO WORLD", "M"), 4, 4)] }, "QR-Code:HELLO WORLD"],
      [{ images: [grayPng(flip(qr("https://example.com/ß?q=1", "H"), [[9, 9], [10, 12], [14, 15], [20, 20], [11, 22], [16, 24]]), 3, 4)] }, "QR-Code:https://example.com/ß?q=1"],
      [{ images: [grayPng(qr("0123456789".repeat(30), "Q"), 2, 4)] }, `QR-Code:${"0123456789".repeat(30)}`],
      [{ images: [imgFile(rotated(qr("Grüße 👋 from Utopia — a longer line so the code needs alignment patterns", "M"), 17))] }, "QR-Code:Grüße 👋 from Utopia — a longer line so the code needs alignment patterns"],
      [{ images: [oneD("EANX", "590123412345")] }, "EAN-13:5901234123457"],
      [{ images: [oneD("UPCA", "03600029145")] }, "UPC-A:036000291452"],
      [{ images: [oneD("EANX", "9638507")] }, "EAN-8:96385074"],
      [{ images: [oneD("CODE128", "Hello-123 x9")] }, "CODE-128:Hello-123 x9"],
      [{ images: [oneD("CODE39", "CODE-39")] }, "CODE-39:CODE-39"],
      [{ images: [sheet(grayPng(qr("FIRST", "M"), 4, 4), oneD("CODE128", "Middle-128"), grayPng(qr("SECOND", "M"), 4, 4))] }, "QR-Code:FIRST\nQR-Code:SECOND\nCODE-128:Middle-128"]]),
];
