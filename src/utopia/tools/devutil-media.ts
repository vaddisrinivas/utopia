// Social-image helpers (crop, matte, carousel split, watermark, trim, grain) and print tools (imposition, zines, preflight).
// Pixels and PDFs go through the shared image-* and pdf-* libraries.
import { file, isBytes, stem, type Bytes, type Inputs, type Tool } from "./kit";
import { bool, ch, fil, fils, N, nf, S, T, txt } from "./devutil-lib";
import { newImg, parseColor as rgbaOf, rng, type Img, type RGBA } from "./image-core";
import { decodeImage, encodeImage, sniff } from "./image-formats";
import { crop as cropImg, over, place, resize, rotate } from "./image-ops";
import { drawText, measureText } from "./image-draw";
import { isName, mul, nm, PDF, type Dict, type Mat, type Obj, type Page } from "./pdf-core";
import { cm, Composer, fit, shown } from "./pdf-write";
import { eachResources, placedImages } from "./pdf-kit";
import { PAPER } from "./pdf-make";
import { pageGlyphs } from "./pdf-content";
import { makeDoc } from "./pdf-fixtures";

// ---- images
const images = (i: Inputs, key = "images"): Bytes[] => { const v = i[key]; const a = (Array.isArray(v) ? v : [v]).filter(isBytes); if (!a.length) throw new Error("Pick an image first"); return a; };
const load = (b: Bytes) => decodeImage(b.data);
const FORMATS = ["keep", "png", "jpeg", "webp"];
/** Encode in the chosen format; "keep" keeps PNG/JPEG/WebP inputs as they were, anything else becomes PNG. */
const save = (src: Bytes, im: Img, fmt: string, suffix: string, quality = 90) => {
  const f = fmt === "keep" || !fmt ? (["png", "jpeg", "webp"].includes(sniff(src.data) ?? "") ? (sniff(src.data) as "png" | "jpeg" | "webp") : "png") : (fmt as "png" | "jpeg" | "webp");
  return file(`${stem(src.name || "image")}-${suffix}.${f === "jpeg" ? "jpg" : f}`, encodeImage(im, f, quality), `image/${f}`);
};
const color = (s: unknown, d: string): RGBA => rgbaOf(S(s, d) || d);
/** Cover-crop to exactly w×h, keeping the part named by focus. */
const coverTo = (im: Img, w: number, h: number, focus = "center") => {
  const f = Math.max(w / im.w, h / im.h), cw = Math.min(im.w, Math.round(w / f)), chh = Math.min(im.h, Math.round(h / f));
  const fx = /left/.test(focus) ? 0 : /right/.test(focus) ? 1 : 0.5, fy = /top/.test(focus) ? 0 : /bottom/.test(focus) ? 1 : 0.5;
  return resize(cropImg(im, Math.round((im.w - cw) * fx), Math.round((im.h - chh) * fy), cw, chh), w, h);
};
const containTo = (im: Img, w: number, h: number, bg: RGBA) => { const f = Math.min(w / im.w, h / im.h), r = resize(im, Math.max(1, Math.round(im.w * f)), Math.max(1, Math.round(im.h * f))); return over(newImg(w, h, bg), r, Math.round((w - r.w) / 2), Math.round((h - r.h) / 2)); };
const SOCIAL: Record<string, [number, number]> = {
  "Instagram square": [1080, 1080], "Instagram portrait": [1080, 1350], "Instagram landscape": [1080, 566], "Story / Reel": [1080, 1920], "Threads portrait": [1080, 1350],
  "Bluesky landscape": [1200, 675], "Bluesky square": [1000, 1000], "X post": [1600, 900], "Facebook post": [1200, 630], "LinkedIn post": [1200, 627], "YouTube thumbnail": [1280, 720], "Pinterest pin": [1000, 1500],
};
const parseWH = (s: string): [number, number] => { const m = /^\s*(\d+)\s*[x×*]\s*(\d+)\s*$/i.exec(s); if (!m || +m[1] < 1 || +m[2] < 1 || +m[1] > 10000 || +m[2] > 10000) throw new Error("Size must look like 1080x1350"); return [+m[1], +m[2]]; };
/** Bounding box of pixels whose alpha exceeds `t` (or that differ from the corner colour when the image is opaque). */
const contentBox = (im: Img, t: number, byColor: boolean): [number, number, number, number] | null => {
  const d = im.d, ref = [d[0], d[1], d[2], d[3]];
  let x0 = im.w, y0 = im.h, x1 = -1, y1 = -1;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) {
    const k = (y * im.w + x) * 4, hit = byColor ? Math.abs(d[k] - ref[0]) + Math.abs(d[k + 1] - ref[1]) + Math.abs(d[k + 2] - ref[2]) > t * 3 : d[k + 3] > t;
    if (hit) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
};
const stamp = (text: string, size: number, c: RGBA) => { const [w, h] = measureText(text, size), im = newImg(w + 2, h + 2, [0, 0, 0, 0]); drawText(im, text, 1, 1, size, c); return im; };

