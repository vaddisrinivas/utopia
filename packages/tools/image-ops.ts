// Pixel operations on RGBA images: geometry, resampling, colour adjustments, filters, masks and compositing.
import { UserError } from "@utopia/util/say";
import { clamp, luma, newImg, quantize, remap, rng, unmap, type Img, type RGBA } from "./image-core";

// ---- Geometry

/** Separable resampling with a triangle filter widened when shrinking (bilinear up, area-like down), in premultiplied alpha. */
export function resize(im: Img, w: number, h: number): Img {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (w === im.w && h === im.h) return { w, h, d: im.d.slice() };
  const weights = (src: number, dst: number) => {
    const scale = dst / src, sup = scale < 1 ? 1 / scale : 1, idx: number[][] = [], wt: number[][] = [];
    for (let i = 0; i < dst; i++) {
      const c = (i + 0.5) / scale - 0.5, lo = Math.floor(c - sup), hi = Math.ceil(c + sup), is: number[] = [], ws: number[] = [];
      let sum = 0;
      for (let j = lo; j <= hi; j++) { const f = 1 - Math.abs(j - c) / sup; if (f <= 0) continue; is.push(clamp(j, 0, src - 1)); ws.push(f); sum += f; }
      idx.push(is); wt.push(ws.map((v) => v / sum));
    }
    return { idx, wt };
  };
  const X = weights(im.w, w), Y = weights(im.h, h), s = im.d, tmp = new Float32Array(w * im.h * 4);
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      const is = X.idx[x], ws = X.wt[x];
      for (let k = 0; k < is.length; k++) { const p = (y * im.w + is[k]) * 4, al = s[p + 3] * ws[k]; r += s[p] * al; g += s[p + 1] * al; b += s[p + 2] * al; a += al; }
      const o = (y * w + x) * 4; tmp[o] = r; tmp[o + 1] = g; tmp[o + 2] = b; tmp[o + 3] = a;
    }
  const out = newImg(w, h), d = out.d;
  for (let y = 0; y < h; y++) {
    const is = Y.idx[y], ws = Y.wt[y];
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < is.length; k++) { const p = (is[k] * w + x) * 4, f = ws[k]; r += tmp[p] * f; g += tmp[p + 1] * f; b += tmp[p + 2] * f; a += tmp[p + 3] * f; }
      const o = (y * w + x) * 4;
      if (a > 0) { d[o] = r / a; d[o + 1] = g / a; d[o + 2] = b / a; d[o + 3] = a; }
    }
  }
  return out;
}
/** Nearest-neighbour scaling (pixel art, pixelate). */
export function resizeNearest(im: Img, w: number, h: number): Img {
  const out = newImg(w, h), s = new Uint32Array(im.d.buffer, im.d.byteOffset, im.w * im.h), o = new Uint32Array(out.d.buffer);
  for (let y = 0; y < h; y++) { const sy = Math.min(im.h - 1, Math.floor(((y + 0.5) * im.h) / h)); for (let x = 0; x < w; x++) o[y * w + x] = s[sy * im.w + Math.min(im.w - 1, Math.floor(((x + 0.5) * im.w) / w))]; }
  return out;
}
/** Parse ImageMagick-style geometry: "800x" (width), "x600" (height), "800x600" (fit inside), "800x600!" (exact), "50%". */
export function geometry(spec: unknown, w: number, h: number): [number, number] {
  const s = String(spec ?? "").trim(), pct = /^(\d+(?:\.\d+)?)%$/.exec(s);
  if (pct) return [Math.max(1, Math.round((w * +pct[1]) / 100)), Math.max(1, Math.round((h * +pct[1]) / 100))];
  const m = /^(\d*)\s*[x×]\s*(\d*)(!?)$/i.exec(s) ?? (/^\d+$/.test(s) ? [s, s, "", ""] : null);
  if (!m || (!m[1] && !m[2])) throw new UserError("{m}", { m: `Size should look like 800x, x600, 800x600 or 50% (got "${s}")` });
  const W = +m[1] || 0, H = +m[2] || 0;
  if (m[3] && W && H) return [W, H];
  if (W && H) { const f = Math.min(W / w, H / h); return [Math.max(1, Math.round(w * f)), Math.max(1, Math.round(h * f))]; }
  return W ? [W, Math.max(1, Math.round((h * W) / w))] : [Math.max(1, Math.round((w * H) / h)), H];
}
export function crop(im: Img, x: number, y: number, w: number, h: number): Img {
  x = Math.round(clamp(x, 0, im.w - 1)); y = Math.round(clamp(y, 0, im.h - 1));
  w = Math.round(clamp(w, 1, im.w - x)); h = Math.round(clamp(h, 1, im.h - y));
  const out = newImg(w, h);
  for (let r = 0; r < h; r++) out.d.set(im.d.subarray(((y + r) * im.w + x) * 4, ((y + r) * im.w + x + w) * 4), r * w * 4);
  return out;
}
/** Scale to cover w×h and centre-crop the overflow. */
export const cover = (im: Img, w: number, h: number) => { const f = Math.max(w / im.w, h / im.h), r = resize(im, Math.max(w, Math.round(im.w * f)), Math.max(h, Math.round(im.h * f))); return crop(r, (r.w - w) / 2, (r.h - h) / 2, w, h); };
/** Scale to fit inside w×h and pad with a colour. */
export const contain = (im: Img, w: number, h: number, bg: RGBA) => { const f = Math.min(w / im.w, h / im.h), r = resize(im, Math.max(1, Math.round(im.w * f)), Math.max(1, Math.round(im.h * f))), out = newImg(w, h, bg); return over(out, r, Math.round((w - r.w) / 2), Math.round((h - r.h) / 2)); };
/** Crop to an aspect ratio (w:h), centred. */
export const cropRatio = (im: Img, rw: number, rh: number) => { const want = rw / rh; return im.w / im.h > want ? crop(im, (im.w - Math.round(im.h * want)) / 2, 0, Math.round(im.h * want), im.h) : crop(im, 0, (im.h - Math.round(im.w / want)) / 2, im.w, Math.round(im.w / want)); };

