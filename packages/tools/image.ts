// Image tools: everything decodes, edits and encodes on the device with our own codecs (image-*.ts).
import { UserError } from "@utopia/util/say";
import { clamp, luma, newImg, opaque, parseColor, quantize, remap, toHex, type Img } from "./image-core";
import { drawText, drawTextOutlined, measureText, wrapText } from "./image-draw";
import { at, BLACK, BLUE, count, exifJpg, firstFile, gif2, halves, heifFx, inked, isFiles, isImg, near, paintImg, photo, photoImg, photoJpg, pngOf, quadJpg, RED, solid, svgFx, webpAnim, webpFx, WHITE } from "./image-fixtures";
import { decodeImage, encodeImage, EXT, MIME, normFormat, OUT_FORMATS, sniff, type OutFormat } from "./image-formats";
import { decodeGif, encodeGif, setGifDelay } from "./image-gif";
import { jpegQuality, parseJpeg, rotateJpeg, writeJpeg, encodeJpeg, decodeJpeg } from "./image-jpeg";
import { exifOrientation, heifInfo, imageInfo, metadata, stripMetadata } from "./image-meta";
import * as op from "./image-ops";
import { pdf } from "./image-pdf";
import { decodePng, encodeIndexed, encodePng, pngHeader } from "./image-png";
import { renderSvg, smoothPath, traceBitmap, traceToSvg } from "./image-svg";
import { decodeWebpAnim, encodeWebp, encodeWebpAnim, webpInfo } from "./image-webp";
import { file, stem, str, tool, type Bytes, type Check, type Field, type Inputs, type Tool } from "./kit";

// ---- Shared plumbing

export const IMG: Field = { name: "image", kind: "file", accept: "image/*" };
export const IMGS: Field = { name: "images", kind: "files", accept: "image/*" };
export const num = (name: string, value: number, hint?: string, label?: string): Field => ({ name, kind: "number", value, ...(hint && { hint }), ...(label && { label }) });
export const txt = (name: string, value: string, hint?: string, label?: string): Field => ({ name, value, ...(hint && { hint }), ...(label && { label }) });
export const pick = (name: string, options: string[], value = options[0], label?: string): Field => ({ name, kind: "choice", options, value, ...(label && { label }) });
const GRAV = pick("gravity", op.GRAVITY, "southeast");

export const load = (b: Bytes): Img => { if (!b?.data) throw new UserError("Choose an image first"); return decodeImage(b.data); };
/** Encode a result: keep the input's format when it can hold the result (JPEG can't hold transparency), else PNG. */
export function save(im: Img, src: Bytes | string, suffix: string, force?: OutFormat, quality = 92): Bytes {
  const f0 = typeof src === "string" ? null : sniff(src.data);
  let f: OutFormat = force ?? (f0 === "jpeg" || f0 === "webp" || f0 === "bmp" || f0 === "tiff" ? f0 : "png");
  if (f === "jpeg" && !opaque(im)) f = "png";
  const base = typeof src === "string" ? src : stem(src.name || "image");
  return file(`${base}${suffix ? "-" + suffix : ""}.${EXT[f]}`, encodeImage(im, f, quality), MIME[f]);
}
/** A one-image-in, one-image-out tool. */
export const imgTool = (id: string, name: string, summary: string, fields: Field[], f: (im: Img, i: Inputs) => Img, tests: Check[], suffix = id.replace(/^image\./, ""), force?: OutFormat, group: Tool["group"] = "image") =>
  tool({ id, name, summary, group, in: [IMG, ...fields], run: (i) => save(f(load(i.image), i), i.image, suffix, force), tests });
const n = (v: unknown, d: number) => (v === undefined || v === null || v === "" || isNaN(+(v as number)) ? d : +(v as number));
const pct = (v: unknown, d: number) => clamp(n(v, d), 0, 100) / 100;
const frames = (b: Bytes) => { const f = sniff(b.data); if (f === "gif") return decodeGif(b.data); if (f === "webp") { const a = decodeWebpAnim(b.data); return { w: a.w, h: a.h, loop: a.loop, frames: a.frames }; } const img = load(b); return { w: img.w, h: img.h, loop: 0, frames: [{ img, delay: 10 }] }; };
const gifOut = (b: Bytes) => { if (sniff(b.data) !== "gif") throw new UserError("Choose a GIF"); return b; };
/** Test input with a WebP fixture, built only when a test awaits it (so importing the tools doesn't load the codec). */
const webpIn = (fx: typeof webpFx) => ({ then: (ok, no) => fx().then((image) => ({ image })).then(ok, no) }) as Promise<Inputs>;
const parseGrid = (s: unknown, d = 3): [number, number] => { const m = /^\s*(\d+)\s*[x×*]\s*(\d*)\s*$/i.exec(String(s ?? "")); if (!m) { const k = n(s, d); return [k, k]; } return [Math.max(1, +m[1]), Math.max(0, +m[2] || 0)]; };

// ---- Tools

