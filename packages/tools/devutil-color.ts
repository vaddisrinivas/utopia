import { UserError } from "@utopia/util/say";
import { clampRgb, colorsNamed, filterDeficiencyDeuter, filterDeficiencyProt, filterDeficiencyTrit, filterGrayscale, converter, differenceEuclidean, formatHex, formatHex8, inGamut, nearest, parse, toGamut, wcagContrast, wcagLuminance, type Color, type Rgb } from "culori";
import type { Tool } from "./kit";
import { bool, ch, long, N, nf, rand, randInt, r2, S, T, txt } from "./devutil-lib";

// ================= Colour science (culori) =================
export type RGB = [number, number, number]; // 0–1 sRGB, gamma-encoded
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const hue = (h: number) => ((h % 360) + 360) % 360;
const gamut = toGamut("rgb", "oklch", null, 0), toRgb = converter("rgb"), toHsl = converter("hsl"), toHsv = converter("hsv"), toOklab = converter("oklab"), toOklch = converter("oklch"), toLab = converter("lab");
const rgbOf = (c: Color | undefined): RGB => { const r = toRgb(c)!; return [r.r, r.g, r.b].map((x) => Math.round(x * 1e9) / 1e9) as RGB; }; // rounded: 0.49999999999999994 must still hex to 80
const obj = (c: RGB): Rgb => ({ mode: "rgb", r: c[0], g: c[1], b: c[2] });
export const hsl2rgb = (h: number, s: number, l: number): RGB => rgbOf({ mode: "hsl", h, s, l });
export const rgb2hsl = (c: RGB): RGB => { const x = toHsl(obj(c)); return [x.h ?? 0, x.s ?? 0, x.l]; };
const rgb2hsv = (c: RGB): RGB => { const x = toHsv(obj(c)); return [x.h ?? 0, x.s ?? 0, x.v]; };
const rgb2oklab = (c: RGB): RGB => { const x = toOklab(obj(c)); return [x.l, x.a, x.b]; };
export const rgb2oklch = (c: RGB): RGB => { const x = toOklch(obj(c)); return [x.l, x.c, x.c < 1e-4 ? 0 : hue(x.h ?? 0)]; };
const rgb2lab = (c: RGB): RGB => { const x = toLab(obj(c)); return [x.l, x.a, x.b]; };
/** OKLCH → sRGB, lowering chroma until it fits (CSS Color 4 gamut mapping). */
export const oklchFit = ([l, c, h]: RGB): RGB => rgbOf(clampRgb(gamut({ mode: "oklch", l, c, h })));
export const luminance = (c: RGB) => wcagLuminance(obj(c));
export const contrast = (a: RGB, b: RGB) => wcagContrast(obj(a), obj(b));