export function rotate90(im: Img, turns: number): Img {
  const t = ((turns % 4) + 4) % 4;
  if (!t) return { w: im.w, h: im.h, d: im.d.slice() };
  const W = t === 2 ? im.w : im.h, H = t === 2 ? im.h : im.w, out = newImg(W, H), s = new Uint32Array(im.d.buffer, im.d.byteOffset, im.w * im.h), o = new Uint32Array(out.d.buffer);
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < im.w; x++) {
      const [nx, ny] = t === 1 ? [im.h - 1 - y, x] : t === 2 ? [im.w - 1 - x, im.h - 1 - y] : [y, im.w - 1 - x];
      o[ny * W + nx] = s[y * im.w + x];
    }
  return out;
}
export function flip(im: Img, horizontal: boolean): Img {
  const out = newImg(im.w, im.h), s = new Uint32Array(im.d.buffer, im.d.byteOffset, im.w * im.h), o = new Uint32Array(out.d.buffer);
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) o[y * im.w + x] = horizontal ? s[y * im.w + im.w - 1 - x] : s[(im.h - 1 - y) * im.w + x];
  return out;
}
/** Bilinear sample (premultiplied), transparent outside. */
export function sample(im: Img, x: number, y: number, out: number[], wrap = false) {
  x -= 0.5; y -= 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  out[0] = out[1] = out[2] = out[3] = 0;
  for (let k = 0; k < 4; k++) {
    let px = x0 + (k & 1), py = y0 + (k >> 1);
    if (wrap) (px = ((px % im.w) + im.w) % im.w), (py = clamp(py, 0, im.h - 1));
    if (px < 0 || py < 0 || px >= im.w || py >= im.h) continue;
    const f = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy), i = (py * im.w + px) * 4, a = im.d[i + 3] * f;
    out[0] += im.d[i] * a; out[1] += im.d[i + 1] * a; out[2] += im.d[i + 2] * a; out[3] += a;
  }
}
/** Build an image by asking, for every output pixel centre, which source point to sample. */
export function warp(im: Img, w: number, h: number, map: (x: number, y: number) => [number, number] | null, wrap = false): Img {
  const out = newImg(w, h), s = [0, 0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = map(x + 0.5, y + 0.5);
      if (!p) continue;
      sample(im, p[0], p[1], s, wrap);
      if (s[3] > 0) out.d.set([s[0] / s[3], s[1] / s[3], s[2] / s[3], s[3]], (y * w + x) * 4);
    }
  return out;
}
/** Rotate by any angle (clockwise degrees); the canvas grows to fit and corners are filled with `bg`. */
export function rotate(im: Img, deg: number, bg: RGBA = [0, 0, 0, 0]): Img {
  const n = ((deg % 360) + 360) % 360;
  if (n % 90 === 0) return rotate90(im, n / 90);
  const a = (n * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), W = Math.ceil(Math.abs(im.w * c) + Math.abs(im.h * s)), H = Math.ceil(Math.abs(im.w * s) + Math.abs(im.h * c));
  const r = warp(im, W, H, (x, y) => { const dx = x - W / 2, dy = y - H / 2; return [dx * c + dy * s + im.w / 2, -dx * s + dy * c + im.h / 2]; });
  return bg[3] ? over(newImg(W, H, bg), r, 0, 0) : r;
}
/** Apply EXIF orientation 1–8. */
export function orient(im: Img, o: number): Img {
  switch (o) {
    case 2: return flip(im, true); case 3: return rotate90(im, 2); case 4: return flip(im, false);
    case 5: return flip(rotate90(im, 1), true); case 6: return rotate90(im, 1); case 7: return flip(rotate90(im, 3), true); case 8: return rotate90(im, 3);
    default: return im;
  }
}
/** Add a border (or uneven padding) of a colour. */
export const pad = (im: Img, t: number, r: number, b: number, l: number, c: RGBA) => over(newImg(im.w + l + r, im.h + t + b, c), im, l, t, 1, true);

