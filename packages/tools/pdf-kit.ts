// Shared bits for the PDF tools: pdf-lib (load, edit, save; decryption in pdf-crypt) and pdf.js (text, images), inputs, page
// ranges, a small content-stream tokenizer, and the async checks the tests use.
import { UserError } from "@utopia/util/say";
import { decodePDFRawStream, PDFArray, PDFContentStream, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFDocument, type PDFObject, type PDFPage } from "@cantoo/pdf-lib";
// @ts-expect-error the worker module ships no types; loading it in-process gives pdf.js a worker without a worker URL
import * as worker from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { getDocument, OPS, type PDFDocumentProxy, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { file, isBytes, stem, tool, type Bytes, type Check, type Field, type Inputs, type Out, type Tool } from "./kit";
import { loadPdf, type Opened } from "./pdf-crypt";

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= worker;
export const PDF_IN: Field = { name: "pdf", label: "PDF", kind: "file", accept: "application/pdf" };
export const PAGES_IN = (value = "", hint = "e.g. 1-3,5 or 2-z (empty = all)"): Field => ({ name: "pages", label: "Pages", value, hint });
export const PAPER_IN = (value = "A4", extra: string[] = []): Field => ({ name: "paper", kind: "choice", options: [...extra, "A4", "Letter", "Legal", "A3", "A5", "Tabloid"], value });
export const PAPER: Record<string, [number, number]> = { A4: [595.28, 841.89], Letter: [612, 792], Legal: [612, 1008], A3: [841.89, 1190.55], A5: [419.53, 595.28], Tabloid: [792, 1224] };
export const paper = (name: string | undefined, landscape = false): [number, number] => { const p = PAPER[name ?? "A4"] ?? PAPER.A4; return landscape ? [p[1], p[0]] : p; };
export const f2 = (n: number) => +n.toFixed(2);
export const latin1 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
export const bin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

export function bytesIn(i: Inputs, key = "pdf"): Bytes {
  const f = i[key];
  if (!isBytes(f)) throw new UserError("Choose {a0} first", { a0: key === "pdf" ? "a PDF" : key });
  return f;
}
/** Load (and decrypt) a picked PDF with pdf-lib. */
export async function openFull(i: Inputs, key = "pdf", password = String(i.password ?? "")): Promise<Opened> {
  try { return await loadPdf(bytesIn(i, key).data, password); }
  catch (e) { const m = (e as Error).message; throw new UserError("{m}", { m: /password/i.test(m) && !password ? `${m}: unlock it first with “Unlock PDF”` : /No PDF header|Failed to parse/i.test(m) ? "Not a PDF file" : m }); }  // error-ok: a regex test or fixed label, not an error message
}
export const open = async (i: Inputs, key = "pdf", password?: string) => (await openFull(i, key, password)).doc;
export const save = (doc: PDFDocument, objstm = false) => doc.save({ useObjectStreams: objstm, updateFieldAppearances: false });
export const pdfFile = (src: Bytes | undefined, suffix: string, data: Uint8Array) => file(`${stem(src?.name || "document")}${suffix ? `-${suffix}` : ""}.pdf`, data, "application/pdf");
/** Define a PDF tool; tests build their sample files lazily (only when tests run). */
export const T = (id: string, name: string, summary: string, inputs: Field[], run: (i: Inputs) => Out | Promise<Out>, tests: () => Check[]): Tool =>
  tool({ id, name, summary, group: "pdf", in: inputs, run, get tests() { return tests(); } });

/** Page ranges like "1-3,5,7-z", "z-1" (reversed), "r1" (last); empty = all. Returns 0-based indices. */
export function pageList(spec: unknown, count: number): number[] {
  const s = String(spec ?? "").trim().toLowerCase();
  if (!s || s === "all") return Array.from({ length: count }, (_, i) => i);
  const one = (t: string) => { const v = t === "z" ? count : t.startsWith("r") ? count + 1 - Number(t.slice(1)) : Number(t); if (!Number.isInteger(v) || v < 1 || v > count) throw new UserError("Page {a0} is out of range (1–{a1})", { a0: t, a1: count }); return v; };
  return s.split(/[,;\s]+/).filter(Boolean).flatMap((part) => {
    const m = /^(r?\d+|z)(?:-(r?\d+|z))?$/.exec(part);
    if (!m) throw new UserError("{m}", { m: `Can't read page range "${part}"` });
    const a = one(m[1]), b = m[2] ? one(m[2]) : a;
    return Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => (a <= b ? a + k : a - k) - 1);
  });
}

