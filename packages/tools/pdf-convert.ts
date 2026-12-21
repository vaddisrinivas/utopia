// PDF conversions: text, Markdown, HTML, Office (DOCX/XLSX/PPTX/ODT/ODS/ODP), e-books (EPUB/FB2/MOBI/XPS/CBZ) and
// images to PDF (pdf-lib via pdf-make); PDF to text, positioned XML, HTML, DOCX/ODT and SVG (pdf.js); search, word count
// and text compare (diff). Office/e-book conversions keep text, headings, lists, tables and images, not exact layout.
import { UserError } from "@utopia/util/say";
import { diffArrays } from "diff";
import { strFromU8, unzipSync, zipSync, type Unzipped } from "fflate";
import { PDFDocument, rgb, StandardFonts } from "@cantoo/pdf-lib";
import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { file, isBytes, stem, unb64, type Bytes, type Field, type Inputs, type Tool } from "./kit";
import { bin, box, bytesIn, isPdf, lines, pageList, PAGES_IN, PAPER_IN, paper, PDF_IN, reader, resEntries, same, save, T, type Line } from "./pdf-kit";
import { ebookFixture, I, imageFile, officeFixture, sample, three } from "./pdf-fixtures";
import { find, findAll, htmlBlocks, imagesToPdf, local, markdownBlocks, parseML, textBlocks, textContent, typeset, winSafe, type Block, type El, type Run } from "./pdf-make";
import { pageSVG } from "./pdf-svg";

// ---- inputs
const utf8 = (b: Uint8Array) => { try { return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^\ufeff/, ""); } catch { let s = ""; for (const c of b) s += String.fromCharCode(c); return s; } };  // error-ok: the cause adds nothing for the reader, the fixed sentence is the message
/** A picked file wins; otherwise the pasted text. */
function textIn(i: Inputs): { text: string; name: string } {
  if (isBytes(i.file)) return { text: utf8(i.file.data), name: i.file.name };
  if (String(i.text ?? "").trim()) return { text: String(i.text), name: "document" };
  throw new UserError("Paste some text or choose a file");
}
const FILE_IN = (accept: string, label = "File") => ({ name: "file", label, kind: "file" as const, accept });
/** Paste box plus an optional file, for the text → PDF converters. */
const PASTE_IN = (accept: string, label: string): Field[] => [{ name: "text", kind: "long", hint: "Paste here, or choose a file below" }, { ...FILE_IN(accept, label), optional: true }];
const doc = (name: string, text: string) => file(name, new TextEncoder().encode(text), "text/plain");
const out = (name: string, data: Uint8Array) => file(`${stem(name)}.pdf`, data, "application/pdf");

