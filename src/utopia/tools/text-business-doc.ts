import { strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { cp1252 } from "./text-business-charset";
import { file, lines, stem, str, tool, type Bytes, type Tool } from "./kit";
import { wrapText } from "./text-business-lines";

// A tiny document model every reader produces and every writer consumes: Markdown, HTML, DOCX, ODT, RTF, CSV and friends.
export type Span = { t: string; b?: boolean; i?: boolean; s?: boolean; code?: boolean; href?: string; img?: string };
export type Block =
  | { k: "h"; level: number; c: Span[] }
  | { k: "p"; c: Span[] }
  | { k: "quote"; c: Span[] }
  | { k: "li"; ord: boolean; depth: number; c: Span[] }
  | { k: "code"; lang: string; text: string }
  | { k: "hr" }
  | { k: "table"; rows: Span[][][] };

const plain = (c: Span[]) => c.map((s) => s.t).join("");
const same = (a: Span, b: Span) => a.b === b.b && a.i === b.i && a.s === b.s && a.code === b.code && a.href === b.href && !a.img && !b.img;
const merge = (c: Span[]) => c.reduce<Span[]>((o, s) => (s.t === "" && !s.img ? o : o.length && same(o[o.length - 1], s) ? (o[o.length - 1] = { ...o[o.length - 1], t: o[o.length - 1].t + s.t }, o) : [...o, s]), []);
const trimSpans = (c: Span[]) => {
  const o = merge(c).map((s) => ({ ...s }));
  if (o[0]) o[0].t = o[0].t.replace(/^\s+/, "");
  if (o.length) o[o.length - 1].t = o[o.length - 1].t.replace(/\s+$/, "");
  return o.filter((s) => s.t || s.img);
};

// ---------- Markdown ----------
export function mdInline(s: string, st: Omit<Span, "t"> = {}): Span[] {
  const out: Span[] = [];
  let buf = "";
  const push = (sp: Span[]) => { if (buf) out.push({ ...st, t: buf }); buf = ""; out.push(...sp); };
  for (let i = 0; i < s.length; ) {
    const r = s.slice(i);
    let m: RegExpMatchArray | null;
    if (r[0] === "\\" && /^\\[!-/:-@[-`{-~]/.test(r)) (buf += r[1]), (i += 2);
    else if ((m = r.match(/^(`+)([\s\S]*?[^`])\1(?!`)/))) push([{ ...st, t: m[2].replace(/^ (.*) $/, "$1"), code: true }]), (i += m[0].length);
    else if ((m = r.match(/^!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/))) push([{ ...st, t: m[1], img: m[2] }]), (i += m[0].length);
    else if ((m = r.match(/^\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/))) push(mdInline(m[1], { ...st, href: m[2] })), (i += m[0].length);
    else if ((m = r.match(/^<((?:https?|mailto):[^>\s]+)>/))) push([{ ...st, t: m[1].replace(/^mailto:/, ""), href: m[1] }]), (i += m[0].length);
    else if ((m = r.match(/^(\*\*|__)(?=\S)([\s\S]*?\S)\1/))) push(mdInline(m[2], { ...st, b: true })), (i += m[0].length);
    else if ((m = r.match(/^~~(?=\S)([\s\S]*?\S)~~/))) push(mdInline(m[1], { ...st, s: true })), (i += m[0].length);
    else if ((m = r.match(/^\*(?=[^\s*])((?:\*\*[\s\S]+?\*\*|[^*])*?[^\s*])\*/)) || (!/\w$/.test(s.slice(0, i)) && (m = r.match(/^_(?=\S)([\s\S]*?\S)_(?!\w)/))))
      push(mdInline(m[1], { ...st, i: true })), (i += m[0].length);
    else (buf += r[0]), i++;
  }
  push([]);
  return merge(out);
}

const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => mdInline(c.trim().replace(/\\\|/g, "|")));
export function readMarkdown(src: string): Block[] {
  const L = lines(src), out: Block[] = [];
  let para: string[] = [], quote: string[] | null = null;
  const flush = () => {
    if (para.length) out.push({ k: "p", c: mdInline(para.join("\n")) });
    if (quote) out.push({ k: "quote", c: mdInline(quote.join("\n")) });
    (para = []), (quote = null);
  };
  for (let n = 0; n < L.length; n++) {
    const l = L[n];
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)/))) {
      flush();
      const body: string[] = [];
      while (++n < L.length && !L[n].trimStart().startsWith(m[1])) body.push(L[n]);
      out.push({ k: "code", lang: m[2], text: body.join("\n") });
    } else if (!l.trim()) flush();
    else if (para.length && /^ {0,3}(=+|-+)\s*$/.test(l)) { out.push({ k: "h", level: l.trim()[0] === "=" ? 1 : 2, c: mdInline(para.join(" ")) }); para = []; }
    else if ((m = l.match(/^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/))) (flush(), out.push({ k: "h", level: m[1].length, c: mdInline(m[2] ?? "") }));
    else if (/^ {0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) (flush(), out.push({ k: "hr" }));
    else if ((m = l.match(/^ {0,3}>\s?(.*)$/))) { if (para.length) flush(); (quote ??= []).push(m[1]); }
    else if ((m = l.match(/^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/))) {
      flush();
      const depth = Math.floor(m[1].replace(/\t/g, "    ").length / 2), item = [m[3]];
      while (n + 1 < L.length && L[n + 1].trim() && !/^\s*([-*+]|\d{1,9}[.)])\s+/.test(L[n + 1]) && !/^ {0,3}(#|>|`{3}|~{3})/.test(L[n + 1])) item.push(L[++n].trim());
      out.push({ k: "li", ord: /\d/.test(m[2]), depth, c: mdInline(item.join("\n")) });
    } else if (l.includes("|") && !para.length && TABLE_SEP.test(L[n + 1] ?? "") && L[n + 1].includes("-")) {
      flush();
      const rows = [cells(l)];
      for (n += 2; n < L.length && L[n].includes("|") && L[n].trim(); n++) rows.push(cells(L[n]));
      n--;
      out.push({ k: "table", rows });
    } else if (/^( {4}|\t)/.test(l) && !para.length && !quote) {
      const body = [l.replace(/^( {4}|\t)/, "")];
      while (n + 1 < L.length && (/^( {4}|\t)/.test(L[n + 1]) || !L[n + 1].trim())) body.push(L[++n].replace(/^( {4}|\t)/, ""));
      out.push({ k: "code", lang: "", text: body.join("\n").replace(/\n+$/, "") });
    } else if (quote) quote.push(l.trim());
    else para.push(l.trim());
  }
  flush();
  return out;
}

