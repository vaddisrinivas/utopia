// PDF tools: inspect, reorganize pages, protect/unlock. pdf-lib reads and writes the file, pdf.js decodes images and text;
// encryption (pdf-crypt) and linearization (pdf-linear) are ours on top of pdf-lib.
import { encode as pngEncode } from "fast-png";
import { decodePDFRawStream, degrees, PDFArray, PDFBool, PDFDict, PDFDocument, PDFContext, PDFHexString, PDFInvalidObject, PDFName, PDFNumber, PDFObjectParser, PDFXRefStreamParser, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFObject, type PDFPage } from "pdf-lib";
import { file, isBytes, stem, type Bytes, type Tool } from "./kit";
import { loadPdf, newSecurity, PERMS, permList, saveEncrypted, type Algo, type JS } from "./pdf-crypt";
import { arr, asPdf, bytesIn, contents, decoded, dict, get, isPdf, latin1, name, nums, open, openFull, ops, PAGES_IN, PDF_IN, pageImages, pageList, pdfFile, placedImages, reader, resEntries, rot, same, save, T, text, type Probe } from "./pdf-kit";
import { I, pages as nPages, sample, three } from "./pdf-fixtures";
import { linearize, readLinearization } from "./pdf-linear";
import { markdownBlocks, typeset } from "./pdf-make";
import { tools as editTools } from "./pdf-edit";
import { tools as convertTools } from "./pdf-convert";

// ---- inspection helpers
const SIZES: [string, number, number][] = [["A4", 595.28, 841.89], ["Letter", 612, 792], ["Legal", 612, 1008], ["A3", 841.89, 1190.55], ["A5", 419.53, 595.28], ["Tabloid", 792, 1224], ["B5", 498.9, 708.66]];
export const paperName = (w: number, h: number) => { const [a, b] = [Math.min(w, h), Math.max(w, h)], hit = SIZES.find(([, x, y]) => Math.abs(x - a) < 3 && Math.abs(y - b) < 3); return `${hit ? hit[0] + " " : ""}${w > h ? "landscape" : "portrait"}`; };
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Displayed size (crop box, turned by /Rotate). */
export const sizeOf = (p: PDFPage) => { const b = p.getCropBox(), r = rot(p), [w, h] = r % 180 ? [b.height, b.width] : [b.width, b.height]; return { width: r2(w), height: r2(h), rotate: r }; };
const META = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "CreationDate", "ModDate"];
const readDate = (s: string) => { const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?/.exec(s); return m ? `${m[1]}-${m[2] ?? "01"}-${m[3] ?? "01"}${m[4] ? ` ${m[4]}:${m[5] ?? "00"}:${m[6] ?? "00"}` : ""}` : s; };
function meta(doc: PDFDocument): Record<string, string> {
  const info = dict(doc, doc.context.trailerInfo.Info), out: Record<string, string> = {};
  for (const k of META) { const v = text(doc.context.lookup(get(info, k))); if (v) out[k] = /Date$/.test(k) ? readDate(v) : v; }
  return out;
}
export const linearized = (data: Uint8Array) => /^\s*\d+\s+\d+\s+obj\s*<<\s*\/Linearized/.test(latin1(data.subarray(0, 1024)).replace(/^%PDF[^\n]*\n(%[^\n]*\n)?/, ""));
const secInfo = (e: Record<string, JS> | undefined) => {
  if (!e) return null;
  const v = Number(e.V), cf = (e.CF as Record<string, Record<string, JS>> | undefined)?.[String(e.StmF)], cfm = cf?.CFM;
  const method = v >= 5 || cfm === "AESV3" ? "AES-256" : cfm === "AESV2" ? "AES-128" : `RC4 ${v === 1 ? 40 : Number(e.Length ?? 40)}-bit`;
  return { filter: String(e.Filter ?? "?"), method, revision: Number(e.R), version: v, permissions: Object.fromEntries(permList(Number(e.P) | 0)), encryptMetadata: e.EncryptMetadata !== false };
};
/** Embedded files: the /EmbeddedFiles name tree, then file-attachment annotations on the pages. */
export function attachments(doc: PDFDocument) {
  const out: { name: string; size: number; desc: string; mime: string; data: () => Uint8Array; page?: number }[] = [];
  const add = (specObj: PDFObject | undefined, key: string, page?: number) => {
    const spec = dict(doc, specObj), efs = dict(doc, get(spec, "EF")), s = doc.context.lookup(get(efs, "UF") ?? get(efs, "F"));
    if (!(s instanceof PDFStream)) return;
    const data = decoded(s), mime = name(get(s.dict, "Subtype"))?.replace(/#2f/gi, "/") ?? "application/octet-stream";
    out.push({ name: text(get(spec, "UF") ?? get(spec, "F")) || key || "attachment", size: data.length, desc: text(get(spec, "Desc")), mime, data: () => data, page });
  };
  const walk = (node: PDFDict | undefined, depth = 0) => {
    if (!node || depth > 32) return;
    const names = arr(doc, get(node, "Names"));
    for (let k = 0; k + 1 < names.length; k += 2) add(names[k + 1], text(names[k]));
    arr(doc, get(node, "Kids")).forEach((kid) => walk(dict(doc, kid), depth + 1));
  };
  walk(dict(doc, get(dict(doc, get(doc.catalog, "Names")), "EmbeddedFiles")));
  doc.getPages().forEach((p, k) => arr(doc, p.node.get(PDFName.of("Annots"))).forEach((a) => { const d = dict(doc, a); if (name(get(d, "Subtype")) === "FileAttachment") add(get(d, "FS"), "", k + 1); }));
  return out;
}
const version = (data: Uint8Array) => /%PDF-(\d\.\d)/.exec(latin1(data.subarray(0, 32)))?.[1] ?? "?";
async function infoJson(data: Uint8Array, password?: string) {
  const { doc } = await openFull({ pdf: file("x.pdf", data) }, "pdf", password), { enc } = await loadPdf(data, "", false).catch(() => ({ enc: undefined }));
  return {
    version: version(data), pages: doc.getPageCount(), fileSize: data.length, objects: doc.context.largestObjectNumber, metadata: meta(doc),
    pageSizes: doc.getPages().map(sizeOf), encryption: secInfo(enc), linearized: linearized(data),
    tagged: get(dict(doc, get(doc.catalog, "MarkInfo")), "Marked") === PDFBool.True, formFields: doc.getForm().getFields().length, attachments: attachments(doc).length,
    repaired: !xrefOk(data),
  };
}
const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
/** qpdf-style JSON value. */
export function jsonValue(o: PDFObject | undefined, depth = 0): unknown {
  if (depth > 64 || !o) return null;
  if (o instanceof PDFRef) return `${o.objectNumber} ${o.generationNumber} R`;
  if (o instanceof PDFName) return "/" + o.decodeText();
  if (o instanceof PDFNumber) return o.asNumber();
  if (o instanceof PDFBool) return o === PDFBool.True;
  if (o instanceof PDFString || o instanceof PDFHexString) { const t = o.decodeText(); return /^[\x20-\x7e -￿\n\r\t]*$/.test(t) && !t.includes("�") ? "u:" + t : "b:" + Array.from(o.asBytes(), (b) => b.toString(16).padStart(2, "0")).join(""); }
  if (o instanceof PDFArray) return o.asArray().map((x) => jsonValue(x, depth + 1));
  if (o instanceof PDFDict) return Object.fromEntries(o.entries().map(([k, v]) => ["/" + k.decodeText(), jsonValue(v, depth + 1)]));
  if (o instanceof PDFStream) return { stream: { dict: jsonValue(o.dict, depth + 1) } };
  return null;
}

// ---- checks
/** startxref points at an xref table or an xref stream object. */
export const xrefOk = (b: Uint8Array) => { const s = latin1(b.subarray(Math.max(0, b.length - 1024))), m = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(s), at = Number(m?.[1]); return !!m && /^(xref|\d+\s+\d+\s+obj)/.test(latin1(b.subarray(at, at + 24))); };
type Issue = { level: "error" | "warning"; msg: string };
const DECODABLE = new Set(["FlateDecode", "LZWDecode", "ASCIIHexDecode", "ASCII85Decode", "RunLengthDecode"]);
/** /Size of the last trailer (classic trailer or cross-reference stream dictionary). */
function trailerSize(b: Uint8Array): number | undefined {
  const at = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(latin1(b.subarray(Math.max(0, b.length - 1024))))?.[1] ?? NaN);
  if (!(at < b.length)) return undefined;
  const seg = latin1(b.subarray(at, /^xref/.test(latin1(b.subarray(at, at + 4))) ? b.length : at + 4096)), dictText = seg.startsWith("xref") ? seg.slice(seg.indexOf("trailer")) : seg.slice(0, seg.indexOf("stream") + 1 || undefined);
  const m = /\/Size\s+(\d+)/.exec(dictText);
  return m ? +m[1] : undefined;
}
/** What a reader that trusts the cross-reference table would complain about (pdf-lib scans the objects and never reads it):
 * the header's position, then each in-use entry of every xref section (tables and streams, following /Prev and /XRefStm)
 * must point at "n g obj". Messages are the old parser's. */
