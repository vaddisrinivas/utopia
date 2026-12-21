// Design & photo-app tools: mockups and frames, generators, batch jobs, filters and projections — all drawn on-device.
import { UserError } from "@utopia/util/say";
import { clamp, luma, newImg, parseColor, parseSize, rng, type Img, type RGBA } from "./image-core";
import { drawArrow, drawLine, drawText, drawTextOutlined, fillCircle, fillRect, fillRoundRect, linearGradient, measureText, roundRectDist, shadow, stopAt, strokeCircle, strokeRect, wrapText } from "./image-draw";
import { at, BLACK, BLUE, count, firstFile, halves, inked, isFiles, isImg, near, paintImg, photo, photoImg, pngOf, RED, solid, WHITE } from "./image-fixtures";
import { decodeImage, encodeIco, encodeImage, icoEntries, MIME, normFormat, sniff } from "./image-formats";
import { encodeJpeg } from "./image-jpeg";
import { compress, IMG, IMGS, imgTool, load, num, pick, save, txt } from "./image";
import * as op from "./image-ops";
import { pdf } from "./image-pdf";
import { decodePng, encodePng } from "./image-png";
import { LEVELS, qr, qrSvg } from "./image-qr";
import { renderSvg } from "./image-svg";
import { b64, file, str, tool, type Bytes, type Inputs, type Tool } from "./kit";

const n = (v: unknown, d: number) => (v === undefined || v === null || v === "" || isNaN(+(v as number)) ? d : +(v as number));
const col = (v: unknown, d: string) => parseColor(v ?? d, parseColor(d));
const colors = (v: unknown, d: string) => String(v ?? d).split(/[,;\s]+/).filter(Boolean).map((c) => parseColor(c));
const png = (im: Img, name: string) => file(name, encodePng(im), "image/png");
const each = (i: Inputs, f: (im: Img, b: Bytes) => Bytes): Bytes[] => (i.images as Bytes[]).map((b) => f(load(b), b));
const scaleOf = (w: number) => clamp(w / 900, 0.6, 3);
/** Copy an image with its corners rounded. */
const rounded = (im: Img, r: number, top = true, bottom = true) => op.maskAlpha(im, (x, y) => { const d = roundRectDist(x, y, 0, top ? 0 : -r * 2, im.w, im.h + (top ? 0 : r * 2) + (bottom ? 0 : r * 2), r); return clamp(0.5 - d, 0, 1); });

// ---- Window, browser and device frames

function windowFrame(shot: Img, kind: "mac" | "windows" | "browser", title: string, dark: boolean, withShadow: boolean, url = ""): Img {
  const s = scaleOf(shot.w), bar = Math.round((kind === "browser" ? 44 : kind === "windows" ? 32 : 30) * s), r = Math.round((kind === "windows" ? 8 : 11) * s), pad = withShadow ? Math.round(40 * s) : 0;
  const W = shot.w, H = shot.h + bar, win = newImg(W, H, dark ? [43, 43, 46, 255] : kind === "windows" ? [243, 243, 243, 255] : [236, 236, 238, 255]);
  op.over(win, shot, 0, bar, 1, true);
  fillRect(win, 0, bar - Math.max(1, s * 0.6), W, Math.max(1, s * 0.6), dark ? [0, 0, 0, 120] : [0, 0, 0, 30]);
  const ink: RGBA = dark ? [220, 220, 225, 255] : [70, 70, 75, 255], ts = Math.max(7, Math.round(9 * s));
  if (kind !== "windows") [[255, 95, 87], [254, 188, 46], [40, 200, 64]].forEach((c, k) => fillCircle(win, 20 * s + k * 20 * s, bar / 2, 6 * s, [c[0], c[1], c[2], 255]));
  if (kind === "mac" && title) { const [tw] = measureText(title, ts); drawText(win, title, (W - tw) / 2, (bar - ts) / 2, ts, ink); }
  if (kind === "browser") {
    const x0 = 84 * s, pw = W - x0 - 20 * s, ph = bar * 0.62;
    fillRoundRect(win, x0, (bar - ph) / 2, pw, ph, ph / 2, dark ? [28, 28, 30, 255] : [255, 255, 255, 255]);
    const t = url.length * 6 * (ts / 7) > pw - 24 * s ? url.slice(0, Math.max(3, Math.floor((pw - 24 * s) / ((6 * ts) / 7)) - 1)) + "~" : url;
    drawText(win, t, x0 + 12 * s, (bar - ts) / 2, ts, ink);
  }
  if (kind === "windows") {
    fillRoundRect(win, 12 * s, bar / 2 - 6 * s, 12 * s, 12 * s, 2 * s, [0, 120, 212, 255]);
    if (title) drawText(win, title, 32 * s, (bar - ts) / 2, ts, ink);
    const bw = 46 * s, cy = bar / 2, k = 5 * s, lw = Math.max(1, s);
    drawLine(win, W - bw * 3 + bw / 2 - k, cy, W - bw * 3 + bw / 2 + k, cy, lw, ink);
    strokeRect(win, W - bw * 2 + bw / 2 - k, cy - k, 2 * k, 2 * k, lw, ink);
    drawLine(win, W - bw / 2 - k, cy - k, W - bw / 2 + k, cy + k, lw, ink); drawLine(win, W - bw / 2 - k, cy + k, W - bw / 2 + k, cy - k, lw, ink);
  }
  const framed = rounded(win, r);
  const out = newImg(W + pad * 2, H + pad * 2);
  if (withShadow) shadow(out, pad, pad + 8 * s, W, H, r, 22 * s, [0, 0, 0, 90]);
  return op.over(out, framed, pad, pad);
}
function phone(shot: Img): Img {
  const m = Math.min(shot.w, shot.h), bez = Math.round(m * 0.045), R = m * 0.14, out = newImg(shot.w + bez * 2, shot.h + bez * 2);
  fillRoundRect(out, 0, 0, out.w, out.h, R, [28, 28, 30, 255]);
  fillRoundRect(out, 1.5, 1.5, out.w - 3, out.h - 3, R - 1.5, [58, 58, 62, 255]);
  fillRoundRect(out, 4, 4, out.w - 8, out.h - 8, R - 4, [12, 12, 14, 255]);
  op.over(out, rounded(shot, R - bez), bez, bez);
  const iw = m * 0.3, ih = m * 0.085; // the island: across the top, or down the left side in landscape
  if (shot.w <= shot.h) fillRoundRect(out, out.w / 2 - iw / 2, bez + m * 0.03, iw, ih, ih / 2, [0, 0, 0, 255]);
  else fillRoundRect(out, bez + m * 0.03, out.h / 2 - iw / 2, ih, iw, ih / 2, [0, 0, 0, 255]);
  return out;
}
function laptop(shot: Img): Img {
  const W = shot.w, bez = Math.round(W * 0.035), top = Math.round(W * 0.045), lidW = W + bez * 2, lidH = shot.h + top + bez, baseH = Math.round(W * 0.045), over = Math.round(W * 0.09);
  const out = newImg(lidW + over * 2, lidH + baseH), x0 = over;
  fillRoundRect(out, x0, 0, lidW, lidH + W * 0.02, W * 0.03, [29, 29, 31, 255]);
  op.over(out, shot, x0 + bez, top);
  fillCircle(out, x0 + lidW / 2, top / 2, Math.max(1.5, W * 0.005), [60, 60, 66, 255]);
  // base: a wide slab with a finger notch
  fillRoundRect(out, 0, lidH, out.w, baseH * 0.55, baseH * 0.25, [200, 200, 205, 255]);
  fillRoundRect(out, W * 0.04, lidH + baseH * 0.45, out.w - W * 0.08, baseH * 0.5, baseH * 0.25, [160, 160, 166, 255]);
  fillRoundRect(out, out.w / 2 - W * 0.08, lidH, W * 0.16, baseH * 0.22, baseH * 0.11, [170, 170, 176, 255]);
  return out;
}
const bgGradient = (w: number, h: number, a: RGBA, b: RGBA, angle = 45) => linearGradient(w, h, [a, b], angle);
/** Screenshot on a gradient with padding, rounded corners and a soft shadow. */
function studio(shot: Img, a: RGBA, b: RGBA, padPct: number, radius: number, withShadow: boolean): Img {
  const pad = Math.round(Math.max(shot.w, shot.h) * padPct), out = bgGradient(shot.w + pad * 2, shot.h + pad * 2, a, b);
  if (withShadow) shadow(out, pad, pad + pad * 0.12, shot.w, shot.h, radius, Math.max(4, pad * 0.35), [0, 0, 0, 80]);
  return op.over(out, rounded(shot, radius), pad, pad);
}

// ---- Generators

