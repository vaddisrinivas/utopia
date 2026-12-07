// PDF tools: inspect, reorganize pages, protect/unlock. All pure TypeScript over our own PDF parser and writer.
import { file, isBytes, stem, type Bytes, type Tool } from "./kit";
import { arr, decodeParts, pageList, isName, latin1, Lexer, nm, parseObj, PDF, PStr, Ref, Stream, readDate, textOf, type Dict, type Obj, type Page } from "./pdf-core";
import { display, parseContent } from "./pdf-content";
import { newSecurity, PERMS, permList, type Algo } from "./pdf-crypt";
import { fontOf } from "./pdf-font";
import { imageInfo, imageRaster, encodePNG } from "./pdf-image";
import { asPdf, attachments, bytesIn, eachResources, isPdf, open, PAGES_IN, PDF_IN, pdfFile, placedImages, same, T, texts, titles } from "./pdf-kit";
import { sample, three, pages as nPages } from "./pdf-fixtures";
import { assemble, rewrite } from "./pdf-write";
import { linearize, readLinearization } from "./pdf-linear";
import { markdownBlocks, typeset } from "./pdf-make";
import { tools as editTools } from "./pdf-edit";
import { tools as convertTools } from "./pdf-convert";
import { randomBytes } from "@noble/ciphers/utils.js";

// ---- inspection helpers
const SIZES: [string, number, number][] = [["A4", 595.28, 841.89], ["Letter", 612, 792], ["Legal", 612, 1008], ["A3", 841.89, 1190.55], ["A5", 419.53, 595.28], ["Tabloid", 792, 1224], ["B5", 498.9, 708.66]];
export const paperName = (w: number, h: number) => { const [a, b] = [Math.min(w, h), Math.max(w, h)], hit = SIZES.find(([, x, y]) => Math.abs(x - a) < 3 && Math.abs(y - b) < 3); return `${hit ? hit[0] + " " : ""}${w > h ? "landscape" : "portrait"}`; };
const r2 = (n: number) => Math.round(n * 100) / 100;
export const sizeOf = (pdf: PDF, p: Page) => { const d = display(pdf, p); return { width: r2(d.w), height: r2(d.h), rotate: pdf.rotation(p) }; };
const META = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "CreationDate", "ModDate"];
function meta(pdf: PDF): Record<string, string> {
  const out: Record<string, string> = {}, info = pdf.info;
  for (const k of META) { const v = textOf(pdf.r(info?.get(k))); if (v) out[k] = /Date$/.test(k) ? readDate(v) : v; }
  return out;
}
export function linearized(pdf: PDF) {
  const head = latin1(pdf.bytes.subarray(0, 2048)), m = /(\d+)\s+(\d+)\s+obj/.exec(head);
  if (!m) return false;
  const lx = new Lexer(pdf.bytes, m.index + m[0].length), d = parseObj(lx);
  return d instanceof Map && d.has("Linearized");
}
const secInfo = (pdf: PDF) => {
  const e = pdf.encDict;
  if (!e) return null;
  const v = pdf.n(e.get("V")), r = pdf.n(e.get("R")), cf = pdf.d(pdf.d(e.get("CF"))?.get(nm(e.get("StmF")) ?? ""));
  const cfm = nm(cf?.get("CFM")), method = v >= 5 || cfm === "AESV3" ? "AES-256" : cfm === "AESV2" ? "AES-128" : `RC4 ${v === 1 ? 40 : pdf.n(e.get("Length"), 40)}-bit`;
  const p = pdf.n(e.get("P")) | 0;
  return { filter: nm(e.get("Filter")) ?? "?", method, revision: r, version: v, permissions: Object.fromEntries(permList(p)), encryptMetadata: e.get("EncryptMetadata") !== false };
};
function infoJson(pdf: PDF, size: number) {
  const pages = pdf.pages(), af = pdf.d(pdf.root.get("AcroForm"));
  return {
    version: pdf.version, pages: pages.length, fileSize: size, objects: pdf.maxNum, metadata: meta(pdf),
    pageSizes: pages.map((p) => sizeOf(pdf, p)), encryption: secInfo(pdf), linearized: linearized(pdf),
    tagged: pdf.d(pdf.root.get("MarkInfo"))?.get("Marked") === true, formFields: pdf.a(af?.get("Fields")).length, attachments: attachments(pdf).length,
    repaired: pdf.repaired,
  };
}
const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
/** qpdf-style JSON value. */
export function jsonValue(o: Obj, depth = 0): unknown {
  if (depth > 64) return null;
  if (o === null || typeof o === "boolean" || typeof o === "number") return o;
  if (isName(o)) return "/" + o.v;
  if (o instanceof Ref) return `${o.n} ${o.g} R`;
  if (o instanceof PStr) { const t = textOf(o); return /^[\x20-\x7e -￿\n\r\t]*$/.test(t) && !t.includes("�") ? "u:" + t : "b:" + Array.from(o.b, (b) => b.toString(16).padStart(2, "0")).join(""); }
  if (Array.isArray(o)) return o.map((x) => jsonValue(x, depth + 1));
  if (o instanceof Map) return Object.fromEntries([...o].map(([k, v]) => ["/" + k, jsonValue(v, depth + 1)]));
  if (o instanceof Stream) return { stream: { dict: jsonValue(o.dict, depth + 1) } };
  return null;
}