export function xrefWarnings(b: Uint8Array): string[] {
  const out: string[] = [], warn = (m: string) => out.length < 200 && !out.includes(m) && out.push(m), at0 = latin1(b.subarray(0, 1024)).indexOf("%PDF-");
  if (at0 > 0) warn(`header at byte ${at0}, not 0`);
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(latin1(b.subarray(Math.max(0, b.length - 1024))))?.[1] ?? NaN), seen = new Set<number>(), offsets = new Map<number, number>(), todo = [start];
  try {
    while (todo.length) {
      const at = todo.shift()!;
      if (!(at >= 0 && at < b.length) || seen.has(at) || seen.size > 64) continue;
      seen.add(at);
      const head = latin1(b.subarray(at, at + 32));
      if (head.startsWith("xref")) {
        const t = latin1(b.subarray(at + 4)), end = t.indexOf("trailer"), tok = t.slice(0, end < 0 ? undefined : end).trim().split(/\s+/).filter(Boolean);
        for (let k = 0; k + 1 < tok.length; ) {
          const first = +tok[k], count = +tok[k + 1];
          k += 2;
          for (let j = 0; j < count && k + 2 < tok.length; j++, k += 3) if (tok[k + 2] === "n" && !offsets.has(first + j)) offsets.set(first + j, +tok[k]);
        }
        const tr = end < 0 ? "" : t.slice(end, t.indexOf("startxref", end) >>> 0);
        for (const key of ["XRefStm", "Prev"]) { const m = new RegExp(`/${key}\\s+(\\d+)`).exec(tr); if (m) todo.push(+m[1]); }
      } else {
        const m = /^\s*\d+\s+\d+\s+obj/.exec(head);
        if (!m) throw new Error(`no xref at byte ${at}`);
        const ctx = PDFContext.create(), s = PDFObjectParser.forBytes(b.subarray(at + m[0].length), ctx).parseObject();
        if (!(s instanceof PDFRawStream) || name(get(s.dict, "Type")) !== "XRef") throw new Error(`object at byte ${at} isn't a cross-reference stream`);
        for (const e of PDFXRefStreamParser.forStream(s).parseIntoContext()) if (!e.deleted && !e.inObjectStream && !offsets.has(e.ref.objectNumber)) offsets.set(e.ref.objectNumber, e.offset);
        const prev = s.dict.lookup(PDFName.of("Prev"));
        if (prev instanceof PDFNumber) todo.push(prev.asNumber());
      }
    }
  } catch (e) { warn(`xref unreadable (${(e as Error).message}); rebuilt by scanning`); return out; }
  for (const [n, off] of [...offsets].sort((x, y) => x[0] - y[0])) {
    const m = /^\s*(\d+)\s+\d+\s+obj/.exec(latin1(b.subarray(off, off + 32)));
    if (!m || +m[1] !== n) warn(`xref offset wrong for object ${n}; rebuilt by scanning`);
  }
  return out;
}
/** `enc` is the file's /Encrypt dictionary, when it has one (from openFull/loadPdf). */
export function inspect(doc: PDFDocument, b: Uint8Array, strict: boolean, enc?: unknown): Issue[] {
  const out: Issue[] = [], ctx = doc.context, add = (level: Issue["level"], msg: string) => out.length < 300 && out.push({ level, msg });
  if (latin1(b.subarray(0, 5)) !== "%PDF-") add("error", "file doesn't start with %PDF-");
  if (!latin1(b.subarray(Math.max(0, b.length - 1024))).includes("%%EOF")) add(strict ? "error" : "warning", "no %%EOF marker at the end (truncated file?)");
  if (!xrefOk(b)) add("error", "cross-reference table is damaged (startxref doesn't point at it)");
  const objs = ctx.enumerateIndirectObjects(), used = new Set(objs.map(([r]) => r.objectNumber)), size = trailerSize(b), maxNum = Math.max(0, ...used), ver = version(b);
  if (strict && size && size <= maxNum) add("error", `trailer /Size ${size} is smaller than the highest object number + 1 (${maxNum + 1})`);
  if (enc && !ctx.trailerInfo.ID) add("error", "encrypted file without a trailer /ID");
  if (strict && ver < "1.5") { const m = /\/Type\s*\/(XRef|ObjStm)\b/.exec(latin1(b)); if (m) add("error", `${m[1]} streams need PDF 1.5 (file says ${ver})`); }
  let dangling = 0;
  const scan = (o: PDFObject, depth = 0) => {
    if (depth > 64) return;
    if (o instanceof PDFRef) { if (!used.has(o.objectNumber)) dangling++; }
    else if (o instanceof PDFArray) o.asArray().forEach((x) => scan(x, depth + 1));
    else if (o instanceof PDFDict) o.entries().forEach(([, x]) => scan(x, depth + 1));
    else if (o instanceof PDFStream) scan(o.dict, depth + 1);
  };
  for (const [{ objectNumber: n }, o] of objs) {
    if (o instanceof PDFInvalidObject) { add("error", `object ${n} is listed but can't be read`); continue; }
    scan(o);
    if (o instanceof PDFRawStream) {
      const len = ctx.lookup(get(o.dict, "Length")), fo = ctx.lookup(get(o.dict, "Filter")), filters = (fo instanceof PDFArray ? fo.asArray() : fo ? [fo] : []).map((x) => name(x) ?? ""), filt = filters[0];
      if (!len) add("warning", `object ${n}: stream /Length missing`);
      if (len instanceof PDFNumber && len.asNumber() !== o.contents.length) add(strict ? "error" : "warning", `object ${n}: /Length says ${len.asNumber()} but the stream holds ${o.contents.length} bytes`);
      if (filters.length && filters.every((f) => DECODABLE.has(f))) {
        try { if (o.contents.length > 8 && !decodePDFRawStream(o).decode().length) add("error", `object ${n}: stream decodes to nothing (corrupt compressed data)`); }
        catch (e) { add("error", `object ${n}: stream can't be decoded (${(e as Error).message})`); }
      }
      if (strict && name(get(o.dict, "Subtype")) === "Image" && get(o.dict, "ImageMask") !== PDFBool.True && filt !== "JPXDecode")
        for (const k of ["Width", "Height", "BitsPerComponent", "ColorSpace"]) if (!get(o.dict, k)) add("error", `object ${n}: image without /${k}`);
    } else if (strict && o instanceof PDFDict && name(get(o, "Type")) === "Font") {
      const sub = name(get(o, "Subtype")), base = name(get(o, "BaseFont")) ?? "";
      if (!sub) add("error", `object ${n}: font without /Subtype`);
      else if (sub !== "Type3" && !base) add("error", `object ${n}: ${sub} font without /BaseFont`);
      if (sub === "Type0" && !arr(doc, get(o, "DescendantFonts")).length) add("error", `object ${n}: Type0 font without /DescendantFonts`);
      if ((sub === "Type1" || sub === "TrueType") && !get(o, "Widths") && !/^(Times|Helvetica|Courier|Symbol|ZapfDingbats)/.test(base)) add("warning", `object ${n}: font ${base} has no /Widths`);
    }
  }
  if (!(ctx.lookup(ctx.trailerInfo.Root) instanceof PDFDict)) add("warning", "no document catalog via xref; rebuilt by scanning");
  if (xrefOk(b)) for (const w of xrefWarnings(b)) add(/offset|header/.test(w) && strict ? "error" : "warning", w);
  if (dangling) add(strict ? "error" : "warning", `${dangling} reference(s) point to objects that don't exist`);
  if (name(get(doc.catalog, "Type")) !== "Catalog") add(strict ? "error" : "warning", "document catalog has no /Type /Catalog");
  const tree = dict(doc, get(doc.catalog, "Pages"));
  if (!tree) add("error", "catalog has no /Pages tree");
  else { // walk /Kids ourselves: pdf-lib skips leaves without /Type /Page
    const leaves: PDFDict[] = [], seen = new Set<PDFDict>(), go = (d: PDFDict | undefined, depth: number) => { if (!d || seen.has(d) || depth > 64) return; seen.add(d); const kids = get(d, "Kids"); if (kids || name(get(d, "Type")) === "Pages") arr(doc, kids).forEach((k) => go(dict(doc, k), depth + 1)); else leaves.push(d); };
    go(tree, 0);
    if (!leaves.length && objs.some(([, o]) => o instanceof PDFDict && name(get(o, "Type")) === "Page")) add("warning", "page tree empty or broken; pages found by scanning");
    const count = (ctx.lookup(get(tree, "Count")) as PDFNumber | undefined)?.asNumber?.() ?? -1;
    if (count !== leaves.length) add(strict ? "error" : "warning", `page tree /Count is ${count} but ${leaves.length} pages were found`);
    if (strict) leaves.forEach((d, i) => { if (name(get(d, "Type")) !== "Page") add("error", `page ${i + 1}: missing /Type /Page`); });
  }
  doc.getPages().forEach((p, i) => {
    if (!p.node.Resources()) add(strict ? "error" : "warning", `page ${i + 1}: no /Resources`);
    const fonts = new Set(resEntries(doc, p, "Font").map(([k]) => k)), xo = new Set(resEntries(doc, p, "XObject").map(([k]) => k));
    for (const o of ops(pageContents(doc, p))) {
      if (o.op === "Tf" && o.args[0]?.startsWith("/") && !fonts.has(o.args[0].slice(1))) add("error", `page ${i + 1}: uses font ${o.args[0]} that isn't in its resources`);
      if (o.op === "Do" && o.args[0]?.startsWith("/") && !xo.has(o.args[0].slice(1))) add("error", `page ${i + 1}: draws ${o.args[0]} that isn't in its resources`);
    }
  });
  return out;
}
const pageContents = (doc: PDFDocument, p: PDFPage) => { try { return contents(doc, p); } catch { return new Uint8Array(0); } };
// ---- TIFF wrapper for CCITT fax images (so they keep their native compression)
// The fax codes say which runs are white whatever /BlackIs1 says, so the TIFF is WhiteIsZero unless /Decode [1 0] inverts it.
function ccittTiff(data: Uint8Array, w: number, h: number, parms: PDFDict | undefined, inverted: boolean): Uint8Array {
  const k = (get(parms, "K") as PDFNumber | undefined)?.asNumber?.() ?? 0, align = get(parms, "EncodedByteAlign") === PDFBool.True;
  const tags: [number, number, number][] = [[256, 4, w], [257, 4, h], [258, 3, 1], [259, 3, k < 0 ? 4 : 3], [262, 3, inverted ? 1 : 0], [273, 4, 0], [277, 3, 1], [278, 4, h], [279, 4, data.length]];
  if (k >= 0) tags.push([292, 4, (k > 0 ? 1 : 0) | (align ? 4 : 0)]);
  const ifd = 8, dataAt = ifd + 2 + tags.length * 12 + 4, out = new Uint8Array(dataAt + data.length), dv = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]); dv.setUint32(4, ifd, true); dv.setUint16(ifd, tags.length, true);
  tags.forEach(([tag, type, v], i) => { const o = ifd + 2 + i * 12; dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, 1, true); if (type === 3) dv.setUint16(o + 8, v, true); else dv.setUint32(o + 8, tag === 273 ? dataAt : v, true); });
  out.set(data, dataAt);
  return out;
}
/** A CCITT image's fax data (filters before CCITTFaxDecode undone) and its decode parameters. */
function faxData(doc: PDFDocument, s: PDFStream) {
  const filt = doc.context.lookup(get(s.dict, "Filter")), fs = filt instanceof PDFArray ? filt.asArray() : [filt], dp = doc.context.lookup(get(s.dict, "DecodeParms")), ps = dp instanceof PDFArray ? dp.asArray() : [dp];
  const raw = s instanceof PDFRawStream ? s.contents : s.getContents();
  if (fs.length < 2) return { data: raw, parms: dict(doc, ps[0]) };
  const pre = doc.context.obj({}) as PDFDict;
  pre.set(PDFName.of("Filter"), doc.context.obj(fs.slice(0, -1)));
  if (dp instanceof PDFArray) pre.set(PDFName.of("DecodeParms"), doc.context.obj(ps.slice(0, -1).map((x) => x ?? null)));
  return { data: decodePDFRawStream(PDFRawStream.of(pre, raw)).decode(), parms: dict(doc, ps[fs.length - 1]) };
}
const fmtBox = (b: number[]) => `[${b.map(r2).join(" ")}]`;
const PROTECTED = async () => { const d = await open({ pdf: await three() }); return file("locked.pdf", await saveEncrypted(d, newSecurity("secret", "owner")), "application/pdf"); };
/** New document with the given pages (copied, so pages may repeat). */
async function assemble(parts: [PDFDocument, number[]][]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const [doc, idx] of parts) for (const p of await out.copyPages(doc, idx)) out.addPage(p);
  return save(out);
}
const titles = (p: Probe) => p.titles, texts = (p: Probe) => p.texts;