const PATTERNS = ["stripes", "diagonal", "checkerboard", "dots", "grid", "zigzag", "waves", "triangles"];
/** Ink coverage (0–1) of a repeating pattern at a point, sampled 4× for smooth edges. */
function patternAt(kind: string, x: number, y: number, s: number): number {
  let acc = 0;
  for (let k = 0; k < 4; k++) {
    const px = x + (k & 1 ? 0.75 : 0.25), py = y + (k >> 1 ? 0.75 : 0.25), u = ((px % s) + s) % s / s, v = ((py % s) + s) % s / s;
    const hit = kind === "stripes" ? u < 0.5 : kind === "diagonal" ? (((px + py) % s) + s) % s < s / 2 : kind === "checkerboard" ? (u < 0.5) !== (v < 0.5)
      : kind === "dots" ? Math.hypot(u - 0.5, v - 0.5) < 0.3 : kind === "grid" ? u < 1 / s || v < 1 / s || u > 1 - 1 / s || v > 1 - 1 / s
      : kind === "zigzag" ? Math.abs(v - 0.5 - (Math.abs(u - 0.5) - 0.25)) < 0.15 : kind === "waves" ? Math.abs(v - 0.5 - 0.2 * Math.sin(u * 2 * Math.PI)) < 0.15 : v > u === v < 1 - u ? false : v > Math.abs(2 * u - 1);
    if (hit) acc++;
  }
  return acc / 4;
}
function cssPattern(kind: string, a: string, b: string, s: number): string {
  const h = s / 2;
  const bg: Record<string, string> = {
    stripes: `repeating-linear-gradient(90deg, ${a} 0 ${h}px, ${b} ${h}px ${s}px)`,
    diagonal: `repeating-linear-gradient(45deg, ${a} 0 ${+(h / Math.SQRT2).toFixed(2)}px, ${b} ${+(h / Math.SQRT2).toFixed(2)}px ${+(s / Math.SQRT2).toFixed(2)}px)`,
    checkerboard: `conic-gradient(${a} 90deg, ${b} 90deg 180deg, ${a} 180deg 270deg, ${b} 270deg) 0 0 / ${s}px ${s}px`,
    dots: `radial-gradient(${a} 30%, transparent 31%) 0 0 / ${s}px ${s}px, ${b}`,
    grid: `linear-gradient(${a} 1px, transparent 1px) 0 0 / ${s}px ${s}px, linear-gradient(90deg, ${a} 1px, ${b} 1px) 0 0 / ${s}px ${s}px`,
    zigzag: `linear-gradient(135deg, ${a} 25%, transparent 25%) -${h}px 0 / ${s}px ${s}px, linear-gradient(225deg, ${a} 25%, transparent 25%) -${h}px 0 / ${s}px ${s}px, linear-gradient(315deg, ${a} 25%, transparent 25%) 0 0 / ${s}px ${s}px, linear-gradient(45deg, ${a} 25%, ${b} 25%) 0 0 / ${s}px ${s}px`,
    waves: `radial-gradient(circle at 50% 0, transparent ${h * 0.7}px, ${a} ${h * 0.7 + 1}px ${h}px, transparent ${h + 1}px) 0 0 / ${s}px ${h}px, ${b}`,
    triangles: `linear-gradient(60deg, ${a} 25%, transparent 25.5%, transparent 75%, ${a} 75%) 0 0 / ${s}px ${+(s * 1.732).toFixed(1)}px, linear-gradient(120deg, ${a} 25%, ${b} 25.5%, ${b} 75%, ${a} 75%) 0 0 / ${s}px ${+(s * 1.732).toFixed(1)}px`,
  };
  if (!bg[kind]) throw new UserError("Pattern should be one of {a0}", { a0: PATTERNS.join(", ") });
  return `.pattern {\n  background: ${bg[kind]};\n}`;
}
function meshGradient(w: number, h: number, cs: RGBA[], seed: number): Img {
  const r = rng(seed), pts = cs.map((c) => ({ x: r() * w, y: r() * h, c })), im = newImg(w, h);
  // Inverse-distance blend at low resolution, then smooth upscale: soft "mesh" look.
  const sw = Math.max(2, Math.round(w / 8)), sh = Math.max(2, Math.round(h / 8)), small = newImg(sw, sh);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      const px = ((x + 0.5) * w) / sw, py = ((y + 0.5) * h) / sh, acc = [0, 0, 0];
      let ws = 0;
      for (const p of pts) { const d = Math.hypot(px - p.x, py - p.y) / Math.hypot(w, h) + 1e-4, wt = 1 / d ** 3; ws += wt; for (let k = 0; k < 3; k++) acc[k] += p.c[k] * wt; }
      small.d.set([acc[0] / ws, acc[1] / ws, acc[2] / ws, 255], (y * sw + x) * 4);
    }
  im.d.set(op.blur(op.resize(small, w, h), Math.max(w, h) / 30).d);
  return im;
}
function background(w: number, h: number, style: string, cs: RGBA[], angle: number, seed: number): Img {
  if (cs.length < 2) cs = [cs[0] ?? [99, 102, 241, 255], [236, 72, 153, 255]];
  if (style === "radial") { const im = newImg(w, h), R = Math.hypot(w, h) / 2; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) im.d.set(stopAt(cs, Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) / R), (y * w + x) * 4); return im; }
  if (style === "mesh") return meshGradient(w, h, cs, seed);
  if (style === "noise") { const base = linearGradient(w, h, cs, angle); return op.grain(base, 0.25, seed); }
  return linearGradient(w, h, cs, style === "diagonal" ? 45 : angle);
}

// ---- Photo looks

const FILTERS = ["grayscale", "sepia", "invert", "vintage", "warm", "cool", "vivid", "fade", "noir", "dramatic", "lomo"];
function filter(im: Img, f: string): Img {
  switch (f) {
    case "grayscale": return op.grayscale(im);
    case "sepia": return op.sepia(im, 90);
    case "invert": return op.invert(im);
    case "vintage": return op.vignette(op.lut(op.sepia(im, 45), (v) => 30 + v * 0.82), 30, 0.4);
    case "warm": return op.mapRGB(im, (r, g, b, o) => { o[0] = r * 1.08 + 6; o[1] = g * 1.02; o[2] = b * 0.88; });
    case "cool": return op.mapRGB(im, (r, g, b, o) => { o[0] = r * 0.9; o[1] = g * 1.0; o[2] = b * 1.1 + 6; });
    case "vivid": return op.modulate(im, 100, 145, 100);
    case "fade": return op.lut(op.modulate(im, 100, 80, 100), (v) => 40 + v * 0.75);
    case "noir": return op.brightnessContrast(op.grayscale(im), -5, 45);
    case "dramatic": return op.vignette(op.brightnessContrast(op.modulate(im, 100, 80, 100), 0, 35), 25, 0.5);
    case "lomo": return op.vignette(op.brightnessContrast(op.modulate(im, 100, 135, 100), 0, 20), 15, 0.75);
    default: throw new UserError("Filter should be one of {a0}", { a0: FILTERS.join(", ") });
  }
}
const EFFECTS = ["blur", "sharpen", "pixelate", "emboss", "edges", "sketch", "vignette", "grain", "posterize", "solarize", "halftone", "glow"];
function effect(im: Img, e: string, strength: number): Img {
  const s = clamp(strength, 0, 100) / 100, size = Math.max(im.w, im.h);
  switch (e) {
    case "blur": return op.blur(im, 0.5 + s * size * 0.02);
    case "sharpen": return op.sharpen(im, 1, 0.5 + s * 2);
    case "pixelate": return op.pixelate(im, Math.max(2, s * size * 0.05));
    case "emboss": return op.emboss(im, 1);
    case "edges": return op.edges(im, 1);
    case "sketch": return op.sketch(im, 1 + s * 8);
    case "vignette": return op.vignette(im, 10 + s * 40, 0.4 + s * 0.5);
    case "grain": return op.grain(im, s);
    case "posterize": return op.posterize(im, Math.round(2 + (1 - s) * 8));
    case "solarize": return op.solarize(im, 100 - s * 70);
    case "halftone": return op.halftone(im, Math.max(3, Math.round(3 + s * size * 0.03)));
    case "glow": { const b = op.blur(im, 2 + s * size * 0.02); return op.mapRGB(im, (r, g, bl, o, i) => { for (let k = 0; k < 3; k++) { const a = [r, g, bl][k], c = b.d[i * 4 + k]; o[k] = 255 - ((255 - a) * (255 - c * s)) / 255; } }); }
    default: throw new UserError("Effect should be one of {a0}", { a0: EFFECTS.join(", ") });
  }
}

// ---- Annotation

/** Draw simple annotation commands, one per line: rect/highlight/blur x y w h, circle x y r, arrow/line x1 y1 x2 y2, text x y words. */
function annotate(im: Img, spec: string, c: RGBA, width: number, size: number): Img {
  const out = op.over(newImg(im.w, im.h), im, 0, 0, 1, true);
  for (const line of String(spec ?? "").split(/\n|;/).map((l) => l.trim()).filter(Boolean)) {
    const [cmd, ...rest] = line.split(/\s+/), v = rest.map(Number);
    if (cmd === "text") { drawTextOutlined(out, rest.slice(2).join(" "), v[0], v[1], size, c, luma(c[0], c[1], c[2]) > 128 ? [0, 0, 0, 200] : [255, 255, 255, 200]); continue; }
    if (v.some((x) => isNaN(x))) throw new UserError("{m}", { m: `Can't read "${line}"` });
    if (cmd === "rect" || cmd === "box") strokeRect(out, v[0], v[1], v[2], v[3], width, c);
    else if (cmd === "highlight") fillRect(out, v[0], v[1], v[2], v[3], [255, 230, 0, 110]);
    else if (cmd === "blur" || cmd === "redact") { const r = op.crop(out, v[0], v[1], v[2], v[3]); op.over(out, op.pixelate(r, Math.max(4, Math.min(r.w, r.h) / 4)), v[0], v[1], 1, true); }
    else if (cmd === "circle") strokeCircle(out, v[0], v[1], v[2], width, c);
    else if (cmd === "arrow") drawArrow(out, v[0], v[1], v[2], v[3], width, c);
    else if (cmd === "line") drawLine(out, v[0], v[1], v[2], v[3], width, c);
    else throw new UserError("{m}", { m: `Unknown annotation "${cmd}" (use rect, highlight, blur, circle, arrow, line or text)` });
  }
  return out;
}