// ---- PDFs
const pdfIn = (i: Inputs) => { const f = i.pdf; if (!isBytes(f)) throw new Error("Pick a PDF first"); return { pdf: PDF.load(f.data), src: f }; };
const SHEETS = ["auto", "A4", "A3", "Letter", "Tabloid", "Legal"];
/** Sheet size: "auto" grows the page by the grid, otherwise the named paper turned to suit the grid. */
const sheetSize = (name: string, cols: number, rows: number, pw: number, ph: number): [number, number] => {
  if (name === "auto" || !PAPER[name]) return [cols * pw, rows * ph];
  const [a, b] = PAPER[name], land = cols * pw > rows * ph;
  return land ? [Math.max(a, b), Math.min(a, b)] : [Math.min(a, b), Math.max(a, b)];
};
const ROT180 = (cx: number, cy: number): Mat => [-1, 0, 0, -1, 2 * cx, 2 * cy];
/** Draw sheets: each sheet is a list of cells [page|null, x, y, w, h, upsideDown?]. */
function compose(pdf: PDF, W: number, H: number, sheets: [Page | null, number, number, number, number, boolean?][][]) {
  const c = new Composer();
  for (const cells of sheets) {
    const xo: Dict = new Map();
    let content = "";
    cells.forEach(([p, x, y, w, h, flip], k) => {
      if (!p) return;
      const f = c.form(pdf, p), m = fit(f, x, y, w, h);
      xo.set(`P${k}`, f.ref);
      content += `q ${cm(flip ? mul(m, ROT180(x + w / 2, y + h / 2)) : m)} /P${k} Do Q\n`;
    });
    c.page(W, H, content, new Map<string, Obj>([["XObject", xo]]));
  }
  return c.save({ version: pdf.version });
}
const GRIDS: Record<string, [number, number]> = { "2-up": [2, 1], "4-up": [2, 2], "8-up": [4, 2], "cut-stack": [2, 1], "repeat-4": [2, 2], "repeat-8": [4, 2], booklet: [2, 1] };
function impose(pdf: PDF, mode: string, sheet: string, margin: number, sig: number): Uint8Array {
  const all = pdf.pages();
  if (!all.length) throw new Error("The PDF has no pages");
  const [pw, ph] = shown(pdf.box(all[0]), pdf.rotation(all[0])), [cols, rows] = GRIDS[mode] ?? [2, 2], [W, H] = sheetSize(sheet, cols, rows, pw, ph);
  const cw = (W - 2 * margin) / cols, chh = (H - 2 * margin) / rows;
  const cell = (k: number): [number, number, number, number] => [margin + (k % cols) * cw, H - margin - (Math.floor(k / cols) + 1) * chh, cw, chh];
  const grid = (ps: (Page | null)[]) => ps.map((p, k) => [p, ...cell(k)] as [Page | null, number, number, number, number]);
  const sheets: ReturnType<typeof grid>[] = [];
  if (mode === "booklet") {
    const per = sig > 0 ? sig * 4 : Infinity;
    for (let s = 0; s < all.length; s += per) {
      const chunk: (Page | null)[] = all.slice(s, s + per);
      while (chunk.length % 4) chunk.push(null);
      const n = chunk.length;
      for (let k = 0; k < n / 4; k++) sheets.push(grid([chunk[n - 1 - 2 * k], chunk[2 * k]]), grid([chunk[2 * k + 1], chunk[n - 2 - 2 * k]]));
    }
  } else if (mode === "cut-stack") {
    const half = Math.ceil(all.length / 2);
    for (let k = 0; k < half; k++) sheets.push(grid([all[k], all[k + half] ?? null]));
  } else if (mode.startsWith("repeat")) {
    for (const p of all) sheets.push(grid(Array(cols * rows).fill(p)));
  } else {
    for (let s = 0; s < all.length; s += cols * rows) sheets.push(grid(all.slice(s, s + cols * rows)));
  }
  return compose(pdf, W, H, sheets);
}
// 8-page mini-zine on one sheet: top row upside down 5 4 3 2, bottom row 6 7 8 1 (fold, slit the middle, push into a booklet).
const MINI = [5, 4, 3, 2, 6, 7, 8, 1];
function zine(pdf: PDF, kind: string, sheet: string, panels: number): Uint8Array {
  const all = pdf.pages();
  if (!all.length) throw new Error("The PDF has no pages");
  const [pw, ph] = shown(pdf.box(all[0]), pdf.rotation(all[0])), at = (n: number) => all[n - 1] ?? null;
  if (kind === "mini") {
    const [W, H] = sheetSize(sheet, 4, 2, pw, ph), cw = W / 4, chh = H / 2, sheets = [];
    for (let s = 0; s < all.length; s += 8) sheets.push(MINI.map((n, k) => [at(s + n), (k % 4) * cw, k < 4 ? chh : 0, cw, chh, k < 4] as [Page | null, number, number, number, number, boolean]));
    return compose(pdf, W, H, sheets);
  }
  // Accordion: front side pages 1..n left to right, back side n+1..2n (print duplex, flip on the long edge).
  const n = Math.max(2, Math.min(12, Math.round(panels))), [W, H] = sheetSize(sheet, n, 1, pw, ph), cw = W / n, sheets = [];
  for (let s = 0; s < all.length; s += 2 * n) for (const side of [0, 1]) sheets.push(Array.from({ length: n }, (_, k) => [at(s + side * n + k + 1), k * cw, 0, cw, H] as [Page | null, number, number, number, number]));
  return compose(pdf, W, H, sheets);
}

