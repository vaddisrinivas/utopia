// Making PDFs with pdf-lib: a small typesetter (paragraphs, headings, lists, quotes, code, tables, images, links) in the standard
// Helvetica/Courier fonts with word wrapping and pagination, fed from Markdown, HTML and XML; images to pages.
import { UserError } from "@utopia/util/say";
import { isCDATA, isTag, isText, type ParentNode, type Text } from "domhandler";
import { encode as pngEncode } from "fast-png";
import { parseDocument } from "htmlparser2";
import { GifReader } from "omggif";
import { PDFDocument, PDFString, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from "@cantoo/pdf-lib";
import { decodeBmp } from "./image-formats";
import { f2, PAPER } from "./pdf-kit";
import { readMarkdown, type Span } from "./text-business-doc";

export type Run = { t: string; b?: boolean; i?: boolean; code?: boolean; link?: string };
export type Block =
  | { k: "p"; runs: Run[]; indent?: number; bullet?: string; quote?: number; align?: "left" | "center" }
  | { k: "h"; level: number; runs: Run[] }
  | { k: "code"; text: string }
  | { k: "hr" }
  | { k: "break" }
  | { k: "img"; data: Uint8Array; alt?: string }
  | { k: "row"; cells: Run[][]; head?: boolean };
export type PageSize = [number, number];

type F = [StandardFonts, PDFFont?];
const fontsFor = () => [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique, StandardFonts.Courier, StandardFonts.CourierBold].map((f): F => [f]);
/** pdf-lib's standard fonts take WinAnsi text only: anything else becomes "?". */
export const winSafe = (font: PDFFont, s: string) => { const ok = new Set(font.getCharacterSet()); return [...s.replace(/\t/g, "    ")].map((c) => (ok.has(c.codePointAt(0)!) ? c : c < " " ? " " : "?")).join(""); };
/** Embed a JPEG/PNG as is; GIF and BMP go through PNG. */
export async function embedImage(doc: PDFDocument, b: Uint8Array): Promise<PDFImage> {
  if (b[0] === 0xff && b[1] === 0xd8) return doc.embedJpg(b);
  if (b[0] === 0x89 && b[1] === 0x50) return doc.embedPng(b);
  const rgba = (w: number, h: number, d: Uint8Array | Uint8ClampedArray) => doc.embedPng(pngEncode({ width: w, height: h, data: Uint8Array.from(d), channels: 4 }));
  if (b[0] === 0x47 && b[1] === 0x49) { const g = new GifReader(b), px = new Uint8Array(g.width * g.height * 4); g.decodeAndBlitFrameRGBA(0, px); return rgba(g.width, g.height, px); }
  if (b[0] === 0x42 && b[1] === 0x4d) { const im = decodeBmp(b); return rgba(im.w, im.h, im.d); }
  throw new UserError("Unsupported image (use JPEG, PNG, GIF or BMP)");
}

export type LayoutOpts = { paper?: PageSize; margin?: number; size?: number; title?: string; author?: string; mono?: boolean };
/** Typeset blocks into a PDF. */
export async function typeset(blocks: Block[], o: LayoutOpts = {}): Promise<Uint8Array> {
  const [W, H] = o.paper ?? PAPER.A4, M = o.margin ?? 56, base = o.size ?? 11, avail = W - 2 * M, doc = await PDFDocument.create(), FONTS = fontsFor();
  for (const f of FONTS) f[1] = await doc.embedFont(f[0]);
  const fontFor = (r: Run) => FONTS[r.code ? (r.b ? 5 : 4) : (r.b ? 1 : 0) + (r.i ? 2 : 0)][1]!, width = (s: string, f: PDFFont, size: number) => f.widthOfTextAtSize(winSafe(f, s), size);
  const imgs = await Promise.all(blocks.map((b) => (b.k === "img" ? embedImage(doc, b.data).catch(() => undefined) : undefined)));
  let page: PDFPage | undefined, y = H - M;
  const room = (h: number) => { if (!page || y - h < M) { page = doc.addPage([W, H]); y = H - M; } return page; };
  const gray = (g: number) => rgb(g, g, g);
  const text = (s: string, font: PDFFont, size: number, x: number, yy: number, color = gray(0)) => page!.drawText(winSafe(font, s), { x, y: yy, size, font, color });
  type Item = { t: string; run: Run; w: number; font: PDFFont; size: number };
  /** Greedy line breaking of runs into lines no wider than width. */
  const wrap = (runs: Run[], size: number, avw: number): Item[][] => {
    const lines: Item[][] = [[]];
    let x = 0;
    const push = (it: Item) => { lines[lines.length - 1].push(it); x += it.w; };
    for (const run of runs)
      for (const part of run.t.split(/(\n|[ \t]+)/)) {
        if (!part) continue;
        if (part === "\n") { lines.push([]); x = 0; continue; }
        const font = fontFor(run), sz = run.code ? size * 0.92 : size;
        if (/^[ \t]+$/.test(part)) { if (x > 0) push({ t: " ", run, w: width(" ", font, sz), font, size: sz }); continue; }
        let word = part, ww = width(word, font, sz);
        if (x + ww > avw && x > 0) { const l = lines[lines.length - 1]; while (l.length && l[l.length - 1].t === " ") x -= l.pop()!.w; lines.push([]); x = 0; }
        while (ww > avw && word.length > 1) {
          let n = word.length - 1;
          while (n > 1 && width(word.slice(0, n), font, sz) > avw - x) n--;
          push({ t: word.slice(0, n), run, w: width(word.slice(0, n), font, sz), font, size: sz });
          lines.push([]); x = 0;
          word = word.slice(n); ww = width(word, font, sz);
        }
        push({ t: word, run, w: ww, font, size: sz });
      }
    return lines.map((l) => { while (l.length && l[l.length - 1].t === " ") l.pop(); return l; });
  };
  const drawLine = (items: Item[], x: number, yy: number, align?: string, w = avail) => {
    let cx = align === "center" ? x + (w - items.reduce((a, it) => a + it.w, 0)) / 2 : x;
    for (const it of items) {
      if (it.t !== " ") {
        const link = it.run.link, blue = rgb(0, 0, 0.8);
        text(it.t, it.font, it.size, cx, yy, link ? blue : undefined);
        if (link) {
          page!.node.addAnnot(doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [f2(cx), f2(yy - 2), f2(cx + it.w), f2(yy + it.size)], Border: [0, 0, 0], A: { S: "URI", URI: PDFString.of(link) } })));
          page!.drawLine({ start: { x: cx, y: yy - 1.5 }, end: { x: cx + it.w, y: yy - 1.5 }, thickness: 0.5, color: blue });
        }
      }
      cx += it.w;
    }
  };
  const para = (runs: Run[], size: number, indent: number, opts: { bullet?: string; quote?: number; align?: string; before?: number; after?: number } = {}) => {
    const lh = size * 1.4;
    if (opts.before && page && y < H - M) y -= opts.before;
    wrap(runs, size, avail - indent).forEach((l, i) => {
      room(lh);
      y -= lh;
      const by = y + size * 0.3;
      if (i === 0 && opts.bullet) text(opts.bullet, FONTS[0][1]!, size, M + indent - width(opts.bullet + " ", FONTS[0][1]!, size), by);
      if (opts.quote) page!.drawRectangle({ x: M + indent - 10, y, width: 2.5, height: lh, color: gray(0.75) });
      drawLine(l, M + indent, by, opts.align, avail - indent);
    });
    y -= opts.after ?? size * 0.5;
  };
  const SIZES = [0, 2, 1.6, 1.35, 1.18, 1.05, 1];
  blocks.forEach((b, bi) => {
    if (b.k === "p") para(b.quote ? b.runs.map((r) => ({ ...r, i: true })) : b.runs, base, (b.indent ?? 0) * 18 + (b.quote ?? 0) * 18, { bullet: b.bullet, quote: b.quote, align: b.align, after: b.bullet ? base * 0.2 : base * 0.6 });
    else if (b.k === "h") { const s = base * SIZES[Math.min(6, Math.max(1, b.level))]; room(s * 4); para(b.runs.map((r) => ({ ...r, b: true })), s, 0, { before: s * 0.6, after: s * 0.35 }); }
    else if (b.k === "code") {
      const s = base * 0.85, lh = s * 1.3, per = Math.max(8, Math.floor((avail - 12) / (s * 0.6)));
      y -= s * 0.3;
      for (const r of b.text.replace(/\t/g, "    ").split("\n").flatMap((l) => (l.length ? l.match(new RegExp(`.{1,${per}}`, "g"))! : [""]))) { room(lh); y -= lh; page!.drawRectangle({ x: M, y: y - 1, width: avail, height: lh, color: gray(0.94) }); text(r, FONTS[4][1]!, s, M + 6, y + s * 0.3); }
      y -= base * 0.8;
    } else if (b.k === "hr") { room(base); y -= base * 0.6; page!.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: gray(0.6) }); y -= base * 0.6; }
    else if (b.k === "break") page = undefined;
    else if (b.k === "img") {
      const img = imgs[bi];
      if (!img) return para([{ t: `[image${b.alt ? `: ${b.alt}` : ""}]`, i: true }], base, 0);
      const s = Math.min(1, avail / (img.width * 0.75), (H - 2 * M) / (img.height * 0.75)), iw = img.width * 0.75 * s, ih = img.height * 0.75 * s;
      room(ih + 6);
      y -= ih;
      page!.drawImage(img, { x: M + (avail - iw) / 2, y, width: iw, height: ih });
      y -= base * 0.8;
    } else if (b.k === "row") {
      const n = Math.max(1, b.cells.length), cw = avail / n, s = n > 6 ? base * 0.75 : base * 0.9, lh = s * 1.3;
      const cells = b.cells.map((c) => wrap(b.head ? c.map((r) => ({ ...r, b: true })) : c, s, cw - 8)), rh = Math.max(1, ...cells.map((c) => c.length)) * lh + 6;
      room(rh);
      cells.forEach((ls, i) => {
        const x = M + i * cw;
        page!.drawRectangle({ x, y: y - rh, width: cw, height: rh, color: b.head ? gray(0.92) : undefined, borderColor: gray(0.6), borderWidth: 0.5 });
        ls.forEach((l, k) => drawLine(l, x + 4, y - 3 - (k + 1) * lh + s * 0.3, undefined, cw - 8));
      });
      y -= rh;
    }
  });
  if (!doc.getPageCount()) doc.addPage([W, H]);
  if (o.title) doc.setTitle(o.title);
  if (o.author) doc.setAuthor(o.author);
  doc.setProducer("Utopia");
  return doc.save({ useObjectStreams: false });
}