/** Bounding box of pixels that differ from the corner colour by more than `fuzz` (0–1). */
export function trimBox(im: Img, fuzz: number): [number, number, number, number] | null {
  const d = im.d, ref = [d[0], d[1], d[2], d[3]], lim = fuzz * 255 * 2;
  let x0 = im.w, y0 = im.h, x1 = -1, y1 = -1;
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < im.w; x++) {
      const i = (y * im.w + x) * 4, dist = Math.hypot(d[i] - ref[0], d[i + 1] - ref[1], d[i + 2] - ref[2], d[i + 3] - ref[3]);
      if (dist > lim) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}
export const trim = (im: Img, fuzz: number) => { const b = trimBox(im, fuzz); return b ? crop(im, ...b) : im; };

// ---- Compositing

/** Draw `src` over `dst` at (x, y) with an opacity (in place; returns dst). `replace` copies pixels instead of blending. */
export function over(dst: Img, src: Img, x: number, y: number, opacity = 1, replace = false): Img {
  x = Math.round(x); y = Math.round(y);
  const s = src.d, d = dst.d;
  for (let r = Math.max(0, -y); r < src.h && y + r < dst.h; r++)
    for (let c = Math.max(0, -x); c < src.w && x + c < dst.w; c++) {
      const i = (r * src.w + c) * 4, o = ((y + r) * dst.w + x + c) * 4;
      if (replace) { d[o] = s[i]; d[o + 1] = s[i + 1]; d[o + 2] = s[i + 2]; d[o + 3] = s[i + 3]; continue; }
      const sa = (s[i + 3] / 255) * opacity;
      if (sa <= 0) continue;
      const da = d[o + 3] / 255, oa = sa + da * (1 - sa);
      d[o] = (s[i] * sa + d[o] * da * (1 - sa)) / oa; d[o + 1] = (s[i + 1] * sa + d[o + 1] * da * (1 - sa)) / oa; d[o + 2] = (s[i + 2] * sa + d[o + 2] * da * (1 - sa)) / oa; d[o + 3] = oa * 255;
    }
  return dst;
}
export const flatten = (im: Img, bg: RGBA) => over(newImg(im.w, im.h, bg), im, 0, 0);
export type Gravity = "northwest" | "north" | "northeast" | "west" | "center" | "east" | "southwest" | "south" | "southeast";
export const GRAVITY: Gravity[] = ["northwest", "north", "northeast", "west", "center", "east", "southwest", "south", "southeast"];
/** Top-left position for a w×h box placed by gravity inside W×H with a margin. */
export const place = (g: string, W: number, H: number, w: number, h: number, m: number): [number, number] => {
  const t = String(g || "center").toLowerCase();
  return [t.endsWith("west") ? m : t.endsWith("east") ? W - w - m : (W - w) / 2, t.startsWith("north") ? m : t.startsWith("south") ? H - h - m : (H - h) / 2];
};
/** Join images side by side (or stacked), centred on the other axis, with a gap and background. */
export function stack(ims: Img[], vertical: boolean, gap = 0, bg: RGBA = [0, 0, 0, 0]): Img {
  const W = vertical ? Math.max(...ims.map((i) => i.w)) : ims.reduce((s, i) => s + i.w, 0) + gap * (ims.length - 1);
  const H = vertical ? ims.reduce((s, i) => s + i.h, 0) + gap * (ims.length - 1) : Math.max(...ims.map((i) => i.h));
  const out = newImg(W, H, bg);
  let at = 0;
  for (const im of ims) { if (vertical) over(out, im, Math.round((W - im.w) / 2), at); else over(out, im, at, Math.round((H - im.h) / 2)); at += (vertical ? im.h : im.w) + gap; }
  return out;
}

