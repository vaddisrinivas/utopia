// Sample PDFs for the PDF tools' own tests, built with our writer (no binary fixtures). Built lazily, only by tests.
import { file, type Bytes } from "./kit";
import { zipSync } from "fflate";
import { bin, concat, D, deflate, N, pdfStr, PStr, Stream, type Dict, type Obj, type Ref } from "./pdf-core";
import { pdfText } from "./pdf-font";
import { encodeJPEG, encodePNG, rasterXObject, type Raster } from "./pdf-image";
import { Writer } from "./pdf-write";

export type DocOpts = { small?: boolean; size?: [number, number]; info?: Record<string, string>; image?: "png" | "jpeg"; attach?: boolean; form?: boolean; blank?: number[]; rotate?: number; note?: boolean; color?: boolean };
const gradient = (w: number, h: number): Raster => ({ w, h, c: 3, data: Uint8Array.from({ length: w * h * 3 }, (_, i) => ((i % 3 === 0 ? (i / 3) % w : i % 3 === 1 ? Math.floor(i / 3 / w) : 128) * 255) / Math.max(w, h)) });

/** A PDF whose page i shows `pages[i]` (big title line + body lines). */
export function makeDoc(pages: string[], o: DocOpts = {}): Uint8Array {
  const w = new Writer(), pagesRef = w.alloc(), [W, H] = o.size ?? [612, 792], kids: Ref[] = [];
  const helv = w.add(D({ Type: N("Font"), Subtype: N("Type1"), BaseFont: N("Helvetica"), Encoding: N("WinAnsiEncoding") })), res: Dict = D({ Font: D({ F1: helv }) });
  if (o.image) {
    const r = gradient(64, 48), img = o.image === "jpeg" ? new Stream(D({ Type: N("XObject"), Subtype: N("Image"), Width: 64, Height: 48, ColorSpace: N("DeviceRGB"), BitsPerComponent: 8, Filter: N("DCTDecode") }), encodeJPEG(r, 85)) : rasterXObject(r).img;
    res.set("XObject", D({ Im1: w.add(img) }));
  }
  let fieldRefs: Ref[] = [];
  pages.forEach((text, i) => {
    const [title, ...body] = text.split("\n");
    let c = o.blank?.includes(i) ? "" : `BT /F1 24 Tf 72 ${H - 100} Td ${pdfText(title)} Tj ET\n` + body.map((l, k) => `BT /F1 12 Tf 72 ${H - 140 - k * 16} Td ${pdfText(l)} Tj ET`).join("\n");
    if (o.color && !o.blank?.includes(i)) c = `1 0 0 rg 0 0 1 RG 0.2 0.4 0.6 0.1 k 72 72 100 50 re B\n` + c;
    if (o.image && i === 0) c += o.small ? `\nq 32 0 0 24 72 300 cm /Im1 Do Q` : `\nq 128 0 0 96 72 300 cm /Im1 Do Q`;
    const page = D({ Type: N("Page"), Parent: pagesRef, MediaBox: [0, 0, W, H], Resources: res, Contents: w.add(new Stream(D({ Filter: N("FlateDecode") }), deflate(bin(c)))), Rotate: o.rotate });
    const pref = w.add(page);
    kids.push(pref);
    if (o.form && i === 0) {
      const ap = w.add(new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: [0, 0, 200, 20], Resources: D({ Font: D({ F1: helv }) }) }), bin("/Tx BMC BT /F1 12 Tf 2 5 Td (old) Tj ET EMC")));
      const tf = w.add(D({ Type: N("Annot"), Subtype: N("Widget"), FT: N("Tx"), T: pdfStr("name"), V: pdfStr("old"), DA: pdfStr("/Helv 12 Tf 0 g"), Rect: [72, 200, 272, 220], P: pref, F: 4, AP: D({ N: ap }) }));
      const on = w.add(new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: [0, 0, 12, 12] }), bin("0 g 2 2 8 8 re f")));
      const off = w.add(new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: [0, 0, 12, 12] }), bin("")));
      const cb = w.add(D({ Type: N("Annot"), Subtype: N("Widget"), FT: N("Btn"), T: pdfStr("agree"), V: N("Off"), AS: N("Off"), Rect: [72, 170, 84, 182], P: pref, F: 4, AP: D({ N: D({ Yes: on, Off: off }) }) }));
      fieldRefs = [tf, cb];
      page.set("Annots", [tf, cb]);
    }
    if (o.note && i === 0) page.set("Annots", [...((page.get("Annots") as Obj[]) ?? []), w.add(D({ Type: N("Annot"), Subtype: N("Square"), Rect: [300, 300, 400, 400], C: [1, 0, 0], AP: D({ N: w.add(new Stream(D({ Type: N("XObject"), Subtype: N("Form"), BBox: [300, 300, 400, 400] }), bin("1 0 0 RG 2 w 301 301 98 98 re S"))) }) }))]);
  });
  w.set(pagesRef, D({ Type: N("Pages"), Kids: kids, Count: kids.length }));
  const cat = D({ Type: N("Catalog"), Pages: pagesRef });
  if (o.info) cat.set("Metadata", w.add(new Stream(D({ Type: N("Metadata"), Subtype: N("XML") }), bin(`<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:title>${o.info.Title ?? ""}</dc:title></x:xmpmeta><?xpacket end="w"?>`))));
  if (o.attach) {
    const ef = w.add(new Stream(D({ Type: N("EmbeddedFile"), Subtype: N("text/plain"), Params: D({ Size: 11 }) }), bin("hello notes")));
    cat.set("Names", D({ EmbeddedFiles: D({ Names: [pdfStr("notes.txt"), w.add(D({ Type: N("Filespec"), F: pdfStr("notes.txt"), UF: pdfStr("notes.txt"), Desc: pdfStr("Meeting notes"), EF: D({ F: ef }) }))] }) }));
  }
  if (o.form) cat.set("AcroForm", D({ Fields: fieldRefs, DA: pdfStr("/Helv 0 Tf 0 g"), DR: D({ Font: D({ Helv: D({ Type: N("Font"), Subtype: N("Type1"), BaseFont: N("Helvetica"), Encoding: N("WinAnsiEncoding") }) }) }) }));
  const info = o.info ? w.add(D(Object.fromEntries(Object.entries(o.info).map(([k, v]) => [k, pdfStr(v) as Obj])))) : undefined;
  return w.save(w.add(cat), { info, version: "1.7", id: new PStr(new Uint8Array(16).fill(1)).b });
}
const memo = new Map<string, Bytes>();
/** Memoized sample file. */
export function sample(key: string, pages: string[], o: DocOpts = {}): Bytes {
  const id = JSON.stringify([key, pages, o]);
  let f = memo.get(id);
  if (!f) memo.set(id, (f = file(`${key}.pdf`, makeDoc(pages, o), "application/pdf")));
  return f;
}
export const three = () => sample("three", ["Page 1\nAlpha line one\nAlpha line two", "Page 2\nBravo text here", "Page 3\nCharlie closing words"], { info: { Title: "Sample Doc", Author: "Ada", Producer: "Utopia test" } });
export const pages = (n: number) => sample(`p${n}`, Array.from({ length: n }, (_, i) => `Page ${i + 1}`));

