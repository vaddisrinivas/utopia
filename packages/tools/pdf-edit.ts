// PDF tools that change pages: imposition (n-up, booklet, poster), boxes (crop, resize, margins), overlays (stamps,
// watermarks, signatures, notes, highlights), forms (fill, flatten), redaction, grayscale, compression and cleanup.
// pdf-lib edits and draws; pdf.js finds text and decodes images. Ours: the content-stream rewrites (redaction, gray).
import { UserError } from "@utopia/util/say";
import { encode as pngEncode } from "fast-png";
import {
  concatTransformationMatrix, degrees, drawObject, PDFArray, PDFBool, PDFCheckBox, PDFDict, PDFDocument, PDFDropdown, PDFHexString, PDFName, PDFNumber, PDFOptionList, PDFRadioGroup, PDFRawStream, PDFRef, PDFStream, PDFString,
  PDFTextField, fill as fillOp, popGraphicsState, pushGraphicsState, rectangle, setFillingGrayscaleColor, setGraphicsState, rgb as pdfRgb, StandardFontEmbedder, StandardFonts, type PDFField, type PDFFont, type PDFObject, type PDFPage,
} from "@cantoo/pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { encodeJpeg } from "./image-jpeg";
import { file, isBytes, type Bytes, type Inputs, type Tool } from "./kit";
import { arr, asPdf, box, bytesIn, contents, decoded, dict, get, isPdf, latin1, lines, mul, name, nums, open, ops, PAGES_IN, PAPER_IN, PDF_IN, pageImages, pageList, paper, pdfFile, placedImages, reader, resEntries, resources, rot, same, save, setContents, strBytes, strOf, T, unops, walk, type Line, type Mat, type Op, type Raster } from "./pdf-kit";
import { I, pages as nPages, sample, three } from "./pdf-fixtures";
import { embedImage, winSafe } from "./pdf-make";

// ---- geometry: "display" space is the page as a viewer shows it (crop box, /Rotate applied), origin bottom-left, y up
type Box = [number, number, number, number];
const f2 = (n: number) => +n.toFixed(2);
const apply = (m: Mat, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const invert = (m: Mat): Mat => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const boxOf = (m: Mat, b: number[]): Box => { const p = [apply(m, b[0], b[1]), apply(m, b[2], b[3]), apply(m, b[0], b[3]), apply(m, b[2], b[1])]; return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]; };
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** Page → display matrix and the displayed size. */
function view(p: PDFPage) {
  const [x0, y0, x1, y1] = box(p), r = rot(p), w = x1 - x0, h = y1 - y0;
  const m: Mat = r === 90 ? [0, -1, 1, 0, -y0, x1] : r === 180 ? [-1, 0, 0, -1, x1, y1] : r === 270 ? [0, 1, -1, 0, y1, -x0] : [1, 0, 0, 1, -x0, -y0];
  return { m, w: r % 180 ? h : w, h: r % 180 ? w : h };
}
/** Draw in display coordinates. */
function shown(p: PDFPage, draw: (w: number, h: number) => void) {
  const v = view(p);
  p.pushOperators(pushGraphicsState(), concatTransformationMatrix(...invert(v.m)));
  draw(v.w, v.h);
  p.pushOperators(popGraphicsState());
}
const pageAt = (doc: PDFDocument, n: unknown) => doc.getPage(pageList(String(n ?? "1") || "1", doc.getPageCount())[0]);
const fontCache = new WeakMap<PDFDocument, Map<string, Promise<PDFFont>>>();
const font = (doc: PDFDocument, f: StandardFonts = StandardFonts.Helvetica) => { const m = fontCache.get(doc) ?? new Map(); fontCache.set(doc, m); if (!m.has(f)) m.set(f, doc.embedFont(f)); return m.get(f)!; };
const COLORS: Record<string, [number, number, number]> = { black: [0, 0, 0], gray: [0.5, 0.5, 0.5], red: [0.85, 0.1, 0.1], blue: [0.1, 0.25, 0.85], green: [0.1, 0.6, 0.2], yellow: [1, 0.85, 0], orange: [1, 0.55, 0], pink: [1, 0.4, 0.7] };
const color = (v: unknown, d = "black") => { const s = String(v ?? d).trim().toLowerCase(), m = /^#?([0-9a-f]{6})$/.exec(s); return m ? [0, 2, 4].map((o) => parseInt(m[1].slice(o, o + 2), 16) / 255) as [number, number, number] : COLORS[s] ?? COLORS[d]; };
const pdfColor = (c: number[]) => pdfRgb(c[0], c[1], c[2]);
const pdfStr = (s: string) => PDFHexString.fromText(s);
const annot = (doc: PDFDocument, p: PDFPage, o: Record<string, unknown>) => p.node.addAnnot(doc.context.register(doc.context.obj({ Type: "Annot", F: 4, P: p.ref, M: PDFString.fromDate(new Date()), T: pdfStr("Utopia"), ...o } as never)));
const apForm = (doc: PDFDocument, bbox: number[], content: string, res?: Record<string, unknown>) => doc.context.register(doc.context.stream(content, { Type: "XObject", Subtype: "Form", BBox: bbox.map(f2), ...(res && { Resources: res }) } as never));

// ---- text search on pdf.js lines (user space): one box per match per line
function findBoxes(ls: Line[], query: string): Box[] {
  const q = query.toLowerCase().replace(/\s+/g, " ").trim(), out: Box[] = [];
  if (!q) return out;
  for (const l of ls) {
    let s = "";
    const at: [number, number, Line["items"][number]][] = [];
    l.items.forEach((it, j) => {
      const prev = l.items[j - 1];
      if (prev && it.x - (prev.x + prev.w) > it.size * 0.15 && !s.endsWith(" ")) { s += " "; at.push([prev.x + prev.w, it.x, it]); }
      [...it.str].forEach((c, n, all) => { const ch = /\s/.test(c) ? " " : c.toLowerCase(); if (ch === " " && s.endsWith(" ")) return; s += ch; at.push([it.x + (it.w * n) / all.length, it.x + (it.w * (n + 1)) / all.length, it]); });
    });
    for (let k = s.indexOf(q); k >= 0; k = s.indexOf(q, k + q.length)) { const seg = at.slice(k, k + q.length), it = seg[0][2]; out.push([seg[0][0], it.y - it.size * 0.23, seg[seg.length - 1][1], it.y + it.size * 0.82]); }
  }
  return out;
}
const pageLines = async (js: PDFDocumentProxy, k: number) => lines(await js.getPage(k + 1));

// ---- imposition
const GRID: Record<string, [number, number, boolean]> = { "2": [2, 1, true], "4": [2, 2, false], "6": [3, 2, true], "8": [4, 2, true], "9": [3, 3, false], "16": [4, 4, false] };
/** Draw page k of src fitted (and turned as displayed) into the cell x, y, w, h of `to`. */
async function place(out: PDFDocument, to: PDFPage, src: PDFDocument, k: number, x: number, y: number, w: number, h: number) {
  const sp = src.getPage(k), [l, b, r, t] = box(sp), e = await out.embedPage(sp, { left: l, bottom: b, right: r, top: t }), a = rot(sp), [dw, dh] = a % 180 ? [e.height, e.width] : [e.width, e.height];
  const s = Math.min(w / dw, h / dh), X = x + (w - dw * s) / 2, Y = y + (h - dh * s) / 2;
  const [ox, oy] = a === 90 ? [X, Y + e.width * s] : a === 180 ? [X + e.width * s, Y + e.height * s] : a === 270 ? [X + e.height * s, Y] : [X, Y];
  to.drawPage(e, { x: ox, y: oy, xScale: s, yScale: s, rotate: degrees(-a) });
}
async function nUp(src: PDFDocument, n: string, paperName: string) {
  const [cols, rows, land] = GRID[n] ?? GRID["4"], [W, H] = paper(paperName, land), out = await PDFDocument.create(), M = 18, G = 6, count = src.getPageCount(), per = cols * rows;
  const cw = (W - 2 * M - (cols - 1) * G) / cols, ch = (H - 2 * M - (rows - 1) * G) / rows;
  for (let s = 0; s < count; s += per) {
    const pg = out.addPage([W, H]);
    for (let k = s; k < Math.min(count, s + per); k++) { const c = (k - s) % cols, r = Math.floor((k - s) / cols); await place(out, pg, src, k, M + c * (cw + G), H - M - (r + 1) * ch - r * G, cw, ch); }
  }
  return save(out);
}
async function booklet(src: PDFDocument, paperName: string) {
  const n = src.getPageCount(), N4 = Math.ceil(n / 4) * 4, [W, H] = paper(paperName, true), out = await PDFDocument.create();
  const side = async (l: number, r: number) => { const pg = out.addPage([W, H]); for (const [k, idx] of [l, r].entries()) if (idx < n) await place(out, pg, src, idx, (k * W) / 2, 0, W / 2, H); };
  for (let s = 0; s < N4 / 4; s++) { await side(N4 - 1 - 2 * s, 2 * s); await side(2 * s + 1, N4 - 2 - 2 * s); }
  return save(out);
}
/** "36" | "20 40" | "10 20 30 40" (top right bottom left, as CSS) → [top, right, bottom, left]. */
function margins(spec: unknown): [number, number, number, number] {
  const v = String(spec ?? "").trim().split(/[\s,]+/).filter(Boolean).map(Number);
  if (!v.length || v.some((x) => !Number.isFinite(x))) throw new UserError("Give margins in points: 36, or 20 40, or 10 20 30 40");
  return v.length === 1 ? [v[0], v[0], v[0], v[0]] : v.length === 2 ? [v[0], v[1], v[0], v[1]] : v.length === 3 ? [v[0], v[1], v[2], v[1]] : [v[0], v[1], v[2], v[3]];
}
/** Grow (sign 1) or shrink (sign -1) a page box by displayed-side margins, honoring rotation. */
function adjust(b: number[], r: number, [t, ri, bo, l]: number[], s: number): Box {
  const [x0, y0, x1, y1] = b;
  const m = r === 90 ? [x0 - s * t, y0 - s * l, x1 + s * bo, y1 + s * ri] : r === 180 ? [x0 - s * ri, y0 - s * t, x1 + s * l, y1 + s * bo] : r === 270 ? [x0 - s * bo, y0 - s * ri, x1 + s * t, y1 + s * l] : [x0 - s * l, y0 - s * bo, x1 + s * ri, y1 + s * t];
  if (m[2] - m[0] < 1 || m[3] - m[1] < 1) throw new UserError("Margins are larger than the page");
  return m.map(f2) as Box;
}
const setBox = (p: PDFPage, k: string, b: number[] | undefined) => (b ? p.node.set(PDFName.of(k), p.doc.context.obj(b.map(f2))) : p.node.delete(PDFName.of(k)));
/** Wrap the page's content in q <cm> … Q. */
function wrapContent(doc: PDFDocument, p: PDFPage, m: Mat) {
  const c = doc.context, s = (t: string) => c.register(c.stream(t));
  const cur = c.lookup(p.node.get(PDFName.of("Contents"))), list = cur instanceof PDFArray ? cur.asArray() : cur ? [p.node.get(PDFName.of("Contents"))!] : [];
  p.node.set(PDFName.of("Contents"), c.obj([s(`q ${m.map(f2).join(" ")} cm`), ...list, s("Q")]));
}

// ---- Form XObjects (drawn with Do; their content may hold text, drawings and images of their own)
const formOf = (doc: PDFDocument, ref: PDFObject | undefined) => { const s = doc.context.lookup(ref); return s instanceof PDFStream && name(get(s.dict, "Subtype")) === "Form" ? s : undefined; };
const formMatrix = (doc: PDFDocument, s: PDFStream) => { const m = nums(doc, get(s.dict, "Matrix")); return (m.length === 6 ? m : [1, 0, 0, 1, 0, 0]) as Mat; };
/** One resource category (Font, XObject…) of a resource dictionary; undefined when it has none. */
const catOf = (doc: PDFDocument, res: PDFObject | undefined, cat: string) => { const d = dict(doc, get(dict(doc, res), cat)); return d && new Map(d.entries().map(([k, v]) => [k.decodeText(), v] as const)); };

// ---- ink coverage (for blank-page detection)
async function inkPerMille(doc: PDFDocument, p: PDFPage, js: PDFDocumentProxy, k: number): Promise<number> {
  if ((await pageLines(js, k)).length) return Infinity; // any text counts
  const [x0, y0, x1, y1] = box(p), area = (x1 - x0) * (y1 - y0), clip = (b: Box) => Math.max(0, Math.min(b[2], x1) - Math.max(b[0], x0)) * Math.max(0, Math.min(b[3], y1) - Math.max(b[1], y0));
  const imgs = await pageImages(js, k), xo = new Map(resEntries(doc, p, "XObject"));
  let ink = 0, fillW = false, strokeW = false, lw = 1, pts: number[][] = [];
  const white = (o: Op) => { const v = o.args.map(Number); return /k$/i.test(o.op) ? v.every((x) => x < 0.06) : v.every((x) => x > 0.94); };
  const scan = (list: Op[], xo: Map<string, PDFObject>, ctm0: Mat, depth: number) => walk(list, (o, ctm) => {
    const a = o.args.map(Number);
    if (["g", "rg", "k", "sc", "scn"].includes(o.op)) fillW = white(o);
    else if (["G", "RG", "K", "SC", "SCN"].includes(o.op)) strokeW = white(o);
    else if (o.op === "w") lw = a[0];
    else if (o.op === "re") pts.push(apply(ctm, a[0], a[1]), apply(ctm, a[0] + a[2], a[1] + a[3]));
    else if (["m", "l", "c", "v", "y"].includes(o.op)) for (let j = 0; j + 1 < a.length; j += 2) pts.push(apply(ctm, a[j], a[j + 1]));
    else if (["f", "F", "f*", "B", "B*", "b", "b*", "S", "s"].includes(o.op) && pts.length) {
      const bb: Box = [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))], fill = !/^[Ss]$/.test(o.op), stroke = /^[SsBb]/.test(o.op);
      if (fill && !fillW) ink += clip(bb);
      if (stroke && !strokeW) ink += Math.min(clip(bb) || Infinity, 2 * (bb[2] - bb[0] + bb[3] - bb[1]) * Math.max(lw, 0.5));
      pts = [];
    } else if (o.op === "n") pts = [];
    else if (o.op === "sh") ink += area * 0.5;
    else if (o.op === "Do") {
      const ref = xo.get(o.args[0]?.slice(1)), r = ref && imgs.get(ref.toString()), placed = clip(boxOf(ctm, [0, 0, 1, 1])), form = formOf(doc, ref);
      if (form && depth < 12) { const saved = [fillW, strokeW, lw] as const; scan(ops(decoded(form)), catOf(doc, get(form.dict, "Resources"), "XObject") ?? xo, mul(formMatrix(doc, form), ctm), depth + 1); [fillW, strokeW, lw] = saved; pts = []; return; }
      if (!r) { if (ref && name(get(dict(doc, ref), "Subtype")) === "Image") ink += placed; return; }
      let dark = 0;
      for (let j = 0; j < r.w * r.h; j++) if ((r.c >= 3 ? 0.299 * r.data[j * r.c] + 0.587 * r.data[j * r.c + 1] + 0.114 * r.data[j * r.c + 2] : r.data[j * r.c]) < 200) dark++;
      ink += (placed * dark) / (r.w * r.h);
    }
  }, ctm0);
  scan(ops(contents(doc, p)), xo, [1, 0, 0, 1, 0, 0], 0);
  return (ink / area) * 1000;
}