// ---- Per-pixel colour

/** Map RGB through a function (alpha kept). The function writes into `o`. */
export function mapRGB(im: Img, f: (r: number, g: number, b: number, o: number[], i: number) => void): Img {
  const out = newImg(im.w, im.h), s = im.d, d = out.d, o = [0, 0, 0];
  for (let i = 0; i < s.length; i += 4) { f(s[i], s[i + 1], s[i + 2], o, i >> 2); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; d[i + 3] = s[i + 3]; }
  return out;
}
/** Per-channel lookup table (fast for curve-like adjustments). */
export const lut = (im: Img, f: (v: number) => number) => { const t = Uint8ClampedArray.from({ length: 256 }, (_, v) => f(v)); return mapRGB(im, (r, g, b, o) => { o[0] = t[r]; o[1] = t[g]; o[2] = t[b]; }); };
export const grayscale = (im: Img) => mapRGB(im, (r, g, b, o) => { o[0] = o[1] = o[2] = luma(r, g, b); });
export const invert = (im: Img) => lut(im, (v) => 255 - v);
export const sepia = (im: Img, pct = 80) => { const k = clamp(pct, 0, 100) / 100; return mapRGB(im, (r, g, b, o) => { const sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b; o[0] = r + (sr - r) * k; o[1] = g + (sg - g) * k; o[2] = b + (sb - b) * k; }); };
/** Brightness and contrast, each −100…100. */
export const brightnessContrast = (im: Img, br: number, ct: number) => { const c = clamp(ct, -100, 99.9) / 100, f = (1 + c) / (1 - c), b = (clamp(br, -100, 100) / 100) * 255; return lut(im, (v) => (v - 128) * f + 128 + b); };
export const gamma = (im: Img, g: number) => { if (!(g > 0)) throw new UserError("Gamma must be above 0"); return lut(im, (v) => 255 * Math.pow(v / 255, 1 / g)); };
export const solarize = (im: Img, pct: number) => { const t = (clamp(pct, 0, 100) / 100) * 255; return lut(im, (v) => (v > t ? 255 - v : v)); };
export const posterize = (im: Img, levels: number) => { const n = clamp(Math.round(levels), 2, 256) - 1; return lut(im, (v) => (Math.round((v * n) / 255) * 255) / n); };
export const threshold = (im: Img, pct: number) => { const t = (clamp(pct, 0, 100) / 100) * 255; return mapRGB(im, (r, g, b, o) => { o[0] = o[1] = o[2] = luma(r, g, b) >= t ? 255 : 0; }); };
export const opacity = (im: Img, f: number) => { const out = { w: im.w, h: im.h, d: im.d.slice() }; for (let i = 3; i < out.d.length; i += 4) out.d[i] *= clamp(f, 0, 1); return out; };
/** Stretch the levels so the darkest 0.5% go black and the brightest 0.5% white (same stretch on all channels). */
export function normalize(im: Img): Img {
  const hist = new Uint32Array(256), n = im.w * im.h;
  for (let i = 0; i < im.d.length; i += 4) hist[Math.round(luma(im.d[i], im.d[i + 1], im.d[i + 2]))]++;
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255; lo++) if ((acc += hist[lo]) > n * 0.005) break;
  acc = 0;
  for (; hi > 0; hi--) if ((acc += hist[hi]) > n * 0.005) break;
  if (hi <= lo) return { w: im.w, h: im.h, d: im.d.slice() };
  return lut(im, (v) => ((v - lo) * 255) / (hi - lo));
}