// ---- checks
type Issue = { level: "error" | "warning"; msg: string };
export function inspect(pdf: PDF, strict: boolean): Issue[] {
  const out: Issue[] = [], b = pdf.bytes;
  const add = (level: Issue["level"], msg: string) => out.length < 300 && out.push({ level, msg });
  if (latin1(b.subarray(0, 5)) !== "%PDF-") add("error", "file doesn't start with %PDF-");
  if (!latin1(b.subarray(Math.max(0, b.length - 1024))).includes("%%EOF")) add(strict ? "error" : "warning", "no %%EOF marker at the end (truncated file?)");
  if (pdf.repaired) add("error", "cross-reference table is damaged (file was reconstructed by scanning)");
  const used = new Set<number>();
  for (const [n, e] of pdf.xref) if (e.t !== 0) used.add(n);
  const size = pdf.n(pdf.trailer.get("Size"));
  if (strict && size && size <= pdf.maxNum) add("error", `trailer /Size ${size} is smaller than the highest object number + 1 (${pdf.maxNum + 1})`);
  if (pdf.encDict && !pdf.trailer.get("ID")) add("error", "encrypted file without a trailer /ID");
  let dangling = 0;
  const scan = (o: Obj, depth = 0) => {
    if (depth > 64) return;
    if (o instanceof Ref) { if (!used.has(o.n)) dangling++; return; }
    if (Array.isArray(o)) o.forEach((x) => scan(x, depth + 1));
    else if (o instanceof Map) o.forEach((x) => scan(x, depth + 1));
    else if (o instanceof Stream) scan(o.dict, depth + 1);
  };
  for (const n of [...used].sort((x, y) => x - y)) {
    const o = pdf.get(n);
    if (o === null) { add("error", `object ${n} is listed but can't be read`); continue; }
    scan(o);
    if (o instanceof Stream) {
      try { const { data } = (decodeParts(o)); if (o.raw.length > 8 && !data.length && pdf.r(o.dict.get("Filter"))) add("error", `object ${n}: stream decodes to nothing (corrupt compressed data)`); }
      catch (e) { add("error", `object ${n}: stream can't be decoded (${(e as Error).message})`); }
      if (strict) {
        const t = nm(o.dict.get("Type")), sub = nm(o.dict.get("Subtype"));
        if ((t === "XRef" || t === "ObjStm") && pdf.version < "1.5") add("error", `object ${n}: ${t} streams need PDF 1.5 (file says ${pdf.version})`);
        if (sub === "Image" && o.dict.get("ImageMask") !== true && !arr(pdf.r(o.dict.get("Filter"))).some((f) => isName(f, "JPXDecode")))
          for (const k of ["Width", "Height", "BitsPerComponent", "ColorSpace"]) if (!o.dict.has(k)) add("error", `object ${n}: image without /${k}`);
      }
    } else if (strict && o instanceof Map && isName(o.get("Type"), "Font")) {
      const sub = nm(o.get("Subtype"));
      if (!sub) add("error", `object ${n}: font without /Subtype`);
      else if (sub !== "Type3" && !o.has("BaseFont")) add("error", `object ${n}: ${sub} font without /BaseFont`);
      if (sub === "Type0" && !pdf.a(o.get("DescendantFonts")).length) add("error", `object ${n}: Type0 font without /DescendantFonts`);
      if ((sub === "Type1" || sub === "TrueType") && !o.has("Widths") && !/^(Times|Helvetica|Courier|Symbol|ZapfDingbats)/.test(nm(o.get("BaseFont")) ?? "")) add("warning", `object ${n}: font ${nm(o.get("BaseFont"))} has no /Widths`);
    }
  }
  if (dangling) add(strict ? "error" : "warning", `${dangling} reference(s) point to objects that don't exist`);
  for (const w of pdf.warnings) add(/Length|offset|header/.test(w) && strict ? "error" : "warning", w);
  const root = pdf.root;
  if (!isName(root.get("Type"), "Catalog")) add(strict ? "error" : "warning", "document catalog has no /Type /Catalog");
  const tree = pdf.d(root.get("Pages")), pages = pdf.pages();
  if (!tree) add("error", "catalog has no /Pages tree");
  else if (pdf.n(tree.get("Count"), -1) !== pages.length) add(strict ? "error" : "warning", `page tree /Count is ${pdf.n(tree.get("Count"), -1)} but ${pages.length} pages were found`);
  pages.forEach((p, i) => {
    if (strict && !isName(p.dict.get("Type"), "Page")) add("error", `page ${i + 1}: missing /Type /Page`);
    if (!p.dict.has("Resources")) add(strict ? "error" : "warning", `page ${i + 1}: no /Resources`);
    const res = pdf.resources(p), fonts = pdf.d(res.get("Font")), xo = pdf.d(res.get("XObject"));
    for (const o of parseContent(pdf.contents(p))) {
      if (o.op === "Tf" && isName(o.args[0]) && !fonts?.has(o.args[0].v)) add("error", `page ${i + 1}: uses font /${o.args[0].v} that isn't in its resources`);
      if (o.op === "Do" && isName(o.args[0]) && !xo?.has(o.args[0].v)) add("error", `page ${i + 1}: draws /${o.args[0].v} that isn't in its resources`);
    }
  });
  return out;
}

