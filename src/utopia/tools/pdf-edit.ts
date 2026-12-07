// PDF tools that change pages: imposition (n-up, booklet, poster), boxes (crop, resize, margins), overlays (stamps,
// watermarks, signatures, notes, highlights), forms (fill, flatten), redaction, grayscale, compression and cleanup.
import { file, isBytes, type Bytes, type Inputs, type Tool } from "./kit";
import { bin, boxOf, D, decode, deflate, invert, isName, N, nm, pageList, pdfDate, pdfStr, PDF, PStr, Ref, Stream, textOf, apply, type Box, type Dict, type Mat, type Obj, type Page } from "./pdf-core";
import { colorSpace, display, formOf, interpret, needsSpace, pageGlyphs, parseContent, textLines, toRGB, writeContent, type COp, type CS, type Glyph, type Line } from "./pdf-content";
import { pdfText, textWidth } from "./pdf-font";
import { downsample, encodeJPEG, encodePNG, imageRaster, imageXObject, rasterXObject, toGray, type Raster } from "./pdf-image";
import { asPdf, attachments, bytesIn, isPdf, open, PAGES_IN, PAPER_IN, PDF_IN, pdfFile, placedImages, same, T, texts, titles } from "./pdf-kit";
import { pages as nPages, sample, three } from "./pdf-fixtures";
import { paper } from "./pdf-make";
import { assemble, cm, Composer, fit, rewrite, shown } from "./pdf-write";