// ---- non-PDF samples for the converters
const enc = new TextEncoder();
const zipOf = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? enc.encode(v) : v])));
function gif(r: Raster): Uint8Array {
  const pal: number[] = [], idx: number[] = [];
  for (let i = 0; i < r.w * r.h; i++) { const c = [r.data[i * 3] & 0xe0, r.data[i * 3 + 1] & 0xe0, r.data[i * 3 + 2] & 0xc0]; let k = pal.findIndex((_, j) => j % 3 === 0 && pal[j] === c[0] && pal[j + 1] === c[1] && pal[j + 2] === c[2]); if (k < 0) { k = pal.length; pal.push(...c); } idx.push(k / 3); }
  while (pal.length < 768) pal.push(0);
  const codes: number[] = [];
  idx.forEach((v, i) => { if (i % 250 === 0) codes.push(256); codes.push(v); });
  codes.push(257);
  const bytes: number[] = [];
  let buf = 0, n = 0;
  for (const c of codes) { buf |= c << n; n += 9; while (n >= 8) { bytes.push(buf & 255); buf >>>= 8; n -= 8; } }
  if (n) bytes.push(buf & 255);
  const blocks: number[] = [];
  for (let i = 0; i < bytes.length; i += 255) blocks.push(Math.min(255, bytes.length - i), ...bytes.slice(i, i + 255));
  return Uint8Array.from([...enc.encode("GIF89a"), r.w & 255, r.w >> 8, r.h & 255, r.h >> 8, 0xf7, 0, 0, ...pal, 0x2c, 0, 0, 0, 0, r.w & 255, r.w >> 8, r.h & 255, r.h >> 8, 0, 8, ...blocks, 0, 0x3b]);
}
function bmp(r: Raster): Uint8Array {
  const stride = Math.ceil((r.w * 3) / 4) * 4, size = 54 + stride * r.h, b = new Uint8Array(size), dv = new DataView(b.buffer);
  b.set([0x42, 0x4d]); dv.setUint32(2, size, true); dv.setUint32(10, 54, true); dv.setUint32(14, 40, true); dv.setInt32(18, r.w, true); dv.setInt32(22, r.h, true); dv.setUint16(26, 1, true); dv.setUint16(28, 24, true);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const o = 54 + (r.h - 1 - y) * stride + x * 3, i = (y * r.w + x) * 3; b.set([r.data[i + 2], r.data[i + 1], r.data[i]], o); }
  return b;
}
/** A 64×48 test image in the given format. */
export function imageFile(kind: "jpeg" | "png" | "gif" | "bmp"): Bytes {
  const r = gradient(64, 48);
  const data = kind === "jpeg" ? encodeJPEG(r, 85) : kind === "png" ? encodePNG(r) : kind === "gif" ? gif(r) : bmp(r);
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
  const body = concat([text, backref]), r0 = new Uint8Array(0xf8), dv = new DataView(r0.buffer);
  dv.setUint16(0, 2); dv.setUint32(4, body.length); dv.setUint16(8, 1); dv.setUint16(10, 4096);
  r0.set(enc.encode("MOBI"), 16); dv.setUint32(20, 0xe8); dv.setUint32(28, 65001);
  const recs = [r0, body], head = new Uint8Array(78 + recs.length * 8 + 2), hv = new DataView(head.buffer);
  head.set(enc.encode("book"), 0); head.set(enc.encode("BOOKMOBI"), 60); hv.setUint16(76, recs.length);
  let off = head.length;
  recs.forEach((r, i) => { hv.setUint32(78 + i * 8, off); off += r.length; });
  return file("book.mobi", concat([head, ...recs]), "application/x-mobipocket-ebook");
}
