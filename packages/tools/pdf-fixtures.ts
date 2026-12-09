// Sample PDFs for the PDF tools' own tests, made with pdf-lib (no binary fixtures). Built lazily, only by tests.
import { concatBytes } from "@noble/ciphers/utils.js";
import { zipSync } from "fflate";
import { encode as pngEncode } from "fast-png";
import { jpegJs } from "./image-jpeg";
import { clip as clipOp, endPath, fill as fillOp, popGraphicsState, pushGraphicsState, rectangle, setFillingRgbColor } from "pdf-lib";
import { cmyk, degrees, PDFDocument, PDFHexString, PDFName, PDFString, rgb, StandardFonts } from "pdf-lib";
import { file, type Bytes, type Inputs } from "./kit";
import { encodeGif } from "./image-gif";
import { encodeBmp } from "./image-formats";

export type DocOpts = { small?: boolean; size?: [number, number]; info?: Record<string, string>; image?: "png" | "jpeg"; attach?: boolean; form?: boolean; blank?: number[]; rotate?: number; note?: boolean; color?: boolean;
  /** Pages whose drawing sits inside a Form XObject; page 1 extras: a clipped fill, a fax (CCITT) image, a file-attachment annotation; header version. */
  inForm?: number[]; clip?: boolean; ccitt?: boolean; fileNote?: boolean; version?: string };
/** RGBA gradient test pixels. */
const gradient = (w: number, h: number) => Uint8Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : i % 4 === 2 ? 128 : (((i % 4 === 0 ? (i >> 2) % w : Math.floor((i >> 2) / w)) * 255) / Math.max(w, h)) | 0));
const png = (w: number, h: number) => pngEncode({ width: w, height: h, data: gradient(w, h), channels: 4 });
export const jpeg = (w: number, h: number) => jpegJs({ width: w, height: h, data: gradient(w, h) }, 85);