// ---- page editing helpers (in-memory edits, then rewrite)
const f2 = (n: number) => +n.toFixed(2);
const newStream = (pdf: PDF, txt: string) => pdf.add(new Stream(D({ Filter: N("FlateDecode") }), deflate(bin(txt))));
/** Draw extra content over (or under) a page, isolated with q/Q. */
export function addContent(pdf: PDF, p: Page, content: string, under = false) {
  const c = p.dict.get("Contents"), cur = pdf.r(c), list: Obj[] = Array.isArray(cur) ? [...cur] : cur ? [c!] : [];
  p.dict.set("Contents", under ? [newStream(pdf, `q\n${content}\nQ`), ...list] : [newStream(pdf, "q"), ...list, newStream(pdf, `Q\nq\n${content}\nQ`)]);
}
/** Give the page its own copy of its resources and add an entry under a fresh name. */
export function addRes(pdf: PDF, p: Page, cat: string, prefix: string, v: Obj): string {
  const res = new Map(pdf.resources(p)), sub = new Map(pdf.d(res.get(cat)) ?? []);
  let k = 0;
  while (sub.has(`${prefix}${k}`)) k++;
  sub.set(`${prefix}${k}`, v); res.set(cat, sub); p.dict.set("Resources", res);
  return `${prefix}${k}`;
}
const helv = (bold = false, oblique = false) => D({ Type: N("Font"), Subtype: N("Type1"), BaseFont: N(`Helvetica${bold || oblique ? "-" : ""}${bold ? "Bold" : ""}${oblique ? "Oblique" : ""}`), Encoding: N("WinAnsiEncoding") });
/** Content in the page's displayed orientation: prefix that maps "what you see" coordinates (y up) onto the page. */
const toShown = (pdf: PDF, p: Page) => { const d = display(pdf, p); return { ...d, pre: cm(invert(d.m)) }; };
const COLORS: Record<string, [number, number, number]> = { black: [0, 0, 0], gray: [0.5, 0.5, 0.5], red: [0.85, 0.1, 0.1], blue: [0.1, 0.25, 0.85], green: [0.1, 0.6, 0.2], yellow: [1, 0.85, 0], orange: [1, 0.55, 0], pink: [1, 0.4, 0.7] };
const rgb = (name: unknown, d = "black") => { const s = String(name ?? d).trim().toLowerCase(), m = /^#?([0-9a-f]{6})$/.exec(s); return m ? [0, 2, 4].map((o) => parseInt(m[1].slice(o, o + 2), 16) / 255) as [number, number, number] : COLORS[s] ?? COLORS[d]; };
const rgbOp = (c: number[], stroke = false) => `${c.map(f2).join(" ")} ${stroke ? "RG" : "rg"}`;
const opacity = (pdf: PDF, p: Page, a: number) => (a < 1 ? `/${addRes(pdf, p, "ExtGState", "UtGs", D({ Type: N("ExtGState"), ca: a, CA: a }))} gs ` : "");
const pageAt = (pdf: PDF, n: unknown) => { const all = pdf.pages(), k = pageList(String(n ?? "1") || "1", all.length)[0]; return all[k]; };

/** Glyphs of each text match on a page (display coordinates). */
export function findGlyphs(lines: Line[], query: string): Glyph[][] {
  const q = query.toLowerCase().replace(/\s+/g, " ").trim(), out: Glyph[][] = [];
  if (!q) return out;
  for (const l of lines) {
    let s = "";
    const map: (Glyph | null)[] = [];
    let prev: Glyph | undefined;
    for (const g of l.glyphs) {
      if (prev && needsSpace(prev, g)) { s += " "; map.push(null); }
      for (const ch of g.s.toLowerCase()) { const c = /\s/.test(ch) ? " " : ch; if (c === " " && s.endsWith(" ")) continue; s += c; map.push(g); }
      prev = g;
    }
    for (let at = s.indexOf(q); at >= 0; at = s.indexOf(q, at + q.length)) out.push([...new Set(map.slice(at, at + q.length).filter((g): g is Glyph => !!g))]);
  }
  return out;
}
const glyphBox = (g: Glyph): Box => [g.x, g.y - g.size * 0.23, g.x + g.w, g.y + g.size * 0.82];
const union = (bs: Box[]): Box => [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** Matches split by line, as boxes (display coordinates). */
const matchBoxes = (lines: Line[], q: string) => findGlyphs(lines, q).map((gs) => union(gs.map(glyphBox)));
const quad = (m: Mat, b: Box) => [...apply(m, b[0], b[3]), ...apply(m, b[2], b[3]), ...apply(m, b[0], b[1]), ...apply(m, b[2], b[1])].map(f2);

// ---- imposition
const GRID: Record<string, [number, number, boolean]> = { "2": [2, 1, true], "4": [2, 2, false], "6": [3, 2, true], "8": [4, 2, true], "9": [3, 3, false], "16": [4, 4, false] };
function nUp(pdf: PDF, n: string, paperName: string): Uint8Array {
  const [cols, rows, land] = GRID[n] ?? GRID["4"], [W, H] = paper(paperName, land), c = new Composer(), M = 18, G = 6, all = pdf.pages(), per = cols * rows;
  const cw = (W - 2 * M - (cols - 1) * G) / cols, ch = (H - 2 * M - (rows - 1) * G) / rows;
  for (let s = 0; s < all.length; s += per) {
    const xo: Dict = new Map();
    let content = "";
    all.slice(s, s + per).forEach((p, k) => {
      const f = c.form(pdf, p), x = M + (k % cols) * (cw + G), y = H - M - (Math.floor(k / cols) + 1) * ch - Math.floor(k / cols) * G;
      xo.set(`P${k}`, f.ref);
      content += `q ${cm(fit(f, x, y, cw, ch))} /P${k} Do Q\n`;
    });
    c.page(W, H, content, D({ XObject: xo }));
  }
  return c.save({ version: pdf.version });
}
function booklet(pdf: PDF, paperName: string): Uint8Array {
  const all: (Page | null)[] = [...pdf.pages()];
  while (all.length % 4) all.push(null);
  const [W, H] = paper(paperName, true), c = new Composer(), N4 = all.length;
  const side = (l: number, r: number) => {
    const xo: Dict = new Map();
    let content = "";
    [l, r].forEach((idx, k) => { const p = all[idx]; if (!p) return; const f = c.form(pdf, p); xo.set(`P${k}`, f.ref); content += `q ${cm(fit(f, (k * W) / 2, 0, W / 2, H))} /P${k} Do Q\n`; });
    c.page(W, H, content, D({ XObject: xo }));
  };
  for (let s = 0; s < N4 / 4; s++) { side(N4 - 1 - 2 * s, 2 * s); side(2 * s + 1, N4 - 2 - 2 * s); }
  return c.save({ version: pdf.version });
}
/** "36" | "20 40" | "10 20 30 40" (top right bottom left, as CSS) → [top, right, bottom, left]. */
function margins(spec: unknown): [number, number, number, number] {
  const v = String(spec ?? "").trim().split(/[\s,]+/).filter(Boolean).map(Number);
  if (!v.length || v.some((x) => !Number.isFinite(x))) throw new Error("Give margins in points: 36, or 20 40, or 10 20 30 40");
  return v.length === 1 ? [v[0], v[0], v[0], v[0]] : v.length === 2 ? [v[0], v[1], v[0], v[1]] : v.length === 3 ? [v[0], v[1], v[2], v[1]] : [v[0], v[1], v[2], v[3]];
}
/** Grow (sign 1) or shrink (sign -1) a page box by displayed-side margins, honoring rotation. */
function adjust(b: Box, rot: number, [t, r, bo, l]: number[], sign: number): Box {
  const [x0, y0, x1, y1] = b, s = sign;
  const m = rot === 90 ? [x0 - s * t, y0 - s * l, x1 + s * bo, y1 + s * r] : rot === 180 ? [x0 - s * r, y0 - s * t, x1 + s * l, y1 + s * bo] : rot === 270 ? [x0 - s * bo, y0 - s * r, x1 + s * t, y1 + s * l] : [x0 - s * l, y0 - s * bo, x1 + s * r, y1 + s * t];
  if (m[2] - m[0] < 1 || m[3] - m[1] < 1) throw new Error("Margins are larger than the page");
  return m.map(f2) as Box;
}

// ---- ink coverage (for blank-page detection)
const white = (c: number[]) => c.every((v) => v > 0.94);
function inkPerMille(pdf: PDF, p: Page): number {
  const d = display(pdf, p), area = d.w * d.h, page: Box = [0, 0, d.w, d.h];
  let ink = 0;
  const clip = (b: Box) => Math.max(0, Math.min(b[2], page[2]) - Math.max(b[0], page[0])) * Math.max(0, Math.min(b[3], page[3]) - Math.max(b[1], page[1]));
  interpret(pdf, parseContent(pdf.contents(p)), pdf.resources(p), d.m, {
    show: (gs) => { if (gs.some((g) => g.vis && g.s.trim() && !white(g.color) && clip(glyphBox(g)) > 0)) ink = Infinity; }, // any visible text counts
    paint: (path, fill, stroke, _eo, st) => {
      const pts = path.flatMap((s) => s.p), xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
      if (!xs.length) return;
      const bb: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      if (fill && !white(st.fill)) ink += clip(bb) * st.fillAlpha;
      if (stroke && !white(st.stroke)) { const lw = Math.max(st.lw * Math.sqrt(Math.abs(st.ctm[0] * st.ctm[3] - st.ctm[1] * st.ctm[2])), 0.5); ink += Math.min(clip([bb[0] - lw, bb[1] - lw, bb[2] + lw, bb[3] + lw]), 2 * (bb[2] - bb[0] + bb[3] - bb[1]) * lw); }
    },
    image: (img, st, _o, _i, res) => {
      const placed = clip(boxOf(st.ctm, [0, 0, 1, 1]));
      let r: Raster | null = null;
      try { r = img.stream ? imageRaster(pdf, img.stream, res) : null; } catch { r = null; }
      if (!r) { ink += placed; return; }
      const g = toGray(r);
      let dark = 0;
      for (const v of g.data) if (v < 200) dark++;
      ink += (placed * dark) / g.data.length;
    },
    shading: () => { ink += area * 0.5; },
  });
  return (ink / area) * 1000;
}

// ---- images: downsample / recompress / gray
type ImgJob = { maxDpi?: number; quality: number; lossy: boolean; gray?: boolean };
/** Re-encode image XObjects in place. Returns how many changed. */
export function reworkImages(pdf: PDF, job: ImgJob): number {
  const dpi = new Map<Stream, { dpi: number; res: Dict }>();
  for (const m of placedImages(pdf)) if (m.s) { const v = Math.max(m.w / Math.max(m.placedW / 72, 1e-6), m.h / Math.max(m.placedH / 72, 1e-6)), cur = dpi.get(m.s); if (!cur || v > cur.dpi) dpi.set(m.s, { dpi: v, res: m.res }); }
  let changed = 0;
  for (const [s, { dpi: d, res }] of dpi) {
    const dict = s.dict;
    if (dict.get("ImageMask") === true || Array.isArray(pdf.r(dict.get("Mask")))) continue;
    const cs = colorSpace(pdf, dict.get("ColorSpace"), res);
    if (job.gray && cs.kind === "Indexed" && cs.base && cs.base.n > 1 && cs.lookup) { grayPalette(s, cs); changed++; continue; }
    let r: Raster | null = null;
    try { r = imageRaster(pdf, s, res); } catch { r = null; }
    if (!r) continue;
    const isGray = r.c === 1;
    const factor = job.maxDpi && d > job.maxDpi * 1.25 ? Math.floor(d / job.maxDpi) : 1;
    if (factor === 1 && !job.gray && !job.lossy) continue;
    if (job.gray) { if (isGray && factor === 1) continue; r = toGray(r); }
    if (factor > 1) r = downsample(r, factor);
    const wasJpeg = isName(pdf.r(dict.get("Filter")), "DCTDecode") || pdf.a(dict.get("Filter")).some((f) => isName(f, "DCTDecode"));
    const flat = rasterXObject(r).img, jpeg = job.lossy || wasJpeg ? encodeJPEG(r, job.quality) : undefined;
    const useJpeg = !!jpeg && jpeg.length < flat.raw.length * (wasJpeg ? 1.5 : 0.8);
    const raw = useJpeg ? jpeg! : flat.raw;
    if (factor === 1 && !job.gray && raw.length >= s.raw.length * 0.9) continue;
    for (const k of ["Decode", "DecodeParms", "DP", "Filter", "ColorSpace", "Intent"]) dict.delete(k);
    dict.set("Width", r.w); dict.set("Height", r.h); dict.set("BitsPerComponent", 8); dict.set("ColorSpace", N(r.c === 1 ? "DeviceGray" : "DeviceRGB"));
    dict.set("Filter", N(useJpeg ? "DCTDecode" : "FlateDecode"));
    if (!useJpeg) dict.set("DecodeParms", flat.dict.get("DecodeParms")!);
    s.raw = raw;
    changed++;
  }
  return changed;
}
function grayPalette(s: Stream, cs: CS) {
  const b = cs.base!, n = (cs.hival ?? 0) + 1, lut = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const c = toRGB(b, Array.from({ length: b.n }, (_, k) => (cs.lookup![i * b.n + k] ?? 0) / 255)); lut[i] = Math.round((0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) * 255); }
  s.dict.set("ColorSpace", [N("Indexed"), N("DeviceGray"), cs.hival ?? 0, new PStr(lut, true)]);
}
const luma = (c: number[]) => f2(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
/** Rewrite colour operators to gray. Returns new ops and whether something couldn't be converted (shadings/patterns). */
function grayOps(pdf: PDF, ops: COp[], res: Dict): { ops: COp[]; rest: boolean } {
  let fill: CS = { kind: "DeviceGray", n: 1 }, stroke: CS = fill, rest = false;
  const stack: [CS, CS][] = [], out: COp[] = [], nums = (a: Obj[]) => a.filter((x): x is number => typeof x === "number");
  for (const o of ops) {
    const g = (stroke_: boolean, c: number[]) => out.push({ op: stroke_ ? "G" : "g", args: [luma(c)] });
    switch (o.op) {
      case "q": stack.push([fill, stroke]); out.push(o); break;
      case "Q": [fill, stroke] = stack.pop() ?? [fill, stroke]; out.push(o); break;
      case "rg": case "RG": g(o.op === "RG", nums(o.args)); break;
      case "k": case "K": { const [c, m, y, k] = nums(o.args); g(o.op === "K", toRGB({ kind: "DeviceCMYK", n: 4 }, [c, m, y, k])); break; }
      case "cs": case "CS": {
        const cs = colorSpace(pdf, o.args[0], res);
        if (o.op === "cs") fill = cs; else stroke = cs;
        if (cs.kind === "Pattern") { rest = true; out.push(o); } else out.push({ op: o.op, args: [N("DeviceGray")] });
        break;
      }
      case "sc": case "scn": case "SC": case "SCN": {
        const cs = o.op.startsWith("s") ? fill : stroke;
        if (cs.kind === "Pattern") out.push(o); else g(o.op.startsWith("S"), toRGB(cs, nums(o.args)));
        break;
      }
      case "sh": rest = true; out.push(o); break;
      case "BI": {
        const d = o.args[0] as Dict, full = new Map<string, Obj>(), key: Record<string, string> = { W: "Width", H: "Height", BPC: "BitsPerComponent", CS: "ColorSpace", F: "Filter", DP: "DecodeParms", D: "Decode", IM: "ImageMask", I: "Interpolate" };
        for (const [k, v] of d) full.set(key[k] ?? k, isName(v) ? N({ G: "DeviceGray", RGB: "DeviceRGB", CMYK: "DeviceCMYK", I: "Indexed", AHx: "ASCIIHexDecode", A85: "ASCII85Decode", Fl: "FlateDecode", RL: "RunLengthDecode", DCT: "DCTDecode", LZW: "LZWDecode", CCF: "CCITTFaxDecode" }[v.v] ?? v.v) : v);
        let r: Raster | null = null;
        if (full.get("ImageMask") !== true) try { r = imageRaster(pdf, new Stream(full, (o.args[1] as PStr).b), res); } catch { r = null; }
        if (r && r.c === 3) { const gr = toGray(r); out.push({ op: "BI", args: [D({ W: gr.w, H: gr.h, CS: N("G"), BPC: 8 }), new PStr(gr.data)] }); } else { if (!r && full.get("ImageMask") !== true) rest = true; out.push(o); }
        break;
      }
      default: out.push(o);
    }
  }
  return { ops: out, rest };
}
/** Every content stream that draws a page: page content, forms, patterns, annotation appearances. */
function eachForm(pdf: PDF, p: Page, visit: (s: Stream, res: Dict) => void) {
  const seen = new Set<Stream>();
  const go = (s: Stream | undefined, outer: Dict) => { if (!s || seen.has(s)) return; seen.add(s); const res = pdf.d(s.dict.get("Resources")) ?? outer; visit(s, res); walk(res); };
  const walk = (res: Dict) => {
    for (const [, x] of pdf.d(res.get("XObject")) ?? []) { const s = pdf.s(x); if (s && isName(s.dict.get("Subtype"), "Form")) go(s, res); }
    for (const [, x] of pdf.d(res.get("Pattern")) ?? []) { const s = pdf.s(x); if (s && pdf.n(s.dict.get("PatternType")) === 1) go(s, res); }
  };
  walk(pdf.resources(p));
  for (const a of pdf.a(p.dict.get("Annots"))) { const ap = pdf.d(pdf.d(a)?.get("AP")); for (const k of ["N", "D", "R"]) { const v = pdf.r(ap?.get(k)); if (v instanceof Stream) go(v, new Map()); else if (v instanceof Map) for (const [, st] of v) go(pdf.s(st), new Map()); } }
}
const setContent = (s: Stream, data: Uint8Array) => { s.raw = deflate(data); s.dict.set("Filter", N("FlateDecode")); s.dict.delete("DecodeParms"); };
function grayscale(pdf: PDF) {
  reworkImages(pdf, { quality: 85, lossy: false, gray: true });
  for (const p of pdf.pages()) {
    const g = grayOps(pdf, parseContent(pdf.contents(p)), pdf.resources(p));
    let rest = g.rest;
    p.dict.set("Contents", newStream(pdf, latinOf(writeContent(g.ops))));
    eachForm(pdf, p, (s, res) => { const r = grayOps(pdf, parseContent(decode(s, pdf)), res); rest ||= r.rest; setContent(s, writeContent(r.ops)); });
    for (const m of placedImages(pdf, [pdf.pages().indexOf(p)])) if (m.s && imageRaster(pdf, m.s, m.res)?.c === 3) rest = true;
    if (rest) { const d = toShown(pdf, p); addContent(pdf, p, `${d.pre} /${addRes(pdf, p, "ExtGState", "UtGs", D({ Type: N("ExtGState"), BM: N("Saturation") }))} gs 1 g 0 0 ${f2(d.w)} ${f2(d.h)} re f`); }
  }
}
const latinOf = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };

// ---- stamps
const POS = ["bottom-center", "bottom-right", "bottom-left", "top-center", "top-right", "top-left", "center", "diagonal"];
function stampText(pdf: PDF, p: Page, text: string, pos: string, size: number, color: number[], alpha = 1, font = helv()) {
  const d = toShown(pdf, p), f = addRes(pdf, p, "Font", "UtF", font), w = textWidth(text, nm(font.get("BaseFont")) as never, size), M = 28;
  const x = pos.endsWith("left") ? M : pos.endsWith("right") ? d.w - M - w : (d.w - w) / 2, y = pos.startsWith("top") ? d.h - M - size : pos.startsWith("bottom") ? M : (d.h - size) / 2;
  const gs = opacity(pdf, p, alpha);
  const place = pos === "diagonal" ? `${cm([Math.cos(Math.atan2(d.h, d.w)), Math.sin(Math.atan2(d.h, d.w)), -Math.sin(Math.atan2(d.h, d.w)), Math.cos(Math.atan2(d.h, d.w)), d.w / 2, d.h / 2])} BT /${f} ${size} Tf ${f2(-w / 2)} ${f2(-size / 3)} Td` : `BT /${f} ${size} Tf ${f2(x)} ${f2(y)} Td`;
  addContent(pdf, p, `${d.pre} ${gs}${rgbOp(color)} ${place} ${pdfText(text)} Tj ET`);
}
const tokens = (t: string, n: number, total: number, start: number) => t.replace(/\{n\}/g, String(n)).replace(/\{total\}/g, String(total)).replace(/\{date\}/g, new Date().toISOString().slice(0, 10)).replace(/\{bates\}/g, String(start + n - 1).padStart(6, "0"));

// ---- signatures & notes
function signature(pdf: PDF, p: Page, o: { name?: string; image?: Uint8Array; x?: number; y?: number; width?: number; pos?: string; date?: boolean }) {
  const d = toShown(pdf, p), W = o.width ?? 180, parts: string[] = [];
  let h = 0, imgName = "", ih = 0;
  if (o.image) { const im = imageXObject(o.image); if (im.smask) im.img.dict.set("SMask", pdf.add(im.smask)); imgName = addRes(pdf, p, "XObject", "UtSig", pdf.add(im.img)); ih = (W * im.h) / im.w; h += ih + 4; }
  if (o.name) h += 26;
  h += o.date ? 14 : 4;
  const pos = o.pos ?? "bottom-right", M = 40;
  const x = o.x ?? (pos.endsWith("left") ? M : pos.endsWith("center") ? (d.w - W) / 2 : d.w - M - W), top = o.y !== undefined ? d.h - o.y : pos.startsWith("top") ? d.h - M : M + h;
  let y = top;
  if (imgName) { y -= ih; parts.push(`q ${f2(W)} 0 0 ${f2(ih)} ${f2(x)} ${f2(y)} cm /${imgName} Do Q`); y -= 4; }
  if (o.name) { const f = addRes(pdf, p, "Font", "UtF", helv(false, true)); y -= 22; parts.push(`BT 0.05 0.1 0.45 rg /${f} 20 Tf ${f2(x + 4)} ${f2(y + 4)} Td ${pdfText(o.name)} Tj ET`); }
  parts.push(`0.3 G 0.6 w ${f2(x)} ${f2(y)} m ${f2(x + W)} ${f2(y)} l S`);
  if (o.date) { const f = addRes(pdf, p, "Font", "UtF", helv()); parts.push(`BT 0.3 g /${f} 8 Tf ${f2(x)} ${f2(y - 10)} Td ${pdfText(`${o.name ? `Signed by ${o.name} · ` : "Signed "}${new Date().toISOString().slice(0, 10)}`)} Tj ET`); }
  addContent(pdf, p, `${d.pre} ${parts.join("\n")}`);
}
function annotate(pdf: PDF, p: Page, annot: Dict) {
  const ref = pdf.add(annot);
  if (p.ref) annot.set("P", p.ref);
  p.dict.set("Annots", [...pdf.a(p.dict.get("Annots")), ref]);
  return ref;
}
const apForm = (pdf: PDF, bbox: Box, content: string, res?: Dict) => pdf.add(new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: bbox.map(f2), Resources: res }), bin(content)));
function stickyNote(pdf: PDF, p: Page, x: number, yTop: number, text: string, color: number[]) {
  const d = display(pdf, p), inv = invert(d.m), r = boxOf(inv, [x, d.h - yTop - 20, x + 20, d.h - yTop]);
  const ap = apForm(pdf, [0, 0, 20, 20], `${rgbOp(color)} 0.2 G 0.5 w 1 1 18 18 re B 0.2 G 4 14 m 16 14 l 4 10 m 16 10 l 4 6 m 12 6 l S`);
  annotate(pdf, p, D({ Type: N("Annot"), Subtype: N("Text"), Rect: r.map(f2), Contents: pdfStr(text), Name: N("Comment"), C: color, F: 4, M: pdfStr(pdfDate()), T: pdfStr("Utopia"), AP: D({ N: ap }) }));
}
const MARKUP: Record<string, string> = { highlight: "Highlight", underline: "Underline", strikeout: "StrikeOut", squiggly: "Squiggly" };
function markup(pdf: PDF, p: Page, find: string, kind: string, color: number[], comment = ""): number {
  const d = display(pdf, p), inv = invert(d.m), boxes = matchBoxes(textLines(pageGlyphs(pdf, p)), find);
  for (const b of boxes) {
    const r = boxOf(inv, b), w = b[2] - b[0], h = b[3] - b[1], sub = MARKUP[kind] ?? "Highlight";
    const draw = sub === "Highlight" ? `/G0 gs ${rgbOp(color)} 0 0 ${f2(w)} ${f2(h)} re f` : sub === "Underline" ? `${rgbOp(color, true)} 1 w 0 1 m ${f2(w)} 1 l S` : sub === "StrikeOut" ? `${rgbOp(color, true)} 1 w 0 ${f2(h * 0.45)} m ${f2(w)} ${f2(h * 0.45)} l S` : `${rgbOp(color, true)} 0.8 w 0 1 m ${Array.from({ length: Math.ceil(w / 4) }, (_, k) => `${f2((k + 1) * 4)} ${k % 2 ? 1 : 3} l`).join(" ")} S`;
    const ap = apForm(pdf, r, `q ${cm(invShift(inv, b))} ${draw} Q`, sub === "Highlight" ? D({ ExtGState: D({ G0: D({ Type: N("ExtGState"), BM: N("Multiply") }) }) }) : undefined);
    annotate(pdf, p, D({ Type: N("Annot"), Subtype: N(sub), Rect: r.map(f2), QuadPoints: quad(inv, b), C: color, F: 4, Contents: comment ? pdfStr(comment) : undefined, M: pdfStr(pdfDate()), T: pdfStr("Utopia"), AP: D({ N: ap }) }));
  }
  return boxes.length;
}
// map a w×h box drawn at the origin onto the display-space box b, then into page space
const invShift = (inv: Mat, b: Box): Mat => [inv[0], inv[1], inv[2], inv[3], ...apply(inv, b[0], b[1])] as Mat;