type Issue = { level: "error" | "warning" | "info"; message: string };
function preflight(pdf: PDF, minPpi: number) {
  const issues: Issue[] = [], add = (level: Issue["level"], message: string) => { if (!issues.some((x) => x.message === message)) issues.push({ level, message }); };
  const mm = (pt: number) => Math.round((pt / 72) * 25.4 * 10) / 10, pages = pdf.pages();
  if (pdf.encDict) add("warning", "Encrypted: printers may refuse or need the password");
  const root = pdf.root, intents = pdf.a(root.get("OutputIntents"));
  if (!intents.length) add("info", "No output intent (not PDF/X); colours print as the printer interprets them");
  if (pdf.d(root.get("Names"))?.get("JavaScript") || isName(pdf.d(root.get("OpenAction"))?.get("S"), "JavaScript")) add("warning", "Contains JavaScript");
  const sizes = new Set<string>(), fonts = new Map<string, { name: string; type: string; embedded: boolean }>(), spaces = new Set<string>();
  let transparency = false;
  const pageInfo = pages.map((p, k) => {
    const media = pdf.box(p, "MediaBox"), trim = p.dict.get("TrimBox") ? pdf.box(p, "TrimBox") : null, bleed = p.dict.get("BleedBox") ? pdf.box(p, "BleedBox") : null;
    const [w, h] = shown(trim ?? media, pdf.rotation(p)), bleedPt = trim && bleed ? Math.min(trim[0] - bleed[0], trim[1] - bleed[1], bleed[2] - trim[2], bleed[3] - trim[3]) : 0;
    sizes.add(`${mm(w)}×${mm(h)}`);
    if (isName(pdf.d(p.dict.get("Group"))?.get("S"), "Transparency")) transparency = true;
    eachResources(pdf, p, (res) => {
      for (const [, ref] of pdf.d(res.get("Font")) ?? []) {
        const f = pdf.d(ref);
        if (!f) continue;
        const type = nm(f.get("Subtype")) ?? "?", base = nm(f.get("BaseFont")) ?? "(unnamed)";
        const desc = type === "Type0" ? pdf.d(pdf.d(pdf.a(f.get("DescendantFonts"))[0])?.get("FontDescriptor")) : pdf.d(f.get("FontDescriptor"));
        const embedded = type === "Type3" || !!(desc && (desc.get("FontFile") || desc.get("FontFile2") || desc.get("FontFile3")));
        fonts.set(base, { name: base.replace(/^[A-Z]{6}\+/, ""), type, embedded });
      }
      for (const [, g] of pdf.d(res.get("ExtGState")) ?? []) {
        const d = pdf.d(g);
        if (d && (pdf.n(d.get("ca"), 1) < 1 || pdf.n(d.get("CA"), 1) < 1 || (d.get("SMask") && !isName(d.get("SMask"), "None")) || (d.get("BM") && !isName(d.get("BM"), "Normal") && !isName(d.get("BM"), "Compatible")))) transparency = true;
      }
      for (const [, cs] of pdf.d(res.get("ColorSpace")) ?? []) { const v = pdf.r(cs); const s = nm(Array.isArray(v) ? v[0] : v); if (s) spaces.add(s); }
    });
    const ops = new TextDecoder("latin1").decode(pdf.contents(p));
    if (/(^|\s)(rg|RG)(\s|$)/.test(ops)) spaces.add("DeviceRGB");
    if (/(^|\s)(k|K)(\s|$)/.test(ops)) spaces.add("DeviceCMYK");
    if (/(^|\s)(g|G)(\s|$)/.test(ops)) spaces.add("DeviceGray");
    if (!trim) add("info", "No TrimBox: the printer will use the MediaBox as the final size");
    else if (bleedPt < 8.5) add("warning", `Page ${k + 1}: bleed is ${mm(Math.max(0, bleedPt))} mm (3 mm is usual)`);
    return { page: k + 1, size: `${mm(w)} × ${mm(h)} mm`, rotation: pdf.rotation(p), trimBox: !!trim, bleedMm: mm(Math.max(0, bleedPt)), annotations: pdf.a(p.dict.get("Annots")).length };
  });
  if (sizes.size > 1) add("warning", `Mixed page sizes: ${[...sizes].join(", ")} mm`);
  const imgs = placedImages(pdf).map((im) => {
    const cs = pdf.r(im.dict.get("ColorSpace")), space = Array.isArray(cs) ? `${nm(cs[0])}${nm(cs[0]) === "ICCBased" ? `(${pdf.n(pdf.s(cs[1])?.dict.get("N"))})` : ""}` : nm(cs) ?? (im.dict.get("ImageMask") ? "mask" : "?");
    const ppi = Math.round(Math.min(im.w / Math.max(im.placedW / 72, 1e-6), im.h / Math.max(im.placedH / 72, 1e-6)));
    spaces.add(space.replace(/\(.*/, ""));
    if (im.dict.get("SMask")) transparency = true;
    if (ppi < minPpi / 2) add("error", `Image ${im.name} on page ${im.page} is ${ppi} ppi (needs ${minPpi})`);
    else if (ppi < minPpi) add("warning", `Image ${im.name} on page ${im.page} is ${ppi} ppi (needs ${minPpi})`);
    return { page: im.page, name: im.name, pixels: `${im.w}×${im.h}`, colorSpace: space, ppi, alpha: !!im.dict.get("SMask") };
  });
  for (const f of fonts.values()) if (!f.embedded) add("error", `Font not embedded: ${f.name}`);
  if ([...spaces].some((s) => /RGB|ICCBased\(3\)|CalRGB/.test(s))) add("warning", "RGB colour used: convert to CMYK for offset printing");
  if (transparency) add("info", "Uses transparency: flatten if the printer requires PDF/X-1a");
  const count = (l: Issue["level"]) => issues.filter((x) => x.level === l).length;
  return {
    verdict: count("error") ? "fail" : count("warning") ? "check" : "pass", errors: count("error"), warnings: count("warning"),
    version: pdf.version, pages: pages.length, encrypted: !!pdf.encDict, pdfx: intents.length > 0, transparency, colorSpaces: [...spaces].sort(),
    fonts: [...fonts.values()], images: imgs, pageInfo, issues,
  };
}

// ---- test fixtures (built lazily by the harness; tiny)
const solid = (w: number, h: number, f: (x: number, y: number) => RGBA) => { const im = newImg(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) im.d.set(f(x, y), (y * w + x) * 4); return im; };
const png = (name: string, im: Img) => file(name, encodeImage(im, "png"), "image/png");
const RED: RGBA = [255, 0, 0, 255], BLUE: RGBA = [0, 0, 255, 255], CLEAR: RGBA = [0, 0, 0, 0];
const halves = () => png("halves.png", solid(40, 20, (x) => (x < 20 ? RED : BLUE)));
const bands = () => png("bands.png", solid(40, 10, (x) => [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 0, 255]][Math.floor(x / 10)] as RGBA));
const at = (b: Bytes, x: number, y: number) => { const im = decodeImage(b.data); return Array.from(im.d.subarray((y * im.w + x) * 4, (y * im.w + x) * 4 + 4)); };
const dims = (b: Bytes) => { const im = decodeImage(b.data); return [im.w, im.h]; };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const doc = (n: number, o = {}) => file(`p${n}.pdf`, makeDoc(Array.from({ length: n }, (_, k) => `Page ${k + 1}`), o), "application/pdf");
/** Per output page: page labels drawn there, as [label, centre x, centre y, upside down]. */
const labels = (b: Bytes) => { const pdf = PDF.load(b.data); return pdf.pages().map((p) => { const gs = pageGlyphs(pdf, p), out: [number, number, number, boolean][] = []; gs.forEach((g, k) => { if (/\d/.test(g.s) && gs[k - 1]?.s === " ") { let s = g.s; for (let j = k + 1; gs[j] && /\d/.test(gs[j].s); j++) s += gs[j].s; out.push([+s, Math.round(g.x), Math.round(g.y), g.m[0] < 0]); } }); return out; }); };
const order = (b: Bytes) => labels(b).map((l) => [...l].sort((p, q) => q[2] - p[2] || p[1] - q[1]).map((x) => x[0]));

