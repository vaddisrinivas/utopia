// Making PDFs: a small typesetter (paragraphs, headings, lists, quotes, code, tables, images, links) in the standard
// Helvetica/Courier fonts with word wrapping and pagination, plus Markdown and tolerant HTML/XML parsers feeding it.
import { D, deflate, N, pdfDate, pdfStr, bin, Stream, type Dict, type Obj, type Ref } from "./pdf-core";
import { pdfText, textWidth, type StdFont } from "./pdf-font";
import { imageXObject } from "./pdf-image";
import { Writer } from "./pdf-write";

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
export const PAPER: Record<string, PageSize> = { A4: [595.28, 841.89], Letter: [612, 792], Legal: [612, 1008], A3: [841.89, 1190.55], A5: [419.53, 595.28], Tabloid: [792, 1224] };
export const paper = (name: string | undefined, landscape = false): PageSize => { const p = PAPER[name ?? "A4"] ?? PAPER.A4; return landscape ? [p[1], p[0]] : p; };

const FONTS: [string, StdFont][] = [["F1", "Helvetica"], ["F2", "Helvetica-Bold"], ["F3", "Helvetica-Oblique"], ["F4", "Helvetica-BoldOblique"], ["F5", "Courier"], ["F6", "Courier-Bold"]];
const fontFor = (r: Run): [string, StdFont] => FONTS[r.code ? (r.b ? 5 : 4) : (r.b ? 1 : 0) + (r.i ? 2 : 0)];
export const stdFontRes = () => D(Object.fromEntries(FONTS.map(([k, f]) => [k, D({ Type: N("Font"), Subtype: N("Type1"), BaseFont: N(f), Encoding: N("WinAnsiEncoding") })])));
const f2 = (n: number) => +n.toFixed(2);