// ---- forms
type Field = { name: string; d: Dict; kind: string; widgets: Dict[] };
function fields(pdf: PDF): Field[] {
  const out: Field[] = [], af = pdf.d(pdf.root.get("AcroForm"));
  const walk = (o: Obj | undefined, prefix: string, inhFT: string | undefined, depth: number) => {
    const d = pdf.d(o);
    if (!d || depth > 32) return;
    const t = textOf(pdf.r(d.get("T"))), name = t ? (prefix ? `${prefix}.${t}` : t) : prefix, ft = nm(d.get("FT")) ?? inhFT;
    const kids = pdf.a(d.get("Kids")).map((k) => pdf.d(k)).filter((k): k is Dict => !!k);
    const fieldKids = kids.filter((k) => k.has("T"));
    if (fieldKids.length) { for (const k of pdf.a(d.get("Kids"))) walk(k, name, ft, depth + 1); return; }
    const ff = pdf.n(d.get("Ff"));
    const kind = ft === "Tx" ? "text" : ft === "Ch" ? "choice" : ft === "Sig" ? "signature" : ft === "Btn" ? (ff & (1 << 16) ? "button" : ff & (1 << 15) ? "radio" : "checkbox") : "unknown";
    out.push({ name, d, kind, widgets: kids.length ? kids : [d] });
  };
  for (const f of pdf.a(af?.get("Fields"))) walk(f, "", undefined, 0);
  return out;
}
const onStates = (pdf: PDF, w: Dict) => [...(pdf.d(pdf.d(w.get("AP"))?.get("N"))?.keys() ?? [])].filter((k) => k !== "Off");
function fieldValue(pdf: PDF, f: Field) { const v = pdf.r(f.d.get("V")); return v instanceof PStr ? textOf(v) : isName(v) ? v.v : Array.isArray(v) ? v.map((x) => textOf(pdf.r(x))).join(", ") : ""; }
/** Appearance stream for a text/choice widget showing `value` with the field's default appearance. */
function textAppearance(pdf: PDF, w: Dict, value: string, af?: Dict) {
  const rect = pdf.a(w.get("Rect")).map((x) => pdf.n(x)), W = Math.abs(rect[2] - rect[0]), H = Math.abs(rect[3] - rect[1]);
  const da = textOf(pdf.r(w.get("DA") ?? af?.get("DA"))) || "/Helv 0 Tf 0 g", m = /\/([^\s/]+)\s+([\d.]+)\s+Tf/.exec(da);
  const fontName = m?.[1] ?? "Helv", size = Number(m?.[2]) || Math.min(12, H * 0.7), color = da.replace(/\/[^\s/]+\s+[\d.]+\s+Tf/, "").trim() || "0 g";
  const drFont = pdf.d(pdf.d(af?.get("DR"))?.get("Font"))?.get(fontName), font = drFont ?? helv();
  const fd = pdf.d(font), base = (fd && nm(fd.get("BaseFont"))) ?? "Helvetica";
  const multi = (pdf.n(w.get("Ff")) & (1 << 12)) !== 0, q = pdf.n(w.get("Q"));
  const lines = multi ? value.split("\n") : [value.replace(/\n/g, " ")];
  const body = lines.map((l, k) => { const tw = textWidth(l, base as never, size), x = q === 1 ? (W - tw) / 2 : q === 2 ? W - 2 - tw : 2; return `BT /${fontName} ${f2(size)} Tf ${color} ${f2(x)} ${f2(multi ? H - 2 - size * (k + 1) * 1.15 : (H - size) / 2 + size * 0.22)} Td ${pdfText(l)} Tj ET`; }).join("\n");
  return pdf.add(new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: [0, 0, f2(W), f2(H)], Resources: D({ Font: D({ [fontName]: font }) }) }), bin(`/Tx BMC q 1 1 ${f2(W - 2)} ${f2(H - 2)} re W n\n${body}\nQ EMC`)));
}
function fill(pdf: PDF, values: Record<string, string>): string[] {
  const af = pdf.d(pdf.root.get("AcroForm")), fs = fields(pdf), missing: string[] = [];
  if (!af) throw new Error("This PDF has no form fields");
  for (const [name, val] of Object.entries(values)) {
    const f = fs.find((x) => x.name === name) ?? fs.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!f) { missing.push(name); continue; }
    if (f.kind === "text" || f.kind === "choice") { f.d.set("V", pdfStr(val)); for (const w of f.widgets) { const ap = pdf.d(w.get("AP")) ?? new Map<string, Obj>(); ap.set("N", textAppearance(pdf, w, val, af)); w.set("AP", ap); } }
    else if (f.kind === "checkbox") { const on = /^(1|y|yes|true|on|x|checked)$/i.test(val.trim()); for (const w of f.widgets) { const st = on ? onStates(pdf, w)[0] ?? "Yes" : "Off"; w.set("AS", N(st)); f.d.set("V", N(st)); } }
    else if (f.kind === "radio") { let hit = false; for (const w of f.widgets) { const st = onStates(pdf, w); const on = st.find((s) => s.toLowerCase() === val.trim().toLowerCase()); w.set("AS", N(on ?? "Off")); if (on) { f.d.set("V", N(on)); hit = true; } } if (!hit) missing.push(`${name}=${val}`); }
  }
  af.set("NeedAppearances", true);
  return missing;
}
function parseValues(s: unknown): Record<string, string> {
  const t = String(s ?? "").trim();
  if (!t) return {};
  if (t.startsWith("{")) { const j = JSON.parse(t) as Record<string, unknown>; return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "yes" : "off") : String(v)])); }
  return Object.fromEntries(t.split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/\\n/g, "\n")]));
}
/** Draw annotation appearances into page content and drop the annotations (and the form). */
function flatten(pdf: PDF) {
  const af = pdf.d(pdf.root.get("AcroForm"));
  if (af?.get("NeedAppearances") === true) for (const f of fields(pdf)) if (f.kind === "text" || f.kind === "choice") { const v = fieldValue(pdf, f); if (v) for (const w of f.widgets) if (!pdf.d(w.get("AP"))?.get("N")) w.set("AP", D({ N: textAppearance(pdf, w, v, af) })); }
  for (const p of pdf.pages()) {
    const keep: Obj[] = [];
    let content = "";
    for (const a of pdf.a(p.dict.get("Annots"))) {
      const d = pdf.d(a);
      if (!d) continue;
      const sub = nm(d.get("Subtype"));
      if (sub === "Link" || sub === "Popup") { if (sub === "Link") keep.push(a); continue; }
      const flags = pdf.n(d.get("F"));
      let ref = pdf.d(d.get("AP"))?.get("N");
      if (pdf.r(ref) instanceof Map) ref = (pdf.r(ref) as Dict).get(nm(d.get("AS")) ?? "Off");
      const ap = pdf.r(ref);
      if (!(ap instanceof Stream) || flags & 2 || flags & 32) continue;
      const rect = pdf.a(d.get("Rect")).map((x) => pdf.n(x)), bb = pdf.a(ap.dict.get("BBox")).map((x) => pdf.n(x)), mm = pdf.a(ap.dict.get("Matrix")).map((x) => pdf.n(x));
      if (rect.length < 4 || bb.length < 4) continue;
      const t = boxOf(mm.length === 6 ? (mm as Mat) : [1, 0, 0, 1, 0, 0], bb as Box), R: Box = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])];
      const sx = (R[2] - R[0]) / (t[2] - t[0] || 1), sy = (R[3] - R[1]) / (t[3] - t[1] || 1);
      const name = addRes(pdf, p, "XObject", "UtFl", ref instanceof Ref ? ref : pdf.add(ap));
      if (!ap.dict.has("Type")) ap.dict.set("Type", N("XObject"));
      if (!ap.dict.has("Subtype")) ap.dict.set("Subtype", N("Form"));
      content += `q ${cm([sx, 0, 0, sy, R[0] - t[0] * sx, R[1] - t[1] * sy])} /${name} Do Q\n`;
    }
    if (content) addContent(pdf, p, content);
    if (keep.length) p.dict.set("Annots", keep); else p.dict.delete("Annots");
  }
  pdf.root.delete("AcroForm");
}