/** A PDF whose page i shows `pages[i]` (big title line + body lines). */
export async function makeDoc(pages: string[], o: DocOpts = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), [W, H] = o.size ?? [612, 792];
  const img = o.image === "jpeg" ? await doc.embedJpg(jpeg(64, 48)) : o.image ? await doc.embedPng(png(64, 48)) : undefined;
  for (const [i, t] of pages.entries()) {
    const page = doc.addPage([W, H]), [title, ...body] = t.split("\n");
    if (o.rotate) page.setRotation(degrees(o.rotate));
    if (o.blank?.includes(i)) continue;
    const scratch = o.inForm?.includes(i) ? await PDFDocument.create() : undefined, p = scratch ? scratch.addPage([W, H]) : page, f = scratch ? await scratch.embedFont(StandardFonts.Helvetica) : font;
    if (o.color) p.drawRectangle({ x: 72, y: 72, width: 100, height: 50, color: cmyk(0.2, 0.4, 0.6, 0.1), borderColor: rgb(0, 0, 1) });
    p.drawText(title, { x: 72, y: H - 100, size: 24, font: f });
    body.forEach((l, k) => p.drawText(l, { x: 72, y: H - 140 - k * 16, size: 12, font: f }));
    if (scratch) page.drawPage(await doc.embedPage(p));
    if (img && i === 0) page.drawImage(img, { x: 72, y: 300, width: o.small ? 32 : 128, height: o.small ? 24 : 96 });
    if (o.note && i === 0) page.node.addAnnot(doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Square", Rect: [300, 300, 400, 400], C: [1, 0, 0], AP: { N: doc.context.register(doc.context.stream("1 0 0 RG 2 w 301 301 98 98 re S", { Type: "XObject", Subtype: "Form", BBox: [300, 300, 400, 400] })) } })));
    if (i) continue;
    const ctx = doc.context, raw = (ops: string) => page.node.addContentStream(ctx.register(ctx.stream(ops)));
    if (o.clip) { page.pushOperators(pushGraphicsState(), rectangle(72, 72, 100, 100), clipOp(), endPath(), setFillingRgbColor(1, 0, 0), rectangle(0, 0, 612, 792), fillOp()); page.drawText("Inside", { x: 80, y: 120, size: 12, font }); page.drawText("Cut", { x: 400, y: 120, size: 12, font }); page.pushOperators(popGraphicsState()); }
    if (o.ccitt) { // 8×8 all-white CCITT G4: one V0 code per row, then EOFB
      const im = ctx.register(ctx.stream(Uint8Array.of(0xff, 0x00, 0x10, 0x01), { Type: "XObject", Subtype: "Image", Width: 8, Height: 8, BitsPerComponent: 1, ColorSpace: "DeviceGray", Filter: "CCITTFaxDecode", DecodeParms: { K: -1, Columns: 8, Rows: 8 } }));
      raw(`q 64 0 0 64 300 300 cm /${page.node.newXObject("Fax", im).decodeText()} Do Q`);
    }
    if (o.fileNote) {
      const ef = ctx.register(ctx.stream("pinned data", { Type: "EmbeddedFile", Subtype: "text/plain" }));
      page.node.addAnnot(ctx.register(ctx.obj({ Type: "Annot", Subtype: "FileAttachment", Rect: [500, 700, 520, 720], Name: "PushPin", FS: { Type: "Filespec", F: PDFString.of("pinned.txt"), UF: PDFHexString.fromText("pinned.txt"), Desc: PDFString.of("Pinned file"), EF: { F: ef } } })));
    }
  }
  if (o.form) {
    const f = doc.getForm(), tf = f.createTextField("name"), cb = f.createCheckBox("agree");
    tf.setText("old"); tf.addToPage(doc.getPage(0), { x: 72, y: 200, width: 200, height: 20, font });
    cb.addToPage(doc.getPage(0), { x: 72, y: 170, width: 12, height: 12 });
  }
  if (o.attach) await doc.attach(new TextEncoder().encode("hello notes"), "notes.txt", { mimeType: "text/plain", description: "Meeting notes" });
  if (o.info) {
    doc.setTitle(o.info.Title ?? ""); doc.setAuthor(o.info.Author ?? ""); doc.setProducer(o.info.Producer ?? "");
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(`<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:title>${o.info.Title ?? ""}</dc:title></x:xmpmeta><?xpacket end="w"?>`, { Type: "Metadata", Subtype: "XML" })));
  }
  const out = await doc.save({ useObjectStreams: false });
  if (o.version) out.set(new TextEncoder().encode(`%PDF-${o.version}`));
  return out;
}
const memo = new Map<string, Promise<Bytes>>();
/** Memoized sample file. */
export function sample(key: string, pages: string[], o: DocOpts = {}): Promise<Bytes> {
  const id = JSON.stringify([key, pages, o]);
  let f = memo.get(id);
  if (!f) memo.set(id, (f = makeDoc(pages, o).then((d) => file(`${key}.pdf`, d, "application/pdf"))));
  return f;
}
export const three = () => sample("three", ["Page 1\nAlpha line one\nAlpha line two", "Page 2\nBravo text here", "Page 3\nCharlie closing words"], { info: { Title: "Sample Doc", Author: "Ada", Producer: "Utopia test" } });
export const pages = (n: number) => sample(`p${n}`, Array.from({ length: n }, (_, i) => `Page ${i + 1}`));
/** Test inputs whose values (or arrays of values) may be promises. */
export const I = async (o: Record<string, unknown>): Promise<Inputs> => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, v]) => [k, Array.isArray(v) ? await Promise.all(v) : await v])));