// ---- pdf-lib object helpers
export const name = (o: PDFObject | undefined) => (o instanceof PDFName ? o.decodeText() : undefined);
export const text = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : o instanceof PDFNumber ? String(o.asNumber()) : "");
export const nums = (doc: PDFDocument, o: PDFObject | undefined) => { const a = doc.context.lookup(o); return a instanceof PDFArray ? a.asArray().map((x) => (doc.context.lookup(x) as PDFNumber)?.asNumber?.() ?? 0) : []; };
export const dict = (doc: PDFDocument, o: PDFObject | undefined) => { const v = doc.context.lookup(o); return v instanceof PDFDict ? v : v instanceof PDFStream ? v.dict : undefined; };
export const arr = (doc: PDFDocument, o: PDFObject | undefined) => { const v = doc.context.lookup(o); return v instanceof PDFArray ? v.asArray() : []; };
export const get = (d: PDFDict | undefined, k: string) => d?.get(PDFName.of(k));
/** Decoded bytes of a stream (image codecs and unsupported filters left as they are). */
export function decoded(s: PDFStream): Uint8Array {
  if (s instanceof PDFContentStream) return s.getUnencodedContents();
  try { return s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents(); } catch { return s.getContents(); }
}
/** The page's content streams, decoded and joined. */
export function contents(doc: PDFDocument, p: PDFPage): Uint8Array {
  const c = doc.context.lookup(p.node.get(PDFName.of("Contents"))), parts = (c instanceof PDFArray ? c.asArray() : [c]).map((x) => doc.context.lookup(x)).filter((x): x is PDFStream => x instanceof PDFStream).map(decoded);
  return bin(parts.map(latin1).join("\n"));
}
export const setContents = (doc: PDFDocument, p: PDFPage, data: Uint8Array) => p.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(data)));
export const resources = (doc: PDFDocument, p: PDFPage) => dict(doc, p.node.get(PDFName.of("Resources")) ?? p.node.Resources()) ?? doc.context.obj({});
/** Each named entry of a resource category (Font, XObject…) of a page. */
export const resEntries = (doc: PDFDocument, p: PDFPage, cat: string): [string, PDFObject][] => dict(doc, get(resources(doc, p), cat))?.entries().map(([k, v]) => [k.decodeText(), v]) ?? [];