// ---- redaction (true removal of text, images under boxes, black boxes on top)
function redactPage(pdf: PDF, p: Page, find: string, boxes: Box[]): number {
  const d = display(pdf, p), ops = parseContent(pdf.contents(p)), runs: { ops: COp[]; i: number; glyphs: Glyph[] }[] = [], imgs: { name?: string; s?: Stream; ctm: Mat; ops: COp[]; i: number; res: Dict }[] = [];
  interpret(pdf, ops, pdf.resources(p), d.m, { show: (g, _st, o, i) => runs.push({ ops: o, i, glyphs: g }), image: (img, st, o, i, res) => imgs.push({ name: img.name, s: img.stream, ctm: st.ctm, ops: o, i, res }) });
  const all = runs.flatMap((r) => r.glyphs), kill = new Set<Glyph>(), areas: Box[] = [...boxes];
  if (find) for (const m of findGlyphs(textLines(all), find)) { m.forEach((g) => kill.add(g)); areas.push(union(m.map(glyphBox))); }
  for (const g of all) { const b = glyphBox(g), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; if (boxes.some((x) => cx > x[0] && cx < x[2] && cy > x[1] && cy < x[3])) kill.add(g); }
  if (!areas.length && !kill.size) return 0;
  const edits = new Map<COp[], Map<number, COp[]>>(), edit = (o: COp[], i: number, rep: COp[]) => { let m = edits.get(o); if (!m) edits.set(o, (m = new Map())); m.set(i, rep); };
  for (const r of runs) {
    if (!r.glyphs.some((g) => kill.has(g))) continue;
    const op = r.ops[r.i], src: Obj[] = op.op === "TJ" ? (Array.isArray(op.args[0]) ? op.args[0] : []) : [op.args[op.op === '"' ? 2 : 0]], items: Obj[] = [];
    let k = 0, pend = 0, bytes: number[] = [];
    const flushBytes = () => { if (bytes.length) items.push(new PStr(Uint8Array.from(bytes))); bytes = []; };
    for (const it of src) {
      if (typeof it === "number") { flushBytes(); pend += it; continue; }
      if (!(it instanceof PStr)) continue;
      let at = 0;
      for (const [, len] of r.glyphs[0].font.codes(it.b)) {
        const g = r.glyphs[k++], b = it.b.subarray(at, at + len);
        at += len;
        if (!g) continue;
        if (kill.has(g)) { flushBytes(); if (g.k) pend -= (g.tx * 1000) / g.k; }
        else { if (pend) { items.push(f2(pend)); pend = 0; } bytes.push(...b); }
      }
    }
    flushBytes();
    const tj: COp = { op: "TJ", args: [items] }, a = op.args;
    edit(r.ops, r.i, op.op === "'" ? [{ op: "T*", args: [] }, tj] : op.op === '"' ? [{ op: "Tw", args: [a[0]] }, { op: "Tc", args: [a[1]] }, { op: "T*", args: [] }, tj] : [tj]);
  }
  for (const m of imgs) {
    const bb = boxOf(m.ctm, [0, 0, 1, 1]), hits = boxes.filter((b) => overlaps(b, bb));
    if (!hits.length) continue;
    let r: Raster | null = null;
    try { r = m.s ? imageRaster(pdf, m.s, m.res) : null; } catch { r = null; }
    const inPage = m.name && pdf.d(pdf.resources(p).get("XObject"))?.has(m.name) && m.ops === ops;
    if (!r || !inPage) { edit(m.ops, m.i, []); continue; }
    const inv = invert(m.ctm), px = r.data.slice();
    for (const b of hits) {
      const ib = boxOf(inv, b), x0 = Math.max(0, Math.floor(ib[0] * r.w)), x1 = Math.min(r.w, Math.ceil(ib[2] * r.w)), y0 = Math.max(0, Math.floor((1 - ib[3]) * r.h)), y1 = Math.min(r.h, Math.ceil((1 - ib[1]) * r.h));
      for (let y = y0; y < y1; y++) px.fill(0, (y * r.w + x0) * r.c, (y * r.w + x1) * r.c);
    }
    const nx = rasterXObject({ ...r, data: px });
    const res = new Map(pdf.resources(p)), xo = new Map(pdf.d(res.get("XObject")));
    const sm = m.s!.dict.get("SMask");
    if (sm) nx.img.dict.set("SMask", sm);
    xo.set(m.name!, pdf.add(nx.img)); res.set("XObject", xo); p.dict.set("Resources", res);
  }
  for (const [o, m] of edits) {
    const rebuilt = o.flatMap((x, i) => m.get(i) ?? [x]), form = formOf(o);
    if (form) setContent(form, writeContent(rebuilt));
    else p.dict.set("Contents", newStream(pdf, latinOf(writeContent(rebuilt))));
  }
  const annots = pdf.a(p.dict.get("Annots")).filter((a) => { const r = pdf.a(pdf.d(a)?.get("Rect")).map((x) => pdf.n(x)); return r.length < 4 || !areas.some((b) => overlaps(boxOf(d.m, r as Box), b)); });
  if (annots.length) p.dict.set("Annots", annots); else p.dict.delete("Annots");
  addContent(pdf, p, `${cm(invert(d.m))} 0 g ${areas.map((b) => `${f2(b[0])} ${f2(b[1])} ${f2(b[2] - b[0])} ${f2(b[3] - b[1])} re`).join(" ")} f`);
  return kill.size + boxes.length;
}
/** "page:x0,y0,x1,y1; …" with points from the top-left → display boxes per page (0-based). */
function parseBoxes(spec: unknown, pdf: PDF): Map<number, Box[]> {
  const out = new Map<number, Box[]>(), all = pdf.pages();
  for (const part of String(spec ?? "").split(/[;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+|\*)\s*:\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)$/.exec(part);
    if (!m) throw new Error(`Can't read box “${part}”: use page:x0,y0,x1,y1 (points from the top-left)`);
    const idx = m[1] === "*" ? all.map((_, i) => i) : [+m[1] - 1];
    for (const i of idx) {
      if (!all[i]) throw new Error(`Page ${m[1]} doesn't exist`);
      const H = display(pdf, all[i]).h, [x0, y0, x1, y1] = [+m[2], +m[3], +m[4], +m[5]];
      out.set(i, [...(out.get(i) ?? []), [Math.min(x0, x1), H - Math.max(y0, y1), Math.max(x0, x1), H - Math.min(y0, y1)]]);
    }
  }
  return out;
}