// ---------- HTML ----------
// HTML 4 Latin-1 entities are U+00A0–U+00FF in order; plus the common typographic ones.
const LATIN1_ENT = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
const ENT: Record<string, string> = {
  ...Object.fromEntries(LATIN1_ENT.split(" ").map((n, i) => [n, String.fromCharCode(160 + i)])),
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„", bull: "•", euro: "€", trade: "™", dagger: "†", Dagger: "‡", permil: "‰", lsaquo: "‹", rsaquo: "›",
  OElig: "Œ", oelig: "œ", Scaron: "Š", scaron: "š", Yuml: "Ÿ", fnof: "ƒ", circ: "ˆ", tilde: "˜", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", zwnj: "\u200c", zwj: "\u200d", larr: "←", rarr: "→", uarr: "↑", darr: "↓", hearts: "♥", check: "✓",
};
export const unent = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(parseInt(e.slice(e[1] === "x" || e[1] === "X" ? 2 : 1), e[1] === "x" || e[1] === "X" ? 16 : 10)) : ENT[e] ?? ENT[e.toLowerCase()] ?? m));
const attr = (a: string, k: string) => unent(a.match(new RegExp(`\\b${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((x) => x !== undefined) ?? "");

export function readHtml(src: string): Block[] {
  const html = src.replace(/<(script|style|head|template|noscript|svg)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const out: Block[] = [], lists: boolean[] = [], st = { b: 0, i: 0, s: 0, code: 0 }, hrefs: string[] = [];
  let spans: Span[] = [], kind: { k: "p" | "quote" | "li" | "h"; level?: number } = { k: "p" }, pre: { lang: string; text: string } | null = null, table: Span[][][] | null = null, row: Span[][] | null = null, inCell = false;
  const flush = () => {
    if (inCell) return;
    const c = trimSpans(spans);
    spans = [];
    if (!c.length) return;
    if (kind.k === "h") out.push({ k: "h", level: kind.level!, c });
    else if (kind.k === "li") out.push({ k: "li", ord: !!lists[lists.length - 1], depth: Math.max(0, lists.length - 1), c });
    else out.push({ k: kind.k, c });
  };
  const add = (t: string) => spans.push({ t, ...(st.b && { b: true }), ...(st.i && { i: true }), ...(st.s && { s: true }), ...(st.code && { code: true }), ...(hrefs.length && hrefs[hrefs.length - 1] && { href: hrefs[hrefs.length - 1] }) });
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/g)) {
    if (m[4] !== undefined) { if (pre) pre.text += unent(m[4]); else add(unent(m[4]).replace(/[ \t\r\n\f]+/g, " ")); continue; }
    const close = !!m[1], tag = m[2].toLowerCase(), a = m[3];
    if (pre && tag !== "pre") { if (tag === "br") pre.text += "\n"; if (tag === "code" && !close) pre.lang ||= (attr(a, "class").match(/language-([\w+-]+)/)?.[1] ?? ""); continue; }
    const h = tag.match(/^h([1-6])$/);
    if (h) { flush(); kind = close ? { k: lists.length ? "li" : "p" } : { k: "h", level: +h[1] }; }
    else if (tag === "ul" || tag === "ol") { flush(); if (close) lists.pop(); else lists.push(tag === "ol"); kind = { k: lists.length ? "li" : "p" }; }
    else if (tag === "li") (flush(), (kind = { k: "li" }));
    else if (tag === "blockquote") (flush(), (kind = { k: close ? "p" : "quote" }));
    else if (tag === "pre") { if (close && pre) { out.push({ k: "code", lang: pre.lang, text: pre.text.replace(/^\n/, "").replace(/\n$/, "") }); pre = null; } else if (!close) (flush(), (pre = { lang: "", text: "" })); }
    else if (tag === "br") add("\n");
    else if (tag === "hr") (flush(), out.push({ k: "hr" }));
    else if (tag === "table") { flush(); if (close && table) { out.push({ k: "table", rows: table }); table = null; } else if (!close) table = []; }
    else if (tag === "tr") { if (close && row && table) (table.push(row), (row = null)); else if (!close) row = []; }
    else if (tag === "td" || tag === "th") { if (close) { row?.push(trimSpans(spans)); spans = []; inCell = false; } else { flush(); inCell = true; } }
    else if (tag === "b" || tag === "strong") st.b += close ? -1 : 1;
    else if (tag === "i" || tag === "em") st.i += close ? -1 : 1;
    else if (tag === "s" || tag === "del" || tag === "strike") st.s += close ? -1 : 1;
    else if (tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt") st.code += close ? -1 : 1;
    else if (tag === "a") close ? hrefs.pop() : hrefs.push(attr(a, "href"));
    else if (tag === "img") spans.push({ t: attr(a, "alt"), img: attr(a, "src") });
    else if (/^(p|div|section|article|header|footer|main|nav|aside|figure|figcaption|dd|dt|address|details|summary|body|html|form|fieldset|caption)$/.test(tag)) { flush(); if (close && kind.k !== "li" && kind.k !== "quote") kind = { k: "p" }; }
  }
  flush();
  return out;
}

// ---------- XML (DOCX/ODT) ----------
type X = { n: string; a: Record<string, string>; c: (X | string)[] };
export function parseXml(s: string): X {
  const root: X = { n: "#root", a: {}, c: [] }, stack = [root];
  for (const m of s.matchAll(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.c.push(m[1]);
    else if (m[6] !== undefined) top.c.push(unent(m[6]));
    else if (m[3]) {
      if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
      const el: X = { n: m[3], a: Object.fromEntries(Array.from(m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g), (x) => [x[1], unent(x[2] ?? x[3])])), c: [] };
      top.c.push(el);
      if (!m[5]) stack.push(el);
    }
  }
  return root;
}
const kids = (x: X) => x.c.filter((c): c is X => typeof c !== "string");
const find = (x: X, n: string): X | undefined => { for (const k of kids(x)) { if (k.n === n) return k; const f = find(k, n); if (f) return f; } };
const findAll = (x: X, n: string, o: X[] = []): X[] => { for (const k of kids(x)) k.n === n ? o.push(k) : findAll(k, n, o); return o; };
const text = (x: X): string => x.c.map((c) => (typeof c === "string" ? c : text(c))).join("");
const unzip = (b: Uint8Array) => { try { return unzipSync(b); } catch { throw new Error("Not a valid DOCX/ODT/EPUB (zip) file"); } };

function readDocx(b: Uint8Array): Block[] {
  const z = unzip(b), doc = z["word/document.xml"];
  if (!doc) throw new Error("No word/document.xml inside: not a DOCX file");
  const rels = Object.fromEntries(findAll(parseXml(z["word/_rels/document.xml.rels"] ? str(z["word/_rels/document.xml.rels"]) : ""), "Relationship").map((r) => [r.a.Id, r.a.Target]));
  const numbering = z["word/numbering.xml"] ? parseXml(str(z["word/numbering.xml"])) : undefined, fmt = new Map<string, string>();
  if (numbering) {
    const abs = new Map(findAll(numbering, "w:abstractNum").map((a) => [a.a["w:abstractNumId"], a]));
    for (const n of findAll(numbering, "w:num")) { const a = abs.get(find(n, "w:abstractNumId")?.a["w:val"] ?? ""); if (a) for (const l of findAll(a, "w:lvl")) fmt.set(`${n.a["w:numId"]}:${l.a["w:ilvl"]}`, find(l, "w:numFmt")?.a["w:val"] ?? "bullet"); }
  }
  const on = (rp: X | undefined, n: string) => { const e = rp && find(rp, n); return !!e && !/^(0|false|none)$/.test(e.a["w:val"] ?? ""); };
  const runs = (p: X, href?: string): Span[] => kids(p).flatMap((k): Span[] => {
    if (k.n === "w:hyperlink") return runs(k, rels[k.a["r:id"]] ?? (k.a["w:anchor"] ? `#${k.a["w:anchor"]}` : undefined));
    if (k.n === "w:ins" || k.n === "w:smartTag" || k.n === "w:sdt" || k.n === "w:sdtContent" || k.n === "w:fldSimple") return runs(k, href);
    if (k.n !== "w:r") return [];
    const rp = find(k, "w:rPr"), t = kids(k).map((c) => (c.n === "w:t" ? text(c) : c.n === "w:tab" ? "\t" : c.n === "w:br" || c.n === "w:cr" ? "\n" : "")).join("");
    const font = rp && find(rp, "w:rFonts")?.a["w:ascii"], style = rp && find(rp, "w:rStyle")?.a["w:val"];
    return [{ t, ...(on(rp, "w:b") && { b: true }), ...(on(rp, "w:i") && { i: true }), ...(on(rp, "w:strike") && { s: true }), ...((/code|verbatim/i.test(style ?? "") || /courier|mono|consol/i.test(font ?? "")) && { code: true }), ...(href && { href }) }];
  });
  const out: Block[] = [];
  const body = find(parseXml(str(doc)), "w:body")!;
  for (const el of kids(body)) {
    if (el.n === "w:tbl") { out.push({ k: "table", rows: findAll(el, "w:tr").map((r) => findAll(r, "w:tc").map((c) => trimSpans(findAll(c, "w:p").flatMap((p, i) => [...(i ? [{ t: " " }] : []), ...runs(p)])))) }); continue; }
    if (el.n !== "w:p") continue;
    const pp = find(el, "w:pPr"), style = (pp && find(pp, "w:pStyle")?.a["w:val"]) ?? "", c = trimSpans(runs(el)), num = pp && find(pp, "w:numPr");
    const h = style.match(/^(?:Heading|heading|Überschrift|Titre)\s?(\d)$/) ?? (/^Title$/i.test(style) ? ["", "1"] : null);
    if (/code|preformatted|verbatim/i.test(style)) { const prev = out[out.length - 1], t = plain(runs(el)); if (prev?.k === "code") prev.text += `\n${t}`; else out.push({ k: "code", lang: "", text: t }); }
    else if (!c.length) continue;
    else if (h) out.push({ k: "h", level: Math.min(6, +h[1]), c });
    else if (num || /^List/i.test(style)) { const lvl = (num && find(num, "w:ilvl")?.a["w:val"]) ?? "0", id = (num && find(num, "w:numId")?.a["w:val"]) ?? ""; out.push({ k: "li", ord: /decimal|roman|letter/i.test(fmt.get(`${id}:${lvl}`) ?? style), depth: +lvl, c }); }
    else if (/quote/i.test(style)) out.push({ k: "quote", c });
    else out.push({ k: "p", c });
  }
  return out;
}

function readOdt(b: Uint8Array): Block[] {
  const z = unzip(b), content = z["content.xml"];
  if (!content) throw new Error("No content.xml inside: not an ODT file");
  const x = parseXml(str(content)), styles = new Map<string, Omit<Span, "t">>();
  for (const s of findAll(x, "style:style")) {
    const tp = find(s, "style:text-properties");
    if (tp) styles.set(s.a["style:name"], { ...(tp.a["fo:font-weight"] === "bold" && { b: true }), ...(tp.a["fo:font-style"] === "italic" && { i: true }), ...(tp.a["style:text-line-through-style"] && tp.a["style:text-line-through-style"] !== "none" && { s: true }), ...(/mono|courier/i.test(tp.a["style:font-name"] ?? "") && { code: true }) });
  }
  const inl = (el: X, st: Omit<Span, "t"> = {}): Span[] => el.c.flatMap((c): Span[] => {
    if (typeof c === "string") return [{ ...st, t: c }];
    if (c.n === "text:span") return inl(c, { ...st, ...styles.get(c.a["text:style-name"]) });
    if (c.n === "text:a") return inl(c, { ...st, href: c.a["xlink:href"] });
    if (c.n === "text:s") return [{ ...st, t: " ".repeat(+(c.a["text:c"] ?? 1)) }];
    if (c.n === "text:tab") return [{ ...st, t: "\t" }];
    if (c.n === "text:line-break") return [{ ...st, t: "\n" }];
    if (/^text:(note|bookmark|soft-page-break|sequence-decls)/.test(c.n)) return [];
    return inl(c, st);
  });
  const numbered = new Set(findAll(x, "text:list-style").filter((l) => find(l, "text:list-level-style-number")).map((l) => l.a["style:name"]));
  const out: Block[] = [];
  const walk = (el: X, depth: number, ord = false) => {
    for (const k of kids(el)) {
      const ps = k.a["text:style-name"] ?? "";
      if (k.n === "text:h") out.push({ k: "h", level: Math.min(6, +(k.a["text:outline-level"] ?? 1)), c: trimSpans(inl(k)) });
      else if (k.n === "text:p" && /preformatted/i.test(ps)) { const prev = out[out.length - 1], t = plain(inl(k)); if (prev?.k === "code") prev.text += `\n${t}`; else out.push({ k: "code", lang: "", text: t }); }
      else if (k.n === "text:p") { const c = trimSpans(inl(k)); if (c.length) out.push({ k: /quot/i.test(ps) ? "quote" : "p", c }); }
      else if (k.n === "text:list") walk(k, depth + 1, k.a["text:style-name"] ? numbered.has(k.a["text:style-name"]) : ord);
      else if (k.n === "text:list-item") for (const p of kids(k)) p.n === "text:list" ? walk(p, depth + 1, p.a["text:style-name"] ? numbered.has(p.a["text:style-name"]) : ord) : p.n === "text:p" || p.n === "text:h" ? out.push({ k: "li", ord, depth: Math.max(0, depth - 1), c: trimSpans(inl(p)) }) : null;
      else if (k.n === "table:table") out.push({ k: "table", rows: findAll(k, "table:table-row").map((r) => findAll(r, "table:table-cell").map((c) => trimSpans(findAll(c, "text:p").flatMap((p, i) => [...(i ? [{ t: " " }] : []), ...inl(p)])))) });
      else if (k.n === "text:section" || k.n === "office:text") walk(k, depth);
    }
  };
  walk(find(x, "office:text") ?? x, 0);
  return out;
}