export const tools: Tool[] = [
  // Geometry
  imgTool("image.resize", "Resize Image", "Resize to 800x (width), x600 (height), 800x600 (fit inside), 800x600! (exact) or 50%.", [txt("size", "50%", "800x | x600 | 800x600 | 50%")], (im, i) => op.resize(im, ...op.geometry(i.size, im.w, im.h)), [
    [{ image: photo(), size: "50%" }, isImg(16, 12)], [{ image: photo(), size: "x6" }, isImg(8, 6)], [{ image: photo(), size: "10x10" }, isImg(10, 8)], [{ image: halves(), size: "16x8!" }, isImg(16, 8, (im) => near(at(im, 0, 0), RED) && near(at(im, 15, 7), BLUE))],
  ]),
  imgTool("image.crop", "Crop Image", "Cut out a WxH box at offset +X+Y, e.g. 400x300+10+20.", [txt("geometry", "4x4+2+0", "WxH+X+Y")], (im, i) => {
    const m = /^\s*(\d+)\s*x\s*(\d+)\s*(?:([+-]\d+)\s*([+-]\d+))?\s*$/i.exec(String(i.geometry ?? ""));
    if (!m) throw new UserError("Geometry should look like 400x300+10+20");
    return op.crop(im, +(m[3] ?? 0), +(m[4] ?? 0), +m[1], +m[2]);
  }, [[{ image: halves(), geometry: "4x4+2+0" }, isImg(4, 4, (im) => near(at(im, 1, 0), RED) && near(at(im, 2, 0), BLUE))], [{ image: halves(), geometry: "2x2+6+2" }, isImg(2, 2, (im) => near(at(im, 0, 0), BLUE))]]),
  imgTool("image.fit-crop", "Resize & Crop to Exact Size", "Fill exactly WxH, centre-cropping the overflow (posts, banners, avatars).", [txt("size", "1080x1080", "1080x1080, 1080x1920, 1280x720, 1500x500, 400x400")], (im, i) => { const [w, h] = op.geometry(String(i.size).replace(/!?$/, "!"), im.w, im.h); return op.cover(im, w, h); }, [
    [{ image: halves(), size: "4x4" }, isImg(4, 4, (im) => near(at(im, 0, 0), RED, 40) && near(at(im, 3, 3), BLUE, 40))], [{ image: photo(), size: "10x30" }, isImg(10, 30)],
  ]),
  imgTool("image.contain", "Fit Inside (Letterbox)", "Fit within WxH and pad the rest with a colour.", [txt("size", "1080x1080"), txt("color", "white")], (im, i) => { const [w, h] = op.geometry(String(i.size).replace(/!?$/, "!"), im.w, im.h); return op.contain(im, w, h, parseColor(i.color, [255, 255, 255, 255])); }, [
    [{ image: halves(), size: "8x8", color: "white" }, isImg(8, 8, (im) => near(at(im, 0, 0), [255, 255, 255, 255]) && near(at(im, 0, 3), RED, 30))], [{ image: halves(), size: "4x10", color: "#000" }, isImg(4, 10, (im) => near(at(im, 0, 0), BLACK))],
  ]),
  imgTool("image.rotate", "Rotate Image", "Rotate by degrees, clockwise (negative = counter-clockwise). Odd angles get a transparent background.", [num("degrees", 90)], (im, i) => op.rotate(im, n(i.degrees, 90)), [
    [{ image: halves(), degrees: 90 }, isImg(4, 8, (im) => near(at(im, 0, 0), RED) && near(at(im, 0, 7), BLUE))], [{ image: halves(), degrees: -90 }, isImg(4, 8, (im) => near(at(im, 0, 0), BLUE))], [{ image: halves(), degrees: 45 }, isImg(9, 9, (im) => at(im, 0, 0)[3] === 0)],
  ]),
  imgTool("image.flip", "Flip / Mirror Image", "Flip upside-down (flip) or mirror left-right (flop).", [pick("axis", ["flop", "flip"])], (im, i) => op.flip(im, i.axis !== "flip"), [
    [{ image: halves(), axis: "flop" }, isImg(8, 4, (im) => near(at(im, 0, 0), BLUE) && near(at(im, 7, 0), RED))], [{ image: halves(), axis: "flip" }, isImg(8, 4, (im) => near(at(im, 0, 0), RED))],
  ]),
  tool({
    id: "image.auto-orient", name: "Auto-Orient (EXIF)", summary: "Rotate the pixels to match the camera's EXIF orientation, then drop the tag.", group: "image", in: [IMG],
    run: async (i) => save(op.orient(load(i.image), await exifOrientation(i.image.data)), i.image, "oriented"),
    tests: [[{ image: exifJpg() }, isImg(8, 16, (im) => near(at(im, 4, 2), RED, 12) && near(at(im, 4, 13), BLUE, 12))], [{ image: halves() }, isImg(8, 4)]],
  }),
  imgTool("image.trim", "Auto-Trim Borders", "Crop away uniform borders (the colour of the top-left corner).", [num("fuzz", 5, "% tolerance")], (im, i) => op.trim(im, pct(i.fuzz, 5)), [
    [{ image: inked(), fuzz: 5 }, isImg(10, 8, (im) => near(at(im, 0, 0), BLACK))], [{ image: solid(4, 4, RED) }, isImg(4, 4)],
  ]),
  imgTool("image.border", "Add Border", "A solid border of a colour and width around the image.", [txt("color", "#000000"), num("width", 10)], (im, i) => { const w = Math.max(0, Math.round(n(i.width, 10))); return op.pad(im, w, w, w, w, parseColor(i.color)); }, [
    [{ image: solid(4, 4, RED), color: "#00f", width: 2 }, isImg(8, 8, (im) => near(at(im, 0, 0), BLUE) && near(at(im, 3, 3), RED))], [{ image: halves(), color: "white", width: 1 }, isImg(10, 6, (im) => near(at(im, 0, 0), WHITE) && near(at(im, 1, 1), RED) && near(at(im, 8, 4), BLUE))],
  ]),
  imgTool("image.grayscale", "Grayscale Image", "Convert to shades of grey (by perceived brightness).", [], (im) => op.grayscale(im), [
    [{ image: halves() }, isImg(8, 4, (im) => near(at(im, 0, 0), [76, 76, 76, 255], 1) && near(at(im, 7, 0), [29, 29, 29, 255], 1))],
  ]),
  imgTool("image.invert", "Invert Colours", "Photographic negative.", [], (im) => op.invert(im), [[{ image: halves() }, isImg(8, 4, (im) => near(at(im, 0, 0), [0, 255, 255, 255], 0))]]),
  imgTool("image.sepia", "Sepia Filter", "Warm old-photo sepia tone.", [num("percent", 80)], (im, i) => op.sepia(im, n(i.percent, 80)), [
    [{ image: solid(2, 2, [128, 128, 128, 255]), percent: 100 }, isImg(2, 2, (im) => { const [r, g, b] = at(im, 0, 0); return r > g && g > b; })], [{ image: solid(2, 2, [128, 128, 128, 255]), percent: 0 }, isImg(2, 2, (im) => near(at(im, 0, 0), [128, 128, 128, 255], 0))],
  ]),
  imgTool("image.brightness-contrast", "Brightness & Contrast", "Adjust brightness and contrast, each from -100 to 100.", [num("brightness", 10), num("contrast", 0)], (im, i) => op.brightnessContrast(im, n(i.brightness, 10), n(i.contrast, 0)), [
    [{ image: solid(2, 2, [100, 100, 100, 255]), brightness: 10, contrast: 0 }, isImg(2, 2, (im) => near(at(im, 0, 0), [126, 126, 126, 255], 1))], [{ image: solid(2, 2, [100, 100, 100, 255]), brightness: 0, contrast: 50 }, isImg(2, 2, (im) => near(at(im, 0, 0), [44, 44, 44, 255], 1))],
  ]),
  imgTool("image.gamma", "Gamma Correction", "Adjust gamma (above 1 brightens midtones).", [txt("gamma", "1.2")], (im, i) => op.gamma(im, n(i.gamma, 1.2)), [
    [{ image: solid(2, 2, [64, 64, 64, 255]), gamma: "2" }, isImg(2, 2, (im) => near(at(im, 0, 0), [128, 128, 128, 255], 1))], [{ image: solid(2, 2, [64, 64, 64, 255]), gamma: "1" }, isImg(2, 2, (im) => near(at(im, 0, 0), [64, 64, 64, 255], 0))],
  ]),
  imgTool("image.modulate", "Hue / Saturation / Brightness", "Percent brightness, saturation and hue (100 = unchanged; 0 or 200 = hue turned 180°).", [num("brightness", 100), num("saturation", 100), num("hue", 100, "100 = no shift; 0/200 = 180°")], (im, i) => op.modulate(im, n(i.brightness, 100), n(i.saturation, 100), n(i.hue, 100)), [
    [{ image: solid(2, 2, RED), brightness: 100, saturation: 100, hue: 200 }, isImg(2, 2, (im) => near(at(im, 0, 0), [0, 255, 255, 255], 1))], [{ image: solid(2, 2, RED), brightness: 100, saturation: 0, hue: 100 }, isImg(2, 2, (im) => near(at(im, 0, 0), [128, 128, 128, 255], 1))],
  ]),
  imgTool("image.normalize", "Normalize / Auto Levels", "Stretch the contrast to the full range.", [], (im) => op.normalize(im), [
    [{ image: pngOf(paintImg(16, 1, (x) => [100 + x * 3, 100 + x * 3, 100 + x * 3, 255])) }, isImg(16, 1, (im) => at(im, 0, 0)[0] < 10 && at(im, 15, 0)[0] > 245)], [{ image: halves() }, isImg(8, 4, (im) => near(at(im, 0, 0), RED, 0) && near(at(im, 7, 0), BLUE, 0))],
  ]),
  imgTool("image.solarize", "Solarize", "Invert the pixels brighter than a threshold.", [num("percent", 50)], (im, i) => op.solarize(im, n(i.percent, 50)), [
    [{ image: halves(), percent: 50 }, isImg(8, 4, (im) => near(at(im, 0, 0), [0, 0, 0, 255], 0) && near(at(im, 7, 0), [0, 0, 0, 255], 0))], [{ image: solid(1, 1, [100, 200, 30, 255]), percent: 50 }, isImg(1, 1, (im) => near(at(im, 0, 0), [100, 55, 30, 255], 0))],
  ]),
  imgTool("image.threshold", "Black & White Threshold", "Pure black or white at a brightness threshold.", [num("percent", 50)], (im, i) => op.threshold(im, n(i.percent, 50)), [
    [{ image: halves(), percent: 25 }, isImg(8, 4, (im) => near(at(im, 0, 0), WHITE, 0) && near(at(im, 7, 0), BLACK, 0))], [{ image: halves(), percent: 90 }, isImg(8, 4, (im) => near(at(im, 0, 0), BLACK, 0))],
  ]),
  imgTool("image.posterize", "Posterize", "Reduce each channel to N levels.", [num("levels", 4)], (im, i) => op.posterize(im, n(i.levels, 4)), [
    [{ image: solid(1, 1, [100, 200, 30, 255]), levels: 4 }, isImg(1, 1, (im) => near(at(im, 0, 0), [85, 170, 0, 255], 0))], [{ image: photo(), levels: 2 }, isImg(32, 24, (im) => [...im.d].every((v) => v === 0 || v === 255))],
  ]),
  imgTool("image.opacity", "Image Opacity", "Scale the transparency (0 = invisible, 1 = unchanged). Saved as PNG.", [txt("factor", "0.5")], (im, i) => op.opacity(im, n(i.factor, 0.5)), [
    [{ image: solid(2, 2, RED), factor: "0.5" }, isImg(2, 2, (im) => Math.abs(at(im, 0, 0)[3] - 128) <= 1)], [{ image: photoJpg(), factor: "0" }, (o) => firstFile(o)?.mime === "image/png" && isImg(32, 24, (im) => at(im, 5, 5)[3] === 0)(o)],
  ], "opacity", "png"),
  imgTool("image.blur", "Blur Image", "Gaussian blur; sigma is the softness in pixels.", [num("sigma", 4)], (im, i) => op.blur(im, n(i.sigma, 4)), [
    [{ image: halves(), sigma: 2 }, isImg(8, 4, (im) => { const p = at(im, 4, 2); return p[0] > 40 && p[0] < 215 && p[2] > 40 && p[2] < 215; })], [{ image: solid(6, 6, RED), sigma: 3 }, isImg(6, 6, (im) => near(at(im, 0, 0), RED, 1))],
  ]),
  imgTool("image.sharpen", "Sharpen Image", "Unsharp-mask sharpening; sigma is the detail size.", [num("sigma", 1)], (im, i) => op.sharpen(im, n(i.sigma, 1), 1.5), [
    [{ image: pngOf(paintImg(8, 1, (x) => (x < 4 ? [80, 80, 80, 255] : [160, 160, 160, 255]))), sigma: 1 }, isImg(8, 1, (im) => at(im, 3, 0)[0] < 80 && at(im, 4, 0)[0] > 160)], [{ image: solid(4, 4, [90, 90, 90, 255]) }, isImg(4, 4, (im) => near(at(im, 2, 2), [90, 90, 90, 255], 0))],
  ]),
  imgTool("image.edges", "Edge Detection", "Highlight edges (white on black).", [num("radius", 1)], (im, i) => op.edges(im, Math.max(1, Math.round(n(i.radius, 1)))), [
    [{ image: halves(), radius: 1 }, isImg(8, 4, (im) => at(im, 0, 1)[0] === 0 && at(im, 4, 1)[0] > 30)], [{ image: solid(4, 4, RED) }, isImg(4, 4, (im) => at(im, 2, 2)[0] === 0)],
  ]),
  imgTool("image.emboss", "Emboss", "Relief / embossed look.", [num("radius", 1)], (im, i) => op.emboss(im, Math.max(1, Math.round(n(i.radius, 1)))), [
    [{ image: solid(4, 4, [120, 120, 120, 255]) }, isImg(4, 4, (im) => near(at(im, 1, 1), [120, 120, 120, 255], 0))], [{ image: halves() }, isImg(8, 4, (im) => at(im, 3, 1)[0] !== at(im, 0, 1)[0])],
  ]),
  imgTool("image.sketch", "Photo to Pencil Sketch", "Pencil-sketch look from a photo.", [num("sigma", 5)], (im, i) => op.sketch(im, n(i.sigma, 5)), [
    [{ image: solid(6, 6, WHITE) }, isImg(6, 6, (im) => near(at(im, 3, 3), WHITE, 0))], [{ image: photo(), sigma: 3 }, isImg(32, 24, (im) => at(im, 0, 0)[0] === at(im, 0, 0)[1] && count(im, (p) => p[0] < 200) > 5)],
  ]),
  imgTool("image.vignette", "Vignette", "Darken the corners; larger sigma = softer, wider falloff.", [num("sigma", 10)], (im, i) => op.vignette(im, n(i.sigma, 10)), [
    [{ image: solid(20, 20, WHITE), sigma: 10 }, isImg(20, 20, (im) => at(im, 0, 0)[0] < 120 && at(im, 10, 10)[0] === 255)], [{ image: photo(), sigma: 5 }, isImg(32, 24, (im) => at(im, 0, 0)[2] < 250 && near(at(im, 16, 12), at(photoImg(), 16, 12), 10))],
  ]),
  imgTool("image.film-grain", "Film Grain", "Add Gaussian grain (amount 0–1).", [txt("amount", "0.5")], (im, i) => op.grain(im, n(i.amount, 0.5)), [
    [{ image: solid(16, 16, [128, 128, 128, 255]), amount: "0.5" }, isImg(16, 16, (im) => { let s = 0, diff = 0; for (let k = 0; k < im.d.length; k += 4) { s += im.d[k]; if (im.d[k] !== 128) diff++; } return diff > 200 && Math.abs(s / 256 - 128) < 8; })], [{ image: solid(8, 8, [128, 128, 128, 255]), amount: "0" }, isImg(8, 8, (im) => im.d.every((v, k) => v === (k % 4 === 3 ? 255 : 128)))],
  ]),
  imgTool("image.pixelate", "Pixelate", "Blocky pixel-art look at the original size; percent is the downscale (smaller = bigger blocks).", [num("percent", 10, "downscale %")], (im, i) => op.pixelate(im, 100 / clamp(n(i.percent, 10), 1, 100)), [
    [{ image: photo(), percent: 25 }, isImg(32, 24, (im) => near(at(im, 0, 0), at(im, 3, 3), 0) && near(at(im, 0, 0), at(im, 3, 0), 0))], [{ image: halves(), percent: 50 }, isImg(8, 4, (im) => near(at(im, 0, 0), RED, 0) && near(at(im, 7, 3), BLUE, 0))],
  ]),
  imgTool("image.dither", "Dither", "Floyd–Steinberg dither to N colours.", [num("colors", 8)], (im, i) => op.dither(im, n(i.colors, 8)), [
    [{ image: photo(), colors: 4 }, isImg(32, 24, (im) => new Set(new Uint32Array(im.d.buffer)).size <= 4)], [{ image: halves(), colors: 2 }, isImg(8, 4, (im) => near(at(im, 0, 0), RED, 0) && near(at(im, 7, 0), BLUE, 0))],
  ], "dither", "png"),
  imgTool("image.chroma-key", "Green Screen Remover", "Make one colour (default green) transparent. Saved as PNG.", [txt("color", "#00ff00"), num("fuzz", 20, "% tolerance")], (im, i) => op.keyOut(im, parseColor(i.color, [0, 255, 0, 255]), pct(i.fuzz, 20)), [
    [{ image: pngOf(paintImg(4, 2, (x) => (x < 2 ? [10, 240, 20, 255] : RED))), color: "#00ff00", fuzz: 20 }, isImg(4, 2, (im) => at(im, 0, 0)[3] === 0 && at(im, 3, 0)[3] === 255)], [{ image: halves(), color: "#f00", fuzz: 5 }, isImg(8, 4, (im) => at(im, 0, 0)[3] === 0 && at(im, 7, 0)[3] === 255)],
  ], "keyed", "png"),
  imgTool("image.remove-white-bg", "Remove White Background", "Make near-white pixels transparent. Saved as PNG.", [num("fuzz", 10, "% tolerance")], (im, i) => op.keyOut(im, [255, 255, 255, 255], pct(i.fuzz, 10)), [
    [{ image: inked(), fuzz: 10 }, isImg(20, 20, (im) => at(im, 0, 0)[3] === 0 && at(im, 10, 10)[3] === 255)], [{ image: solid(4, 4, [200, 200, 200, 255]), fuzz: 5 }, isImg(4, 4, (im) => at(im, 0, 0)[3] === 255)],
  ], "nobg", "png"),
  imgTool("image.add-text", "Add Text / Caption", "Draw a caption on an image (built-in pixel font).", [txt("text", "Hello"), pick("gravity", op.GRAVITY, "south"), num("size", 36, "letter height in px"), txt("color", "white"), num("margin", 20)], (im, i) => {
    const size = Math.max(4, n(i.size, 36)), text = wrapText(String(i.text ?? ""), size, im.w - 2 * n(i.margin, 20)), [tw, th] = measureText(text, size), [x, y] = op.place(String(i.gravity), im.w, im.h, tw, th, n(i.margin, 20));
    const out = op.over(newImg(im.w, im.h), im, 0, 0, 1, true), c = parseColor(i.color, [255, 255, 255, 255]);
    drawTextOutlined(out, text, x, y, size, c, luma(c[0], c[1], c[2]) > 128 ? [0, 0, 0, 160] : [255, 255, 255, 160], "center");
    return out;
  }, [[{ image: solid(64, 32, BLACK), text: "HI", gravity: "center", size: 14, color: "white", margin: 2 }, isImg(64, 32, (im) => count(im, (p) => p[0] > 200) > 40 && at(im, 1, 1)[0] < 10)], [{ image: solid(64, 32, WHITE), text: "HI", gravity: "north", size: 8, color: "black", margin: 2 }, isImg(64, 32, (im) => count(im, (p) => p[0] < 60) > 10 && near(at(im, 32, 28), WHITE, 0))]], "text"),
  imgTool("image.watermark", "Watermark Image", "Overlay a logo or mark (scaled to at most a quarter of the width) with an opacity.", [{ name: "mark", kind: "file", accept: "image/*", label: "Watermark" }, num("opacity", 40, "%"), GRAV], (im, i) => {
    let mk = load(i.mark);
    if (mk.w > im.w / 4) mk = op.resize(mk, im.w / 4, (mk.h * im.w) / 4 / mk.w);
    const [x, y] = op.place(String(i.gravity), im.w, im.h, mk.w, mk.h, Math.round(im.w / 40));
    return op.over(op.over(newImg(im.w, im.h), im, 0, 0, 1, true), mk, x, y, pct(i.opacity, 40));
  }, [[{ image: solid(40, 40, WHITE), mark: solid(4, 4, BLACK), opacity: 50, gravity: "southeast" }, isImg(40, 40, (im) => near(at(im, 37, 37), [128, 128, 128, 255], 2) && near(at(im, 5, 5), WHITE, 0))], [{ image: solid(40, 40, WHITE), mark: solid(4, 4, BLACK), opacity: 100, gravity: "northwest" }, isImg(40, 40, (im) => near(at(im, 2, 2), BLACK, 0) && near(at(im, 37, 37), WHITE, 0))]], "watermarked"),

  // Analysis & info
  tool({ id: "image.dimensions", name: "Image Dimensions", summary: "Width × height in pixels (also reads HEIC/AVIF headers).", group: "image", in: [IMG], run: (i) => { const f = sniff(i.image.data); if (f === "heif" || f === "avif") { const p = heifInfo(i.image.data).items.find((x) => x.primary); return `${p?.width}x${p?.height}`; } const im = load(i.image); return `${im.w}x${im.h}`; }, tests: [[{ image: halves() }, "8x4"], [{ image: heifFx() }, "640x480"]] }),
  tool({ id: "image.average-color", name: "Average Colour", summary: "The mean colour of an image, as hex.", group: "image", in: [IMG], run: (i) => { const [r, g, b] = op.averageColor(load(i.image)); return toHex(r, g, b); }, tests: [[{ image: solid(3, 3, [0x33, 0x66, 0x99, 255]) }, "#336699"], [{ image: pngOf(paintImg(2, 1, (x) => (x ? WHITE : BLACK))) }, "#808080"]] }),
  tool({
    id: "image.palette", name: "Extract Colour Palette", summary: "The N dominant colours of an image with their share.", group: "image", in: [IMG, num("n", 6)],
    run: (i) => { const im = load(i.image), p = quantize(im, n(i.n, 6)), total = p.counts.reduce((a, b) => a + b, 0); return p.counts.map((c, k) => ({ hex: toHex(p.colors[k * 4], p.colors[k * 4 + 1], p.colors[k * 4 + 2]), pixels: c, percent: +((c * 100) / total).toFixed(1) })); },
    tests: [[{ image: pngOf(paintImg(8, 4, (x) => (x < 5 ? RED : BLUE))), n: 2 }, [{ hex: "#ff0000", pixels: 20, percent: 62.5 }, { hex: "#0000ff", pixels: 12, percent: 37.5 }]], [{ image: photo(), n: 5 }, (o) => Array.isArray(o) && o.length === 5]],
  }),
  tool({ id: "image.info", name: "Image Format Info", summary: "Format, size, colour type, bit depth, estimated JPEG quality and file size.", group: "image", in: [IMG], run: (i) => imageInfo(i.image.data), tests: [
    [{ image: halves() }, (o) => { const r = o as Record<string, unknown>; return r.format === "png" && r.width === 8 && r.colorType === "palette"; }], [{ image: photoJpg() }, (o) => { const r = o as Record<string, unknown>; return r.format === "jpeg" && r.estimatedQuality === 95 && r.chromaSubsampling === "4:4:4"; }], [{ image: heifFx() }, (o) => (o as Record<string, unknown>).width === 640],
  ] }),
  tool({ id: "image.metadata", name: "Image Metadata (EXIF)", summary: "All metadata as JSON: camera, lens, dates, GPS, text chunks, comments.", group: "image", in: [IMG], run: (i) => metadata(i.image.data), tests: [
    [{ image: exifJpg() }, (o) => { const r = o as { exif: Record<string, unknown>; gps: Record<string, number>; comments: string[] }; return r.exif.Make === "Utopia" && r.exif.Model === "TestCam 1" && r.exif.FNumber === 2.8 && Math.abs(r.gps.latitude - 37.775) < 1e-3 && Math.abs(r.gps.longitude + 122.4192) < 1e-3 && r.comments[0] === "hello"; }],
    [{ image: pngOf(paintImg(2, 2, () => RED)) }, (o) => (o as Record<string, unknown>).format === "png"],
  ] }),
  tool({
    id: "image.compare", name: "Compare Images", summary: "A diff image: changed pixels in red over a faded copy. The file name gives the count.", group: "image", in: [{ ...IMG, name: "a", label: "First image" }, { ...IMG, name: "b", label: "Second image" }, num("fuzz", 0, "% tolerance")],
    run: (i) => { const r = op.compare(load(i.a), load(i.b), pct(i.fuzz, 0)); return file(`diff-${r.diff}-of-${r.total}px.png`, encodePng(r.img), "image/png"); },
    tests: [[{ a: halves(), b: pngOf(paintImg(8, 4, (x, y) => (x === 1 && y === 1 ? WHITE : x < 4 ? RED : BLUE))) }, (o) => firstFile(o)?.name === "diff-1-of-32px.png" && isImg(8, 4, (im) => near(at(im, 1, 1), [241, 0, 30, 255], 0))(o)], [{ a: halves(), b: halves() }, (o) => firstFile(o)?.name === "diff-0-of-32px.png"]],
  }),
  tool({
    id: "image.split-channels", name: "Split Colour Channels", summary: "One greyscale PNG per channel: R, G, B (and A when there is transparency).", group: "image", in: [IMG],
    run: (i) => { const im = load(i.image), name = stem(i.image.name || "image"); return op.channels(im, !opaque(im)).map((c, k) => file(`${name}-${"RGBA"[k]}.png`, encodePng(c), "image/png")); },
    tests: [[{ image: halves() }, isFiles(3, (fs) => near(at(decodePng(fs[0].data), 0, 0), WHITE, 0) && near(at(decodePng(fs[2].data), 0, 0), BLACK, 0))], [{ image: solid(2, 2, [10, 20, 30, 128]) }, isFiles(4, (fs) => fs[3].name === "solid-A.png" && near(at(decodePng(fs[3].data), 0, 0), [128, 128, 128, 255], 0))]],
  }),

  // Formats & conversion
  tool({ id: "image.convert", name: "Convert Image", summary: "Convert between PNG, JPEG, WebP, GIF, BMP, TIFF and ICO.", group: "image", in: [IMG, pick("format", OUT_FORMATS, "png"), num("quality", 90, "for JPEG/WebP")], run: (i) => save(load(i.image), i.image, "", normFormat(i.format), n(i.quality, 90)), tests: OUT_FORMATS.map((f): Check => [{ image: photo(), format: f, quality: 90 }, (o) => firstFile(o)?.mime === MIME[f] && isImg(32, 24, (im) => near(at(im, 0, 0), at(photoImg(), 0, 0), 40))(o)]) }),
  tool({ id: "image.export-format", name: "Export Image Format", summary: "Save a copy as JPEG, PNG, WebP, TIFF, GIF, BMP or ICO (HEIC needs the phone's own encoder).", group: "image", in: [IMG, pick("format", ["jpeg", "png", "webp", "tiff", "gif", "bmp", "ico"], "jpeg")], run: (i) => save(load(i.image), i.image, "", normFormat(i.format, "jpeg")), tests: [
    [{ image: photo(), format: "tiff" }, (o) => firstFile(o)?.mime === "image/tiff" && isImg(32, 24)(o)], [{ image: photo(), format: "bmp" }, (o) => firstFile(o)?.name === "photo.bmp" && isImg(32, 24)(o)],
  ] }),
  tool({ id: "image.compress", name: "Compress Image", summary: "Re-encode smaller at a quality (1–100) and drop metadata: JPEG stays JPEG, PNG becomes a 256-colour PNG, WebP goes near-lossless.", group: "image", in: [IMG, num("quality", 80, "1-100")], run: (i) => compress(i.image, n(i.quality, 80)), tests: [
    [{ image: photoJpg(), quality: 40 }, (o) => (firstFile(o)?.data.length ?? 1e9) < photoJpg().data.length && isImg(32, 24)(o)], [{ image: photo(), quality: 60 }, (o) => firstFile(o)?.mime === "image/png" && (firstFile(o)?.data.length ?? 1e9) <= photo().data.length],
  ] }),
  tool({ id: "image.strip-meta", name: "Strip Image Metadata", summary: "A copy without EXIF, GPS, XMP and comments; image data untouched.", group: "image", in: [IMG], run: (i) => file(i.image.name || "image", stripMetadata(i.image.data), MIME[sniff(i.image.data) ?? "png"]), tests: [
    [{ image: exifJpg() }, async (o) => { const f = firstFile(o)!, m = await metadata(f.data); return !m.exif && !m.comments && f.data.length < exifJpg().data.length && near(at(decodeJpeg(f.data), 2, 2), at(decodeJpeg(exifJpg().data), 2, 2), 0); }],
    [{ image: file("t.png", encodePng(photoImg(), { text: { Author: "me" } })) }, async (o) => !(await metadata(firstFile(o)!.data)).text],
  ] }),
  tool({ id: "image.to-ico", name: "Image to ICO / Favicon", summary: "A multi-size .ico (16–256 px) from a square image.", group: "image", in: [IMG], run: (i) => { const im = load(i.image), s = op.cover(im, Math.min(im.w, im.h), Math.min(im.w, im.h)); return file(`${stem(i.image.name || "icon")}.ico`, encodeImage(s, "ico"), "image/x-icon"); }, tests: [
    [{ image: photo() }, (o) => { const r = imageInfo(firstFile(o)!.data) as { images: { width: number }[] }; return r.images.length === 1 && r.images[0].width === 24; }], [{ image: solid(40, 20, RED) }, (o) => firstFile(o)?.name === "solid.ico" && isImg(20, 20, (im) => near(at(im, 10, 10), RED, 0))(o)],
  ] }),
  tool({ id: "image.svg-to-png", name: "SVG to PNG", summary: "Rasterise an SVG (shapes, paths, gradients, text) at a given width.", group: "image", in: [{ name: "svg", kind: "file", accept: "image/svg+xml", label: "SVG" }, num("width", 1024)], run: (i) => file(`${stem(i.svg.name || "image")}.png`, encodePng(renderSvg(str(i.svg.data), n(i.width, 1024))), "image/png"), tests: [
    [{ svg: svgFx(), width: 40 }, isImg(40, 20, (im) => near(at(im, 5, 10), RED, 0) && near(at(im, 30, 10), BLUE, 0) && at(im, 39, 19)[3] === 0)],
    [{ svg: svgFx('<path d="M0 0H20V10H0Z" fill="none" stroke="#000" stroke-width="2"/><text x="2" y="9" font-size="8">A</text>'), width: 20 }, isImg(20, 10, (im) => at(im, 10, 0)[3] > 200 && at(im, 10, 5)[3] === 0)],
  ] }),
  tool({ id: "image.trace-to-svg", name: "Trace Bitmap to Vector", summary: "Trace the dark parts of a bitmap (PNG, BMP, PBM…) into smooth vector paths, as SVG or PDF.", group: "image", in: [IMG, pick("backend", ["svg", "pdf"]), num("speckle", 2, "ignore specks up to this many pixels"), num("threshold", 50, "% brightness")], run: (i) => {
    const t = traceBitmap(load(i.image), { speckle: n(i.speckle, 2), threshold: pct(i.threshold, 50) }), name = stem(i.image.name || "trace");
    if (i.backend === "pdf") return file(`${name}.pdf`, pdf([{ w: t.w, h: t.h, ops: `1 0 0 -1 0 ${t.h} cm 0 g ${t.paths.map((p) => smoothPath(p, true)).join(" ")} f*` }]), "application/pdf");
    return file(`${name}.svg`, traceToSvg(t), "image/svg+xml");
  }, tests: [
    [{ image: inked(), backend: "svg", speckle: 2 }, (o) => { const s = str(firstFile(o)!.data), im = renderSvg(s); return /<path/.test(s) && at(im, 10, 10)[3] > 250 && at(im, 1, 1)[3] === 0; }],
    [{ image: inked(), backend: "pdf" }, (o) => /^%PDF-1\.4/.test(str(firstFile(o)!.data).slice(0, 8)) && / l /.test(str(firstFile(o)!.data))],
    [{ image: pngOf(paintImg(9, 9, (x, y) => (x === 4 && y === 4 ? BLACK : WHITE))), backend: "svg", speckle: 2 }, (o) => !/<path[^>]*d="M/.test(str(firstFile(o)!.data))],
  ] }),

  // JPEG specialists
  tool({ id: "image.jpeg-optimize", name: "Optimize JPEG (Lossless)", summary: "Rebuild Huffman tables (and try progressive), drop metadata; pixels unchanged.", group: "image", in: [{ ...IMG, accept: "image/jpeg" }], run: (i) => {
    const j = parseJpeg(i.image.data), keep = j.segments.filter((s) => s.marker === 0xe2 || s.marker === 0xee), a = writeJpeg(j, { segments: keep }), b = writeJpeg(j, { segments: keep, progressive: true });
    return file(i.image.name || "image.jpg", b.length <= a.length ? b : a, "image/jpeg");
  }, tests: [[{ image: exifJpg() }, (o) => { const f = firstFile(o)!; return f.data.length < exifJpg().data.length && decodeJpeg(f.data).d.every((v, k) => v === decodeJpeg(exifJpg().data).d[k]); }], [{ image: photoJpg() }, (o) => firstFile(o)!.data.length <= photoJpg().data.length && decodeJpeg(firstFile(o)!.data).d.every((v, k) => v === decodeJpeg(photoJpg().data).d[k])]] }),
  tool({ id: "image.jpeg-compress", name: "Compress JPEG (Max Quality)", summary: "Re-encode a JPEG only if it's above a maximum quality; always strips metadata.", group: "image", in: [{ ...IMG, accept: "image/jpeg" }, num("quality", 80)], run: async (i) => {
    const max = clamp(n(i.quality, 80), 1, 100), j = parseJpeg(i.image.data);
    return file(i.image.name || "image.jpg", jpegQuality(j) > max ? encodeJpeg(op.orient(decodeJpeg(i.image.data), await exifOrientation(i.image.data)), max) : stripMetadata(i.image.data), "image/jpeg");
  }, tests: [
    [{ image: photoJpg(), quality: 70 }, (o) => jpegQuality(parseJpeg(firstFile(o)!.data)) === 70], [{ image: photoJpg(), quality: 98 }, (o) => jpegQuality(parseJpeg(firstFile(o)!.data)) === 95],
  ] }),
  tool({ id: "image.jpeg-rotate-lossless", name: "Rotate JPEG (Lossless)", summary: "Rotate a JPEG by 90/180/270 in the compressed domain: no re-encoding loss (partial edge blocks are trimmed).", group: "image", in: [{ ...IMG, accept: "image/jpeg" }, pick("angle", ["90", "180", "270"])], run: (i) => file(i.image.name || "image.jpg", writeJpeg(rotateJpeg(parseJpeg(i.image.data), +i.angle as 90 | 180 | 270)), "image/jpeg"), tests: [
    [{ image: quadJpg(), angle: "90" }, isImg(16, 32, (im) => near(at(im, 8, 4), RED, 12) && near(at(im, 8, 28), BLUE, 12))], [{ image: quadJpg(), angle: "180" }, isImg(32, 16, (im) => near(at(im, 4, 8), BLUE, 12) && near(at(im, 28, 8), RED, 12))],
  ] }),

  // PNG specialists
  tool({ id: "image.png-optimize", name: "Optimize PNG (Lossless)", summary: "Recompress a PNG losslessly (best colour type, filters and deflate); drops non-essential chunks.", group: "image", in: [{ ...IMG, accept: "image/png" }, num("level", 2, "1-3")], run: (i) => {
    const out = encodePng(load(i.image), { level: 9, effort: n(i.level, 2) });
    return file(i.image.name || "image.png", out.length < i.image.data.length ? out : stripMetadata(i.image.data), "image/png");
  }, tests: [[{ image: file("big.png", encodePng(photoImg(), { level: 0, text: { Comment: "x".repeat(500) } }), "image/png") }, (o) => { const f = firstFile(o)!; return f.data.length < 2000 && decodePng(f.data).d.every((v, k) => v === photoImg().d[k]); }], [{ image: halves() }, (o) => decodePng(firstFile(o)!.data).d.every((v, k) => v === decodePng(halves().data).d[k])]] }),
  tool({ id: "image.png-quantize", name: "Compress PNG (Lossy Palette)", summary: "Reduce to an optimised palette of up to 256 colours, keeping transparency; quality min-max (0–100) sets the colour count.", group: "image", in: [IMG, txt("quality", "60-85", "min-max, 0-100"), { name: "dither", kind: "bool", value: true }], run: (i) => {
    const im = load(i.image), q = String(i.quality ?? "60-85").split("-").map(Number), hi = clamp(q[1] ?? q[0] ?? 85, 0, 100), colors = clamp(Math.round(2 ** (1 + (hi / 100) * 7)), 2, 256);
    const p = quantize(im, colors).colors;
    return file(`${stem(i.image.name || "image")}-${colors}c.png`, encodeIndexed(im.w, im.h, remap(im, p, i.dither !== false), p, { level: 9 }), "image/png");
  }, tests: [[{ image: photo(), quality: "40-60", dither: true }, (o) => pngHeader(firstFile(o)!.data).type === 3 && isImg(32, 24, (im) => near(at(im, 0, 0), at(photoImg(), 0, 0), 60))(o)], [{ image: solid(4, 4, [10, 20, 30, 128]) }, isImg(4, 4, (im) => near(at(im, 0, 0), [10, 20, 30, 128], 8))]] }),

  // GIF
  tool({ id: "image.gif-info", name: "GIF Info", summary: "Frames, screen size, colours, delays and loop count of a GIF.", group: "image", in: [{ ...IMG, accept: "image/gif" }], run: (i) => { const g = decodeGif(gifOut(i.image).data); return { width: g.w, height: g.h, version: g.version, frames: g.frames.length, loop: g.loop === null ? "once" : g.loop || "forever", globalColors: g.globalColors, delays: g.raw.map((r) => r.delay), durationSeconds: g.raw.reduce((s, r) => s + r.delay, 0) / 100, frameRects: g.raw.map((r) => `${r.w}x${r.h}+${r.x}+${r.y}`), ...(g.comments.length && { comments: g.comments }) }; }, tests: [
    [{ image: gif2() }, (o) => { const r = o as Record<string, unknown>; return r.frames === 2 && r.width === 8 && r.loop === "forever" && JSON.stringify(r.delays) === "[10,20]" && JSON.stringify(r.frameRects) === '["8x6+0+0","4x6+4+0"]'; }], [{ image: file("one.gif", encodeGif([{ img: paintImg(3, 2, () => RED), delay: 0 }]), "image/gif") }, (o) => { const r = o as Record<string, unknown>; return r.frames === 1 && r.width === 3 && r.durationSeconds === 0; }],
  ] }),
  tool({ id: "image.first-frame", name: "First Frame of GIF", summary: "Save the first frame of an animation (GIF or WebP) as PNG.", group: "image", in: [{ ...IMG, accept: "image/gif,image/webp" }], run: (i) => save(frames(i.image).frames[0].img, i.image, "frame0", "png"), tests: [[{ image: gif2() }, isImg(8, 6, (im) => near(at(im, 7, 0), RED, 0))], [webpIn(webpAnim), isImg(4, 4, (im) => near(at(im, 0, 0), BLUE, 0))]] }),
  tool({ id: "image.gif-frames", name: "GIF Frame Extractor", summary: "Every frame of an animated GIF as a PNG.", group: "image", in: [{ ...IMG, accept: "image/gif,image/webp" }], run: (i) => frames(i.image).frames.map((f, k) => save(f.img, i.image, String(k), "png")), tests: [[{ image: gif2() }, isFiles(2, (fs) => near(at(decodePng(fs[1].data), 7, 0), BLUE, 0) && fs[1].name === "anim-1.png")], [webpIn(webpAnim), isFiles(2, (fs) => near(at(decodePng(fs[1].data), 0, 0), RED, 0))]] }),
  tool({ id: "image.gif-delay", name: "Set GIF Frame Delay", summary: "Set every frame's delay (hundredths of a second) without re-encoding.", group: "image", in: [{ ...IMG, accept: "image/gif" }, num("delay", 10, "1/100 s")], run: (i) => file(i.image.name || "anim.gif", setGifDelay(gifOut(i.image).data, clamp(Math.round(n(i.delay, 10)), 0, 65535)), "image/gif"), tests: [[{ image: gif2(), delay: 7 }, (o) => decodeGif(firstFile(o)!.data).raw.every((r) => r.delay === 7)], [{ image: gif2(), delay: 0 }, (o) => { const g = decodeGif(firstFile(o)!.data); return g.frames.length === 2 && g.raw.every((r) => r.delay === 0); }]] }),
  tool({ id: "image.gif-resize", name: "Resize GIF", summary: "Resize an animated GIF to a width, keeping every frame.", group: "image", in: [{ ...IMG, accept: "image/gif" }, num("width", 4)], run: (i) => { const g = decodeGif(gifOut(i.image).data), w = Math.max(1, Math.round(n(i.width, g.w))), h = Math.max(1, Math.round((g.h * w) / g.w)); return file(i.image.name || "anim.gif", encodeGif(g.frames.map((f) => ({ img: op.resize(f.img, w, h), delay: f.delay })), { loop: g.loop ?? 0, optimize: true }), "image/gif"); }, tests: [
    [{ image: gif2(), width: 4 }, (o) => { const g = decodeGif(firstFile(o)!.data); return g.w === 4 && g.h === 3 && g.frames.length === 2 && near(at(g.frames[1].img, 3, 0), BLUE, 0); }], [{ image: gif2(), width: 16 }, (o) => { const g = decodeGif(firstFile(o)!.data); return g.w === 16 && g.h === 12 && near(at(g.frames[1].img, 0, 0), RED, 0) && near(at(g.frames[1].img, 15, 0), BLUE, 0); }],
  ] }),
  tool({ id: "image.gif-optimize", name: "Optimize GIF", summary: "Shrink an animated GIF: store only what changes between frames, optionally fewer colours.", group: "image", in: [{ ...IMG, accept: "image/gif" }, num("colors", 256, "palette size, 2-256")], run: (i) => {
    const g = decodeGif(gifOut(i.image).data), out = encodeGif(g.frames, { loop: g.loop ?? 0, optimize: true, colors: n(i.colors, 256) });
    return file(i.image.name || "anim.gif", out.length < i.image.data.length ? out : i.image.data, "image/gif");
  }, tests: [[{ image: file("big.gif", encodeGif([0, 1, 2].map((k) => ({ img: paintImg(32, 32, (x, y) => (x === k && y === k ? BLUE : [x * 8, 0, 99, 255])), delay: 5 }))), "image/gif") }, (o) => { const f = firstFile(o)!, g = decodeGif(f.data); return g.frames.length === 3 && g.raw[1].w === 2 && near(at(g.frames[2].img, 2, 2), BLUE, 0); }], [{ image: gif2() }, (o) => { const g = decodeGif(firstFile(o)!.data); return g.frames.length === 2 && near(at(g.frames[1].img, 7, 0), BLUE, 0) && near(at(g.frames[1].img, 0, 0), RED, 0); }]] }),
  tool({ id: "image.gif-to-webp", name: "Animated GIF to WebP", summary: "Convert an animated GIF to an animated lossless WebP.", group: "image", in: [{ ...IMG, accept: "image/gif" }], run: (i) => { const g = decodeGif(gifOut(i.image).data); return file(`${stem(i.image.name || "anim")}.webp`, encodeWebpAnim(g.frames, g.loop ?? 0), "image/webp"); }, tests: [
    [{ image: gif2() }, (o) => { const a = decodeWebpAnim(firstFile(o)!.data); return a.frames.length === 2 && a.frames[1].delay === 20 && near(at(a.frames[1].img, 7, 0), BLUE, 0) && near(at(a.frames[1].img, 0, 0), RED, 0); }], [{ image: file("one.gif", encodeGif([{ img: paintImg(3, 2, () => BLUE), delay: 5 }]), "image/gif") }, (o) => { const a = decodeWebpAnim(firstFile(o)!.data); return a.frames.length === 1 && a.w === 3 && near(at(a.frames[0].img, 2, 1), BLUE, 0); }],
  ] }),
  tool({ id: "image.to-gif", name: "Images to GIF", summary: "Animate images into a looping GIF (frames are fitted to the first image's size).", group: "image", in: [IMGS, num("delay", 50, "per frame, 1/100 s")], run: (i) => {
    const ims = (i.images as Bytes[]).map(load), { w, h } = ims[0];
    return file("animation.gif", encodeGif(ims.map((im) => ({ img: im.w === w && im.h === h ? im : op.contain(im, w, h, [0, 0, 0, 0]), delay: n(i.delay, 50) })), { optimize: true, dither: true }), "image/gif");
  }, tests: [[{ images: [solid(6, 4, RED), halves(), solid(3, 3, BLUE)], delay: 25 }, (o) => { const g = decodeGif(firstFile(o)!.data); return g.frames.length === 3 && g.w === 6 && g.raw.every((r) => r.delay === 25) && near(at(g.frames[2].img, 3, 2), BLUE, 0); }], [{ images: [photo()], delay: 10 }, (o) => { const g = decodeGif(firstFile(o)!.data); return g.frames.length === 1 && g.w === 32 && g.h === 24; }]] }),

  // WebP & HEIF
  tool({ id: "image.webp-decode", name: "Decode WebP to PNG", summary: "Decode a WebP (lossy or lossless, including animations' first frame) to PNG.", group: "image", in: [{ ...IMG, accept: "image/webp" }], run: (i) => save(load(i.image), i.image, "", "png"), tests: [[webpIn(webpFx), isImg(32, 24, (im) => im.d.every((v, k) => v === photoImg().d[k]))], [webpIn(webpAnim), isImg(4, 4, (im) => near(at(im, 0, 0), BLUE, 0))]] }),
  tool({ id: "image.webp-encode", name: "Encode WebP", summary: "Encode to WebP: quality 100 is lossless; lower trades exactness for size (near-lossless).", group: "image", in: [IMG, num("quality", 100)], run: (i) => file(`${stem(i.image.name || "image")}.webp`, encodeWebp(load(i.image), n(i.quality, 100)), "image/webp"), tests: [
    [{ image: photo(), quality: 100 }, isImg(32, 24, (im) => im.d.every((v, k) => v === photoImg().d[k]))], [{ image: photo(), quality: 70 }, isImg(32, 24, (im) => near(at(im, 3, 3), at(photoImg(), 3, 3), 4))],
  ] }),
  tool({ id: "image.webp-info", name: "WebP Info", summary: "Chunks, dimensions, alpha, compression and animation of a WebP.", group: "image", in: [{ ...IMG, accept: "image/webp" }], run: (i) => webpInfo(i.image.data), tests: [[webpIn(webpFx), (o) => { const r = o as Record<string, unknown>; return r.width === 32 && r.height === 24 && r.compression === "lossless (VP8L)" && r.animated === false; }], [webpIn(webpAnim), (o) => (o as Record<string, unknown>).animated === true]] }),
  tool({ id: "image.heic-info", name: "HEIF Info", summary: "Images, sizes, bit depth, alpha/depth maps, thumbnails and metadata items in a HEIC/HEIF/AVIF file.", group: "image", in: [{ ...IMG, accept: "image/heic,image/heif,image/avif" }], run: (i) => heifInfo(i.image.data), tests: [
    [{ image: heifFx() }, (o) => { const r = o as ReturnType<typeof heifInfo>; return r.brand === "heic" && r.primary === 1 && r.items[0].width === 640 && JSON.stringify(r.items[0].bits) === "[8,8,8]" && JSON.stringify(r.items[1].thumbnailOf) === "[1]" && r.items[2].kind === "EXIF metadata"; }], [{ image: file("x.avif", Uint8Array.from(heifFx().data, (v, k) => (k >= 8 && k < 12 ? "avif".charCodeAt(k - 8) : v)), "image/avif") }, (o) => (o as ReturnType<typeof heifInfo>).brand === "avif"],
  ] }),

  // Multi-image
  tool({ id: "image.stack-horizontal", name: "Stack Images Horizontally", summary: "Join images left to right.", group: "image", in: [IMGS, num("gap", 0)], run: (i) => save(op.stack((i.images as Bytes[]).map(load), false, n(i.gap, 0)), (i.images as Bytes[])[0], "row"), tests: [[{ images: [solid(4, 4, RED), solid(2, 6, BLUE)], gap: 1 }, isImg(7, 6, (im) => near(at(im, 0, 1), RED, 0) && near(at(im, 6, 0), BLUE, 0) && at(im, 0, 0)[3] === 0)], [{ images: [solid(2, 2, RED), solid(2, 2, BLUE)] }, isImg(4, 2, (im) => near(at(im, 1, 1), RED, 0) && near(at(im, 3, 1), BLUE, 0))]] }),
  tool({ id: "image.stack-vertical", name: "Stack Images Vertically", summary: "Join images top to bottom (e.g. stitch screenshots).", group: "image", in: [IMGS, num("gap", 0)], run: (i) => save(op.stack((i.images as Bytes[]).map(load), true, n(i.gap, 0)), (i.images as Bytes[])[0], "column"), tests: [[{ images: [solid(4, 4, RED), solid(4, 2, BLUE)] }, isImg(4, 6, (im) => near(at(im, 0, 3), RED, 0) && near(at(im, 0, 5), BLUE, 0))], [{ images: [solid(4, 2, RED), solid(4, 2, BLUE)], gap: 2 }, isImg(4, 6, (im) => near(at(im, 0, 0), RED, 0) && at(im, 0, 2)[3] === 0 && near(at(im, 0, 5), BLUE, 0))]] }),
  tool({ id: "image.contact-sheet", name: "Contact / Sprite Sheet", summary: "Tile several images into one sheet (tile = columns x rows, e.g. 4x).", group: "image", in: [IMGS, txt("tile", "4x", "cols x rows"), num("gap", 4), num("cell", 0, "cell size in px (0 = largest image)"), txt("background", "white")], run: (i) => {
    const ims = (i.images as Bytes[]).map(load), [c0] = parseGrid(i.tile, 4), cols = Math.min(c0, ims.length), rows = Math.ceil(ims.length / cols), gap = Math.max(0, n(i.gap, 4));
    const cw = n(i.cell, 0) || Math.max(...ims.map((m) => m.w)), ch = n(i.cell, 0) || Math.max(...ims.map((m) => m.h)), out = newImg(cols * cw + (cols + 1) * gap, rows * ch + (rows + 1) * gap, parseColor(i.background, [255, 255, 255, 255]));
    ims.forEach((m, k) => { const f = Math.min(1, cw / m.w, ch / m.h), s = f < 1 ? op.resize(m, m.w * f, m.h * f) : m; op.over(out, s, gap + (k % cols) * (cw + gap) + (cw - s.w) / 2, gap + Math.floor(k / cols) * (ch + gap) + (ch - s.h) / 2); });
    return save(out, "contact-sheet", "", "png");
  }, tests: [[{ images: [solid(4, 4, RED), solid(4, 4, BLUE), solid(2, 2, BLACK)], tile: "2x", gap: 1 }, isImg(11, 11, (im) => near(at(im, 1, 1), RED, 0) && near(at(im, 6, 1), BLUE, 0) && near(at(im, 2, 7), BLACK, 0) && near(at(im, 0, 0), WHITE, 0))], [{ images: [solid(8, 4, RED), solid(2, 2, BLUE)], tile: "4x", gap: 0, cell: 4, background: "#000" }, isImg(8, 4, (im) => near(at(im, 0, 0), BLACK, 0) && near(at(im, 1, 1), RED, 0) && near(at(im, 5, 1), BLUE, 0))]] }),
  tool({ id: "image.grid-split", name: "Split Image into Grid", summary: "Cut into a CxR grid of tiles (e.g. a 3x3 Instagram grid), numbered left-to-right, top-to-bottom.", group: "image", in: [IMG, txt("grid", "3x3", "cols x rows")], run: (i) => {
    const im = load(i.image), [c, r0] = parseGrid(i.grid), r = r0 || c, tw = im.w / c, th = im.h / r, out: Bytes[] = [];
    for (let y = 0; y < r; y++) for (let x = 0; x < c; x++) out.push(save(op.crop(im, Math.round(x * tw), Math.round(y * th), Math.round((x + 1) * tw) - Math.round(x * tw), Math.round((y + 1) * th) - Math.round(y * th)), i.image, String(y * c + x)));
    return out;
  }, tests: [[{ image: halves(), grid: "2x1" }, isFiles(2, (fs) => near(at(decodePng(fs[0].data), 0, 0), RED, 0) && decodePng(fs[1].data).w === 4 && near(at(decodePng(fs[1].data), 0, 0), BLUE, 0))], [{ image: photo(), grid: "3x3" }, isFiles(9)]] }),

  // Generators
  tool({ id: "image.placeholder", name: "Placeholder Image", summary: "A solid-colour image of a given size, optionally labelled with its size.", group: "image", in: [txt("size", "800x600"), txt("color", "#cccccc"), { name: "label", kind: "bool", value: true }], run: (i) => {
    const [w, h] = op.geometry(String(i.size).replace(/!?$/, "!"), 1, 1), c = parseColor(i.color, [204, 204, 204, 255]), im = newImg(w, h, c);
    if (i.label) { const t = `${w}x${h}`, s = Math.max(5, Math.min(w / (t.length * 1.2), h / 3)); const [tw, th] = measureText(t, s); drawText(im, t, (w - tw) / 2, (h - th) / 2, s, luma(c[0], c[1], c[2]) > 140 ? [0, 0, 0, 140] : [255, 255, 255, 170]); }
    return file(`placeholder-${w}x${h}.png`, encodePng(im), "image/png");
  }, tests: [[{ size: "40x20", color: "#336699", label: false }, isImg(40, 20, (im) => near(at(im, 39, 19), [0x33, 0x66, 0x99, 255], 0))], [{ size: "120x60", color: "#ccc", label: true }, isImg(120, 60, (im) => count(im, (p) => p[0] < 190) > 50 && near(at(im, 1, 1), [204, 204, 204, 255], 0))]] }),
  tool({ id: "image.noise", name: "Noise Texture", summary: "A random colour-noise image (same seed, same picture).", group: "image", in: [txt("size", "512x512"), num("seed", 1)], run: (i) => { const [w, h] = op.geometry(String(i.size).replace(/!?$/, "!"), 1, 1); return file(`noise-${w}x${h}.png`, encodePng(op.noiseImage(w, h, n(i.seed, 1))), "image/png"); }, tests: [[{ size: "16x8", seed: 3 }, isImg(16, 8, (im) => new Set(new Uint32Array(im.d.buffer)).size > 100)], [{ size: "8x8", seed: 3 }, (o) => firstFile(o)!.data.join() === encodePng(op.noiseImage(8, 8, 3)).join()]] }),
];

/** Smaller re-encode: JPEG at a quality, PNG as a palette PNG, WebP near-lossless, others to JPEG/PNG. Keeps the original if that is smaller. */
export async function compress(b: Bytes, quality: number): Promise<Bytes> {
  const f = sniff(b.data), q = clamp(quality, 1, 100), im = op.orient(load(b), await exifOrientation(b.data)), base = stem(b.name || "image");
  let out: Bytes;
  if (f === "png" || f === "gif" || (!opaque(im) && f !== "webp")) {
    const colors = clamp(Math.round(2 ** (1 + (q / 100) * 7)), 2, 256), p = quantize(im, colors).colors, data = encodeIndexed(im.w, im.h, remap(im, p, true), p, { level: 9 });
    out = file(`${base}.png`, data, "image/png");
  } else if (f === "webp") out = file(`${base}.webp`, encodeWebp(im, q), "image/webp");
  else out = file(`${base}.jpg`, encodeJpeg(im, q), "image/jpeg");
  return out.data.length < b.data.length || (f !== "jpeg" && f !== "png" && f !== "webp") ? out : file(b.name || out.name, stripMetadata(b.data), MIME[f]);
}