export const tools: Tool[] = [
  T("crop", "Social Media Cropper", "image", "Crop or fit images to Instagram, Threads, Bluesky, X, Facebook, LinkedIn, YouTube or Pinterest sizes.",
    [fils("images", "image/*"), ch("preset", [...Object.keys(SOCIAL), "custom"]), txt("size", "1080x1350", { hint: "for custom, WxH" }), ch("fit", ["fill (crop)", "fit (pad)"]), ch("focus", ["center", "top", "bottom", "left", "right"]), txt("background", "#ffffff", { hint: "padding colour" }), ch("format", FORMATS), nf("quality", 90)],
    (i) => {
      const pr = S(i.preset, "Instagram square"), [w, h] = pr === "custom" ? parseWH(S(i.size)) : SOCIAL[pr] ?? SOCIAL["Instagram square"];
      return images(i).map((b) => { const im = load(b); return save(b, S(i.fit).startsWith("fit") ? containTo(im, w, h, color(i.background, "#ffffff")) : coverTo(im, w, h, S(i.focus, "center")), S(i.format, "keep"), `${w}x${h}`, N(i.quality, 90)); });
    },
    () => [[{ images: [halves()], preset: ["custom"], size: "10x10" }, (o) => { const [f] = o as Bytes[]; return f.name === "halves-10x10.png" && same(dims(f), [10, 10]) && same(at(f, 1, 5), RED) && same(at(f, 8, 5), BLUE); }],
      [{ images: [halves()], preset: ["custom"], size: "10x10", focus: ["left"] }, (o) => same(at((o as Bytes[])[0], 8, 5), RED)],
      [{ images: [halves()], preset: ["custom"], size: "20x20", fit: ["fit (pad)"], background: "#000000", format: ["jpeg"] }, (o) => { const [f] = o as Bytes[]; return f.name.endsWith(".jpg") && same(dims(f), [20, 20]) && at(f, 10, 1)[0] < 30 && at(f, 2, 10)[0] > 200; }],
      [{ images: [halves()], preset: ["Instagram portrait"] }, (o) => same(dims((o as Bytes[])[0]), [1080, 1350])]]),

  T("matte", "Square Matte", "image", "Place non-square images on a square (or 4:5) background so nothing gets cropped.",
    [fils("images", "image/*"), ch("aspect", ["1:1", "4:5"]), nf("size", 0, { hint: "output width in px; 0 = keep the longest side" }), nf("padding", 5, { hint: "% border around the image" }), txt("color", "#ffffff"), ch("format", FORMATS), nf("quality", 90)],
    (i) => images(i).map((b) => {
      const im = load(b), tall = S(i.aspect) === "4:5", base = N(i.size, 0) > 0 ? N(i.size) : Math.max(im.w, tall ? Math.ceil(im.h * 0.8) : im.h);
      const W = Math.round(base), H = Math.round(tall ? base * 1.25 : base), pad = Math.max(0, Math.min(40, N(i.padding, 5))) / 100;
      const inner = containTo(im, Math.max(1, Math.round(W * (1 - 2 * pad))), Math.max(1, Math.round(H - 2 * W * pad)), CLEAR);
      return save(b, over(newImg(W, H, color(i.color, "#ffffff")), inner, Math.round((W - inner.w) / 2), Math.round((H - inner.h) / 2)), S(i.format, "keep"), "matte", N(i.quality, 90));
    }),
    () => [[{ images: [halves()], padding: 0 }, (o) => { const f = (o as Bytes[])[0]; return same(dims(f), [40, 40]) && same(at(f, 5, 2), [255, 255, 255, 255]) && same(at(f, 5, 20), RED) && same(at(f, 35, 20), BLUE) && same(at(f, 35, 37), [255, 255, 255, 255]); }],
      [{ images: [halves()], aspect: ["4:5"], size: 100, padding: 10, color: "black" }, (o) => { const f = (o as Bytes[])[0]; return same(dims(f), [100, 125]) && same(at(f, 50, 5), [0, 0, 0, 255]) && same(at(f, 5, 62), [0, 0, 0, 255]) && same(at(f, 20, 62), RED); }]]),

  T("scroll", "Seamless Carousel Split", "image", "Cut a wide image into equal tiles for a seamless Instagram carousel scroll.",
    [fil("image", "image/*"), nf("tiles", 0, { hint: "0 = as many as the image's width suggests" }), ch("aspect", ["1:1", "4:5"]), nf("tileWidth", 1080), ch("format", FORMATS), nf("quality", 92)],
    (i) => {
      const src = images(i, "image")[0], im = load(src), tw = Math.max(16, Math.round(N(i.tileWidth, 1080))), th = Math.round(S(i.aspect) === "4:5" ? tw * 1.25 : tw);
      const n = N(i.tiles, 0) >= 1 ? Math.min(20, Math.round(N(i.tiles))) : Math.min(20, Math.max(2, Math.round(im.w / im.h / (tw / th))));
      const strip = coverTo(im, tw * n, th);
      return Array.from({ length: n }, (_, k) => save(src, cropImg(strip, k * tw, 0, tw, th), S(i.format, "keep"), `${k + 1}-of-${n}`, N(i.quality, 92)));
    },
    () => [[{ image: bands(), tileWidth: 16 }, (o) => { const fs = o as Bytes[]; return fs.length === 4 && fs.every((f) => same(dims(f), [16, 16])) && same(at(fs[0], 8, 8), [255, 0, 0, 255]) && same(at(fs[2], 8, 8), [0, 0, 255, 255]) && fs[3].name === "bands-4-of-4.png"; }],
      [{ image: bands(), tiles: 2, tileWidth: 20, aspect: ["4:5"] }, (o) => { const fs = o as Bytes[]; return fs.length === 2 && same(dims(fs[1]), [20, 25]); }]]),

  T("watermark", "Watermark Images", "image", "Stamp a text and/or logo watermark onto images: in a corner, centred, or tiled diagonally.",
    [fils("images", "image/*"), txt("text", "© Your Name", { hint: "Latin letters, digits and punctuation" }), fil("logo", "image/*", { optional: true }), ch("position", ["southeast", "southwest", "northeast", "northwest", "center", "tile"]), nf("size", 4, { hint: "% of image width (text height or logo width ×5)" }), nf("opacity", 0.5), txt("color", "#ffffff"), nf("margin", 3, { hint: "% of image width" }), ch("format", FORMATS), nf("quality", 90)],
    (i) => {
      const logo = isBytes(i.logo) ? load(i.logo) : null, text = S(i.text).replace(/©/g, "(c)"), op = Math.max(0, Math.min(1, N(i.opacity, 0.5))), pos = S(i.position, "southeast");
      if (!logo && !text.trim()) throw new Error("Give watermark text or a logo");
      return images(i).map((b) => {
        const im = load(b), pct = Math.max(0.5, N(i.size, 4)) / 100, m = Math.round((im.w * N(i.margin, 3)) / 100);
        const parts: Img[] = [];
        if (logo) { const lw = Math.max(1, Math.round(im.w * pct * 5)); parts.push(resize(logo, lw, Math.max(1, Math.round((logo.h * lw) / logo.w)))); }
        if (text.trim()) parts.push(stamp(text, Math.max(7, Math.round(im.w * pct)), color(i.color, "#ffffff")));
        const gap = Math.round(im.w * pct * 0.5), mark = newImg(Math.max(...parts.map((p) => p.w)), parts.reduce((a, p) => a + p.h, 0) + gap * (parts.length - 1), CLEAR);
        let y = 0; for (const p of parts) { over(mark, p, Math.round((mark.w - p.w) / 2), y); y += p.h + gap; }
        if (pos === "tile") {
          const r = rotate(mark, -30, CLEAR), sx = r.w + mark.h * 2, sy = r.h + mark.h * 2;
          for (let ty = -r.h, row = 0; ty < im.h; ty += sy, row++) for (let tx = -r.w + (row % 2 ? sx / 2 : 0); tx < im.w; tx += sx) over(im, r, tx, ty, op);
        } else { const [x, yy] = place(pos, im.w, im.h, mark.w, mark.h, m); over(im, mark, x, yy, op); }
        return save(b, im, S(i.format, "keep"), "watermarked", N(i.quality, 90));
      });
    },
    () => [[{ images: [png("w.png", solid(100, 40, () => [255, 255, 255, 255]))], text: "HI", color: "#000000", opacity: 1, size: 10, position: ["center"] }, (o) => {
      const im = decodeImage((o as Bytes[])[0].data), dark = (x: number, y: number) => im.d[(y * im.w + x) * 4] < 128;
      let n = 0, minX = 99, maxX = 0; for (let y = 0; y < 40; y++) for (let x = 0; x < 100; x++) if (dark(x, y)) { n++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
      return n > 40 && minX > 30 && maxX < 70 && !dark(2, 2) && !dark(97, 37);
    }],
      [{ images: [png("w.png", solid(200, 200, () => [255, 255, 255, 255]))], text: "X", color: "#000000", opacity: 1, size: 5, position: ["tile"] }, (o) => {
        const im = decodeImage((o as Bytes[])[0].data), q = [0, 0, 0, 0];
        for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) if (im.d[(y * 200 + x) * 4] < 128) q[(y < 100 ? 0 : 2) + (x < 100 ? 0 : 1)]++;
        return q.every((c) => c > 0);
      }],
      [{ images: [png("w.png", solid(100, 100, () => [255, 255, 255, 255]))], text: "", logo: png("l.png", solid(4, 4, () => BLUE)), size: 10, opacity: 1, margin: 0, position: ["northwest"] }, (o) => { const f = (o as Bytes[])[0]; return same(at(f, 2, 2), BLUE) && same(at(f, 48, 48), BLUE) && same(at(f, 52, 52), [255, 255, 255, 255]); }]]),

  T("clip", "Trim Transparent Edges", "image", "Crop away transparent (or uniform-colour) borders so the image is as small as its content.",
    [fils("images", "image/png,image/*"), ch("mode", ["transparent", "border colour"]), nf("threshold", 0, { hint: "alpha (0–254) or colour tolerance" }), nf("padding", 0, { hint: "px kept around the content" })],
    (i) => images(i).map((b) => {
      const im = load(b), byColor = S(i.mode) === "border colour", box = contentBox(im, Math.max(0, N(i.threshold, 0)), byColor);
      if (!box) throw new Error(`${b.name}: the whole image is ${byColor ? "one colour" : "transparent"}`);
      const p = Math.max(0, Math.round(N(i.padding, 0))), [x, y, w, h] = box, out = newImg(w + 2 * p, h + 2 * p, byColor ? (Array.from(im.d.subarray(0, 4)) as RGBA) : CLEAR);
      return file(`${stem(b.name || "image")}-trimmed.png`, encodeImage(over(out, cropImg(im, x, y, w, h), p, p, 1, true), "png"), "image/png");
    }),
    () => [[{ images: [png("t.png", solid(10, 10, (x, y) => (x >= 4 && x < 7 && y >= 5 && y < 7 ? RED : CLEAR)))] }, (o) => { const f = (o as Bytes[])[0]; return f.name === "t-trimmed.png" && same(dims(f), [3, 2]) && same(at(f, 0, 0), RED); }],
      [{ images: [png("t.png", solid(10, 10, (x, y) => (x === 2 && y === 3 ? RED : CLEAR)))], padding: 2 }, (o) => { const f = (o as Bytes[])[0]; return same(dims(f), [5, 5]) && same(at(f, 2, 2), RED) && same(at(f, 0, 0), [0, 0, 0, 0]); }],
      [{ images: [png("t.png", solid(8, 8, (x, y) => (x > 5 && y > 5 ? BLUE : [255, 255, 255, 255])))], mode: ["border colour"] }, (o) => same(dims((o as Bytes[])[0]), [2, 2])]]),

  T("noise", "Film Grain / Colour Noise", "image", "Add reproducible colour or monochrome grain to artwork to give it texture.",
    [fils("images", "image/*"), nf("amount", 12, { hint: "0–100" }), bool("monochrome"), nf("seed", 1), ch("format", FORMATS), nf("quality", 92)],
    (i) => images(i).map((b) => {
      const im = load(b), r = rng(Math.round(N(i.seed, 1)) || 1), sd = (Math.max(0, Math.min(100, N(i.amount, 12))) / 100) * 64, mono = !!i.monochrome;
      const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
      for (let k = 0; k < im.d.length; k += 4) { const g = mono ? gauss() * sd : 0; for (let c = 0; c < 3; c++) im.d[k + c] = im.d[k + c] + (mono ? g : gauss() * sd); }
      return save(b, im, S(i.format, "keep"), "grain", N(i.quality, 92));
    }),
    () => [[{ images: [png("g.png", solid(16, 16, () => [128, 128, 128, 255]))], amount: 0 }, (o) => same(Array.from(decodeImage((o as Bytes[])[0].data).d.subarray(0, 8)), [128, 128, 128, 255, 128, 128, 128, 255])],
      [{ images: [png("g.png", solid(32, 32, () => [128, 128, 128, 255]))], amount: 20, seed: 7 }, (o) => {
        const d = decodeImage((o as Bytes[])[0].data).d, v: number[] = []; for (let k = 0; k < d.length; k += 4) v.push(d[k]);
        const mean = v.reduce((a, x) => a + x, 0) / v.length, sdv = Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / v.length);
        return Math.abs(mean - 128) < 3 && sdv > 9 && sdv < 17 && d[0] !== d[1];
      }],
      [{ images: [png("g.png", solid(8, 8, () => [100, 100, 100, 255]))], amount: 30, monochrome: true }, (o) => { const d = decodeImage((o as Bytes[])[0].data).d; let same3 = true, varied = false; for (let k = 0; k < d.length; k += 4) { if (d[k] !== d[k + 1] || d[k] !== d[k + 2]) same3 = false; if (d[k] !== 100) varied = true; } return same3 && varied; }]]),

  T("impose", "Print Imposer", "pdf", "Impose PDF pages for printing: saddle-stitch booklets (with signatures), 2/4/8-up, cut-and-stack, or step-and-repeat.",
    [fil("pdf", "application/pdf"), ch("mode", ["booklet", "2-up", "4-up", "8-up", "cut-stack", "repeat-4", "repeat-8"]), ch("sheet", SHEETS), nf("margin", 0, { hint: "points around the sheet edge" }), nf("signature", 0, { hint: "booklet: sheets per signature (0 = one)" })],
    (i) => { const { pdf, src } = pdfIn(i); return file(`${stem(src.name || "document")}-${S(i.mode, "booklet")}.pdf`, impose(pdf, S(i.mode, "booklet"), S(i.sheet, "auto"), Math.max(0, N(i.margin, 0)), Math.max(0, Math.round(N(i.signature, 0)))), "application/pdf"); },
    () => [[{ pdf: doc(6) }, (o) => same(order(o as Bytes), [[1], [2], [6, 3], [4, 5]]) && same(PDF.load((o as Bytes).data).box(PDF.load((o as Bytes).data).pages()[0], "MediaBox"), [0, 0, 1224, 792])],
      [{ pdf: doc(8), signature: 1 }, (o) => same(order(o as Bytes), [[4, 1], [2, 3], [8, 5], [6, 7]])],
      [{ pdf: doc(5), mode: ["4-up"], sheet: ["A3"] }, (o) => same(order(o as Bytes), [[1, 2, 3, 4], [5]]) && same(PDF.load((o as Bytes).data).box(PDF.load((o as Bytes).data).pages()[0], "MediaBox"), [0, 0, 841.89, 1190.55])],
      [{ pdf: doc(5), mode: ["cut-stack"] }, (o) => same(order(o as Bytes), [[1, 4], [2, 5], [3]])],
      [{ pdf: doc(2), mode: ["repeat-4"] }, (o) => same(order(o as Bytes), [[1, 1, 1, 1], [2, 2, 2, 2]])]]),

  T("zine", "Zine Imposer", "pdf", "Lay out an 8-page mini-zine on one sheet (fold, slit, fold) or an accordion fold, ready to print.",
    [fil("pdf", "application/pdf"), ch("kind", ["mini", "accordion"]), ch("sheet", SHEETS), nf("panels", 4, { hint: "accordion: panels per side" })],
    (i) => { const { pdf, src } = pdfIn(i), k = S(i.kind, "mini"); return file(`${stem(src.name || "document")}-zine.pdf`, zine(pdf, k, S(i.sheet, "auto"), N(i.panels, 4)), "application/pdf"); },
    () => [[{ pdf: doc(8) }, (o) => {
      const [l] = labels(o as Bytes), top = l.filter((x) => x[2] > 792).sort((a, b) => a[1] - b[1]), bottom = l.filter((x) => x[2] < 792).sort((a, b) => a[1] - b[1]);
      return l.length === 8 && same(top.map((x) => x[0]), [5, 4, 3, 2]) && top.every((x) => x[3]) && same(bottom.map((x) => x[0]), [6, 7, 8, 1]) && bottom.every((x) => !x[3]);
    }],
      [{ pdf: doc(10), kind: ["accordion"], panels: 3, sheet: ["Letter"] }, (o) => same(order(o as Bytes), [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10]])],
      [{ pdf: doc(3) }, (o) => { const [l] = labels(o as Bytes); return l.length === 3 && l.find((x) => x[0] === 1)![1] > 1224 * 0.75; }]]),

  T("preflight", "PDF Preflight", "pdf", "Check a PDF for print problems: fonts not embedded, low-resolution or RGB images, missing bleed/trim, mixed sizes, transparency, encryption.",
    [fil("pdf", "application/pdf"), nf("minPpi", 300, { hint: "required image resolution" })],
    (i) => preflight(pdfIn(i).pdf, Math.max(1, N(i.minPpi, 300))),
    () => [[{ pdf: doc(2, { image: "png", small: true }) }, (o) => {
      const x = o as ReturnType<typeof preflight>;
      return x.verdict === "fail" && x.pages === 2 && x.errors === 2 && same(x.fonts, [{ name: "Helvetica", type: "Type1", embedded: false }]) && x.images.length === 1 && x.images[0].ppi === 144 && x.images[0].pixels === "64×48"
        && x.issues.some((s) => s.message === "Image Im1 on page 1 is 144 ppi (needs 300)" && s.level === "error") && x.issues.some((s) => s.message === "Font not embedded: Helvetica") && x.pageInfo[0].size === "215.9 × 279.4 mm";
    }],
      [{ pdf: doc(1, { color: true }), minPpi: 72 }, (o) => { const x = o as ReturnType<typeof preflight>; return same(x.colorSpaces, ["DeviceCMYK", "DeviceRGB"]) && x.issues.some((s) => s.message.startsWith("RGB colour used")); }],
      [{ pdf: file("mixed.pdf", makeDoc(["Page 1"], { size: [595.28, 841.89] }), "application/pdf") }, (o) => (o as ReturnType<typeof preflight>).pageInfo[0].size === "210 × 297 mm"]]),
];