// ---- images: downsample / recompress / gray (pdf.js decodes, we re-encode)
type ImgJob = { maxDpi?: number; quality: number; lossy: boolean; gray?: boolean };
const toGray = (r: Raster): Raster => (r.c < 3 ? r : { w: r.w, h: r.h, c: 1, data: Uint8Array.from({ length: r.w * r.h }, (_, j) => Math.round(0.299 * r.data[j * r.c] + 0.587 * r.data[j * r.c + 1] + 0.114 * r.data[j * r.c + 2])) });
const noAlpha = (r: Raster): Raster => (r.c === 4 ? { ...r, c: 3, data: r.data.filter((_, j) => j % 4 !== 3) } : r.c === 2 ? { ...r, c: 1, data: r.data.filter((_, j) => j % 2 === 0) } : r);
function downsample(r: Raster, f: number): Raster {
  const w = Math.max(1, Math.floor(r.w / f)), h = Math.max(1, Math.floor(r.h / f)), out = new Uint8Array(w * h * r.c);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < r.c; c++) { let s = 0; for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += r.data[((y * f + dy) * r.w + x * f + dx) * r.c + c]; out[(y * w + x) * r.c + c] = Math.round(s / (f * f)); }
  return { w, h, c: r.c, data: out };
}
const rgba = (r: Raster) => ({ w: r.w, h: r.h, d: new Uint8ClampedArray(Uint8Array.from({ length: r.w * r.h * 4 }, (_, j) => (j % 4 === 3 ? 255 : r.data[(j >> 2) * r.c + (r.c === 1 ? 0 : j % 4)]))) });
/** A new image stream with these pixels (JPEG when asked and smaller, else Flate), keeping the old soft mask. */
function imageStream(doc: PDFDocument, old: PDFStream, r: Raster, jpegQ?: number) {
  const base = { Type: "XObject", Subtype: "Image", Width: r.w, Height: r.h, BitsPerComponent: 8, ColorSpace: r.c === 1 ? "DeviceGray" : "DeviceRGB", ...(get(old.dict, "SMask") && { SMask: get(old.dict, "SMask") }) };
  const flat = doc.context.flateStream(r.data, base as never), jpeg = jpegQ && r.c === 3 ? encodeJpeg(rgba(r), jpegQ) : undefined;
  return jpeg && jpeg.length < flat.contents.length ? PDFRawStream.of(doc.context.obj({ ...base, Filter: "DCTDecode" } as never) as unknown as PDFDict, jpeg) : flat;
}
/** Re-encode image XObjects in place. Returns how many changed. */
async function reworkImages(doc: PDFDocument, job: ImgJob): Promise<number> {
  const best = new Map<string, { dpi: number; page: number; ref: PDFRef; s: PDFStream }>();
  for (const m of placedImages(doc)) if (m.ref) { const v = Math.max(m.w / Math.max(m.placedW / 72, 1e-6), m.h / Math.max(m.placedH / 72, 1e-6)), cur = best.get(m.ref.toString()); if (!cur || v > cur.dpi) best.set(m.ref.toString(), { dpi: v, page: m.page, ref: m.ref, s: m.s }); }
  if (!best.size) return 0;
  const js = await reader(await save(doc)), px = new Map<number, Map<string, Raster>>();
  let changed = 0;
  try {
    for (const [key, { dpi, page, ref, s }] of best) {
      if (get(s.dict, "ImageMask") === PDFBool.True) continue;
      if (!px.has(page)) px.set(page, await pageImages(js, page - 1));
      let r = px.get(page)!.get(key);
      if (!r) continue;
      r = noAlpha(r);
      const factor = job.maxDpi && dpi > job.maxDpi * 1.25 ? Math.floor(dpi / job.maxDpi) : 1, filt = String(get(s.dict, "Filter") ?? ""), wasJpeg = filt.includes("DCTDecode");
      if (factor === 1 && !job.gray && !job.lossy) continue;
      if (job.gray) { if (r.c === 1 && factor === 1) continue; r = toGray(r); }
      if (factor > 1) r = downsample(r, factor);
      const next = imageStream(doc, s, r, job.lossy || wasJpeg ? job.quality : undefined), size = (x: PDFStream) => (x instanceof PDFRawStream ? x.contents.length : x.getContents().length);
      if (factor === 1 && !job.gray && size(next) >= size(s) * 0.9) continue;
      doc.context.assign(ref, next);
      changed++;
    }
  } finally { void js.loadingTask.destroy(); }
  return changed;
}

