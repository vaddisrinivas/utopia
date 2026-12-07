// Shared bits for the PDF tool files: inputs, opening files, naming outputs, test checks.
import { file, isBytes, stem, tool, type Bytes, type Check, type Field, type Inputs, type Out, type Tool } from "./kit";
import { decode, isName, nm, PDF, textOf, type Dict, type Obj, type Page, type Stream } from "./pdf-core";
import { display, interpret, pageText, parseContent } from "./pdf-content";

export const PDF_IN: Field = { name: "pdf", label: "PDF", kind: "file", accept: "application/pdf" };
export const PAGES_IN = (value = "", hint = "e.g. 1-3,5 or 2-z (empty = all)"): Field => ({ name: "pages", label: "Pages", value, hint });
export const PAPER_IN = (value = "A4", extra: string[] = []): Field => ({ name: "paper", kind: "choice", options: [...extra, "A4", "Letter", "Legal", "A3", "A5", "Tabloid"], value });

export function bytesIn(i: Inputs, key = "pdf"): Bytes {
  const f = i[key];
  if (!isBytes(f)) throw new Error(`Choose ${key === "pdf" ? "a PDF" : key} first`);
  return f;
}
export function open(i: Inputs, key = "pdf", password = String(i.password ?? "")): PDF {
  try { return PDF.load(bytesIn(i, key).data, password); }
  catch (e) { const m = (e as Error).message; throw new Error(/password/i.test(m) && !password ? `${m}: unlock it first with “Unlock PDF”` : m); }
}
export const pdfFile = (src: Bytes | undefined, suffix: string, data: Uint8Array) => file(`${stem(src?.name || "document")}${suffix ? `-${suffix}` : ""}.pdf`, data, "application/pdf");

/** Define a PDF tool; tests build their sample files lazily (only when tests run). */
export const T = (id: string, name: string, summary: string, inputs: Field[], run: (i: Inputs) => Out | Promise<Out>, tests: () => Check[]): Tool =>
  tool({ id, name, summary, group: "pdf", in: inputs, run, get tests() { return tests(); } });

// ---- test helpers
export const asPdf = (o: Out, pw = "") => PDF.load((o as Bytes).data, pw);
/** Check: output is a PDF satisfying pred. */
export const isPdf = (pred: (p: PDF) => boolean, pw = "") => (o: Out) => isBytes(o) && o.mime === "application/pdf" && pred(asPdf(o, pw));
export const texts = (p: PDF) => p.pages().map((pg) => pageText(p, pg));
/** First line (title) of each page. */
export const titles = (p: PDF) => texts(p).map((t) => t.split("\n")[0]);
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---- document walking
/** Name-tree entries (e.g. EmbeddedFiles). */
export function nameTree(pdf: PDF, node: Obj | undefined, out: [string, Obj][] = [], depth = 0): [string, Obj][] {
  const d = pdf.d(node);
  if (!d || depth > 32) return out;
  const names = pdf.a(d.get("Names"));
  for (let i = 0; i + 1 < names.length; i += 2) out.push([textOf(pdf.r(names[i])), names[i + 1]]);
  for (const k of pdf.a(d.get("Kids"))) nameTree(pdf, k, out, depth + 1);
  return out;
}
export type Attachment = { name: string; size: number; desc: string; mime: string; data: () => Uint8Array; page?: number };
export function attachments(pdf: PDF): Attachment[] {
  const out: Attachment[] = [];
  const add = (spec: Obj | undefined, key: string, page?: number) => {
    const fs = pdf.d(spec), ef = pdf.d(fs?.get("EF")), s = pdf.s(ef?.get("UF") ?? ef?.get("F"));
    if (!fs || !s) return;
    const name = textOf(pdf.r(fs.get("UF"))) || textOf(pdf.r(fs.get("F"))) || key || "attachment";
    out.push({ name, size: pdf.n(pdf.d(s.dict.get("Params"))?.get("Size"), -1), desc: textOf(pdf.r(fs.get("Desc"))), mime: (nm(s.dict.get("Subtype")) ?? "application/octet-stream").replace(/#2F/gi, "/"), data: () => decode(s, pdf), page });
  };
  for (const [k, v] of nameTree(pdf, pdf.d(pdf.root.get("Names"))?.get("EmbeddedFiles"))) add(v, k);
  pdf.pages().forEach((p, i) => pdf.a(p.dict.get("Annots")).forEach((a) => { const d = pdf.d(a); if (isName(d?.get("Subtype"), "FileAttachment")) add(d!.get("FS"), "", i + 1); }));
  return out.map((a) => (a.size < 0 ? { ...a, size: a.data().length } : a));
}
/** Visit a page's resource dictionaries, including nested form XObjects (and annotation appearances). */
export function eachResources(pdf: PDF, p: Page, visit: (res: Dict) => void) {
  const seen = new Set<Dict>();
  const go = (res: Dict | undefined, depth: number) => {
    if (!res || seen.has(res) || depth > 12) return;
    seen.add(res); visit(res);
    for (const [, x] of pdf.d(res.get("XObject")) ?? []) { const s = pdf.s(x); if (s && isName(s.dict.get("Subtype"), "Form")) go(pdf.d(s.dict.get("Resources")), depth + 1); }
    for (const [, x] of pdf.d(res.get("Pattern")) ?? []) { const s = pdf.s(x); if (s) go(pdf.d(s.dict.get("Resources")), depth + 1); }
  };
  go(pdf.resources(p), 0);
  for (const a of pdf.a(p.dict.get("Annots"))) { const ap = pdf.d(pdf.d(a)?.get("AP")); for (const st of [ap?.get("N"), ...(pdf.d(ap?.get("N"))?.values() ?? [])]) { const s = pdf.s(st); if (s) go(pdf.d(s.dict.get("Resources")), 1); } }
}
export type ImgRef = { page: number; name: string; s?: Stream; dict: Dict; data?: Uint8Array; w: number; h: number; res: Dict; placedW: number; placedH: number };
/** Every image drawn on each page, with its placed size (points). */
export function placedImages(pdf: PDF, pageIdx?: number[]): ImgRef[] {
  const out: ImgRef[] = [], list = pageIdx ?? pdf.pages().map((_, i) => i);
  for (const i of list) {
    const p = pdf.pages()[i];
    interpret(pdf, parseContent(pdf.contents(p)), pdf.resources(p), display(pdf, p).m, {
      image: (img, st, _o, _i, res) => out.push({ page: i + 1, name: img.name ?? "inline", s: img.stream, dict: img.dict, data: img.data, w: pdf.n(img.dict.get("Width") ?? img.dict.get("W")), h: pdf.n(img.dict.get("Height") ?? img.dict.get("H")), res, placedW: Math.hypot(st.ctm[0], st.ctm[1]), placedH: Math.hypot(st.ctm[2], st.ctm[3]) }),
    });
  }
  return out;
}