export const rgbToHsl = (r: number, g: number, b: number): [number, number, number] => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn), h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
export const hslToRgb = (h: number, s: number, l: number, o: number[]) => {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, hk = (((h % 360) + 360) % 360) / 360;
  for (let k = 0; k < 3; k++) { let t = hk + (1 - k) / 3; if (t < 0) t += 1; if (t > 1) t -= 1; o[k] = 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); }
};
/** ImageMagick-style modulate: brightness %, saturation %, hue % (100 = unchanged; 0/200 = ±180°). */
export const modulate = (im: Img, br: number, sat: number, hue: number) => mapRGB(im, (r, g, b, o) => { const [h, s, l] = rgbToHsl(r, g, b); hslToRgb(h + ((hue - 100) * 180) / 100, clamp((s * sat) / 100, 0, 1), clamp((l * br) / 100, 0, 1), o); });
/** Tint toward a colour by `amount` (0–1), keeping each pixel's lightness. */
export const colorize = (im: Img, c: RGBA, amount: number) => mapRGB(im, (r, g, b, o) => { const l = luma(r, g, b) / 255; for (let k = 0; k < 3; k++) { const t = l < 0.5 ? 2 * l * c[k] : 255 - 2 * (1 - l) * (255 - c[k]); o[k] = [r, g, b][k] * (1 - amount) + t * amount; } });
/** Map darks to one colour and lights to another. */
export const duotone = (im: Img, dark: RGBA, light: RGBA) => mapRGB(im, (r, g, b, o) => { const t = luma(r, g, b) / 255; for (let k = 0; k < 3; k++) o[k] = dark[k] + (light[k] - dark[k]) * t; });

const CVD: Record<string, number[]> = {
  // Machado et al. (2009) simulation matrices at full severity, applied in linear RGB.
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
export const CVD_TYPES = ["protanopia", "deuteranopia", "tritanopia", "achromatopsia"];
export function colorBlind(im: Img, type: string): Img {
  const toLin = Float32Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  const toS = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(clamp(c, 0, 1), 1 / 2.4) - 0.055);
  if (type === "achromatopsia") return mapRGB(im, (r, g, b, o) => { o[0] = o[1] = o[2] = toS(0.2126 * toLin[r] + 0.7152 * toLin[g] + 0.0722 * toLin[b]); });
  const m = CVD[type];
  if (!m) throw new UserError("Type should be one of {a0}", { a0: CVD_TYPES.join(", ") });
  return mapRGB(im, (r, g, b, o) => { const R = toLin[r], G = toLin[g], B = toLin[b]; for (let k = 0; k < 3; k++) o[k] = toS(m[k * 3] * R + m[k * 3 + 1] * G + m[k * 3 + 2] * B); });
}

// ---- Neighbourhood filters

