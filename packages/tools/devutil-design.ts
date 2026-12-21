// CSS generators and typography/print calculators.
import { UserError } from "@utopia/util/say";
import type { Tool } from "./kit";
import { hex, hsl2rgb, parseColor, rgb2hsl, seeded, type RGB } from "./devutil-color";
import { bool, ch, nf, N, r2, S, T, txt } from "./devutil-lib";

const px = (v: number) => (v ? `${r2(v, 3)}px` : "0");
const rgba = (c: string, a: number) => { const [[r, g, b]] = parseColor(c); return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${r2(a, 3)})`; };
/** Scale each sRGB channel by (1 + k), as neumorphism tools do. */
const shade = (c: string, k: number) => hex(parseColor(c)[0].map((v) => Math.min(1, Math.max(0, Math.round(v * 255 * (1 + k)) / 255))) as RGB);
const lighten = (c: string, d: number) => { const [h, s, l] = rgb2hsl(parseColor(c)[0]); return hex(hsl2rgb(h, s, Math.min(1, Math.max(0, l + d)))); };
const gcdN = (a: number, b: number): number => (b ? gcdN(b, a % b) : a);
const decimals = (x: number) => (String(x).split(".")[1] ?? "").length;
/** CSS 1–4 value shorthand. */
const box4 = ([a, b, c, d]: string[]) => (a === b && b === c && c === d ? a : a === c && b === d ? `${a} ${b}` : b === d ? `${a} ${b} ${c}` : `${a} ${b} ${c} ${d}`);

const RATIOS: [string, number][] = [["1:1", 1], ["5:4", 1.25], ["4:3", 4 / 3], ["3:2", 1.5], ["16:10", 1.6], ["16:9", 16 / 9], ["1.85:1", 1.85], ["2:1", 2], ["21:9", 21 / 9], ["2.39:1", 2.39], ["4:5", 0.8], ["3:4", 0.75], ["2:3", 2 / 3], ["9:16", 9 / 16]];
const SCALES: Record<string, number> = { "minor second": 1.067, "major second": 1.125, "minor third": 1.2, "major third": 1.25, "perfect fourth": 1.333, "augmented fourth": 1.414, "perfect fifth": 1.5, "golden ratio": 1.618 };
const PHI = (1 + Math.sqrt(5)) / 2;

// Typographic units, in inches (px depends on dpi; em/rem on the base size).
const IN: Record<string, number> = { pt: 1 / 72, pc: 1 / 6, mm: 1 / 25.4, cm: 1 / 2.54, in: 1, Q: 1 / 101.6, didot: 0.376065 / 25.4, cicero: (12 * 0.376065) / 25.4 };

// Paper sizes in mm (width × height, portrait).
const isoSeries = (p: string, w0: number, h0: number) => { const o: [string, number, number][] = []; let [w, h] = [w0, h0]; for (let n = 0; n <= 10; n++) { o.push([`${p}${n}`, w, h]); [w, h] = [Math.floor(h / 2), w]; } return o; };
const PAPER: [string, number, number][] = [
  ...isoSeries("A", 841, 1189), ...isoSeries("B", 1000, 1414), ...isoSeries("C", 917, 1297), ...isoSeries("JIS B", 1030, 1456),
  ...([["Letter", 8.5, 11], ["Legal", 8.5, 14], ["Tabloid", 11, 17], ["Ledger", 17, 11], ["Executive", 7.25, 10.5], ["Half Letter", 5.5, 8.5], ["Government Letter", 8, 10.5], ["ANSI A", 8.5, 11], ["ANSI B", 11, 17], ["ANSI C", 17, 22], ["ANSI D", 22, 34], ["ANSI E", 34, 44], ["Index card 3×5", 3, 5], ["Index card 4×6", 4, 6], ["Business card (US)", 3.5, 2]] as [string, number, number][]).map(([n, w, h]): [string, number, number] => [n, w * 25.4, h * 25.4]),
  ["Business card (EU)", 85, 55], ["DL envelope", 110, 220], ["Credit card (ID-1)", 85.6, 53.98],
];

const PAIRS: [string, string, string, string][] = [
  ["Playfair Display", "Source Sans 3", "classic editorial", "High-contrast serif headlines over a neutral sans."],
  ["Montserrat", "Merriweather", "modern editorial", "Geometric sans headings with a sturdy reading serif."],
  ["Inter", "Inter", "modern technical", "One superfamily: weights do the work. Safe for UI."],
  ["Space Grotesk", "IBM Plex Sans", "technical modern", "Quirky grotesk headings, engineered body text."],
  ["IBM Plex Mono", "IBM Plex Sans", "technical", "Mono headings for a code-flavoured product."],
  ["Lora", "Open Sans", "classic friendly", "Calligraphic serif with a very legible sans."],
  ["Oswald", "Lato", "bold modern", "Condensed, loud headings; warm, quiet body."],
  ["Poppins", "Nunito", "friendly modern", "Round geometric shapes, approachable tone."],
  ["Raleway", "Roboto", "modern elegant", "Thin elegant display over a workhorse sans."],
  ["Cormorant Garamond", "Proza Libre", "elegant classic", "Delicate display serif; use large sizes."],
  ["DM Serif Display", "DM Sans", "elegant modern", "Matched display serif and low-contrast sans."],
  ["Libre Baskerville", "Source Sans 3", "classic", "Bookish Baskerville with a clean companion."],
  ["Archivo Black", "Archivo", "bold", "Heavy headlines from the same family as the body."],
  ["Bebas Neue", "Source Sans 3", "bold", "All-caps poster headings; keep them short."],
  ["Fraunces", "Inter", "editorial friendly", "Soft, wonky serif with a neutral UI sans."],
  ["Josefin Sans", "Cardo", "elegant classic", "Vintage geometric caps over an old-style serif."],
  ["Work Sans", "Crimson Pro", "editorial", "Plain grotesk headings, literary serif body."],
  ["Rubik", "Karla", "friendly", "Rounded corners and a quirky grotesk."],
  ["Abril Fatface", "Lato", "bold editorial", "Fat Didone display for magazine-style titles."],
  ["Spectral", "Karla", "editorial", "Screen-first serif with a compact sans."],
  ["Manrope", "Manrope", "modern technical", "Single variable family; tidy dashboards."],
  ["JetBrains Mono", "Inter", "technical", "Developer-tool look: mono titles, sans body."],
  ["Quicksand", "Mulish", "friendly", "Soft rounded display, gentle body text."],
  ["EB Garamond", "Lato", "classic elegant", "Renaissance serif titles, friendly sans body."],
];
const gfUrl = (fams: string[]) => "https://fonts.googleapis.com/css2?" + [...new Set(fams)].map((f) => `family=${f.replace(/ /g, "+")}:wght@400;700`).join("&") + "&display=swap";

export const tools: Tool[] = [
  T("aspect-ratio", "Aspect Ratio", "design", "Reduce a size to its ratio, find the nearest standard ratio, and scale to a new width or height.",
    [nf("width", 1920), nf("height", 1080), nf("newWidth", undefined, { hint: "optional" }), nf("newHeight", undefined, { hint: "optional" })],
    (i) => {
      const w = N(i.width, 1920), h = N(i.height, 1080);
      if (w <= 0 || h <= 0) throw new UserError("Width and height must be positive");
      const k = 10 ** Math.max(decimals(w), decimals(h)), W = Math.round(w * k), H = Math.round(h * k), g = gcdN(W, H), r = w / h;
      const nearest = RATIOS.reduce((a, b) => (Math.abs(Math.log(b[1] / r)) < Math.abs(Math.log(a[1] / r)) ? b : a))[0];
      const nw = N(i.newWidth, NaN), nh = N(i.newHeight, NaN);
      return { ratio: `${W / g}:${H / g}`, decimal: r2(r, 4), nearest, ...(nw > 0 ? { width: nw, height: r2(nw / r, 2) } : nh > 0 ? { width: r2(nh * r, 2), height: nh } : {}) };
    },
    [[{ width: 1920, height: 1080, newWidth: 1280 }, { ratio: "16:9", decimal: 1.7778, nearest: "16:9", width: 1280, height: 720 }],
      [{ width: 1366, height: 768, newHeight: 1080 }, { ratio: "683:384", decimal: 1.7786, nearest: "16:9", width: 1920.94, height: 1080 }],
      [{ width: 8.5, height: 11 }, { ratio: "17:22", decimal: 0.7727, nearest: "3:4" }]]),

  T("border-radius", "Border Radius", "design", "CSS border-radius from four corners (optionally elliptical), in the shortest shorthand.",
    [nf("topLeft", 8), nf("topRight", 8), nf("bottomRight", 8), nf("bottomLeft", 8), ch("unit", ["px", "%", "rem", "em"]), txt("vertical", "", { hint: "optional 4 vertical radii for elliptical corners, e.g. 20 20 40 40" })],
    (i) => {
      const u = S(i.unit, "px"), f = (v: number) => (v ? `${r2(v, 3)}${u}` : "0");
      const hz = box4([i.topLeft, i.topRight, i.bottomRight, i.bottomLeft].map((v) => f(N(v)))), vs = S(i.vertical).trim();
      const vt = vs ? vs.split(/[\s,]+/).map(Number) : [];
      if (vs && (vt.length !== 4 || vt.some((x) => !Number.isFinite(x)))) throw new UserError("Vertical radii: give four numbers");
      return `border-radius: ${hz}${vt.length ? ` / ${box4(vt.map(f))}` : ""};`;
    },
    [[{ topLeft: 8, topRight: 8, bottomRight: 8, bottomLeft: 8 }, "border-radius: 8px;"],
      [{ topLeft: 10, topRight: 20, bottomRight: 10, bottomLeft: 20 }, "border-radius: 10px 20px;"],
      [{ topLeft: 0, topRight: 8, bottomRight: 12, bottomLeft: 8, unit: "%" }, "border-radius: 0 8% 12%;"],
      [{ topLeft: 50, topRight: 50, bottomRight: 50, bottomLeft: 50, unit: "%", vertical: "60 60 40 40" }, "border-radius: 50% / 60% 60% 40% 40%;"]]),

  T("css-blob-generator", "CSS Blob Generator", "design", "Organic blob shapes: an SVG path and a CSS border-radius blob, reproducible from a seed.",
    [nf("seed", 1), nf("points", 6, { hint: "3–12" }), nf("randomness", 0.4, { hint: "0–1" }), nf("size", 400), txt("color", "#6366f1")],
    (i) => {
      const rnd = seeded(N(i.seed, 1)), n = Math.min(12, Math.max(3, Math.round(N(i.points, 6)))), k = Math.min(1, Math.max(0, N(i.randomness, 0.4))), s = Math.max(10, N(i.size, 400)), c = s / 2;
      const pts = Array.from({ length: n }, (_, j) => { const a = (2 * Math.PI * j) / n, r = (c * 0.9) * (1 - k * rnd() * 0.6); return [c + r * Math.cos(a), c + r * Math.sin(a)]; });
      // Closed Catmull-Rom spline through the points, as cubic Béziers.
      const P = (j: number) => pts[(j + n) % n], f = (v: number) => r2(v, 1);
      let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
      for (let j = 0; j < n; j++) {
        const [p0, p1, p2, p3] = [P(j - 1), P(j), P(j + 1), P(j + 2)];
        d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
      }
      const q = () => Math.round(30 + rnd() * 40), [a, b, e, g] = [q(), q(), q(), q()];
      const color = hex(parseColor(S(i.color, "#6366f1"))[0]);
      return {
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}"><path fill="${color}" d="${d}Z"/></svg>`,
        css: `border-radius: ${a}% ${100 - a}% ${b}% ${100 - b}% / ${e}% ${g}% ${100 - g}% ${100 - e}%;\nbackground: ${color};\nwidth: ${s}px;\nheight: ${s}px;`,
      };
    },
    [[{ seed: 7, points: 5 }, (o) => { const x = o as { svg: string; css: string }; return (x.svg.match(/C/g) ?? []).length === 5 && /Z"\/><\/svg>$/.test(x.svg) && /^border-radius: (\d+)% (\d+)% (\d+)% (\d+)% \/ (\d+)% (\d+)% (\d+)% (\d+)%;/.test(x.css); }],
      [{ seed: 7, points: 5 }, (o) => JSON.stringify(o) === JSON.stringify(tools.find((t) => t.id === "css-blob-generator")!.run({ seed: 7, points: 5 }))],
      [{ seed: 3, randomness: 0, points: 4, size: 100 }, (o) => (o as { svg: string }).svg.includes('d="M95,50C95,') && (o as { css: string }).css.endsWith("width: 100px;\nheight: 100px;")]]),

  T("css-button-generator", "CSS Button Generator", "design", "A styled button: CSS with hover state plus the HTML to use it.",
    [txt("text", "Click me"), txt("background", "#6366f1"), txt("color", "#ffffff"), nf("radius", 8), nf("paddingX", 20), nf("paddingY", 10), nf("fontSize", 16), nf("borderWidth", 0), txt("borderColor", "#000000"), bool("shadow", true), ch("hover", ["darken", "lighten", "lift", "none"])],
    (i) => {
      const bg = hex(parseColor(S(i.background, "#6366f1"))[0]), fg = hex(parseColor(S(i.color, "#ffffff"))[0]), bw = N(i.borderWidth), hv = S(i.hover, "darken");
      const css = [".button {", "  display: inline-block;", `  padding: ${px(N(i.paddingY, 10))} ${px(N(i.paddingX, 20))};`, `  font-size: ${px(N(i.fontSize, 16))};`, "  font-weight: 600;", "  line-height: 1.2;",
        `  color: ${fg};`, `  background: ${bg};`, `  border: ${bw ? `${px(bw)} solid ${hex(parseColor(S(i.borderColor, "#000000"))[0])}` : "none"};`, `  border-radius: ${px(N(i.radius, 8))};`,
        ...(i.shadow !== false ? ["  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);"] : []), "  cursor: pointer;", "  transition: background 0.15s, transform 0.15s, box-shadow 0.15s;", "}"];
      if (hv === "darken" || hv === "lighten") css.push(`.button:hover { background: ${lighten(bg, hv === "darken" ? -0.1 : 0.1)}; }`);
      if (hv === "lift") css.push(".button:hover { transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25); }");
      const esc = S(i.text, "Click me").replace(/&/g, "&amp;").replace(/</g, "&lt;");
      return { css: css.join("\n"), html: `<button class="button" type="button">${esc}</button>` };
    },
    [[{}, { css: ".button {\n  display: inline-block;\n  padding: 10px 20px;\n  font-size: 16px;\n  font-weight: 600;\n  line-height: 1.2;\n  color: #ffffff;\n  background: #6366f1;\n  border: none;\n  border-radius: 8px;\n  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);\n  cursor: pointer;\n  transition: background 0.15s, transform 0.15s, box-shadow 0.15s;\n}\n.button:hover { background: #3438ed; }", html: '<button class="button" type="button">Click me</button>' }],
      [{ text: "Save & <go>", hover: ["lighten"], borderWidth: 2, shadow: false }, (o) => { const x = o as { css: string; html: string }; return x.html === '<button class="button" type="button">Save &amp; &lt;go></button>' && x.css.includes("border: 2px solid #000000;") && x.css.includes("background: #9294f5;") && !x.css.includes("box-shadow: 0 1px"); }]]),

  T("css-noise-generator", "CSS Noise Texture", "design", "Grain/noise texture as an inline SVG data URI for CSS backgrounds.",
    [ch("type", ["fractalNoise", "turbulence"]), nf("frequency", 0.65), nf("octaves", 3), nf("opacity", 0.25), nf("size", 200), nf("seed", 0)],
    (i) => {
      const s = Math.max(1, N(i.size, 200));
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${s}' height='${s}'><filter id='n'><feTurbulence type='${S(i.type, "fractalNoise")}' baseFrequency='${N(i.frequency, 0.65)}' numOctaves='${Math.max(1, Math.round(N(i.octaves, 3)))}' seed='${N(i.seed)}' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(#n)' opacity='${N(i.opacity, 0.25)}'/></svg>`;
      return { css: `background-image: url("data:image/svg+xml,${svg.replace(/[%#<>"]/g, (c) => encodeURIComponent(c))}");`, svg: svg.replace(/'/g, '"') };
    },
    [[{ size: 100, octaves: 2 }, { css: `background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='100'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='2' seed='0' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.25'/%3E%3C/svg%3E");`, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="2" seed="0" stitchTiles="stitch"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity="0.25"/></svg>` }]]),

  T("css-shadow", "Box Shadow", "design", "CSS box-shadow, single or as smooth stacked layers.",
    [nf("x", 0), nf("y", 4), nf("blur", 12), nf("spread", 0), txt("color", "#000000"), nf("opacity", 0.15), bool("inset"), nf("layers", 1, { hint: "1 = single; more = smoother, softer shadow" })],
    (i) => {
      const n = Math.min(10, Math.max(1, Math.round(N(i.layers, 1)))), x = N(i.x), y = N(i.y, 4), b = N(i.blur, 12), sp = N(i.spread), a = N(i.opacity, 0.15);
      const layer = (f: number, al: number) => `${i.inset ? "inset " : ""}${px(x * f)} ${px(y * f)} ${px(b * f)}${sp ? ` ${px(sp * f)}` : ""} ${rgba(S(i.color, "#000"), al)}`;
      // Layers double in size up to the full shadow; each carries an equal share of the opacity.
      const ls = Array.from({ length: n }, (_, k) => layer(2 ** (k + 1 - n), n === 1 ? a : a / n * 1.5));
      return `box-shadow: ${ls.join(",\n  ")};`;
    },
    [[{}, "box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);"],
      [{ x: 2, y: 8, blur: 16, spread: -2, color: "#1e293b", opacity: 0.4, inset: true }, "box-shadow: inset 2px 8px 16px -2px rgba(30, 41, 59, 0.4);"],
      [{ y: 16, blur: 32, layers: 3, opacity: 0.2 }, "box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1),\n  0 8px 16px rgba(0, 0, 0, 0.1),\n  0 16px 32px rgba(0, 0, 0, 0.1);"]]),

  T("glassmorphism-generator", "Glassmorphism", "design", "Frosted-glass panel CSS: translucent fill, backdrop blur, hairline border.",
    [txt("color", "#ffffff"), nf("transparency", 0.25, { hint: "0–1 fill opacity" }), nf("blur", 10), nf("saturation", 180, { hint: "%" }), nf("radius", 16), bool("border", true), nf("borderOpacity", 0.3)],
    (i) => {
      const c = S(i.color, "#ffffff"), f = `blur(${px(N(i.blur, 10))}) saturate(${N(i.saturation, 180)}%)`;
      return [`background: ${rgba(c, N(i.transparency, 0.25))};`, `backdrop-filter: ${f};`, `-webkit-backdrop-filter: ${f};`, `border-radius: ${px(N(i.radius, 16))};`,
        ...(i.border !== false ? [`border: 1px solid ${rgba(c, N(i.borderOpacity, 0.3))};`] : []), "box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);"].join("\n");
    },
    [[{}, "background: rgba(255, 255, 255, 0.25);\nbackdrop-filter: blur(10px) saturate(180%);\n-webkit-backdrop-filter: blur(10px) saturate(180%);\nborder-radius: 16px;\nborder: 1px solid rgba(255, 255, 255, 0.3);\nbox-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);"],
      [{ color: "#0f172a", transparency: 0.6, blur: 4, border: false }, "background: rgba(15, 23, 42, 0.6);\nbackdrop-filter: blur(4px) saturate(180%);\n-webkit-backdrop-filter: blur(4px) saturate(180%);\nborder-radius: 16px;\nbox-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);"]]),

  T("neo-brutalism-generator", "Neo-Brutalism", "design", "Flat, loud neo-brutalist card/button CSS: thick border and hard offset shadow, with press effect.",
    [txt("background", "#fde047"), txt("ink", "#000000"), nf("border", 3), nf("shadow", 6), nf("radius", 0), bool("press", true)],
    (i) => {
      const ink = hex(parseColor(S(i.ink, "#000"))[0]), s = N(i.shadow, 6), hard = (d: number) => (d ? `${px(d)} ${px(d)} 0 ${ink}` : "none");
      const css = [".brutal {", `  background: ${hex(parseColor(S(i.background, "#fde047"))[0])};`, `  border: ${px(N(i.border, 3))} solid ${ink};`, `  border-radius: ${px(N(i.radius))};`, `  box-shadow: ${hard(s)};`, "  transition: transform 0.1s, box-shadow 0.1s;", "}"];
      if (i.press !== false) css.push(`.brutal:hover { transform: translate(${px(s / 2)}, ${px(s / 2)}); box-shadow: ${hard(s / 2)}; }`, `.brutal:active { transform: translate(${px(s)}, ${px(s)}); box-shadow: none; }`);
      return css.join("\n");
    },
    [[{}, ".brutal {\n  background: #fde047;\n  border: 3px solid #000000;\n  border-radius: 0;\n  box-shadow: 6px 6px 0 #000000;\n  transition: transform 0.1s, box-shadow 0.1s;\n}\n.brutal:hover { transform: translate(3px, 3px); box-shadow: 3px 3px 0 #000000; }\n.brutal:active { transform: translate(6px, 6px); box-shadow: none; }"],
      [{ background: "pink", radius: 12, press: false, shadow: 4 }, ".brutal {\n  background: #ffc0cb;\n  border: 3px solid #000000;\n  border-radius: 12px;\n  box-shadow: 4px 4px 0 #000000;\n  transition: transform 0.1s, box-shadow 0.1s;\n}"]]),

  T("neumorphism-generator", "Neumorphism", "design", "Soft-UI (neumorphic) CSS: paired light and dark shadows from one base colour.",
    [txt("color", "#e0e0e0"), nf("radius", 50), nf("distance", 20), nf("intensity", 0.15, { hint: "0.01–0.6" }), nf("blur", 60), ch("shape", ["flat", "concave", "convex", "pressed"]), ch("light", ["top-left", "top-right", "bottom-right", "bottom-left"])],
    (i) => {
      const c = hex(parseColor(S(i.color, "#e0e0e0"))[0]), k = N(i.intensity, 0.15), d = N(i.distance, 20), b = N(i.blur, 60), shape = S(i.shape, "flat"), light = S(i.light, "top-left");
      const [sx, sy] = { "top-left": [1, 1], "top-right": [-1, 1], "bottom-right": [-1, -1], "bottom-left": [1, -1] }[light] ?? [1, 1];
      const ang = { "top-left": 145, "top-right": 225, "bottom-right": 315, "bottom-left": 45 }[light] ?? 145, ins = shape === "pressed" ? "inset " : "";
      const bg = shape === "concave" ? `linear-gradient(${ang}deg, ${shade(c, -0.1)}, ${shade(c, 0.07)})` : shape === "convex" ? `linear-gradient(${ang}deg, ${shade(c, 0.07)}, ${shade(c, -0.1)})` : c;
      return `border-radius: ${px(N(i.radius, 50))};\nbackground: ${bg};\nbox-shadow: ${ins}${px(sx * d)} ${px(sy * d)} ${px(b)} ${shade(c, -k)},\n  ${ins}${px(-sx * d)} ${px(-sy * d)} ${px(b)} ${shade(c, k)};`;
    },
    [[{}, "border-radius: 50px;\nbackground: #e0e0e0;\nbox-shadow: 20px 20px 60px #bebebe,\n  -20px -20px 60px #ffffff;"],
      [{ shape: ["concave"] }, "border-radius: 50px;\nbackground: linear-gradient(145deg, #cacaca, #f0f0f0);\nbox-shadow: 20px 20px 60px #bebebe,\n  -20px -20px 60px #ffffff;"],
      [{ color: "#55b9f3", shape: ["pressed"], light: ["bottom-right"], distance: 5, blur: 10, radius: 0 }, "border-radius: 0;\nbackground: #55b9f3;\nbox-shadow: inset -5px -5px 10px #489dcf,\n  inset 5px 5px 10px #62d5ff;"]]),

  T("text-shadow-generator", "Text Shadow", "design", "CSS text-shadow: custom, outline, glow, neon or 3D extrusion.",
    [ch("style", ["custom", "outline", "glow", "neon", "3d"]), nf("x", 2), nf("y", 2), nf("blur", 4), txt("color", "#000000"), nf("opacity", 0.5), nf("size", 1, { hint: "outline width / 3D depth / glow radius" })],
    (i) => {
      const st = S(i.style, "custom"), c = hex(parseColor(S(i.color, "#000"))[0]), n = Math.max(1, Math.round(N(i.size, 1)));
      const v = st === "outline" ? [[-n, -n], [n, -n], [-n, n], [n, n]].map(([a, b]) => `${px(a)} ${px(b)} 0 ${c}`)
        : st === "glow" ? [1, 2, 4].map((m) => `0 0 ${px(N(i.blur, 4) * m)} ${c}`)
          : st === "neon" ? ["0 0 5px #ffffff", "0 0 10px #ffffff", `0 0 20px ${c}`, `0 0 40px ${c}`, `0 0 80px ${c}`]
            : st === "3d" ? Array.from({ length: n }, (_, k) => `${px(k + 1)} ${px(k + 1)} 0 ${c}`)
              : [`${px(N(i.x, 2))} ${px(N(i.y, 2))} ${px(N(i.blur, 4))} ${rgba(c, N(i.opacity, 0.5))}`];
      return `text-shadow: ${v.join(", ")};`;
    },
    [[{}, "text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.5);"],
      [{ style: ["outline"], color: "white", size: 2 }, "text-shadow: -2px -2px 0 #ffffff, 2px -2px 0 #ffffff, -2px 2px 0 #ffffff, 2px 2px 0 #ffffff;"],
      [{ style: ["3d"], color: "#999", size: 3 }, "text-shadow: 1px 1px 0 #999999, 2px 2px 0 #999999, 3px 3px 0 #999999;"],
      [{ style: ["neon"], color: "#ff00de" }, "text-shadow: 0 0 5px #ffffff, 0 0 10px #ffffff, 0 0 20px #ff00de, 0 0 40px #ff00de, 0 0 80px #ff00de;"]]),

  T("spacing-calculator", "Spacing Scale", "design", "A spacing scale (linear, Fibonacci or geometric) in px and rem, with CSS variables.",
    [nf("base", 8), ch("scale", ["linear", "fibonacci", "geometric"]), nf("steps", 8), nf("ratio", 1.5, { hint: "geometric only" }), nf("root", 16)],
    (i) => {
      const base = N(i.base, 8), n = Math.min(40, Math.max(1, Math.round(N(i.steps, 8)))), root = N(i.root, 16) || 16, sc = S(i.scale, "linear"), q = N(i.ratio, 1.5);
      const fib = [1, 2]; while (fib.length < n) fib.push(fib[fib.length - 1] + fib[fib.length - 2]);
      const vals = Array.from({ length: n + 1 }, (_, k) => (k === 0 ? 0 : r2(sc === "fibonacci" ? base * fib[k - 1] : sc === "geometric" ? base * q ** (k - 1) : base * k, 2)));
      return { steps: vals.map((v, k) => ({ step: k, px: v, rem: r2(v / root, 4) })), css: `:root {\n${vals.map((v, k) => `  --space-${k}: ${r2(v / root, 4)}rem;`).join("\n")}\n}` };
    },
    [[{ base: 8, steps: 3 }, { steps: [{ step: 0, px: 0, rem: 0 }, { step: 1, px: 8, rem: 0.5 }, { step: 2, px: 16, rem: 1 }, { step: 3, px: 24, rem: 1.5 }], css: ":root {\n  --space-0: 0rem;\n  --space-1: 0.5rem;\n  --space-2: 1rem;\n  --space-3: 1.5rem;\n}" }],
      [{ base: 4, steps: 5, scale: ["fibonacci"] }, (o) => JSON.stringify((o as { steps: { px: number }[] }).steps.map((s) => s.px)) === "[0,4,8,12,20,32]"],
      [{ base: 4, steps: 4, scale: ["geometric"], ratio: 2 }, (o) => JSON.stringify((o as { steps: { px: number }[] }).steps.map((s) => s.px)) === "[0,4,8,16,32]"]]),

  T("type-scale", "Type Scale", "design", "Modular type scale from a base size and musical ratio, as px, rem and CSS variables.",
    [nf("base", 16), ch("ratio", Object.keys(SCALES), "major third"), nf("custom", undefined, { hint: "custom ratio (overrides)" }), nf("up", 5), nf("down", 2), nf("root", 16)],
    (i) => {
      const base = N(i.base, 16), q = N(i.custom, 0) > 1 ? N(i.custom) : SCALES[S(i.ratio, "major third")] ?? 1.25, root = N(i.root, 16) || 16;
      const ks = Array.from({ length: Math.round(N(i.down, 2)) + Math.round(N(i.up, 5)) + 1 }, (_, j) => j - Math.round(N(i.down, 2)));
      const steps = ks.map((k) => { const v = base * q ** k; return { step: k, px: r2(v, 2), rem: r2(v / root, 4) }; });
      return { ratio: q, steps, css: `:root {\n${steps.map((s) => `  --step-${s.step}: ${s.rem}rem;`).join("\n")}\n}` };
    },
    [[{ base: 16, up: 3, down: 1 }, { ratio: 1.25, steps: [{ step: -1, px: 12.8, rem: 0.8 }, { step: 0, px: 16, rem: 1 }, { step: 1, px: 20, rem: 1.25 }, { step: 2, px: 25, rem: 1.5625 }, { step: 3, px: 31.25, rem: 1.9531 }], css: ":root {\n  --step--1: 0.8rem;\n  --step-0: 1rem;\n  --step-1: 1.25rem;\n  --step-2: 1.5625rem;\n  --step-3: 1.9531rem;\n}" }],
      [{ base: 18, ratio: ["golden ratio"], up: 2, down: 0 }, (o) => JSON.stringify((o as { steps: { px: number }[] }).steps.map((s) => s.px)) === "[18,29.12,47.12]"]]),

  T("responsive-font-calculator", "Fluid Font Size (clamp)", "design", "CSS clamp() that scales a font size linearly between two viewport widths.",
    [nf("minSize", 16), nf("maxSize", 24), nf("minViewport", 320), nf("maxViewport", 1280), nf("root", 16)],
    (i) => {
      const [a, b, va, vb, root] = [N(i.minSize, 16), N(i.maxSize, 24), N(i.minViewport, 320), N(i.maxViewport, 1280), N(i.root, 16) || 16];
      if (vb <= va) throw new UserError("maxViewport must be larger than minViewport");
      const rem = (v: number) => `${r2(v / root, 4)}rem`;
      if (a === b) return `font-size: ${rem(a)};`;
      const slope = (b - a) / (vb - va), icpt = a - slope * va, mid = `${rem(icpt)} ${slope < 0 ? "-" : "+"} ${r2(Math.abs(slope) * 100, 4)}vw`;
      return `font-size: clamp(${rem(Math.min(a, b))}, ${mid}, ${rem(Math.max(a, b))});`;
    },
    [[{}, "font-size: clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem);"],
      [{ minSize: 40, maxSize: 28, minViewport: 375, maxViewport: 1440 }, "font-size: clamp(1.75rem, 2.7641rem - 1.1268vw, 2.5rem);"],
      [{ minSize: 18, maxSize: 18 }, "font-size: 1.125rem;"]]),

  T("line-height", "Line Height (Golden Ratio)", "design", "Line height for a font size and line width using golden-ratio typography, plus the ideal width.",
    [nf("fontSize", 16), nf("width", 600, { hint: "text column width in px" })],
    (i) => {
      const f = N(i.fontSize, 16), w = N(i.width, 600), opt = (f * PHI) ** 2;
      const lh = f * (PHI - (1 / (2 * PHI)) * (1 - w / opt));
      return { lineHeightPx: r2(lh, 2), lineHeight: r2(lh / f, 3), optimalWidthPx: Math.round(opt), charsPerLine: Math.round(w / (f * 0.5)) };
    },
    [[{ fontSize: 16, width: 600 }, { lineHeightPx: 25.37, lineHeight: 1.586, optimalWidthPx: 670, charsPerLine: 75 }],
      [{ fontSize: 18, width: 900 }, { lineHeightPx: 29.46, lineHeight: 1.637, optimalWidthPx: 848, charsPerLine: 100 }]]),

  T("px2rem", "PX ↔ REM", "design", "Convert px values to rem (or rem/em back to px) for a root font size.",
    [txt("values", "12, 16, 24, 1.5rem"), nf("root", 16)],
    (i) => {
      const root = N(i.root, 16) || 16;
      return S(i.values).split(/[\s,;]+/).filter(Boolean).map((v) => {
        const m = /^(-?[\d.]+)(px|rem|em)?$/i.exec(v);
        if (!m || !Number.isFinite(+m[1])) throw new UserError("Not a size: {a0}", { a0: v });
        const x = +m[1];
        return (m[2] ?? "px").toLowerCase() === "px" ? `${x}px = ${r2(x / root, 4)}rem` : `${x}${m[2].toLowerCase()} = ${r2(x * root, 3)}px`;
      }).join("\n");
    },
    [[{ values: "12, 16, 24, 1.5rem" }, "12px = 0.75rem\n16px = 1rem\n24px = 1.5rem\n1.5rem = 24px"],
      [{ values: "10px 2em", root: 10 }, "10px = 1rem\n2em = 20px"]]),

  T("dpi-calculator", "PPI / DPI Calculator", "design", "Screen pixel density from resolution and diagonal, and print size at a given DPI.",
    [nf("width", 1920), nf("height", 1080), nf("diagonal", 24, { hint: "inches (for PPI)" }), nf("dpi", 300, { hint: "print resolution" })],
    (i) => {
      const w = N(i.width, 1920), h = N(i.height, 1080), dg = N(i.diagonal, 24), dpi = N(i.dpi, 300) || 300, ppi = dg > 0 ? Math.hypot(w, h) / dg : 0;
      return {
        ...(ppi ? { ppi: r2(ppi, 2), dotPitchMm: r2(25.4 / ppi, 4), screenInches: `${r2(w / ppi, 2)} × ${r2(h / ppi, 2)}` } : {}),
        megapixels: r2((w * h) / 1e6, 2), printInches: `${r2(w / dpi, 2)} × ${r2(h / dpi, 2)}`, printCm: `${r2((w / dpi) * 2.54, 2)} × ${r2((h / dpi) * 2.54, 2)}`,
      };
    },
    [[{}, { ppi: 91.79, dotPitchMm: 0.2767, screenInches: "20.92 × 11.77", megapixels: 2.07, printInches: "6.4 × 3.6", printCm: "16.26 × 9.14" }],
      [{ width: 2480, height: 3508, diagonal: 0, dpi: 300 }, { megapixels: 8.7, printInches: "8.27 × 11.69", printCm: "21 × 29.7" }]]),

  T("paper", "Paper Sizes", "design", "Dimensions of ISO A/B/C, JIS B, US and other paper sizes in mm, cm, inches, points or pixels.",
    [txt("size", "A4", { hint: "A4, B5, C6, JIS B5, Letter, ANSI C… or 'all'" }), ch("unit", ["mm", "cm", "in", "pt", "px"]), nf("dpi", 300, { hint: "for px" }), ch("orientation", ["portrait", "landscape"])],
    (i) => {
      const u = S(i.unit, "mm"), dpi = N(i.dpi, 300) || 300, land = S(i.orientation) === "landscape", q = S(i.size, "A4").trim().toLowerCase();
      const cv = (mm: number) => (u === "mm" ? r2(mm, 1) : u === "cm" ? r2(mm / 10, 2) : u === "in" ? r2(mm / 25.4, 2) : u === "pt" ? r2((mm / 25.4) * 72, 2) : Math.round((mm / 25.4) * dpi));
      const row = ([n, w, h]: [string, number, number]) => { const [a, b] = land === w < h ? [h, w] : [w, h]; return { size: n, width: cv(a), height: cv(b), unit: u }; };
      if (q === "all") return PAPER.map(row);
      const hit = PAPER.find((p) => p[0].toLowerCase().replace(/\s+/g, "") === q.replace(/\s+/g, ""));
      if (!hit) throw new UserError("{m}", { m: `Unknown size "${S(i.size)}". Try A4, B5, C4, JIS B5, Letter, Legal, Tabloid, ANSI A–E or 'all'` });
      return row(hit);
    },
    [[{ size: "A4" }, { size: "A4", width: 210, height: 297, unit: "mm" }],
      [{ size: "a4", unit: ["pt"] }, { size: "A4", width: 595.28, height: 841.89, unit: "pt" }],
      [{ size: "A4", unit: ["px"], dpi: 300 }, { size: "A4", width: 2480, height: 3508, unit: "px" }],
      [{ size: "Letter", orientation: ["landscape"] }, { size: "Letter", width: 279.4, height: 215.9, unit: "mm" }],
      [{ size: "A10" }, { size: "A10", width: 26, height: 37, unit: "mm" }],
      [{ size: "jis b5" }, { size: "JIS B5", width: 182, height: 257, unit: "mm" }],
      [{ size: "C4", unit: ["in"] }, { size: "C4", width: 9.02, height: 12.76, unit: "in" }]]),

  T("font-pairing", "Font Pairing", "design", "Proven Google Font heading/body pairings by mood, with the CSS to load them.",
    [ch("style", ["any", "modern", "classic", "editorial", "friendly", "technical", "elegant", "bold"]), txt("font", "", { hint: "optional: only pairs using this font" })],
    (i) => {
      const st = S(i.style, "any"), f = S(i.font).trim().toLowerCase();
      const hits = PAIRS.filter(([h, b, tags]) => (st === "any" || tags.split(" ").includes(st)) && (!f || h.toLowerCase().includes(f) || b.toLowerCase().includes(f)));
      if (!hits.length) throw new UserError("No pairing matches; try another style or font");
      return hits.map(([heading, body, tags, note]) => ({ heading, body, mood: tags, note, link: gfUrl([heading, body]), css: `h1, h2, h3 { font-family: "${heading}", serif; }\nbody { font-family: "${body}", sans-serif; }`.replace(/"(IBM Plex Mono|JetBrains Mono)", serif/, '"$1", monospace') }));
    },
    [[{ style: ["technical"], font: "plex mono" }, [{ heading: "IBM Plex Mono", body: "IBM Plex Sans", mood: "technical", note: "Mono headings for a code-flavoured product.", link: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;700&family=IBM+Plex+Sans:wght@400;700&display=swap", css: 'h1, h2, h3 { font-family: "IBM Plex Mono", monospace; }\nbody { font-family: "IBM Plex Sans", sans-serif; }' }]],
      [{ font: "inter" }, (o) => Array.isArray(o) && o.length === 3 && (o as { link: string }[])[0].link === "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap"]]),

  T("typo", "Typography Units", "design", "Convert a length between points, picas, pixels, mm, inches, em/rem, Q and Didot/cicero.",
    [nf("value", 12), ch("from", ["pt", "px", "pc", "mm", "cm", "in", "em", "rem", "Q", "didot", "cicero"]), nf("base", 16, { hint: "px per em/rem" }), nf("dpi", 96, { hint: "px per inch" })],
    (i) => {
      const v = N(i.value, 12), from = S(i.from, "pt"), base = N(i.base, 16) || 16, dpi = N(i.dpi, 96) || 96;
      const inch = from === "px" ? v / dpi : from === "em" || from === "rem" ? (v * base) / dpi : v * IN[from];
      const o: Record<string, number> = { px: r2(inch * dpi, 4) };
      for (const [k, f] of Object.entries(IN)) o[k] = r2(inch / f, 4);
      o.em = r2((inch * dpi) / base, 4); o.rem = o.em;
      return o;
    },
    [[{ value: 12, from: ["pt"] }, { px: 16, pt: 12, pc: 1, mm: 4.2333, cm: 0.4233, in: 0.1667, Q: 16.9333, didot: 11.2569, cicero: 0.9381, em: 1, rem: 1 }],
      [{ value: 2, from: ["rem"], base: 10, dpi: 72 }, { px: 20, pt: 20, pc: 1.6667, mm: 7.0556, cm: 0.7056, in: 0.2778, Q: 28.2222, didot: 18.7615, cicero: 1.5635, em: 2, rem: 2 }]]),
];