/** Plain text, monospaced (Courier) or proportional, wrapped; form feeds start new pages. */
export function textBlocks(s: string, mono = true): Block[] {
  const out: Block[] = [];
  s.replace(/\r\n?/g, "\n").split("\f").forEach((pg, i) => {
    if (i) out.push({ k: "break" });
    if (mono) out.push({ k: "p", runs: [{ t: pg.replace(/\t/g, "    ").replace(/^ +| {2,}/gm, (m) => "\u00a0".repeat(m.length)), code: true }] });
    else for (const para of pg.split(/\n{2,}/)) out.push({ k: "p", runs: [{ t: para }] });
  });
  return out;
}

// ---- Markdown, via the document reader's blocks
const runs = (c: Span[]): Run[] => c.map((s) => (s.img !== undefined ? { t: s.t ? `[${s.t}]` : "[image]", i: true } : { t: s.t, ...(s.b && { b: true }), ...(s.i && { i: true }), ...(s.code && { code: true }), ...(s.href && { link: s.href }) }));
export function markdownBlocks(src: string): Block[] {
  const n: number[] = [], ord: boolean[] = []; // list counters and kinds per depth
  return readMarkdown(src, " ").flatMap((b): Block[] => {
    if (b.k !== "li") n.length = ord.length = 0;
    switch (b.k) {
      case "h": return [{ k: "h", level: b.level, runs: runs(b.c) }];
      case "p": case "quote": return [{ k: "p", runs: runs(b.c), ...(b.k === "quote" && { quote: 1 }) }];
      case "li": n.length = b.depth + 1; n[b.depth] = ord[b.depth] === b.ord ? (n[b.depth] ?? 0) + 1 : 1; ord[b.depth] = b.ord; return [{ k: "p", runs: runs(b.c), indent: b.depth + 1, bullet: b.ord ? `${n[b.depth]}.` : b.depth % 2 ? "–" : "•" }];
      case "code": return [{ k: "code", text: b.text }];
      case "table": return [...b.rows.map((r, k): Block => ({ k: "row", cells: r.map(runs), head: k === 0 })), { k: "p", runs: [] }];
      default: return [b];
    }
  });
}