/** Any CSS colour: #rgb[a], #rrggbb[aa] (# optional), rgb(), hsl(), hwb(), oklch(), oklab(), lab(), lch(), names, "r g b". Returns [rgb, alpha]. */
export const parseColor = (input: string): [RGB, number] => {
  const s = input.trim().toLowerCase(), t = s.match(/^(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)$/);
  const c = parse(/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(s) ? "#" + s : t ? `rgb(${t[1]} ${t[2]} ${t[3]})` : s);
  if (!c) throw new UserError("{m}", { m: `Can't read the colour "${input}"` });
  return [rgbOf(clampRgb(c.mode === "oklch" && !inGamut("rgb")(c) ? gamut(c) : c)), c.alpha ?? 1];
};
export const hex = (c: RGB, a = 1) => (a < 1 ? formatHex8 : formatHex)({ ...obj(c), alpha: a });
const pc = (x: number, d = 1) => `${r2(x * 100, d)}%`;
const fmt = (c: RGB, a = 1) => {
  const [h, s, l] = rgb2hsl(c), [hh, sv, v] = rgb2hsv(c), [L, C, H] = rgb2oklch(c), [lL, la, lb] = rgb2lab(c), k = 1 - Math.max(...c), A = a < 1 ? ` / ${r2(a, 3)}` : "";
  return {
    hex: hex(c, a), rgb: `rgb(${c.map((x) => Math.round(x * 255)).join(" ")}${A})`, hsl: `hsl(${r2(h, 1)} ${pc(s)} ${pc(l)}${A})`, hsv: `hsv(${r2(hh, 1)} ${pc(sv)} ${pc(v)})`,
    hwb: `hwb(${r2(h, 1)} ${pc(Math.min(...c))} ${pc(1 - Math.max(...c))}${A})`, oklch: `oklch(${pc(L, 2)} ${r2(C, 4)} ${r2(H, 2)}${A})`, lab: `lab(${r2(lL, 2)} ${r2(la, 2)} ${r2(lb, 2)}${A})`,
    cmyk: k === 1 ? "cmyk(0% 0% 0% 100%)" : `cmyk(${c.map((x) => pc((1 - x - k) / (1 - k), 0)).join(" ")} ${pc(k, 0)})`,
  };
};
const nameHex = (n: string) => "#" + colorsNamed[n as keyof typeof colorsNamed].toString(16).padStart(6, "0"), dist = differenceEuclidean("oklab");
const near = nearest(Object.keys(colorsNamed), dist, nameHex);
const nearestName = (c: RGB) => { const n = near(obj(c), 1)[0]; return dist(obj(c), parse(nameHex(n))!) < 1e-3 ? n : `${n} (closest)`; };
const wcag = (r: number) => ({ ratio: r2(r, 2), AA: r >= 4.5, AALarge: r >= 3, AAA: r >= 7, AAALarge: r >= 4.5, uiComponents: r >= 3 });
const FILTER = { protanopia: filterDeficiencyProt(1), deuteranopia: filterDeficiencyDeuter(1), tritanopia: filterDeficiencyTrit(1), achromatopsia: filterGrayscale(1, "lrgb") };
const simulate = (c: RGB, kind: keyof typeof FILTER): RGB => rgbOf(clampRgb((FILTER[kind] as (c: Color) => Color)(obj(c))));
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
  T("colorblind", "Colorblind", "design", "How colours look with protanopia, deuteranopia, tritanopia and achromatopsia (culori filters).", [long("colours", "#e41a1c, #4daf4a, #377eb8")],
    (i) => colors(i.colours).map((s) => { const [c] = parseColor(s); return { colour: hex(c), protanopia: hex(simulate(c, "protanopia")), deuteranopia: hex(simulate(c, "deuteranopia")), tritanopia: hex(simulate(c, "tritanopia")), achromatopsia: hex(simulate(c, "achromatopsia")) }; }),
    [[{ colours: "#ff0000, #808080" }, [{ colour: "#ff0000", protanopia: "#271d00", deuteranopia: "#5e4700", tritanopia: "#ff0001", achromatopsia: "#7f7f7f" }, { colour: "#808080", protanopia: "#808080", deuteranopia: "#808080", tritanopia: "#808080", achromatopsia: "#808080" }]]]),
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
      const cs = colors(i.colours).map((x) => hex(...parseColor(x))); if (cs.length < 2) throw new UserError("Enter at least two colours");
      const stops = cs.map((c, k) => `${c} ${r2((k / (cs.length - 1)) * 100, 1)}%`).join(", "), sp = i.oklch ? " in oklch" : "", t = S(i.type, "linear");
      const g = t === "radial" ? `radial-gradient(circle${sp}, ${stops})` : t === "conic" ? `conic-gradient(from ${N(i.angle, 0)}deg${sp}, ${stops})` : `linear-gradient(${N(i.angle, 90)}deg${sp}, ${stops})`;
      return `background: ${cs[0]};\nbackground: ${g};`;
    },
    [[{ colours: "#ff6b6b, #feca57, #48dbfb", type: "linear", angle: 135 }, "background: #ff6b6b;\nbackground: linear-gradient(135deg, #ff6b6b 0%, #feca57 50%, #48dbfb 100%);"], [{ colours: "red\nblue", type: "conic", angle: 0, oklch: true }, "background: #ff0000;\nbackground: conic-gradient(from 0deg in oklch, #ff0000 0%, #0000ff 100%);"]]),
];
export { fmt as colorFormats, seeded };