// ---------- RTF ----------
const SKIP_DEST = /^(fonttbl|colortbl|stylesheet|info|pict|header|footer|headerl|headerr|footerl|footerr|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|themedata|colorschememapping|latentstyles|datastore|object|fldinst|filetbl|revtbl|footnote|annotation|bkmkstart|bkmkend)$/;
function readRtf(src: string): Block[] {
  type St = { b: boolean; i: boolean; s: boolean; skip: boolean; uc: number };
  let st: St = { b: false, i: false, s: false, skip: false, uc: 1 }, spans: Span[] = [], heading = 0, skipN = 0, first = false;
  const stack: St[] = [], out: Block[] = [];
  const add = (t: string) => { if (skipN > 0) { skipN -= t.length; return; } if (!st.skip) spans.push({ t, ...(st.b && { b: true }), ...(st.i && { i: true }), ...(st.s && { s: true }) }); };
  const par = () => { const c = trimSpans(spans); if (c.length) out.push(heading ? { k: "h", level: heading, c } : { k: "p", c }); spans = []; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") { stack.push(st); st = { ...st }; first = true; continue; }
    if (ch === "}") { st = stack.pop() ?? st; first = false; continue; }
    if (ch === "\\") {
      const m = src.slice(i + 1).match(/^([a-zA-Z]+)(-?\d+)? ?|^'([0-9a-fA-F]{2})|^([\s\S])/)!;
      i += m[0].length;
      const wasFirst = first;
      first = false;
      if (m[3]) { add(cp1252.decode(Uint8Array.of(parseInt(m[3], 16)))); continue; }
      if (m[4]) { if (m[4] === "*") st.skip = true; else if (m[4] === "~") add("\u00a0"); else if (m[4] === "\n" || m[4] === "\r") par(); else if ("\\{}".includes(m[4])) add(m[4]); continue; }
      const w = m[1], p = m[2] === undefined ? undefined : +m[2];
      if (wasFirst && SKIP_DEST.test(w)) st.skip = true;
      else if (w === "par" || w === "sect" || w === "page") par();
      else if (w === "pard") heading = 0;
      else if (w === "outlinelevel") heading = (p ?? 0) + 1;
      else if (w === "line") add("\n");
      else if (w === "tab") add("\t");
      else if (w === "b" || w === "i" || w === "strike") st[w === "strike" ? "s" : w] = p !== 0;
      else if (w === "plain") Object.assign(st, { b: false, i: false, s: false });
      else if (w === "uc") st.uc = p ?? 1;
      else if (w === "u" && p !== undefined) { add(String.fromCharCode(p < 0 ? p + 65536 : p)); skipN = st.uc; }
      else if (w === "cell") add(" ");
      else if (w === "row") par();
      else { const sym: Record<string, string> = { emdash: "—", endash: "–", bullet: "•", lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", emspace: " ", enspace: " " }; if (sym[w]) add(sym[w]); }
      continue;
    }
    first = false;
    if (ch === "\r" || ch === "\n") continue;
    if (skipN > 0) { skipN--; continue; }
    add(ch);
  }
  par();
  return out;
}

// ---------- CSV ----------
export function parseCsv(s: string, sep = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], f = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') (f += '"'), i++; else q = false; } else f += c; }
    else if (c === '"' && f === "") q = true;
    else if (c === sep) (row.push(f), (f = ""));
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(f); rows.push(row); (row = []), (f = ""); }
    else f += c;
  }
  if (f || row.length) (row.push(f), rows.push(row));
  return rows;
}

// ---------- Writers ----------
const xe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
type Inl = (s: Span) => string;
const wrapInl = (c: Span[], f: Inl) => c.map(f).join("");

const htmlSpan: Inl = (s) => {
  if (s.img) return `<img src="${xe(s.img)}" alt="${xe(s.t)}">`;
  let t = xe(s.t);
  if (s.code) t = `<code>${t}</code>`;
  if (s.b) t = `<strong>${t}</strong>`;
  if (s.i) t = `<em>${t}</em>`;
  if (s.s) t = `<del>${t}</del>`;
  return s.href ? `<a href="${xe(s.href)}">${t}</a>` : t;
};
/** Renders blocks, turning each run of list items into properly nested lists (inner lists sit inside their parent item). */
type Li = Extract<Block, { k: "li" }>;
type List = { ord: boolean; items: { b: Li; kids: List[] }[] };
function lists(blocks: Block[], each: (b: Block) => string, item: (b: Li, inner: string) => string, open: (ord: boolean, depth: number) => string, close: (ord: boolean, depth: number) => string) {
  const out: string[] = [];
  const render = (l: List, d: number): string => [open(l.ord, d), ...l.items.map((n) => item(n.b, n.kids.map((k) => render(k, d + 1)).join("\n"))), close(l.ord, d)].join("\n");
  let roots: List[] = [], stack: List[] = [];
  const flush = () => { out.push(...roots.map((l) => render(l, 0))); (roots = []), (stack = []); };
  for (const b of blocks) {
    if (b.k !== "li") { flush(); out.push(each(b)); continue; }
    const d = Math.min(b.depth, stack.length);
    stack.length = Math.min(stack.length, d + 1);
    if (stack[d] && stack[d].ord !== b.ord) stack.length = d;
    if (!stack[d]) { const l: List = { ord: b.ord, items: [] }; if (d) stack[d - 1].items[stack[d - 1].items.length - 1].kids.push(l); else roots.push(l); stack.push(l); }
    stack[d].items.push({ b, kids: [] });
  }
  flush();
  return out.join("\n");
}
/** List numbering: restarts after other blocks and when a level switches between bullets and numbers. */
const numberer = () => { const n: number[] = [], o: boolean[] = []; return (b: Block) => { if (b.k !== "li") return (n.length = o.length = 0); n.length = o.length = b.depth + 1; if (o[b.depth] !== b.ord) n[b.depth] = 0; o[b.depth] = b.ord; return (n[b.depth] = (n[b.depth] ?? 0) + 1); }; };
export const toHtml = (bs: Block[]) =>
  lists(bs, (b) => {
    if (b.k === "h") return `<h${b.level} id="${anchor(plain(b.c))}">${wrapInl(b.c, htmlSpan)}</h${b.level}>`;
    if (b.k === "p") return `<p>${wrapInl(b.c, htmlSpan)}</p>`;
    if (b.k === "quote") return `<blockquote><p>${wrapInl(b.c, htmlSpan)}</p></blockquote>`;
    if (b.k === "code") return `<pre><code${b.lang ? ` class="language-${xe(b.lang)}"` : ""}>${xe(b.text)}</code></pre>`;
    if (b.k === "hr") return "<hr>";
    if (b.k === "table") return `<table>\n${b.rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${wrapInl(c, htmlSpan)}</td>` : `<th>${wrapInl(c, htmlSpan)}</th>`)).join("")}</tr>`).join("\n")}\n</table>`;
    return "";
  }, (b, inner) => `<li>${wrapInl(b.c, htmlSpan)}${inner && `\n${inner}\n`}</li>`, (o) => (o ? "<ol>" : "<ul>"), (o) => (o ? "</ol>" : "</ul>"));