// ---- TIFF wrapper for CCITT fax images (so they can be saved in their native compression)
function ccittTiff(data: Uint8Array, w: number, h: number, parms: Dict | undefined, pdf: PDF): Uint8Array {
  const k = pdf.n(parms?.get("K")), black1 = parms?.get("BlackIs1") === true, align = parms?.get("EncodedByteAlign") === true;
  const tags: [number, number, number][] = [[256, 4, w], [257, 4, h], [258, 3, 1], [259, 3, k < 0 ? 4 : 3], [262, 3, black1 ? 0 : 1], [273, 4, 0], [277, 3, 1], [278, 4, h], [279, 4, data.length]];
  if (k >= 0) tags.push([292, 4, (k > 0 ? 1 : 0) | (align ? 4 : 0)]);
  const ifd = 8, dataAt = ifd + 2 + tags.length * 12 + 4, out = new Uint8Array(dataAt + data.length), dv = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]); dv.setUint32(4, ifd, true); dv.setUint16(ifd, tags.length, true);
  tags.forEach(([tag, type, v], i) => { const o = ifd + 2 + i * 12; dv.setUint16(o, tag, true); dv.setUint16(o + 2, type, true); dv.setUint32(o + 4, 1, true); if (type === 3) dv.setUint16(o + 8, v, true); else dv.setUint32(o + 8, tag === 273 ? dataAt : v, true); });
  out.set(data, dataAt);
  return out;
}
const fmtBox = (b: number[]) => `[${b.map(r2).join(" ")}]`;
const PROTECTED = () => file("locked.pdf", rewrite(open({ pdf: three() }), { sec: newSecurity("secret", "owner") }), "application/pdf");