// ---- non-PDF samples for the converters
const enc = new TextEncoder();
const zipOf = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? enc.encode(v) : v])));
/** A 64×48 test image in the given format. */
export function imageFile(kind: "jpeg" | "png" | "gif" | "bmp"): Bytes {
  const img = { w: 64, h: 48, d: new Uint8ClampedArray(gradient(64, 48)) };
  const data = kind === "jpeg" ? jpeg(64, 48) : kind === "png" ? png(64, 48) : kind === "gif" ? encodeGif([{ img, delay: 0 }]) : encodeBmp(img);
  return file(`pic.${kind === "jpeg" ? "jpg" : kind}`, data, `image/${kind}`);
}
const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = (rels: [string, string][]) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map(([id, t]) => `<Relationship Id="${id}" Type="x" Target="${t}"/>`).join("")}</Relationships>`;
export function officeFixture(kind: "docx" | "xlsx" | "pptx" | "odt"): Bytes {
  const files: Record<string, string> =
    kind === "docx" ? {
      "word/document.xml": `<w:document ${W_NS}><w:body><w:p><w:pPr><w:pStyle w:val="H1x"/></w:pPr><w:r><w:t>Report</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Hello </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>bold</w:t></w:r><w:r><w:t xml:space="preserve"> world</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cell B</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`,
      "word/styles.xml": `<w:styles ${W_NS}><w:style w:styleId="H1x"><w:name w:val="heading 1"/></w:style></w:styles>`,
    } : kind === "xlsx" ? {
      "xl/workbook.xml": `<workbook xmlns:r="r"><sheets><sheet name="Fruit" sheetId="1" r:id="rId1"/></sheets></workbook>`, "xl/_rels/workbook.xml.rels": REL([["rId1", "worksheets/sheet1.xml"]]),
      "xl/sharedStrings.xml": `<sst><si><t>Name</t></si><si><t>Qty</t></si><si><t>Apples</t></si></sst>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>3</v></c></row></sheetData></worksheet>`,
    } : kind === "pptx" ? {
      "ppt/presentation.xml": `<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst></p:presentation>`, "ppt/_rels/presentation.xml.rels": REL([["rId2", "slides/slide1.xml"], ["rId3", "slides/slide2.xml"]]),
      ...Object.fromEntries([1, 2].map((n) => [`ppt/slides/slide${n}.xml`, `<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${n === 1 ? "First" : "Second"} slide</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:r><a:t>Point ${n}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`])),
    } : {
      mimetype: "application/vnd.oasis.opendocument.text",
      "content.xml": `<office:document-content xmlns:office="o" xmlns:text="t"><office:body><office:text><text:h text:outline-level="1">Chapter</text:h><text:p>Body<text:s text:c="2"/>text</text:p><text:list><text:list-item><text:p>item</text:p></text:list-item></text:list></office:text></office:body></office:document-content>`,
    };
  return file(`sample.${kind}`, zipOf(files), "application/octet-stream");
}
function palmCompress(s: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === 32 && s[i + 1] >= 0x40 && s[i + 1] < 0x80) out.push(s[++i] ^ 0x80); else if ((c >= 1 && c <= 8) || c >= 0x80) out.push(1, c); else out.push(c); }
  return Uint8Array.from(out);
}
export function ebookFixture(kind: "epub" | "fb2" | "mobi" | "xps" | "cbz"): Bytes {
  if (kind === "epub") return file("book.epub", zipOf({
    mimetype: "application/epub+zip", "META-INF/container.xml": `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
    "OEBPS/content.opf": `<package><metadata><dc:title xmlns:dc="dc">My Book</dc:title></metadata><manifest><item id="c1" href="ch1.xhtml"/><item id="c2" href="text/ch2.xhtml"/><item id="i" href="pic.png"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
    "OEBPS/ch1.xhtml": `<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>One</h1><p>First chapter</p><img src="pic.png" alt="pic"/></body></html>`, "OEBPS/text/ch2.xhtml": `<html><body><p>Second chapter text</p></body></html>`, "OEBPS/pic.png": imageFile("png").data,
  }), "application/epub+zip");
  if (kind === "fb2") return file("book.fb2", `<?xml version="1.0"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Book</book-title></title-info></description><body><section><title><p>Chapter</p></title><p>Some <emphasis>text</emphasis></p></section></body></FictionBook>`, "application/xml");
  if (kind === "xps") return file("doc.xps", zipOf({ "Documents/1/Pages/1.fpage": `<FixedPage Width="816" Height="1056" xmlns="http://schemas.microsoft.com/xps/2005/06"><Canvas RenderTransform="1,0,0,1,0,0"><Glyphs OriginX="96" OriginY="96" FontRenderingEmSize="16" UnicodeString="XPS words" Fill="#FF000000"/></Canvas></FixedPage>` }), "application/vnd.ms-xpsdocument");
  if (kind === "cbz") return file("comic.cbz", zipOf({ "01.png": imageFile("png").data, "02.jpg": imageFile("jpeg").data }), "application/zip");
  const text = palmCompress(enc.encode("<html><body><h1>Mobi heading</h1><p>Some compressed body text</p></body></html>"));
  const backref = Uint8Array.from([0x61, 0x62, 0x63, 0x80, 0x18]); // "abc" + copy(dist 3, len 3)
  const body = concatBytes(text, backref), r0 = new Uint8Array(0xf8), dv = new DataView(r0.buffer);
  dv.setUint16(0, 2); dv.setUint32(4, body.length); dv.setUint16(8, 1); dv.setUint16(10, 4096);
  r0.set(enc.encode("MOBI"), 16); dv.setUint32(20, 0xe8); dv.setUint32(28, 65001);
  const recs = [r0, body], head = new Uint8Array(78 + recs.length * 8 + 2), hv = new DataView(head.buffer);
  head.set(enc.encode("book"), 0); head.set(enc.encode("BOOKMOBI"), 60); hv.setUint16(76, recs.length);
  let off = head.length;
  recs.forEach((r, i) => { hv.setUint32(78 + i * 8, off); off += r.length; });
  return file("book.mobi", concatBytes(head, ...recs), "application/x-mobipocket-ebook");
}