// ---- HTML / XML via htmlparser2, as a plain tree
export type El = { tag: string; attrs: Record<string, string>; kids: (El | string)[] };
export const local = (tag: string) => tag.slice(tag.indexOf(":") + 1);
const toEl = (n: ParentNode & { name?: string; attribs?: Record<string, string> }): El => ({
  tag: n.name ?? "#root", attrs: n.attribs ?? {},
  kids: n.children.flatMap((c): (El | string)[] => (isTag(c) ? [toEl(c)] : isText(c) ? [c.data] : isCDATA(c) ? [c.children.map((t) => (t as Text).data).join("")] : [])),
});
/** Parse HTML or XML into a tree (unclosed tags are closed, entities decoded). */
export const parseML = (src: string, html = false): El => toEl(parseDocument(src, { xmlMode: !html, recognizeCDATA: true }));
export const textContent = (e: El | string): string => (typeof e === "string" ? e : e.kids.map(textContent).join(""));
export const find = (e: El, pred: (x: El) => boolean): El | undefined => { for (const k of e.kids) if (typeof k !== "string") { if (pred(k)) return k; const f = find(k, pred); if (f) return f; } return undefined; };
export const findAll = (e: El, pred: (x: El) => boolean, out: El[] = []): El[] => { for (const k of e.kids) if (typeof k !== "string") { if (pred(k)) out.push(k); findAll(k, pred, out); } return out; };