// ---- grayscale: colour operators → gray in page content and forms; what can't be converted gets a saturation overlay
const luma = (c: number[]) => f2(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
const toRGB = (v: number[]) => (v.length === 4 ? v.slice(0, 3).map((x) => (1 - x) * (1 - v[3])) : v.length === 1 ? [v[0], v[0], v[0]] : v);
function grayOps(list: Op[]): { list: Op[]; rest: boolean } {
  let rest = false, fillPat = false, strokePat = false;
  const out = list.map((o): Op => {
    const v = o.args.filter((a) => /^[-+.\d]/.test(a)).map(Number), stroke = /^[A-Z]/.test(o.op);
    if (["rg", "RG", "k", "K", "g", "G"].includes(o.op)) return { op: stroke ? "G" : "g", args: [String(luma(toRGB(v)))] };
    if (o.op === "cs" || o.op === "CS") { const pat = o.args[0] === "/Pattern"; if (stroke) strokePat = pat; else fillPat = pat; rest ||= pat; return pat ? o : { op: o.op, args: ["/DeviceGray"] }; }
    if (/^(sc|scn)$/i.test(o.op)) return (stroke ? strokePat : fillPat) || !v.length ? o : { op: o.op, args: [String(luma(toRGB(v)))] };
    if (o.op === "sh" || o.op === "BI") rest = true;
    return o;
  });
  return { list: out, rest };
}
async function grayscale(doc: PDFDocument) {
  await reworkImages(doc, { quality: 85, lossy: false, gray: true });
  const seen = new Set<PDFStream>();
  for (const p of doc.getPages()) {
    const g = grayOps(ops(contents(doc, p)));
    let rest = g.rest;
    setContents(doc, p, unops(g.list));
    const forms = (res: PDFDict | undefined, depth = 0): void => {
      for (const [, x] of dict(doc, get(res, "XObject"))?.entries() ?? []) {
        const s = doc.context.lookup(x);
        if (!(s instanceof PDFStream) || name(get(s.dict, "Subtype")) !== "Form" || seen.has(s) || depth > 8 || !(x instanceof PDFRef)) continue;
        seen.add(s);
        const r = grayOps(ops(decoded(s)));
        rest ||= r.rest;
        const n = doc.context.flateStream(unops(r.list), {});
        for (const [k, v] of s.dict.entries()) if (!["Length", "Filter", "DecodeParms"].includes(k.decodeText())) n.dict.set(k, v);
        doc.context.assign(x, n);
        forms(dict(doc, get(s.dict, "Resources")), depth + 1);
      }
    };
    forms(resources(doc, p));
    for (const m of placedImages(doc, [doc.getPages().indexOf(p)])) if (name(get(m.s.dict, "ColorSpace")) !== "DeviceGray") rest = true;
    if (rest) { const gs = p.node.newExtGState("UtGs", doc.context.obj({ Type: "ExtGState", BM: "Saturation" })); shown(p, (w, h) => p.pushOperators(setGraphicsState(gs), setFillingGrayscaleColor(1), rectangle(0, 0, w, h), fillOp())); }
  }
}

// ---- stamps, signatures, notes, markup
const POS = ["bottom-center", "bottom-right", "bottom-left", "top-center", "top-right", "top-left", "center", "diagonal"];
async function stampText(doc: PDFDocument, p: PDFPage, text: string, pos: string, size: number, c: number[], opacity = 1, f: StandardFonts = StandardFonts.Helvetica) {
  const fnt = await font(doc, f), t = winSafe(fnt, text), w = fnt.widthOfTextAtSize(t, size), M = 28;
  shown(p, (W, H) => {
    if (pos === "diagonal") { const a = Math.atan2(H, W); return p.drawText(t, { x: W / 2 - (w / 2) * Math.cos(a) + (size / 3) * Math.sin(a), y: H / 2 - (w / 2) * Math.sin(a) - (size / 3) * Math.cos(a), size, font: fnt, color: pdfColor(c), opacity, rotate: degrees((a * 180) / Math.PI) }); }
    p.drawText(t, { x: pos.endsWith("left") ? M : pos.endsWith("right") ? W - M - w : (W - w) / 2, y: pos.startsWith("top") ? H - M - size : pos.startsWith("bottom") ? M : (H - size) / 2, size, font: fnt, color: pdfColor(c), opacity });
  });
}
const tokens = (t: string, n: number, total: number, start: number) => t.replace(/\{n\}/g, String(n)).replace(/\{total\}/g, String(total)).replace(/\{date\}/g, new Date().toISOString().slice(0, 10)).replace(/\{bates\}/g, String(start + n - 1).padStart(6, "0"));
async function signature(doc: PDFDocument, p: PDFPage, o: { name?: string; image?: Uint8Array; x?: number; y?: number; width?: number; pos?: string; date?: boolean }) {
  const img = o.image && (await embedImage(doc, o.image)), W = o.width ?? 180, ih = img ? (W * img.height) / img.width : 0, h = (img ? ih + 4 : 0) + (o.name ? 26 : 0) + (o.date ? 14 : 4);
  const ital = await font(doc, StandardFonts.HelveticaOblique), reg = await font(doc), pos = o.pos ?? "bottom-right", M = 40;
  shown(p, (dw, dh) => {
    const x = o.x ?? (pos.endsWith("left") ? M : pos.endsWith("center") ? (dw - W) / 2 : dw - M - W);
    let y = o.y !== undefined ? dh - o.y : pos.startsWith("top") ? dh - M : M + h;
    if (img) { y -= ih; p.drawImage(img, { x, y, width: W, height: ih }); y -= 4; }
    if (o.name) { y -= 22; p.drawText(winSafe(ital, o.name), { x: x + 4, y: y + 4, size: 20, font: ital, color: pdfRgb(0.05, 0.1, 0.45) }); }
    p.drawLine({ start: { x, y }, end: { x: x + W, y }, thickness: 0.6, color: pdfRgb(0.3, 0.3, 0.3) });
    if (o.date) p.drawText(winSafe(reg, `${o.name ? `Signed by ${o.name} · ` : "Signed "}${new Date().toISOString().slice(0, 10)}`), { x, y: y - 10, size: 8, font: reg, color: pdfRgb(0.3, 0.3, 0.3) });
  });
}
function stickyNote(doc: PDFDocument, p: PDFPage, x: number, yTop: number, text: string, c: number[]) {
  const v = view(p), r = boxOf(invert(v.m), [x, v.h - yTop - 20, x + 20, v.h - yTop]), rg = c.map(f2).join(" ");
  const ap = apForm(doc, [0, 0, 20, 20], `${rg} rg 0.2 G 0.5 w 1 1 18 18 re B 4 14 m 16 14 l 4 10 m 16 10 l 4 6 m 12 6 l S`);
  annot(doc, p, { Subtype: "Text", Rect: r.map(f2), Contents: pdfStr(text), Name: "Comment", C: c, AP: { N: ap } });
}
const MARKUP: Record<string, string> = { highlight: "Highlight", underline: "Underline", strikeout: "StrikeOut", squiggly: "Squiggly" };
function markup(doc: PDFDocument, p: PDFPage, ls: Line[], find: string, kind: string, c: number[], comment = ""): number {
  const boxes = findBoxes(ls, find), rg = c.map(f2).join(" "), sub = MARKUP[kind] ?? "Highlight";
  for (const b of boxes) {
    const [x0, y0, x1, y1] = b, w = x1 - x0, mid = f2(y0 + (y1 - y0) * 0.45);
    const draw = sub === "Highlight" ? `/G0 gs ${rg} rg ${f2(x0)} ${f2(y0)} ${f2(w)} ${f2(y1 - y0)} re f` : sub === "Underline" ? `${rg} RG 1 w ${f2(x0)} ${f2(y0 + 1)} m ${f2(x1)} ${f2(y0 + 1)} l S` : sub === "StrikeOut" ? `${rg} RG 1 w ${f2(x0)} ${mid} m ${f2(x1)} ${mid} l S` : `${rg} RG 0.8 w ${f2(x0)} ${f2(y0 + 1)} m ${Array.from({ length: Math.ceil(w / 4) }, (_, k) => `${f2(x0 + (k + 1) * 4)} ${f2(y0 + (k % 2 ? 1 : 3))} l`).join(" ")} S`;
    const ap = apForm(doc, b, draw, sub === "Highlight" ? { ExtGState: { G0: { Type: "ExtGState", BM: "Multiply" } } } : undefined);
    annot(doc, p, { Subtype: sub, Rect: b.map(f2), QuadPoints: [x0, y1, x1, y1, x0, y0, x1, y0].map(f2), C: c, ...(comment && { Contents: pdfStr(comment) }), AP: { N: ap } });
  }
  return boxes.length;
}

// ---- forms (pdf-lib's form API)
const kindOf = (f: PDFField) => (f instanceof PDFTextField ? "text" : f instanceof PDFCheckBox ? "checkbox" : f instanceof PDFRadioGroup ? "radio" : f instanceof PDFDropdown || f instanceof PDFOptionList ? "choice" : f.constructor.name.replace(/^PDF/, "").toLowerCase());
function fieldValue(f: PDFField): string {
  if (f instanceof PDFTextField) return f.getText() ?? "";
  if (f instanceof PDFCheckBox) return f.isChecked() ? onStates(f)[0] ?? "Yes" : "Off";
  if (f instanceof PDFRadioGroup) return f.getSelected() ?? "";
  if (f instanceof PDFDropdown || f instanceof PDFOptionList) return f.getSelected().join(", ");
  return "";
}
const onStates = (f: PDFCheckBox | PDFRadioGroup) => [...new Set(f.acroField.getWidgets().flatMap((w) => { const n = w.getAppearances()?.normal; return n instanceof PDFDict ? n.keys().map((k) => k.decodeText()).filter((k) => k !== "Off") : []; }))];
function fill(doc: PDFDocument, values: Record<string, string>): string[] {
  const fs = doc.getForm().getFields(), missing: string[] = [];
  if (!fs.length) throw new UserError("This PDF has no form fields");
  for (const [n, val] of Object.entries(values)) {
    const f = fs.find((x) => x.getName() === n) ?? fs.find((x) => x.getName().toLowerCase() === n.toLowerCase());
    if (!f) missing.push(n);
    else if (f instanceof PDFTextField) f.setText(val);
    else if (f instanceof PDFCheckBox) { if (/^(1|y|yes|true|on|x|checked)$/i.test(val.trim())) f.check(); else f.uncheck(); }
    else if (f instanceof PDFRadioGroup || f instanceof PDFDropdown || f instanceof PDFOptionList) { const opt = f.getOptions().find((o) => o.toLowerCase() === val.trim().toLowerCase()); if (opt) f.select(opt); else if (f instanceof PDFDropdown && f.isEditable()) f.select(val); else missing.push(`${n}=${val}`); }
  }
  return missing;
}
function parseValues(s: unknown): Record<string, string> {
  const t = String(s ?? "").trim();
  if (!t) return {};
  if (t.startsWith("{")) { const j = JSON.parse(t) as Record<string, unknown>; return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "yes" : "off") : String(v)])); }
  return Object.fromEntries(t.split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/\\n/g, "\n")]));
}
/** Form fields via pdf-lib's flatten; other annotations' appearances drawn into the page and dropped (links stay). */
async function flatten(doc: PDFDocument) {
  const form = doc.getForm();
  if (form.getFields().length) form.flatten();
  doc.catalog.delete(PDFName.of("AcroForm"));
  for (const p of doc.getPages()) {
    const keep: PDFObject[] = [];
    for (const a of arr(doc, p.node.get(PDFName.of("Annots")))) {
      const d = dict(doc, a), sub = name(get(d, "Subtype")), flags = (doc.context.lookup(get(d, "F")) as PDFNumber | undefined)?.asNumber() ?? 0;
      if (!d || sub === "Popup") continue;
      if (sub === "Link") { keep.push(a); continue; }
      let ref = get(dict(doc, get(d, "AP")), "N");
      if (doc.context.lookup(ref) instanceof PDFDict && !(doc.context.lookup(ref) instanceof PDFStream)) ref = get(dict(doc, ref), name(get(d, "AS")) ?? "Off");
      const ap = doc.context.lookup(ref), rect = nums(doc, get(d, "Rect"));
      if (!(ap instanceof PDFStream) || flags & 2 || flags & 32 || rect.length < 4) continue;
      const bb = nums(doc, get(ap.dict, "BBox")), mm = nums(doc, get(ap.dict, "Matrix")), t = boxOf(mm.length === 6 ? (mm as Mat) : [1, 0, 0, 1, 0, 0], bb), R = boxOf([1, 0, 0, 1, 0, 0], rect);
      const sx = (R[2] - R[0]) / (t[2] - t[0] || 1), sy = (R[3] - R[1]) / (t[3] - t[1] || 1);
      ap.dict.set(PDFName.of("Type"), PDFName.of("XObject")); ap.dict.set(PDFName.of("Subtype"), PDFName.of("Form"));
      const key = p.node.newXObject("UtFl", ref instanceof PDFRef ? ref : doc.context.register(ap));
      p.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, R[0] - t[0] * sx, R[1] - t[1] * sy), drawObject(key), popGraphicsState());
    }
    if (keep.length) p.node.set(PDFName.of("Annots"), doc.context.obj(keep)); else p.node.delete(PDFName.of("Annots"));
  }
}