export const htmlPage = (title: string, body: string) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${xe(title)}</title>\n<style>body{font:16px/1.6 system-ui,sans-serif;max-width:46em;margin:2em auto;padding:0 1em;color:#222}pre{background:#f5f5f5;padding:1em;overflow:auto}code{font-family:ui-monospace,monospace}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.3em .6em}blockquote{border-left:4px solid #ddd;margin:0;padding-left:1em;color:#555}img{max-width:100%}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

const mdEsc = (t: string) => t.replace(/([\\`*_[\]<>]|~~)/g, "\\$1");
const mdSpan: Inl = (s) => {
  if (s.img) return `![${s.t}](${s.img})`;
  let t = s.code ? "`".repeat(s.t.includes("`") ? 2 : 1) + s.t + "`".repeat(s.t.includes("`") ? 2 : 1) : mdEsc(s.t);
  const lead = t.match(/^\s*/)![0], trail = t.match(/\s*$/)![0];
  t = t.trim();
  if (!t) return s.t;
  if (s.i) t = `*${t}*`;
  if (s.b) t = `**${t}**`;
  if (s.s) t = `~~${t}~~`;
  if (s.href) t = s.href === s.t && /^https?:/.test(s.href) ? `<${s.href}>` : `[${t}](${s.href})`;
  return lead + t + trail;
};
/** Markdown out. wrap: "none" joins soft breaks, "auto" wraps at 80 columns, "preserve" keeps the source's line breaks. */
export const toMarkdown = (bs: Block[], wrap: "none" | "auto" | "preserve" = "preserve") => {
  const para = (c: Span[], indent = "") => { const t = wrapInl(c, mdSpan); return wrap === "none" ? t.replace(/\n/g, " ") : wrap === "auto" ? wrapText(t.replace(/\n/g, " "), 80 - indent.length).replace(/\n/g, `\n${indent}`) : t.replace(/\n/g, `\n${indent}`); };
  const out: string[] = [], num = numberer();
  bs.forEach((b, n) => {
    const prev = bs[n - 1], k = num(b);
    if (n && !(b.k === "li" && prev?.k === "li")) out.push("");
    if (b.k === "h") out.push(`${"#".repeat(b.level)} ${para(b.c).replace(/\n/g, " ")}`);
    else if (b.k === "p") out.push(para(b.c).replace(/^(\s*)([-+#>]|\d+\.)(?=\s)/gm, "$1\\$2"));
    else if (b.k === "quote") out.push(`> ${para(b.c).replace(/\n/g, "\n> ")}`);
    else if (b.k === "li") {
      const mark = b.ord ? `${k}.` : "-", ind = "  ".repeat(b.depth);
      out.push(`${ind}${mark} ${para(b.c, `${ind}${" ".repeat(mark.length + 1)}`)}`);
    } else if (b.k === "code") out.push(`\`\`\`${b.lang}\n${b.text}\n\`\`\``);
    else if (b.k === "hr") out.push("---");
    else if (b.k === "table") {
      const rows = b.rows.map((r) => r.map((c) => wrapInl(c, mdSpan).replace(/\|/g, "\\|").replace(/\n/g, " "))), w = Math.max(...rows.map((r) => r.length));
      const widths = Array.from({ length: w }, (_, j) => Math.max(3, ...rows.map((r) => (r[j] ?? "").length)));
      const fmt = (r: string[]) => `| ${widths.map((x, j) => (r[j] ?? "").padEnd(x)).join(" | ")} |`;
      out.push([fmt(rows[0]), `| ${widths.map((x) => "-".repeat(x)).join(" | ")} |`, ...rows.slice(1).map(fmt)].join("\n"));
    }
  });
  return `${out.join("\n")}\n`;
};
/** Plain text out: no markup, lists keep their markers, tables get aligned columns. */
export const toPlain = (bs: Block[]) => {
  const out: string[] = [], num = numberer();
  bs.forEach((b, n) => {
    const prev = bs[n - 1], k = num(b);
    if (n && !(b.k === "li" && prev?.k === "li")) out.push("");
    const t = (c: Span[]) => c.map((s) => s.t).join("");
    if (b.k === "h" || b.k === "p") out.push(t(b.c));
    else if (b.k === "quote") out.push(t(b.c).replace(/^/gm, "  "));
    else if (b.k === "li") out.push(`${"  ".repeat(b.depth)}${b.ord ? `${k}.` : "-"} ${t(b.c)}`);
    else if (b.k === "code") out.push(b.text);
    else if (b.k === "hr") out.push("――――――――――");
    else if (b.k === "table") { const r = b.rows.map((x) => x.map(t)), w: number[] = []; r.forEach((x) => x.forEach((c, j) => (w[j] = Math.max(w[j] ?? 0, c.length)))); out.push(r.map((x) => x.map((c, j) => c.padEnd(w[j])).join("  ").trimEnd()).join("\n")); }
  });
  return `${out.join("\n")}\n`;
};