// ---- content streams: operators with their operands as source text
export type Op = { op: string; args: string[] };
const TOKEN = /\s*(?:%[^\r\n]*|(\((?:\\[\s\S]|\((?:\\[\s\S]|[^\\)])*\)|[^\\()])*\)|<<|>>|<[^<>]*>|[[\]{}]|\/[^\s()<>[\]{}/%]*|[^\s()<>[\]{}/%]+))/y;
export function ops(data: Uint8Array): Op[] {
  const s = latin1(data), out: Op[] = [], stack: string[][] = [];
  let args: string[] = [];
  for (TOKEN.lastIndex = 0; TOKEN.lastIndex < s.length; ) {
    const m = TOKEN.exec(s);
    if (!m) break;
    const t = m[1];
    if (!t) continue;
    if (t === "[" || t === "<<") { stack.push(args); args = [t]; }
    else if (t === "]" || t === ">>") { const v = `${args.join(" ")} ${t}`; args = stack.pop() ?? []; args.push(v); }
    else if (stack.length || /^[/(<\d.+-]/.test(t) || t === "true" || t === "false" || t === "null") args.push(t);
    else if (t === "ID") { const at = TOKEN.lastIndex + 1, end = s.slice(at).search(/\sEI(?=\s|$)/); TOKEN.lastIndex = end < 0 ? s.length : at + end + 3; out.push({ op: "BI", args: [...args, s.slice(at, end < 0 ? s.length : at + end)] }); args = []; }
    else if (t !== "BI") { out.push({ op: t, args }); args = []; }
  }
  return out;
}
export const unops = (list: Op[]) => bin(list.map((o) => (o.op === "BI" ? `BI ${o.args.slice(0, -1).join(" ")} ID ${o.args[o.args.length - 1]}\nEI` : [...o.args, o.op].join(" "))).join("\n"));
/** A literal or hex string operand → bytes. */
export function strBytes(t: string): number[] {
  if (t.startsWith("<")) return (t.slice(1, -1).replace(/\s/g, "").match(/../g) ?? []).map((h) => parseInt(h, 16));
  const out: number[] = [], esc: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12 };
  for (let i = 1; i < t.length - 1; i++) {
    if (t[i] !== "\\") { out.push(t.charCodeAt(i)); continue; }
    const c = t[++i], oct = /^[0-7]{1,3}/.exec(t.slice(i, i + 3));
    if (oct) { out.push(parseInt(oct[0], 8) & 255); i += oct[0].length - 1; } else if (c in esc) out.push(esc[c]); else if (c !== "\n" && c !== "\r") out.push(c.charCodeAt(0));
  }
  return out;
}
export const strOf = (b: number[]) => `<${b.map((x) => x.toString(16).padStart(2, "0")).join("")}>`;
export type Mat = [number, number, number, number, number, number];
export const mul = (m: Mat, n: Mat): Mat => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
/** Walk q/Q/cm and call `at` for every operator with the current transformation matrix. */
export function walk(list: Op[], at: (o: Op, ctm: Mat, i: number) => void, ctm: Mat = [1, 0, 0, 1, 0, 0]) {
  const stack: Mat[] = [];
  list.forEach((o, i) => { if (o.op === "q") stack.push(ctm); else if (o.op === "Q") ctm = stack.pop() ?? ctm; else if (o.op === "cm") ctm = mul(o.args.map(Number) as Mat, ctm); at(o, ctm, i); });
}
export type Placed = { page: number; name: string; ref?: PDFRef; s: PDFStream; w: number; h: number; placedW: number; placedH: number; ctm: Mat };
/** Every image XObject drawn on the pages (page content, one level of forms not followed). */
export function placedImages(doc: PDFDocument, only?: number[]): Placed[] {
  const out: Placed[] = [];
  doc.getPages().forEach((p, k) => {
    if (only && !only.includes(k)) return;
    const xo = new Map(resEntries(doc, p, "XObject"));
    walk(ops(contents(doc, p)), (o, ctm) => {
      const ref = o.op === "Do" ? xo.get(o.args[0].slice(1)) : undefined, s = doc.context.lookup(ref);
      if (s instanceof PDFStream && name(s.dict.get(PDFName.of("Subtype"))) === "Image") out.push({ page: k + 1, name: o.args[0].slice(1), ref: ref instanceof PDFRef ? ref : undefined, s, w: nums(doc, get(s.dict, "Width"))[0] ?? (get(s.dict, "Width") as PDFNumber).asNumber(), h: (get(s.dict, "Height") as PDFNumber).asNumber(), placedW: Math.hypot(ctm[0], ctm[1]), placedH: Math.hypot(ctm[2], ctm[3]), ctm });
    });
  });
  return out;
}