/** Gaussian blur approximated by three box blurs (O(1) per pixel whatever the radius), in premultiplied alpha. */
export function blur(im: Img, sigma: number): Img {
  if (!(sigma > 0)) return { w: im.w, h: im.h, d: im.d.slice() };
  const { w, h } = im, n = w * h, buf = new Float32Array(n * 4), tmp = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i += 4) { const a = im.d[i + 3]; buf[i] = im.d[i] * a; buf[i + 1] = im.d[i + 1] * a; buf[i + 2] = im.d[i + 2] * a; buf[i + 3] = a; }
  const wIdeal = Math.sqrt((12 * sigma * sigma) / 3 + 1), wl = Math.floor(wIdeal) - (Math.floor(wIdeal) % 2 ? 0 : 1), m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
  for (let k = 0; k < 3; k++) { const r = ((k < m ? wl : wl + 2) - 1) / 2; boxPass(buf, tmp, w, h, r, true); boxPass(tmp, buf, w, h, r, false); }
  const out = newImg(w, h);
  for (let i = 0; i < n * 4; i += 4) { const a = buf[i + 3]; if (a > 0) { out.d[i] = buf[i] / a; out.d[i + 1] = buf[i + 1] / a; out.d[i + 2] = buf[i + 2] / a; out.d[i + 3] = a; } }
  return out;
}
function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, horiz: boolean) {
  const len = horiz ? w : h, lines = horiz ? h : w, step = horiz ? 4 : w * 4, inv = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const base = horiz ? l * w * 4 : l * 4;
    for (let c = 0; c < 4; c++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += src[base + clamp(k, 0, len - 1) * step + c];
      for (let i = 0; i < len; i++) {
        dst[base + i * step + c] = acc * inv;
        acc += src[base + Math.min(i + r + 1, len - 1) * step + c] - src[base + Math.max(i - r, 0) * step + c];
      }
    }
  }
}
/** Unsharp mask. */
export function sharpen(im: Img, sigma = 1, amount = 1): Img {
  const b = blur(im, sigma), out = newImg(im.w, im.h);
  for (let i = 0; i < im.d.length; i += 4) { for (let k = 0; k < 3; k++) out.d[i + k] = im.d[i + k] + (im.d[i + k] - b.d[i + k]) * amount; out.d[i + 3] = im.d[i + 3]; }
  return out;
}
/** 3×3 (or larger, radius-spaced) convolution on RGB; alpha kept. */
export function convolve(im: Img, k: number[], radius = 1, bias = 0, gray = false): Img {
  const { w, h } = im, out = newImg(w, h), s = im.d, src = gray ? grayscale(im).d : s;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let acc = bias;
        for (let j = 0; j < 9; j++) { const sx = clamp(x + ((j % 3) - 1) * radius, 0, w - 1), sy = clamp(y + (Math.floor(j / 3) - 1) * radius, 0, h - 1); acc += src[(sy * w + sx) * 4 + c] * k[j]; }
        out.d[o + c] = acc;
      }
      out.d[o + 3] = s[o + 3];
    }
  return out;
}
/** Sobel edge magnitude: white edges on black. */
export function edges(im: Img, radius = 1): Img {
  const gx = convolve(im, [-1, 0, 1, -2, 0, 2, -1, 0, 1], radius, 128, true), gy = convolve(im, [-1, -2, -1, 0, 0, 0, 1, 2, 1], radius, 128, true);
  return mapRGB(im, (_r, _g, _b, o, i) => { o[0] = o[1] = o[2] = Math.hypot(gx.d[i * 4] - 128, gy.d[i * 4] - 128); });
}
export const emboss = (im: Img, radius = 1) => convolve(im, [-2, -1, 0, -1, 1, 1, 0, 1, 2], radius, 0, true);
/** Pencil sketch: colour-dodge a grey copy with its blurred negative. */
export function sketch(im: Img, sigma = 5): Img {
  const g = grayscale(im), b = blur(invert(g), sigma);
  return mapRGB(g, (r, _g, _b, o, i) => { const bl = b.d[i * 4]; o[0] = o[1] = o[2] = bl >= 255 ? 255 : Math.min(255, (r * 255) / (255 - bl)); });
}
/** Darken toward the corners; larger sigma = softer, wider falloff. */
export function vignette(im: Img, sigma = 10, strength = 0.8): Img {
  const cx = im.w / 2, cy = im.h / 2, rmax = Math.hypot(cx, cy), soft = clamp(sigma / 50, 0.05, 1);
  return mapRGB(im, (r, g, b, o, i) => { const x = (i % im.w) + 0.5, y = Math.floor(i / im.w) + 0.5, t = clamp((Math.hypot(x - cx, y - cy) / rmax - (1 - soft)) / soft, 0, 1), f = 1 - strength * t * t * (3 - 2 * t); o[0] = r * f; o[1] = g * f; o[2] = b * f; });
}
/** Gaussian luminance grain; amount 0–1. */
export function grain(im: Img, amount = 0.5, seed = 7): Img {
  const rand = rng(seed), sd = clamp(amount, 0, 2) * 40;
  return mapRGB(im, (r, g, b, o) => { const n = Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand()) * sd; o[0] = r + n; o[1] = g + n; o[2] = b + n; });
}
export const noiseImage = (w: number, h: number, seed = 7) => { const im = newImg(w, h), rand = rng(seed); for (let i = 0; i < im.d.length; i += 4) { im.d[i] = rand() * 256; im.d[i + 1] = rand() * 256; im.d[i + 2] = rand() * 256; im.d[i + 3] = 255; } return im; };
/** Blocky look: average blocks of `block` px, drawn back at full size. */
export const pixelate = (im: Img, block: number) => { const b = Math.max(1, Math.round(block)); return resizeNearest(resize(im, Math.max(1, Math.round(im.w / b)), Math.max(1, Math.round(im.h / b))), im.w, im.h); };
/** Floyd–Steinberg dither to an N-colour palette. */
export const dither = (im: Img, n: number) => { const p = quantize(im, n).colors; return unmap(im.w, im.h, remap(im, p, true), p); };
/** Reduce to N colours without dithering. */
export const reduceColors = (im: Img, n: number) => { const p = quantize(im, n).colors; return unmap(im.w, im.h, remap(im, p, false), p); };
/** Halftone: dots on a grid whose size follows darkness (per channel when colour). */
export function halftone(im: Img, cell = 8, color = false, angle = 45): Img {
  const out = newImg(im.w, im.h, [255, 255, 255, 255]), a = (angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), s = [0, 0, 0, 0];
  for (let y = 0; y < im.h; y++)
    for (let x = 0; x < im.w; x++) {
      const u = (x * ca + y * sa) / cell, v = (-x * sa + y * ca) / cell, cu = (Math.floor(u) + 0.5) * cell, cv = (Math.floor(v) + 0.5) * cell;
      sample(im, cu * ca - cv * sa, cu * sa + cv * ca, s);
      const al = s[3] || 1, rgb = [s[0] / al, s[1] / al, s[2] / al], dist = Math.hypot(u - Math.floor(u) - 0.5, v - Math.floor(v) - 0.5) * cell, o = (y * im.w + x) * 4;
      if (color) for (let k = 0; k < 3; k++) { const rad = Math.sqrt(1 - rgb[k] / 255) * cell * 0.7; out.d[o + k] = 255 * (1 - clamp(rad - dist + 0.5, 0, 1)); }
      else { const rad = Math.sqrt(1 - luma(rgb[0], rgb[1], rgb[2]) / 255) * cell * 0.7, ink = clamp(rad - dist + 0.5, 0, 1) * 255; out.d[o] = out.d[o + 1] = out.d[o + 2] = 255 - ink; }
    }
  return out;
}