// ---- redaction: glyphs under the areas are cut from the text operators (kept as spacing), images blacked out, boxes drawn on top
type FontW = { two: boolean; w: (code: number) => number };
const numOf = (doc: PDFDocument, o: PDFObject | undefined) => (doc.context.lookup(o) as PDFNumber | undefined)?.asNumber?.();
const STD = new Set<string>(Object.values(StandardFonts));
function fontWidths(doc: PDFDocument, ref: PDFObject | undefined): FontW {
  const fd = dict(doc, ref);
  if (name(get(fd, "Subtype")) === "Type0") {
    const desc = dict(doc, arr(doc, get(fd, "DescendantFonts"))[0]), dw = numOf(doc, get(desc, "DW")) ?? 1000, W = arr(doc, get(desc, "W")).map((x) => doc.context.lookup(x)), map = new Map<number, number>();
    for (let i = 0; i < W.length; ) {
      const c = (W[i] as PDFNumber).asNumber(), nx = W[i + 1];
      if (nx instanceof PDFArray) { nx.asArray().forEach((v, j) => map.set(c + j, numOf(doc, v) ?? dw)); i += 2; }
      else { for (let k = c; k <= (nx as PDFNumber).asNumber() && k - c < 65536; k++) map.set(k, numOf(doc, W[i + 2]) ?? dw); i += 3; }
    }
    return { two: true, w: (c) => map.get(c) ?? dw };
  }
  const first = numOf(doc, get(fd, "FirstChar")) ?? 0, widths = nums(doc, get(fd, "Widths")), missing = numOf(doc, get(dict(doc, get(fd, "FontDescriptor")), "MissingWidth")) ?? 500;
  if (widths.length) return { two: false, w: (c) => widths[c - first] ?? missing };
  const base = (name(get(fd, "BaseFont")) ?? "").replace(/^[A-Z]{6}\+/, ""), std = StandardFontEmbedder.for((STD.has(base) ? base : "Helvetica") as never) as unknown as { encoding: { unicodeMappings: Record<string, [number, string]> }; font: { getWidthOfGlyph(n: string): number | undefined } };
  const names: string[] = [];
  for (const [, [code, n]] of Object.entries(std.encoding.unicodeMappings)) names[code] ??= n;
  return { two: false, w: (c) => (names[c] ? std.font.getWidthOfGlyph(names[c]) ?? 500 : 500) };
}
/** Cut the glyphs whose centre lies in an area from the page's text operators and the forms it draws. Returns how many. */
function cutText(doc: PDFDocument, p: PDFPage, areas: Box[]): number {
  const r = cutOps(doc, contents(doc, p), resources(doc, p), [1, 0, 0, 1, 0, 0], areas, 0, new Set());
  if (r.data) setContents(doc, p, r.data);
  return r.cut;
}
function cutOps(doc: PDFDocument, data: Uint8Array, res: PDFDict, ctm0: Mat, areas: Box[], depth: number, seen: Set<PDFStream>): { cut: number; data?: Uint8Array } {
  const list = ops(data), fonts = catOf(doc, res, "Font") ?? new Map<string, PDFObject>(), xo = catOf(doc, res, "XObject"), widths = new Map<string, FontW>(), id: Mat = [1, 0, 0, 1, 0, 0];
  let tm = id, lm = id, fw: FontW = { two: false, w: () => 500 }, size = 12, tc = 0, tw = 0, th = 1, tl = 0, rise = 0, cut = 0, own = 0;
  const td = (x: number, y: number) => { lm = mul([1, 0, 0, 1, x, y], lm); tm = lm; };
  walk(list, (o, ctm, i) => {
    const a = o.args.map(Number);
    switch (o.op) {
      case "BT": tm = lm = id; return;
      case "Tf": { const k = o.args[0].slice(1); if (!widths.has(k)) widths.set(k, fontWidths(doc, fonts.get(k))); fw = widths.get(k)!; size = a[1]; return; }
      case "Tc": tc = a[0]; return;
      case "Tw": tw = a[0]; return;
      case "Tz": th = a[0] / 100; return;
      case "TL": tl = a[0]; return;
      case "Ts": rise = a[0]; return;
      case "Td": td(a[0], a[1]); return;
      case "TD": tl = -a[1]; td(a[0], a[1]); return;
      case "Tm": tm = lm = a as Mat; return;
      case "T*": td(0, -tl); return;
      case "Do": {
        const ref = xo?.get(o.args[0]?.slice(1)), form = formOf(doc, ref);
        if (!form || seen.has(form) || depth >= 12 || !(ref instanceof PDFRef)) return;
        seen.add(form);
        const r = cutOps(doc, decoded(form), dict(doc, get(form.dict, "Resources")) ?? res, mul(formMatrix(doc, form), ctm), areas, depth + 1, seen);
        if (r.data) { const ns = doc.context.flateStream(r.data); for (const [k, v] of form.dict.entries()) if (!["Filter", "DecodeParms", "Length"].includes(k.decodeText())) ns.dict.set(k, v); doc.context.assign(ref, ns); }
        cut += r.cut;
        return;
      }
    }
    if (!["Tj", "TJ", "'", '"'].includes(o.op)) return;
    if (o.op === '"') { tw = a[0]; tc = a[1]; }
    if (o.op !== "Tj" && o.op !== "TJ") td(0, -tl);
    const src = o.op === "TJ" ? ops(new TextEncoder().encode(`${o.args[0].slice(1, -1)} TJ`))[0]?.args ?? [] : [o.args[o.args.length - 1]], m = mul(tm, ctm), items: string[] = [];
    let x = 0, hit = false, keep: number[] = [];
    const flush = () => { if (keep.length) items.push(strOf(keep)); keep = []; };
    for (const t of src) {
      if (!/^[<(]/.test(t)) { flush(); items.push(t); x -= (Number(t) / 1000) * size * th; continue; }
      const b = strBytes(t);
      for (let j = 0; j < b.length; j += fw.two ? 2 : 1) {
        const code = fw.two ? (b[j] << 8) | (b[j + 1] ?? 0) : b[j], adv = ((fw.w(code) / 1000) * size + tc + (!fw.two && code === 32 ? tw : 0)) * th, [cx, cy] = apply(m, x + adv / 2, rise + size * 0.3);
        if (areas.some((r) => cx > r[0] && cx < r[2] && cy > r[1] && cy < r[3])) { flush(); items.push(String(f2((-adv / th / size) * 1000))); hit = true; cut++; } else keep.push(...b.slice(j, j + (fw.two ? 2 : 1)));
        x += adv;
      }
    }
    flush();
    tm = mul([1, 0, 0, 1, x, 0], tm);
    if (hit) { list[i] = { op: "TJ", args: [`[${items.join(" ")}]`] }; own++; }
  }, ctm0);
  return { cut, data: own ? unops(list) : undefined };
}
async function redactPage(doc: PDFDocument, p: PDFPage, k: number, js: PDFDocumentProxy, find: string, boxes: Box[]): Promise<number> {
  const areas = [...boxes, ...(find ? findBoxes(await pageLines(js, k), find) : [])];
  if (!areas.length) return 0;
  const n = cutText(doc, p, areas), imgs = await pageImages(js, k);
  for (const m of placedImages(doc, [k])) {
    const bb = boxOf(m.ctm, [0, 0, 1, 1]), hits = areas.filter((b) => overlaps(b, bb)), r = m.ref && imgs.get(m.ref.toString());
    if (!hits.length) continue;
    const xo = dict(doc, get(resources(doc, p), "XObject"))!;
    if (!r) { xo.set(PDFName.of(m.name), doc.context.register(doc.context.stream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 1, 1] } as never))); continue; }
    const px = noAlpha(r), inv = invert(m.ctm);
    for (const b of hits) {
      const ib = boxOf(inv, b), x0 = Math.max(0, Math.floor(ib[0] * px.w)), x1 = Math.min(px.w, Math.ceil(ib[2] * px.w)), y0 = Math.max(0, Math.floor((1 - ib[3]) * px.h)), y1 = Math.min(px.h, Math.ceil((1 - ib[1]) * px.h));
      for (let y = y0; y < y1; y++) px.data.fill(0, (y * px.w + x0) * px.c, (y * px.w + x1) * px.c);
    }
    xo.set(PDFName.of(m.name), doc.context.register(imageStream(doc, m.s, px)));
  }
  const annots = arr(doc, p.node.get(PDFName.of("Annots"))).filter((a) => { const r = nums(doc, get(dict(doc, a), "Rect")); return r.length < 4 || !areas.some((b) => overlaps(boxOf([1, 0, 0, 1, 0, 0], r), b)); });
  if (annots.length) p.node.set(PDFName.of("Annots"), doc.context.obj(annots)); else p.node.delete(PDFName.of("Annots"));
  for (const b of areas) p.drawRectangle({ x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1], color: pdfRgb(0, 0, 0) });
  return n + boxes.length;
}
/** "page:x0,y0,x1,y1; …" with points from the top-left of the displayed page → page-space boxes per page (0-based). */
function parseBoxes(spec: unknown, doc: PDFDocument): Map<number, Box[]> {
  const out = new Map<number, Box[]>(), all = doc.getPages();
  for (const part of String(spec ?? "").split(/[;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+|\*)\s*:\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)$/.exec(part);
    if (!m) throw new UserError("Can't read box “{a0}”: use page:x0,y0,x1,y1 (points from the top-left)", { a0: part });
    for (const i of m[1] === "*" ? all.map((_, i) => i) : [+m[1] - 1]) {
      if (!all[i]) throw new UserError("Page {a0} doesn't exist", { a0: m[1] });
      const v = view(all[i]), [x0, y0, x1, y1] = [+m[2], +m[3], +m[4], +m[5]];
      out.set(i, [...(out.get(i) ?? []), boxOf(invert(v.m), [Math.min(x0, x1), v.h - Math.max(y0, y1), Math.max(x0, x1), v.h - Math.min(y0, y1)])]);
    }
  }
  return out;
}

// ---- cleanup: drop unreachable objects, merge identical ones
function compact(doc: PDFDocument) {
  const ctx = doc.context, ser = (o: PDFObject) => { const b = new Uint8Array(o.sizeInBytes()); o.copyBytesInto(b, 0); return latin1(b); };
  for (let pass = 0; pass < 4; pass++) {
    const byText = new Map<string, PDFRef>(), alias = new Map<string, PDFRef>();
    for (const [r, o] of ctx.enumerateIndirectObjects()) { if (o instanceof PDFDict && ["Page", "Pages", "Catalog"].includes(name(get(o, "Type")) ?? "")) continue; const t = ser(o), first = byText.get(t); if (first) alias.set(r.toString(), first); else byText.set(t, r); }
    if (!alias.size) break;
    const fix = (o: PDFObject): PDFObject => { if (o instanceof PDFRef) return alias.get(o.toString()) ?? o; if (o instanceof PDFArray) o.asArray().forEach((x, i) => o.set(i, fix(x))); if (o instanceof PDFDict) for (const [k, v] of o.entries()) o.set(k, fix(v)); if (o instanceof PDFStream) fix(o.dict); return o; };
    for (const [, o] of ctx.enumerateIndirectObjects()) fix(o);
    for (const r of alias.keys()) ctx.delete(PDFRef.of(+r.split(" ")[0], +r.split(" ")[1]));
  }
  const live = new Set<string>(), todo: PDFObject[] = Object.values(ctx.trailerInfo).filter((x): x is PDFObject => !!x);
  while (todo.length) {
    const o = todo.pop()!;
    if (o instanceof PDFRef) { if (!live.has(o.toString())) { live.add(o.toString()); const v = ctx.lookup(o); if (v) todo.push(v); } }
    else if (o instanceof PDFArray) todo.push(...o.asArray());
    else if (o instanceof PDFDict) todo.push(...o.values());
    else if (o instanceof PDFStream) todo.push(o.dict);
  }
  for (const [r] of ctx.enumerateIndirectObjects()) if (!live.has(r.toString())) ctx.delete(r);
}