// ---- pdf.js: text and decoded images
export const reader = (data: Uint8Array, password = ""): Promise<PDFDocumentProxy> => getDocument({ data: data.slice(), password, verbosity: 0, isOffscreenCanvasSupported: false, isImageDecoderSupported: false } as never).promise;
export type Item = { str: string; x: number; y: number; w: number; size: number };
export type Line = { text: string; x0: number; x1: number; y: number; size: number; items: Item[] };
/** Text items of a page grouped into lines, top to bottom, with spaces at gaps (user-space coordinates). */
export async function lines(page: PDFPageProxy): Promise<Line[]> {
  const [vx0, vy0, vx1, vy1] = page.view, inView = (x: number, y: number) => x >= vx0 - 1 && x < vx1 && y >= vy0 - 1 && y < vy1; // what a viewer shows: the crop box
  const items = (await page.getTextContent()).items.flatMap((t) => ("str" in t && t.str.trim() && inView(t.transform[4], t.transform[5]) ? [{ str: t.str, x: t.transform[4], y: t.transform[5], w: t.width, size: Math.hypot(t.transform[2], t.transform[3]) || 1 }] : []));
  const out: Line[] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = out.find((x) => Math.abs(x.y - it.y) < Math.min(x.size, it.size) * 0.5);
    if (l) { l.items.push(it); l.size = Math.max(l.size, it.size); } else out.push({ text: "", x0: 0, x1: 0, y: it.y, size: it.size, items: [it] });
  }
  for (const l of out) {
    l.items.sort((a, b) => a.x - b.x);
    l.text = l.items.reduce((s, it, k) => { const p = l.items[k - 1]; return s + (p && it.x - (p.x + p.w) > it.size * 0.15 && !/\s$/.test(s) && !/^\s/.test(it.str) ? " " : "") + it.str; }, "").replace(/\s+$/, "");
    l.x0 = l.items[0].x; l.x1 = Math.max(...l.items.map((i) => i.x + i.w));
  }
  return out;
}
/** Text lines of every page (or the listed 0-based pages). */
export async function readLines(data: Uint8Array, password = "", only?: number[]): Promise<Line[][]> {
  const d = await reader(data, password), idx = only ?? Array.from({ length: d.numPages }, (_, k) => k);
  try { return await Promise.all(idx.map(async (k) => lines(await d.getPage(k + 1)))); } finally { void d.loadingTask.destroy(); }
}
export type Raster = { w: number; h: number; c: number; data: Uint8Array };
/** Decoded pixels (gray, RGB or RGBA) of each image drawn on a page, keyed "n g R" like pdf-lib refs. */
export async function pageImages(js: PDFDocumentProxy, k: number): Promise<Map<string, Raster>> {
  const p = await js.getPage(k + 1), ol = await p.getOperatorList(), out = new Map<string, Raster>();
  type Img = { ref?: string; width: number; height: number; kind: number; data?: Uint8Array };
  for (const [i, f] of ol.fnArray.entries()) {
    if (f !== OPS.paintImageXObject) continue;
    const id = ol.argsArray[i][0] as string, im = await new Promise<Img>((ok) => (id.startsWith("g_") ? p.commonObjs : p.objs).get(id, ok as never));
    const m = /^(\d+)R(\d*)$/.exec(im?.ref ?? "");
    if (m && im.data) out.set(`${m[1]} ${m[2] || 0} R`, { w: im.width, h: im.height, c: im.kind === 3 ? 4 : im.kind === 2 ? 3 : 1, data: im.kind === 1 ? Uint8Array.from({ length: im.width * im.height }, (_, j) => ((im.data![(j % im.width >> 3) + Math.floor(j / im.width) * ((im.width + 7) >> 3)] >> (7 - (j % im.width & 7))) & 1) * 255) : im.data });
  }
  return out;
}

// ---- checks for the tests
export type Probe = Opened & { data: Uint8Array; pages: PDFPage[]; texts: string[]; titles: string[] };
export async function asPdf(o: Out, pw = ""): Promise<Probe> {
  const data = (o as Bytes).data, opened = await loadPdf(data, pw), texts = (await readLines(data, pw)).map((ls) => ls.map((l) => l.text).join("\n"));
  return { ...opened, data, pages: opened.doc.getPages(), texts, titles: texts.map((t) => t.split("\n")[0]) };
}
/** Check: output is a PDF satisfying pred. */
export const isPdf = (pred: (p: Probe) => boolean, pw = "") => async (o: Out) => isBytes(o) && o.mime === "application/pdf" && pred(await asPdf(o, pw));
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const rot = (p: PDFPage) => (((p.getRotation().angle % 360) + 360) % 360);
export const box = (p: PDFPage, k: "Media" | "Crop" = "Crop") => { const b = k === "Media" ? p.getMediaBox() : p.getCropBox(); return [b.x, b.y, b.x + b.width, b.y + b.height].map(f2); };