// ---- Masks & transparency

/** Make pixels within `fuzz` (0–1) of a colour transparent, with a soft edge just outside. */
export function keyOut(im: Img, c: RGBA, fuzz: number): Img {
  const out = { w: im.w, h: im.h, d: im.d.slice() }, lim = Math.max(1, fuzz * 441.7), soft = lim * 0.25;
  for (let i = 0; i < out.d.length; i += 4) { const dist = Math.hypot(out.d[i] - c[0], out.d[i + 1] - c[1], out.d[i + 2] - c[2]); if (dist <= lim) out.d[i + 3] = 0; else if (dist < lim + soft) out.d[i + 3] *= (dist - lim) / soft; }
  return out;
}
/** Clear the background connected to the image edges (flood fill from the border within `fuzz` of each start colour). */
export function removeBackground(im: Img, fuzz: number): Img {
  const { w, h } = im, d = im.d, out = { w, h, d: d.slice() }, seen = new Uint8Array(w * h), lim = fuzz * 441.7, stack: number[] = [];
  const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((p) => [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
  const near = (p: number) => corners.some((c) => Math.hypot(d[p * 4] - c[0], d[p * 4 + 1] - c[1], d[p * 4 + 2] - c[2]) <= lim);
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p] || !near(p)) continue;
    seen[p] = 1; out.d[p * 4 + 3] = 0;
    const x = p % w;
    if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1); if (p >= w) stack.push(p - w); if (p < w * (h - 1)) stack.push(p + w);
  }
  return out;
}
/** Multiply alpha by a coverage mask function (e.g. rounded corners, circle). */
export function maskAlpha(im: Img, f: (x: number, y: number) => number): Img {
  const out = { w: im.w, h: im.h, d: im.d.slice() };
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) out.d[(y * im.w + x) * 4 + 3] *= clamp(f(x + 0.5, y + 0.5), 0, 1);
  return out;
}

// ---- Analysis