/** A writer for a lightweight markup: how to style spans and how to lay out each block. */
type Markup = { span: Inl; h: (lvl: number, t: string) => string; p?: (t: string) => string; quote: (t: string) => string; li: (ord: boolean, depth: number, t: string) => string; code: (lang: string, t: string) => string; hr: string; table: (rows: string[][]) => string; esc?: (t: string) => string };
const markup = (m: Markup) => (bs: Block[]) => {
  const out: string[] = [];
  bs.forEach((b, n) => {
    if (n && !(b.k === "li" && bs[n - 1].k === "li")) out.push("");
    const t = (c: Span[]) => wrapInl(c, m.span).replace(/\n/g, " ");
    if (b.k === "h") out.push(m.h(b.level, t(b.c)));
    else if (b.k === "p") out.push(m.p ? m.p(t(b.c)) : t(b.c));
    else if (b.k === "quote") out.push(m.quote(t(b.c)));
    else if (b.k === "li") out.push(m.li(b.ord, b.depth, t(b.c)));
    else if (b.k === "code") out.push(m.code(b.lang, b.text));
    else if (b.k === "hr") out.push(m.hr);
    else if (b.k === "table") out.push(m.table(b.rows.map((r) => r.map(t))));
  });
  return `${out.join("\n")}\n`;
};
const sty = (s: Span, t: string, [b0, b1]: [string, string], [i0, i1]: [string, string], [s0, s1]: [string, string]) => { const lead = t.match(/^\s*/)![0], trail = t.match(/\s*$/)![0]; let x = t.trim(); if (!x) return t; if (s.i) x = i0 + x + i1; if (s.b) x = b0 + x + b1; if (s.s) x = s0 + x + s1; return lead + x + trail; };
const texEsc = (t: string) => t.replace(/[\\{}$&#^_%~]/g, (c) => ({ "\\": "\\textbackslash{}", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}" })[c] ?? `\\${c}`);
const WRITERS: Record<string, (bs: Block[]) => string> = {
  rst: markup({
    span: (s) => (s.img ? `|${s.t}|` : s.code ? `\`\`${s.t}\`\`` : s.href ? `\`${s.t} <${s.href}>\`_` : sty(s, s.t.replace(/([*`\\])/g, "\\$1"), ["**", "**"], ["*", "*"], ["", ""])),
    h: (l, t) => `${t}\n${"=-~^\"'"[l - 1].repeat(Math.max(3, [...t].length))}`, quote: (t) => `    ${t}`, li: (o, d, t) => `${"   ".repeat(d)}${o ? "#." : "-"} ${t}`,
    code: (_, t) => `::\n\n${t.replace(/^/gm, "    ")}`, hr: "----",
    table: (rows) => { const w = rows[0].map((_, j) => Math.max(...rows.map((r) => (r[j] ?? "").length), 1)), line = w.map((x) => "=".repeat(x)).join(" "); return [line, rows[0].map((c, j) => c.padEnd(w[j])).join(" ").trimEnd(), line, ...rows.slice(1).map((r) => r.map((c, j) => c.padEnd(w[j])).join(" ").trimEnd()), line].join("\n"); },
  }),
  org: markup({
    span: (s) => (s.img ? `[[${s.img}]]` : s.code ? `~${s.t}~` : s.href ? `[[${s.href}][${s.t}]]` : sty(s, s.t, ["*", "*"], ["/", "/"], ["+", "+"])),
    h: (l, t) => `${"*".repeat(l)} ${t}`, quote: (t) => `#+BEGIN_QUOTE\n${t}\n#+END_QUOTE`, li: (o, d, t) => `${"  ".repeat(d)}${o ? "1." : "-"} ${t}`,
    code: (l, t) => `#+BEGIN_SRC${l ? ` ${l}` : ""}\n${t}\n#+END_SRC`, hr: "-----", table: (rows) => rows.map((r, i) => `| ${r.join(" | ")} |${i === 0 && rows.length > 1 ? `\n|${r.map(() => "---").join("+")}|` : ""}`).join("\n"),
  }),
  mediawiki: markup({
    span: (s) => (s.img ? `[[File:${s.img}|${s.t}]]` : s.code ? `<code>${s.t}</code>` : s.href ? `[${s.href} ${s.t}]` : sty(s, s.t, ["'''", "'''"], ["''", "''"], ["<s>", "</s>"])),
    h: (l, t) => `${"=".repeat(l)} ${t} ${"=".repeat(l)}`, quote: (t) => `<blockquote>${t}</blockquote>`, li: (o, d, t) => `${(o ? "#" : "*").repeat(d + 1)} ${t}`,
    code: (l, t) => (l ? `<syntaxhighlight lang="${l}">\n${t}\n</syntaxhighlight>` : `<pre>\n${t}\n</pre>`), hr: "----",
    table: (rows) => `{| class="wikitable"\n${rows.map((r, i) => `|-\n${r.map((c) => `${i ? "|" : "!"} ${c}`).join("\n")}`).join("\n")}\n|}`,
  }),
  textile: markup({
    span: (s) => (s.img ? `!${s.img}(${s.t})!` : s.code ? `@${s.t}@` : s.href ? `"${s.t}":${s.href}` : sty(s, s.t, ["*", "*"], ["_", "_"], ["-", "-"])),
    h: (l, t) => `h${l}. ${t}`, quote: (t) => `bq. ${t}`, li: (o, d, t) => `${(o ? "#" : "*").repeat(d + 1)} ${t}`, code: (_, t) => `bc. ${t}`, hr: "---",
    table: (rows) => rows.map((r, i) => `|${r.map((c) => `${i ? "" : "_. "}${c}`).join("|")}|`).join("\n"),
  }),
  asciidoc: markup({
    span: (s) => (s.img ? `image:${s.img}[${s.t}]` : s.code ? `\`${s.t}\`` : s.href ? `${s.href}[${s.t}]` : sty(s, s.t, ["*", "*"], ["_", "_"], ["[line-through]#", "#"])),
    h: (l, t) => `${"=".repeat(l + 1)} ${t}`, quote: (t) => `____\n${t}\n____`, li: (o, d, t) => `${(o ? "." : "*").repeat(d + 1)} ${t}`,
    code: (l, t) => `[source${l ? `,${l}` : ""}]\n----\n${t}\n----`, hr: "'''", table: (rows) => `|===\n${rows.map((r) => `|${r.join(" |")}`).join("\n")}\n|===`,
  }),
  typst: markup({
    span: (s) => (s.img ? `#image("${s.img}")` : s.code ? `\`${s.t}\`` : s.href ? `#link("${s.href}")[${s.t}]` : sty(s, s.t.replace(/([*_#`$\\<@])/g, "\\$1"), ["*", "*"], ["_", "_"], ["#strike[", "]"])),
    h: (l, t) => `${"=".repeat(l)} ${t}`, quote: (t) => `#quote(block: true)[${t}]`, li: (o, d, t) => `${"  ".repeat(d)}${o ? "+" : "-"} ${t}`,
    code: (l, t) => `\`\`\`${l}\n${t}\n\`\`\``, hr: "#line(length: 100%)", table: (rows) => `#table(\n  columns: ${rows[0].length},\n${rows.map((r) => `  ${r.map((c) => `[${c}]`).join(", ")},`).join("\n")}\n)`,
  }),
  latex: (bs) => {
    const span: Inl = (s) => { if (s.img) return `\\includegraphics{${s.img}}`; let t = s.code ? `\\texttt{${texEsc(s.t)}}` : texEsc(s.t); if (s.b) t = `\\textbf{${t}}`; if (s.i) t = `\\emph{${t}}`; if (s.s) t = `\\sout{${t}}`; return s.href ? `\\href{${s.href.replace(/[#%]/g, "\\$&")}}{${t}}` : t; };
    const H = ["section", "subsection", "subsubsection", "paragraph", "subparagraph", "subparagraph"];
    const body = lists(bs, (b) => {
      if (b.k === "h") return `\\${H[b.level - 1]}{${wrapInl(b.c, span)}}`;
      if (b.k === "p") return `${wrapInl(b.c, span).replace(/\n/g, " ")}\n`;
      if (b.k === "quote") return `\\begin{quote}\n${wrapInl(b.c, span)}\n\\end{quote}`;
      if (b.k === "code") return `\\begin{verbatim}\n${b.text}\n\\end{verbatim}`;
      if (b.k === "hr") return "\\hrulefill\n";
      if (b.k === "table") return `\\begin{tabular}{${"l".repeat(b.rows[0].length)}}\n${b.rows.map((r) => `${r.map((c) => wrapInl(c, span)).join(" & ")} \\\\`).join("\n")}\n\\end{tabular}\n`;
      return "";
    }, (b, inner) => `\\item ${wrapInl(b.c, span)}${inner && `\n${inner}`}`, (o) => `\\begin{${o ? "enumerate" : "itemize"}}`, (o) => `\\end{${o ? "enumerate" : "itemize"}}`);
    return `\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage[normalem]{ulem}\n\\usepackage{hyperref}\n\\usepackage{graphicx}\n\\begin{document}\n\n${body}\n\n\\end{document}\n`;
  },
  docbook5: (bs) => {
    const span: Inl = (s) => { if (s.img) return `<inlinemediaobject><imageobject><imagedata fileref="${xe(s.img)}"/></imageobject></inlinemediaobject>`; let t = xe(s.t); if (s.code) t = `<literal>${t}</literal>`; if (s.b) t = `<emphasis role="bold">${t}</emphasis>`; if (s.i) t = `<emphasis>${t}</emphasis>`; if (s.s) t = `<emphasis role="strikethrough">${t}</emphasis>`; return s.href ? `<link xlink:href="${xe(s.href)}">${t}</link>` : t; };
    const out: string[] = [], open: number[] = [];
    const body = lists(bs, (b) => {
      if (b.k === "h") { let o = ""; while (open.length && open[open.length - 1] >= b.level) (open.pop(), (o += "</section>\n")); open.push(b.level); return `${o}<section>\n<title>${wrapInl(b.c, span)}</title>`; }
      if (b.k === "p") return `<para>${wrapInl(b.c, span)}</para>`;
      if (b.k === "quote") return `<blockquote><para>${wrapInl(b.c, span)}</para></blockquote>`;
      if (b.k === "code") return `<programlisting${b.lang ? ` language="${xe(b.lang)}"` : ""}>${xe(b.text)}</programlisting>`;
      if (b.k === "table") return `<informaltable><tgroup cols="${b.rows[0].length}">\n<tbody>\n${b.rows.map((r) => `<row>${r.map((c) => `<entry>${wrapInl(c, span)}</entry>`).join("")}</row>`).join("\n")}\n</tbody></tgroup></informaltable>`;
      return "";
    }, (b, inner) => `<listitem><para>${wrapInl(b.c, span)}</para>${inner}</listitem>`, (o) => (o ? "<orderedlist>" : "<itemizedlist>"), (o) => (o ? "</orderedlist>" : "</itemizedlist>"));
    out.push(body, ...open.map(() => "</section>"));
    return `<?xml version="1.0" encoding="utf-8"?>\n<article xmlns="http://docbook.org/ns/docbook" xmlns:xlink="http://www.w3.org/1999/xlink" version="5.0">\n${out.join("\n")}\n</article>\n`;
  },
  rtf: (bs) => {
    const esc = (t: string) => Array.from(t, (c) => { const n = c.codePointAt(0)!; if (c === "\\" || c === "{" || c === "}") return `\\${c}`; if (c === "\n") return "\\line "; if (c === "\t") return "\\tab "; if (n < 128) return c; return n < 0x10000 ? `\\u${n > 32767 ? n - 65536 : n}?` : Array.from(String.fromCodePoint(n).split(""), (u) => `\\u${u.charCodeAt(0) - 65536}?`).join(""); }).join("");
    const span = (s: Span) => { const f = `${s.b ? "\\b" : ""}${s.i ? "\\i" : ""}${s.s ? "\\strike" : ""}${s.code ? "\\f1" : ""}`; return f ? `{${f} ${esc(s.t)}}` : esc(s.t); };
    const num = numberer();
    const body = bs.map((b) => {
      const k = num(b);
      const t = (c: Span[]) => c.map(span).join("");
      if (b.k === "h") return `{\\pard\\outlinelevel${b.level - 1}\\sb240\\sa120\\b\\fs${[36, 32, 28, 26, 24, 24][b.level - 1]} ${t(b.c)}\\par}`;
      if (b.k === "p") return `{\\pard\\sa120 ${t(b.c)}\\par}`;
      if (b.k === "quote") return `{\\pard\\li720\\sa120\\i ${t(b.c)}\\par}`;
      if (b.k === "li") return `{\\pard\\li${360 * (b.depth + 1)}\\fi-360\\sa60 ${b.ord ? `${k}.` : "\\bullet"}\\tab ${t(b.c)}\\par}`;
      if (b.k === "code") return b.text.split("\n").map((l) => `{\\pard\\f1\\fs20 ${esc(l)}\\par}`).join("\n");
      if (b.k === "hr") return "{\\pard\\brdrb\\brdrs\\brdrw10\\brsp20 \\par}";
      return b.rows.map((r) => `{\\pard ${r.map(t).join("\\tab ")}\\par}`).join("\n");
    });
    return `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Helvetica;}{\\f1\\fmodern Courier;}}\n${body.join("\n")}\n}\n`;
  },
};
WRITERS.markdown = WRITERS.gfm = WRITERS.commonmark = (bs) => toMarkdown(bs);
WRITERS.html5 = (bs) => htmlPage(title(bs), toHtml(bs));
WRITERS.plain = toPlain;

const title = (bs: Block[], fallback = "Document") => { const h = bs.find((b) => b.k === "h"); return h && h.k === "h" ? plain(h.c) : fallback; };

// ---------- Office writers (zip) ----------
const docxRun = (s: Span) => {
  const rp = `${s.b ? "<w:b/>" : ""}${s.i ? "<w:i/>" : ""}${s.s ? "<w:strike/>" : ""}${s.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>' : ""}${s.href ? '<w:color w:val="0563C1"/><w:u w:val="single"/>' : ""}`;
  return s.t.split("\n").map((part, i) => `<w:r>${rp ? `<w:rPr>${rp}</w:rPr>` : ""}${i ? "<w:br/>" : ""}${part.split("\t").map((x, j) => `${j ? "<w:tab/>" : ""}<w:t xml:space="preserve">${xe(x)}</w:t>`).join("")}</w:r>`).join("");
};
export function toDocx(bs: Block[]) {
  const rels: string[] = [];
  const runs = (c: Span[]) => c.map((s) => { if (!s.href) return docxRun(s); rels.push(s.href); return `<w:hyperlink r:id="rIdL${rels.length}">${docxRun(s)}</w:hyperlink>`; }).join("");
  const p = (style: string, c: string, extra = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>${c}</w:p>`;
  const body = bs.map((b) => {
    if (b.k === "h") return p(`Heading${b.level}`, runs(b.c));
    if (b.k === "p") return p("", runs(b.c));
    if (b.k === "quote") return p("Quote", runs(b.c));
    if (b.k === "li") return p("ListParagraph", runs(b.c), `<w:numPr><w:ilvl w:val="${b.depth}"/><w:numId w:val="${b.ord ? 2 : 1}"/></w:numPr>`);
    if (b.k === "code") return b.text.split("\n").map((l) => p("SourceCode", docxRun({ t: l, code: true }))).join("");
    if (b.k === "hr") return p("", "", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>');
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((x) => `<w:${x} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join("")}</w:tblBorders></w:tblPr>${b.rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${p("", runs(c))}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
  }).join("");
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const lvls = (ord: boolean) => Array.from({ length: 6 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ord ? "decimal" : "bullet"}"/><w:lvlText w:val="${ord ? `%${i + 1}.` : "•"}"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
  const style = (id: string, name: string, ppr = "", rpr = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/>${ppr && `<w:pPr>${ppr}</w:pPr>`}${rpr && `<w:rPr>${rpr}</w:rPr>`}</w:style>`;
  const files: Zippable = {
    "[Content_Types].xml": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>'),
    "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    "word/_rels/document.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdN" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${rels.map((h, i) => `<Relationship Id="rIdL${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xe(h)}" TargetMode="External"/>`).join("")}</Relationships>`),
    "word/styles.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[40, 32, 28, 26, 24, 22].map((sz, i) => style(`Heading${i + 1}`, `heading ${i + 1}`, `<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${i}"/>`, `<w:b/><w:sz w:val="${sz}"/>`)).join("")}${style("Quote", "Quote", '<w:ind w:left="720"/>', "<w:i/>")}${style("ListParagraph", "List Paragraph", '<w:ind w:left="720"/><w:contextualSpacing/>')}${style("SourceCode", "Source Code", '<w:spacing w:after="0"/>', '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="20"/>')}</w:styles>`),
    "word/numbering.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${lvls(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvls(true)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`),
  };
  return zipSync(files, { mtime: new Date("2020-01-01T00:00:00Z") });
}

const LISTS = ["LB", "LN"].map((n) => `<text:list-style style:name="${n}">${Array.from({ length: 6 }, (_, i) => (n === "LN" ? `<text:list-level-style-number text:level="${i + 1}" style:num-suffix="." style:num-format="1">` : `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="•">`) + `<style:list-level-properties text:space-before="${0.6 * i}cm" text:min-label-width="0.6cm"/>${n === "LN" ? "</text:list-level-style-number>" : "</text:list-level-style-bullet>"}`).join("")}</text:list-style>`).join("");
export function toOdt(bs: Block[]) {
  const span = (s: Span) => {
    const st = `${s.b ? "B" : ""}${s.i ? "I" : ""}${s.s ? "S" : ""}${s.code ? "C" : ""}`, t = xe(s.t).replace(/\t/g, "<text:tab/>").replace(/\n/g, "<text:line-break/>").replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`);
    const x = st ? `<text:span text:style-name="T${st}">${t}</text:span>` : t;
    return s.href ? `<text:a xlink:type="simple" xlink:href="${xe(s.href)}">${x}</text:a>` : x;
  };
  const used = new Set<string>(), run = (c: Span[]) => c.map((s) => (used.add(`${s.b ? "B" : ""}${s.i ? "I" : ""}${s.s ? "S" : ""}${s.code ? "C" : ""}`), span(s))).join("");
  const body = lists(bs, (b) => {
    if (b.k === "h") return `<text:h text:style-name="Heading_20_${b.level}" text:outline-level="${b.level}">${run(b.c)}</text:h>`;
    if (b.k === "p") return `<text:p text:style-name="Text_20_body">${run(b.c)}</text:p>`;
    if (b.k === "quote") return `<text:p text:style-name="Quotations">${run(b.c)}</text:p>`;
    if (b.k === "code") return b.text.split("\n").map((l) => `<text:p text:style-name="Preformatted_20_Text">${span({ t: l })}</text:p>`).join("");
    if (b.k === "hr") return '<text:p text:style-name="Horizontal_20_Line"/>';
    if (b.k === "table") return `<table:table><table:table-column table:number-columns-repeated="${b.rows[0].length}"/>${b.rows.map((r) => `<table:table-row>${r.map((c) => `<table:table-cell office:value-type="string"><text:p>${run(c)}</text:p></table:table-cell>`).join("")}</table:table-row>`).join("")}</table:table>`;
    return "";
  }, (b, inner) => `<text:list-item><text:p>${run(b.c)}</text:p>${inner}</text:list-item>`, (o) => `<text:list text:style-name="${o ? "LN" : "LB"}">`, () => "</text:list>");
  const auto = [...used].filter(Boolean).map((k) => `<style:style style:name="T${k}" style:family="text"><style:text-properties${k.includes("B") ? ' fo:font-weight="bold"' : ""}${k.includes("I") ? ' fo:font-style="italic"' : ""}${k.includes("S") ? ' style:text-line-through-style="solid"' : ""}${k.includes("C") ? ' style:font-name="Courier New"' : ""}/></style:style>`).join("");
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.2"';
  const styles = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ${NS}><office:styles>${[24, 20, 16, 14, 12, 12].map((sz, i) => `<style:style style:name="Heading_20_${i + 1}" style:display-name="Heading ${i + 1}" style:family="paragraph" style:default-outline-level="${i + 1}"><style:paragraph-properties fo:margin-top="0.4cm" fo:margin-bottom="0.2cm"/><style:text-properties fo:font-size="${sz}pt" fo:font-weight="bold"/></style:style>`).join("")}<style:style style:name="Text_20_body" style:display-name="Text body" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.25cm"/></style:style><style:style style:name="Quotations" style:family="paragraph"><style:paragraph-properties fo:margin-left="1cm"/><style:text-properties fo:font-style="italic"/></style:style><style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph"><style:text-properties style:font-name="Courier New" fo:font-family="'Courier New'" fo:font-size="10pt"/></style:style></office:styles></office:document-styles>`;
  return zipSync({
    mimetype: [strToU8("application/vnd.oasis.opendocument.text"), { level: 0 }],
    "META-INF/manifest.xml": strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>'),
    "content.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${NS}><office:automatic-styles>${auto}${LISTS}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
    "styles.xml": strToU8(styles),
  }, { mtime: new Date("2020-01-01T00:00:00Z") });
}

function toEpub(bs: Block[]) {
  const t = title(bs), xhtml = `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${xe(t)}</title></head><body>\n${toHtml(bs).replace(/<br>/g, "<br/>").replace(/<hr>/g, "<hr/>").replace(/<img ([^>]*[^/])>/g, "<img $1/>")}\n</body></html>`;
  const toc = bs.filter((b): b is Extract<Block, { k: "h" }> => b.k === "h" && b.level <= 2);
  return zipSync({
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8('<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    "OEBPS/content.opf": strToU8(`<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:utopia:${anchor(t)}</dc:identifier><dc:title>${xe(t)}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2020-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>`),
    "OEBPS/nav.xhtml": strToU8(`<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${xe(t)}</title></head><body><nav epub:type="toc"><ol>${(toc.length ? toc.map((h) => plain(h.c)) : [t]).map((x) => `<li><a href="ch1.xhtml#${anchor(x)}">${xe(x)}</a></li>`).join("")}</ol></nav></body></html>`),
    "OEBPS/ch1.xhtml": strToU8(xhtml),
  }, { mtime: new Date("2020-01-01T00:00:00Z") });
}

function toIpynb(bs: Block[]) {
  const cells: { cell_type: string; metadata: object; source: string[]; outputs?: []; execution_count?: null }[] = [];
  let md: Block[] = [];
  const flushMd = () => { if (md.length) cells.push({ cell_type: "markdown", metadata: {}, source: toMarkdown(md).trimEnd().split(/(?<=\n)/) }); md = []; };
  for (const b of bs) if (b.k === "code") (flushMd(), cells.push({ cell_type: "code", metadata: {}, source: b.text.split(/(?<=\n)/), outputs: [], execution_count: null })); else md.push(b);
  flushMd();
  return JSON.stringify({ cells, metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5 }, null, 1);
}
function readIpynb(s: string): Block[] {
  const nb = JSON.parse(s) as { cells: { cell_type: string; source: string | string[] }[] };
  return nb.cells.flatMap((c) => { const src = Array.isArray(c.source) ? c.source.join("") : c.source; return c.cell_type === "code" ? [{ k: "code" as const, lang: "python", text: src }] : readMarkdown(src); });
}

/** GitHub-style heading anchor. */
export const anchor = (t: string) => t.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

// ---------- Format plumbing ----------
const READ: Record<string, (b: Uint8Array) => Block[]> = {
  markdown: (b) => readMarkdown(str(b)), html: (b) => readHtml(str(b)), docx: readDocx, odt: readOdt, rtf: (b) => readRtf(cp1252.decode(b)),
  csv: (b) => [{ k: "table", rows: parseCsv(str(b).replace(/\n$/, "")).map((r) => r.map((c) => [{ t: c }])) }],
  tsv: (b) => [{ k: "table", rows: parseCsv(str(b).replace(/\n$/, ""), "\t").map((r) => r.map((c) => [{ t: c }])) }],
  ipynb: (b) => readIpynb(str(b)),
  txt: (b) => str(b).split(/\r?\n\s*\r?\n/).filter((p) => p.trim()).map((p) => ({ k: "p", c: [{ t: p.replace(/\r/g, "").trim() }] })),
};
READ.gfm = READ.commonmark = READ.markdown;
const EXT: Record<string, string> = { md: "markdown", markdown: "markdown", htm: "html", html: "html", xhtml: "html", docx: "docx", odt: "odt", rtf: "rtf", csv: "csv", tsv: "tsv", ipynb: "ipynb", txt: "txt", text: "txt" };
export function readAny(f: Bytes, from = "auto"): Block[] {
  let fmt = from === "auto" ? EXT[f.name.split(".").pop()?.toLowerCase() ?? ""] : from;
  if (!fmt) { const h = str(f.data.subarray(0, 512)); fmt = f.data[0] === 0x50 && f.data[1] === 0x4b ? (str(f.data).includes("word/document.xml") ? "docx" : "odt") : h.startsWith("{\\rtf") ? "rtf" : /^\s*</.test(h) ? "html" : "markdown"; }
  const r = READ[fmt];
  if (!r) throw new Error(`Can't read ${fmt} files`);
  return r(f.data);
}
const OUT: Record<string, [string, string, (bs: Block[]) => Uint8Array | string]> = {
  markdown: ["md", "text/markdown", WRITERS.markdown], gfm: ["md", "text/markdown", WRITERS.gfm], commonmark: ["md", "text/markdown", WRITERS.commonmark], html5: ["html", "text/html", WRITERS.html5],
  docx: ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", toDocx], odt: ["odt", "application/vnd.oasis.opendocument.text", toOdt], epub3: ["epub", "application/epub+zip", toEpub],
  rst: ["rst", "text/x-rst", WRITERS.rst], latex: ["tex", "application/x-tex", WRITERS.latex], org: ["org", "text/plain", WRITERS.org], mediawiki: ["wiki", "text/plain", WRITERS.mediawiki],
  textile: ["textile", "text/plain", WRITERS.textile], rtf: ["rtf", "application/rtf", (bs) => cp1252.encode(WRITERS.rtf(bs))], ipynb: ["ipynb", "application/x-ipynb+json", toIpynb],
  docbook5: ["xml", "application/docbook+xml", WRITERS.docbook5], typst: ["typ", "text/plain", WRITERS.typst], asciidoc: ["adoc", "text/plain", WRITERS.asciidoc], plain: ["txt", "text/plain", WRITERS.plain],
};
const writeAs = (bs: Block[], to: string, name: string) => { const [ext, mime, w] = OUT[to]; return file(`${stem(name)}.${ext}`, w(bs), mime); };

const MD = { name: "markdown", kind: "long" as const };
const HTML_IN = { name: "html", label: "HTML", kind: "long" as const };
const md = (i: Record<string, unknown>) => readMarkdown(String(i.markdown ?? ""));
const canon = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const has = (want: string[]) => (o: unknown) => { const b = o as Bytes; const t = b?.data ? (b.data[0] === 0x50 && b.data[1] === 0x4b ? Object.values(unzipSync(b.data)).map(str).join("") : str(b.data)) : String(o); return want.every((w) => t.includes(w)); };

export const tools: Tool[] = [
  tool({
    id: "text.markdown-to-html", name: "Markdown to HTML", summary: "Turn Markdown (with tables, code and lists) into a standalone web page.", group: "text",
    in: [MD, { name: "title", hint: "defaults to the first heading" }],
    run: (i) => { const bs = md(i), t = String(i.title || title(bs)); return file(`${anchor(t) || "document"}.html`, htmlPage(t, toHtml(bs)), "text/html"); },
    tests: [
      [{ markdown: "# Hi\n\nSome **bold** and [link](https://x.io).", title: "" }, file("hi.html", htmlPage("Hi", '<h1 id="hi">Hi</h1>\n<p>Some <strong>bold</strong> and <a href="https://x.io">link</a>.</p>'), "text/html")],
      [{ markdown: "- a\n  - b\n1. c", title: "T" }, has(["<ul>\n<li>a\n<ul>\n<li>b</li>\n</ul>\n</li>\n</ul>\n<ol>\n<li>c</li>\n</ol>", "<title>T</title>"])],
    ],
  }),
  tool({
    id: "markdown-preview", name: "Markdown Preview", summary: "Render Markdown to an HTML fragment you can paste or embed.", group: "text", in: [MD],
    run: (i) => toHtml(md(i)),
    tests: [
      [{ markdown: "## Title\n\n*it* `c<d>` ~~x~~\n\n| a | b |\n|---|---|\n| 1 | 2 |" }, '<h2 id="title">Title</h2>\n<p><em>it</em> <code>c&lt;d&gt;</code> <del>x</del></p>\n<table>\n<tr><th>a</th><th>b</th></tr>\n<tr><td>1</td><td>2</td></tr>\n</table>'],
      [{ markdown: "```js\nlet a = 1 < 2;\n```\n\n> quoted\n\n---" }, '<pre><code class="language-js">let a = 1 &lt; 2;</code></pre>\n<blockquote><p>quoted</p></blockquote>\n<hr>'],
    ],
  }),
  tool({
    id: "markdown-editor", name: "Markdown Editor", summary: "Tidy Markdown, add a table of contents, or number its headings.", group: "text",
    in: [MD, { name: "action", kind: "choice", options: ["tidy", "add table of contents", "number headings"], value: "tidy" }],
    run: (i) => {
      const bs = md(i);
      if (i.action === "number headings") {
        const n: number[] = [], min = Math.min(...bs.flatMap((b) => (b.k === "h" ? [b.level] : [])));
        for (const b of bs) if (b.k === "h") { const d = b.level - min; n.length = d + 1; n[d] = (n[d] ?? 0) + 1; for (let k = 0; k < d; k++) n[k] ||= 1; b.c = [{ t: `${n.join(".")}${d ? "" : "."} ` }, ...b.c.map((s) => (s === b.c[0] ? { ...s, t: s.t.replace(/^[\d.]+\s+/, "") } : s))]; }
      }
      if (i.action === "add table of contents") { const at = bs.findIndex((b) => b.k === "h") + 1; return toMarkdown([...bs.slice(0, at), ...readMarkdown(toc(bs.slice(at))), ...bs.slice(at)]); }
      return toMarkdown(bs);
    },
    tests: [
      [{ markdown: "Title\n=====\n* one\n* two\n\n\n\nText   here", action: "tidy" }, "# Title\n\n- one\n- two\n\nText   here\n"],
      [{ markdown: "# A\n## B\n## C\n# D", action: "number headings" }, "# 1. A\n\n## 1.1 B\n\n## 1.2 C\n\n# 2. D\n"],
      [{ markdown: "# Doc\n## Setup\n## Use it", action: "add table of contents" }, "# Doc\n\n- [Setup](#setup)\n- [Use it](#use-it)\n\n## Setup\n\n## Use it\n"],
    ],
  }),
  tool({
    id: "text.markdown-format", name: "Format Markdown", summary: "Normalise Markdown headings, lists, tables and emphasis; optionally rewrap paragraphs.", group: "text",
    in: [MD, { name: "wrap", kind: "choice", options: ["none", "auto", "preserve"], value: "none" }],
    run: (i) => toMarkdown(md(i), (i.wrap ?? "none") as "none"),
    tests: [
      [{ markdown: "Head\n---\n+ a\n+ b\n\n|x|y|\n|-|-|\n|1|22|\n\n__bold__ _it_\nnext line", wrap: "none" }, "## Head\n\n- a\n- b\n\n| x   | y   |\n| --- | --- |\n| 1   | 22  |\n\n**bold** *it* next line\n"],
      [{ markdown: "word ".repeat(20).trim(), wrap: "auto" }, `${"word ".repeat(16).trim()}\n${"word ".repeat(4).trim()}\n`],
    ],
  }),
  tool({
    id: "text.markdown-to-text", name: "Markdown to Plain Text", summary: "Strip Markdown syntax and keep the readable text.", group: "text", in: [MD],
    run: (i) => toPlain(md(i)),
    tests: [[{ markdown: "# Title\n\nSome **bold** [link](http://x).\n\n1. one\n2. two\n\n```\ncode *x*\n```" }, "Title\n\nSome bold link.\n\n1. one\n2. two\n\ncode *x*\n"], [{ markdown: "" }, "\n"]],
  }),
  tool({
    id: "text.markdown-toc", name: "Markdown Table of Contents", summary: "Build a nested, linked table of contents from Markdown headings.", group: "text", in: [MD],
    run: (i) => toc(md(i)),
    tests: [[{ markdown: "# Intro\n```\n# not a heading\n```\n## What's new?\n### Details\n## What's new?" }, "- [Intro](#intro)\n  - [What's new?](#whats-new)\n    - [Details](#details)\n  - [What's new?](#whats-new-1)"], [{ markdown: "no headings" }, ""]],
  }),
  tool({
    id: "markdown-link-extractor", name: "Markdown Link Extractor", summary: "List every link and image in Markdown, with its text.", group: "text", in: [MD],
    run: (i) => {
      const links: { text: string; url: string; image?: boolean }[] = [], walk = (c: Span[]) => c.forEach((s) => (s.img ? links.push({ text: s.t, url: s.img, image: true }) : s.href && !links.some((l) => l.url === s.href && l.text === s.t) && links.push({ text: s.t, url: s.href })));
      for (const b of md(i)) (b.k === "table" ? b.rows.flat() : "c" in b ? [b.c] : []).forEach((c) => walk(mergeLinks(c)));
      for (const m of String(i.markdown ?? "").matchAll(/^\s*\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+"[^"]*")?\s*$/gm)) links.push({ text: m[1], url: m[2] });
      return links;
    },
    tests: [
      [{ markdown: "See [Docs](https://d.io) and ![logo](img/l.png).\n\n- <https://a.b>\n\n[ref]: https://r.io" }, [{ text: "Docs", url: "https://d.io" }, { text: "logo", url: "img/l.png", image: true }, { text: "https://a.b", url: "https://a.b" }, { text: "ref", url: "https://r.io" }]],
      [{ markdown: "[**bold** link](u)" }, [{ text: "bold link", url: "u" }]],
    ],
  }),
  tool({
    id: "text.html-to-markdown", name: "HTML to Markdown", summary: "Convert an HTML page or snippet into clean GitHub-flavoured Markdown.", group: "text", in: [HTML_IN],
    run: (i) => toMarkdown(readHtml(String(i.html ?? "")), "none"),
    tests: [
      [{ html: "<html><head><title>x</title><style>p{}</style></head><body><h1>Hi &amp; bye</h1><p>A <b>bold</b> <a href='/u'>link</a><br>next</p><ul><li>one<ul><li>two</li></ul></li></ul></body></html>" }, "# Hi & bye\n\nA **bold** [link](/u) next\n\n- one\n  - two\n"],
      [{ html: "<pre><code class=\"language-py\">x = 1 &lt; 2\n</code></pre><table><tr><th>a</th></tr><tr><td>1</td></tr></table>" }, "```py\nx = 1 < 2\n```\n\n| a   |\n| --- |\n| 1   |\n"],
    ],
  }),
  tool({
    id: "text.html-to-text", name: "HTML to Plain Text", summary: "Strip tags, scripts and styles and keep the readable text.", group: "text", in: [HTML_IN],
    run: (i) => toPlain(readHtml(String(i.html ?? ""))),
    tests: [[{ html: "<script>evil()</script><h2>News</h2><p>Caf&eacute; &#8364;5 &nbsp;now</p><ol><li>a</li><li>b</li></ol>" }, "News\n\nCafé €5 \u00a0now\n\n1. a\n2. b\n"], [{ html: "<div>one</div><div>two</div>" }, "one\n\ntwo\n"]],
  }),
  tool({
    id: "text.pandoc-convert", name: "Convert Document", summary: "Convert between Markdown, HTML, DOCX, ODT, RTF, EPUB, LaTeX, reStructuredText, Org, AsciiDoc, Typst and more.", group: "text",
    in: [{ name: "file", kind: "file" }, { name: "from", kind: "choice", options: ["auto", "markdown", "gfm", "commonmark", "html", "docx", "odt", "rtf", "csv", "tsv", "ipynb"], value: "auto" }, { name: "to", kind: "choice", options: Object.keys(OUT), value: "html5" }],
    run: (i) => writeAs(readAny(i.file as Bytes, String(i.from ?? "auto")), String(i.to ?? "html5"), (i.file as Bytes).name),
    tests: [
      [{ file: file("a.md", "# T\n\nHello *you*."), from: "auto", to: "latex" }, has(["\\section{T}", "Hello \\emph{you}."])],
      [{ file: file("a.md", "# T\n\n- x **y**"), to: "docx" }, (o) => { const b = o as Bytes; const back = readAny(b); return b.name === "a.docx" && canon(back) === canon(readMarkdown("# T\n\n- x **y**")); }],
      [{ file: file("t.csv", 'a,b\n1,"x, y"\n'), to: "rst" }, file("t.rst", "= ====\na b\n= ====\n1 x, y\n= ====\n", "text/x-rst")],
      [{ file: file("a.md", "## Sub\n\n1. one\n\n> q"), to: "odt" }, (o) => canon(readAny(o as Bytes)) === canon(readMarkdown("## Sub\n\n1. one\n\n> q"))],
      [{ file: file("a.md", "# Hi\n\n**x**"), to: "epub3" }, has(["application/epub+zip", "<h1 id=\"hi\">Hi</h1>", "<strong>x</strong>"])],
    ],
  }),
  tool({
    id: "text.convert-document", name: "Convert Document", summary: "Convert between plain text, RTF, HTML, Word (DOCX), OpenDocument (ODT) and Markdown.", group: "text",
    in: [{ name: "file", kind: "file" }, { name: "format", kind: "choice", options: ["txt", "rtf", "html", "docx", "odt", "md"], value: "docx" }],
    run: (i) => writeAs(readAny(i.file as Bytes), ({ txt: "plain", html: "html5", md: "markdown" } as Record<string, string>)[i.format] ?? String(i.format ?? "docx"), (i.file as Bytes).name),
    tests: [
      [{ file: file("n.rtf", "{\\rtf1\\ansi{\\fonttbl{\\f0 Helvetica;}}{\\info{\\title X}}\\f0 Caf\\'e9 {\\b bold}\\par Line \\u8364? two\\par}"), format: "txt" }, file("n.txt", "Café bold\n\nLine € two\n", "text/plain")],
      [{ file: file("p.html", "<h1>T</h1><p>a <i>b</i></p>"), format: "rtf" }, (o) => { const b = o as Bytes; return b.name === "p.rtf" && canon(readAny(b)) === canon([{ k: "h", level: 1, c: [{ t: "T", b: true }] }, { k: "p", c: [{ t: "a " }, { t: "b", i: true }] }]); }],
      [{ file: file("w.txt", "Para one\nstill one\n\nPara two"), format: "html" }, has(["<p>Para one\nstill one</p>", "<p>Para two</p>"])],
    ],
  }),
  tool({
    id: "text.doc-info", name: "Document Info", summary: "Title, author, dates and word counts of a DOCX, ODT, RTF, HTML, Markdown or text file.", group: "text",
    in: [{ name: "file", kind: "file" }], run: (i) => docInfo(i.file as Bytes),
    tests: [
      [{ file: file("a.html", "<html><head><title>My Page</title><meta name=\"author\" content=\"Ann\"></head><body><p>one two three</p></body></html>") }, { format: "html", bytes: 115, title: "My Page", author: "Ann", paragraphs: 1, words: 3, characters: 13 }],
      [{ file: file("b.rtf", "{\\rtf1{\\info{\\title Plan}{\\author Bo}{\\creatim\\yr2024\\mo3\\dy5}}Hello world\\par}") }, { format: "rtf", bytes: 79, title: "Plan", author: "Bo", created: "2024-03-05", paragraphs: 1, words: 2, characters: 11 }],
      [{ file: file("c.docx", toDocx(readMarkdown("# A\n\nb c"))) }, (o) => { const r = o as Record<string, unknown>; return r.format === "docx" && r.words === 3 && r.paragraphs === 2; }],
    ],
  }),
];

const mergeLinks = (c: Span[]) => c.reduce<Span[]>((o, s) => (s.href && o.length && o[o.length - 1].href === s.href ? (o[o.length - 1] = { ...o[o.length - 1], t: o[o.length - 1].t + s.t }, o) : [...o, { ...s }]), []);

export function toc(bs: Block[]) {
  const hs = bs.filter((b): b is Extract<Block, { k: "h" }> => b.k === "h"), seen = new Map<string, number>(), min = Math.min(...hs.map((h) => h.level));
  return hs.map((h) => {
    const t = plain(h.c), a = anchor(t), n = seen.get(a) ?? 0;
    seen.set(a, n + 1);
    return `${"  ".repeat(h.level - min)}- [${t}](#${n ? `${a}-${n}` : a})`;
  }).join("\n");
}

function docInfo(f: Bytes): Record<string, unknown> {
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "", r: Record<string, unknown> = { format: EXT[ext] ?? ext, bytes: f.data.length };
  const tag = (x: X | undefined, n: string) => (x && find(x, n) ? text(find(x, n)!).trim() || undefined : undefined);
  if (r.format === "docx") {
    const z = unzip(f.data), core = z["docProps/core.xml"] && parseXml(str(z["docProps/core.xml"])), app = z["docProps/app.xml"] && parseXml(str(z["docProps/app.xml"]));
    Object.assign(r, { title: tag(core || undefined, "dc:title"), author: tag(core || undefined, "dc:creator"), lastModifiedBy: tag(core || undefined, "cp:lastModifiedBy"), created: tag(core || undefined, "dcterms:created"), modified: tag(core || undefined, "dcterms:modified"), pages: tag(app || undefined, "Pages") && Number(tag(app || undefined, "Pages")), application: tag(app || undefined, "Application") });
  } else if (r.format === "odt") {
    const z = unzip(f.data), meta = z["meta.xml"] && parseXml(str(z["meta.xml"])), stat = meta ? find(meta, "meta:document-statistic") : undefined;
    Object.assign(r, { title: tag(meta || undefined, "dc:title"), author: tag(meta || undefined, "meta:initial-creator") ?? tag(meta || undefined, "dc:creator"), created: tag(meta || undefined, "meta:creation-date"), modified: tag(meta || undefined, "dc:date"), pages: stat?.a["meta:page-count"] && Number(stat.a["meta:page-count"]), application: tag(meta || undefined, "meta:generator") });
  } else if (r.format === "html") {
    const h = str(f.data);
    Object.assign(r, { title: unent(h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1].trim() ?? "") || undefined, author: h.match(/<meta\s[^>]*name=["']author["'][^>]*>/i) && attr(h.match(/<meta\s[^>]*name=["']author["'][^>]*>/i)![0], "content") });
  } else if (r.format === "rtf") {
    const s = cp1252.decode(f.data), g = (k: string) => s.match(new RegExp(`\\{\\\\${k}\\s+([^}]*)\\}`))?.[1].trim(), d = s.match(/\{\\creatim\\yr(\d+)\\mo(\d+)\\dy(\d+)/);
    Object.assign(r, { title: g("title"), author: g("author"), created: d ? `${d[1]}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}` : undefined });
  }
  const bs = readAny(f), t = bs.map((b) => (b.k === "code" ? b.text : b.k === "table" ? b.rows.flat().map(plain).join(" ") : "c" in b ? plain(b.c) : "")).filter(Boolean);
  const body = t.join("\n");
  Object.assign(r, { paragraphs: t.length, words: body.split(/\s+/).filter(Boolean).length, characters: [...body.replace(/\n/g, "")].length });
  return Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}