// ---- size analysis
function sizeReport(pdf: PDF): string {
  const b = pdf.bytes, offs = [...pdf.xref].filter(([, e]) => e.t === 1 && e.off >= 0).map(([n, e]) => [n, (e as { off: number }).off]).sort((x, y) => x[1] - y[1]);
  const size = new Map<number, number>();
  offs.forEach(([n, o], i) => size.set(n, (offs[i + 1]?.[1] ?? b.length) - o));
  const content = new Set<number>();
  for (const p of pdf.pages()) { const c = p.dict.get("Contents"); for (const x of Array.isArray(pdf.r(c)) ? (pdf.r(c) as Obj[]) : [c]) if (x instanceof Ref) content.add(x.n); }
  const cat: Record<string, number> = {}, top: [number, string, number][] = [];
  for (const [n, sz] of size) {
    const o = pdf.get(n), d = o instanceof Stream ? o.dict : o instanceof Map ? o : undefined, t = nm(d?.get("Type")), sub = nm(d?.get("Subtype"));
    const k = !(o instanceof Stream) ? (t === "Font" || t === "FontDescriptor" ? "Fonts" : "Structure & other objects")
      : sub === "Image" ? "Images" : content.has(n) ? "Page content" : sub === "Form" ? "Forms (XObjects)" : t === "Metadata" ? "Metadata (XMP)" : t === "EmbeddedFile" ? "Attachments" : t === "ObjStm" ? "Object streams" : t === "XRef" ? "Cross-reference" : d?.has("Length1") || d?.has("Length2") || ["Type1C", "CIDFontType0C", "OpenType"].includes(sub ?? "") ? "Fonts" : d?.has("N") && d?.has("Alternate") || pdf.n(d?.get("N")) && !t ? "Colour profiles" : "Other streams";
    cat[k] = (cat[k] ?? 0) + sz;
    top.push([n, `${k}${sub ? ` ${sub}` : t ? ` ${t}` : ""}${o instanceof Stream && sub === "Image" ? ` ${pdf.n(d!.get("Width"))}×${pdf.n(d!.get("Height"))}` : ""}`, sz]);
  }
  const counted = [...size.values()].reduce((a, x) => a + x, 0);
  cat["Cross-reference & trailer"] = (cat["Cross-reference & trailer"] ?? 0) + Math.max(0, b.length - counted - (offs[0]?.[1] ?? 0));
  const pct = (x: number) => `${((x * 100) / b.length).toFixed(1)}%`, kb = (x: number) => (x < 1024 ? `${x} B` : x < 1048576 ? `${(x / 1024).toFixed(1)} KB` : `${(x / 1048576).toFixed(2)} MB`);
  const perPage = pdf.pages().map((p, i) => { let s = 0; const c = p.dict.get("Contents"); for (const x of Array.isArray(pdf.r(c)) ? (pdf.r(c) as Obj[]) : [c]) if (x instanceof Ref) s += size.get(x.n) ?? 0; const seen = new Set<number>(); for (const [, v] of pdf.d(pdf.resources(p).get("XObject")) ?? []) if (v instanceof Ref && !seen.has(v.n)) { seen.add(v.n); s += size.get(v.n) ?? 0; } return [i + 1, s] as const; }).sort((x, y) => y[1] - x[1]).slice(0, 5);
  return [`File size: ${kb(b.length)} (${pdf.pages().length} page${pdf.pages().length === 1 ? "" : "s"})`, "", "By kind:", ...Object.entries(cat).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).map(([k, v]) => `  ${k}: ${kb(v)} (${pct(v)})`),
    "", "Largest objects:", ...top.sort((x, y) => y[2] - x[2]).slice(0, 8).map(([n, k, v]) => `  #${n} ${k}: ${kb(v)}`), "", "Heaviest pages (content + images):", ...perPage.map(([n, v]) => `  page ${n}: ${kb(v)}`)].join("\n");
}