// ---- size analysis (serialized object sizes; compressed object streams count expanded)
function sizeReport(doc: PDFDocument, total: number): string {
  const ctx = doc.context, content = new Set<string>(), kb = (x: number) => (x < 1024 ? `${x} B` : x < 1048576 ? `${(x / 1024).toFixed(1)} KB` : `${(x / 1048576).toFixed(2)} MB`);
  const pageRefs = (p: PDFPage) => { const c = p.node.get(PDFName.of("Contents")); return c instanceof PDFRef ? [c] : arr(doc, c).filter((x): x is PDFRef => x instanceof PDFRef); };
  doc.getPages().forEach((p) => pageRefs(p).forEach((r) => content.add(r.toString())));
  const size = new Map<string, number>(), cat: Record<string, number> = {}, top: [string, string, number][] = [];
  for (const [r, o] of ctx.enumerateIndirectObjects()) {
    const sz = o.sizeInBytes() + `${r.objectNumber} 0 obj\nendobj\n`.length, d = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : undefined, t = name(get(d, "Type")), sub = name(get(d, "Subtype"));
    const k = !(o instanceof PDFStream) ? (t === "Font" || t === "FontDescriptor" ? "Fonts" : "Structure & other objects")
      : sub === "Image" ? "Images" : content.has(r.toString()) ? "Page content" : sub === "Form" ? "Forms (XObjects)" : t === "Metadata" ? "Metadata (XMP)" : t === "EmbeddedFile" ? "Attachments" : get(d, "Length1") || get(d, "Length2") || ["Type1C", "CIDFontType0C", "OpenType"].includes(sub ?? "") ? "Fonts" : get(d, "Alternate") ? "Colour profiles" : "Other streams";
    size.set(r.toString(), sz);
    cat[k] = (cat[k] ?? 0) + sz;
    top.push([`#${r.objectNumber}`, `${k}${sub ? ` ${sub}` : t ? ` ${t}` : ""}${sub === "Image" ? ` ${numOf(doc, get(d, "Width"))}×${numOf(doc, get(d, "Height"))}` : ""}`, sz]);
  }
  const counted = [...size.values()].reduce((a, x) => a + x, 0), pct = (x: number) => `${((x * 100) / Math.max(total, counted)).toFixed(1)}%`;
  if (total > counted) cat["Cross-reference & trailer"] = total - counted;
  const perPage = doc.getPages().map((p, i) => [i + 1, [...pageRefs(p), ...resEntries(doc, p, "XObject").map(([, v]) => v).filter((v): v is PDFRef => v instanceof PDFRef)].reduce((a, r) => a + (size.get(r.toString()) ?? 0), 0)] as const).sort((x, y) => y[1] - x[1]).slice(0, 5);
  const n = doc.getPageCount();
  return [`File size: ${kb(total)} (${n} page${n === 1 ? "" : "s"})`, "", "By kind:", ...Object.entries(cat).sort((x, y) => y[1] - x[1]).map(([k, v]) => `  ${k}: ${kb(v)} (${pct(v)})`),
    "", "Largest objects:", ...top.sort((x, y) => y[2] - x[2]).slice(0, 8).map(([r, k, v]) => `  ${r} ${k}: ${kb(v)}`), "", "Heaviest pages (content + images):", ...perPage.map(([k, v]) => `  page ${k}: ${kb(v)}`)].join("\n");
}