const PAPER: Record<string, [number, number]> = { A3: [297, 420], A4: [210, 297], A5: [148, 210], A6: [105, 148], Letter: [215.9, 279.4], Legal: [215.9, 355.6], Tabloid: [279.4, 431.8], "4x6 in": [101.6, 152.4], "5x7 in": [127, 177.8], "8x10 in": [203.2, 254] };
const ASCII = { standard: "@%#*+=-:. ", blocks: "█▓▒░ ", detailed: "$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,\"^`'. " };
const ICONS = { ios: [1024, 180, 167, 152, 120, 87, 80, 76, 60, 58, 40, 29, 20], android: [512, 192, 144, 96, 72, 48], web: [512, 192, 180, 32, 16] };
const SHOTS: Record<string, [number, number]> = { "iphone-6.9": [1320, 2868], "iphone-6.5": [1242, 2688], "ipad-13": [2064, 2752], "android-phone": [1080, 1920], "android-tablet": [1600, 2560] };

const shot = () => pngOf(paintImg(60, 40, (_, y) => (y < 20 ? RED : BLUE)), "shot.png");

export const tools: Tool[] = [
  // Frames & mockups
  imgTool("macos-window-frame", "macOS Window Frame", "Put a screenshot in a macOS-style window with traffic lights, title and shadow.", [txt("title", ""), pick("theme", ["light", "dark"]), { name: "shadow", kind: "bool", value: true }], (im, i) => windowFrame(im, "mac", String(i.title ?? ""), i.theme === "dark", i.shadow !== false), [
    [{ image: shot(), title: "Hi", theme: "light", shadow: false }, isImg(60, 58, (im) => near(at(im, 30, 30), RED, 0) && near(at(im, 13, 9), [255, 95, 87, 255], 30) && at(im, 0, 0)[3] < 128)],
    [{ image: shot(), theme: "dark", shadow: true }, isImg(108, 106, (im) => at(im, 2, 2)[3] < 10 && near(at(im, 54, 70), BLUE, 0) && near(at(im, 54, 50), RED, 0) && at(im, 54, 90)[3] > 20)],
  ], "framed", "png", "design"),
  imgTool("windows-window-frame", "Windows Window Frame", "Put a screenshot in a Windows 11-style window with title bar and controls.", [txt("title", "App"), pick("theme", ["light", "dark"]), { name: "shadow", kind: "bool", value: false }], (im, i) => windowFrame(im, "windows", String(i.title ?? ""), i.theme === "dark", !!i.shadow), [
    [{ image: shot(), title: "App", theme: "dark" }, isImg(60, 59, (im) => near(at(im, 30, 10), [43, 43, 46, 255], 0) && near(at(im, 10, 9), [0, 120, 212, 255], 0) && near(at(im, 30, 30), RED, 0) && near(at(im, 30, 50), BLUE, 0))], [{ image: shot(), title: "", theme: "light", shadow: true }, isImg(108, 107, (im) => at(im, 0, 0)[3] === 0 && near(at(im, 54, 30), [243, 243, 243, 255], 0))],
  ], "framed", "png", "design"),
  imgTool("browser-mockup", "Browser Mockup", "Put a screenshot in a browser window with an address bar.", [txt("url", "example.com"), pick("theme", ["light", "dark"]), { name: "shadow", kind: "bool", value: false }], (im, i) => windowFrame(im, "browser", "", i.theme === "dark", !!i.shadow, String(i.url ?? "")), [
    [{ image: shot(), url: "a.io", theme: "light" }, isImg(60, 66, (im) => near(at(im, 30, 30), RED, 0) && near(at(im, 30, 60), BLUE, 0) && near(at(im, 12, 13), [255, 95, 87, 255], 30))], [{ image: shot(), url: "a.io", theme: "dark" }, isImg(60, 66, (im) => near(at(im, 30, 3), [43, 43, 46, 255], 0) && near(at(im, 30, 60), BLUE, 0))],
  ], "browser", "png", "design"),
  imgTool("phone-mockup", "Phone Mockup", "Put a screenshot in a modern phone frame.", [], (im) => phone(im), [[{ image: shot() }, isImg(64, 44, (im) => at(im, 0, 0)[3] === 0 && near(at(im, 32, 32), BLUE, 0) && near(at(im, 32, 10), RED, 0) && near(at(im, 4, 22), BLACK, 0))], [{ image: pngOf(paintImg(40, 60, (_, y) => (y < 30 ? RED : BLUE))) }, isImg(44, 64, (im) => at(im, 0, 0)[3] === 0 && near(at(im, 22, 5), BLACK, 0) && near(at(im, 22, 50), BLUE, 0) && near(at(im, 22, 20), RED, 0))]], "phone", "png", "design"),
  imgTool("laptop-mockup", "Laptop Mockup", "Put a screenshot on a laptop screen.", [], (im) => laptop(im), [[{ image: shot() }, isImg(74, 48, (im) => near(at(im, 37, 10), RED, 0) && near(at(im, 37, 35), BLUE, 0) && at(im, 0, 0)[3] === 0 && at(im, 37, 46)[0] > 150)], [{ image: solid(200, 100, WHITE) }, isImg(250, 125, (im) => near(at(im, 125, 50), WHITE, 0) && at(im, 0, 0)[3] === 0)]], "laptop", "png", "design"),
  imgTool("screenshot-studio", "Screenshot Studio", "Present a screenshot on a gradient background with padding, rounded corners and a shadow.", [txt("from", "#6366f1"), txt("to", "#ec4899"), num("padding", 10, "% of size"), num("radius", 12), { name: "shadow", kind: "bool", value: true }], (im, i) => studio(im, col(i.from, "#6366f1"), col(i.to, "#ec4899"), clamp(n(i.padding, 10), 0, 50) / 100, n(i.radius, 12), i.shadow !== false), [
    [{ image: shot(), padding: 10, radius: 4 }, isImg(72, 52, (im) => near(at(im, 36, 15), RED, 0) && near(at(im, 0, 0), [99, 102, 241, 255], 20))], [{ image: shot(), padding: 0, radius: 0, shadow: false }, isImg(60, 40, (im) => near(at(im, 0, 0), RED, 0) && near(at(im, 59, 39), BLUE, 0))],
  ], "studio", "png", "design"),
  tool({
    id: "compose-screenshots-from-templates", name: "App Store Screenshot", summary: "A store-ready screenshot: caption on a gradient with your screenshot framed below.", group: "design",
    in: [IMG, txt("caption", "Your app, beautifully simple"), pick("preset", [...Object.keys(SHOTS), "custom"], "iphone-6.9"), txt("size", "1290x2796", "for custom"), txt("from", "#0f172a"), txt("to", "#334155"), txt("text", "white", "caption colour")],
    run: (i) => {
      const [W, H] = i.preset === "custom" ? parseSize(i.size) : SHOTS[i.preset] ?? SHOTS["iphone-6.9"], out = linearGradient(W, H, [col(i.from, "#0f172a"), col(i.to, "#334155")], 90);
      const size = Math.round(W * 0.06), cap = wrapText(String(i.caption ?? ""), size, W * 0.84), [tw, th] = measureText(cap, size);
      drawText(out, cap, (W - tw) / 2, H * 0.07, size, col(i.text, "white"), "center");
      const top = H * 0.07 + th + H * 0.05, s = load(i.image), f = Math.min((W * 0.8) / s.w, (H - top - H * 0.04) / s.h), shotR = op.resize(s, s.w * f, s.h * f), x = (W - shotR.w) / 2, r = W * 0.04;
      shadow(out, x, top + W * 0.01, shotR.w, shotR.h, r, W * 0.03, [0, 0, 0, 110]);
      op.over(out, rounded(shotR, r), x, top);
      return png(out, `screenshot-${W}x${H}.png`);
    },
    tests: [[{ image: shot(), caption: "Hi", preset: "custom", size: "240x480" }, isImg(240, 480, (im) => count(im, (p) => p[0] > 200 && p[2] > 200 && p[1] > 200) > 20 && count(im, (p) => near(p, RED, 2)) > 100)], [{ image: shot(), caption: "", preset: "custom", size: "100x200", from: "#000", to: "#000" }, isImg(100, 200, (im) => near(at(im, 1, 1), BLACK, 0) && count(im, (p) => near(p, BLUE, 2)) > 100)]],
  }),
  tool({
    id: "render-a-social-preview-card", name: "Social Preview Card", summary: "An Open Graph / Twitter card image with a title, subtitle and site name.", group: "design",
    in: [txt("title", "Ship faster with on-device tools"), txt("subtitle", "No servers. No uploads."), txt("site", "utopia.app"), pick("size", ["1200x630", "1200x600", "1080x1080"]), txt("from", "#111827"), txt("to", "#4f46e5"), txt("text", "white")],
    run: (i) => {
      const [W, H] = parseSize(i.size ?? "1200x630"), out = linearGradient(W, H, [col(i.from, "#111827"), col(i.to, "#4f46e5")], 45), c = col(i.text, "white"), m = W * 0.07;
      fillRoundRect(out, m, m, W * 0.08, W * 0.008, W * 0.004, [c[0], c[1], c[2], 200]);
      const ts = W * 0.05, title = wrapText(String(i.title ?? ""), ts, W - 2 * m), [, th] = measureText(title, ts);
      drawText(out, title, m, m + W * 0.04, ts, c);
      drawText(out, wrapText(String(i.subtitle ?? ""), W * 0.025, W - 2 * m), m, m + W * 0.04 + th + W * 0.035, W * 0.025, [c[0], c[1], c[2], 190]);
      drawText(out, String(i.site ?? ""), m, H - m - W * 0.02, W * 0.02, [c[0], c[1], c[2], 170]);
      return png(out, `card-${W}x${H}.png`);
    },
    tests: [[{ title: "Hello", subtitle: "World", site: "x.io", size: "1200x630" }, isImg(1200, 630, (im) => count(im, (p) => p[0] > 240 && p[1] > 240) > 2000)], [{ title: "A", subtitle: "", site: "", size: "1080x1080", from: "#000", to: "#000", text: "#fff" }, isImg(1080, 1080, (im) => near(at(im, 1079, 1079), BLACK, 0) && count(im, (p) => p[0] > 240) > 500)]],
  }),
  tool({
    id: "app-icon-generator", name: "App Icon Generator", summary: "Every icon size for iOS, Android and the web from one square image (transparent areas filled for iOS).", group: "design",
    in: [IMG, pick("platform", ["all", "ios", "android", "web"]), txt("background", "white", "fills transparency on iOS")],
    run: (i) => {
      const src = load(i.image), sq = op.cover(src, Math.min(src.w, src.h), Math.min(src.w, src.h)), bg = col(i.background, "white"), out: Bytes[] = [];
      for (const p of ["ios", "android", "web"] as const) {
        if (i.platform !== "all" && i.platform !== p) continue;
        for (const s of ICONS[p]) out.push(png(p === "ios" ? op.flatten(op.resize(sq, s, s), bg) : op.resize(sq, s, s), `${p}-${s}.png`));
        if (p === "web") out.push(file("favicon.ico", encodeIco([16, 32, 48].map((s) => op.resize(sq, s, s))), "image/x-icon"));
      }
      return out;
    },
    tests: [[{ image: solid(8, 8, [0, 0, 255, 128]), platform: "web" }, isFiles(6, (fs) => decodePng(fs[0].data).w === 512 && icoEntries(fs[5].data).length === 3)], [{ image: solid(8, 8, [0, 0, 255, 0]), platform: "ios" }, isFiles(13, (fs) => near(at(decodePng(fs[12].data), 5, 5), WHITE, 0))]],
  }),
  tool({
    id: "text-favicon", name: "Letter Favicon", summary: "A favicon set from one or two letters on a coloured square, rounded square or circle.", group: "design",
    in: [txt("text", "U", "1-2 letters"), txt("background", "#4f46e5"), txt("color", "white"), pick("shape", ["rounded", "square", "circle"])],
    run: (i) => {
      const draw = (s: number) => {
        const im = newImg(s, s), bg = col(i.background, "#4f46e5"), t = String(i.text ?? "U").slice(0, 2);
        if (i.shape === "circle") fillCircle(im, s / 2, s / 2, s / 2, bg); else fillRoundRect(im, 0, 0, s, s, i.shape === "square" ? 0 : s * 0.22, bg);
        const size = (s * 0.5) / Math.max(1, t.length * 0.75), [tw, th] = measureText(t, size);
        drawText(im, t, (s - tw) / 2, (s - th) / 2, size, col(i.color, "white"));
        return im;
      };
      return [file("favicon.ico", encodeIco([16, 32, 48].map(draw)), "image/x-icon"), png(draw(180), "apple-touch-icon.png"), png(draw(512), "icon-512.png")];
    },
    tests: [[{ text: "U", background: "#f00", color: "white", shape: "square" }, isFiles(3, (fs) => icoEntries(fs[0].data).length === 3 && near(at(decodePng(fs[1].data), 2, 2), RED, 0) && count(decodePng(fs[1].data), (p) => p[1] > 200) > 500)], [{ text: "AB", background: "#00f", color: "black", shape: "circle" }, isFiles(3, (fs) => at(decodePng(fs[2].data), 0, 0)[3] === 0 && near(at(decodePng(fs[2].data), 256, 40), BLUE, 0))]],
  }),

  // Generators
  tool({
    id: "background-generator", name: "Background Generator", summary: "Gradient backgrounds: linear, diagonal, radial, mesh or grainy.", group: "design",
    in: [txt("size", "1920x1080"), pick("style", ["linear", "diagonal", "radial", "mesh", "noise"]), txt("colors", "#6366f1, #ec4899", "comma-separated"), num("angle", 0, "degrees, for linear"), num("seed", 1)],
    run: (i) => { const [w, h] = parseSize(i.size); return png(background(w, h, String(i.style ?? "linear"), colors(i.colors, "#6366f1,#ec4899"), n(i.angle, 0), n(i.seed, 1)), `background-${w}x${h}.png`); },
    tests: [[{ size: "40x10", style: "linear", colors: "#f00, #00f", angle: 0 }, isImg(40, 10, (im) => near(at(im, 0, 5), RED, 8) && near(at(im, 39, 5), BLUE, 8))], [{ size: "30x30", style: "radial", colors: "#fff,#000" }, isImg(30, 30, (im) => at(im, 15, 15)[0] > 230 && at(im, 0, 0)[0] < 20)]],
  }),
  tool({
    id: "mesh-gradient-generator", name: "Mesh Gradient Generator", summary: "Soft, blended multi-colour gradients (change the seed for a new layout).", group: "design",
    in: [txt("size", "1600x900"), txt("colors", "#ff9a9e, #fad0c4, #a18cd1, #fbc2eb, #8fd3f4"), num("seed", 1)],
    run: (i) => { const [w, h] = parseSize(i.size); return png(meshGradient(w, h, colors(i.colors, "#ff9a9e,#a18cd1"), n(i.seed, 1)), `mesh-${w}x${h}.png`); },
    tests: [[{ size: "64x32", colors: "#f00, #00f", seed: 2 }, isImg(64, 32, (im) => { const a = at(im, 2, 2), b = at(im, 61, 29); return !near(a, b, 30) && a[1] < 30; })], [{ size: "16x16", colors: "#f00", seed: 1 }, isImg(16, 16, (im) => near(at(im, 8, 8), RED, 8))]],
  }),
  tool({
    id: "pattern-generator", name: "Pattern Generator", summary: "Seamless pattern tiles: stripes, checkerboard, dots, grid, zigzag, waves and more.", group: "design",
    in: [pick("pattern", PATTERNS), txt("size", "512x512"), num("cell", 32, "px per repeat"), txt("color", "#111827"), txt("background", "#f3f4f6")],
    run: (i) => {
      const [w, h] = parseSize(i.size), s = Math.max(2, n(i.cell, 32)), fg = col(i.color, "#111827"), bg = col(i.background, "#f3f4f6"), im = newImg(w, h), kind = String(i.pattern ?? "stripes");
      if (!PATTERNS.includes(kind)) throw new UserError("Pattern should be one of {a0}", { a0: PATTERNS.join(", ") });
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = patternAt(kind, x, y, s); im.d.set([0, 1, 2, 3].map((k) => bg[k] + (fg[k] - bg[k]) * t), (y * w + x) * 4); }
      return png(im, `${kind}-${w}x${h}.png`);
    },
    tests: [[{ pattern: "checkerboard", size: "16x16", cell: 8, color: "#000", background: "#fff" }, isImg(16, 16, (im) => near(at(im, 1, 1), WHITE, 0) && near(at(im, 5, 1), BLACK, 0) && near(at(im, 5, 5), WHITE, 0))], [{ pattern: "dots", size: "20x20", cell: 10, color: "#f00", background: "#fff" }, isImg(20, 20, (im) => near(at(im, 5, 5), RED, 0) && near(at(im, 0, 0), WHITE, 0))]],
  }),
  tool({
    id: "css-pattern-generator", name: "CSS Pattern Generator", summary: "Pure-CSS background patterns (gradients only) ready to paste.", group: "design",
    in: [pick("pattern", PATTERNS), txt("color", "#111827"), txt("background", "#f3f4f6"), num("size", 20, "px per repeat")],
    run: (i) => cssPattern(String(i.pattern ?? "stripes"), String(i.color ?? "#111827"), String(i.background ?? "#f3f4f6"), Math.max(2, n(i.size, 20))),
    tests: [[{ pattern: "stripes", color: "#000", background: "#fff", size: 20 }, ".pattern {\n  background: repeating-linear-gradient(90deg, #000 0 10px, #fff 10px 20px);\n}"], [{ pattern: "dots", color: "red", background: "white", size: 16 }, (o) => String(o).includes("radial-gradient(red 30%, transparent 31%) 0 0 / 16px 16px, white")]],
  }),
  tool({
    id: "export-qr-as-pdf-svg", name: "QR Code (SVG / PDF / PNG)", summary: "Make a QR code for any text or link, as crisp SVG, print-ready PDF or PNG.", group: "design",
    in: [{ name: "text", kind: "long", value: "https://example.com" }, pick("format", ["svg", "pdf", "png"]), pick("level", [...LEVELS], "M", "Error correction"), num("module", 8, "px per square (PNG/SVG)"), txt("color", "#000000"), txt("background", "#ffffff")],
    run: (i) => {
      const m = qr(String(i.text ?? ""), (String(i.level ?? "M").toUpperCase() as (typeof LEVELS)[number])), px = Math.max(1, Math.round(n(i.module, 8))), q = 4, N = m.length + q * 2;
      if (i.format === "svg") return file("qr.svg", qrSvg(m, px, String(i.color ?? "#000"), String(i.background ?? "#fff")), "image/svg+xml");
      if (i.format === "pdf") {
        const fg = col(i.color, "#000"), bg = col(i.background, "#fff"), mm = 72 / 25.4, size = N * mm, rgb = (c: RGBA) => c.slice(0, 3).map((v) => +(v / 255).toFixed(3)).join(" ");
        let ops = `${rgb(bg)} rg 0 0 ${size} ${size} re f ${rgb(fg)} rg`;
        m.forEach((row, y) => row.forEach((on, x) => { if (on) ops += ` ${((x + q) * mm).toFixed(3)} ${(size - (y + q + 1) * mm).toFixed(3)} ${mm.toFixed(3)} ${mm.toFixed(3)} re`; }));
        return file("qr.pdf", pdf([{ w: size, h: size, ops: ops + " f" }]), "application/pdf");
      }
      const fg = col(i.color, "#000"), im = newImg(N * px, N * px, col(i.background, "#fff"));
      m.forEach((row, y) => row.forEach((on, x) => { if (on) for (let yy = 0; yy < px; yy++) for (let xx = 0; xx < px; xx++) im.d.set(fg, (((y + q) * px + yy) * im.w + (x + q) * px + xx) * 4); }));
      return png(im, "qr.png");
    },
    tests: [
      [{ text: "HELLO", format: "png", level: "M", module: 2 }, isImg(58, 58, (im) => near(at(im, 8, 8), BLACK, 0) && near(at(im, 0, 0), WHITE, 0) && near(at(im, 10, 10), WHITE, 0) && near(at(im, 12, 12), BLACK, 0) && near(at(im, 20, 20), BLACK, 0) && near(at(im, 22, 22), WHITE, 0))],
      [{ text: "https://example.com", format: "svg" }, (o) => { const s = str(firstFile(o)!.data), im = renderSvg(s); return /^<svg/.test(s) && near(at(im, 36, 36), BLACK, 0) && near(at(im, 4, 4), WHITE, 0) && near(at(im, 0, 0), WHITE, 0); }],
      [{ text: "hi", format: "pdf" }, (o) => /^%PDF-1\.4[\s\S]* re f/.test(str(firstFile(o)!.data))],
    ],
  }),

  // Batch
  tool({ id: "batch-resize", name: "Batch Resize", summary: "Resize many images at once (800x, x600, 800x600 or 50%).", group: "image", in: [IMGS, txt("size", "50%")], run: (i) => each(i, (im, b) => save(op.resize(im, ...op.geometry(i.size, im.w, im.h)), b, "resized")), tests: [[{ images: [photo(), halves()], size: "50%" }, isFiles(2, (fs) => decodePng(fs[0].data).w === 16 && decodePng(fs[1].data).w === 4)], [{ images: [halves()], size: "16x8!" }, isFiles(1, (fs) => decodePng(fs[0].data).w === 16 && near(at(decodePng(fs[0].data), 15, 7), BLUE, 0))]] }),
  tool({ id: "batch-rotate", name: "Batch Rotate", summary: "Rotate many images by the same angle.", group: "image", in: [IMGS, num("degrees", 90)], run: (i) => each(i, (im, b) => save(op.rotate(im, n(i.degrees, 90)), b, "rotated")), tests: [[{ images: [photo(), halves()], degrees: 270 }, isFiles(2, (fs) => decodePng(fs[1].data).h === 8 && near(at(decodePng(fs[1].data), 0, 0), BLUE, 0))], [{ images: [halves()], degrees: 180 }, isFiles(1, (fs) => near(at(decodePng(fs[0].data), 0, 0), BLUE, 0) && decodePng(fs[0].data).w === 8)]] }),
  tool({ id: "batch-crop", name: "Batch Crop to Ratio", summary: "Centre-crop many images to an aspect ratio such as 1:1, 4:5 or 16:9.", group: "image", in: [IMGS, txt("ratio", "1:1")], run: (i) => { const [a, b] = String(i.ratio ?? "1:1").split(/[:x/]/).map(Number); if (!(a > 0 && b > 0)) throw new UserError("Ratio should look like 4:5"); return each(i, (im, f) => save(op.cropRatio(im, a, b), f, "cropped")); }, tests: [[{ images: [photo(), halves()], ratio: "1:1" }, isFiles(2, (fs) => decodePng(fs[0].data).w === 24 && decodePng(fs[1].data).w === 4 && near(at(decodePng(fs[1].data), 0, 0), RED, 0))], [{ images: [halves()], ratio: "2:1" }, isFiles(1, (fs) => decodePng(fs[0].data).w === 8 && decodePng(fs[0].data).h === 4)]] }),
  tool({ id: "batch-convert", name: "Batch Converter", summary: "Convert many images to PNG, JPEG, WebP, GIF, BMP, TIFF or ICO.", group: "image", in: [IMGS, pick("format", ["jpeg", "png", "webp", "gif", "bmp", "tiff", "ico"]), num("quality", 90)], run: (i) => each(i, (im, b) => save(im, b, "", normFormat(i.format, "jpeg"), n(i.quality, 90))), tests: [[{ images: [photo(), halves()], format: "webp" }, isFiles(2, (fs) => fs.every((f) => f.mime === "image/webp") && decodeImage(fs[1].data).w === 8)], [{ images: [photo()], format: "jpeg", quality: 80 }, isFiles(1, (fs) => fs[0].mime === "image/jpeg" && fs[0].name === "photo.jpg")]] }),
  tool({ id: "batch-compress", name: "Batch Compressor", summary: "Re-encode many images smaller at a quality and drop their metadata.", group: "image", in: [IMGS, num("quality", 75)], run: (i) => Promise.all((i.images as Bytes[]).map((b) => compress(b, n(i.quality, 75)))), tests: [[{ images: [photo(), file("p.jpg", encodeJpeg(photoImg(), 98), "image/jpeg")], quality: 50 }, isFiles(2, (fs) => fs[1].data.length < encodeJpeg(photoImg(), 98).length)], [{ images: [photo()], quality: 60 }, isFiles(1, (fs) => fs[0].mime === "image/png" && decodePng(fs[0].data).w === 32)]] }),
  tool({
    id: "batch-images", name: "Batch Image Processor", summary: "One recipe for many images: limit the width, optionally greyscale, and save in a format.", group: "image",
    in: [IMGS, num("maxWidth", 1600, "0 = keep", "Max width"), pick("format", ["keep", "jpeg", "png", "webp"]), num("quality", 85), { name: "grayscale", kind: "bool", value: false }],
    run: (i) => each(i, (im, b) => { let r = im; const mw = n(i.maxWidth, 0); if (mw > 0 && r.w > mw) r = op.resize(r, mw, (r.h * mw) / r.w); if (i.grayscale) r = op.grayscale(r); return save(r, b, "processed", i.format === "keep" || !i.format ? undefined : normFormat(i.format), n(i.quality, 85)); }),
    tests: [[{ images: [photo(), halves()], maxWidth: 4, format: "png", grayscale: true }, isFiles(2, (fs) => decodePng(fs[0].data).w === 4 && decodePng(fs[1].data).w === 4 && at(decodePng(fs[1].data), 0, 0)[0] === at(decodePng(fs[1].data), 0, 0)[2])], [{ images: [halves()], maxWidth: 0, format: "jpeg", quality: 90 }, isFiles(1, (fs) => fs[0].mime === "image/jpeg" && near(at(decodeImage(fs[0].data), 0, 0), RED, 40))]],
  }),
  tool({
    id: "image-transform", name: "Rotate, Flip & Crop (Batch)", summary: "Rotate, mirror and optionally crop (WxH+X+Y) a set of images.", group: "image",
    in: [IMGS, pick("rotate", ["0", "90", "180", "270"]), pick("flip", ["none", "horizontal", "vertical"]), txt("crop", "", "optional WxH+X+Y")],
    run: (i) => each(i, (im, b) => {
      let r = op.rotate90(im, n(i.rotate, 0) / 90);
      if (i.flip === "horizontal" || i.flip === "vertical") r = op.flip(r, i.flip === "horizontal");
      const m = /^\s*(\d+)x(\d+)([+-]\d+)([+-]\d+)\s*$/i.exec(String(i.crop ?? ""));
      if (m) r = op.crop(r, +m[3], +m[4], +m[1], +m[2]);
      return save(r, b, "edited");
    }),
    tests: [[{ images: [halves()], rotate: "180", flip: "horizontal", crop: "2x2+0+0" }, isFiles(1, (fs) => { const im = decodePng(fs[0].data); return im.w === 2 && near(at(im, 0, 0), RED, 0); })], [{ images: [halves()], rotate: "90", flip: "none", crop: "" }, isFiles(1, (fs) => { const im = decodePng(fs[0].data); return im.w === 4 && im.h === 8 && near(at(im, 0, 0), RED, 0) && near(at(im, 0, 7), BLUE, 0); })]],
  }),

  // Photo looks
  imgTool("image-filters", "Image Filters", "One-tap looks: grayscale, sepia, vintage, warm, cool, vivid, fade, noir, dramatic, lomo, invert.", [pick("filter", FILTERS)], (im, i) => filter(im, String(i.filter ?? "grayscale")), [
    [{ image: halves(), filter: "grayscale" }, isImg(8, 4, (im) => at(im, 0, 0)[0] === at(im, 0, 0)[2])], [{ image: solid(2, 2, [128, 128, 128, 255]), filter: "warm" }, isImg(2, 2, (im) => at(im, 0, 0)[0] > at(im, 0, 0)[2] + 20)], [{ image: photo(), filter: "lomo" }, isImg(32, 24)],
  ], "filtered"),
  imgTool("image-effects", "Image Effects", "Blur, sharpen, pixelate, emboss, edges, sketch, vignette, grain, posterize, solarize, halftone or glow, with a strength.", [pick("effect", EFFECTS), num("strength", 50, "0-100")], (im, i) => effect(im, String(i.effect ?? "blur"), n(i.strength, 50)), [
    [{ image: photo(), effect: "pixelate", strength: 50 }, isImg(32, 24, (im) => near(at(im, 0, 0), at(im, 1, 1), 0))], [{ image: solid(8, 8, WHITE), effect: "halftone", strength: 0 }, isImg(8, 8, (im) => near(at(im, 4, 4), WHITE, 0))], [{ image: halves(), effect: "edges" }, isImg(8, 4)],
  ], "effect"),
  imgTool("photo-editor", "Photo Editor", "Basic edits in one go: brightness, contrast, saturation, warmth, rotate, mirror and crop to a ratio.", [num("brightness", 0, "-100..100"), num("contrast", 0, "-100..100"), num("saturation", 100, "%"), num("warmth", 0, "-100..100"), pick("rotate", ["0", "90", "180", "270"]), { name: "mirror", kind: "bool", value: false }, pick("ratio", ["original", "1:1", "4:5", "3:2", "16:9", "9:16"])], (im, i) => {
    let r = op.brightnessContrast(op.modulate(im, 100, n(i.saturation, 100), 100), n(i.brightness, 0), n(i.contrast, 0));
    const w = clamp(n(i.warmth, 0), -100, 100) / 100;
    if (w) r = op.mapRGB(r, (R, G, B, o) => { o[0] = R + 30 * w; o[1] = G + 5 * w; o[2] = B - 30 * w; });
    r = op.rotate90(r, n(i.rotate, 0) / 90);
    if (i.mirror) r = op.flip(r, true);
    const m = /^(\d+):(\d+)$/.exec(String(i.ratio ?? ""));
    return m ? op.cropRatio(r, +m[1], +m[2]) : r;
  }, [[{ image: solid(4, 2, [100, 100, 100, 255]), brightness: 20, warmth: 50, ratio: "1:1", rotate: "90" }, isImg(2, 2, (im) => { const [r, g, b] = at(im, 0, 0); return r > 160 && b < 140 && g > 150; })], [{ image: halves(), mirror: true }, isImg(8, 4, (im) => near(at(im, 0, 0), BLUE, 0) && near(at(im, 7, 0), RED, 0))]], "edited"),
  imgTool("colorize-image", "Colorize Image", "Tint a photo toward a colour, keeping its light and shade.", [txt("color", "#ff6a00"), num("amount", 60, "%")], (im, i) => op.colorize(im, col(i.color, "#ff6a00"), clamp(n(i.amount, 60), 0, 100) / 100), [
    [{ image: solid(2, 2, [128, 128, 128, 255]), color: "#ff0000", amount: 100 }, isImg(2, 2, (im) => near(at(im, 0, 0), [255, 1, 1, 255], 2))], [{ image: solid(2, 2, WHITE), color: "#00f", amount: 100 }, isImg(2, 2, (im) => near(at(im, 0, 0), WHITE, 0))],
  ], "colorized"),
  imgTool("duotone-generator", "Duotone Effect", "Map shadows to one colour and highlights to another.", [txt("dark", "#1e1b4b"), txt("light", "#fbbf24")], (im, i) => op.duotone(im, col(i.dark, "#1e1b4b"), col(i.light, "#fbbf24")), [
    [{ image: pngOf(paintImg(2, 1, (x) => (x ? WHITE : BLACK))), dark: "#f00", light: "#00f" }, isImg(2, 1, (im) => near(at(im, 0, 0), RED, 0) && near(at(im, 1, 0), BLUE, 0))], [{ image: solid(2, 2, WHITE), dark: "#000", light: "#0f0" }, isImg(2, 2, (im) => near(at(im, 0, 0), [0, 255, 0, 255], 2))],
  ], "duotone"),
  imgTool("halftone-generator", "Halftone Generator", "Print-style halftone dots (black or CMY-like colour).", [num("cell", 8, "dot spacing in px"), pick("mode", ["mono", "color"]), num("angle", 45)], (im, i) => op.halftone(im, Math.max(2, n(i.cell, 8)), i.mode === "color", n(i.angle, 45)), [
    [{ image: solid(16, 16, BLACK), cell: 8, mode: "mono", angle: 0 }, isImg(16, 16, (im) => near(at(im, 4, 4), BLACK, 0))], [{ image: solid(16, 16, WHITE), cell: 8, mode: "color" }, isImg(16, 16, (im) => near(at(im, 4, 4), WHITE, 0))],
  ], "halftone"),
  imgTool("color-blindness-simulator", "Color Blindness Simulator", "See a picture as people with protanopia, deuteranopia, tritanopia or achromatopsia do.", [pick("type", op.CVD_TYPES)], (im, i) => op.colorBlind(im, String(i.type ?? "protanopia")), [
    [{ image: solid(2, 2, RED), type: "protanopia" }, isImg(2, 2, (im) => { const [r, g, b] = at(im, 0, 0); return Math.abs(r - g) < 25 && b < 10 && r < 140; })], [{ image: solid(2, 2, RED), type: "achromatopsia" }, isImg(2, 2, (im) => near(at(im, 0, 0), [127, 127, 127, 255], 2))],
  ], "cvd"),
  tool({
    id: "image-color-blindness", name: "Color Blindness Check (Image)", summary: "The original next to protanopia, deuteranopia and tritanopia versions, labelled, in one image.", group: "image", in: [IMG],
    run: (i) => {
      const im = load(i.image), f = Math.min(1, 800 / im.w), base = f < 1 ? op.resize(im, im.w * f, im.h * f) : im, gap = 8, lab = Math.max(10, Math.round(base.w / 25)), cell = base.h + lab + 8;
      const out = newImg(base.w * 2 + gap * 3, cell * 2 + gap * 3, [255, 255, 255, 255]);
      [["original", base], ...["protanopia", "deuteranopia", "tritanopia"].map((t) => [t, op.colorBlind(base, t)] as const)].forEach(([name, pic], k) => {
        const x = gap + (k % 2) * (base.w + gap), y = gap + Math.floor(k / 2) * (cell + gap);
        drawText(out, String(name), x, y, lab * 0.7, [60, 60, 60, 255]);
        op.over(out, pic as Img, x, y + lab + 8);
      });
      return png(out, "color-blindness.png");
    },
    tests: [[{ image: solid(20, 10, RED) }, isImg(64, 80, (im) => near(at(im, 13, 31), RED, 0) && !near(at(im, 41, 31), RED, 40))], [{ image: solid(20, 10, WHITE) }, isImg(64, 80, (im) => near(at(im, 13, 31), WHITE, 2) && near(at(im, 41, 61), WHITE, 2))]],
  }),
  imgTool("add-a-radial-light-flare-to-a-photo", "Light Flare", "Add a warm radial light flare (with soft lens ghosts) at a point.", [num("x", 25, "% from left"), num("y", 25, "% from top"), num("size", 35, "% of diagonal"), num("strength", 100, "%")], (im, i) => op.flare(im, n(i.x, 25) / 100, n(i.y, 25) / 100, n(i.size, 35) / 100, n(i.strength, 100) / 100), [
    [{ image: solid(40, 40, [40, 40, 40, 255]), x: 25, y: 25 }, isImg(40, 40, (im) => at(im, 10, 10)[0] > 200 && at(im, 39, 0)[0] < at(im, 10, 10)[0])], [{ image: solid(20, 20, BLACK), x: 0, y: 0, strength: 0 }, isImg(20, 20, (im) => near(at(im, 0, 0), BLACK, 0))],
  ], "flare"),
  imgTool("planet-photo-projection", "Little Planet", "Wrap a (panoramic) photo into a tiny planet: the ground becomes the globe, the sky the space around it.", [num("size", 1024)], (im, i) => op.planet(im, Math.max(8, n(i.size, 1024))), [
    [{ image: pngOf(paintImg(16, 8, (_, y) => (y < 4 ? BLUE : RED))), size: 32 }, isImg(32, 32, (im) => near(at(im, 16, 16), RED, 0) && near(at(im, 16, 2), BLUE, 0) && at(im, 0, 0)[3] === 0)], [{ image: photo(), size: 8 }, isImg(8, 8)],
  ], "planet", "png"),
  imgTool("tunnel-photo-projection", "Tunnel Projection", "The inverse planet: the sky in the centre, the ground around the rim, like looking down a tunnel.", [num("size", 1024)], (im, i) => op.tunnel(im, Math.max(8, n(i.size, 1024))), [
    [{ image: pngOf(paintImg(16, 8, (_, y) => (y < 4 ? BLUE : RED))), size: 32 }, isImg(32, 32, (im) => near(at(im, 16, 16), BLUE, 0) && near(at(im, 16, 2), RED, 0))], [{ image: photo(), size: 8 }, isImg(8, 8)],
  ], "tunnel", "png"),
  imgTool("spiral-photo-projection", "Spiral Projection", "A little planet whose photo twists outward in a spiral.", [num("size", 1024), num("turns", 1)], (im, i) => op.spiral(im, Math.max(8, n(i.size, 1024)), n(i.turns, 1)), [
    [{ image: pngOf(paintImg(16, 8, (x) => (x < 8 ? BLUE : RED))), size: 32, turns: 1 }, isImg(32, 32, (im) => !near(at(im, 16, 4), at(im, 16, 28), 50) && at(im, 0, 0)[3] === 0)], [{ image: pngOf(paintImg(16, 8, (_, y) => (y < 4 ? BLUE : RED))), size: 32, turns: 0 }, isImg(32, 32, (im) => near(at(im, 16, 16), RED, 0))],
  ], "spiral", "png"),
  imgTool("create-pattern-collage-from-photo", "Pattern & Collage from Photo", "Turn a photo into a tiled, mirrored, kaleidoscope or pop-art grid pattern.", [pick("layout", ["tile", "mirror", "kaleidoscope", "pop-art"]), num("count", 3, "tiles per row")], (im, i) => {
    const k = clamp(Math.round(n(i.count, 3)), 1, 12), layout = String(i.layout ?? "tile");
    if (layout === "kaleidoscope") { const S = Math.min(im.w, im.h), seg = Math.PI / Math.max(2, k); return op.warp(im, S, S, (x, y) => { let a = Math.atan2(y - S / 2, x - S / 2), r = Math.hypot(x - S / 2, y - S / 2); a = Math.abs((((a % (2 * seg)) + 2 * seg) % (2 * seg)) - seg); r = Math.min(r, S / 2 - 1); return [im.w / 2 + r * Math.cos(a), im.h / 2 + r * Math.sin(a)]; }); }
    if (layout === "pop-art") { const t = op.resize(im, im.w / 2, im.h / 2), pairs: [string, string][] = [["#1b1464", "#ffd400"], ["#c2185b", "#7cf7ff"], ["#004d40", "#ff8a65"], ["#311b92", "#a5ff63"]], out = newImg(t.w * 2, t.h * 2); pairs.forEach(([a, b], q) => op.over(out, op.duotone(t, parseColor(a), parseColor(b)), (q % 2) * t.w, Math.floor(q / 2) * t.h)); return out; }
    const tw = Math.max(1, Math.round(im.w / k)), th = Math.max(1, Math.round(im.h / k)), t = op.resize(im, tw, th), out = newImg(tw * k, th * k);
    for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { let c = t; if (layout === "mirror") { if (x % 2) c = op.flip(c, true); if (y % 2) c = op.flip(c, false); } op.over(out, c, x * tw, y * th); }
    return out;
  }, [[{ image: halves(), layout: "mirror", count: 2 }, isImg(8, 4, (im) => near(at(im, 0, 0), RED, 10) && near(at(im, 7, 0), RED, 10) && near(at(im, 3, 0), BLUE, 30))], [{ image: photo(), layout: "kaleidoscope", count: 3 }, isImg(24, 24)], [{ image: photo(), layout: "pop-art" }, isImg(32, 24)]], "pattern"),

  // Cut-outs & masks
  imgTool("circle-crop", "Circle Crop", "Crop to a centred circle on transparency (avatars).", [], (im) => { const s = Math.min(im.w, im.h), sq = op.crop(im, (im.w - s) / 2, (im.h - s) / 2, s, s); return op.maskAlpha(sq, (x, y) => clamp(s / 2 + 0.5 - Math.hypot(x - s / 2, y - s / 2), 0, 1)); }, [
    [{ image: photo() }, isImg(24, 24, (im) => at(im, 0, 0)[3] === 0 && at(im, 12, 12)[3] === 255)], [{ image: halves() }, isImg(4, 4, (im) => at(im, 0, 0)[3] < 128 && near(at(im, 1, 2), RED, 0) && near(at(im, 2, 2), BLUE, 0))],
  ], "circle", "png"),
  imgTool("rounded-corners", "Rounded Corners", "Round the corners (radius in px, or a % of the shorter side).", [txt("radius", "10%")], (im, i) => { const s = String(i.radius ?? "10%"), r = /%$/.test(s) ? (parseFloat(s) / 100) * Math.min(im.w, im.h) : n(s, 10); return rounded(im, r); }, [
    [{ image: solid(20, 20, RED), radius: "8" }, isImg(20, 20, (im) => at(im, 0, 0)[3] === 0 && at(im, 10, 10)[3] === 255 && at(im, 10, 0)[3] === 255)], [{ image: solid(20, 20, RED), radius: "50%" }, isImg(20, 20, (im) => at(im, 2, 2)[3] === 0)],
  ], "rounded", "png"),
  imgTool("remove-background", "Remove Solid Background", "Clear a plain background that touches the edges (flood fill from the border).", [num("fuzz", 12, "% tolerance")], (im, i) => op.removeBackground(im, clamp(n(i.fuzz, 12), 0, 100) / 100), [
    [{ image: inked(), fuzz: 10 }, isImg(20, 20, (im) => at(im, 0, 0)[3] === 0 && at(im, 10, 10)[3] === 255)], [{ image: pngOf(paintImg(9, 9, (x, y) => (x > 1 && x < 7 && y > 1 && y < 7 && !(x === 4 && y === 4) ? BLACK : WHITE))) }, isImg(9, 9, (im) => at(im, 4, 4)[3] === 255)],
  ], "nobg", "png"),
  imgTool("signature-extractor", "Signature Extractor", "Lift ink from a photo of a signature: paper becomes transparent, ink gets a clean colour, edges trimmed.", [num("threshold", 55, "% brightness that counts as ink"), pick("ink", ["black", "blue", "keep"])], (im, i) => {
    const t = (clamp(n(i.threshold, 55), 1, 99) / 100) * 255, ink: RGBA | null = i.ink === "blue" ? [17, 45, 138, 255] : i.ink === "keep" ? null : BLACK, soft = 30;
    const out = op.mapRGB(im, (r, g, b, o) => { const c = ink ?? [r, g, b]; o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; });
    for (let k = 0; k < out.d.length; k += 4) { const l = luma(im.d[k], im.d[k + 1], im.d[k + 2]); out.d[k + 3] = (im.d[k + 3] * clamp((t - l) / soft + 0.5, 0, 1)); }
    const box = op.trimBox(out, 0.01);
    return box ? op.crop(out, box[0] - 2, box[1] - 2, box[2] + 4, box[3] + 4) : out;
  }, [[{ image: inked(), threshold: 55, ink: "blue" }, isImg(14, 12, (im) => at(im, 0, 0)[3] === 0 && near(at(im, 7, 6), [17, 45, 138, 255], 0))], [{ image: inked(), threshold: 55, ink: "black" }, isImg(14, 12, (im) => near(at(im, 7, 6), BLACK, 30) && at(im, 13, 0)[3] === 0)]], "signature", "png"),
  imgTool("image-redact", "Blur & Redact", "Hide areas (x,y,w,h; one or more, separated by ;) with pixelation, blur or a solid box.", [txt("regions", "0,0,50,20", "x,y,w,h; x,y,w,h"), pick("mode", ["pixelate", "blur", "box"])], (im, i) => {
    const out = op.over(newImg(im.w, im.h), im, 0, 0, 1, true);
    for (const r of String(i.regions ?? "").split(";").map((s) => s.split(/[,\s]+/).filter(Boolean).map(Number)).filter((v) => v.length === 4 && v.every((x) => !isNaN(x)))) {
      const piece = op.crop(out, r[0], r[1], r[2], r[3]);
      op.over(out, i.mode === "box" ? newImg(piece.w, piece.h, BLACK) : i.mode === "blur" ? op.blur(piece, Math.max(piece.w, piece.h) / 6) : op.pixelate(piece, Math.max(4, Math.min(piece.w, piece.h) / 3)), Math.round(clamp(r[0], 0, im.w - 1)), Math.round(clamp(r[1], 0, im.h - 1)), 1, true);
    }
    return out;
  }, [[{ image: photo(), regions: "2,2,6,6", mode: "box" }, isImg(32, 24, (im) => near(at(im, 4, 4), BLACK, 0) && near(at(im, 20, 20), at(photoImg(), 20, 20), 0))], [{ image: photo(), regions: "0,0,16,12", mode: "pixelate" }, isImg(32, 24, (im) => near(at(im, 0, 0), at(im, 1, 1), 0))]], "redacted"),
  imgTool("annotate-a-capture", "Annotate a Capture", "Draw boxes, arrows, circles, highlights, blurs and labels on a screenshot — one command per line.", [{ name: "annotations", kind: "long", value: "rect 10 10 120 60\narrow 200 150 140 75\ntext 10 80 Look here", hint: "rect|highlight|blur x y w h · circle x y r · arrow|line x1 y1 x2 y2 · text x y words" }, txt("color", "#ef4444"), num("width", 4), num("textSize", 18, "", "Text size")], (im, i) => annotate(im, String(i.annotations ?? ""), col(i.color, "#ef4444"), Math.max(1, n(i.width, 4)), Math.max(5, n(i.textSize, 18))), [
    [{ image: solid(40, 40, WHITE), annotations: "rect 5 5 30 30\ntext 10 12 A", color: "#f00", width: 2, textSize: 7 }, isImg(40, 40, (im) => near(at(im, 20, 5), RED, 30) && near(at(im, 20, 30), WHITE, 0))], [{ image: solid(40, 40, WHITE), annotations: "arrow 0 20 39 20", color: "#00f" }, isImg(40, 40, (im) => near(at(im, 10, 20), BLUE, 30))],
  ], "annotated"),
  tool({
    id: "meme-generator", name: "Meme Generator", summary: "Classic meme captions: big outlined white text at the top and bottom.", group: "image",
    in: [IMG, txt("top", "TOP TEXT"), txt("bottom", "BOTTOM TEXT")],
    run: (i) => {
      const im = load(i.image), out = op.over(newImg(im.w, im.h), im, 0, 0, 1, true), m = im.w * 0.04;
      for (const [t, top] of [[String(i.top ?? "").toUpperCase(), true], [String(i.bottom ?? "").toUpperCase(), false]] as const) {
        if (!t.trim()) continue;
        let size = im.w * 0.09, text = wrapText(t, size, im.w - 2 * m);
        while (measureText(text, size)[1] > im.h * 0.3 && size > 6) (size *= 0.85), (text = wrapText(t, size, im.w - 2 * m));
        const [tw, th] = measureText(text, size);
        drawTextOutlined(out, text, (im.w - tw) / 2, top ? m : im.h - th - m, size, WHITE, BLACK, "center");
      }
      return save(out, i.image, "meme");
    },
    tests: [[{ image: solid(200, 100, [90, 90, 90, 255]), top: "HI", bottom: "" }, isImg(200, 100, (im) => count(im, (p) => p[0] > 240) > 60 && count(im, (p) => p[0] < 20) > 60 && near(at(im, 100, 90), [90, 90, 90, 255], 0))], [{ image: solid(200, 100, [90, 90, 90, 255]), top: "", bottom: "LO" }, isImg(200, 100, (im) => count(im, (p) => p[0] > 240) > 60 && near(at(im, 100, 10), [90, 90, 90, 255], 0))]],
  }),

  // Conversions & viewing
  tool({ id: "image-to-ascii", name: "Image to ASCII Art", summary: "Render an image as text characters.", group: "image", in: [IMG, num("columns", 80), pick("charset", Object.keys(ASCII)), { name: "invert", kind: "bool", value: false }], run: (i) => {
    const im = load(i.image), cols = clamp(Math.round(n(i.columns, 80)), 4, 400), rows = Math.max(1, Math.round((im.h / im.w) * cols * 0.5)), s = op.resize(im, cols, rows), chars = ASCII[i.charset as keyof typeof ASCII] ?? ASCII.standard;
    let outS = "";
    for (let y = 0; y < rows; y++) { for (let x = 0; x < cols; x++) { const p = (y * cols + x) * 4, a = s.d[p + 3] / 255, l = (luma(s.d[p], s.d[p + 1], s.d[p + 2]) * a + 255 * (1 - a)) / 255, v = i.invert ? 1 - l : l; outS += chars[Math.min(chars.length - 1, Math.floor(v * chars.length))]; } outS += "\n"; }
    return outS.replace(/\s+$/, "");
  }, tests: [[{ image: solid(8, 8, [128, 128, 128, 255]), columns: 4, charset: "standard" }, "====\n===="], [{ image: solid(8, 4, WHITE), columns: 4, charset: "standard", invert: true }, "@@@@"], [{ image: solid(8, 4, BLACK), columns: 4, charset: "blocks" }, "████"]] }),
  tool({ id: "image-to-base64", name: "Image to Base64", summary: "A data: URI of an image, ready for HTML or CSS.", group: "image", in: [IMG], run: (i) => { const f = sniff(i.image.data); if (!f) throw new UserError("Not a recognised image"); return `data:${MIME[f]};base64,${b64(i.image.data)}`; }, tests: [[{ image: file("x.gif", new Uint8Array([71, 73, 70, 56, 57, 97]), "image/gif") }, "data:image/gif;base64,R0lGODlh"], [{ image: halves() }, (o) => String(o).startsWith("data:image/png;base64,iVBORw0KGgo")]] }),
  tool({ id: "image-viewer", name: "Image Viewer", summary: "Open any supported image (TIFF, BMP, ICO, PBM… become PNG so they can be shown); the name gives its size.", group: "image", in: [IMG], run: (i) => {
    const f = sniff(i.image.data), im = load(i.image), name = `${(i.image.name || "image").replace(/\.[^.]+$/, "")} (${im.w}x${im.h})`;
    return f === "png" || f === "jpeg" || f === "gif" || f === "webp" ? file(`${name}.${f === "jpeg" ? "jpg" : f}`, i.image.data, MIME[f]) : png(im, `${name}.png`);
  }, tests: [[{ image: file("p.bmp", encodeImage(photoImg(), "bmp"), "image/bmp") }, (o) => firstFile(o)?.name === "p (32x24).png" && isImg(32, 24)(o)], [{ image: halves() }, (o) => firstFile(o)?.data === halves().data || firstFile(o)?.data.length === halves().data.length]] }),
  imgTool("invert-image", "Invert Colors", "Photographic negative of an image.", [], (im) => op.invert(im), [[{ image: halves() }, isImg(8, 4, (im) => near(at(im, 7, 0), [255, 255, 0, 255], 0))]], "inverted"),
  tool({
    id: "prepare-print-ready-paper-sizes", name: "Print-Ready Paper Sizes", summary: "Place a picture on A4, Letter, 4x6 in and other paper at a print resolution, with margins, as PDF or PNG.", group: "image",
    in: [IMG, pick("paper", Object.keys(PAPER), "A4"), pick("orientation", ["auto", "portrait", "landscape"]), pick("fit", ["fit", "fill"]), num("margin", 10, "mm"), num("dpi", 300), pick("format", ["pdf", "png"])],
    run: (i) => {
      const im = load(i.image), [pw, ph] = PAPER[i.paper] ?? PAPER.A4, land = i.orientation === "landscape" || (i.orientation !== "portrait" && im.w > im.h);
      const [W, H] = land ? [ph, pw] : [pw, ph], dpi = clamp(n(i.dpi, 300), 30, 1200), mm = Math.max(0, n(i.margin, 10)), px = (v: number) => Math.round((v / 25.4) * dpi);
      const cw = W - 2 * mm, ch = H - 2 * mm, f = (i.fit === "fill" ? Math.max : Math.min)(cw / im.w, ch / im.h), dw = im.w * f, dh = im.h * f;
      const placed = i.fit === "fill" ? op.cover(im, px(cw), px(ch)) : op.resize(im, px(dw), px(dh)), x = i.fit === "fill" ? mm : mm + (cw - dw) / 2, y = i.fit === "fill" ? mm : mm + (ch - dh) / 2;
      if (i.format === "png") return file(`print-${i.paper}.png`, encodePng(op.over(newImg(px(W), px(H), [255, 255, 255, 255]), placed, px(x), px(y)), { dpi }), "image/png");
      const pt = (v: number) => +((v / 25.4) * 72).toFixed(2), boxW = i.fit === "fill" ? cw : dw, boxH = i.fit === "fill" ? ch : dh;
      return file(`print-${i.paper}.pdf`, pdf([{ w: pt(W), h: pt(H), ops: `q ${pt(boxW)} 0 0 ${pt(boxH)} ${pt(x)} ${pt(H - y - boxH)} cm /Im0 Do Q`, images: [{ name: "Im0", jpeg: encodeJpeg(op.flatten(placed, [255, 255, 255, 255]), 92), w: placed.w, h: placed.h }] }]), "application/pdf");
    },
    tests: [
      [{ image: photo(), paper: "A4", orientation: "portrait", fit: "fit", margin: 10, dpi: 30, format: "png" }, isImg(248, 351, (im) => near(at(im, 5, 5), WHITE, 0) && !near(at(im, 124, 175), WHITE, 10))],
      [{ image: photo(), paper: "Letter", format: "pdf", dpi: 72 }, (o) => /MediaBox \[0 0 792 612\]/.test(str(firstFile(o)!.data)) && /DCTDecode/.test(str(firstFile(o)!.data))],
    ],
  }),
];