/** HTML (or XHTML/FB2 mapped to HTML tags) → blocks. `image(src)` may supply image bytes. */
export function htmlBlocks(root: El, image?: (src: string) => Uint8Array | undefined, map: Record<string, string> = {}): Block[] {
  const out: Block[] = [];
  let cur: Run[] | null = null, curInfo: { indent?: number; bullet?: string; quote?: number; align?: "left" | "center" } = {};
  const flush = () => { if (cur && cur.some((r) => r.t.trim())) out.push({ k: "p", runs: trimRuns(cur), ...curInfo }); cur = null; curInfo = {}; };
  const lists: { ordered: boolean; n: number }[] = [];
  let quote = 0, pre = 0;
  const walk = (n: El | string, st: Omit<Run, "t">) => {
    if (typeof n === "string") { const t = pre ? n : n.replace(/\s+/g, " "); if (!t) return; if (!cur) { if (!t.trim()) return; cur = []; curInfo = quote ? { quote } : {}; } cur.push({ t, ...st }); return; }
    const tag = map[local(n.tag)] ?? local(n.tag).toLowerCase();
    const kids = (s = st) => n.kids.forEach((k) => walk(k, s));
    switch (tag) {
      case "script": case "style": case "head": case "noscript": case "template": case "binary": return;
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": { flush(); cur = []; kids(); const runs = trimRuns(cur ?? []); cur = null; if (runs.length) out.push({ k: "h", level: +tag[1], runs }); return; }
      case "br": if (cur) cur.push({ t: "\n" }); return;
      case "hr": flush(); out.push({ k: "hr" }); return;
      case "pagebreak": flush(); out.push({ k: "break" }); return;
      case "pre": flush(); out.push({ k: "code", text: textContent(n).replace(/^\n/, "").replace(/\s+$/, "") }); return;
      case "blockquote": flush(); quote++; kids(); flush(); quote--; return;
      case "ul": case "ol": flush(); lists.push({ ordered: tag === "ol", n: +(n.attrs.start ?? 1) }); kids(); flush(); lists.pop(); return;
      case "li": { flush(); const l = lists[lists.length - 1]; cur = []; curInfo = { indent: Math.max(1, lists.length), bullet: l?.ordered ? `${l.n++}.` : "•", quote: quote || undefined }; kids(); flush(); return; }
      case "table": flush(); for (const tr of findAll(n, (e) => local(e.tag).toLowerCase() === "tr")) { const cells = tr.kids.filter((k): k is El => typeof k !== "string" && /^t[dh]$/i.test(local(k.tag))); if (cells.length) out.push({ k: "row", cells: cells.map((c) => [{ t: textContent(c).replace(/\s+/g, " ").trim() }]), head: cells.every((c) => /^th$/i.test(local(c.tag))) }); } out.push({ k: "p", runs: [] }); return;
      case "img": { const data = n.attrs.src ? image?.(n.attrs.src) : undefined; if (data) { flush(); out.push({ k: "img", data, alt: n.attrs.alt }); } else if (n.attrs.alt) walk(`[${n.attrs.alt}]`, { ...st, i: true }); return; }
      case "b": case "strong": case "th": return kids({ ...st, b: true });
      case "i": case "em": case "cite": case "var": case "dfn": return kids({ ...st, i: true });
      case "code": case "kbd": case "samp": case "tt": return kids({ ...st, code: true });
      case "a": return kids(n.attrs.href && /^(https?|mailto):/.test(n.attrs.href) ? { ...st, link: n.attrs.href } : st);  // error-ok: a regex test or fixed label, not an error message
      case "center": flush(); kids(); if (cur) curInfo.align = "center"; flush(); return;
      case "p": case "div": case "section": case "article": case "header": case "footer": case "main": case "nav": case "aside": case "figure": case "figcaption": case "dd": case "dt": case "address": case "body": case "html": case "tr": case "caption": case "summary": case "details":
        flush(); kids(); flush(); return;
      default: kids();
    }
  };
  walk(root, {});
  flush();
  return out;
}
function trimRuns(r: Run[]): Run[] {
  const runs = r.map((x) => ({ ...x }));
  while (runs.length && !runs[0].t.trim()) runs.shift();
  while (runs.length && !runs[runs.length - 1].t.trim()) runs.pop();
  if (runs.length) { runs[0].t = runs[0].t.replace(/^\s+/, ""); runs[runs.length - 1].t = runs[runs.length - 1].t.replace(/\s+$/, ""); }
  return runs;
}

/** One page per image (page = image size at 96 dpi, or fitted onto paper). */
export async function imagesToPdf(images: Uint8Array[], o: { paper?: PageSize; margin?: number } = {}): Promise<Uint8Array> {
  if (!images.length) throw new UserError("Add at least one image");
  const doc = await PDFDocument.create();
  for (const bytes of images) {
    const img = await embedImage(doc, bytes), iw = img.width * 0.75, ih = img.height * 0.75, [W, H] = o.paper ?? [iw, ih], m = o.paper ? o.margin ?? 0 : 0;
    const s = Math.min((W - 2 * m) / iw, (H - 2 * m) / ih), dw = iw * s, dh = ih * s;
    doc.addPage([f2(W), f2(H)]).drawImage(img, { x: (W - dw) / 2, y: (H - dh) / 2, width: dw, height: dh });
  }
  doc.setProducer("Utopia");
  return doc.save({ useObjectStreams: false });
}