// ---- editor script
const HELP = "commands: text P X Y words… | image P X Y W | sign P name | note P X Y words… | highlight words… | redact words… | fill name=value | watermark words… | numbers | rotate P 90 | delete P | move P TO | blank after P";
async function runScript(i: Inputs): Promise<Bytes> {
  const doc = await open(i), img = isBytes(i.image) ? i.image.data : undefined, all = doc.getPages();
  type Slot = { k: number } | { blank: [number, number] };
  const order: Slot[] = all.map((_, k) => ({ k })), size = (s: Slot): [number, number] => ("k" in s ? [view(all[s.k]).w, view(all[s.k]).h] : s.blank);
  let structural = false, js: PDFDocumentProxy | undefined;
  const text = async () => (js ??= await reader(await save(doc))); // pdf.js sees the file as it was before this script
  const pageOf = (n: string) => { const s = order[+n - 1]; if (!s) throw new UserError("No page {a0}", { a0: n }); if (!("k" in s)) throw new UserError("Page {a0} is a new blank page; add content before inserting blanks", { a0: n }); return all[s.k]; };
  for (const raw of String(i.script ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [cmd, ...a] = line.split(/\s+/), rest = (k: number) => line.split(/\s+/).slice(k + 1).join(" ");
    switch (cmd.toLowerCase()) {
      case "text": { const p = pageOf(a[0]), f = await font(doc); shown(p, (_, h) => p.drawText(winSafe(f, rest(3)), { x: +a[1], y: h - +a[2] - 12, size: 12, font: f })); break; }
      case "image": if (!img) throw new UserError("Attach an image for the image command"); await signature(doc, pageOf(a[0]), { image: img, x: +a[1], y: +a[2], width: +a[3] || 150 }); break;
      case "sign": await signature(doc, pageOf(a[0]), { name: rest(1), date: true, image: img }); break;
      case "note": stickyNote(doc, pageOf(a[0]), +a[1], +a[2], rest(3), COLORS.yellow); break;
      case "highlight": for (const [k, p] of all.entries()) markup(doc, p, await pageLines(await text(), k), rest(0), "highlight", COLORS.yellow); break;
      case "redact": for (const [k, p] of all.entries()) await redactPage(doc, p, k, await text(), rest(0), []); break;
      case "fill": { const miss = fill(doc, parseValues(rest(0))); if (miss.length) throw new UserError("No form field {a0}", { a0: miss.join(", ") }); break; }
      case "watermark": for (const p of all) await stampText(doc, p, rest(0), "diagonal", 60, [0.6, 0.6, 0.6], 0.3, StandardFonts.HelveticaBold); break;
      case "numbers": for (const [k, p] of all.entries()) await stampText(doc, p, `${k + 1} / ${all.length}`, "bottom-center", 10, [0, 0, 0]); break;
      case "rotate": { const p = pageOf(a[0]); p.setRotation(degrees((rot(p) + Number(a[1] ?? 90) + 360) % 360)); break; }
      case "delete": { const k = +a[0] - 1; if (!order[k]) throw new UserError("No page {a0}", { a0: a[0] }); order.splice(k, 1); structural = true; break; }
      case "move": { const k = +a[0] - 1, to = +a[1] - 1; if (!order[k] || to < 0 || to >= order.length) throw new UserError("Can't move page {a0} to {a1}", { a0: a[0], a1: a[1] }); const [s] = order.splice(k, 1); order.splice(to, 0, s); structural = true; break; }
      case "blank": { const k = +(a[0] === "after" ? a[1] : a[0]); order.splice(k, 0, { blank: size(order[Math.max(0, k - 1)]) }); structural = true; break; }
      default: throw new UserError("Unknown command “{a0}”. {a1}", { a0: cmd, a1: HELP });
    }
  }
  if (js) void js.loadingTask.destroy();
  if (!order.length) throw new UserError("No pages left");
  if (!structural) return pdfFile(bytesIn(i), "edited", await save(doc));
  const out = await PDFDocument.create(), copied = await out.copyPages(doc, order.flatMap((s) => ("k" in s ? [s.k] : [])));
  for (const s of order) if ("k" in s) out.addPage(copied.shift()!); else out.addPage(s.blank);
  return pdfFile(bytesIn(i), "edited", await save(out));
}

const TRANS = ["none", "fade", "dissolve", "wipe", "split", "blinds", "box", "glitter", "push", "cover", "uncover", "fly"];
const compressLevels: Record<string, ImgJob | null> = { screen: { maxDpi: 72, quality: 55, lossy: true }, ebook: { maxDpi: 150, quality: 70, lossy: true }, printer: { maxDpi: 300, quality: 82, lossy: true }, prepress: { maxDpi: 300, quality: 92, lossy: false }, lossless: null };
const IMG_IN = (n: string, label: string, optional = false) => ({ name: n, label, kind: "file" as const, accept: "image/*", optional });
const SIGPNG = () => { const w = 40, h = 12, data = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([20, 30, 120, Math.abs(y - 6 - Math.round(4 * Math.sin(x / 4))) < 2 ? 255 : 0], (y * w + x) * 4); return file("sig.png", pngEncode({ width: w, height: h, data, channels: 4 }), "image/png"); };
const COLOR_IN = (value = "black") => ({ name: "color", kind: "choice" as const, options: Object.keys(COLORS), value });
const formDoc = () => sample("form", ["Form page"], { form: true });
const annotsOf = (p: { doc: PDFDocument }, i = 0) => arr(p.doc, p.doc.getPage(i).node.get(PDFName.of("Annots"))).map((a) => dict(p.doc, a)!);
const str = (p: { doc: PDFDocument }, o: PDFObject | undefined) => { const v = p.doc.context.lookup(o); return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : ""; };
const firstImg = (p: { doc: PDFDocument }) => placedImages(p.doc)[0];
const doubled = async () => { const t = await open({ pdf: await three() }), d = await PDFDocument.create(); for (const pg of [...(await d.copyPages(t, [0, 1, 2])), ...(await d.copyPages(t, [0, 1, 2]))]) d.addPage(pg); return file("dup.pdf", await save(d), "application/pdf"); };
const hex = (s: string) => Array.from(s, (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").toUpperCase();

export const tools: Tool[] = [
  T("pdf.n-up", "N-up PDF (Pages per Sheet)", "Put 2, 4, 6, 8, 9 or 16 pages on each sheet.", [PDF_IN, { name: "n", label: "Pages per sheet", kind: "choice", options: Object.keys(GRID), value: "4" }, PAPER_IN()],
    async (i) => pdfFile(bytesIn(i), `${i.n ?? 4}up`, await nUp(await open(i), String(i.n ?? "4"), String(i.paper ?? "A4"))),
    () => [[I({ pdf: nPages(5), n: "4" }), isPdf((p) => p.pages.length === 2 && p.texts[0].includes("Page 1") && p.texts[0].includes("Page 4") && p.texts[1].includes("Page 5"))],
      [I({ pdf: nPages(4), n: "2", paper: "A4" }), isPdf((p) => p.pages.length === 2 && box(p.pages[0])[2] > box(p.pages[0])[3])]]),
  T("pdf.booklet", "PDF Booklet", "Arrange pages two per side for a fold-and-staple booklet (print double-sided, flip on short edge).", [PDF_IN, PAPER_IN()],
    async (i) => pdfFile(bytesIn(i), "booklet", await booklet(await open(i), String(i.paper ?? "A4"))),
    () => [[I({ pdf: nPages(4) }), isPdf((p) => p.pages.length === 2 && /Page 4.*Page 1/.test(p.texts[0].replace(/\n/g, " ")) && /Page 2.*Page 3/.test(p.texts[1].replace(/\n/g, " ")))],
      [I({ pdf: nPages(5) }), isPdf((p) => p.pages.length === 4)]]),
  T("pdf.poster", "Split Pages into Tiles", "Cut each page into an X × Y grid of smaller pages (to print a poster on small paper).", [PDF_IN, { name: "x", label: "Columns", kind: "number", value: 2 }, { name: "y", label: "Rows", kind: "number", value: 2 }],
    async (i) => {
      const doc = await open(i), nx = Math.max(1, Math.floor(Number(i.x) || 2)), ny = Math.max(1, Math.floor(Number(i.y) || 2)), out = await PDFDocument.create();
      for (const [k, page] of doc.getPages().entries()) {
        const [x0, y0, x1, y1] = box(page), w = (x1 - x0) / nx, h = (y1 - y0) / ny;
        for (let r = 0; r < ny; r++) for (let c = 0; c < nx; c++) { const [pg] = await out.copyPages(doc, [k]); setBox(pg, "MediaBox", [x0 + c * w, y1 - (r + 1) * h, x0 + (c + 1) * w, y1 - r * h]); for (const b of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) setBox(pg, b, undefined); out.addPage(pg); }
      }
      return pdfFile(bytesIn(i), "tiles", await save(out));
    },
    () => [[I({ pdf: nPages(1), x: 2, y: 2 }), isPdf((p) => p.pages.length === 4 && same(box(p.pages[0]), [0, 396, 306, 792]) && p.texts[0].includes("Page 1") && !p.texts[3].includes("Page"))],
      [I({ pdf: three(), x: 1, y: 3 }), isPdf((p) => p.pages.length === 9 && same(box(p.pages[8]), [0, 0, 612, 264]) && p.texts[0].endsWith("Alpha line two") && p.texts[1] === "" && p.texts[3].startsWith("Page 2"))]]),
  T("pdf.crop", "Crop PDF Margins", "Trim every page by margins in points: 'all', 'vertical horizontal' or 'top right bottom left'.", [PDF_IN, { name: "margins", value: "36", hint: "e.g. 36 or 20 40 or 10 20 30 40" }, PAGES_IN("")],
    async (i) => { const doc = await open(i), m = margins(i.margins), all = doc.getPages(); for (const k of pageList(i.pages, all.length)) setBox(all[k], "CropBox", adjust(box(all[k]), rot(all[k]), m, -1)); return pdfFile(bytesIn(i), "cropped", await save(doc)); },
    () => [[I({ pdf: nPages(2), margins: "10 20 30 40" }), isPdf((p) => same(box(p.pages[1]), [40, 30, 592, 782]))], [I({ pdf: sample("rot", ["A"], { size: [595.28, 841.89], rotate: 90 }), margins: "10 0 0 0" }), isPdf((p) => box(p.pages[0])[0] === 10)]]),
  T("pdf-margins", "Add Margins to PDF", "Add white space around pages (for binding or notes); content keeps its size.", [PDF_IN, { name: "margins", value: "36", hint: "points: 36, or 20 40, or top right bottom left" }],
    async (i) => { const doc = await open(i), m = margins(i.margins); for (const p of doc.getPages()) { setBox(p, "MediaBox", adjust(box(p), rot(p), m, 1)); setBox(p, "CropBox", undefined); } return pdfFile(bytesIn(i), "margins", await save(doc)); },
    () => [[I({ pdf: nPages(1), margins: "36" }), isPdf((p) => same(box(p.pages[0]), [-36, -36, 648, 828]) && p.texts[0] === "Page 1")],
      [I({ pdf: nPages(1), margins: "10 20" }), isPdf((p) => same(box(p.pages[0]), [-20, -10, 632, 802]))]]),
  T("pdf.resize", "Resize PDF Pages", "Scale every page to a paper size, content scaled to fit and centered.", [PDF_IN, PAPER_IN()],
    async (i) => {
      const doc = await open(i), [pw, ph] = paper(String(i.paper ?? "A4"));
      for (const p of doc.getPages()) {
        const b = box(p), r = rot(p), v = view(p), [W, H] = v.w > v.h ? [Math.max(pw, ph), Math.min(pw, ph)] : [Math.min(pw, ph), Math.max(pw, ph)], [bw, bh] = r % 180 ? [H, W] : [W, H];
        const s = Math.min(bw / (b[2] - b[0]), bh / (b[3] - b[1])), m: Mat = [s, 0, 0, s, (bw - (b[2] - b[0]) * s) / 2 - b[0] * s, (bh - (b[3] - b[1]) * s) / 2 - b[1] * s];
        wrapContent(doc, p, m);
        setBox(p, "MediaBox", [0, 0, bw, bh]);
        for (const k of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) setBox(p, k, undefined);
        for (const a of arr(doc, p.node.get(PDFName.of("Annots")))) { const d = dict(doc, a), rc = nums(doc, get(d, "Rect")); if (d && rc.length === 4) d.set(PDFName.of("Rect"), doc.context.obj(boxOf(m, rc).map(f2))); }
      }
      return pdfFile(bytesIn(i), String(i.paper ?? "A4"), await save(doc));
    },
    () => [[I({ pdf: nPages(2), paper: "A4" }), isPdf((p) => same(box(p.pages[0]), [0, 0, 595.28, 841.89]) && p.titles[1] === "Page 2")], [I({ pdf: sample("wide", ["Wide"], { size: [800, 400] }), paper: "Letter" }), isPdf((p) => same(box(p.pages[0]), [0, 0, 792, 612]))]]),
  T("pdf.remove-blank", "Remove Blank PDF Pages", "Drop pages that are (almost) empty, e.g. backs of duplex scans. Pages with visible text stay; ink is measured from drawings and image pixels.", [PDF_IN, { name: "threshold", label: "Max ink (per mille)", kind: "number", value: 2 }],
    async (i) => {
      const doc = await open(i), t = Number(i.threshold ?? 2), js = await reader(bytesIn(i).data, String(i.password ?? "")), keep: number[] = [];
      try { for (const [k, p] of doc.getPages().entries()) if ((await inkPerMille(doc, p, js, k)) > t) keep.push(k); } finally { void js.loadingTask.destroy(); }
      if (!keep.length) throw new UserError("Every page looks blank");
      const out = await PDFDocument.create();
      for (const pg of await out.copyPages(doc, keep)) out.addPage(pg);
      return pdfFile(bytesIn(i), "no-blanks", await save(out));
    },
    () => [[I({ pdf: sample("blanks", ["One", "two", "Three", "four"], { blank: [1, 3] }) }), isPdf((p) => same(p.titles, ["One", "Three"]))],
      [I({ pdf: sample("imgblank", ["Pic", "", "x"], { image: "jpeg", blank: [1] }), threshold: 2 }), isPdf((p) => p.pages.length === 2)],
      [I({ pdf: sample("formink", ["One", "", "Three"], { color: true, inForm: [1] }) }), isPdf((p) => p.pages.length === 3 && placedImages(p.doc).length === 0)]]),
  T("pdf.clean", "Clean / Compact PDF", "Rewrite losslessly: drop unused objects, merge duplicates, compress streams and objects.", [PDF_IN],
    async (i) => { const doc = await open(i); compact(doc); return pdfFile(bytesIn(i), "clean", await save(doc, true)); },
    () => [[I({ pdf: doubled() }), async (o) => { const p = await asPdf(o), before = (await open({ pdf: await doubled() })).context.enumerateIndirectObjects().length; return p.doc.context.enumerateIndirectObjects().length < before && p.texts[4].includes("Bravo"); }],
      [I({ pdf: three() }), async (o) => isBytes(o) && latin1(o.data).includes("/ObjStm") && same((await asPdf(o)).titles, ["Page 1", "Page 2", "Page 3"])]]),
  T("pdf.compress", "Compress PDF", "Shrink a PDF: downsample and re-encode big images for the level, plus lossless cleanup.", [PDF_IN, { name: "level", kind: "choice", options: Object.keys(compressLevels), value: "ebook" }],
    async (i) => { const doc = await open(i), job = compressLevels[String(i.level ?? "ebook")]; if (job) await reworkImages(doc, job); compact(doc); return pdfFile(bytesIn(i), "compressed", await save(doc, true)); },
    () => [[I({ pdf: sample("hidpi", ["Photo"], { image: "jpeg", small: true }), level: "screen" }), isPdf((p) => firstImg(p).w === 32 && firstImg(p).h === 24 && p.titles[0] === "Photo")],
      [I({ pdf: three(), level: "lossless" }), isPdf((p) => same(p.titles, ["Page 1", "Page 2", "Page 3"]))]]),
  T("pdf.decompress", "Decompress PDF", "Rewrite with all streams uncompressed, to read its internals in a text editor.", [PDF_IN],
    async (i) => {
      const doc = await open(i), ctx = doc.context;
      for (const [r, o] of ctx.enumerateIndirectObjects()) {
        const f = o instanceof PDFRawStream ? get(o.dict, "Filter") : undefined;
        if (!f || /DCT|JPX|JBIG2|CCITT/.test(String(f))) continue;
        const data = decoded(o as PDFRawStream);
        if (data === (o as PDFRawStream).contents) continue;
        for (const k of ["Filter", "DecodeParms", "Length"]) (o as PDFRawStream).dict.delete(PDFName.of(k));
        ctx.assign(r, PDFRawStream.of((o as PDFRawStream).dict, data));
      }
      return pdfFile(bytesIn(i), "decompressed", await save(doc));
    },
    () => [[I({ pdf: three() }), async (o) => isBytes(o) && latin1(o.data).includes(`<${hex("Alpha line one")}> Tj`) && (await asPdf(o)).titles[2] === "Page 3"],
      [I({ pdf: sample("img", ["With image"], { image: "png" }) }), async (o) => isBytes(o) && latin1(o.data).includes(`<${hex("With image")}> Tj`) && placedImages((await asPdf(o)).doc).length === 1]]),
  T("pdf.strip-meta", "Remove PDF Metadata", "Strip the document info (title, author, software…) and XMP metadata.", [PDF_IN],
    async (i) => {
      const doc = await open(i);
      for (const [, o] of doc.context.enumerateIndirectObjects()) { const d = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : undefined; if (d && name(get(d, "Type")) !== "Metadata") { d.delete(PDFName.of("Metadata")); d.delete(PDFName.of("PieceInfo")); } }
      doc.context.trailerInfo.Info = undefined;
      compact(doc);
      return pdfFile(bytesIn(i), "clean", await save(doc));
    },
    () => [[I({ pdf: three() }), isPdf((p) => !p.doc.context.trailerInfo.Info && !get(p.doc.catalog, "Metadata") && p.titles[0] === "Page 1")],
      [I({ pdf: sample("meta-att", ["Doc"], { attach: true }) }), isPdf((p) => !p.doc.context.trailerInfo.Info && !!get(p.doc.catalog, "Names"))]]),
  T("optimize-embedded-pdf-images", "Optimize embedded PDF images", "Downsample images above a DPI and re-encode them (JPEG quality) when that's smaller.", [PDF_IN, { name: "dpi", label: "Max DPI", kind: "number", value: 150 }, { name: "quality", label: "JPEG quality", kind: "number", value: 75 }, { name: "lossy", label: "Allow JPEG for non-JPEG images", kind: "bool", value: true }],
    async (i) => { const doc = await open(i), n = await reworkImages(doc, { maxDpi: Number(i.dpi) || undefined, quality: Math.min(95, Math.max(10, Number(i.quality) || 75)), lossy: i.lossy !== false }); if (!n) return "Images are already optimal; nothing to change."; compact(doc); return pdfFile(bytesIn(i), "optimized", await save(doc)); },
    () => [[I({ pdf: sample("hidpi", ["Photo"], { image: "jpeg", small: true }), dpi: 72, quality: 70 }), isPdf((p) => firstImg(p).w === 32)], [I({ pdf: sample("hidpi-png", ["Png"], { image: "png", small: true }), dpi: 72, lossy: false }), isPdf((p) => firstImg(p).w === 32 && name(get(firstImg(p).s.dict, "Filter")) === "FlateDecode")]]),
  T("pdf.grayscale", "PDF to Grayscale", "Convert colours, drawings and images to gray.", [PDF_IN],
    async (i) => { const doc = await open(i); await grayscale(doc); return pdfFile(bytesIn(i), "gray", await save(doc)); },
    () => [[I({ pdf: sample("colorful", ["Color"], { color: true, image: "jpeg" }) }), isPdf((p) => { const c = latin1(contents(p.doc, p.pages[0])); return !/ (rg|RG|k|K)\n/.test(c) && / g\n/.test(c) && name(get(firstImg(p).s.dict, "ColorSpace")) === "DeviceGray" && p.titles[0] === "Color"; })],  // error-ok: a regex test or fixed label, not an error message
      [I({ pdf: sample("img", ["With image"], { image: "png" }) }), isPdf((p) => name(get(firstImg(p).s.dict, "ColorSpace")) === "DeviceGray")]]),

  T("pdf.stamp", "Stamp PDF (page numbers, header/footer, Bates, date)", "Write text on every page. Tokens: {n} page, {total} pages, {date} today, {bates} start+n−1 (6 digits).",
    [PDF_IN, { name: "text", value: "{n} / {total}" }, { name: "position", kind: "choice", options: POS, value: "bottom-center" }, { name: "size", kind: "number", value: 10 }, { name: "start", label: "Bates start", kind: "number", value: 1 }, COLOR_IN(), PAGES_IN("")],
    async (i) => {
      const doc = await open(i), all = doc.getPages(), size = Number(i.size) || 10, start = Number(i.start ?? 1), pos = String(i.position ?? "bottom-center");
      for (const k of pageList(i.pages, all.length)) await stampText(doc, all[k], tokens(String(i.text ?? "{n} / {total}"), k + 1, all.length, start), pos, size, color(i.color));
      return pdfFile(bytesIn(i), "stamped", await save(doc));
    },
    () => [[I({ pdf: three(), text: "{n} / {total}" }), isPdf((p) => p.texts.every((t, k) => t.includes(`${k + 1} / 3`)))], [I({ pdf: three(), text: "DOC-{bates}", position: "top-right", start: 100 }), isPdf((p) => p.texts[2].includes("DOC-000102"))]]),
  T("pdf.overlay", "Overlay / Watermark PDF", "Draw page 1 of a stamp PDF on every page (over or under the content), scaled to fit.",
    [PDF_IN, { name: "stamp", label: "Stamp PDF", kind: "file", accept: "application/pdf" }, { name: "under", label: "Put it underneath (letterhead)", kind: "bool", value: false }],
    async (i) => {
      const doc = await open(i), st = await open(i, "stamp");
      for (const p of doc.getPages()) {
        const v = view(p);
        p.pushOperators(pushGraphicsState(), concatTransformationMatrix(...invert(v.m)));
        await place(doc, p, st, 0, 0, 0, v.w, v.h);
        p.pushOperators(popGraphicsState());
        const c = p.node.Contents();
        if (i.under === true && c instanceof PDFArray) { const last = c.get(c.size() - 1); c.remove(c.size() - 1); c.insert(0, last); }
      }
      return pdfFile(bytesIn(i), "overlaid", await save(doc));
    },
    () => [[I({ pdf: three(), stamp: sample("stamp", ["CONFIDENTIAL"]) }), isPdf((p) => p.texts.every((t) => t.includes("CONFIDENTIAL")) && p.texts[1].includes("Bravo"))], [I({ pdf: three(), stamp: sample("stamp", ["CONFIDENTIAL"]), under: true }), isPdf((p) => p.texts[0].includes("CONFIDENTIAL"))]]),
  T("annotate-pdf", "Annotate PDF", "Add a sticky-note comment at a spot on a page (points from the top-left).",
    [PDF_IN, { name: "page", kind: "number", value: 1 }, { name: "x", kind: "number", value: 36 }, { name: "y", kind: "number", value: 36 }, { name: "text", label: "Comment", kind: "long" }, COLOR_IN("yellow")],
    async (i) => { const doc = await open(i); if (!String(i.text ?? "").trim()) throw new UserError("Write the comment"); stickyNote(doc, pageAt(doc, i.page), Number(i.x ?? 36), Number(i.y ?? 36), String(i.text), color(i.color, "yellow")); return pdfFile(bytesIn(i), "annotated", await save(doc)); },
    () => [[I({ pdf: three(), page: 2, text: "Check this" }), isPdf((p) => { const a = annotsOf(p, 1)[0]; return name(get(a, "Subtype")) === "Text" && str(p, get(a, "Contents")) === "Check this"; })],
      [I({ pdf: three(), page: 1, x: 100, y: 200, text: "Note", color: "blue" }), isPdf((p) => annotsOf(p, 0).length === 1 && !annotsOf(p, 1).length && !same(nums(p.doc, get(annotsOf(p, 0)[0], "C")), [1, 1, 0]))]]),
  T("pdf-annotate", "PDF Annotator", "Highlight, underline, strike out or squiggle every match of some text, with an optional comment.",
    [PDF_IN, { name: "find", label: "Text to mark" }, { name: "kind", kind: "choice", options: Object.keys(MARKUP), value: "highlight" }, { name: "comment", kind: "long" }, COLOR_IN("yellow")],
    async (i) => {
      const doc = await open(i), q = String(i.find ?? "").trim();
      if (!q) throw new UserError("Say which text to mark");
      const js = await reader(await save(doc));
      let n = 0;
      try { for (const [k, p] of doc.getPages().entries()) n += markup(doc, p, await pageLines(js, k), q, String(i.kind ?? "highlight"), color(i.color, "yellow"), String(i.comment ?? "")); } finally { void js.loadingTask.destroy(); }
      if (!n) throw new UserError("“{a0}” wasn't found", { a0: q });
      return pdfFile(bytesIn(i), "marked", await save(doc));
    },
    () => [[I({ pdf: three(), find: "line" }), isPdf((p) => { const a = annotsOf(p); return a.length === 2 && a.every((x) => name(get(x, "Subtype")) === "Highlight" && nums(p.doc, get(x, "QuadPoints")).length === 8); })], [I({ pdf: three(), find: "bravo text", kind: "underline", comment: "fix" }), isPdf((p) => name(get(annotsOf(p, 1)[0], "Subtype")) === "Underline" && str(p, get(annotsOf(p, 1)[0], "Contents")) === "fix")]]),
  T("pdf.flatten", "Flatten PDF Forms", "Bake form fields and annotations into the page so they can't be changed.", [PDF_IN],
    async (i) => { const doc = await open(i); await flatten(doc); return pdfFile(bytesIn(i), "flat", await save(doc)); },
    () => [[I({ pdf: formDoc() }), isPdf((p) => !get(p.doc.catalog, "AcroForm") && !p.pages[0].node.get(PDFName.of("Annots")) && p.texts[0].includes("old"))], [I({ pdf: sample("note", ["Noted"], { note: true }) }), isPdf((p) => !p.pages[0].node.get(PDFName.of("Annots")) && resEntries(p.doc, p.pages[0], "XObject").some(([k]) => k.startsWith("UtFl")))]]),
  T("fill-pdf-forms", "Fill PDF forms", "Fill form fields: one name=value per line (or JSON). Leave empty to list the fields.", [PDF_IN, { name: "values", kind: "long", hint: "name=Jane Doe\nagree=yes" }, { name: "flatten", label: "Flatten afterwards", kind: "bool", value: false }],
    async (i) => {
      const doc = await open(i), v = parseValues(i.values), fs = doc.getForm().getFields();
      if (!Object.keys(v).length) return fs.length ? fs.map((f) => `${f.getName()} (${kindOf(f)}${f instanceof PDFCheckBox || f instanceof PDFRadioGroup ? `: ${onStates(f).join("/")}/Off` : ""}) = ${fieldValue(f) || "(empty)"}`).join("\n") : "This PDF has no form fields.";
      const miss = fill(doc, v);
      if (miss.length) throw new UserError("No such field or option: {a0}", { a0: miss.join(", ") });
      doc.getForm().updateFieldAppearances(await font(doc));
      if (i.flatten) await flatten(doc);
      return pdfFile(bytesIn(i), "filled", await save(doc));
    },
    () => [[I({ pdf: formDoc(), values: "name=Jane Doe\nagree=yes" }), isPdf((p) => { const f = p.doc.getForm(); return f.getTextField("name").getText() === "Jane Doe" && f.getCheckBox("agree").isChecked(); })],
      [I({ pdf: formDoc() }), "name (text) = old\nagree (checkbox: Yes/Off) = Off"], [I({ pdf: formDoc(), values: '{"name":"Zed"}', flatten: true }), isPdf((p) => p.texts[0].includes("Zed") && !get(p.doc.catalog, "AcroForm"))]]),
  T("pdf-sign", "Sign PDF", "Place your signature (typed, a picture of it, or both) with the date on a page.",
    [PDF_IN, { name: "name", label: "Your name" }, IMG_IN("image", "Signature image (optional)", true), { name: "page", value: "z", hint: "page number, z = last" }, { name: "position", kind: "choice", options: ["bottom-right", "bottom-left", "bottom-center", "top-right", "top-left"], value: "bottom-right" }, { name: "date", label: "Add date", kind: "bool", value: true }],
    async (i) => { const doc = await open(i), n = String(i.name ?? "").trim(), image = isBytes(i.image) ? i.image.data : undefined; if (!n && !image) throw new UserError("Type your name or choose a signature image"); await signature(doc, pageAt(doc, i.page ?? "z"), { name: n || undefined, image, pos: String(i.position ?? "bottom-right"), date: i.date !== false }); return pdfFile(bytesIn(i), "signed", await save(doc)); },
    () => [[I({ pdf: three(), name: "Ada Lovelace" }), isPdf((p) => p.texts[2].includes("Ada Lovelace") && p.texts[2].includes("Signed by Ada Lovelace") && !p.texts[0].includes("Ada"))], [I({ pdf: three(), name: "Bo", page: "1", position: "top-left", date: false }), isPdf((p) => p.texts[0].includes("Bo") && !p.texts[0].includes("Signed"))],
      [I({ pdf: three(), image: SIGPNG(), page: "2" }), isPdf((p) => placedImages(p.doc, [1]).length === 1 && placedImages(p.doc, [0]).length === 0 && p.texts[1].includes("Signed "))],
      [I({ pdf: three(), name: "Ada", image: SIGPNG() }), isPdf((p) => placedImages(p.doc, [2]).length === 1 && p.texts[2].includes("Signed by Ada"))]]),
  T("place-a-visible-signature", "Place a visible signature", "Put a signature image on a page at a position (points from the top-left).",
    [PDF_IN, IMG_IN("image", "Signature image"), { name: "page", kind: "number", value: 1 }, { name: "x", kind: "number", value: 72 }, { name: "y", kind: "number", value: 650 }, { name: "width", kind: "number", value: 150 }],
    async (i) => { const doc = await open(i); if (!isBytes(i.image)) throw new UserError("Choose the signature image"); await signature(doc, pageAt(doc, i.page), { image: i.image.data, x: Number(i.x ?? 72), y: Number(i.y ?? 650), width: Number(i.width) || 150 }); return pdfFile(bytesIn(i), "signed", await save(doc)); },
    () => [[I({ pdf: three(), image: SIGPNG(), page: 2, x: 100, y: 600, width: 120 }), isPdf((p) => { const m = placedImages(p.doc, [1])[0]; return !!m && Math.round(m.placedW) === 120 && placedImages(p.doc, [0]).length === 0; })],
      [I({ pdf: three(), image: SIGPNG(), page: 1, x: 72, y: 72, width: 60 }), isPdf((p) => { const m = placedImages(p.doc, [0])[0]; return !!m && Math.round(m.placedW) === 60 && Math.round(m.placedH) === 18; })]]),
  T("pdf.redact", "Redact PDF (true removal)", "Remove matching text and anything inside boxes from the file itself, and black them out. Drawings under boxes are covered, not removed.",
    [PDF_IN, { name: "find", label: "Text to remove", hint: "case-insensitive, all pages" }, { name: "boxes", kind: "long", hint: "page:x0,y0,x1,y1 in points from the top-left; ';' between boxes; * = every page" }],
    async (i) => {
      const doc = await open(i), q = String(i.find ?? "").trim(), boxes = parseBoxes(i.boxes, doc);
      if (!q && !boxes.size) throw new UserError("Give text to find or boxes to remove");
      const js = await reader(await save(doc));
      let n = 0;
      try { for (const [k, p] of doc.getPages().entries()) n += await redactPage(doc, p, k, js, q, boxes.get(k) ?? []); } finally { void js.loadingTask.destroy(); }
      if (!n) throw new UserError("Nothing matched{a0}", { a0: q ? ` “${q}”` : "" });
      compact(doc);
      return pdfFile(bytesIn(i), "redacted", await save(doc));
    },
    () => [[I({ pdf: three(), find: "bravo" }), isPdf((p) => { const t = p.texts[1]; return !/bravo/i.test(t) && t.includes("text here") && !latin1(contents(p.doc, p.pages[1])).toUpperCase().includes(hex("Bravo")); })],
      [I({ pdf: three(), boxes: "1:60,125,500,145" }), isPdf((p) => same(p.texts[0].split("\n"), ["Page 1", "Alpha line two"]))],
      [I({ pdf: sample("img", ["With image"], { image: "png" }), boxes: "1:60,380,250,500" }), async (o) => { const js = await reader((o as Bytes).data), r = [...(await pageImages(js, 0)).values()][0]; return !!r && r.data[(24 * 64 + 32) * r.c] === 0; }],
      [I({ pdf: sample("formtext", ["Title", "Top Secret words here"], { inForm: [1] }), find: "secret" }), isPdf((p) => { const form = p.doc.context.enumerateIndirectObjects().map(([, o]) => o).find((o): o is PDFStream => o instanceof PDFStream && name(get(o.dict, "Subtype")) === "Form"); return !/secret/i.test(p.texts[1]) && p.texts[1].includes("words here") && !!form && !latin1(decoded(form)).toUpperCase().includes(hex("Secret")); })]]),
  T("pdf-editor", "PDF Editor", "Edit with simple commands, one per line: add text, images, signatures, notes; fill forms; reorder, rotate, delete pages; redact.",
    [PDF_IN, { name: "script", label: "Commands", kind: "long", hint: HELP }, IMG_IN("image", "Image (for image/sign)", true)],
    (i) => runScript(i),
    () => [[I({ pdf: three(), script: "image 2 100 200 80\nsign 3 Ada", image: SIGPNG() }), isPdf((p) => placedImages(p.doc, [1]).length === 1 && Math.round(placedImages(p.doc, [1])[0].placedW) === 80 && placedImages(p.doc, [2]).length === 1 && p.texts[2].includes("Ada"))],
      [I({ pdf: three(), script: "text 1 72 300 Hello there\nrotate 2 90\nmove 3 1\ndelete 2" }), isPdf((p) => same(p.titles, ["Page 3", "Page 2"]) && rot(p.pages[1]) === 90)],
      [I({ pdf: three(), script: "text 1 72 300 Added words\nredact Alpha line two" }), isPdf((p) => p.texts[0].includes("Added words") && !p.texts[0].includes("Alpha line two"))]]),
  T("pdf-studio", "PDF Studio", "Organize, annotate, sign and watermark in one go, with one command per line.",
    [PDF_IN, { name: "script", label: "Commands", kind: "long", hint: HELP, value: "numbers\nwatermark DRAFT" }, IMG_IN("image", "Image (for image/sign, optional)", true)],
    (i) => runScript(i),
    () => [[I({ pdf: three(), script: "numbers\nwatermark DRAFT\nnote 1 50 50 Review\nblank after 3\nsign 3 Ada" }), isPdf((p) => p.pages.length === 4 && p.texts[0].includes("DRAFT") && p.texts[0].includes("1 / 3") && p.texts[2].includes("Ada") && annotsOf(p).length === 1)],
      [I({ pdf: three(), script: "delete 2\nrotate 1 180" }), isPdf((p) => same(p.titles, ["Page 1", "Page 3"]) && rot(p.pages[0]) === 180)],
      [I({ pdf: three(), script: "image 1 100 200 60", image: SIGPNG() }), isPdf((p) => placedImages(p.doc, [0]).length === 1)]]),
  T("pdf-presentation", "PDF Presentation Mode", "Make the PDF open full-screen as a slideshow, with transitions and optional auto-advance.",
    [PDF_IN, { name: "transition", kind: "choice", options: TRANS, value: "fade" }, { name: "seconds", label: "Auto-advance after (s, 0 = manual)", kind: "number", value: 0 }, { name: "speed", label: "Transition length (s)", kind: "number", value: 1 }],
    async (i) => {
      const doc = await open(i), t = String(i.transition ?? "fade"), secs = Number(i.seconds) || 0, ctx = doc.context;
      doc.catalog.set(PDFName.of("PageMode"), PDFName.of("FullScreen")); doc.catalog.set(PDFName.of("ViewerPreferences"), ctx.obj({ NonFullScreenPageMode: "UseNone" }));
      for (const p of doc.getPages()) {
        if (t !== "none") p.node.set(PDFName.of("Trans"), ctx.obj({ Type: "Trans", S: t[0].toUpperCase() + t.slice(1), D: Number(i.speed) || 1 })); else p.node.delete(PDFName.of("Trans"));
        if (secs > 0) p.node.set(PDFName.of("Dur"), ctx.obj(secs)); else p.node.delete(PDFName.of("Dur"));
      }
      return pdfFile(bytesIn(i), "slides", await save(doc));
    },
    () => [[I({ pdf: three(), transition: "wipe", seconds: 5 }), isPdf((p) => name(get(p.doc.catalog, "PageMode")) === "FullScreen" && name(get(dict(p.doc, p.pages[1].node.get(PDFName.of("Trans"))), "S")) === "Wipe" && numOf(p.doc, p.pages[2].node.get(PDFName.of("Dur"))) === 5)],
      [I({ pdf: three(), transition: "none" }), isPdf((p) => name(get(p.doc.catalog, "PageMode")) === "FullScreen" && !p.pages[0].node.get(PDFName.of("Dur")) && !p.pages[0].node.get(PDFName.of("Trans")))]]),
  T("pdf-size-analyzer", "PDF Size Analyzer", "See what makes a PDF big: images, fonts, page content, attachments — and the heaviest objects and pages.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    async (i) => sizeReport(await open(i), bytesIn(i).data.length),
    () => [[I({ pdf: sample("img", ["With image"], { image: "png" }) }), (o) => /Images: [\d.]+ (B|KB)/.test(String(o)) && String(o).includes("Page content") && String(o).includes("Largest objects")],  // error-ok: a regex test or fixed label, not an error message
      [I({ pdf: three() }), (o) => String(o).includes("(3 pages)") && /Fonts: \d+ B/.test(String(o))]]),
  T("pdf-color-space", "PDF Color Space Inspector", "Colour spaces of images (RGB, CMYK, gray…), colours used by drawings, annotation types and output intents.", [PDF_IN],
    async (i) => {
      const doc = await open(i), out: string[] = [], used = new Map<string, number>(), annots = new Map<string, number>(), ctx = doc.context;
      const csName = (o: PDFObject | undefined, res?: PDFDict): string => { const v = ctx.lookup(o); if (v instanceof PDFName) { const n = v.decodeText(), named = res && get(dict(doc, get(res, "ColorSpace")), n); return named ? csName(named) : n; } if (v instanceof PDFArray) { const k = name(v.get(0)) ?? "?"; return k === "ICCBased" ? `ICC profile (${({ 4: "CMYK", 1: "gray" } as Record<number, string>)[numOf(doc, get(dict(doc, v.get(1)), "N")) ?? 3] ?? "RGB"})` : k === "Indexed" ? `Indexed over ${csName(v.get(1))}` : k; } return "?"; };
      for (const m of placedImages(doc)) out.push(`page ${m.page} image /${m.name} ${m.w}×${m.h}: ${get(m.s.dict, "ImageMask") === PDFBool.True ? "stencil mask" : csName(get(m.s.dict, "ColorSpace"))}`);
      const kind: Record<string, string> = { rg: "RGB", RG: "RGB", k: "CMYK", K: "CMYK", g: "gray", G: "gray" };
      for (const p of doc.getPages()) {
        for (const o of ops(contents(doc, p))) { const k = kind[o.op] ?? (o.op === "cs" || o.op === "CS" ? csName(PDFName.of(o.args[0].slice(1)), resources(doc, p)) : undefined); if (k) used.set(k, (used.get(k) ?? 0) + 1); }
        for (const a of arr(doc, p.node.get(PDFName.of("Annots")))) { const s = name(get(dict(doc, a), "Subtype")) ?? "?"; annots.set(s, (annots.get(s) ?? 0) + 1); }
      }
      const oi = arr(doc, get(doc.catalog, "OutputIntents")).map((x) => str({ doc }, get(dict(doc, x), "OutputConditionIdentifier")) || name(get(dict(doc, x), "S")) || "?");
      return [`Images (${out.length}):`, ...(out.length ? out.map((l) => "  " + l) : ["  none"]), `Drawing colours: ${used.size ? [...used].map(([k, v]) => `${k.replace("Device", "")} ×${v}`).join(", ") : "none set (default black)"}`, `Annotations: ${annots.size ? [...annots].map(([k, v]) => `${k} ×${v}`).join(", ") : "none"}`, `Output intents: ${oi.length ? oi.join(", ") : "none"}`].join("\n");
    },
    () => [[I({ pdf: sample("colorful", ["Color"], { color: true, image: "jpeg" }) }), (o) => /image \/Image-\d+ 64×48: DeviceRGB/.test(String(o)) && String(o).includes("RGB ×2") && String(o).includes("CMYK ×1")],
      [I({ pdf: three() }), (o) => !String(o).includes("CMYK") && String(o).includes("Output intents: none")]]),
];