export const tools: Tool[] = [
  T("pdf.page-count", "PDF Page Count", "How many pages a PDF has.", [PDF_IN], (i) => open(i).pages().length, () => [[{ pdf: three() }, 3], [{ pdf: nPages(7) }, 7]]),
  T("pdf.info", "PDF Info", "Version, pages, page size, title, author, producer, dates and encryption at a glance.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    (i) => {
      const f = bytesIn(i), pdf = open(i), j = infoJson(pdf, f.data.length), s0 = j.pageSizes[0];
      const lines = [`PDF version: ${j.version}`, `Pages: ${j.pages}`, s0 && `Page size: ${s0.width} × ${s0.height} pt (${paperName(s0.width, s0.height)})${new Set(j.pageSizes.map((s) => `${s.width}x${s.height}`)).size > 1 ? ", mixed sizes" : ""}`,
        ...Object.entries(j.metadata).map(([k, v]) => `${k.replace(/Date$/, " date")}: ${v}`), `Encrypted: ${j.encryption ? j.encryption.method : "no"}`, `Linearized (fast web view): ${j.linearized ? "yes" : "no"}`,
        `Tagged: ${j.tagged ? "yes" : "no"}`, `Form fields: ${j.formFields}`, `Attachments: ${j.attachments}`, `File size: ${kb(j.fileSize)}`, `Objects: ${j.objects}`, j.repaired ? "Note: the file's cross-reference table was damaged and rebuilt." : ""];
      return lines.filter(Boolean).join("\n");
    },
    () => [[{ pdf: three() }, (o) => typeof o === "string" && o.includes("Pages: 3") && o.includes("Title: Sample Doc") && o.includes("Author: Ada") && o.includes("Letter portrait")], [{ pdf: PROTECTED(), password: "secret" }, (o) => String(o).includes("Encrypted: AES-256")]]),
  T("pdf.info-json", "PDF Info (JSON)", "Version, page sizes, metadata, encryption and permissions as JSON.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    (i) => infoJson(open(i), bytesIn(i).data.length),
    () => [[{ pdf: three() }, (o) => { const j = o as ReturnType<typeof infoJson>; return j.pages === 3 && j.metadata.Title === "Sample Doc" && j.pageSizes[0].width === 612 && j.encryption === null; }],
      [{ pdf: PROTECTED(), password: "secret" }, (o) => { const e = (o as ReturnType<typeof infoJson>).encryption; return e?.method === "AES-256" && e.revision === 6 && e.permissions.print === true; }]]),
  T("pdf.page-sizes", "PDF Page Sizes", "Size in points (and paper name) and rotation of every page.", [PDF_IN],
    (i) => { const pdf = open(i); return pdf.pages().map((p, n) => { const s = sizeOf(pdf, p); return `Page ${n + 1}: ${s.width} × ${s.height} pt (${paperName(s.width, s.height)})${s.rotate ? `, rotated ${s.rotate}°` : ""}`; }).join("\n"); },
    () => [[{ pdf: three() }, "Page 1: 612 × 792 pt (Letter portrait)\nPage 2: 612 × 792 pt (Letter portrait)\nPage 3: 612 × 792 pt (Letter portrait)"],
      [{ pdf: sample("rot", ["A"], { size: [595.28, 841.89], rotate: 90 }) }, "Page 1: 841.89 × 595.28 pt (A4 landscape), rotated 90°"]]),
  T("pdf.page-boxes", "PDF Page Boxes", "Media, crop, bleed, trim and art box of every page.", [PDF_IN],
    (i) => { const pdf = open(i); return pdf.pages().map((p, n) => `Page ${n + 1}: ` + (["MediaBox", "CropBox", "BleedBox", "TrimBox", "ArtBox"] as const).map((k) => `${k} ${fmtBox(pdf.box(p, k))}${k !== "MediaBox" && !p.dict.has(k) ? " (default)" : ""}`).join(", ")).join("\n"); },
    () => [[{ pdf: nPages(1) }, "Page 1: MediaBox [0 0 612 792], CropBox [0 0 612 792] (default), BleedBox [0 0 612 792] (default), TrimBox [0 0 612 792] (default), ArtBox [0 0 612 792] (default)"],
      [{ pdf: sample("a4", ["A"], { size: [595, 842] }) }, (o) => String(o).startsWith("Page 1: MediaBox [0 0 595 842]")]]),
  T("pdf.fonts", "PDF Fonts", "Every font used: type, encoding, embedded or not, subset, Unicode map, pages.", [PDF_IN],
    (i) => {
      const pdf = open(i), seen = new Map<Dict, { pages: Set<number> }>();
      pdf.pages().forEach((p, n) => eachResources(pdf, p, (res) => { for (const [, f] of pdf.d(res.get("Font")) ?? []) { const d = pdf.d(f); if (d) { const e = seen.get(d) ?? { pages: new Set() }; e.pages.add(n + 1); seen.set(d, e); } } }));
      if (!seen.size) return "No fonts (the pages have no text, or text is drawn as images/outlines).";
      return [...seen].map(([d, e]) => {
        const f = fontOf(pdf, d), base = nm(d.get("BaseFont")) ?? "(unnamed)", enc = pdf.r(d.get("Encoding"));
        const encName = nm(enc) ?? (enc instanceof Stream ? "embedded CMap" : enc instanceof Map ? `${nm(enc.get("BaseEncoding")) ?? "built-in"} + Differences` : "built-in");
        const sub = f.cid ? `Type0/${nm(pdf.d(pdf.a(d.get("DescendantFonts"))[0])?.get("Subtype")) ?? "?"}` : f.type;
        return `${base} — ${sub}, ${encName}, ${f.embedded ? "embedded" : "not embedded"}${/^[A-Z]{6}\+/.test(base) ? ", subset" : ""}${d.has("ToUnicode") ? ", ToUnicode" : ""} — pages ${[...e.pages].join(",")}`;
      }).join("\n");
    },
    () => [[{ pdf: three() }, "Helvetica — Type1, WinAnsiEncoding, not embedded — pages 1,2,3"],
      [{ pdf: file("md.pdf", typeset(markdownBlocks("# Head\n\n**bold** and `code`")), "application/pdf") }, (o) => /^Helvetica-Bold — Type1/m.test(String(o)) && /^Courier — Type1/m.test(String(o))]]),
  T("pdf.resources", "PDF Resources per Page", "Fonts, images, forms, shadings, patterns and graphics states each page uses.", [PDF_IN],
    (i) => {
      const pdf = open(i);
      return pdf.pages().map((p, n) => {
        const res = pdf.resources(p), part = (k: string, label: string, f?: (v: Obj) => string) => { const d = pdf.d(res.get(k)); return d?.size ? `${label}: ${[...d].map(([name, v]) => `/${name}${f ? ` ${f(v)}` : ""}`).join(", ")}` : ""; };
        const xo = pdf.d(res.get("XObject")), imgs = [...(xo ?? [])].filter(([, v]) => isName(pdf.s(v)?.dict.get("Subtype"), "Image")), forms = [...(xo ?? [])].filter(([, v]) => isName(pdf.s(v)?.dict.get("Subtype"), "Form"));
        const items = [part("Font", "Fonts", (v) => `(${nm(pdf.d(v)?.get("BaseFont")) ?? "?"})`), imgs.length ? `Images: ${imgs.map(([k, v]) => `/${k} (${pdf.n(pdf.s(v)?.dict.get("Width"))}×${pdf.n(pdf.s(v)?.dict.get("Height"))})`).join(", ")}` : "", forms.length ? `Forms: ${forms.map(([k]) => "/" + k).join(", ")}` : "", part("Shading", "Shadings"), part("Pattern", "Patterns"), part("ExtGState", "Graphics states"), part("ColorSpace", "Colour spaces")].filter(Boolean);
        return `Page ${n + 1}:${items.length ? "\n  " + items.join("\n  ") : " (none)"}`;
      }).join("\n");
    },
    () => [[{ pdf: sample("img", ["With image"], { image: "png" }) }, (o) => String(o).includes("Fonts: /F1 (Helvetica)") && String(o).includes("Images: /Im1 (64×48)")],
      [{ pdf: three() }, (o) => String(o).includes("Page 3:\n  Fonts: /F1 (Helvetica)") && !String(o).includes("Images")]]),
  T("pdf.images-list", "List PDF Images", "Table of images: page, pixel size, colour, compression, size and effective DPI.", [PDF_IN],
    (i) => {
      const pdf = open(i), list = placedImages(pdf);
      if (!list.length) return "No images.";
      return ["page  name  pixels  colour  bpc  filter  bytes  dpi", ...list.map((m) => {
        const info = imageInfo(pdf, m.dict, m.res), cs = info.cs.kind === "ICCBased" ? `ICC(${info.cs.n})` : info.cs.kind.replace("Device", "");
        return `${m.page}  ${m.name}  ${m.w}×${m.h}  ${info.mask ? "mask" : cs}  ${info.bpc}  ${info.filters.join("+") || "none"}  ${m.s ? m.s.raw.length : m.data?.length ?? 0}  ${Math.round((m.w * 72) / Math.max(m.placedW, 1e-6))}×${Math.round((m.h * 72) / Math.max(m.placedH, 1e-6))}`;
      })].join("\n");
    },
    () => [[{ pdf: sample("jpg", ["With JPEG"], { image: "jpeg" }) }, (o) => /1 {2}Im1 {2}64×48 {2}RGB {2}8 {2}DCTDecode {2}\d+ {2}36×36/.test(String(o))],
      [{ pdf: sample("hidpi-png", ["Png"], { image: "png", small: true }) }, (o) => /1\s+Im1\s+64×48\s+RGB\s+8\s+FlateDecode\s+\d+\s+144×144/.test(String(o))]]),
  T("pdf.images", "Extract PDF Images", "Save every embedded image: JPEG/JPEG 2000 as-is, fax images as TIFF, others as PNG.", [PDF_IN],
    (i) => {
      const f = bytesIn(i), pdf = open(i), out: Bytes[] = [], seen = new Set<Stream>();
      let skipped = 0;
      for (const m of placedImages(pdf)) {
        if (!m.s || seen.has(m.s)) continue;
        seen.add(m.s);
        const { data, rest, parms } = decodeParts(m.s, pdf), name = `${stem(f.name || "pdf")}-${String(out.length + 1).padStart(3, "0")}`;
        if (rest[0] === "DCTDecode") out.push(file(`${name}.jpg`, data, "image/jpeg"));
        else if (rest[0] === "JPXDecode") out.push(file(`${name}.jp2`, data, "image/jp2"));
        else if (rest[0] === "CCITTFaxDecode") out.push(file(`${name}.tif`, ccittTiff(data, m.w, m.h, pdf.d(parms[0] ?? null), pdf), "image/tiff"));
        else {
          const r = imageRaster(pdf, m.s, m.res);
          if (!r) { skipped++; continue; }
          const sm = pdf.s(m.s.dict.get("SMask")), a = sm ? imageRaster(pdf, sm) : null;
          let px = r;
          if (a && a.w === r.w && a.h === r.h) { const c = r.c + 1, d = new Uint8Array(r.w * r.h * c); for (let k = 0; k < r.w * r.h; k++) { for (let j = 0; j < r.c; j++) d[k * c + j] = r.data[k * r.c + j]; d[k * c + r.c] = a.data[k]; } px = { ...r, c, data: d }; }
          out.push(file(`${name}.png`, encodePNG(px), "image/png"));
        }
      }
      if (!out.length) return skipped ? `${skipped} image(s) use JBIG2, which can't be exported.` : "No images found.";
      return out;
    },
    () => [[{ pdf: sample("jpg", ["With JPEG"], { image: "jpeg" }) }, (o) => Array.isArray(o) && o.length === 1 && (o[0] as Bytes).name.endsWith(".jpg") && (o[0] as Bytes).data[0] === 0xff],
      [{ pdf: sample("img", ["With image"], { image: "png" }) }, (o) => Array.isArray(o) && (o[0] as Bytes).name.endsWith(".png") && (o[0] as Bytes).data[1] === 0x50]]),
  T("pdf.attachments", "List PDF Attachments", "Files embedded in a PDF, with size and description.", [PDF_IN],
    (i) => { const a = attachments(open(i)); return a.length ? a.map((x) => `${x.name} — ${kb(x.size)}${x.desc ? ` — ${x.desc}` : ""}${x.page ? ` (on page ${x.page})` : ""}`).join("\n") : "No attachments."; },
    () => [[{ pdf: sample("att", ["Has a file"], { attach: true }) }, "notes.txt — 11 B — Meeting notes"], [{ pdf: three() }, "No attachments."]]),
  T("pdf.attachment-extract", "Extract PDF Attachment", "Save one embedded file (by name; empty = the first).", [PDF_IN, { name: "key", label: "Attachment name", hint: "e.g. invoice.xml" }],
    (i) => {
      const a = attachments(open(i)), key = String(i.key ?? "").trim(), hit = key ? a.find((x) => x.name === key) ?? a.find((x) => x.name.toLowerCase().includes(key.toLowerCase())) : a[0];
      if (!hit) throw new Error(a.length ? `No attachment “${key}”. Available: ${a.map((x) => x.name).join(", ")}` : "This PDF has no attachments");
      return file(hit.name, hit.data(), hit.mime);
    },
    () => [[{ pdf: sample("att", ["Has a file"], { attach: true }), key: "notes.txt" }, file("notes.txt", "hello notes", "text/plain")], [{ pdf: sample("att", ["Has a file"], { attach: true }) }, (o) => isBytes(o) && latin1(o.data) === "hello notes"]]),
  T("pdf.encryption-info", "PDF Encryption Info", "Encryption method, key length and permission flags (no password needed).", [PDF_IN],
    (i) => {
      const pdf = PDF.load(bytesIn(i).data, "", false), s = secInfo(pdf);
      if (!s) return "Not encrypted. All permissions allowed.";
      return [`Encrypted: ${s.method} (standard security handler, R${s.revision}, V${s.version})`, `Metadata encrypted: ${s.encryptMetadata ? "yes" : "no"}`, "Permissions:", ...Object.entries(s.permissions).map(([k, v]) => `  ${k}: ${v ? "allowed" : "not allowed"}`)].join("\n");
    },
    () => [[{ pdf: three() }, "Not encrypted. All permissions allowed."], [{ pdf: file("r.pdf", rewrite(open({ pdf: three() }), { sec: newSecurity("", "boss", ["print"], "aes-128") }), "application/pdf") }, (o) => String(o).includes("AES-128") && String(o).includes("print: allowed") && String(o).includes("copy: not allowed")]]),
  T("pdf.structure", "PDF Structure (JSON)", "Every object of the file and the trailer as JSON (qpdf-style).", [PDF_IN],
    (i) => {
      const f = bytesIn(i), pdf = open(i), objs: Record<string, unknown> = {};
      for (const n of [...pdf.xref.keys()].filter((n) => pdf.xref.get(n)!.t !== 0).sort((a, b) => a - b)) { const o = pdf.get(n); objs[`obj:${n} 0 R`] = o instanceof Stream ? jsonValue(o) : { value: jsonValue(o) }; }
      objs.trailer = { value: jsonValue(pdf.trailer) };
      const json = { version: 2, parameters: { decodelevel: "none" }, qpdf: [{ jsonversion: 2, pdfversion: pdf.version, pushedinheritedpageresources: false, calledgetallpages: true, maxobjectid: pdf.maxNum }, objs] };
      return file(`${stem(f.name || "document")}.json`, JSON.stringify(json, null, 1), "application/json");
    },
    () => [[{ pdf: nPages(1) }, (o) => { const j = JSON.parse(latin1((o as Bytes).data)); const objs = j.qpdf[1]; return objs.trailer.value["/Root"].endsWith(" R") && Object.values(objs).some((v) => (v as { value?: Record<string, unknown> }).value?.["/Type"] === "/Page"); }],
      [{ pdf: three() }, (o) => Object.values(JSON.parse(latin1((o as Bytes).data)).qpdf[1]).filter((v) => (v as { value?: Record<string, unknown> }).value?.["/Type"] === "/Page").length === 3]]),
  T("pdf.check", "Check PDF Integrity", "Structural check: unreadable objects, broken streams, damaged xref, missing resources.", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    (i) => { const pdf = open(i), issues = inspect(pdf, false); return issues.length ? `${issues.filter((x) => x.level === "error").length} error(s), ${issues.filter((x) => x.level === "warning").length} warning(s):\n` + issues.map((x) => `${x.level}: ${x.msg}`).join("\n") : `No problems found (${pdf.pages().length} pages, ${pdf.maxNum} objects).`; },
    () => [[{ pdf: three() }, (o) => String(o).startsWith("No problems found (3 pages")],
      [{ pdf: file("bad.pdf", (() => { const b = three().data.slice(); const s = latin1(b), k = s.indexOf("startxref"); b.set(Uint8Array.from("startxref\n99", (c) => c.charCodeAt(0)), k); return b; })(), "application/pdf") }, (o) => String(o).includes("error: cross-reference table is damaged")]]),
  T("pdf.validate", "Validate PDF (Strict)", "Check a PDF against the spec's structural rules; lists what's wrong.", [PDF_IN, { name: "mode", kind: "choice", options: ["strict", "errors only"], value: "strict" }],
    (i) => {
      const pdf = open(i), issues = inspect(pdf, i.mode !== "errors only"), bad = issues.filter((x) => x.level === "error" || i.mode !== "errors only");
      return bad.length ? `Invalid PDF: ${bad.length} problem(s)\n` + bad.map((x) => `- ${x.msg}`).join("\n") : `Valid PDF ${pdf.version}: ${pdf.pages().length} pages, ${pdf.maxNum} objects, no problems found.`;
    },
    () => [[{ pdf: three() }, (o) => String(o).startsWith("Valid PDF 1.7")],
      [{ pdf: file("len.pdf", (() => { const s = latin1(three().data).replace(/\/Length (\d+)/, (_, n) => `/Length ${+n + 5}`); return Uint8Array.from(s, (c) => c.charCodeAt(0)); })(), "application/pdf") }, (o) => String(o).startsWith("Invalid PDF") && String(o).includes("/Length")]]),

  // ---- pages
  T("pdf.merge", "Merge PDFs", "Combine PDFs into one, in the order given.", [{ name: "pdfs", label: "PDFs", kind: "files", accept: "application/pdf" }],
    (i) => {
      const files = (Array.isArray(i.pdfs) ? i.pdfs : [i.pdfs]).filter(isBytes) as Bytes[];
      if (!files.length) throw new Error("Choose the PDFs to merge");
      const docs = files.map((f) => open({ pdf: f }));
      return pdfFile(files[0], "merged", assemble(docs.flatMap((pdf) => pdf.pages().map((page) => ({ pdf, page })))));
    },
    () => [[{ pdfs: [three(), nPages(2)] }, isPdf((p) => same(titles(p), ["Page 1", "Page 2", "Page 3", "Page 1", "Page 2"]) && texts(p)[0].includes("Alpha line one"))],
      [{ pdfs: [nPages(1), nPages(1), nPages(1)] }, isPdf((p) => p.pages().length === 3)]]),
  T("pdf.split", "Split PDF", "Split into files of N pages each.", [PDF_IN, { name: "every", label: "Pages per file", kind: "number", value: 1 }],
    (i) => {
      const f = bytesIn(i), pdf = open(i), n = Math.max(1, Math.floor(Number(i.every) || 1)), all = pdf.pages(), out: Bytes[] = [];
      for (let k = 0; k < all.length; k += n) out.push(pdfFile(f, String(out.length + 1), assemble(all.slice(k, k + n).map((page) => ({ pdf, page })))));
      return out;
    },
    () => [[{ pdf: three(), every: 1 }, (o) => Array.isArray(o) && o.length === 3 && same((o as Bytes[]).map((b) => titles(asPdf(b))[0]), ["Page 1", "Page 2", "Page 3"])],
      [{ pdf: three(), every: 2 }, (o) => Array.isArray(o) && same((o as Bytes[]).map((b) => asPdf(b).pages().length), [2, 1])]]),
  T("pdf.extract-pages", "Extract PDF Pages", "New PDF with the chosen pages (e.g. 1-3,5 or 2-z; z = last; z-1 reverses).", [PDF_IN, PAGES_IN("1")],
    (i) => { const pdf = open(i), all = pdf.pages(); return pdfFile(bytesIn(i), "pages", assemble(pageList(i.pages, all.length).map((k) => ({ pdf, page: all[k] })))); },
    () => [[{ pdf: three(), pages: "1,3" }, isPdf((p) => same(titles(p), ["Page 1", "Page 3"]))], [{ pdf: three(), pages: "z-1" }, isPdf((p) => same(titles(p), ["Page 3", "Page 2", "Page 1"]))], [{ pdf: three(), pages: "2-z" }, isPdf((p) => same(titles(p), ["Page 2", "Page 3"]))]]),
  T("pdf.delete-pages", "Delete PDF Pages", "Remove pages (e.g. 3 or 2-4,7).", [PDF_IN, PAGES_IN("", "pages to delete, e.g. 2-4")],
    (i) => {
      const pdf = open(i), all = pdf.pages(), del = new Set(pageList(i.pages || i.range, all.length));
      if (!String(i.pages ?? i.range ?? "").trim()) throw new Error("Say which pages to delete");
      const keep = all.filter((_, k) => !del.has(k));
      if (!keep.length) throw new Error("That would delete every page");
      return pdfFile(bytesIn(i), "trimmed", assemble(keep.map((page) => ({ pdf, page }))));
    },
    () => [[{ pdf: three(), pages: "2" }, isPdf((p) => same(titles(p), ["Page 1", "Page 3"]))], [{ pdf: nPages(5), pages: "2-4" }, isPdf((p) => same(titles(p), ["Page 1", "Page 5"]))]]),
  T("pdf.collect-pages", "Collect / Duplicate Pages", "New PDF from a page sequence; pages may repeat (e.g. 1,1,2,3-5).", [PDF_IN, PAGES_IN("1,1", "e.g. 1,1,2,3-5")],
    (i) => { const pdf = open(i), all = pdf.pages(); return pdfFile(bytesIn(i), "collected", assemble(pageList(i.pages, all.length).map((k) => ({ pdf, page: all[k] })))); },
    () => [[{ pdf: three(), pages: "1,1,3,2" }, isPdf((p) => same(titles(p), ["Page 1", "Page 1", "Page 3", "Page 2"]) && p.pages()[0].ref!.n !== p.pages()[1].ref!.n)],
      [{ pdf: three(), pages: "z,z" }, isPdf((p) => same(titles(p), ["Page 3", "Page 3"]))]]),
  T("pdf.reverse", "Reverse PDF Pages", "Last page first.", [PDF_IN],
    (i) => { const pdf = open(i); return pdfFile(bytesIn(i), "reversed", assemble([...pdf.pages()].reverse().map((page) => ({ pdf, page })))); },
    () => [[{ pdf: three() }, isPdf((p) => same(titles(p), ["Page 3", "Page 2", "Page 1"]))],
      [{ pdf: nPages(1) }, isPdf((p) => same(titles(p), ["Page 1"]))]]),
  T("pdf.rotate", "Rotate PDF Pages", "Turn pages clockwise by 90, 180 or 270 degrees.", [PDF_IN, { name: "angle", kind: "choice", options: ["90", "180", "270"], value: "90" }, PAGES_IN("")],
    (i) => {
      const pdf = open(i), all = pdf.pages(), a = Number(i.angle ?? 90);
      if (![90, 180, 270, -90].includes(a)) throw new Error("Angle must be 90, 180 or 270");
      for (const k of pageList(i.pages, all.length)) all[k].dict.set("Rotate", (pdf.rotation(all[k]) + a + 360) % 360);
      return pdfFile(bytesIn(i), "rotated", rewrite(pdf));
    },
    () => [[{ pdf: three(), angle: "90", pages: "2" }, isPdf((p) => same(p.pages().map((pg) => p.rotation(pg)), [0, 90, 0]))], [{ pdf: sample("rot", ["A"], { size: [595.28, 841.89], rotate: 90 }), angle: "270" }, isPdf((p) => p.rotation(p.pages()[0]) === 0 && titles(p)[0] === "A")]]),
  T("pdf.odd-even", "Odd or Even Pages", "Keep only the odd or the even pages.", [PDF_IN, { name: "parity", kind: "choice", options: ["odd", "even"], value: "odd" }],
    (i) => { const pdf = open(i), keep = pdf.pages().filter((_, k) => (k % 2 === 0) === (i.parity !== "even")); if (!keep.length) throw new Error("No pages of that kind"); return pdfFile(bytesIn(i), String(i.parity ?? "odd"), assemble(keep.map((page) => ({ pdf, page })))); },
    () => [[{ pdf: nPages(5), parity: "odd" }, isPdf((p) => same(titles(p), ["Page 1", "Page 3", "Page 5"]))], [{ pdf: nPages(5), parity: "even" }, isPdf((p) => same(titles(p), ["Page 2", "Page 4"]))]]),
  T("pdf.interleave", "Merge Front & Back Scans", "Interleave a fronts PDF with a backs PDF: front 1, back 1, front 2… (backs may be in reverse order).",
    [{ name: "front", label: "Fronts PDF", kind: "file", accept: "application/pdf" }, { name: "back", label: "Backs PDF", kind: "file", accept: "application/pdf" }, { name: "back_order", label: "Backs order", kind: "choice", options: ["z-1", "1-z"], value: "z-1", hint: "z-1 = backs were scanned last-to-first" }],
    (i) => {
      const fr = open(i, "front"), bk = open(i, "back"), F = fr.pages(), B = i.back_order === "1-z" ? bk.pages() : [...bk.pages()].reverse(), out: { pdf: PDF; page: Page }[] = [];
      for (let k = 0; k < Math.max(F.length, B.length); k++) { if (F[k]) out.push({ pdf: fr, page: F[k] }); if (B[k]) out.push({ pdf: bk, page: B[k] }); }
      return pdfFile(bytesIn(i, "front"), "interleaved", assemble(out));
    },
    () => [[{ front: sample("fr", ["F1", "F2"]), back: sample("bk", ["B2", "B1"]), back_order: "z-1" }, isPdf((p) => same(titles(p), ["F1", "B1", "F2", "B2"]))], [{ front: sample("fr", ["F1", "F2"]), back: sample("bk", ["B2", "B1"]), back_order: "1-z" }, isPdf((p) => same(titles(p), ["F1", "B2", "F2", "B1"]))]]),

  // ---- security
  T("pdf.protect", "Password-Protect PDF", "Encrypt a PDF so it needs a password to open (AES-256 by default).",
    [PDF_IN, { name: "password", label: "New password", kind: "secret" }, { name: "algorithm", kind: "choice", options: ["aes-256", "aes-128", "rc4-128"], value: "aes-256", hint: "use AES-128/RC4 only for very old readers" }],
    (i) => {
      const pw = String(i.password ?? "");
      if (!pw) throw new Error("Choose a password");
      const pdf = PDF.load(bytesIn(i).data), id = randomBytes(16);
      return pdfFile(bytesIn(i), "protected", rewrite(pdf, { sec: newSecurity(pw, pw, Object.keys(PERMS), (i.algorithm ?? "aes-256") as Algo, id), id }));
    },
    () => [[{ pdf: three(), password: "s3cret" }, (o) => { try { asPdf(o); return false; } catch { return same(titles(asPdf(o, "s3cret")), ["Page 1", "Page 2", "Page 3"]) && asPdf(o, "s3cret").sec?.r === 6; } }],
      [{ pdf: three(), password: "pw", algorithm: "rc4-128" }, isPdf((p) => p.sec?.stm === "RC4" && titles(p)[1] === "Page 2", "pw")]]),
  T("pdf.linearize", "Linearize PDF (fast web view)", "Reorder so page 1 shows before the whole file has downloaded, with hint tables for jumping to any page.", [PDF_IN],
    (i) => pdfFile(bytesIn(i), "web", linearize(open(i))),
    () => {
      const ok = (p: PDF, n: number) => { const l = readLinearization(p); return !!l && l.L === p.bytes.length && l.N === n && l.O === p.pages()[0].ref?.n && linearized(p) && l.pageStarts.every((at, k) => latin1(p.bytes.subarray(at, at + 12)).startsWith(`${l.pageObjs[k]} 0 obj`)) && p.pages().every((pg, k) => pg.ref?.n === l.pageObjs[k]); };
      return [[{ pdf: three() }, isPdf((p) => ok(p, 3) && same(titles(p), ["Page 1", "Page 2", "Page 3"]))],
        [{ pdf: sample("lin-img", ["Pic", "Two", "Three", "Four"], { image: "png", attach: true }) }, isPdf((p) => ok(p, 4) && placedImages(p).length === 1 && attachments(p)[0]?.name === "notes.txt" && titles(p)[3] === "Four")]];
    }),
  T("pdf.unlock", "Unlock PDF", "Remove a PDF's password and restrictions (you must know the password).", [PDF_IN, { name: "password", kind: "secret" }],
    (i) => { const pdf = open(i); if (!pdf.sec) throw new Error("This PDF isn't encrypted"); return pdfFile(bytesIn(i), "unlocked", rewrite(pdf)); },
    () => [[{ pdf: PROTECTED(), password: "secret" }, isPdf((p) => !p.encDict && same(titles(p), ["Page 1", "Page 2", "Page 3"]))], [{ pdf: PROTECTED(), password: "owner" }, isPdf((p) => !p.encDict && texts(p)[0].includes("Alpha"))]]),
  T("pdf-change-password", "Change PDF Password", "Re-encrypt a PDF with a new password (needs the current one).",
    [PDF_IN, { name: "password", label: "Current password", kind: "secret" }, { name: "new_password", label: "New password", kind: "secret" }],
    (i) => {
      const pdf = open(i), np = String(i.new_password ?? "");
      if (!np) throw new Error("Choose a new password");
      const allowed = pdf.sec && !pdf.sec.owner ? permList(pdf.sec.p).filter(([, v]) => v).map(([k]) => k) : Object.keys(PERMS), id = randomBytes(16);
      return pdfFile(bytesIn(i), "repassworded", rewrite(pdf, { sec: newSecurity(np, pdf.sec?.owner || !pdf.sec ? np : `${np}\u0000owner`, allowed, "aes-256", id), id }));
    },
    () => [[{ pdf: PROTECTED(), password: "secret", new_password: "fresh" }, (o) => { try { asPdf(o, "secret"); return false; } catch { return titles(asPdf(o, "fresh"))[2] === "Page 3"; } }],
      [{ pdf: PROTECTED(), password: "owner", new_password: "next" }, isPdf((p) => p.sec?.r === 6 && titles(p)[0] === "Page 1", "next")]]),
  T("pdf-restrict", "Restrict PDF Permissions", "Opens without a password, but printing, copying or editing need the owner password.",
    [PDF_IN, { name: "owner_password", label: "Owner password", kind: "secret" }, { name: "print", label: "Allow printing", kind: "bool", value: true }, { name: "copy", label: "Allow copying text", kind: "bool", value: false }, { name: "modify", label: "Allow editing", kind: "bool", value: false }, { name: "annotate", label: "Allow comments & form filling", kind: "bool", value: false }, { name: "assemble", label: "Allow page assembly", kind: "bool", value: false }],
    (i) => {
      const op = String(i.owner_password ?? "");
      if (!op) throw new Error("Choose an owner password");
      const allowed = ["accessibility", ...(i.print ? ["print", "print-high"] : []), ...(i.copy ? ["copy"] : []), ...(i.modify ? ["modify"] : []), ...(i.annotate ? ["annotate", "forms"] : []), ...(i.assemble ? ["assemble"] : [])], id = randomBytes(16);
      return pdfFile(bytesIn(i), "restricted", rewrite(PDF.load(bytesIn(i).data), { sec: newSecurity("", op, allowed, "aes-256", id), id }));
    },
    () => [[{ pdf: three(), owner_password: "boss", print: true, copy: false }, isPdf((p) => !p.sec!.owner && (p.sec!.p & PERMS.print) !== 0 && (p.sec!.p & PERMS.copy) === 0 && titles(p)[0] === "Page 1")],
      [{ pdf: three(), owner_password: "boss", print: false }, (o) => asPdf(o, "boss").sec!.owner && (asPdf(o).sec!.p & PERMS.print) === 0]]),
  ...editTools,
  ...convertTools,
];