// ---- reading PDFs (pdf.js)
type PageText = { n: number; page: PDFPageProxy; lines: Line[]; w: number; h: number; vt: number[] };
/** Text lines of the chosen pages, with the viewport (displayed size, user space → top-left coordinates). */
async function pagesLines(i: Inputs, spec?: unknown, key = "pdf"): Promise<PageText[]> {
  let js;
  try { js = await reader(bytesIn(i, key).data, String(i.password ?? "")); } catch (e) { throw new UserError("{m}", { m: /password/i.test((e as Error).message) ? "This PDF needs a password: unlock it first with “Unlock PDF”" : "Not a PDF file" }); }
  return Promise.all(pageList(String(spec ?? ""), js.numPages).map(async (k) => { const page = await js.getPage(k + 1), vp = page.getViewport({ scale: 1 }); return { n: k + 1, page, lines: await lines(page), w: vp.width, h: vp.height, vt: vp.transform }; }));
}
const at = (m: number[], x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** A user-space box in top-left page coordinates. */
const toView = (m: number[], [x0, y0, x1, y1]: number[]) => { const p = [at(m, x0, y0), at(m, x1, y1)]; return [Math.min(p[0][0], p[1][0]), Math.min(p[0][1], p[1][1]), Math.max(p[0][0], p[1][0]), Math.max(p[0][1], p[1][1])]; };
/** Lines laid out in monospaced columns (character cells of the average glyph width), blank lines kept for big gaps. */
function layoutText(ls: Line[]): string {
  const items = ls.flatMap((l) => l.items), cw = items.reduce((a, it) => a + it.w, 0) / Math.max(1, items.reduce((a, it) => a + it.str.length, 0)) || 6, x0 = Math.min(...items.map((it) => it.x));
  return ls.map((l, k) => {
    let s = "";
    for (const it of l.items) { const col = Math.round((it.x - x0) / cw); s += s.length < col ? " ".repeat(col - s.length) : s && !/\s$/.test(s) ? " " : ""; s += it.str; }
    return (k && ls[k - 1].y - l.y > Math.max(l.size, ls[k - 1].size) * 2 ? "\n" : "") + s.trimEnd();
  }).join("\n");
}
const xmlEsc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const r1 = (v: number) => +v.toFixed(1);
type Para = { text: string; size: number; heading: number };
/** Lines → paragraphs (joined while spacing and size stay the same) with heading levels by font size. */
function paragraphs(lines: Line[], body: number): Para[] {
  const out: Para[] = [];
  let cur: { lines: Line[] } | undefined;
  const end = () => { if (!cur) return; const l = cur.lines, size = l[0].size, text = l.map((x) => x.text.trim()).reduce((a, t) => (a.endsWith("-") && /^[a-z]/.test(t) ? a.slice(0, -1) + t : a ? `${a} ${t}` : t), ""); out.push({ text, size, heading: size > body * 1.6 ? 1 : size > body * 1.2 ? 2 : 0 }); cur = undefined; };
  for (const l of lines) {
    const prev = cur?.lines[cur.lines.length - 1];
    if (prev && Math.abs(prev.size - l.size) < 0.5 && prev.y - l.y < l.size * 1.75 && !/^[•\-–*]\s/.test(l.text)) cur!.lines.push(l);
    else { end(); cur = { lines: [l] }; }
  }
  end();
  return out;
}
const bodySize = (lines: Line[]) => { const c = new Map<number, number>(); for (const l of lines) c.set(Math.round(l.size), (c.get(Math.round(l.size)) ?? 0) + l.text.length); return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11; };
function toDocx(pages: Para[][]): Uint8Array {
  const run = (t: string) => `<w:r><w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r>`;
  const body = pages.map((ps, k) => (k ? `<w:p><w:r><w:br w:type="page"/></w:r></w:p>` : "") + ps.map((p) => `<w:p>${p.heading ? `<w:pPr><w:pStyle w:val="Heading${p.heading}"/></w:pPr>` : ""}${run(p.text)}</w:p>`).join("")).join("");
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const style = (id: string, name: string, sz: number) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${id.slice(-1) === "1" ? 0 : 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz}"/></w:rPr></w:style>`;
  return zipSync({
    "[Content_Types].xml": bin(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`),
    "_rels/.rels": bin(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/_rels/document.xml.rels": bin(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "word/styles.xml": new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:sz w:val="22"/></w:rPr></w:style>${style("Heading1", "heading 1", 32)}${style("Heading2", "heading 2", 26)}</w:styles>`),
    "word/document.xml": new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`),
  });
}
function toOdt(pages: Para[][]): Uint8Array {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const body = pages.map((ps, k) => ps.map((p, j) => { const brk = k && !j ? ' text:style-name="Break"' : ""; return p.heading ? `<text:h text:outline-level="${p.heading}"${brk || ` text:style-name="H${p.heading}"`}>${xmlEsc(p.text)}</text:h>` : `<text:p${brk}>${xmlEsc(p.text)}</text:p>`; }).join("")).join("");
  const enc = new TextEncoder();
  return zipSync({
    mimetype: [bin("application/vnd.oasis.opendocument.text"), { level: 0 }],
    "META-INF/manifest.xml": enc.encode(`<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`),
    "content.xml": enc.encode(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.2"><office:automatic-styles><style:style style:name="Break" style:family="paragraph"><style:paragraph-properties fo:break-before="page"/></style:style><style:style style:name="H1" style:family="paragraph"><style:text-properties fo:font-size="16pt" fo:font-weight="bold"/></style:style><style:style style:name="H2" style:family="paragraph"><style:text-properties fo:font-size="13pt" fo:font-weight="bold"/></style:style></office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
  });
}
function blocksOfLines(lines: Line[]) {
  const blocks: Line[][] = [];
  for (const l of lines) { const b = blocks[blocks.length - 1], p = b?.[b.length - 1]; if (p && p.y - l.y < Math.max(p.size, l.size) * 1.6 && l.x0 < p.x1 && p.x0 < l.x1) b.push(l); else blocks.push([l]); }
  return blocks;
}

// ---- Office & e-book readers
const zipText = (z: Unzipped, path: string) => (z[path] ? strFromU8(z[path]) : "");
const xml = (s: string) => parseML(s, false);
const attr = (e: El, name: string) => { for (const [k, v] of Object.entries(e.attrs)) if (local(k) === name) return v; return undefined; };
/** The relationship id (r:id), not a plain id attribute. */
const relId = (e: El) => Object.entries(e.attrs).find(([k]) => k.includes(":") && local(k) === "id")?.[1] ?? "";
const kids = (e: El, name: string) => e.kids.filter((k): k is El => typeof k !== "string" && local(k.tag) === name);
const resolve = (base: string, rel: string) => { const parts = (base.includes("/") ? base.slice(0, base.lastIndexOf("/") + 1) + rel : rel).split("/"), outp: string[] = []; for (const p of parts) p === ".." ? outp.pop() : p !== "." && outp.push(p); return outp.join("/"); };
function rels(z: Unzipped, part: string): Record<string, string> {
  const at = part.lastIndexOf("/"), path = `${part.slice(0, at + 1)}_rels/${part.slice(at + 1)}.rels`, out: Record<string, string> = {};
  for (const r of findAll(xml(zipText(z, path)), (e) => local(e.tag) === "Relationship")) out[r.attrs.Id] = r.attrs.TargetMode === "External" ? r.attrs.Target : resolve(part, r.attrs.Target);
  return out;
}
function docx(z: Unzipped): Block[] {
  const doc = xml(zipText(z, "word/document.xml")), rel = rels(z, "word/document.xml"), levels: Record<string, number> = {};
  for (const s of findAll(xml(zipText(z, "word/styles.xml")), (e) => local(e.tag) === "style")) { const name = (attr(find(s, (e) => local(e.tag) === "name") ?? s, "val") ?? "").toLowerCase(), m = /heading\s*(\d)/.exec(name); if (m) levels[attr(s, "styleId") ?? ""] = +m[1]; else if (name === "title") levels[attr(s, "styleId") ?? ""] = 1; }
  const out: Block[] = [];
  const para = (p: El) => {
    const runs: Run[] = [], ppr = kids(p, "pPr")[0], style = ppr && attr(kids(ppr, "pStyle")[0] ?? ppr, "val"), level = style ? levels[style] ?? (+(/^Heading(\d)$/i.exec(style)?.[1] ?? 0) || (/^Title$/i.test(style) ? 1 : 0)) : 0, list = ppr && kids(ppr, "numPr").length > 0;
    const walkRun = (e: El, link?: string) => {
      for (const k of e.kids) {
        if (typeof k === "string") continue;
        const t = local(k.tag);
        if (t === "r") { const rp = kids(k, "rPr")[0], b = !!rp && kids(rp, "b").some((x) => attr(x, "val") !== "0" && attr(x, "val") !== "false"), it = !!rp && kids(rp, "i").some((x) => attr(x, "val") !== "0" && attr(x, "val") !== "false"); for (const c of k.kids) { if (typeof c === "string") continue; const ct = local(c.tag); if (ct === "t") runs.push({ t: textContent(c), b, i: it, link }); else if (ct === "tab") runs.push({ t: "    " }); else if (ct === "br") { if (attr(c, "type") === "page") { flush(); out.push({ k: "break" }); } else runs.push({ t: "\n" }); } else if (ct === "drawing" || ct === "pict") { const blip = find(c, (x) => local(x.tag) === "blip" || local(x.tag) === "imagedata"), id = blip && (attr(blip, "embed") ?? attr(blip, "id")), path = id && rel[id]; if (path && z[path]) { flush(); out.push({ k: "img", data: z[path] }); } } } }
        else if (t === "hyperlink") walkRun(k, rel[relId(k)]);
        else if (t === "smartTag" || t === "ins" || t === "sdt" || t === "sdtContent" || t === "fldSimple") walkRun(k, link);
      }
    };
    const flush = () => { if (runs.some((r) => r.t.trim())) out.push(level ? { k: "h", level, runs: [...runs] } : { k: "p", runs: [...runs], ...(list ? { indent: 1, bullet: "•" } : {}) }); runs.length = 0; };
    walkRun(p);
    flush();
  };
  const body = find(doc, (e) => local(e.tag) === "body");
  for (const e of body?.kids ?? []) {
    if (typeof e === "string") continue;
    if (local(e.tag) === "p") para(e);
    else if (local(e.tag) === "tbl") { for (const tr of kids(e, "tr")) out.push({ k: "row", cells: kids(tr, "tc").map((tc) => [{ t: findAll(tc, (x) => local(x.tag) === "p").map(textContent).join("\n") }]) }); out.push({ k: "p", runs: [] }); }
    else if (local(e.tag) === "sdt") for (const p of findAll(e, (x) => local(x.tag) === "p")) para(p);
  }
  return out;
}
const colIndex = (ref: string) => { let n = 0; for (const c of ref.replace(/\d+/g, "")) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
function xlsx(z: Unzipped): Block[] {
  const shared = findAll(xml(zipText(z, "xl/sharedStrings.xml")), (e) => local(e.tag) === "si").map((si) => findAll(si, (e) => local(e.tag) === "t").map(textContent).join(""));
  const wb = xml(zipText(z, "xl/workbook.xml")), rel = rels(z, "xl/workbook.xml"), out: Block[] = [];
  findAll(wb, (e) => local(e.tag) === "sheet").forEach((s, k) => {
    const path = rel[relId(s)] ?? `xl/worksheets/sheet${k + 1}.xml`, sheet = xml(zipText(z, path));
    if (k) out.push({ k: "break" });
    out.push({ k: "h", level: 2, runs: [{ t: s.attrs.name ?? `Sheet ${k + 1}` }] });
    const rows = findAll(sheet, (e) => local(e.tag) === "row").map((r) => { const cells: string[] = []; for (const c of kids(r, "c")) { const i = colIndex(c.attrs.r ?? String.fromCharCode(65 + cells.length)), v = kids(c, "v")[0], t = c.attrs.t; cells[i] = t === "s" ? shared[+textContent(v ?? "")] ?? "" : t === "inlineStr" ? textContent(c) : t === "b" ? (textContent(v ?? "") === "1" ? "TRUE" : "FALSE") : textContent(v ?? ""); } return Array.from(cells, (x) => x ?? ""); }).filter((r) => r.some((c) => c.trim()));
    const width = Math.min(12, Math.max(0, ...rows.map((r) => r.length)));
    rows.forEach((r, i) => out.push({ k: "row", cells: Array.from({ length: width }, (_, c) => [{ t: r[c] ?? "" }]), head: i === 0 }));
  });
  return out;
}
function pptx(z: Unzipped): Block[] {
  const pres = "ppt/presentation.xml", rel = rels(z, pres), out: Block[] = [];
  const slides = findAll(xml(zipText(z, pres)), (e) => local(e.tag) === "sldId").map((s) => rel[relId(s)]).filter(Boolean);
  slides.forEach((path, k) => {
    if (k) out.push({ k: "break" });
    const s = xml(zipText(z, path)), srel = rels(z, path);
    for (const sp of findAll(s, (e) => local(e.tag) === "sp" || local(e.tag) === "pic")) {
      if (local(sp.tag) === "pic") { const blip = find(sp, (e) => local(e.tag) === "blip"), p = blip && srel[attr(blip, "embed") ?? ""]; if (p && z[p]) out.push({ k: "img", data: z[p] }); continue; }
      const ph = find(sp, (e) => local(e.tag) === "ph"), title = !!ph && /title/i.test(ph.attrs.type ?? "");
      for (const p of findAll(sp, (e) => local(e.tag) === "p")) {
        const runs: Run[] = findAll(p, (e) => local(e.tag) === "r").map((r) => { const rp = kids(r, "rPr")[0]; return { t: kids(r, "t").map(textContent).join(""), b: rp?.attrs.b === "1", i: rp?.attrs.i === "1" }; });
        if (!runs.some((r) => r.t.trim())) continue;
        const lvl = Number(kids(p, "pPr")[0]?.attrs.lvl ?? 0);
        out.push(title ? { k: "h", level: 1, runs } : { k: "p", runs, indent: lvl + 1, bullet: "•" });
      }
    }
  });
  return out;
}
function odf(z: Unzipped): Block[] {
  const doc = xml(zipText(z, "content.xml")), out: Block[] = [];
  const runsOf = (e: El): Run[] => e.kids.flatMap((k): Run[] => (typeof k === "string" ? [{ t: k }] : local(k.tag) === "s" ? [{ t: " ".repeat(+(attr(k, "c") ?? 1)) }] : local(k.tag) === "tab" ? [{ t: "    " }] : local(k.tag) === "line-break" ? [{ t: "\n" }] : local(k.tag) === "note" ? [] : runsOf(k)));
  const walk = (e: El, depth: number) => {
    for (const k of e.kids) {
      if (typeof k === "string") continue;
      const t = local(k.tag);
      if (t === "h") out.push({ k: "h", level: +(attr(k, "outline-level") ?? 1), runs: runsOf(k) });
      else if (t === "p") { const img = find(k, (x) => local(x.tag) === "image"), href = img && attr(img, "href"); if (href && z[href]) out.push({ k: "img", data: z[href] }); const r = runsOf(k); if (r.some((x) => x.t.trim())) out.push(depth ? { k: "p", runs: r, indent: depth, bullet: "•" } : { k: "p", runs: r }); }
      else if (t === "list") for (const li of kids(k, "list-item")) walk(li, depth + 1);
      else if (t === "table") { const name = attr(k, "name"); if (find(doc, (x) => local(x.tag) === "spreadsheet") && name) { if (out.length) out.push({ k: "break" }); out.push({ k: "h", level: 2, runs: [{ t: name }] }); } const rows = findAll(k, (x) => local(x.tag) === "table-row").slice(0, 2000).map((r) => kids(r, "table-cell").flatMap((c) => Array<string>(Math.min(50, +(attr(c, "number-columns-repeated") ?? 1))).fill(findAll(c, (x) => local(x.tag) === "p").map(textContent).join("\n")))).map((r) => { while (r.length && !r[r.length - 1].trim()) r.pop(); return r; }).filter((r) => r.length); const width = Math.min(12, Math.max(0, ...rows.map((r) => r.length))); rows.forEach((r, i) => out.push({ k: "row", cells: Array.from({ length: width }, (_, c) => [{ t: r[c] ?? "" }]), head: i === 0 })); out.push({ k: "p", runs: [] }); }
      else if (t === "page") { if (out.length) out.push({ k: "break" }); for (const fr of findAll(k, (x) => local(x.tag) === "frame")) { const title = attr(fr, "class") === "title"; for (const p of findAll(fr, (x) => local(x.tag) === "p")) { const r = runsOf(p); if (r.some((x) => x.t.trim())) out.push(title ? { k: "h", level: 1, runs: r } : { k: "p", runs: r }); } const img = find(fr, (x) => local(x.tag) === "image"), href = img && attr(img, "href"); if (href && z[href]) out.push({ k: "img", data: z[href] }); } }
      else walk(k, depth);
    }
  };
  walk(find(doc, (e) => local(e.tag) === "body") ?? doc, 0);
  return out;
}
function officeToPdf(f: Bytes, paperName: string): Promise<Uint8Array> {
  const ext = (/\.(\w+)$/.exec(f.name)?.[1] ?? "").toLowerCase();
  if (f.data[0] !== 0x50 || f.data[1] !== 0x4b) throw new UserError("{m}", { m: ext === "doc" || ext === "xls" || ext === "ppt" ? "Old binary Office files (.doc/.xls/.ppt) aren't supported; save as .docx/.xlsx/.pptx" : "Not an Office/OpenDocument file" });
  const z = unzipSync(f.data);
  const kind = z["word/document.xml"] ? "docx" : z["xl/workbook.xml"] ? "xlsx" : z["ppt/presentation.xml"] ? "pptx" : z["content.xml"] ? "odf" : "";
  if (!kind) throw new UserError("Unrecognized document (expected DOCX, XLSX, PPTX, ODT, ODS or ODP)");
  const blocks = kind === "docx" ? docx(z) : kind === "xlsx" ? xlsx(z) : kind === "pptx" ? pptx(z) : odf(z);
  const slides = kind === "pptx" || zipText(z, "mimetype").includes("presentation");
  return typeset(blocks, { paper: slides ? [720, 405] : paper(paperName, kind === "xlsx" || zipText(z, "mimetype").includes("spreadsheet")), margin: slides ? 40 : 56, title: stem(f.name) });
}
function palmdoc(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    if (c >= 1 && c <= 8) for (let k = 0; k < c && i < b.length; k++) out.push(b[i++]);
    else if (c < 0x80) out.push(c);
    else if (c >= 0xc0) out.push(32, c ^ 0x80);
    else { const v = ((c << 8) | b[i++]) & 0x3fff, dist = v >> 3, len = (v & 7) + 3; for (let k = 0; k < len; k++) out.push(out[out.length - dist] ?? 32); }
  }
  return Uint8Array.from(out);
}
function mobi(b: Uint8Array): Block[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), count = dv.getUint16(76), offs = Array.from({ length: count }, (_, i) => dv.getUint32(78 + i * 8));
  const rec = (i: number) => b.subarray(offs[i], offs[i + 1] ?? b.length), r0 = rec(0), h = new DataView(r0.buffer, r0.byteOffset, r0.byteLength);
  const comp = h.getUint16(0), n = h.getUint16(8), crypt = h.getUint16(12);
  if (crypt) throw new UserError("This e-book is DRM-protected");
  if (comp === 17480) throw new UserError("HUFF/CDIC-compressed MOBI isn't supported");
  const isMobi = String.fromCharCode(...r0.subarray(16, 20)) === "MOBI", hlen = isMobi ? h.getUint32(20) : 0, enc = isMobi ? h.getUint32(28) : 1252;
  const flags = isMobi && hlen >= 0xe4 ? h.getUint16(0xf2) : 0, firstImg = isMobi && hlen >= 0x5c ? h.getUint32(0x6c) : 0;
  const parts: Uint8Array[] = [];
  for (let i = 1; i <= n && i < count; i++) {
    let r = rec(i), end = r.length;
    for (let bit = 1; bit < 16; bit++) if (flags & (1 << bit)) { let size = 0; for (let k = end - 1, s = 0; k >= Math.max(0, end - 4); k--, s += 7) { size |= (r[k] & 0x7f) << s; if (r[k] & 0x80) break; } end -= size; }
    if (flags & 1) end -= (r[end - 1] & 3) + 1;
    r = r.subarray(0, Math.max(0, end));
    parts.push(comp === 2 ? palmdoc(r) : r);
  }
  const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) all.set(p, at), (at += p.length);
  const html = (enc === 65001 ? utf8(all) : Array.from(all, (c) => String.fromCharCode(c)).join("")).replace(/recindex="0*(\d+)"/gi, 'src="rec:$1"');
  return htmlBlocks(parseML(html, true), (src) => (src.startsWith("rec:") && firstImg ? rec(firstImg + +src.slice(4) - 1) : undefined));
}
function epub(z: Unzipped): { blocks: Block[]; title: string } {
  const opfPath = find(xml(zipText(z, "META-INF/container.xml")), (e) => local(e.tag) === "rootfile")?.attrs["full-path"] ?? Object.keys(z).find((k) => k.endsWith(".opf"));
  if (!opfPath) throw new UserError("EPUB has no package file");
  const opf = xml(zipText(z, opfPath)), man = new Map(findAll(opf, (e) => local(e.tag) === "item").map((e) => [e.attrs.id, resolve(opfPath, decodeURIComponent(e.attrs.href ?? ""))]));
  const title = textContent(find(opf, (e) => local(e.tag) === "title") ?? "").trim(), blocks: Block[] = [];
  for (const ir of findAll(opf, (e) => local(e.tag) === "itemref")) {
    const path = man.get(ir.attrs.idref);
    if (!path || !z[path]) continue;
    if (blocks.length) blocks.push({ k: "break" });
    blocks.push(...htmlBlocks(parseML(strFromU8(z[path]), true), (src) => z[resolve(path, decodeURIComponent(src.split("#")[0]))]));
  }
  return { blocks, title };
}
function fb2(src: string): { blocks: Block[]; title: string } {
  const doc = xml(src), bins = new Map(findAll(doc, (e) => local(e.tag) === "binary").map((e) => [e.attrs.id, e]));
  const title = textContent(find(doc, (e) => local(e.tag) === "book-title") ?? "").trim();
  const map = { section: "div", title: "h2", subtitle: "h3", emphasis: "i", strong: "b", epigraph: "blockquote", cite: "blockquote", poem: "div", stanza: "div", v: "p", "empty-line": "br", "text-author": "p", description: "head", "a": "span" };
  const bodies = findAll(doc, (e) => local(e.tag) === "body"), blocks: Block[] = [];
  for (const b of bodies) blocks.push(...htmlBlocks(b, undefined, map));
  for (const img of findAll(doc, (e) => local(e.tag) === "image" && !findAll(doc, (x) => local(x.tag) === "coverpage").some((c) => c.kids.includes(e)))) { const id = (Object.entries(img.attrs).find(([k]) => local(k) === "href")?.[1] ?? "").replace(/^#/, ""), bin_ = bins.get(id); if (bin_) blocks.push({ k: "img", data: unb64(textContent(bin_)) }); }
  return { blocks, title };
}
async function xps(z: Unzipped): Promise<Uint8Array> {
  const pages = Object.keys(z).filter((k) => /\.fpage$/i.test(k)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!pages.length) throw new UserError("XPS has no pages");
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const p of pages) {
    const root = find(xml(strFromU8(z[p])), (e) => local(e.tag) === "FixedPage");
    if (!root) continue;
    const H = +(root.attrs.Height ?? 1056) * 0.75, page = pdf.addPage([+(root.attrs.Width ?? 816) * 0.75, H]);
    const walk = (e: El, m: number[]) => {
      for (const k of e.kids) {
        if (typeof k === "string") continue;
        const t = (k.attrs.RenderTransform ?? "").split(/[\s,]+/).filter(Boolean).map(Number), mm = t.length === 6 ? [t[0] * m[0] + t[1] * m[2], t[0] * m[1] + t[1] * m[3], t[2] * m[0] + t[3] * m[2], t[2] * m[1] + t[3] * m[3], t[4] * m[0] + t[5] * m[2] + m[4], t[4] * m[1] + t[5] * m[3] + m[5]] : m;
        if (local(k.tag) === "Glyphs" && k.attrs.UnicodeString) {
          const [X, Y] = at(mm, +(k.attrs.OriginX ?? 0), +(k.attrs.OriginY ?? 0)), fill = /^#([0-9a-f]{2})?([0-9a-f]{6})$/i.exec(k.attrs.Fill ?? "#000000")?.[2] ?? "000000", [r, g, b] = [0, 2, 4].map((o) => parseInt(fill.slice(o, o + 2), 16) / 255);
          page.drawText(winSafe(font, k.attrs.UnicodeString.replace(/^\{\}/, "")), { x: X * 0.75, y: H - Y * 0.75, size: +(k.attrs.FontRenderingEmSize ?? 12) * Math.hypot(mm[0], mm[1]) * 0.75, font, color: rgb(r, g, b) });
        }
        walk(k, mm);
      }
    };
    walk(root, [1, 0, 0, 1, 0, 0]);
  }
  pdf.setProducer("Utopia");
  return save(pdf);
}
function ebookToPdf(f: Bytes, paperName: string): Promise<Uint8Array> {
  const b = f.data, isZip = b[0] === 0x50 && b[1] === 0x4b, ext = (/\.(\w+)$/.exec(f.name)?.[1] ?? "").toLowerCase();
  if (String.fromCharCode(...b.subarray(60, 68)) === "BOOKMOBI" || String.fromCharCode(...b.subarray(60, 68)) === "TEXtREAd" || ext === "mobi" || ext === "azw" || ext === "prc") return typeset(mobi(b), { paper: paper(paperName), title: stem(f.name) });
  if (!isZip) { const s = utf8(b); if (/<FictionBook/i.test(s)) { const r = fb2(s); return typeset(r.blocks, { paper: paper(paperName), title: r.title || stem(f.name) }); } throw new UserError("Unrecognized e-book (expected EPUB, FB2, MOBI, XPS or CBZ)"); }
  const z = unzipSync(b);
  if (z["META-INF/container.xml"] || Object.keys(z).some((k) => k.endsWith(".opf"))) { const r = epub(z); return typeset(r.blocks, { paper: paper(paperName), title: r.title || stem(f.name) }); }
  if (Object.keys(z).some((k) => /\.fpage$/i.test(k))) return xps(z);
  const imgs = Object.keys(z).filter((k) => /\.(jpe?g|png|gif|bmp)$/i.test(k) && !k.startsWith("__MACOSX")).sort((a, c) => a.localeCompare(c, undefined, { numeric: true }));
  if (imgs.length) return imagesToPdf(imgs.map((k) => z[k]));
  const fb = Object.keys(z).find((k) => k.endsWith(".fb2"));
  if (fb) { const r = fb2(strFromU8(z[fb])); return typeset(r.blocks, { paper: paper(paperName), title: r.title }); }
  throw new UserError("Unrecognized e-book archive");
}

const MODES = ["layout", "plain"];
const html = (o: unknown) => new TextDecoder().decode((o as Bytes).data);
const words = (p: { texts: string[] }) => p.texts[0];
export const tools: Tool[] = [
  T("pdf.to-text", "PDF to Text", "Extract the text layer, keeping the layout (columns, spacing) or as plain reading lines.", [PDF_IN, { name: "mode", kind: "choice", options: MODES, value: "layout" }, PAGES_IN("")],
    async (i) => { const t = (await pagesLines(i, i.pages)).map((p) => (i.mode === "plain" ? p.lines.map((l) => l.text).join("\n") : layoutText(p.lines))).join("\n\n\f").trim(); return t || "No text found (scanned pages need OCR first)."; },
    () => [[I({ pdf: three(), mode: "plain" }), "Page 1\nAlpha line one\nAlpha line two\n\n\fPage 2\nBravo text here\n\n\fPage 3\nCharlie closing words"], [I({ pdf: three(), pages: "2" }), (o) => String(o).startsWith("Page 2") && String(o).includes("Bravo text here")]]),
  T("pdf.grep", "Search PDF Text", "Lines matching a regular expression (case-insensitive), with page numbers.", [PDF_IN, { name: "pattern", hint: "text or regular expression" }],
    async (i) => {
      const p = String(i.pattern ?? "");
      if (!p) throw new UserError("Type what to search for");
      let re: RegExp;
      try { re = new RegExp(p, "i"); } catch { re = new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); }
      const hits = (await pagesLines(i)).flatMap((pg) => pg.lines.filter((l) => re.test(l.text)).map((l) => `page ${pg.n}: ${l.text}`));
      return hits.length ? hits.join("\n") : "No matches.";
    },
    () => [[I({ pdf: three(), pattern: "al(pha|ph)" }), "page 1: Alpha line one\npage 1: Alpha line two"], [I({ pdf: three(), pattern: "(" }), "No matches."]]),
  T("pdf-word-counter", "PDF Word Counter", "Words, characters, lines and reading time, overall and per page.", [PDF_IN],
    async (i) => {
      const pages = await pagesLines(i), per = pages.map((p) => p.lines.map((l) => l.text).join("\n")), w = per.map((t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length), all = per.join("\n"), total = w.reduce((a, b) => a + b, 0);
      return { pages: pages.length, words: total, characters: [...all.replace(/\n/g, "")].length, charactersNoSpaces: [...all.replace(/\s/g, "")].length, lines: pages.reduce((a, p) => a + p.lines.length, 0), readingMinutes: Math.max(total ? 1 : 0, Math.round(total / 230)), wordsPerPage: w };
    },
    () => [[I({ pdf: three() }), { pages: 3, words: 18, characters: 82, charactersNoSpaces: 71, lines: 7, readingMinutes: 1, wordsPerPage: [8, 5, 5] }],
      [I({ pdf: sample("wc", ["Hello world, it’s 2026"]) }), (o) => (o as { words: number }).words === 4]]),
  T("pdf.text-layout", "PDF Text with Positions", "Text as XML: blocks, lines and characters with bounding boxes (points, top-left origin) and fonts.", [PDF_IN, PAGES_IN("")],
    async (i) => {
      const f = bytesIn(i), body = (await pagesLines(i, i.pages)).map(async ({ n, page, lines: ls, w, h, vt }) => {
        const tc = await page.getTextContent(), fonts = new Map(tc.items.flatMap((t) => ("str" in t ? [[t.str, tc.styles[t.fontName]?.fontFamily ?? "?"] as const] : [])));
        const bb = (b: number[]) => { const [x0, y0, x1, y1] = toView(vt, b); return `bbox="${r1(x0)} ${r1(y0)} ${r1(x1)} ${r1(y1)}"`; }, lb = (l: Line) => [l.x0, l.y - l.size * 0.25, l.x1, l.y + l.size * 0.8];
        const chars = (l: Line) => l.items.flatMap((it) => [...it.str].map((c, k, cs) => `<char c="${xmlEsc(c)}" ${bb([it.x + (k * it.w) / cs.length, it.y - it.size * 0.25, it.x + ((k + 1) * it.w) / cs.length, it.y + it.size * 0.8])}/>`)).join("");
        return `<page number="${n}" width="${r1(w)}" height="${r1(h)}">\n` + blocksOfLines(ls).map((b) => `<block ${bb([Math.min(...b.map((l) => l.x0)), Math.min(...b.map((l) => lb(l)[1])), Math.max(...b.map((l) => l.x1)), Math.max(...b.map((l) => lb(l)[3]))])}>\n` + b.map((l) => `<line ${bb(lb(l))} font="${xmlEsc(fonts.get(l.items[0].str) ?? "?")}" size="${r1(l.size)}">${chars(l)}</line>`).join("\n") + "\n</block>").join("\n") + "\n</page>";
      });
      return file(`${stem(f.name || "document")}.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<document name="${xmlEsc(f.name)}">\n${(await Promise.all(body)).join("\n")}\n</document>\n`, "application/xml");
    },
    () => [[I({ pdf: three(), pages: "1" }), (o) => { const s = html(o); return s.includes('<page number="1" width="612" height="792">') && s.includes('<char c="P" bbox="72 ') && s.includes('font="sans-serif" size="24"') && !s.includes('number="2"'); }],
      [I({ pdf: three(), pages: "2-3" }), (o) => { const s = html(o); return s.includes('number="2"') && s.includes('number="3"') && !s.includes('number="1"') && (s.match(/<line /g) ?? []).length === 4; }]]),
  T("pdf.to-html", "PDF to HTML", "One HTML file with each page's text placed where it is on the page (images left out).", [PDF_IN],
    async (i) => {
      const f = bytesIn(i), pages = await Promise.all((await pagesLines(i)).map(async ({ n, page, w, h, vt }) => {
        await page.getOperatorList(); // loads the fonts, whose bold/italic flags pdf.js then shares
        const tc = await page.getTextContent(), style = (id: string) => { const f = (page.commonObjs.has(id) ? page.commonObjs.get(id) : undefined) as { bold?: boolean; black?: boolean; italic?: boolean; name?: string } | undefined, nm = f?.name ?? ""; return `${f?.bold || f?.black || /bold|black|heavy/i.test(nm) ? ";font-weight:bold" : ""}${f?.italic || /italic|oblique/i.test(nm) ? ";font-style:italic" : ""}`; };
        return `<section class="page" id="p${n}" style="width:${r1(w)}pt;height:${r1(h)}pt">` + tc.items.flatMap((t) => {
          if (!("str" in t) || !t.str.trim()) return [];
          const [x, y] = at(vt, t.transform[4], t.transform[5]), dx = at(vt, t.transform[0], t.transform[1]), o = at(vt, 0, 0), size = Math.hypot(t.transform[2], t.transform[3]), a = Math.round((Math.atan2(dx[1] - o[1], dx[0] - o[0]) * 180) / Math.PI);
          return [`<span style="left:${r1(x)}pt;top:${r1(y - size * 0.8)}pt;font-size:${r1(size)}pt;font-family:${tc.styles[t.fontName]?.fontFamily ?? "sans-serif"}${style(t.fontName)}${a ? `;transform:rotate(${a}deg);transform-origin:0 ${r1(size * 0.8)}pt` : ""}">${xmlEsc(t.str)}</span>`];
        }).join("\n") + "</section>";
      }));
      return file(`${stem(f.name || "document")}.html`, `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${xmlEsc(stem(f.name || "document"))}</title><style>body{background:#888;margin:0;padding:12px}.page{position:relative;background:#fff;margin:0 auto 12px;overflow:hidden;box-shadow:0 1px 4px #0006}.page span{position:absolute;white-space:pre;line-height:1}</style></head><body>\n${pages.join("\n")}\n</body></html>\n`, "text/html");
    },
    () => [[I({ pdf: three() }), (o) => { const s = html(o); return s.includes('id="p3"') && s.includes(">Charlie closing words</span>") && s.includes("left:72pt"); }],
      [I({ pdf: sample("rot", ["Turned page"], { rotate: 90 }) }), (o) => { const s = html(o); return s.includes(">Turned page</span>") && s.includes("rotate("); }],
      [I({ pdf: typeset(markdownBlocks("Plain **bold** and *slanted* words")).then((d) => file("md.pdf", d, "application/pdf")) }), (o) => { const s = html(o); return /font-weight:bold[^>]*>bold<\/span>/.test(s) && /font-style:italic[^>]*>slanted<\/span>/.test(s) && !/font-(weight|style)[^>]*>Plain /.test(s); }]]),  // error-ok: a regex test or fixed label, not an error message
  T("pdf.to-word", "PDF to Word / ODT", "Editable DOCX or ODT with the PDF's paragraphs and headings (text only).", [PDF_IN, { name: "format", kind: "choice", options: ["docx", "odt"], value: "docx" }],
    async (i) => {
      const f = bytesIn(i), pages = await pagesLines(i), body = bodySize(pages.flatMap((p) => p.lines)), paras = pages.map((p) => paragraphs(p.lines, body));
      return i.format === "odt" ? file(`${stem(f.name || "document")}.odt`, toOdt(paras), "application/vnd.oasis.opendocument.text") : file(`${stem(f.name || "document")}.docx`, toDocx(paras), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    },
    () => [[I({ pdf: three() }), (o) => { const z = unzipSync((o as Bytes).data), d = strFromU8(z["word/document.xml"]); return d.includes('<w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">Page 1</w:t>') && d.includes("Alpha line one Alpha line two") && d.includes('w:type="page"'); }],
      [I({ pdf: three(), format: "odt" }), (o) => { const z = unzipSync((o as Bytes).data); return strFromU8(z.mimetype) === "application/vnd.oasis.opendocument.text" && strFromU8(z["content.xml"]).includes("<text:p>Bravo text here</text:p>"); }]]),
  T("pdf.compare", "Compare PDFs (text)", "Page-by-page text differences between two PDFs.", [{ name: "a", label: "First PDF", kind: "file", accept: "application/pdf" }, { name: "b", label: "Second PDF", kind: "file", accept: "application/pdf" }],
    async (i) => {
      const text = async (key: string) => (await pagesLines(i, "", key)).map((p) => p.lines.map((l) => l.text)), A = await text("a"), B = await text("b"), pages = [];
      for (let k = 0; k < Math.max(A.length, B.length); k++) {
        const d = diffArrays(A[k] ?? [], B[k] ?? []), removed = d.filter((c) => c.removed).flatMap((c) => c.value), added = d.filter((c) => c.added).flatMap((c) => c.value);
        if (added.length || removed.length) pages.push({ page: k + 1, removed, added });
      }
      return { pagesA: A.length, pagesB: B.length, identical: !pages.length && A.length === B.length, differences: pages };
    },
    () => [[I({ a: three(), b: three() }), { pagesA: 3, pagesB: 3, identical: true, differences: [] }], [I({ a: three(), b: sample("three-b", ["Page 1\nAlpha line one\nAlpha line 2", "Page 2\nBravo text here"]) }), { pagesA: 3, pagesB: 2, identical: false, differences: [{ page: 1, removed: ["Alpha line two"], added: ["Alpha line 2"] }, { page: 3, removed: ["Page 3", "Charlie closing words"], added: [] }] }]]),
  T("pdf.page-to-svg", "PDF Page to SVG", "Vector SVG of one page (paths, images, text in system fonts).", [PDF_IN, { name: "page", kind: "number", value: 1 }],
    async (i) => { const f = bytesIn(i), js = await reader(f.data, String(i.password ?? "")), k = pageList(String(i.page ?? 1), js.numPages)[0]; return file(`${stem(f.name || "page")}-${k + 1}.svg`, await pageSVG(await js.getPage(k + 1)), "image/svg+xml"); },
    () => [[I({ pdf: sample("colorful", ["Color"], { color: true, image: "jpeg" }), page: 1 }), (o) => { const s = html(o); return s.startsWith("<svg") && s.includes('viewBox="0 0 612 792"') && /<path d="M0 0L100 0L100 50L0 50Z" fill="#[0-9a-f]{6}"\/>/.test(s) && s.includes("data:image/png;base64,") && />Color<\/text>/.test(s); }],
      [I({ pdf: three(), page: 2 }), (o) => (o as Bytes).name.endsWith("-2.svg") && html(o).includes(">Bravo text here</text>")],
      [I({ pdf: sample("clip", ["Clipped"], { clip: true }), page: 1 }), (o) => { const s = html(o), id = /<clipPath id="(c\d+)"><path d="M72 72L172 72L172 172L72 172Z" clip-rule="nonzero"\/><\/clipPath><g clip-path="url\(#(c\d+)\)">\s*<path d="M0 0L612 0L612 792L0 792Z" fill="#ff0000"\/>/.exec(s); return !!id && id[1] === id[2] && ["Inside", "Cut"].every((w) => new RegExp(`<g clip-path="url\\(#${id[1]}p\\)"><text [^>]*>${w}</text></g>`).test(s)) && /\n<text [^>]*>Clipped<\/text>/.test(s) && s.includes(`<clipPath id="${id[1]}p"><path transform="matrix(1 0 0 1 0 0)" d="M72 72L172 72L172 172L72 172Z"`); }]]),
  T("pdf-viewer", "PDF Viewer", "Turn a PDF into a single HTML page you can read, zoom and search anywhere (pages as vector SVG).", [PDF_IN, { name: "password", kind: "secret", hint: "only if it's locked" }],
    async (i) => {
      const f = bytesIn(i), js = await reader(f.data, String(i.password ?? "")), t = stem(f.name || "document"), N = js.numPages;
      const pages = await Promise.all(Array.from({ length: N }, async (_, k) => `<figure id="page-${k + 1}">${(await pageSVG(await js.getPage(k + 1))).replace(/ width="[\d.]+pt" height="[\d.]+pt"/, "")}<figcaption>${k + 1} / ${N}</figcaption></figure>`));
      return file(`${t}.html`, `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${xmlEsc(t)}</title><style>body{margin:0;background:#525659;font:14px system-ui}figure{margin:16px auto;max-width:900px;padding:0 8px}svg{width:100%;height:auto;background:#fff;box-shadow:0 2px 8px #0008}figcaption{text-align:center;color:#ddd;margin-top:4px}</style></head><body>\n${pages.join("\n")}\n</body></html>\n`, "text/html");
    },
    () => [[I({ pdf: three() }), (o) => { const s = html(o); return (s.match(/<svg /g) ?? []).length === 3 && s.includes(">Charlie closing words</text>") && s.includes("3 / 3"); }],
      [I({ pdf: sample("img", ["With image"], { image: "png" }) }), (o) => html(o).includes("data:image/png;base64,")]]),

  T("pdf.from-text", "Text to PDF", "Typeset plain text as a PDF: monospaced (keeps alignment) or proportional; wraps long lines; form feeds start pages.",
    [...PASTE_IN("text/plain", "Text file"), { name: "font", kind: "choice", options: ["monospace", "proportional"], value: "monospace" }, { name: "size", kind: "number", value: 10 }, PAPER_IN()],
    async (i) => { const { text, name } = textIn(i); return out(name, await typeset(textBlocks(text, i.font !== "proportional"), { paper: paper(String(i.paper ?? "A4")), size: Number(i.size) || 10, title: stem(name) })); },
    () => [[{ file: doc("x.txt", "Hello world\n  indented line\n\fSecond page"), font: "monospace" }, isPdf((p) => p.pages.length === 2 && p.texts[0].startsWith("Hello world") && p.texts[1] === "Second page")],
      [{ text: "Pasted line\nsecond" }, isPdf((p) => words(p).startsWith("Pasted line"))],
      [{ file: doc("x.txt", "word ".repeat(400)), font: "proportional", paper: "Letter" }, isPdf((p) => p.pages.length >= 1 && words(p).split("\n").length > 10 && box(p.pages[0])[2] === 612)]]),
  T("pdf.from-markdown", "Markdown to PDF", "Render Markdown (headings, emphasis, lists, quotes, code, tables, links) as a PDF.", [...PASTE_IN("text/markdown,text/plain", "Markdown file"), PAPER_IN()],
    async (i) => { const { text, name } = textIn(i); return out(name, await typeset(markdownBlocks(text), { paper: paper(String(i.paper ?? "A4")), title: stem(name) })); },
    () => [[{ file: doc("x.md", "# Title\n\nSome *em* and **strong** text with [a link](https://example.com).\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ncode\n```") }, isPdf((p) => { const t = words(p); return t.startsWith("Title") && t.includes("• one") && t.includes("code") && t.includes("a b") && p.pages[0].node.Annots()?.size() === 2; })],
      [{ text: "# Pasted\n\n- item" }, isPdf((p) => words(p).startsWith("Pasted") && words(p).includes("• item"))],
      [{ file: doc("x.md", "Para one\n\n> quoted\n\n1. first\n2. second\n\n---\n\nEnd") }, isPdf((p) => { const t = words(p); return t.startsWith("Para one") && t.includes("quoted") && t.includes("first") && t.includes("second") && t.endsWith("End"); })]]),
  T("pdf.from-html", "HTML to PDF", "Render an HTML file's text, headings, lists, tables and links as a PDF (no CSS or scripts).", [...PASTE_IN("text/html", "HTML file"), PAPER_IN()],
    async (i) => { const { text, name } = textIn(i), d = parseML(text, true); return out(name, await typeset(htmlBlocks(d), { paper: paper(String(i.paper ?? "A4")), title: textContent(find(d, (e) => e.tag === "title") ?? "").trim() || stem(name) })); },
    () => [[{ file: doc("x.html", "<html><head><title>T</title><style>p{color:red}</style></head><body><h1>Head</h1><p>Para <b>bold</b> &amp; more<p>Next<ul><li>A<li>B</ul><table><tr><th>x</th><th>y</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>") }, isPdf((p) => { const t = words(p); return same(t.split("\n").slice(0, 5), ["Head", "Para bold & more", "Next", "• A", "• B"]) && t.includes("x y") && !t.includes("color"); })],
      [{ text: "<h1>Pasted</h1><p>body</p>" }, isPdf((p) => same(words(p).split("\n").slice(0, 2), ["Pasted", "body"]))],
      [{ file: doc("x.html", "<p>A<br>B</p><pre>  x   y</pre><p><a href=\"https://e.com\">link</a></p>") }, isPdf((p) => { const t = words(p).split("\n"); return same(t.slice(0, 2), ["A", "B"]) && t.some((l) => /^x +y$/.test(l)) && p.pages[0].node.Annots()?.size() === 1; })]]),
  T("pdf.from-images", "Images to PDF", "One page per image, in order: JPEG kept as-is, PNG/GIF/BMP losslessly. Page = image size, or fitted to paper.",
    [{ name: "images", label: "Images", kind: "files", accept: "image/*" }, PAPER_IN("image size", ["image size"]), { name: "margin", kind: "number", value: 0 }],
    async (i) => { const imgs = (Array.isArray(i.images) ? i.images : [i.images]).filter(isBytes) as Bytes[]; if (!imgs.length) throw new UserError("Choose images"); return out(imgs[0].name || "images", await imagesToPdf(imgs.map((b) => b.data), i.paper && i.paper !== "image size" ? { paper: paper(String(i.paper)), margin: Number(i.margin) || 0 } : {})); },
    () => [[{ images: [imageFile("jpeg"), imageFile("png"), imageFile("gif"), imageFile("bmp")] }, isPdf((p) => p.pages.length === 4 && same(box(p.pages[0]), [0, 0, 48, 36]))], [{ images: [imageFile("png")], paper: "A4", margin: 20 }, isPdf((p) => same(box(p.pages[0]), [0, 0, 595.28, 841.89]))]]),
  T("pdf.from-office", "Office to PDF", "Word, Excel, PowerPoint and OpenDocument files to PDF: text, headings, lists, tables and images (not the exact layout).", [{ name: "file", label: "Document", kind: "file", accept: ".docx,.xlsx,.pptx,.odt,.ods,.odp" }, PAPER_IN()],
    async (i) => { const f = bytesIn(i, "file"); return out(f.name, await officeToPdf(f, String(i.paper ?? "A4"))); },
    () => [[{ file: officeFixture("docx") }, isPdf((p) => { const t = words(p); return t.startsWith("Report") && t.includes("Hello bold world") && t.includes("Cell A Cell B"); })],
      [{ file: officeFixture("xlsx") }, isPdf((p) => words(p).includes("Name Qty") && words(p).includes("Apples 3"))], [{ file: officeFixture("pptx") }, isPdf((p) => p.pages.length === 2 && p.titles[1] === "Second slide" && box(p.pages[0])[2] === 720)], [{ file: officeFixture("odt") }, isPdf((p) => words(p).startsWith("Chapter") && words(p).includes("• item"))]]),
  T("pdf.from-ebook", "E-book to PDF", "EPUB, FB2, MOBI (unprotected), XPS or CBZ comics to PDF: text, headings, lists and images.", [{ name: "file", label: "E-book", kind: "file", accept: ".epub,.fb2,.mobi,.azw,.prc,.xps,.oxps,.cbz" }, PAPER_IN()],
    async (i) => { const f = bytesIn(i, "file"); return out(f.name, await ebookToPdf(f, String(i.paper ?? "A4"))); },
    () => [[{ file: ebookFixture("epub") }, isPdf((p) => p.pages.length === 2 && p.titles[0] === "One" && p.texts[1].includes("Second chapter text") && resEntries(p.doc, p.pages[0], "XObject").length === 1)],
      [{ file: ebookFixture("fb2") }, isPdf((p) => words(p).startsWith("Chapter") && words(p).includes("Some text"))], [{ file: ebookFixture("mobi") }, isPdf((p) => words(p).includes("Mobi heading") && words(p).includes("compressed body text"))],
      [{ file: ebookFixture("xps") }, isPdf((p) => words(p) === "XPS words" && Math.round(box(p.pages[0])[2]) === 612)], [{ file: ebookFixture("cbz") }, isPdf((p) => p.pages.length === 2)]]),
];