export type LayoutOpts = { paper?: PageSize; margin?: number; size?: number; title?: string; author?: string; mono?: boolean };
/** Typeset blocks into a PDF. */
export function typeset(blocks: Block[], o: LayoutOpts = {}): Uint8Array {
  const [W, H] = o.paper ?? PAPER.A4, M = o.margin ?? 56, base = o.size ?? 11, avail = W - 2 * M;
  const w = new Writer(), pagesRef = w.alloc(), kids: Ref[] = [], xobj: Dict = new Map(), res = D({ Font: stdFontRes(), XObject: xobj });
  let out: string[] = [], annots: Obj[] = [], y = H - M, started = false;
  const flush = () => {
    if (!started) return;
    const page = D({ Type: N("Page"), Parent: pagesRef, MediaBox: [0, 0, f2(W), f2(H)], Resources: res, Contents: w.add(new Stream(D({ Filter: N("FlateDecode") }), deflate(bin(out.join("\n"))))), Annots: annots.length ? annots : undefined });
    kids.push(w.add(page));
    out = []; annots = []; y = H - M; started = false;
  };
  const room = (h: number) => { if (started && y - h < M) flush(); started = true; };
  const text = (s: string, font: [string, StdFont], size: number, x: number, yy: number, color?: string) => out.push(`BT ${color ?? "0 g"} /${font[0]} ${f2(size)} Tf ${f2(x)} ${f2(yy)} Td ${pdfText(s)} Tj ET`);

  type Item = { t: string; run: Run; w: number; font: [string, StdFont]; size: number };
  /** Greedy line breaking of runs into lines no wider than width. */
  const wrap = (runs: Run[], size: number, width: number): Item[][] => {
    const lines: Item[][] = [[]];
    let x = 0;
    const push = (it: Item) => { lines[lines.length - 1].push(it); x += it.w; };
    for (const run of runs)
      for (const part of run.t.split(/(\n|[ \t]+)/)) {
        if (!part) continue;
        if (part === "\n") { lines.push([]); x = 0; continue; }
        const font = fontFor(run), sz = run.code ? size * 0.92 : size;
        if (/^[ \t]+$/.test(part)) { if (x > 0) push({ t: " ", run, w: textWidth(" ", font[1], sz), font, size: sz }); continue; }
        let word = part, ww = textWidth(word, font[1], sz);
        if (x + ww > width && x > 0) { const l = lines[lines.length - 1]; while (l.length && l[l.length - 1].t === " ") x -= l.pop()!.w; lines.push([]); x = 0; }
        while (ww > width && word.length > 1) {
          let n = word.length - 1;
          while (n > 1 && textWidth(word.slice(0, n), font[1], sz) > width - x) n--;
          push({ t: word.slice(0, n), run, w: textWidth(word.slice(0, n), font[1], sz), font, size: sz });
          lines.push([]); x = 0;
          word = word.slice(n); ww = textWidth(word, font[1], sz);
        }
        push({ t: word, run, w: ww, font, size: sz });
      }
    return lines.map((l) => { while (l.length && l[l.length - 1].t === " ") l.pop(); return l; });
  };
  const drawLine = (items: Item[], x: number, yy: number, align?: string, width = avail) => {
    const total = items.reduce((a, it) => a + it.w, 0);
    let cx = align === "center" ? x + (width - total) / 2 : x;
    for (const it of items) {
      if (it.t !== " ") {
        text(it.t, it.font, it.size, cx, yy, it.run.link ? "0 0 0.8 rg" : undefined);
        if (it.run.link) { annots.push(D({ Type: N("Annot"), Subtype: N("Link"), Rect: [f2(cx), f2(yy - 2), f2(cx + it.w), f2(yy + it.size)], Border: [0, 0, 0], A: D({ S: N("URI"), URI: pdfStr(it.run.link) }) })); out.push(`0 0 0.8 RG 0.5 w ${f2(cx)} ${f2(yy - 1.5)} m ${f2(cx + it.w)} ${f2(yy - 1.5)} l S`); }
      }
      cx += it.w;
    }
  };
  const para = (runs: Run[], size: number, indent: number, opts: { bullet?: string; quote?: number; align?: string; before?: number; after?: number } = {}) => {
    const lh = size * 1.4, lines = wrap(runs, size, avail - indent);
    if (opts.before && y < H - M) y -= opts.before;
    lines.forEach((l, i) => {
      room(lh);
      y -= lh;
      const by = y + size * 0.3;
      if (i === 0 && opts.bullet) text(opts.bullet, FONTS[0], size, M + indent - textWidth(opts.bullet + " ", "Helvetica", size), by);
      if (opts.quote) out.push(`0.75 g ${f2(M + indent - 10)} ${f2(y)} 2.5 ${f2(lh)} re f`);
      drawLine(l, M + indent, by, opts.align, avail - indent);
    });
    y -= opts.after ?? size * 0.5;
  };
  const SIZES = [0, 2, 1.6, 1.35, 1.18, 1.05, 1];
  for (const b of blocks) {
    if (b.k === "p") para(b.quote ? b.runs.map((r) => ({ ...r, i: true })) : b.runs, base, (b.indent ?? 0) * 18 + (b.quote ?? 0) * 18, { bullet: b.bullet, quote: b.quote, align: b.align, after: b.bullet ? base * 0.2 : base * 0.6 });
    else if (b.k === "h") { const s = base * SIZES[Math.min(6, Math.max(1, b.level))]; room(s * 4); para(b.runs.map((r) => ({ ...r, b: true })), s, 0, { before: s * 0.6, after: s * 0.35 }); }
    else if (b.k === "code") {
      const s = base * 0.85, lh = s * 1.3, cw = s * 0.6, per = Math.max(8, Math.floor((avail - 12) / cw));
      const rows = b.text.replace(/\t/g, "    ").split("\n").flatMap((l) => (l.length ? l.match(new RegExp(`.{1,${per}}`, "g"))! : [""]));
      y -= s * 0.3;
      for (const r of rows) { room(lh); y -= lh; out.push(`0.94 g ${f2(M)} ${f2(y - 1)} ${f2(avail)} ${f2(lh)} re f`); text(r, FONTS[4], s, M + 6, y + s * 0.3); }
      y -= base * 0.8;
    } else if (b.k === "hr") { room(base); y -= base * 0.6; out.push(`0.6 G 0.75 w ${f2(M)} ${f2(y)} m ${f2(W - M)} ${f2(y)} l S`); y -= base * 0.6; }
    else if (b.k === "break") { if (started) flush(); }
    else if (b.k === "img") {
      let img;
      try { img = imageXObject(b.data); } catch { para([{ t: `[image${b.alt ? `: ${b.alt}` : ""}]`, i: true }], base, 0); continue; }
      const name = `Im${xobj.size + 1}`;
      if (img.smask) img.img.dict.set("SMask", w.add(img.smask));
      xobj.set(name, w.add(img.img));
      const s = Math.min(1, avail / (img.w * 0.75), (H - 2 * M) / (img.h * 0.75)), iw = img.w * 0.75 * s, ih = img.h * 0.75 * s;
      room(ih + 6);
      y -= ih;
      out.push(`q ${f2(iw)} 0 0 ${f2(ih)} ${f2(M + (avail - iw) / 2)} ${f2(y)} cm /${name} Do Q`);
      y -= base * 0.8;
    } else if (b.k === "row") {
      const n = Math.max(1, b.cells.length), cw = avail / n, s = n > 6 ? base * 0.75 : base * 0.9, lh = s * 1.3;
      const cells = b.cells.map((c) => wrap(b.head ? c.map((r) => ({ ...r, b: true })) : c, s, cw - 8)), rh = Math.max(1, ...cells.map((c) => c.length)) * lh + 6;
      room(rh);
      cells.forEach((lines, i) => {
        const x = M + i * cw;
        if (b.head) out.push(`0.92 g ${f2(x)} ${f2(y - rh)} ${f2(cw)} ${f2(rh)} re f`);
        out.push(`0.6 G 0.5 w ${f2(x)} ${f2(y - rh)} ${f2(cw)} ${f2(rh)} re S`);
        lines.forEach((l, k) => drawLine(l, x + 4, y - 3 - (k + 1) * lh + s * 0.3, undefined, cw - 8));
      });
      y -= rh;
    }
  }
  if (started || !kids.length) { started = true; flush(); }
  w.set(pagesRef, D({ Type: N("Pages"), Kids: kids, Count: kids.length }));
  const info = D({ Title: o.title ? pdfStr(o.title) : undefined, Author: o.author ? pdfStr(o.author) : undefined, Producer: pdfStr("Utopia"), CreationDate: pdfStr(pdfDate()) });
  return w.save(w.add(D({ Type: N("Catalog"), Pages: pagesRef })), { info: w.add(info), version: "1.4" });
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

// ---- Markdown
function inline(s: string): Run[] {
  const out: Run[] = [];
  const re = /(`+)([\s\S]*?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*([^*\s][\s\S]*?)\*|(?<![\w])_([^_\s][\s\S]*?)_(?![\w])|!\[([^\]]*)\]\(([^)]*)\)|\[([^\]]+)\]\(([^)\s]*)[^)]*\)|<(https?:[^>\s]+)>|~~([\s\S]+?)~~/g;
  let last = 0;
  const plain = (t: string) => t && out.push({ t: t.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1") });
  for (let m; (m = re.exec(s)); ) {
    plain(s.slice(last, m.index));
    last = re.lastIndex;
    if (m[1]) out.push({ t: m[2], code: true });
    else if (m[3] || m[4]) out.push(...inline(m[3] ?? m[4]).map((r) => ({ ...r, b: true })));
    else if (m[5] || m[6]) out.push(...inline(m[5] ?? m[6]).map((r) => ({ ...r, i: true })));
    else if (m[8] !== undefined) out.push({ t: m[7] ? `[${m[7]}]` : "[image]", i: true });
    else if (m[9]) out.push(...inline(m[9]).map((r) => ({ ...r, link: m![10] })));
    else if (m[11]) out.push({ t: m[11], link: m[11] });
    else if (m[12]) out.push(...inline(m[12]));
  }
  plain(s.slice(last));
  return out;
}
export function markdownBlocks(src: string): Block[] {
  const L = src.replace(/\r\n?/g, "\n").split("\n"), out: Block[] = [];
  let para: string[] = [];
  const end = () => { if (para.length) out.push({ k: "p", runs: inline(para.join(" ").replace(/ {2,}\n/g, "\n")) }); para = []; };
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    let m;
    if ((m = /^\s*(```|~~~)/.exec(l))) { end(); const body: string[] = []; for (i++; i < L.length && !L[i].trim().startsWith(m[1]); i++) body.push(L[i]); out.push({ k: "code", text: body.join("\n") }); continue; }
    if (!l.trim()) { end(); continue; }
    if ((m = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l))) { end(); out.push({ k: "h", level: m[1].length, runs: inline(m[2]) }); continue; }
    if (para.length && /^ {0,3}(=+|-+)\s*$/.test(l)) { const t = para.join(" "); para = []; out.push({ k: "h", level: l.trim()[0] === "=" ? 1 : 2, runs: inline(t) }); continue; }
    if (/^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { end(); out.push({ k: "hr" }); continue; }
    if (/^( {4}|\t)/.test(l) && !para.length) { const body: string[] = []; for (; i < L.length && (/^( {4}|\t)/.test(L[i]) || !L[i].trim()); i++) body.push(L[i].replace(/^( {4}|\t)/, "")); i--; out.push({ k: "code", text: body.join("\n").replace(/\n+$/, "") }); continue; }
    if ((m = /^\s*>\s?(.*)$/.exec(l))) { end(); const q: string[] = [m[1]]; while (i + 1 < L.length && /^\s*>/.test(L[i + 1])) q.push(L[++i].replace(/^\s*>\s?/, "")); markdownBlocks(q.join("\n")).forEach((b) => out.push(b.k === "p" ? { ...b, quote: (b.quote ?? 0) + 1 } : b)); continue; }
    if ((m = /^(\s*)([-*+]|\d{1,9}[.)])\s+(\[[ xX]\]\s+)?(.*)$/.exec(l))) {
      end();
      const depth = Math.floor(m[1].replace(/\t/g, "    ").length / 2), num = /\d/.test(m[2]), task = m[3] ? (/x/i.test(m[3]) ? "☑" : "☐") : "";
      const body = [m[4]];
      while (i + 1 < L.length && L[i + 1].trim() && !/^(\s*)([-*+]|\d{1,9}[.)])\s+/.test(L[i + 1]) && /^\s{2,}/.test(L[i + 1])) body.push(L[++i].trim());
      out.push({ k: "p", runs: inline((task ? (task === "☑" ? "[x] " : "[ ] ") : "") + body.join(" ")), indent: depth + 1, bullet: num ? m[2].replace(")", ".") : depth % 2 ? "–" : "•" });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      end();
      const rows: string[][] = [];
      for (; i < L.length && /^\s*\|.*\|\s*$/.test(L[i]); i++) if (!/^\s*\|[\s:|-]+\|\s*$/.test(L[i])) rows.push(L[i].trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()));
      i--;
      rows.forEach((r, k) => out.push({ k: "row", cells: r.map(inline), head: k === 0 }));
      out.push({ k: "p", runs: [] });
      continue;
    }
    para.push(l.replace(/\s+$/, (sp) => (sp.length >= 2 ? "\n" : "")));
  }
  end();
  return out;
}