export function averageColor(im: Img): RGBA {
  let r = 0, g = 0, b = 0, a = 0;
  for (let i = 0; i < im.d.length; i += 4) { const al = im.d[i + 3]; r += im.d[i] * al; g += im.d[i + 1] * al; b += im.d[i + 2] * al; a += al; }
  return a ? [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / (im.w * im.h))] : [0, 0, 0, 0];
}
/** Diff image: unchanged pixels faded, changed ones red. Returns the image and the number of differing pixels. */
export function compare(a: Img, b: Img, fuzz = 0): { img: Img; diff: number; total: number } {
  const w = Math.max(a.w, b.w), h = Math.max(a.h, b.h), out = newImg(w, h, [255, 255, 255, 255]);
  let diff = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, inA = x < a.w && y < a.h, inB = x < b.w && y < b.h, ia = (y * a.w + x) * 4, ib = (y * b.w + x) * 4;
      let changed = inA !== inB;
      if (inA && inB) { let m = 0; for (let k = 0; k < 4; k++) m = Math.max(m, Math.abs(a.d[ia + k] - b.d[ib + k])); changed = m > fuzz * 255; }
      if (changed) { diff++; out.d.set([241, 0, 30, 255], o); }
      else if (inA) { const l = luma(a.d[ia], a.d[ia + 1], a.d[ia + 2]); out.d.set([255 - (255 - l) * 0.25, 255 - (255 - l) * 0.25, 255 - (255 - l) * 0.25, 255], o); }
    }
  return { img: out, diff, total: w * h };
}
/** Split into channels: one grey image per channel (R, G, B and A when not opaque). */
export const channels = (im: Img, alpha: boolean) => (alpha ? [0, 1, 2, 3] : [0, 1, 2]).map((c) => { const out = newImg(im.w, im.h); for (let i = 0; i < im.d.length; i += 4) { out.d[i] = out.d[i + 1] = out.d[i + 2] = im.d[i + c]; out.d[i + 3] = 255; } return out; });

// ---- Photo projections

/** "Little planet": the bottom edge of the photo becomes the centre and the top wraps around the rim. */
export const planet = (im: Img, size: number) => warp(im, size, size, (x, y) => { const dx = x - size / 2, dy = y - size / 2, r = Math.hypot(dx, dy) / (size / 2); if (r > 1) return null; return [((Math.atan2(dx, dy) / (2 * Math.PI) + 0.5) * im.w) % im.w, (1 - r) * im.h]; }, true);
/** Tunnel: the inverse — the top of the photo in the centre, the bottom at the rim. */
export const tunnel = (im: Img, size: number) => warp(im, size, size, (x, y) => { const dx = x - size / 2, dy = y - size / 2, r = Math.hypot(dx, dy) / (size / 2); if (r > 1) return null; return [((Math.atan2(dx, dy) / (2 * Math.PI) + 0.5) * im.w) % im.w, r * im.h]; }, true);
/** Spiral: like the planet, but the photo twists outward around the centre. */
export const spiral = (im: Img, size: number, turns = 1) => warp(im, size, size, (x, y) => { const dx = x - size / 2, dy = y - size / 2, r = Math.hypot(dx, dy) / (size / 2); if (r > 1) return null; const a = Math.atan2(dx, dy) / (2 * Math.PI) + 0.5 + r * turns; return [(((a % 1) + 1) % 1) * im.w, (1 - r) * im.h]; }, true);
/** Additive radial light flare at (fx, fy) (0–1 of the size) with a radius as a fraction of the diagonal. */
export function flare(im: Img, fx: number, fy: number, radius = 0.35, strength = 1, tint: RGBA = [255, 240, 200, 255]): Img {
  const cx = fx * im.w, cy = fy * im.h, R = radius * Math.hypot(im.w, im.h), ax = im.w / 2 - cx, ay = im.h / 2 - cy;
  const ghosts = [0.5, 1.1, 1.6].map((t, k) => [cx + ax * t * 2, cy + ay * t * 2, R * [0.08, 0.05, 0.12][k]]);
  return mapRGB(im, (r, g, b, o, i) => {
    const x = (i % im.w) + 0.5, y = Math.floor(i / im.w) + 0.5, d = Math.hypot(x - cx, y - cy) / R;
    let e = Math.exp(-d * d * 4) * 1.1 + Math.exp(-d * 30) * 0.8;
    for (const [gx, gy, gr] of ghosts) { const gd = Math.hypot(x - gx, y - gy) / gr; e += gd < 1 ? 0.12 * (1 - gd * gd) : 0; }
    e *= strength;
    o[0] = r + (255 - r) * Math.min(1, e * tint[0] / 255); o[1] = g + (255 - g) * Math.min(1, e * tint[1] / 255); o[2] = b + (255 - b) * Math.min(1, e * tint[2] / 255);
  });
}