// ---- editor script
const HELP = "commands: text P X Y words… | image P X Y W | sign P name | note P X Y words… | highlight words… | redact words… | fill name=value | watermark words… | numbers | rotate P 90 | delete P | move P TO | blank after P";
function runScript(i: Inputs): Bytes {
  const pdf = open(i), img = isBytes(i.image) ? i.image.data : undefined;
  type Slot = { page: Page } | { blank: [number, number] };
  let order: Slot[] = pdf.pages().map((page) => ({ page })), structural = false;
  const pageOf = (n: string) => { const k = +n - 1, s = order[k]; if (!s) throw new Error(`No page ${n}`); if (!("page" in s)) throw new Error(`Page ${n} is a new blank page; add content before inserting blanks`); return s.page; };
  for (const raw of String(i.script ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [cmd, ...a] = line.split(/\s+/), rest = (k: number) => line.split(/\s+/).slice(k + 1).join(" ");
    switch (cmd.toLowerCase()) {
      case "text": { const p = pageOf(a[0]), d = toShown(pdf, p), f = addRes(pdf, p, "Font", "UtF", helv()); addContent(pdf, p, `${d.pre} BT 0 g /${f} 12 Tf ${f2(+a[1])} ${f2(d.h - +a[2] - 12)} Td ${pdfText(rest(3))} Tj ET`); break; }
      case "image": { if (!img) throw new Error("Attach an image for the image command"); signature(pdf, pageOf(a[0]), { image: img, x: +a[1], y: +a[2], width: +a[3] || 150 }); break; }
      case "sign": signature(pdf, pageOf(a[0]), { name: rest(1), date: true, image: img }); break;
      case "note": stickyNote(pdf, pageOf(a[0]), +a[1], +a[2], rest(3), COLORS.yellow); break;
      case "highlight": pdf.pages().forEach((p) => markup(pdf, p, rest(0), "highlight", COLORS.yellow)); break;
      case "redact": pdf.pages().forEach((p) => redactPage(pdf, p, rest(0), [])); break;
      case "fill": { const miss = fill(pdf, parseValues(rest(0))); if (miss.length) throw new Error(`No form field ${miss.join(", ")}`); break; }
      case "watermark": pdf.pages().forEach((p) => stampText(pdf, p, rest(0), "diagonal", 60, [0.6, 0.6, 0.6], 0.3, helv(true))); break;
      case "numbers": pdf.pages().forEach((p, k, all) => stampText(pdf, p, `${k + 1} / ${all.length}`, "bottom-center", 10, [0, 0, 0])); break;
      case "rotate": { const p = pageOf(a[0]); p.dict.set("Rotate", (pdf.rotation(p) + Number(a[1] ?? 90) + 360) % 360); break; }
      case "delete": { const k = +a[0] - 1; if (!order[k]) throw new Error(`No page ${a[0]}`); order.splice(k, 1); structural = true; break; }
      case "move": { const k = +a[0] - 1, to = +a[1] - 1; if (!order[k] || to < 0 || to >= order.length) throw new Error(`Can't move page ${a[0]} to ${a[1]}`); const [s] = order.splice(k, 1); order.splice(to, 0, s); structural = true; break; }
      case "blank": { const k = +(a[0] === "after" ? a[1] : a[0]); const ref = order[Math.max(0, k - 1)], size = "page" in ref ? shown(pdf.box(ref.page), pdf.rotation(ref.page)) : ref.blank; order.splice(k, 0, { blank: size }); structural = true; break; }
      default: throw new Error(`Unknown command “${cmd}”. ${HELP}`);
    }
  }
  if (!order.length) throw new Error("No pages left");
  if (!structural) return pdfFile(bytesIn(i), "edited", rewrite(pdf));
  order = order.map((s) => ("page" in s ? s : { page: { dict: D({ Type: N("Page"), MediaBox: [0, 0, f2(s.blank[0]), f2(s.blank[1])], Resources: new Map(), Contents: newStream(pdf, "") }) } }));
  return pdfFile(bytesIn(i), "edited", assemble(order.map((s) => ({ pdf, page: (s as { page: Page }).page }))));
}

const TRANS = ["none", "fade", "dissolve", "wipe", "split", "blinds", "box", "glitter", "push", "cover", "uncover", "fly"];
const TRANS_S: Record<string, string> = { fade: "Fade", dissolve: "Dissolve", wipe: "Wipe", split: "Split", blinds: "Blinds", box: "Box", glitter: "Glitter", push: "Push", cover: "Cover", uncover: "Uncover", fly: "Fly" };
const compressLevels: Record<string, ImgJob | null> = { screen: { maxDpi: 72, quality: 55, lossy: true }, ebook: { maxDpi: 150, quality: 70, lossy: true }, printer: { maxDpi: 300, quality: 82, lossy: true }, prepress: { maxDpi: 300, quality: 92, lossy: false }, lossless: null };
const IMG_IN = (name: string, label: string, optional = false) => ({ name, label, kind: "file" as const, accept: "image/*", optional });
const SIGPNG = () => file("sig.png", rasterXObjectPng(), "image/png");
function rasterXObjectPng() { const w = 40, h = 12, data = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([20, 30, 120, Math.abs(y - 6 - Math.round(4 * Math.sin(x / 4))) < 2 ? 255 : 0], (y * w + x) * 4); return encodePNG({ w, h, c: 4, data }); }
const COLOR_IN = (value = "black") => ({ name: "color", kind: "choice" as const, options: Object.keys(COLORS), value });
const formDoc = () => sample("form", ["Form page"], { form: true });
const annotsOf = (p: PDF, i = 0) => p.a(p.pages()[i].dict.get("Annots")).map((a) => p.d(a)!);

export const tools: Tool[] = [
  T("pdf.n-up", "N-up PDF (Pages per Sheet)", "Put 2, 4, 6, 8, 9 or 16 pages on each sheet.", [PDF_IN, { name: "n", label: "Pages per sheet", kind: "choice", options: Object.keys(GRID), value: "4" }, PAPER_IN()],
    (i) => pdfFile(bytesIn(i), `${i.n ?? 4}up`, nUp(open(i), String(i.n ?? "4"), String(i.paper ?? "A4"))),
    () => [[{ pdf: nPages(5), n: "4" }, isPdf((p) => p.pages().length === 2 && texts(p)[0].includes("Page 1") && texts(p)[0].includes("Page 4") && texts(p)[1].includes("Page 5"))],
      [{ pdf: nPages(4), n: "2", paper: "A4" }, isPdf((p) => p.pages().length === 2 && p.box(p.pages()[0])[2] > p.box(p.pages()[0])[3])]]),
  T("pdf.booklet", "PDF Booklet", "Arrange pages two per side for a fold-and-staple booklet (print double-sided, flip on short edge).", [PDF_IN, PAPER_IN()],
    (i) => pdfFile(bytesIn(i), "booklet", booklet(open(i), String(i.paper ?? "A4"))),
    () => [[{ pdf: nPages(4) }, isPdf((p) => p.pages().length === 2 && /Page 4.*Page 1/.test(texts(p)[0].replace(/\n/g, " ")) && /Page 2.*Page 3/.test(texts(p)[1].replace(/\n/g, " ")))],
      [{ pdf: nPages(5) }, isPdf((p) => p.pages().length === 4)]]),
  T("pdf.poster", "Split Pages into Tiles", "Cut each page into an X × Y grid of smaller pages (to print a poster on small paper).", [PDF_IN, { name: "x", label: "Columns", kind: "number", value: 2 }, { name: "y", label: "Rows", kind: "number", value: 2 }],
    (i) => {
      const pdf = open(i), nx = Math.max(1, Math.floor(Number(i.x) || 2)), ny = Math.max(1, Math.floor(Number(i.y) || 2)), items: { pdf: PDF; page: Page }[] = [], tiles: Box[] = [];
      for (const page of pdf.pages()) { const [x0, y0, x1, y1] = pdf.box(page), w = (x1 - x0) / nx, h = (y1 - y0) / ny; for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { items.push({ pdf, page }); tiles.push([x0 + c * w, y1 - (r + 1) * h, x0 + (c + 1) * w, y1 - r * h].map(f2) as Box); } }
      return pdfFile(bytesIn(i), "tiles", assemble(items, {}, (d, k) => { d.set("MediaBox", tiles[k]); for (const b of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) d.delete(b); }));
    },
    () => [[{ pdf: nPages(1), x: 2, y: 2 }, isPdf((p) => p.pages().length === 4 && same(p.box(p.pages()[0]), [0, 396, 306, 792]) && texts(p)[0].includes("Page 1") && !texts(p)[3].includes("Page"))],
      [{ pdf: three(), x: 1, y: 3 }, isPdf((p) => p.pages().length === 9 && same(p.box(p.pages()[8]), [0, 0, 612, 264]) && texts(p)[0].endsWith("Alpha line two") && texts(p)[1] === "" && texts(p)[3].startsWith("Page 2"))]]),
  T("pdf.crop", "Crop PDF Margins", "Trim every page by margins in points: 'all', 'vertical horizontal' or 'top right bottom left'.", [PDF_IN, { name: "margins", value: "36", hint: "e.g. 36 or 20 40 or 10 20 30 40" }, PAGES_IN("")],
    (i) => { const pdf = open(i), m = margins(i.margins), all = pdf.pages(); for (const k of pageList(i.pages, all.length)) all[k].dict.set("CropBox", adjust(pdf.box(all[k]), pdf.rotation(all[k]), m, -1)); return pdfFile(bytesIn(i), "cropped", rewrite(pdf)); },
    () => [[{ pdf: nPages(2), margins: "10 20 30 40" }, isPdf((p) => same(p.box(p.pages()[1]), [40, 30, 592, 782]))], [{ pdf: sample("rot", ["A"], { size: [595.28, 841.89], rotate: 90 }), margins: "10 0 0 0" }, isPdf((p) => p.box(p.pages()[0])[0] === 10)]]),
  T("pdf-margins", "Add Margins to PDF", "Add white space around pages (for binding or notes); content keeps its size.", [PDF_IN, { name: "margins", value: "36", hint: "points: 36, or 20 40, or top right bottom left" }],
    (i) => { const pdf = open(i), m = margins(i.margins); for (const p of pdf.pages()) { const b = adjust(pdf.box(p), pdf.rotation(p), m, 1); p.dict.set("MediaBox", b); p.dict.delete("CropBox"); } return pdfFile(bytesIn(i), "margins", rewrite(pdf)); },
    () => [[{ pdf: nPages(1), margins: "36" }, isPdf((p) => same(p.box(p.pages()[0]), [-36, -36, 648, 828]) && texts(p)[0] === "Page 1")],
      [{ pdf: nPages(1), margins: "10 20" }, isPdf((p) => same(p.box(p.pages()[0]), [-20, -10, 632, 802]))]]),
  T("pdf.resize", "Resize PDF Pages", "Scale every page to a paper size, content scaled to fit and centered.", [PDF_IN, PAPER_IN()],
    (i) => {
      const pdf = open(i), [pw, ph] = paper(String(i.paper ?? "A4"));
      for (const p of pdf.pages()) {
        const b = pdf.box(p), rot = pdf.rotation(p), [dw, dh] = shown(b, rot), land = dw > dh, [W, H] = land ? [Math.max(pw, ph), Math.min(pw, ph)] : [Math.min(pw, ph), Math.max(pw, ph)], [bw, bh] = rot % 180 ? [H, W] : [W, H];
        const m = fit({ box: b, rot: 0 }, 0, 0, bw, bh);
        const c = p.dict.get("Contents"), cur = pdf.r(c);
        p.dict.set("Contents", [newStream(pdf, `q ${cm(m)}`), ...(Array.isArray(cur) ? cur : cur ? [c!] : []), newStream(pdf, "Q")]);
        p.dict.set("MediaBox", [0, 0, f2(bw), f2(bh)]);
        for (const k of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) p.dict.delete(k);
        for (const a of pdf.a(p.dict.get("Annots"))) { const d = pdf.d(a), r = pdf.a(d?.get("Rect")).map((x) => pdf.n(x)); if (d && r.length === 4) d.set("Rect", boxOf(m, r as Box).map(f2)); }
      }
      return pdfFile(bytesIn(i), String(i.paper ?? "A4"), rewrite(pdf));
    },
    () => [[{ pdf: nPages(2), paper: "A4" }, isPdf((p) => same(p.box(p.pages()[0]), [0, 0, 595.28, 841.89]) && titles(p)[1] === "Page 2")], [{ pdf: sample("wide", ["Wide"], { size: [800, 400] }), paper: "Letter" }, isPdf((p) => same(p.box(p.pages()[0]), [0, 0, 792, 612]))]]),
  T("pdf.remove-blank", "Remove Blank PDF Pages", "Drop pages that are (almost) empty, e.g. backs of duplex scans. Pages with visible text stay; ink is measured from drawings and image pixels.", [PDF_IN, { name: "threshold", label: "Max ink (per mille)", kind: "number", value: 2 }],
    (i) => {
      const pdf = open(i), t = Number(i.threshold ?? 2), keep = pdf.pages().filter((p) => inkPerMille(pdf, p) > t);
      if (!keep.length) throw new Error("Every page looks blank");
      return pdfFile(bytesIn(i), "no-blanks", assemble(keep.map((page) => ({ pdf, page }))));
    },
    () => [[{ pdf: sample("blanks", ["One", "two", "Three", "four"], { blank: [1, 3] }) }, isPdf((p) => same(titles(p), ["One", "Three"]))],
      [{ pdf: sample("imgblank", ["Pic", "", "x"], { image: "jpeg", blank: [1] }), threshold: 2 }, isPdf((p) => p.pages().length === 2)]]),
  T("pdf.clean", "Clean / Compact PDF", "Rewrite losslessly: drop unused objects, merge duplicates, compress streams and objects.", [PDF_IN],
    (i) => pdfFile(bytesIn(i), "clean", rewrite(open(i), { dedupe: true, streams: "recompress", objstm: true })),
    () => [[{ pdf: file("dup.pdf", assemble([PDF.load(three().data), PDF.load(three().data)].flatMap((pdf) => pdf.pages().map((page) => ({ pdf, page })))), "application/pdf") }, (o) => { const p = asPdf(o); return p.maxNum < PDF.load(assemble([PDF.load(three().data), PDF.load(three().data)].flatMap((pdf) => pdf.pages().map((page) => ({ pdf, page }))))).maxNum && texts(p)[4].includes("Bravo"); }],
      [{ pdf: three() }, (o) => isBytes(o) && new TextDecoder("latin1").decode(o.data).includes("/ObjStm") && same(titles(asPdf(o)), ["Page 1", "Page 2", "Page 3"])]]),
  T("pdf.compress", "Compress PDF", "Shrink a PDF: downsample and re-encode big images for the level, plus lossless cleanup.", [PDF_IN, { name: "level", kind: "choice", options: Object.keys(compressLevels), value: "ebook" }],
    (i) => { const pdf = open(i), job = compressLevels[String(i.level ?? "ebook")]; if (job) reworkImages(pdf, job); return pdfFile(bytesIn(i), "compressed", rewrite(pdf, { dedupe: true, streams: "recompress", objstm: true })); },
    () => [[{ pdf: sample("hidpi", ["Photo"], { image: "jpeg", small: true }), level: "screen" }, isPdf((p) => { const im = placedImages(p)[0]; return im.w === 32 && im.h === 24 && titles(p)[0] === "Photo"; })],
      [{ pdf: three(), level: "lossless" }, isPdf((p) => same(titles(p), ["Page 1", "Page 2", "Page 3"]))]]),
  T("pdf.decompress", "Decompress PDF", "Rewrite with all streams uncompressed, to read its internals in a text editor.", [PDF_IN],
    (i) => pdfFile(bytesIn(i), "decompressed", rewrite(open(i), { streams: "decompress" })),
    () => [[{ pdf: three() }, (o) => isBytes(o) && new TextDecoder("latin1").decode(o.data).includes("(Alpha line one) Tj") && titles(asPdf(o))[2] === "Page 3"],
      [{ pdf: sample("img", ["With image"], { image: "png" }) }, (o) => isBytes(o) && new TextDecoder("latin1").decode(o.data).includes("(With image) Tj") && placedImages(asPdf(o)).length === 1]]),
  T("pdf.strip-meta", "Remove PDF Metadata", "Strip the document info (title, author, software…) and XMP metadata.", [PDF_IN],
    (i) => {
      const pdf = open(i);
      for (const n of pdf.xref.keys()) { const o = pdf.get(n), d = o instanceof Stream ? o.dict : o instanceof Map ? o : undefined; if (d && !isName(d.get("Type"), "Metadata")) { d.delete("Metadata"); d.delete("PieceInfo"); } }
      pdf.root.delete("Metadata");
      return pdfFile(bytesIn(i), "clean", rewrite(pdf, { noInfo: true }));
    },
    () => [[{ pdf: three() }, isPdf((p) => !p.info && !p.root.has("Metadata") && titles(p)[0] === "Page 1")],
      [{ pdf: sample("meta-att", ["Doc"], { attach: true }) }, isPdf((p) => !p.info && attachments(p).length === 1)]]),
  T("optimize-embedded-pdf-images", "Optimize embedded PDF images", "Downsample images above a DPI and re-encode them (JPEG quality) when that's smaller.", [PDF_IN, { name: "dpi", label: "Max DPI", kind: "number", value: 150 }, { name: "quality", label: "JPEG quality", kind: "number", value: 75 }, { name: "lossy", label: "Allow JPEG for non-JPEG images", kind: "bool", value: true }],
    (i) => { const pdf = open(i), n = reworkImages(pdf, { maxDpi: Number(i.dpi) || undefined, quality: Math.min(95, Math.max(10, Number(i.quality) || 75)), lossy: i.lossy !== false }); return n ? pdfFile(bytesIn(i), "optimized", rewrite(pdf, { dedupe: true, streams: "recompress" })) : "Images are already optimal; nothing to change."; },
    () => [[{ pdf: sample("hidpi", ["Photo"], { image: "jpeg", small: true }), dpi: 72, quality: 70 }, isPdf((p) => placedImages(p)[0].w === 32)], [{ pdf: sample("hidpi-png", ["Png"], { image: "png", small: true }), dpi: 72, lossy: false }, isPdf((p) => { const im = placedImages(p)[0]; return im.w === 32 && isName(im.dict.get("Filter"), "FlateDecode"); })]]),
  T("pdf.grayscale", "PDF to Grayscale", "Convert colours, drawings and images to gray.", [PDF_IN],
    (i) => { const pdf = open(i); grayscale(pdf); return pdfFile(bytesIn(i), "gray", rewrite(pdf)); },
    () => [[{ pdf: sample("colorful", ["Color"], { color: true, image: "jpeg" }) }, isPdf((p) => { const c = new TextDecoder("latin1").decode(p.contents(p.pages()[0])); const im = placedImages(p)[0]; return !/ (rg|RG|k|K)\n/.test(c) && / g\n/.test(c) && isName(im.dict.get("ColorSpace"), "DeviceGray") && titles(p)[0] === "Color"; })],
      [{ pdf: sample("img", ["With image"], { image: "png" }) }, isPdf((p) => { const im = placedImages(p)[0]; return imageRaster(p, im.s!, im.res)?.c === 1; })]]),

  T("pdf.stamp", "Stamp PDF (page numbers, header/footer, Bates, date)", "Write text on every page. Tokens: {n} page, {total} pages, {date} today, {bates} start+n−1 (6 digits).",
    [PDF_IN, { name: "text", value: "{n} / {total}" }, { name: "position", kind: "choice", options: POS, value: "bottom-center" }, { name: "size", kind: "number", value: 10 }, { name: "start", label: "Bates start", kind: "number", value: 1 }, COLOR_IN(), PAGES_IN("")],
    (i) => {
      const pdf = open(i), all = pdf.pages(), size = Number(i.size) || 10, start = Number(i.start ?? 1), pos = String(i.position ?? "bottom-center");
      for (const k of pageList(i.pages, all.length)) stampText(pdf, all[k], tokens(String(i.text ?? "{n} / {total}"), k + 1, all.length, start), pos, size, rgb(i.color));
      return pdfFile(bytesIn(i), "stamped", rewrite(pdf));
    },
    () => [[{ pdf: three(), text: "{n} / {total}" }, isPdf((p) => texts(p).every((t, k) => t.includes(`${k + 1} / 3`)))], [{ pdf: three(), text: "DOC-{bates}", position: "top-right", start: 100 }, isPdf((p) => texts(p)[2].includes("DOC-000102"))]]),
  T("pdf.overlay", "Overlay / Watermark PDF", "Draw page 1 of a stamp PDF on every page (over or under the content), scaled to fit.",
    [PDF_IN, { name: "stamp", label: "Stamp PDF", kind: "file", accept: "application/pdf" }, { name: "under", label: "Put it underneath (letterhead)", kind: "bool", value: false }],
    (i) => {
      const pdf = open(i), st = open(i, "stamp"), sp = st.pages()[0], copy = adopt(pdf, st), box = st.box(sp);
      const form = pdf.add(new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: [...box], Resources: copy(sp.dict.get("Resources") ?? new Map()), Filter: N("FlateDecode") }), deflate(st.contents(sp))));
      for (const p of pdf.pages()) { const d = toShown(pdf, p), name = addRes(pdf, p, "XObject", "UtOv", form); addContent(pdf, p, `${d.pre} ${cm(fit({ box, rot: st.rotation(sp) }, 0, 0, d.w, d.h))} /${name} Do`, i.under === true); }
      return pdfFile(bytesIn(i), "overlaid", rewrite(pdf));
    },
    () => [[{ pdf: three(), stamp: sample("stamp", ["CONFIDENTIAL"]) }, isPdf((p) => texts(p).every((t) => t.includes("CONFIDENTIAL")) && texts(p)[1].includes("Bravo"))], [{ pdf: three(), stamp: sample("stamp", ["CONFIDENTIAL"]), under: true }, isPdf((p) => texts(p)[0].includes("CONFIDENTIAL"))]]),
  T("annotate-pdf", "Annotate PDF", "Add a sticky-note comment at a spot on a page (points from the top-left).",
    [PDF_IN, { name: "page", kind: "number", value: 1 }, { name: "x", kind: "number", value: 36 }, { name: "y", kind: "number", value: 36 }, { name: "text", label: "Comment", kind: "long" }, COLOR_IN("yellow")],
    (i) => { const pdf = open(i); if (!String(i.text ?? "").trim()) throw new Error("Write the comment"); stickyNote(pdf, pageAt(pdf, i.page), Number(i.x ?? 36), Number(i.y ?? 36), String(i.text), rgb(i.color, "yellow")); return pdfFile(bytesIn(i), "annotated", rewrite(pdf)); },
    () => [[{ pdf: three(), page: 2, text: "Check this" }, isPdf((p) => { const a = annotsOf(p, 1)[0]; return isName(a.get("Subtype"), "Text") && textOf(a.get("Contents")) === "Check this"; })],
      [{ pdf: three(), page: 1, x: 100, y: 200, text: "Note", color: "blue" }, isPdf((p) => annotsOf(p, 0).length === 1 && !annotsOf(p, 1).length && !same(p.a(annotsOf(p, 0)[0].get("C")), [1, 1, 0]))]]),
  T("pdf-annotate", "PDF Annotator", "Highlight, underline, strike out or squiggle every match of some text, with an optional comment.",
    [PDF_IN, { name: "find", label: "Text to mark" }, { name: "kind", kind: "choice", options: Object.keys(MARKUP), value: "highlight" }, { name: "comment", kind: "long" }, COLOR_IN("yellow")],
    (i) => {
      const pdf = open(i), q = String(i.find ?? "").trim();
      if (!q) throw new Error("Say which text to mark");
      const n = pdf.pages().reduce((a, p) => a + markup(pdf, p, q, String(i.kind ?? "highlight"), rgb(i.color, "yellow"), String(i.comment ?? "")), 0);
      if (!n) throw new Error(`“${q}” wasn't found`);
      return pdfFile(bytesIn(i), "marked", rewrite(pdf));
    },
    () => [[{ pdf: three(), find: "line" }, isPdf((p) => { const a = annotsOf(p); return a.length === 2 && a.every((x) => isName(x.get("Subtype"), "Highlight") && p.a(x.get("QuadPoints")).length === 8); })], [{ pdf: three(), find: "bravo text", kind: "underline", comment: "fix" }, isPdf((p) => isName(annotsOf(p, 1)[0].get("Subtype"), "Underline") && textOf(annotsOf(p, 1)[0].get("Contents")) === "fix")]]),
  T("pdf.flatten", "Flatten PDF Forms", "Bake form fields and annotations into the page so they can't be changed.", [PDF_IN],
    (i) => { const pdf = open(i); flatten(pdf); return pdfFile(bytesIn(i), "flat", rewrite(pdf)); },
    () => [[{ pdf: formDoc() }, isPdf((p) => !p.root.has("AcroForm") && !p.pages()[0].dict.has("Annots") && texts(p)[0].includes("old"))], [{ pdf: sample("note", ["Noted"], { note: true }) }, isPdf((p) => !p.pages()[0].dict.has("Annots") && !!p.d(p.resources(p.pages()[0]).get("XObject"))?.has("UtFl0"))]]),
  T("fill-pdf-forms", "Fill PDF forms", "Fill form fields: one name=value per line (or JSON). Leave empty to list the fields.", [PDF_IN, { name: "values", kind: "long", hint: "name=Jane Doe\nagree=yes" }, { name: "flatten", label: "Flatten afterwards", kind: "bool", value: false }],
    (i) => {
      const pdf = open(i), v = parseValues(i.values);
      if (!Object.keys(v).length) { const fs = fields(pdf); return fs.length ? fs.map((f) => `${f.name} (${f.kind}${f.kind === "checkbox" || f.kind === "radio" ? `: ${[...new Set(f.widgets.flatMap((w) => onStates(pdf, w)))].join("/")}/Off` : ""}) = ${fieldValue(pdf, f) || "(empty)"}`).join("\n") : "This PDF has no form fields."; }
      const miss = fill(pdf, v);
      if (miss.length) throw new Error(`No such field or option: ${miss.join(", ")}`);
      if (i.flatten) flatten(pdf);
      return pdfFile(bytesIn(i), "filled", rewrite(pdf));
    },
    () => [[{ pdf: formDoc(), values: "name=Jane Doe\nagree=yes" }, isPdf((p) => { const fs = fields(p); return fieldValue(p, fs[0]) === "Jane Doe" && fieldValue(p, fs[1]) === "Yes" && isName(fs[1].widgets[0].get("AS"), "Yes"); })],
      [{ pdf: formDoc() }, "name (text) = old\nagree (checkbox: Yes/Off) = Off"], [{ pdf: formDoc(), values: '{"name":"Zed"}', flatten: true }, isPdf((p) => texts(p)[0].includes("Zed") && !p.root.has("AcroForm"))]]),
  T("pdf-sign", "Sign PDF", "Place your signature (typed, a picture of it, or both) with the date on a page.",
    [PDF_IN, { name: "name", label: "Your name" }, IMG_IN("image", "Signature image (optional)", true), { name: "page", value: "z", hint: "page number, z = last" }, { name: "position", kind: "choice", options: ["bottom-right", "bottom-left", "bottom-center", "top-right", "top-left"], value: "bottom-right" }, { name: "date", label: "Add date", kind: "bool", value: true }],
    (i) => { const pdf = open(i), name = String(i.name ?? "").trim(), image = isBytes(i.image) ? i.image.data : undefined; if (!name && !image) throw new Error("Type your name or choose a signature image"); signature(pdf, pageAt(pdf, i.page ?? "z"), { name: name || undefined, image, pos: String(i.position ?? "bottom-right"), date: i.date !== false }); return pdfFile(bytesIn(i), "signed", rewrite(pdf)); },
    () => [[{ pdf: three(), name: "Ada Lovelace" }, isPdf((p) => texts(p)[2].includes("Ada Lovelace") && texts(p)[2].includes("Signed by Ada Lovelace") && !texts(p)[0].includes("Ada"))], [{ pdf: three(), name: "Bo", page: "1", position: "top-left", date: false }, isPdf((p) => texts(p)[0].includes("Bo") && !texts(p)[0].includes("Signed"))],
      [{ pdf: three(), image: SIGPNG(), page: "2" }, isPdf((p) => placedImages(p, [1]).length === 1 && placedImages(p, [0]).length === 0 && texts(p)[1].includes("Signed "))],
      [{ pdf: three(), name: "Ada", image: SIGPNG() }, isPdf((p) => placedImages(p, [2]).length === 1 && texts(p)[2].includes("Signed by Ada"))]]),
  T("place-a-visible-signature", "Place a visible signature", "Put a signature image on a page at a position (points from the top-left).",
    [PDF_IN, IMG_IN("image", "Signature image"), { name: "page", kind: "number", value: 1 }, { name: "x", kind: "number", value: 72 }, { name: "y", kind: "number", value: 650 }, { name: "width", kind: "number", value: 150 }],
    (i) => { const pdf = open(i); if (!isBytes(i.image)) throw new Error("Choose the signature image"); signature(pdf, pageAt(pdf, i.page), { image: i.image.data, x: Number(i.x ?? 72), y: Number(i.y ?? 650), width: Number(i.width) || 150 }); return pdfFile(bytesIn(i), "signed", rewrite(pdf)); },
    () => [[{ pdf: three(), image: SIGPNG(), page: 2, x: 100, y: 600, width: 120 }, isPdf((p) => { const m = placedImages(p, [1])[0]; return !!m && Math.round(m.placedW) === 120 && placedImages(p, [0]).length === 0; })],
      [{ pdf: three(), image: SIGPNG(), page: 1, x: 72, y: 72, width: 60 }, isPdf((p) => { const m = placedImages(p, [0])[0]; return !!m && Math.round(m.placedW) === 60 && Math.round(m.placedH) === 18; })]]),
  T("pdf.redact", "Redact PDF (true removal)", "Remove matching text and anything inside boxes from the file itself, and black them out. Drawings under boxes are covered, not removed.",
    [PDF_IN, { name: "find", label: "Text to remove", hint: "case-insensitive, all pages" }, { name: "boxes", kind: "long", hint: "page:x0,y0,x1,y1 in points from the top-left; ';' between boxes; * = every page" }],
    (i) => {
      const pdf = open(i), q = String(i.find ?? "").trim(), boxes = parseBoxes(i.boxes, pdf);
      if (!q && !boxes.size) throw new Error("Give text to find or boxes to remove");
      const n = pdf.pages().reduce((a, p, k) => a + redactPage(pdf, p, q, boxes.get(k) ?? []), 0);
      if (!n) throw new Error(`Nothing matched${q ? ` “${q}”` : ""}`);
      return pdfFile(bytesIn(i), "redacted", rewrite(pdf, { dedupe: true }));
    },
    () => [[{ pdf: three(), find: "bravo" }, isPdf((p) => { const t = texts(p)[1], raw = new TextDecoder("latin1").decode(p.bytes); return !/bravo/i.test(t) && t.includes("text here") && !/Bravo/.test(raw); })],
      [{ pdf: three(), boxes: "1:60,125,500,145" }, isPdf((p) => same(texts(p)[0].split("\n"), ["Page 1", "Alpha line two"]))],
      [{ pdf: sample("img", ["With image"], { image: "png" }), boxes: "1:60,380,250,500" }, isPdf((p) => { const im = placedImages(p)[0]; const r = imageRaster(p, im.s!, im.res)!; return r.data[(24 * 64 + 32) * 3] === 0; })]]),
  T("pdf-editor", "PDF Editor", "Edit with simple commands, one per line: add text, images, signatures, notes; fill forms; reorder, rotate, delete pages; redact.",
    [PDF_IN, { name: "script", label: "Commands", kind: "long", hint: HELP }, IMG_IN("image", "Image (for image/sign)", true)],
    (i) => runScript(i),
    () => [[{ pdf: three(), script: "image 2 100 200 80\nsign 3 Ada", image: SIGPNG() }, isPdf((p) => placedImages(p, [1]).length === 1 && Math.round(placedImages(p, [1])[0].placedW) === 80 && placedImages(p, [2]).length === 1 && texts(p)[2].includes("Ada"))],
      [{ pdf: three(), script: "text 1 72 300 Hello there\nrotate 2 90\nmove 3 1\ndelete 2" }, isPdf((p) => same(titles(p), ["Page 3", "Page 2"]) && p.rotation(p.pages()[1]) === 90)],
      [{ pdf: three(), script: "text 1 72 300 Added words\nredact Alpha line two" }, isPdf((p) => texts(p)[0].includes("Added words") && !texts(p)[0].includes("Alpha line two"))]]),
  T("pdf-studio", "PDF Studio", "Organize, annotate, sign and watermark in one go, with one command per line.",
    [PDF_IN, { name: "script", label: "Commands", kind: "long", hint: HELP, value: "numbers\nwatermark DRAFT" }, IMG_IN("image", "Image (for image/sign, optional)", true)],
    (i) => runScript(i),
    () => [[{ pdf: three(), script: "numbers\nwatermark DRAFT\nnote 1 50 50 Review\nblank after 3\nsign 3 Ada" }, isPdf((p) => p.pages().length === 4 && texts(p)[0].includes("DRAFT") && texts(p)[0].includes("1 / 3") && texts(p)[2].includes("Ada") && annotsOf(p).length === 1)],
      [{ pdf: three(), script: "delete 2\nrotate 1 180" }, isPdf((p) => same(titles(p), ["Page 1", "Page 3"]) && p.rotation(p.pages()[0]) === 180)],
      [{ pdf: three(), script: "image 1 100 200 60", image: SIGPNG() }, isPdf((p) => placedImages(p, [0]).length === 1)]]),
  T("pdf-presentation", "PDF Presentation Mode", "Make the PDF open full-screen as a slideshow, with transitions and optional auto-advance.",
    [PDF_IN, { name: "transition", kind: "choice", options: TRANS, value: "fade" }, { name: "seconds", label: "Auto-advance after (s, 0 = manual)", kind: "number", value: 0 }, { name: "speed", label: "Transition length (s)", kind: "number", value: 1 }],
    (i) => {
      const pdf = open(i), t = String(i.transition ?? "fade"), secs = Number(i.seconds) || 0;
      pdf.root.set("PageMode", N("FullScreen")); pdf.root.set("ViewerPreferences", D({ NonFullScreenPageMode: N("UseNone") }));
      for (const p of pdf.pages()) { if (t !== "none") p.dict.set("Trans", D({ Type: N("Trans"), S: N(TRANS_S[t] ?? "Fade"), D: Number(i.speed) || 1 })); else p.dict.delete("Trans"); if (secs > 0) p.dict.set("Dur", secs); else p.dict.delete("Dur"); }
      return pdfFile(bytesIn(i), "slides", rewrite(pdf));
    },
    () => [[{ pdf: three(), transition: "wipe", seconds: 5 }, isPdf((p) => isName(p.root.get("PageMode"), "FullScreen") && isName(p.d(p.pages()[1].dict.get("Trans"))!.get("S"), "Wipe") && p.n(p.pages()[2].dict.get("Dur")) === 5)],
      [{ pdf: three(), transition: "none" }, isPdf((p) => isName(p.root.get("PageMode"), "FullScreen") && !p.pages()[0].dict.has("Dur") && !p.pages()[0].dict.has("Trans"))]]),
  T("pdf-size-analyzer", "PDF Size Analyzer", "See what makes a PDF big: images, fonts, page content, attachments — and the heaviest objects and pages.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    (i) => sizeReport(open(i)),
    () => [[{ pdf: sample("img", ["With image"], { image: "png" }) }, (o) => /Images: [\d.]+ (B|KB)/.test(String(o)) && String(o).includes("Page content") && String(o).includes("Largest objects")],
      [{ pdf: three() }, (o) => String(o).includes("(3 pages)") && /Fonts: \d+ B/.test(String(o))]]),
  T("pdf-color-space", "PDF Color Space Inspector", "Colour spaces of images (RGB, CMYK, gray…), colours used by drawings, annotation types and output intents.", [PDF_IN],
    (i) => {
      const pdf = open(i), lines: string[] = [], ops = new Map<string, number>(), annots = new Map<string, number>();
      for (const m of placedImages(pdf)) { const cs = colorSpace(pdf, m.dict.get("ColorSpace") ?? m.dict.get("CS"), m.res); lines.push(`page ${m.page} image /${m.name} ${m.w}×${m.h}: ${m.dict.get("ImageMask") === true ? "stencil mask" : cs.kind === "ICCBased" ? `ICC profile (${cs.n === 4 ? "CMYK" : cs.n === 1 ? "gray" : "RGB"})` : cs.kind === "Indexed" ? `Indexed over ${cs.base?.kind}` : cs.kind}`); }
      const kind: Record<string, string> = { rg: "RGB", RG: "RGB", k: "CMYK", K: "CMYK", g: "gray", G: "gray" };
      pdf.pages().forEach((p) => {
        interpret(pdf, parseContent(pdf.contents(p)), pdf.resources(p), [1, 0, 0, 1, 0, 0], {});
        for (const o of parseContent(pdf.contents(p))) { const k = kind[o.op] ?? (o.op === "cs" || o.op === "CS" ? colorSpace(pdf, o.args[0], pdf.resources(p)).kind : undefined); if (k) ops.set(k, (ops.get(k) ?? 0) + 1); }
        for (const a of pdf.a(p.dict.get("Annots"))) { const s = nm(pdf.d(a)?.get("Subtype")) ?? "?"; annots.set(s, (annots.get(s) ?? 0) + 1); }
      });
      const oi = pdf.a(pdf.root.get("OutputIntents")).map((x) => textOf(pdf.r(pdf.d(x)?.get("OutputConditionIdentifier"))) || nm(pdf.d(x)?.get("S")) || "?");
      return [`Images (${lines.length}):`, ...(lines.length ? lines.map((l) => "  " + l) : ["  none"]), `Drawing colours: ${ops.size ? [...ops].map(([k, v]) => `${k.replace("Device", "")} ×${v}`).join(", ") : "none set (default black)"}`, `Annotations: ${annots.size ? [...annots].map(([k, v]) => `${k} ×${v}`).join(", ") : "none"}`, `Output intents: ${oi.length ? oi.join(", ") : "none"}`].join("\n");
    },
    () => [[{ pdf: sample("colorful", ["Color"], { color: true, image: "jpeg" }) }, (o) => String(o).includes("image /Im1 64×48: DeviceRGB") && String(o).includes("RGB ×2") && String(o).includes("CMYK ×1")],
      [{ pdf: three() }, (o) => !String(o).includes("CMYK") && String(o).includes("Output intents: none")]]),
];

/** Deep-copy objects of `src` into `dst` (new object numbers in dst). */
export function adopt(dst: PDF, src: PDF): (o: Obj | undefined) => Obj {
  const map = new Map<number, Ref>(), queue: [number, Ref][] = [];
  const clone = (o: Obj): Obj => {
    if (o instanceof Ref) { let r = map.get(o.n); if (!r) { r = dst.add(null); map.set(o.n, r); queue.push([o.n, r]); } return r; }
    if (Array.isArray(o)) return o.map(clone);
    if (o instanceof Map) return new Map([...o].map(([k, v]) => [k, clone(v)]));
    if (o instanceof Stream) return new Stream(clone(o.dict) as Dict, o.raw);
    return o;
  };
  return (o) => { const out = clone(o ?? null); while (queue.length) { const [n, r] = queue.pop()!; dst.cache.set(r.n, clone(src.get(n))); } return out; };
}