// ---- tolerant HTML / XML
export type El = { tag: string; attrs: Record<string, string>; kids: (El | string)[] };
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", deg: "°", euro: "€", pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶", times: "×", divide: "÷", laquo: "«", raquo: "»", shy: "", ensp: " ", emsp: " ", thinsp: " ", larr: "←", rarr: "→", uarr: "↑", darr: "↓", hearts: "♥", check: "✓", frac12: "½", frac14: "¼", frac34: "¾", eacute: "é", egrave: "è", agrave: "à", aacute: "á", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", szlig: "ß", ntilde: "ñ", iacute: "í", oacute: "ó", uacute: "ú" };
export const unent = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);?/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? ENT[e.toLowerCase()] ?? m));
const VOID = new Set(["br", "hr", "img", "meta", "link", "input", "col", "area", "base", "wbr", "source", "embed", "param", "track"]);
const BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table", "pre", "blockquote", "hr", "section", "article", "header", "footer", "dl", "figure"]);
export const local = (tag: string) => tag.slice(tag.indexOf(":") + 1);
/** Parse HTML or XML into a tree (unclosed tags are closed, script/style skipped). */
export function parseML(src: string, html = false): El {
  const root: El = { tag: "#root", attrs: {}, kids: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([^\s>]+)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|</g;
  const top = () => stack[stack.length - 1];
  for (let m; (m = re.exec(src)); ) {
    if (m[1] !== undefined) top().kids.push(m[1]);
    else if (m[6] !== undefined) top().kids.push(unent(m[6]));
    else if (m[0] === "<") top().kids.push("<");
    else if (m[2]) {
      const t = html ? m[2].toLowerCase() : m[2], at = stack.map((e) => e.tag).lastIndexOf(t);
      if (at > 0) stack.length = at;
    } else if (m[3]) {
      const tag = html ? m[3].toLowerCase() : m[3], attrs: Record<string, string> = {};
      for (const a of (m[4] ?? "").matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[html ? a[1].toLowerCase() : a[1]] = unent(a[2] ?? a[3] ?? a[4] ?? "");
      if (html) {
        if ((tag === "script" || tag === "style") && !m[5]) { const close = src.toLowerCase().indexOf(`</${tag}`, re.lastIndex); re.lastIndex = close < 0 ? src.length : src.indexOf(">", close) + 1 || src.length; continue; }
        if (top().tag === "p" && BLOCKS.has(tag)) stack.pop();
        const scope = (t: string, stop: string[]) => { for (let i = stack.length - 1; i > 0; i--) { if (stop.includes(stack[i].tag)) return; if (stack[i].tag === t) { stack.length = i; return; } } };
        if (tag === "li") scope("li", ["ul", "ol"]);
        if (tag === "td" || tag === "th") { scope("td", ["tr", "table"]); scope("th", ["tr", "table"]); }
        if (tag === "tr") scope("tr", ["table"]);
        if (tag === "dt" || tag === "dd") { scope("dt", ["dl"]); scope("dd", ["dl"]); }
        if (tag === "p") scope("p", ["div", "td", "li", "blockquote", "body"]);
      }
      const el: El = { tag, attrs, kids: [] };
      top().kids.push(el);
      if (!m[5] && !(html && VOID.has(tag))) stack.push(el);
    }
  }
  return root;
}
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
      case "a": return kids(n.attrs.href && /^(https?|mailto):/.test(n.attrs.href) ? { ...st, link: n.attrs.href } : st);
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
export function imagesToPdf(images: Uint8Array[], o: { paper?: PageSize; margin?: number } = {}): Uint8Array {
  const w = new Writer(), pagesRef = w.alloc(), kids: Ref[] = [];
  for (const bytes of images) {
    const img = imageXObject(bytes);
    if (img.smask) img.img.dict.set("SMask", w.add(img.smask));
    const iw = img.w * 0.75, ih = img.h * 0.75, [W, H] = o.paper ?? [iw, ih], m = o.paper ? o.margin ?? 0 : 0;
    const s = Math.min((W - 2 * m) / iw, (H - 2 * m) / ih), dw = iw * s, dh = ih * s;
    const content = `q ${f2(dw)} 0 0 ${f2(dh)} ${f2((W - dw) / 2)} ${f2((H - dh) / 2)} cm /Im0 Do Q`;
    kids.push(w.add(D({ Type: N("Page"), Parent: pagesRef, MediaBox: [0, 0, f2(W), f2(H)], Resources: D({ XObject: D({ Im0: w.add(img.img) }) }), Contents: w.add(new Stream(new Map(), bin(content))) })));
  }
  if (!kids.length) throw new Error("Add at least one image");
  w.set(pagesRef, D({ Type: N("Pages"), Kids: kids, Count: kids.length }));
  return w.save(w.add(D({ Type: N("Catalog"), Pages: pagesRef })), { info: w.add(D({ Producer: pdfStr("Utopia"), CreationDate: pdfStr(pdfDate()) })) });
}
