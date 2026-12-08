import type { Tool } from "./kit";
import { bool, ch, long, N, nf, rand, randInt, r2, S, T, txt } from "./devutil-lib";

// ================= Colour science =================
export type RGB = [number, number, number]; // 0–1 sRGB, gamma-encoded
const NAMED: Record<string, string> = Object.fromEntries(`aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32`.split(" ").reduce<[string, string][]>((a, x, i, arr) => (i % 2 ? a : [...a, [x, arr[i + 1]]]), []));
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const toLin = (c: RGB) => c.map(lin) as RGB, fromLin = (c: RGB) => c.map(gam) as RGB;
const hue = (h: number) => ((h % 360) + 360) % 360;
export const hsl2rgb = (h: number, s: number, l: number): RGB => { const f = (n: number) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };
export const rgb2hsl = ([r, g, b]: RGB): RGB => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue(h * 60), s, l];
};
const rgb2hsv = ([r, g, b]: RGB): RGB => { const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); return [rgb2hsl([r, g, b])[0], mx ? d / mx : 0, mx]; };
export const rgb2oklab = (c: RGB): RGB => {
  const [r, g, b] = toLin(c);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
export const oklab2rgb = ([L, a, b]: RGB): RGB => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return fromLin([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]);
};
export const rgb2oklch = (c: RGB): RGB => { const [L, a, b] = rgb2oklab(c), C = Math.hypot(a, b); return [L, C, C < 1e-4 ? 0 : hue((Math.atan2(b, a) * 180) / Math.PI)]; };
export const oklch2rgb = ([L, C, H]: RGB): RGB => oklab2rgb([L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)]);
const inGamut = (c: RGB) => c.every((x) => x >= -1e-4 && x <= 1 + 1e-4);
/** OKLCH → sRGB, lowering chroma until it fits (CSS Color 4 style gamut mapping, simplified). */
export const oklchFit = ([L, C, H]: RGB): RGB => { let lo = 0, hi = C, c = oklch2rgb([L, C, H]); if (inGamut(c)) return c.map(clamp01) as RGB; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(oklch2rgb([L, mid, H]))) lo = mid; else hi = mid; } return oklch2rgb([L, lo, H]).map(clamp01) as RGB; };
// CIE Lab as CSS defines it: D50 white, Bradford-adapted from sRGB's D65.
const mat = (m: number[], v: RGB): RGB => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const SRGB_XYZ = [0.41239079926595934, 0.357584339383878, 0.1804807884018343, 0.21263900587151027, 0.715168678767756, 0.07219231536073371, 0.01933081871559182, 0.11919477979462598, 0.9505321522496606];
const XYZ_SRGB = [3.2409699419045226, -1.537383177570094, -0.4986107602930034, -0.9692436362808796, 1.8759675015077202, 0.04155505740717559, 0.05563007969699366, -0.20397695888897652, 1.0569715142428786];
const D65_D50 = [1.0479298208405488, 0.022946793341019088, -0.05019222954313557, 0.029627815688159344, 0.990434484573249, -0.01707382502938514, -0.009243058152591178, 0.015055144896577895, 0.7518742899580008];
const D50_D65 = [0.9554734527042182, -0.023098536874261423, 0.0632593086610217, -0.028369706963208136, 1.0099954580058226, 0.021041398966943008, 0.012314001688319899, -0.020507696433477912, 1.3303659366080753];
const D50: RGB = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585], EPS = 216 / 24389, KAPPA = 24389 / 27;
const rgb2lab = (c: RGB): RGB => {
  const xyz = mat(D65_D50, mat(SRGB_XYZ, toLin(c))), [fx, fy, fz] = xyz.map((v, k) => { const t = v / D50[k]; return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116; });
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};
export const luminance = (c: RGB) => { const [r, g, b] = toLin(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: RGB, b: RGB) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const num = (s: string, scale = 1) => (s.endsWith("%") ? (parseFloat(s) / 100) * scale : parseFloat(s));
/** Any CSS colour: #rgb[a], #rrggbb[aa], rgb(), hsl(), hwb(), oklch(), oklab(), lab(), names. Returns [rgb, alpha]. */
export const parseColor = (input: string): [RGB, number] => {
  let s = input.trim().toLowerCase();
  if (NAMED[s]) s = "#" + NAMED[s];
  if (s === "transparent") return [[0, 0, 0], 0];
  let m = s.match(/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (m) { let h = m[1]; if (h.length <= 4) h = [...h].map((c) => c + c).join(""); const v = h.match(/../g)!.map((x) => parseInt(x, 16) / 255); return [[v[0], v[1], v[2]], v[3] ?? 1]; }
  m = s.match(/^(rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(\s*([^)]*)\)$/);
  if (!m) { const t = s.match(/^(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)$/); if (t) return [[+t[1] / 255, +t[2] / 255, +t[3] / 255], 1]; throw new Error(`Can't read the colour "${input}"`); }
  const p = m[2].split(/[\s,/]+/).filter(Boolean), a = p[3] !== undefined ? clamp01(num(p[3])) : 1, f = m[1];
  if (f.startsWith("rgb")) return [[0, 1, 2].map((i) => clamp01(num(p[i], 255) / 255)) as RGB, a];
  if (f.startsWith("hsl")) return [hsl2rgb(hue(parseFloat(p[0])), num(p[1]) / (p[1].endsWith("%") ? 1 : 100), num(p[2]) / (p[2].endsWith("%") ? 1 : 100)), a];
  if (f === "hwb") { const w = num(p[1]) / (p[1].endsWith("%") ? 1 : 100), bl = num(p[2]) / (p[2].endsWith("%") ? 1 : 100), base = hsl2rgb(hue(parseFloat(p[0])), 1, 0.5); return [base.map((x) => (w + bl >= 1 ? w / (w + bl) : x * (1 - w - bl) + w)) as RGB, a]; }
  if (f === "oklch") return [oklchFit([num(p[0]), num(p[1], 0.4), parseFloat(p[2])]), a];
  if (f === "oklab") return [oklab2rgb([num(p[0]), num(p[1], 0.4), num(p[2], 0.4)]).map(clamp01) as RGB, a];
  const L = num(p[0], 100); // lab()/lch() via XYZ D65
  const [la, lb] = f === "lab" ? [num(p[1], 125), num(p[2], 125)] : [num(p[1], 150) * Math.cos((parseFloat(p[2]) * Math.PI) / 180), num(p[1], 150) * Math.sin((parseFloat(p[2]) * Math.PI) / 180)];
  const fy = (L + 16) / 116, inv = (t: number) => (t ** 3 > EPS ? t ** 3 : (116 * t - 16) / KAPPA);
  const xyz = [fy + la / 500, fy, fy - lb / 200].map((t, k) => inv(t) * D50[k]) as RGB;
  return [fromLin(mat(XYZ_SRGB, mat(D50_D65, xyz))).map(clamp01) as RGB, a];
};
const h2 = (x: number) => Math.round(clamp01(x) * 255).toString(16).padStart(2, "0");
export const hex = (c: RGB, a = 1) => `#${c.map(h2).join("")}${a < 1 ? h2(a) : ""}`;
const pc = (x: number, d = 1) => `${r2(x * 100, d)}%`;
const fmt = (c: RGB, a = 1) => {
  const [h, s, l] = rgb2hsl(c), [hh, sv, v] = rgb2hsv(c), [L, C, H] = rgb2oklch(c), [lL, la, lb] = rgb2lab(c), k = 1 - Math.max(...c), A = a < 1 ? ` / ${r2(a, 3)}` : "";
  return {
    hex: hex(c, a), rgb: `rgb(${c.map((x) => Math.round(x * 255)).join(" ")}${A})`, hsl: `hsl(${r2(h, 1)} ${pc(s)} ${pc(l)}${A})`, hsv: `hsv(${r2(hh, 1)} ${pc(sv)} ${pc(v)})`,
    hwb: `hwb(${r2(h, 1)} ${pc(Math.min(...c))} ${pc(1 - Math.max(...c))}${A})`, oklch: `oklch(${pc(L, 2)} ${r2(C, 4)} ${r2(H, 2)}${A})`, lab: `lab(${r2(lL, 2)} ${r2(la, 2)} ${r2(lb, 2)}${A})`,
    cmyk: k === 1 ? "cmyk(0% 0% 0% 100%)" : `cmyk(${c.map((x) => pc((1 - x - k) / (1 - k), 0)).join(" ")} ${pc(k, 0)})`,
  };
};
const nearestName = (c: RGB) => { const lab = rgb2oklab(c); let best = "", d = Infinity; for (const [n, h] of Object.entries(NAMED)) { const o = rgb2oklab(parseColor(h)[0]), e = Math.hypot(lab[0] - o[0], lab[1] - o[1], lab[2] - o[2]); if (e < d) (d = e), (best = n); } return d < 1e-3 ? best : `${best} (closest)`; };
const wcag = (r: number) => ({ ratio: r2(r, 2), AA: r >= 4.5, AALarge: r >= 3, AAA: r >= 7, AAALarge: r >= 4.5, uiComponents: r >= 3 });
// Machado, Oliveira & Fernandes (2009), severity 1, applied in linear RGB.
const CVD: Record<string, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const simulate = (c: RGB, kind: string): RGB => {
  const l = toLin(c);
  if (kind === "achromatopsia") { const y = luminance(c); return fromLin([y, y, y]); }
  const m = CVD[kind]; return fromLin([0, 1, 2].map((i) => clamp01(m[i * 3] * l[0] + m[i * 3 + 1] * l[1] + m[i * 3 + 2] * l[2])) as RGB);
};
const colors = (s: unknown) => S(s).split(/[\n,;]+(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
const rot = (c: RGB, d: number) => { const [h, s, l] = rgb2hsl(c); return hsl2rgb(hue(h + d), s, l); };
const HARMONY: Record<string, number[]> = { complementary: [0, 180], analogous: [-30, 0, 30], triadic: [0, 120, 240], "split-complementary": [0, 150, 210], tetradic: [0, 60, 180, 240], square: [0, 90, 180, 270] };
const TW_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950], TW_L = [0.971, 0.936, 0.885, 0.808, 0.704, 0.637, 0.577, 0.505, 0.444, 0.396, 0.258], TW_C = [0.09, 0.2, 0.37, 0.62, 0.88, 1, 0.97, 0.86, 0.73, 0.6, 0.42];
const shades = (c: RGB) => {
  const [L, C, H] = rgb2oklch(c), k = TW_L.map((x) => x / TW_L[5]);
  return TW_STEPS.map((step, i) => [step, step === 500 ? c : oklchFit([Math.min(0.99, i < 5 ? TW_L[i] + (L - TW_L[5]) * (1 - TW_L[i]) / (1 - TW_L[5]) : L * k[i]), C * TW_C[i], H])] as const);
};
const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; // mulberry32

export const tools: Tool[] = [
  T("design.color", "Colour Converter", "design", "Any CSS colour to HEX, RGB, HSL, HSV, HWB, OKLCH, Lab and CMYK.", [txt("c", "#3366ff", { label: "Colour" })], (i) => { const [c, a] = parseColor(S(i.c)); return fmt(c, a); },
    [[{ c: "#3366ff" }, (o) => { const { oklch: _o, lab: _l, ...r } = o as Record<string, string>; return JSON.stringify(r) === JSON.stringify({ hex: "#3366ff", rgb: "rgb(51 102 255)", hsl: "hsl(225 100% 60%)", hsv: "hsv(225 80% 100%)", hwb: "hwb(225 20% 0%)", cmyk: "cmyk(80% 60% 0% 0%)" }); }],
      [{ c: "rebeccapurple" }, (o) => { const x = o as Record<string, string>, n = (s: string) => s.match(/-?[\d.]+/g)!.map(Number), near = (a: number[], b: number[]) => a.every((v, k) => Math.abs(v - b[k]) < 0.02); // CSS Color 4 reference values
        return x.hex === "#663399" && x.hsl === "hsl(270 50% 40%)" && x.hwb === "hwb(270 20% 40%)" && x.cmyk === "cmyk(33% 67% 0% 40%)" && near(n(x.oklch), [44.03, 0.1603, 303.37]) && near(n(x.lab), [32.39, 38.42, -47.69]); }],
      [{ c: "lab(54.29 80.82 69.91)" }, (o) => (o as { hex: string }).hex === "#ff0000"],
      [{ c: "oklch(62.8% 0.2577 29.23)" }, (o) => (o as { hex: string }).hex === "#ff0000"], [{ c: "hsl(120 100% 25% / 50%)" }, (o) => (o as { hex: string }).hex === "#00800080"], [{ c: "#000" }, (o) => (o as { cmyk: string }).cmyk === "cmyk(0% 0% 0% 100%)"]]),
  T("colour", "Colour", "design", "Everything about one colour: every format, nearest CSS name, luminance, contrast on black and white, tints, shades and complement.", [txt("colour", "#e4572e")],
    (i) => {
      const [c, a] = parseColor(S(i.colour)), lw = contrast(c, [1, 1, 1]), lb = contrast(c, [0, 0, 0]), [L, C, H] = rgb2oklch(c);
      return { ...fmt(c, a), name: nearestName(c), luminance: r2(luminance(c), 4), onWhite: r2(lw, 2), onBlack: r2(lb, 2), bestText: lw >= lb ? "#ffffff" : "#000000", complement: hex(rot(c, 180)),
        tints: [0.25, 0.5, 0.75].map((t) => hex(oklchFit([L + (1 - L) * t, C * (1 - t), H]))), shades: [0.25, 0.5, 0.75].map((t) => hex(oklchFit([L * (1 - t), C * (1 - t * 0.5), H]))) };
    },
    [[{ colour: "#ff6347" }, (o) => { const x = o as Record<string, unknown>; return x.name === "tomato" && x.bestText === "#000000" && x.complement === "#47e3ff" && x.onWhite === 2.95; }], [{ colour: "#123456" }, (o) => (o as { name: string }).name.endsWith("(closest)") && (o as { bestText: string }).bestText === "#ffffff"]]),
  T("design.contrast", "WCAG Contrast Checker", "design", "Contrast ratio of two colours and WCAG 2 AA/AAA pass/fail.", [txt("fg", "#767676", { label: "Text colour" }), txt("bg", "#ffffff", { label: "Background" })],
    (i) => { const [f, fa] = parseColor(S(i.fg)), [b] = parseColor(S(i.bg)); const blended = f.map((x, k) => x * fa + b[k] * (1 - fa)) as RGB; return wcag(contrast(blended, b)); },
    [[{ fg: "#767676", bg: "#ffffff" }, { ratio: 4.54, AA: true, AALarge: true, AAA: false, AAALarge: true, uiComponents: true }], [{ fg: "#000", bg: "#fff" }, { ratio: 21, AA: true, AALarge: true, AAA: true, AAALarge: true, uiComponents: true }],
      [{ fg: "#777777", bg: "white" }, { ratio: 4.48, AA: false, AALarge: true, AAA: false, AAALarge: false, uiComponents: true }]]),
  T("contrast", "Contrast", "design", "Check text/background pairs (one \"text, background\" per line) against WCAG, and suggest a passing text colour.", [long("pairs", "#888, #fff\nwhite, #3366ff")],
    (i) => S(i.pairs).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [fs, bs] = colors(l); if (!bs) throw new Error(`Write "text, background": ${l}`);
      const [f] = parseColor(fs), [b] = parseColor(bs), r = contrast(f, b), [L, C, H] = rgb2oklch(f);
      let fix = "";
      if (r < 4.5) { const dark = luminance(b) > 0.18; for (let k = 0; k <= 100; k++) { const t = oklchFit([dark ? L * (1 - k / 100) : L + (1 - L) * (k / 100), C, H]); if (contrast(t, b) >= 4.5) { fix = hex(t); break; } } }
      return `${fs} on ${bs}: ${r2(r, 2)}:1 ${r >= 7 ? "AAA" : r >= 4.5 ? "AA" : r >= 3 ? "AA large only" : "fail"}${fix ? ` → try ${fix}` : ""}`;
    }).join("\n"),
    [[{ pairs: "#888, #fff\nwhite, #3366ff\n#000, #fff" }, (o) => { const l = String(o).split("\n"); return l[0].startsWith("#888 on #fff: 3.54:1 AA large only → try #") && contrast(parseColor(l[0].split("try ")[1])[0], [1, 1, 1]) >= 4.5 && l[1] === "white on #3366ff: 4.68:1 AA" && l[2] === "#000 on #fff: 21:1 AAA"; }]]),
  T("colorblind", "Colorblind", "design", "How colours look with protanopia, deuteranopia, tritanopia and achromatopsia (Machado 2009).", [long("colours", "#e41a1c, #4daf4a, #377eb8")],
    (i) => colors(i.colours).map((s) => { const [c] = parseColor(s); return { colour: hex(c), protanopia: hex(simulate(c, "protanopia")), deuteranopia: hex(simulate(c, "deuteranopia")), tritanopia: hex(simulate(c, "tritanopia")), achromatopsia: hex(simulate(c, "achromatopsia")) }; }),
    [[{ colours: "#ff0000, #808080" }, [{ colour: "#ff0000", protanopia: "#6d5f00", deuteranopia: "#a39000", tritanopia: "#ff000f", achromatopsia: "#7f7f7f" }, { colour: "#808080", protanopia: "#808080", deuteranopia: "#808080", tritanopia: "#808080", achromatopsia: "#808080" }]]]),
  T("harmony", "Harmony", "design", "Colour harmonies of a base colour: complementary, analogous, triadic, split-complementary, tetradic, square.", [txt("colour", "#3366ff"), ch("scheme", ["all", ...Object.keys(HARMONY)])],
    (i) => { const [c] = parseColor(S(i.colour)), sc = S(i.scheme, "all"), pick = sc === "all" ? Object.keys(HARMONY) : [sc]; return Object.fromEntries(pick.map((k) => [k, HARMONY[k].map((d) => hex(rot(c, d)))])); },
    [[{ colour: "#ff0000", scheme: "all" }, { complementary: ["#ff0000", "#00ffff"], analogous: ["#ff0080", "#ff0000", "#ff8000"], triadic: ["#ff0000", "#00ff00", "#0000ff"], "split-complementary": ["#ff0000", "#00ff80", "#0080ff"], tetradic: ["#ff0000", "#ffff00", "#00ffff", "#0000ff"], square: ["#ff0000", "#80ff00", "#00ffff", "#8000ff"] }]]),
  T("palette-generator", "Palette Generator", "design", "A palette from a base colour (or at random): monochrome, analogous, complementary, triadic or pastel, evenly spaced in OKLCH.", [txt("base", "", { hint: "empty = random" }), ch("scheme", ["analogous", "monochrome", "complementary", "triadic", "pastel"]), nf("count", 5), nf("seed", 0, { hint: "0 = random" })],
    (i) => {
      const rnd = seeded(N(i.seed, 0) || randInt(2 ** 31)), n = Math.min(12, Math.max(2, N(i.count, 5))), sc = S(i.scheme, "analogous");
      const [L0, C0, H0] = S(i.base).trim() ? rgb2oklch(parseColor(S(i.base))[0]) : [0.55 + rnd() * 0.2, 0.1 + rnd() * 0.1, rnd() * 360];
      const out = Array.from({ length: n }, (_, k): RGB => {
        const t = n === 1 ? 0 : k / (n - 1);
        if (sc === "monochrome") return oklchFit([0.25 + 0.7 * t, C0 * (1 - 0.5 * Math.abs(t - 0.5)), H0]);
        if (sc === "complementary") return oklchFit([L0 + (t - 0.5) * 0.3, C0, H0 + (k % 2) * 180]);
        if (sc === "triadic") return oklchFit([L0 + (Math.floor(k / 3) % 2 ? 0.12 : 0), C0, H0 + (k % 3) * 120]);
        if (sc === "pastel") return oklchFit([0.88, 0.07, H0 + k * (360 / n)]);
        return oklchFit([L0 + (t - 0.5) * 0.2, C0, H0 + (t - 0.5) * 60]);
      }).map((c) => hex(c));
      return { palette: out, css: out.map((h, k) => `--color-${k + 1}: ${h};`).join("\n") };
    },
    [[{ base: "#3366ff", scheme: "monochrome", count: 5 }, (o) => { const p = (o as { palette: string[] }).palette; const L = p.map((h) => rgb2oklch(parseColor(h)[0])[0]); return p.length === 5 && L.every((x, k) => !k || x > L[k - 1]) && p.every((h) => Math.abs(rgb2oklch(parseColor(h)[0])[2] - 266.4) < 8); }],
      [{ scheme: "pastel", count: 4, seed: 7 }, (o) => (o as { palette: string[] }).palette.every((h) => rgb2oklch(parseColor(h)[0])[0] > 0.85) && (o as { css: string }).css.startsWith("--color-1: #")]]),
  T("tailwind-shades", "Tailwind Shades", "design", "A Tailwind-style 50–950 scale from one colour (your colour is 500), in hex and OKLCH, ready for @theme.", [txt("colour", "#3366ff"), txt("name", "brand")],
    (i) => { const [c] = parseColor(S(i.colour)), nm = S(i.name, "brand").trim() || "brand"; const sh = shades(c); return { shades: Object.fromEntries(sh.map(([s, x]) => [s, hex(x)])), theme: `@theme {\n${sh.map(([s, x]) => { const [L, C, H] = rgb2oklch(x); return `  --color-${nm}-${s}: oklch(${r2(L * 100, 1)}% ${r2(C, 3)} ${r2(H, 1)});`; }).join("\n")}\n}` }; },
    [[{ colour: "#3366ff", name: "brand" }, (o) => { const s = (o as { shades: Record<string, string> }).shades, L = Object.values(s).map((h) => rgb2oklch(parseColor(h)[0])[0]); return s["500"] === "#3366ff" && L.every((x, k) => !k || x < L[k - 1]) && Object.keys(s).length === 11 && (o as { theme: string }).theme.includes("--color-brand-950: oklch("); }],
      [{ colour: "#ffff00" }, (o) => Object.values((o as { shades: Record<string, string> }).shades).every((h) => /^#[0-9a-f]{6}$/.test(h))]]),
  T("random-color", "Random Color Generator", "design", "Random colours (any, or limited to pastel, vivid or dark) in several formats.", [nf("count", 5), ch("style", ["any", "pastel", "vivid", "dark"])],
    (i) => Array.from({ length: Math.min(100, Math.max(1, N(i.count, 5))) }, () => {
      const r = () => rand(1)[0] / 255, st = S(i.style, "any");
      const c: RGB = st === "pastel" ? oklchFit([0.85 + r() * 0.08, 0.05 + r() * 0.05, r() * 360]) : st === "vivid" ? oklchFit([0.6 + r() * 0.15, 0.25, r() * 360]) : st === "dark" ? oklchFit([0.2 + r() * 0.15, 0.05 + r() * 0.08, r() * 360]) : [r(), r(), r()];
      const f = fmt(c); return `${f.hex}  ${f.rgb}  ${f.hsl}`;
    }).join("\n"),
    [[{ count: 20, style: "pastel" }, (o) => String(o).split("\n").length === 20 && String(o).split("\n").every((l) => rgb2oklch(parseColor(l.slice(0, 7))[0])[0] > 0.8)], [{ count: 3 }, (o) => /^#[0-9a-f]{6}  rgb\(/.test(String(o))]]),
  T("gradient-generator", "Gradient Generator", "design", "CSS linear, radial or conic gradients from a list of colours, optionally interpolated in OKLCH.", [long("colours", "#ff6b6b, #feca57, #48dbfb"), ch("type", ["linear", "radial", "conic"]), nf("angle", 90), bool("oklch", false, { label: "Interpolate in OKLCH" })],
    (i) => {
      const cs = colors(i.colours).map((x) => hex(...parseColor(x))); if (cs.length < 2) throw new Error("Enter at least two colours");
      const stops = cs.map((c, k) => `${c} ${r2((k / (cs.length - 1)) * 100, 1)}%`).join(", "), sp = i.oklch ? " in oklch" : "", t = S(i.type, "linear");
      const g = t === "radial" ? `radial-gradient(circle${sp}, ${stops})` : t === "conic" ? `conic-gradient(from ${N(i.angle, 0)}deg${sp}, ${stops})` : `linear-gradient(${N(i.angle, 90)}deg${sp}, ${stops})`;
      return `background: ${cs[0]};\nbackground: ${g};`;
    },
    [[{ colours: "#ff6b6b, #feca57, #48dbfb", type: "linear", angle: 135 }, "background: #ff6b6b;\nbackground: linear-gradient(135deg, #ff6b6b 0%, #feca57 50%, #48dbfb 100%);"], [{ colours: "red\nblue", type: "conic", angle: 0, oklch: true }, "background: #ff0000;\nbackground: conic-gradient(from 0deg in oklch, #ff0000 0%, #0000ff 100%);"]]),
];
export { fmt as colorFormats, seeded };