export const tools: Tool[] = [
  T("pdf.page-count", "PDF Page Count", "How many pages a PDF has.", [PDF_IN], async (i) => (await open(i)).getPageCount(), () => [[I({ pdf: three() }), 3], [I({ pdf: nPages(7) }), 7]]),
  T("pdf.info", "PDF Info", "Version, pages, page size, title, author, producer, dates and encryption at a glance.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    async (i) => {
      const j = await infoJson(bytesIn(i).data, String(i.password ?? "")), s0 = j.pageSizes[0];
      const lines = [`PDF version: ${j.version}`, `Pages: ${j.pages}`, s0 && `Page size: ${s0.width} × ${s0.height} pt (${paperName(s0.width, s0.height)})${new Set(j.pageSizes.map((s) => `${s.width}x${s.height}`)).size > 1 ? ", mixed sizes" : ""}`,
        ...Object.entries(j.metadata).map(([k, v]) => `${k.replace(/Date$/, " date")}: ${v}`), `Encrypted: ${j.encryption ? j.encryption.method : "no"}`, `Linearized (fast web view): ${j.linearized ? "yes" : "no"}`,
        `Tagged: ${j.tagged ? "yes" : "no"}`, `Form fields: ${j.formFields}`, `Attachments: ${j.attachments}`, `File size: ${kb(j.fileSize)}`, `Objects: ${j.objects}`, j.repaired ? "Note: the file's cross-reference table is damaged." : ""];
      return lines.filter(Boolean).join("\n");
    },
    () => [[I({ pdf: three() }), (o) => typeof o === "string" && o.includes("Pages: 3") && o.includes("Title: Sample Doc") && o.includes("Author: Ada") && o.includes("Letter portrait")], [I({ pdf: PROTECTED(), password: "secret" }), (o) => String(o).includes("Encrypted: AES-256")]]),
  T("pdf.info-json", "PDF Info (JSON)", "Version, page sizes, metadata, encryption and permissions as JSON.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    (i) => infoJson(bytesIn(i).data, String(i.password ?? "")),
    () => [[I({ pdf: three() }), (o) => { const j = o as Awaited<ReturnType<typeof infoJson>>; return j.pages === 3 && j.metadata.Title === "Sample Doc" && j.pageSizes[0].width === 612 && j.encryption === null; }],
      [I({ pdf: PROTECTED(), password: "secret" }), (o) => { const e = (o as Awaited<ReturnType<typeof infoJson>>).encryption; return e?.method === "AES-256" && e.revision === 6 && e.permissions.print === true; }]]),
  T("pdf.page-sizes", "PDF Page Sizes", "Size in points (and paper name) and rotation of every page.", [PDF_IN],
    async (i) => (await open(i)).getPages().map((p, n) => { const s = sizeOf(p); return `Page ${n + 1}: ${s.width} × ${s.height} pt (${paperName(s.width, s.height)})${s.rotate ? `, rotated ${s.rotate}°` : ""}`; }).join("\n"),
    () => [[I({ pdf: three() }), "Page 1: 612 × 792 pt (Letter portrait)\nPage 2: 612 × 792 pt (Letter portrait)\nPage 3: 612 × 792 pt (Letter portrait)"],
      [I({ pdf: sample("rot", ["A"], { size: [595.28, 841.89], rotate: 90 }) }), "Page 1: 841.89 × 595.28 pt (A4 landscape), rotated 90°"]]),
  T("pdf.page-boxes", "PDF Page Boxes", "Media, crop, bleed, trim and art box of every page.", [PDF_IN],
    async (i) => (await open(i)).getPages().map((p, n) => `Page ${n + 1}: ` + (["Media", "Crop", "Bleed", "Trim", "Art"] as const).map((k) => {
      const b = { Media: p.getMediaBox(), Crop: p.getCropBox(), Bleed: p.getBleedBox(), Trim: p.getTrimBox(), Art: p.getArtBox() }[k];
      return `${k}Box ${fmtBox([b.x, b.y, b.x + b.width, b.y + b.height])}${k !== "Media" && !p.node.get(PDFName.of(`${k}Box`)) ? " (default)" : ""}`;
    }).join(", ")).join("\n"),
    () => [[I({ pdf: nPages(1) }), "Page 1: MediaBox [0 0 612 792], CropBox [0 0 612 792] (default), BleedBox [0 0 612 792] (default), TrimBox [0 0 612 792] (default), ArtBox [0 0 612 792] (default)"],
      [I({ pdf: sample("a4", ["A"], { size: [595, 842] }) }), (o) => String(o).startsWith("Page 1: MediaBox [0 0 595 842]")]]),
  T("pdf.fonts", "PDF Fonts", "Every font used: type, encoding, embedded or not, subset, Unicode map, pages.", [PDF_IN],
    async (i) => {
      const doc = await open(i), seen = new Map<PDFDict, Set<number>>();
      doc.getPages().forEach((p, n) => resEntries(doc, p, "Font").forEach(([, f]) => { const d = dict(doc, f); if (d) seen.set(d, (seen.get(d) ?? new Set()).add(n + 1)); }));
      if (!seen.size) return "No fonts (the pages have no text, or text is drawn as images/outlines).";
      return [...seen].map(([d, pages]) => {
        const base = name(get(d, "BaseFont")) ?? "(unnamed)", enc = doc.context.lookup(get(d, "Encoding")), type = name(get(d, "Subtype")) ?? "?";
        const encName = name(enc) ?? (enc instanceof PDFStream ? "embedded CMap" : enc instanceof PDFDict ? `${name(get(enc, "BaseEncoding")) ?? "built-in"} + Differences` : "built-in");
        const desc = dict(doc, get(d, "DescendantFonts") && arr(doc, get(d, "DescendantFonts"))[0]), fd = dict(doc, get(desc ?? d, "FontDescriptor"));
        const sub = type === "Type0" ? `Type0/${name(get(desc, "Subtype")) ?? "?"}` : type, embedded = ["FontFile", "FontFile2", "FontFile3"].some((k) => get(fd, k)) || type === "Type3";
        return `${base} — ${sub}, ${encName}, ${embedded ? "embedded" : "not embedded"}${/^[A-Z]{6}\+/.test(base) ? ", subset" : ""}${get(d, "ToUnicode") ? ", ToUnicode" : ""} — pages ${[...pages].join(",")}`;
      }).join("\n");
    },
    () => [[I({ pdf: three() }), "Helvetica — Type1, WinAnsiEncoding, not embedded — pages 1,2,3"],
      [typeset(markdownBlocks("# Head\n\n**bold** and `code`")).then((d) => ({ pdf: file("md.pdf", d, "application/pdf") })), (o) => /^Helvetica-Bold — Type1/m.test(String(o)) && /^Courier — Type1/m.test(String(o))]]),
  T("pdf.resources", "PDF Resources per Page", "Fonts, images, forms, shadings, patterns and graphics states each page uses.", [PDF_IN],
    async (i) => {
      const doc = await open(i), sz = (v: PDFObject) => { const s = doc.context.lookup(v) as PDFStream; return `${nums(doc, get(s.dict, "Width"))[0] ?? (doc.context.lookup(get(s.dict, "Width")) as PDFNumber).asNumber()}×${(doc.context.lookup(get(s.dict, "Height")) as PDFNumber).asNumber()}`; };
      return doc.getPages().map((p, n) => {
        const part = (k: string, label: string, f?: (v: PDFObject) => string) => { const e = resEntries(doc, p, k); return e.length ? `${label}: ${e.map(([key, v]) => `/${key}${f ? ` ${f(v)}` : ""}`).join(", ")}` : ""; };
        const xo = resEntries(doc, p, "XObject"), kind = (v: PDFObject) => name(get(dict(doc, v), "Subtype")), imgs = xo.filter(([, v]) => kind(v) === "Image"), forms = xo.filter(([, v]) => kind(v) === "Form");
        const items = [part("Font", "Fonts", (v) => `(${name(get(dict(doc, v), "BaseFont")) ?? "?"})`), imgs.length ? `Images: ${imgs.map(([k, v]) => `/${k} (${sz(v)})`).join(", ")}` : "", forms.length ? `Forms: ${forms.map(([k]) => "/" + k).join(", ")}` : "", part("Shading", "Shadings"), part("Pattern", "Patterns"), part("ExtGState", "Graphics states"), part("ColorSpace", "Colour spaces")].filter(Boolean);
        return `Page ${n + 1}:${items.length ? "\n  " + items.join("\n  ") : " (none)"}`;
      }).join("\n");
    },
    () => [[I({ pdf: sample("img", ["With image"], { image: "png" }) }), (o) => /Fonts: \/Helvetica-\d+ \(Helvetica\)/.test(String(o)) && /Images: \/Image-\d+ \(64×48\)/.test(String(o))],
      [I({ pdf: three() }), (o) => /Page 3:\n {2}Fonts: \/Helvetica-\d+ \(Helvetica\)/.test(String(o)) && !String(o).includes("Images")]]),
  T("pdf.images-list", "List PDF Images", "Table of images: page, pixel size, colour, compression, size and effective DPI.", [PDF_IN],
    async (i) => {
      const doc = await open(i), list = placedImages(doc);
      if (!list.length) return "No images.";
      return ["page  name  pixels  colour  bpc  filter  bytes  dpi", ...list.map((m) => {
        const d = m.s.dict, csObj = doc.context.lookup(get(d, "ColorSpace")), csArr = csObj instanceof PDFArray ? csObj.asArray() : [];
        const cs = name(csObj)?.replace("Device", "") ?? (name(csArr[0]) === "ICCBased" ? `ICC(${(doc.context.lookup(get(dict(doc, csArr[1]), "N")) as PDFNumber)?.asNumber()})` : name(csArr[0]) ?? "?");
        const filt = doc.context.lookup(get(d, "Filter")), filters = filt instanceof PDFArray ? filt.asArray().map((x) => name(x)) : [name(filt)].filter(Boolean);
        const bpc = (doc.context.lookup(get(d, "BitsPerComponent")) as PDFNumber | undefined)?.asNumber() ?? 1, size = m.s instanceof PDFRawStream ? m.s.contents.length : m.s.getContents().length;
        return `${m.page}  ${m.name}  ${m.w}×${m.h}  ${get(d, "ImageMask") === PDFBool.True ? "mask" : cs}  ${bpc}  ${filters.join("+") || "none"}  ${size}  ${Math.round((m.w * 72) / Math.max(m.placedW, 1e-6))}×${Math.round((m.h * 72) / Math.max(m.placedH, 1e-6))}`;
      })].join("\n");
    },
    () => [[I({ pdf: sample("jpg", ["With JPEG"], { image: "jpeg" }) }), (o) => /1 {2}Image-\d+ {2}64×48 {2}RGB {2}8 {2}DCTDecode {2}\d+ {2}36×36/.test(String(o))],
      [I({ pdf: sample("hidpi-png", ["Png"], { image: "png", small: true }) }), (o) => /1\s+Image-\d+\s+64×48\s+RGB\s+8\s+FlateDecode\s+\d+\s+144×144/.test(String(o))]]),
  T("pdf.images", "Extract PDF Images", "Save every embedded image: JPEG/JPEG 2000 as-is, fax images as TIFF, others as PNG.", [PDF_IN],
    async (i) => {
      const f = bytesIn(i), doc = await open(i), out: Bytes[] = [], seen = new Set<PDFStream>(), js = await reader(await save(doc));
      const decodedPx = new Map<number, Awaited<ReturnType<typeof pageImages>>>();
      for (const m of placedImages(doc)) {
        if (seen.has(m.s)) continue;
        seen.add(m.s);
        const filt = doc.context.lookup(get(m.s.dict, "Filter")), last = name(filt instanceof PDFArray ? filt.asArray()[filt.size() - 1] : filt), base = `${stem(f.name || "pdf")}-${String(out.length + 1).padStart(3, "0")}`;
        if ((last === "DCTDecode" || last === "JPXDecode") && m.s instanceof PDFRawStream && (!(filt instanceof PDFArray) || filt.size() === 1)) { out.push(file(`${base}.${last === "DCTDecode" ? "jpg" : "jp2"}`, m.s.contents, last === "DCTDecode" ? "image/jpeg" : "image/jp2")); continue; }
        if (last === "CCITTFaxDecode") { const fx = faxData(doc, m.s); out.push(file(`${base}.tif`, ccittTiff(fx.data, m.w, m.h, fx.parms, nums(doc, get(m.s.dict, "Decode"))[0] === 1), "image/tiff")); continue; }
        if (!decodedPx.has(m.page)) decodedPx.set(m.page, await pageImages(js, m.page - 1));
        const r = m.ref && decodedPx.get(m.page)!.get(m.ref.toString());
        if (r) out.push(file(`${base}.png`, pngEncode({ width: r.w, height: r.h, data: r.data, channels: r.c }), "image/png"));
      }
      void js.loadingTask.destroy();
      return out.length ? out : "No images found.";
    },
    () => [[I({ pdf: sample("jpg", ["With JPEG"], { image: "jpeg" }) }), (o) => Array.isArray(o) && o.length === 1 && (o[0] as Bytes).name.endsWith(".jpg") && (o[0] as Bytes).data[0] === 0xff],
      [I({ pdf: sample("img", ["With image"], { image: "png" }) }), (o) => Array.isArray(o) && (o[0] as Bytes).name.endsWith(".png") && (o[0] as Bytes).data[1] === 0x50],
      [I({ pdf: sample("fax", ["Fax"], { ccitt: true }) }), (o) => { const t = Array.isArray(o) && (o[0] as Bytes); return !!t && t.name.endsWith(".tif") && t.mime === "image/tiff" && latin1(t.data.subarray(0, 4)) === "II*\0" && same(Array.from(t.data.subarray(-4)), [0xff, 0x00, 0x10, 0x01]) && t.data.includes(4); }]]),
  T("pdf.attachments", "List PDF Attachments", "Files embedded in a PDF, with size and description.", [PDF_IN],
    async (i) => { const a = attachments(await open(i)); return a.length ? a.map((x) => `${x.name} — ${kb(x.size)}${x.desc ? ` — ${x.desc}` : ""}${x.page ? ` (on page ${x.page})` : ""}`).join("\n") : "No attachments."; },
    () => [[I({ pdf: sample("att", ["Has a file"], { attach: true }) }), "notes.txt — 11 B — Meeting notes"], [I({ pdf: three() }), "No attachments."],
      [I({ pdf: sample("att-annot", ["Pinned"], { attach: true, fileNote: true }) }), "notes.txt — 11 B — Meeting notes\npinned.txt — 11 B — Pinned file (on page 1)"]]),
  T("pdf.attachment-extract", "Extract PDF Attachment", "Save one embedded file (by name; empty = the first).", [PDF_IN, { name: "key", label: "Attachment name", hint: "e.g. invoice.xml" }],
    async (i) => {
      const a = attachments(await open(i)), key = String(i.key ?? "").trim(), hit = key ? a.find((x) => x.name === key) ?? a.find((x) => x.name.toLowerCase().includes(key.toLowerCase())) : a[0];
      if (!hit) throw new Error(a.length ? `No attachment “${key}”. Available: ${a.map((x) => x.name).join(", ")}` : "This PDF has no attachments");
      return file(hit.name, hit.data(), hit.mime);
    },
    () => [[I({ pdf: sample("att", ["Has a file"], { attach: true }), key: "notes.txt" }), file("notes.txt", "hello notes", "text/plain")], [I({ pdf: sample("att", ["Has a file"], { attach: true }) }), (o) => isBytes(o) && latin1(o.data) === "hello notes"],
      [I({ pdf: sample("att-annot", ["Pinned"], { attach: true, fileNote: true }), key: "pinned" }), file("pinned.txt", "pinned data", "text/plain")]]),
  T("pdf.encryption-info", "PDF Encryption Info", "Encryption method, key length and permission flags (no password needed).", [PDF_IN],
    async (i) => {
      const s = secInfo((await loadPdf(bytesIn(i).data, "", false)).enc);
      if (!s) return "Not encrypted. All permissions allowed.";
      return [`Encrypted: ${s.method} (standard security handler, R${s.revision}, V${s.version})`, `Metadata encrypted: ${s.encryptMetadata ? "yes" : "no"}`, "Permissions:", ...Object.entries(s.permissions).map(([k, v]) => `  ${k}: ${v ? "allowed" : "not allowed"}`)].join("\n");
    },
    () => [[I({ pdf: three() }), "Not encrypted. All permissions allowed."],
      [three().then(async (t) => ({ pdf: file("r.pdf", await saveEncrypted(await open({ pdf: t }), newSecurity("", "boss", ["print"], "aes-128")), "application/pdf") })), (o) => String(o).includes("AES-128") && String(o).includes("print: allowed") && String(o).includes("copy: not allowed")]]),
  T("pdf.structure", "PDF Structure (JSON)", "Every object of the file and the trailer as JSON (qpdf-style).", [PDF_IN],
    async (i) => {
      const f = bytesIn(i), doc = await open(i), ctx = doc.context, objs: Record<string, unknown> = {};
      for (const [r, o] of ctx.enumerateIndirectObjects()) objs[`obj:${r.objectNumber} ${r.generationNumber} R`] = o instanceof PDFStream ? jsonValue(o) : { value: jsonValue(o) };
      objs.trailer = { value: Object.fromEntries(Object.entries(ctx.trailerInfo).filter(([, v]) => v).map(([k, v]) => ["/" + k, jsonValue(v as PDFObject)])) };
      const json = { version: 2, parameters: { decodelevel: "none" }, qpdf: [{ jsonversion: 2, pdfversion: version(f.data), pushedinheritedpageresources: false, calledgetallpages: true, maxobjectid: ctx.largestObjectNumber }, objs] };
      return file(`${stem(f.name || "document")}.json`, JSON.stringify(json, null, 1), "application/json");
    },
    () => [[I({ pdf: nPages(1) }), (o) => { const j = JSON.parse(latin1((o as Bytes).data)); const objs = j.qpdf[1]; return objs.trailer.value["/Root"].endsWith(" R") && Object.values(objs).some((v) => (v as { value?: Record<string, unknown> }).value?.["/Type"] === "/Page"); }],
      [I({ pdf: three() }), (o) => Object.values(JSON.parse(latin1((o as Bytes).data)).qpdf[1]).filter((v) => (v as { value?: Record<string, unknown> }).value?.["/Type"] === "/Page").length === 3]]),
  T("pdf.check", "Check PDF Integrity", "Structural check: unreadable objects, broken streams, damaged xref, missing resources.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    async (i) => { const { doc, enc } = await openFull(i), issues = inspect(doc, bytesIn(i).data, false, enc); return issues.length ? `${issues.filter((x) => x.level === "error").length} error(s), ${issues.filter((x) => x.level === "warning").length} warning(s):\n` + issues.map((x) => `${x.level}: ${x.msg}`).join("\n") : `No problems found (${doc.getPageCount()} pages, ${doc.context.largestObjectNumber} objects).`; },
    () => [[I({ pdf: three() }), (o) => String(o).startsWith("No problems found (3 pages")],
      [three().then((t) => { const b = t.data.slice(), k = latin1(b).lastIndexOf("startxref"); b.set(Uint8Array.from("startxref\n99", (c) => c.charCodeAt(0)), k); return { pdf: file("bad.pdf", b, "application/pdf") }; }), (o) => String(o).includes("error: cross-reference table is damaged")]]),
  T("pdf.validate", "Validate PDF (Strict)", "Check a PDF against the spec's structural rules; lists what's wrong.", [PDF_IN, { name: "mode", kind: "choice", options: ["strict", "errors only"], value: "strict" }],
    async (i) => {
      const { doc, enc } = await openFull(i), data = bytesIn(i).data, issues = inspect(doc, data, i.mode !== "errors only", enc), bad = issues.filter((x) => x.level === "error" || i.mode !== "errors only");
      return bad.length ? `Invalid PDF: ${bad.length} problem(s)\n` + bad.map((x) => `- ${x.msg}`).join("\n") : `Valid PDF ${version(data)}: ${doc.getPageCount()} pages, ${doc.context.largestObjectNumber} objects, no problems found.`;
    },
    () => [[I({ pdf: three() }), (o) => String(o).startsWith("Valid PDF 1.7")],
      [three().then((t) => ({ pdf: file("len.pdf", Uint8Array.from(latin1(t.data).replace(/\/Length (\d+)/, (_, n) => `/Length ${+n + 5}`), (c) => c.charCodeAt(0)), "application/pdf") })), (o) => String(o).startsWith("Invalid PDF") && String(o).includes("/Length")],
      [three().then((t) => ({ pdf: file("tree.pdf", Uint8Array.from(latin1(t.data).replace("/Count 3", "/Count 4").replace(/\/Size (\d+)/, (m, n) => `/Size ${"1".padStart(n.length, "0")}`).replace(/\/Type \/Page(?=[\s/>])/, "/Tipe /Page"), (c) => c.charCodeAt(0)), "application/pdf") })),
        (o) => ["page tree /Count is 4 but 3 pages were found", ": missing /Type /Page", "is smaller than the highest object number + 1"].every((m) => String(o).includes(m))],
      [three().then(async (t) => { const b = await saveEncrypted(await open({ pdf: t }), newSecurity("", "boss")), s = latin1(b), k = s.lastIndexOf("/ID"); b.set([0x2f, 0x58, 0x44], k); return { pdf: file("noid.pdf", b, "application/pdf"), mode: "errors only" }; }), (o) => String(o).includes("- encrypted file without a trailer /ID")],
      [three().then((t) => ({ pdf: file("v14.pdf", Uint8Array.from(latin1(t.data).replace("%PDF-1.7", "%PDF-1.4").replace(/(\d+ 0 obj\s*<<)/, "$1 /Type /ObjStm"), (c) => c.charCodeAt(0)), "application/pdf") })), (o) => String(o).includes("ObjStm streams need PDF 1.5 (file says 1.4)")],
      [three().then((t) => ({ pdf: file("off.pdf", Uint8Array.from(latin1(t.data).replace(/(\d{10}) 00000 n/, (_, o) => `${String(+o + 1).padStart(10, "0")} 00000 n`), (c) => c.charCodeAt(0)), "application/pdf") })), (o) => String(o).startsWith("Invalid PDF: 1 problem(s)\n- xref offset wrong for object 1; rebuilt by scanning")],
      [three().then(async (t) => ({ pdf: file("objstm.pdf", await save(await open({ pdf: t }), true), "application/pdf") })), (o) => String(o).startsWith("Valid PDF")],
      [three().then(async (t) => { const s = latin1(await save(await open({ pdf: t }), true)), k = s.lastIndexOf("startxref"), at = +/startxref\s+(\d+)/.exec(s.slice(k))![1], o1 = s.search(/\d+ 0 obj/); return { pdf: file("objstm-bad.pdf", Uint8Array.from(s.slice(0, o1) + "%\n" + s.slice(o1, k) + `startxref\n${at + 2}\n%%EOF\n`, (c) => c.charCodeAt(0)), "application/pdf") }; }), (o) => /^Invalid PDF[\s\S]*- xref offset wrong for object \d+; rebuilt by scanning/.test(String(o))]]),

  // ---- pages
  T("pdf.merge", "Merge PDFs", "Combine PDFs into one, in the order given.", [{ name: "pdfs", label: "PDFs", kind: "files", accept: "application/pdf" }],
    async (i) => {
      const files = (Array.isArray(i.pdfs) ? i.pdfs : [i.pdfs]).filter(isBytes) as Bytes[];
      if (!files.length) throw new Error("Choose the PDFs to merge");
      const docs = await Promise.all(files.map((f) => open({ pdf: f })));
      return pdfFile(files[0], "merged", await assemble(docs.map((d) => [d, d.getPageIndices()])));
    },
    () => [[I({ pdfs: [three(), nPages(2)] }), isPdf((p) => same(titles(p), ["Page 1", "Page 2", "Page 3", "Page 1", "Page 2"]) && texts(p)[0].includes("Alpha line one"))],
      [I({ pdfs: [nPages(1), nPages(1), nPages(1)] }), isPdf((p) => p.pages.length === 3)]]),
  T("pdf.split", "Split PDF", "Split into files of N pages each.", [PDF_IN, { name: "every", label: "Pages per file", kind: "number", value: 1 }],
    async (i) => {
      const f = bytesIn(i), doc = await open(i), n = Math.max(1, Math.floor(Number(i.every) || 1)), all = doc.getPageIndices(), out: Bytes[] = [];
      for (let k = 0; k < all.length; k += n) out.push(pdfFile(f, String(out.length + 1), await assemble([[doc, all.slice(k, k + n)]])));
      return out;
    },
    () => [[I({ pdf: three(), every: 1 }), async (o) => Array.isArray(o) && o.length === 3 && same(await Promise.all((o as Bytes[]).map(async (b) => (await asPdf(b)).titles[0])), ["Page 1", "Page 2", "Page 3"])],
      [I({ pdf: three(), every: 2 }), async (o) => Array.isArray(o) && same(await Promise.all((o as Bytes[]).map(async (b) => (await asPdf(b)).pages.length)), [2, 1])]]),
  T("pdf.extract-pages", "Extract PDF Pages", "New PDF with the chosen pages (e.g. 1-3,5 or 2-z; z = last; z-1 reverses).", [PDF_IN, PAGES_IN("1")],
    async (i) => { const doc = await open(i); return pdfFile(bytesIn(i), "pages", await assemble([[doc, pageList(i.pages, doc.getPageCount())]])); },
    () => [[I({ pdf: three(), pages: "1,3" }), isPdf((p) => same(titles(p), ["Page 1", "Page 3"]))], [I({ pdf: three(), pages: "z-1" }), isPdf((p) => same(titles(p), ["Page 3", "Page 2", "Page 1"]))], [I({ pdf: three(), pages: "2-z" }), isPdf((p) => same(titles(p), ["Page 2", "Page 3"]))]]),
  T("pdf.delete-pages", "Delete PDF Pages", "Remove pages (e.g. 3 or 2-4,7).", [PDF_IN, PAGES_IN("", "pages to delete, e.g. 2-4")],
    async (i) => {
      const doc = await open(i), del = new Set(pageList(i.pages || i.range, doc.getPageCount()));
      if (!String(i.pages ?? i.range ?? "").trim()) throw new Error("Say which pages to delete");
      const keep = doc.getPageIndices().filter((k) => !del.has(k));
      if (!keep.length) throw new Error("That would delete every page");
      return pdfFile(bytesIn(i), "trimmed", await assemble([[doc, keep]]));
    },
    () => [[I({ pdf: three(), pages: "2" }), isPdf((p) => same(titles(p), ["Page 1", "Page 3"]))], [I({ pdf: nPages(5), pages: "2-4" }), isPdf((p) => same(titles(p), ["Page 1", "Page 5"]))]]),
  T("pdf.collect-pages", "Collect / Duplicate Pages", "New PDF from a page sequence; pages may repeat (e.g. 1,1,2,3-5).", [PDF_IN, PAGES_IN("1,1", "e.g. 1,1,2,3-5")],
    async (i) => { const doc = await open(i); return pdfFile(bytesIn(i), "collected", await assemble([[doc, pageList(i.pages, doc.getPageCount())]])); },
    () => [[I({ pdf: three(), pages: "1,1,3,2" }), isPdf((p) => same(titles(p), ["Page 1", "Page 1", "Page 3", "Page 2"]) && p.pages[0].ref !== p.pages[1].ref)],
      [I({ pdf: three(), pages: "z,z" }), isPdf((p) => same(titles(p), ["Page 3", "Page 3"]))]]),
  T("pdf.reverse", "Reverse PDF Pages", "Last page first.", [PDF_IN],
    async (i) => { const doc = await open(i); return pdfFile(bytesIn(i), "reversed", await assemble([[doc, doc.getPageIndices().reverse()]])); },
    () => [[I({ pdf: three() }), isPdf((p) => same(titles(p), ["Page 3", "Page 2", "Page 1"]))],
      [I({ pdf: nPages(1) }), isPdf((p) => same(titles(p), ["Page 1"]))]]),
  T("pdf.rotate", "Rotate PDF Pages", "Turn pages clockwise by 90, 180 or 270 degrees.", [PDF_IN, { name: "angle", kind: "choice", options: ["90", "180", "270"], value: "90" }, PAGES_IN("")],
    async (i) => {
      const doc = await open(i), all = doc.getPages(), a = Number(i.angle ?? 90);
      if (![90, 180, 270, -90].includes(a)) throw new Error("Angle must be 90, 180 or 270");
      for (const k of pageList(i.pages, all.length)) all[k].setRotation(degrees((rot(all[k]) + a + 360) % 360));
      return pdfFile(bytesIn(i), "rotated", await save(doc));
    },
    () => [[I({ pdf: three(), angle: "90", pages: "2" }), isPdf((p) => same(p.pages.map(rot), [0, 90, 0]))], [I({ pdf: sample("rot", ["A"], { size: [595.28, 841.89], rotate: 90 }), angle: "270" }), isPdf((p) => rot(p.pages[0]) === 0 && titles(p)[0] === "A")]]),
  T("pdf.odd-even", "Odd or Even Pages", "Keep only the odd or the even pages.", [PDF_IN, { name: "parity", kind: "choice", options: ["odd", "even"], value: "odd" }],
    async (i) => { const doc = await open(i), keep = doc.getPageIndices().filter((k) => (k % 2 === 0) === (i.parity !== "even")); if (!keep.length) throw new Error("No pages of that kind"); return pdfFile(bytesIn(i), String(i.parity ?? "odd"), await assemble([[doc, keep]])); },
    () => [[I({ pdf: nPages(5), parity: "odd" }), isPdf((p) => same(titles(p), ["Page 1", "Page 3", "Page 5"]))], [I({ pdf: nPages(5), parity: "even" }), isPdf((p) => same(titles(p), ["Page 2", "Page 4"]))]]),
  T("pdf.interleave", "Merge Front & Back Scans", "Interleave a fronts PDF with a backs PDF: front 1, back 1, front 2… (backs may be in reverse order).",
    [{ name: "front", label: "Fronts PDF", kind: "file", accept: "application/pdf" }, { name: "back", label: "Backs PDF", kind: "file", accept: "application/pdf" }, { name: "back_order", label: "Backs order", kind: "choice", options: ["z-1", "1-z"], value: "z-1", hint: "z-1 = backs were scanned last-to-first" }],
    async (i) => {
      const fr = await open(i, "front"), bk = await open(i, "back"), F = fr.getPageIndices(), B = i.back_order === "1-z" ? bk.getPageIndices() : bk.getPageIndices().reverse(), out: [PDFDocument, number[]][] = [];
      for (let k = 0; k < Math.max(F.length, B.length); k++) { if (k < F.length) out.push([fr, [F[k]]]); if (k < B.length) out.push([bk, [B[k]]]); }
      return pdfFile(bytesIn(i, "front"), "interleaved", await assemble(out));
    },
    () => [[I({ front: sample("fr", ["F1", "F2"]), back: sample("bk", ["B2", "B1"]), back_order: "z-1" }), isPdf((p) => same(titles(p), ["F1", "B1", "F2", "B2"]))], [I({ front: sample("fr", ["F1", "F2"]), back: sample("bk", ["B2", "B1"]), back_order: "1-z" }), isPdf((p) => same(titles(p), ["F1", "B2", "F2", "B1"]))]]),

  // ---- security
  T("pdf.protect", "Password-Protect PDF", "Encrypt a PDF so it needs a password to open (AES-256 by default).",
    [PDF_IN, { name: "password", label: "New password", kind: "secret" }, { name: "algorithm", kind: "choice", options: ["aes-256", "aes-128", "rc4-128"], value: "aes-256", hint: "use AES-128/RC4 only for very old readers" }],
    async (i) => {
      const pw = String(i.password ?? "");
      if (!pw) throw new Error("Choose a password");
      return pdfFile(bytesIn(i), "protected", await saveEncrypted(await open(i, "pdf", ""), newSecurity(pw, pw, Object.keys(PERMS), (i.algorithm ?? "aes-256") as Algo)));
    },
    () => [[I({ pdf: three(), password: "s3cret" }), async (o) => (await asPdf(o).then(() => false, () => true)) && same((await asPdf(o, "s3cret")).titles, ["Page 1", "Page 2", "Page 3"]) && (await asPdf(o, "s3cret")).sec?.r === 6],
      [I({ pdf: three(), password: "pw", algorithm: "rc4-128" }), isPdf((p) => p.sec?.stm === "RC4" && titles(p)[1] === "Page 2", "pw")]]),
  T("pdf.linearize", "Linearize PDF (fast web view)", "Reorder so page 1 shows before the whole file has downloaded, with hint tables for jumping to any page.", [PDF_IN],
    async (i) => pdfFile(bytesIn(i), "web", await linearize(await open(i))),
    () => {
      const ok = async (p: Probe, n: number) => { const l = await readLinearization(p.data); return !!l && l.L === p.data.length && l.N === n && l.O === p.pages[0].ref.objectNumber && linearized(p.data) && l.pageStarts.every((at, k) => latin1(p.data.subarray(at, at + 12)).startsWith(`${l.pageObjs[k]} 0 obj`)) && p.pages.every((pg, k) => pg.ref.objectNumber === l.pageObjs[k]); };
      return [[I({ pdf: three() }), async (o) => { const p = await asPdf(o); return (await ok(p, 3)) && same(titles(p), ["Page 1", "Page 2", "Page 3"]); }],
        [I({ pdf: sample("lin-img", ["Pic", "Two", "Three", "Four"], { image: "png", attach: true }) }), async (o) => { const p = await asPdf(o); return (await ok(p, 4)) && placedImages(p.doc).length === 1 && attachments(p.doc)[0]?.name === "notes.txt" && titles(p)[3] === "Four"; }],
        [I({ pdf: sample("lin-14", ["Old", "Two"], { version: "1.4" }) }), async (o) => { const p = await asPdf(o); return (await ok(p, 2)) && latin1(p.data.subarray(0, 9)) === "%PDF-1.4\n"; }]];
    }),
  T("pdf.unlock", "Unlock PDF", "Remove a PDF's password and restrictions (you must know the password).", [PDF_IN, { name: "password", kind: "secret" }],
    async (i) => { const { doc, sec } = await openFull(i); if (!sec) throw new Error("This PDF isn't encrypted"); return pdfFile(bytesIn(i), "unlocked", await save(doc)); },
    () => [[I({ pdf: PROTECTED(), password: "secret" }), isPdf((p) => !p.sec && same(titles(p), ["Page 1", "Page 2", "Page 3"]))], [I({ pdf: PROTECTED(), password: "owner" }), isPdf((p) => !p.sec && texts(p)[0].includes("Alpha"))]]),
  T("pdf-change-password", "Change PDF Password", "Re-encrypt a PDF with a new password (needs the current one).",
    [PDF_IN, { name: "password", label: "Current password", kind: "secret" }, { name: "new_password", label: "New password", kind: "secret" }],
    async (i) => {
      const { doc, sec } = await openFull(i), np = String(i.new_password ?? "");
      if (!np) throw new Error("Choose a new password");
      const allowed = sec && !sec.owner ? permList(sec.p).filter(([, v]) => v).map(([k]) => k) : Object.keys(PERMS);
      return pdfFile(bytesIn(i), "repassworded", await saveEncrypted(doc, newSecurity(np, sec?.owner || !sec ? np : `${np}\u0000owner`, allowed)));
    },
    () => [[I({ pdf: PROTECTED(), password: "secret", new_password: "fresh" }), async (o) => (await asPdf(o, "secret").then(() => false, () => true)) && (await asPdf(o, "fresh")).titles[2] === "Page 3"],
      [I({ pdf: PROTECTED(), password: "owner", new_password: "next" }), isPdf((p) => p.sec?.r === 6 && titles(p)[0] === "Page 1", "next")]]),
  T("pdf-restrict", "Restrict PDF Permissions", "Opens without a password, but printing, copying or editing need the owner password.",
    [PDF_IN, { name: "owner_password", label: "Owner password", kind: "secret" }, { name: "print", label: "Allow printing", kind: "bool", value: true }, { name: "copy", label: "Allow copying text", kind: "bool", value: false }, { name: "modify", label: "Allow editing", kind: "bool", value: false }, { name: "annotate", label: "Allow comments & form filling", kind: "bool", value: false }, { name: "assemble", label: "Allow page assembly", kind: "bool", value: false }],
    async (i) => {
      const op = String(i.owner_password ?? "");
      if (!op) throw new Error("Choose an owner password");
      const allowed = ["accessibility", ...(i.print ? ["print", "print-high"] : []), ...(i.copy ? ["copy"] : []), ...(i.modify ? ["modify"] : []), ...(i.annotate ? ["annotate", "forms"] : []), ...(i.assemble ? ["assemble"] : [])];
      return pdfFile(bytesIn(i), "restricted", await saveEncrypted(await open(i, "pdf", ""), newSecurity("", op, allowed)));
    },
    () => [[I({ pdf: three(), owner_password: "boss", print: true, copy: false }), isPdf((p) => !p.sec!.owner && (p.sec!.p & PERMS.print) !== 0 && (p.sec!.p & PERMS.copy) === 0 && titles(p)[0] === "Page 1")],
      [I({ pdf: three(), owner_password: "boss", print: false }), async (o) => (await asPdf(o, "boss")).sec!.owner && ((await asPdf(o)).sec!.p & PERMS.print) === 0]]),
  ...editTools,
  ...convertTools,
];
