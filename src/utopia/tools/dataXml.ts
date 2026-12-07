// XML and HTML: a strict XML parser (well-formedness errors with line/column), a forgiving HTML parser,
// serializers, pretty/minify, XML⇄JSON, CSS selectors, and Apple property lists (XML, binary, OpenStep).
import { isObj, type Json } from "./dataLib";
import { b64 } from "./kit";

export type XEl = { type: "el"; name: string; attrs: Record<string, string>; kids: XNode[]; parent?: XEl };
export type XLeaf = { type: "text" | "cdata" | "comment" | "pi" | "doctype"; value: string; name?: string; parent?: XEl };
export type XNode = XEl | XLeaf;

const NAME = /^[A-Za-z_:À-￿][-A-Za-z0-9_:.·À-￿]*/;
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// Named HTML entities seen in real pages (the full table is 2000+; numeric references cover the rest).
const HTML_ENT: Record<string, string> = { ...ENT, nbsp: "\xa0", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„", bull: "•", middot: "·", deg: "°", times: "×", divide: "÷", euro: "€", pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶", laquo: "«", raquo: "»", frac12: "½", frac14: "¼", frac34: "¾", plusmn: "±", micro: "µ", iexcl: "¡", iquest: "¿", shy: "\xad", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", rArr: "⇒", lArr: "⇐", hearts: "♥", spades: "♠", clubs: "♣", diams: "♦", infin: "∞", ne: "≠", le: "≤", ge: "≥", minus: "−", prime: "′", Prime: "″", dagger: "†", Dagger: "‡", permil: "‰", sup1: "¹", sup2: "²", sup3: "³", ordf: "ª", ordm: "º", not: "¬", macr: "¯", acute: "´", cedil: "¸", uml: "¨", ensp: " ", emsp: " ", thinsp: " ", zwnj: "‌", zwj: "‍", lrm: "‎", rlm: "‏", alpha: "α", beta: "β", gamma: "γ", delta: "δ", pi: "π", sigma: "σ", omega: "ω", mu: "μ", lambda: "λ", theta: "θ", Agrave: "À", Aacute: "Á", Acirc: "Â", Atilde: "Ã", Auml: "Ä", Aring: "Å", AElig: "Æ", Ccedil: "Ç", Egrave: "È", Eacute: "É", Ecirc: "Ê", Euml: "Ë", Igrave: "Ì", Iacute: "Í", Icirc: "Î", Iuml: "Ï", Ntilde: "Ñ", Ograve: "Ò", Oacute: "Ó", Ocirc: "Ô", Otilde: "Õ", Ouml: "Ö", Oslash: "Ø", Ugrave: "Ù", Uacute: "Ú", Ucirc: "Û", Uuml: "Ü", Yacute: "Ý", szlig: "ß", agrave: "à", aacute: "á", acirc: "â", atilde: "ã", auml: "ä", aring: "å", aelig: "æ", ccedil: "ç", egrave: "è", eacute: "é", ecirc: "ê", euml: "ë", igrave: "ì", iacute: "í", icirc: "î", iuml: "ï", ntilde: "ñ", ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ouml: "ö", oslash: "ø", ugrave: "ù", uacute: "ú", ucirc: "û", uuml: "ü", yacute: "ý", yuml: "ÿ" };

const lineCol = (s: string, q: number) => { const b = s.slice(0, q).split("\n"); return `line ${b.length}, column ${b[b.length - 1].length + 1}`; };
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : "�");

export const el = (name: string, attrs: Record<string, string> = {}, kids: XNode[] = []): XEl => { const e: XEl = { type: "el", name, attrs, kids }; kids.forEach((k) => (k.parent = e)); return e; };
const push = (p: XEl, n: XNode) => { n.parent = p; p.kids.push(n); };

/** Strict XML 1.0 parse → a "#document" element. */
export function parseXml(src: string): XEl {
  const s = String(src ?? "").replace(/^﻿/, "").replace(/\r\n?/g, "\n"), len = s.length;
  const fail = (m: string, q: number): never => { throw new Error(`XML error at ${lineCol(s, q)}: ${m}`); };
  const ents: Record<string, string> = { ...ENT };
  const decode = (t: string, at: number) => t.replace(/&([^;\s&]*);?/g, (m, n: string, off: number) => {
    if (!m.endsWith(";")) fail("'&' must be escaped as &amp;", at + off);
    if (n[0] === "#") { const c = n[1] === "x" ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10); if (!Number.isFinite(c)) fail(`bad character reference &${n};`, at + off); return codePoint(c); }
    if (!(n in ents)) fail(`undefined entity &${n};`, at + off);
    return ents[n];
  });
  const doc = el("#document"), stack: XEl[] = [doc];
  let p = 0, root = false;
  while (p < len) {
    const top = stack[stack.length - 1];
    if (s[p] !== "<") {
      const e = s.indexOf("<", p), t = s.slice(p, e < 0 ? len : e);
      if (top === doc && t.trim()) fail("text outside the root element", p);
      if (top !== doc) { if (t.includes("]]>")) fail("']]>' not allowed in text", p + t.indexOf("]]>")); push(top, { type: "text", value: decode(t, p) }); }
      p = e < 0 ? len : e;
      continue;
    }
    if (s.startsWith("<!--", p)) {
      const e = s.indexOf("-->", p + 4); if (e < 0) fail("unclosed comment", p);
      const v = s.slice(p + 4, e); if (v.includes("--") || v.endsWith("-")) fail("'--' not allowed inside a comment", p);
      push(top, { type: "comment", value: v }); p = e + 3; continue;
    }
    if (s.startsWith("<![CDATA[", p)) {
      if (top === doc) fail("CDATA outside the root element", p);
      const e = s.indexOf("]]>", p); if (e < 0) fail("unclosed CDATA section", p);
      push(top, { type: "cdata", value: s.slice(p + 9, e) }); p = e + 3; continue;
    }
    if (s.startsWith("<?", p)) {
      const e = s.indexOf("?>", p); if (e < 0) fail("unclosed processing instruction", p);
      const body = s.slice(p + 2, e), name = (NAME.exec(body) ?? [""])[0];
      if (!name) fail("processing instruction needs a target", p);
      if (name.toLowerCase() === "xml" && (p > 0 || name !== "xml")) fail("the XML declaration must come first", p);
      if (name !== "xml") push(top, { type: "pi", name, value: body.slice(name.length).trim() });
      p = e + 2; continue;
    }
    if (s.startsWith("<!DOCTYPE", p)) {
      if (root || top !== doc) fail("DOCTYPE must come before the root element", p);
      let q = p + 9, depth = 0;
      for (; q < len; q++) { if (s[q] === "[") depth++; else if (s[q] === "]") depth--; else if (s[q] === ">" && depth <= 0) break; }
      if (q >= len) fail("unclosed DOCTYPE", p);
      const body = s.slice(p, q + 1);
      for (const m of body.matchAll(/<!ENTITY\s+([^\s%]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)) ents[m[1]] = m[2] ?? m[3];
      push(top, { type: "doctype", value: body.slice(2, -1) }); p = q + 1; continue;
    }
    if (s[p + 1] === "/") {
      const m = /^<\/([^\s>]+)\s*>/.exec(s.slice(p, p + 300));
      if (!m) fail("malformed end tag", p);
      if (top === doc) fail(`unexpected end tag </${m![1]}>`, p);
      if (m![1] !== top.name) fail(`end tag </${m![1]}> doesn't match <${top.name}>`, p);
      stack.pop(); p += m![0].length; continue;
    }
    const nm = NAME.exec(s.slice(p + 1, p + 300));
    if (!nm) fail("'<' must be escaped as &lt; or start a tag", p);
    if (top === doc && root) fail("only one root element is allowed", p);
    const name = nm![0], attrs: Record<string, string> = {};
    let q = p + 1 + name.length;
    for (;;) {
      const sp = /^\s*/.exec(s.slice(q, q + 200))![0].length;
      q += sp;
      if (s.startsWith("/>", q) || s[q] === ">") break;
      if (q >= len) fail(`unclosed start tag <${name}>`, p);
      if (!sp) fail("whitespace required between attributes", q);
      const an = NAME.exec(s.slice(q, q + 300));
      if (!an) fail(`bad attribute in <${name}>`, q);
      q += an![0].length;
      const eq = /^\s*=\s*/.exec(s.slice(q, q + 100));
      if (!eq) fail(`attribute "${an![0]}" needs a value`, q);
      q += eq![0].length;
      const qc = s[q];
      if (qc !== '"' && qc !== "'") fail(`attribute "${an![0]}" value must be quoted`, q);
      const e = s.indexOf(qc, q + 1); if (e < 0) fail("unclosed attribute value", q);
      const raw = s.slice(q + 1, e);
      if (raw.includes("<")) fail("'<' not allowed in attribute values", q);
      if (an![0] in attrs) fail(`duplicate attribute "${an![0]}"`, q);
      attrs[an![0]] = decode(raw, q + 1).replace(/[\t\n]/g, " ");
      q = e + 1;
    }
    const e = el(name, attrs);
    push(top, e);
    if (top === doc) root = true;
    if (s[q] === "/") q += 2;
    else { q++; stack.push(e); }
    p = q;
  }
  if (stack.length > 1) fail(`<${stack[stack.length - 1].name}> is never closed`, len);
  if (!root) fail("no root element", len);
  return doc;
}

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const RAW = new Set(["script", "style", "textarea", "title"]);
const CLOSES_P = new Set("address article aside blockquote details div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr main menu nav ol p pre section table ul".split(" "));
// Opening one of these closes the nearest open element of the listed names (and everything inside it).
const IMPLIED: Record<string, string[]> = { li: ["li"], dt: ["dt", "dd"], dd: ["dt", "dd"], tr: ["tr"], td: ["td", "th"], th: ["td", "th"], option: ["option"], thead: ["thead", "tbody", "tfoot"], tbody: ["thead", "tbody", "tfoot"], tfoot: ["thead", "tbody"] };
const SCOPE = new Set(["ul", "ol", "table", "dl", "select", "body", "html"]);

const decodeHtml = (t: string) => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (m, n: string) => (n[0] === "#" ? codePoint(n[1] === "x" || n[1] === "X" ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10)) : HTML_ENT[n] ?? m));

/** Forgiving HTML parse (like a browser: implied end tags, void and raw-text elements, unquoted attributes). */
export function parseHtml(src: string): XEl {
  const s = String(src ?? "").replace(/\r\n?/g, "\n"), len = s.length, doc = el("#document"), stack: XEl[] = [doc];
  const top = () => stack[stack.length - 1];
  const closeTo = (i: number) => { stack.length = i; };
  const openIndex = (names: string[], stopAtScope = true) => { for (let i = stack.length - 1; i > 0; i--) { if (names.includes(stack[i].name)) return i; if (stopAtScope && SCOPE.has(stack[i].name)) return -1; } return -1; };
  let p = 0;
  while (p < len) {
    if (s[p] !== "<") { const e = s.indexOf("<", p + 1), t = s.slice(p, e < 0 ? len : e); push(top(), { type: "text", value: decodeHtml(t) }); p = e < 0 ? len : e; continue; }
    if (s.startsWith("<!--", p)) { const e = s.indexOf("-->", p + 4); push(top(), { type: "comment", value: s.slice(p + 4, e < 0 ? len : e) }); p = e < 0 ? len : e + 3; continue; }
    if (/^<![a-z]/i.test(s.slice(p, p + 3))) { const e = s.indexOf(">", p); push(top(), { type: "doctype", value: s.slice(p + 2, e < 0 ? len : e) }); p = e < 0 ? len : e + 1; continue; }
    if (s[p + 1] === "?") { const e = s.indexOf(">", p); p = e < 0 ? len : e + 1; continue; }
    const end = /^<\/([A-Za-z][^\s/>]*)[^>]*>/.exec(s.slice(p, p + 300));
    if (end) {
      const n = end[1].toLowerCase(), i = openIndex([n], false);
      if (i > 0) closeTo(i);
      p += end[0].length; continue;
    }
    const st = /^<([A-Za-z][^\s/>]*)/.exec(s.slice(p, p + 300));
    if (!st) { push(top(), { type: "text", value: "<" }); p++; continue; }
    const name = st[1].toLowerCase(), attrs: Record<string, string> = {};
    let q = p + st[0].length;
    for (;;) {
      while (/[\s/]/.test(s[q] ?? "") && !(s[q] === "/" && s[q + 1] === ">")) q++;
      if (q >= len || s[q] === ">" || s.startsWith("/>", q)) break;
      const an = /^[^\s/>=]+/.exec(s.slice(q))![0];
      q += an.length;
      let v = "";
      const eq = /^\s*=\s*/.exec(s.slice(q, q + 50));
      if (eq) {
        q += eq[0].length;
        if (s[q] === '"' || s[q] === "'") { const e = s.indexOf(s[q], q + 1); v = s.slice(q + 1, e < 0 ? len : e); q = e < 0 ? len : e + 1; }
        else { const m = /^[^\s>]*/.exec(s.slice(q))![0]; v = m; q += m.length; }
      }
      const k = an.toLowerCase();
      if (!(k in attrs)) attrs[k] = decodeHtml(v);
    }
    const selfClose = s.startsWith("/>", q);
    p = q + (selfClose ? 2 : 1);
    if (name === "p" || CLOSES_P.has(name)) { const i = openIndex(["p"]); if (i > 0) closeTo(i); }
    if (IMPLIED[name]) { const i = openIndex(IMPLIED[name]); if (i > 0) closeTo(i); }
    const e = el(name, attrs);
    push(top(), e);
    if (VOID.has(name) || selfClose) continue;
    if (RAW.has(name)) {
      const m = new RegExp(`</${name}\\s*>`, "i").exec(s.slice(p)), body = s.slice(p, m ? p + m.index : len);
      if (body) push(e, { type: "text", value: name === "textarea" || name === "title" ? decodeHtml(body) : body });
      p = m ? p + m.index + m[0].length : len;
      continue;
    }
    stack.push(e);
  }
  return doc;
}

export const escText = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escAttr = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const attrStr = (a: Record<string, string>, html: boolean) => Object.entries(a).map(([k, v]) => (html && v === "" ? ` ${k}` : ` ${k}="${escAttr(v)}"`)).join("");

/** Serialize a node as written (no added whitespace). */
export function serialize(n: XNode, html = false): string {
  if (n.type === "text") return html && n.parent && RAW.has(n.parent.name) && n.parent.name !== "textarea" && n.parent.name !== "title" ? n.value : escText(n.value);
  if (n.type === "cdata") return `<![CDATA[${n.value}]]>`;
  if (n.type === "comment") return `<!--${n.value}-->`;
  if (n.type === "pi") return `<?${n.name}${n.value ? " " + n.value : ""}?>`;
  if (n.type !== "el") return `<!${n.value}>`;
  if (n.name === "#document") return n.kids.map((k) => serialize(k, html)).join("");
  const inner = n.kids.map((k) => serialize(k, html)).join("");
  if (html) return VOID.has(n.name) ? `<${n.name}${attrStr(n.attrs, true)}>` : `<${n.name}${attrStr(n.attrs, true)}>${inner}</${n.name}>`;
  return inner ? `<${n.name}${attrStr(n.attrs, false)}>${inner}</${n.name}>` : `<${n.name}${attrStr(n.attrs, false)}/>`;
}

const preserve = (e: XEl | undefined): boolean => !!e && (e.attrs["xml:space"] === "preserve" || (e.attrs["xml:space"] !== "default" && preserve(e.parent)));

/** Pretty-print XML: one element per line; elements holding text (or mixed content) stay on one line. */
export function formatXml(doc: XEl, ind = "  ", decl = true): string {
  const out: string[] = [];
  const walk = (n: XNode, d: number) => {
    const pad = ind.repeat(d);
    if (n.type === "text") { if (n.value.trim()) out.push(pad + escText(n.value.trim())); return; }
    if (n.type !== "el") { out.push(pad + serialize(n)); return; }
    const kids = n.kids.filter((k) => !(k.type === "text" && !k.value.trim()));
    const mixed = n.kids.some((k) => (k.type === "text" && k.value.trim()) || k.type === "cdata");
    if (!kids.length) out.push(`${pad}<${n.name}${attrStr(n.attrs, false)}/>`);
    else if (mixed || preserve(n)) out.push(pad + serialize(n));
    else { out.push(`${pad}<${n.name}${attrStr(n.attrs, false)}>`); kids.forEach((k) => walk(k, d + 1)); out.push(`${pad}</${n.name}>`); }
  };
  doc.kids.forEach((k) => walk(k, 0));
  return (decl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : "") + out.join("\n") + "\n";
}

/** Remove whitespace-only text between tags (and optionally comments). */
export function minifyXml(doc: XEl, dropComments = false): string {
  const strip = (e: XEl) => {
    if (preserve(e)) return;
    e.kids = e.kids.filter((k) => !(k.type === "text" && !k.value.trim() && e.kids.length > 1) && !(dropComments && k.type === "comment"));
    if (e.name === "#document") e.kids = e.kids.filter((k) => k.type !== "text");
    e.kids.forEach((k) => k.type === "el" && strip(k));
  };
  strip(doc);
  return serialize(doc);
}

const INLINE = new Set("a abbr b bdi bdo br button cite code data del dfn em i img input ins kbd label mark meter output q s samp select small span strong sub sup time u var wbr".split(" "));

/** Indent HTML; inline content stays on one line, pre/script/style/textarea are kept verbatim. */
export function formatHtml(doc: XEl, ind = "  "): string {
  const out: string[] = [];
  const open = (e: XEl) => `<${e.name}${attrStr(e.attrs, true)}>`;
  const inlineOnly = (e: XEl): boolean => e.kids.every((k) => k.type === "text" || k.type === "comment" || (k.type === "el" && INLINE.has(k.name) && inlineOnly(k)));
  const flat = (n: XNode): string => (n.type === "el" ? (VOID.has(n.name) ? open(n) : `${open(n)}${n.kids.map(flat).join("")}</${n.name}>`) : n.type === "text" ? escText(n.value).replace(/\s+/g, " ") : serialize(n, true));
  const walk = (n: XNode, d: number) => {
    const pad = ind.repeat(d);
    if (n.type === "text") { const t = escText(n.value).replace(/\s+/g, " ").trim(); if (t) out.push(pad + t); return; }
    if (n.type !== "el") { out.push(pad + serialize(n, true)); return; }
    if (VOID.has(n.name)) { out.push(pad + open(n)); return; }
    if (n.name === "pre" || RAW.has(n.name)) { out.push(pad + serialize(n, true)); return; }
    if (inlineOnly(n)) { out.push(pad + flat(n).replace(/>\s+/, ">").replace(/\s+<\/(?!.*<\/)/, "</")); return; }
    out.push(pad + open(n));
    n.kids.forEach((k) => walk(k, d + 1));
    out.push(`${pad}</${n.name}>`);
  };
  doc.kids.forEach((k) => walk(k, 0));
  return out.join("\n") + "\n";
}

export const textOf = (n: XNode): string => (n.type === "el" ? n.kids.map(textOf).join("") : n.type === "text" || n.type === "cdata" ? n.value : "");
export const elements = (e: XEl, out: XEl[] = []): XEl[] => { for (const k of e.kids) if (k.type === "el") { out.push(k); elements(k, out); } return out; };
export const rootOf = (doc: XEl) => doc.kids.find((k): k is XEl => k.type === "el");

/** XML → JSON: attributes as "@name", text as "#text" (or a plain string), repeated children as arrays. */
export function xmlToJson(doc: XEl, prefix = "@"): Json {
  const conv = (e: XEl): Json => {
    const o: Record<string, Json> = {}, lists = new Set<string>();
    for (const [k, v] of Object.entries(e.attrs)) o[prefix + k] = v;
    let text = "";
    for (const k of e.kids) {
      if (k.type === "text" || k.type === "cdata") text += k.value;
      else if (k.type === "el") {
        const v = conv(k);
        if (lists.has(k.name)) (o[k.name] as Json[]).push(v);
        else if (k.name in o) { o[k.name] = [o[k.name], v]; lists.add(k.name); }
        else o[k.name] = v;
      }
    }
    const t = text.trim();
    if (!Object.keys(o).length) return t;
    if (t) o["#text"] = t;
    return o;
  };
  const r = rootOf(doc)!;
  return { [r.name]: conv(r) };
}

const xmlName = (k: string) => { const n = k.replace(/[^-A-Za-z0-9_.:À-￿]/g, "_"); return /^[A-Za-z_:À-￿]/.test(n) ? n : "_" + n; };
/** JSON → XML; inverse of xmlToJson. A single-key object becomes the root, otherwise it's wrapped in <root>. */
export function jsonToXml(v: Json, rootName = "", prefix = "@", ind = "  "): string {
  const build = (name: string, x: Json): XNode[] => {
    if (Array.isArray(x)) return x.flatMap((it) => build(name, it));
    const e = el(xmlName(name));
    if (isObj(x)) for (const [k, c] of Object.entries(x)) {
      if (k.startsWith(prefix) && k.length > prefix.length && !isObj(c) && !Array.isArray(c)) e.attrs[xmlName(k.slice(prefix.length))] = c === null ? "" : String(c);
      else if (k === "#text") push(e, { type: "text", value: c === null ? "" : String(c) });
      else build(k, c).forEach((n) => push(e, n));
    }
    else if (x !== null) push(e, { type: "text", value: String(x) });
    return [e];
  };
  const doc = el("#document");
  if (!rootName && isObj(v) && Object.keys(v).length === 1 && !Array.isArray(Object.values(v)[0])) { const [k, x] = Object.entries(v)[0]; build(k, x).forEach((n) => push(doc, n)); }
  else build(rootName || "root", Array.isArray(v) ? { item: v } : v).forEach((n) => push(doc, n));
  return formatXml(doc, ind);
}

// ---- CSS selectors ----
type Compound = { tag?: string; id?: string; classes: string[]; attrs: [string, string, string, boolean][]; pseudos: [string, string][] };
type Complex = { parts: Compound[]; combs: string[] };

function parseSelector(sel: string): Complex[] {
  const s = sel.trim();
  let p = 0;
  const fail = (): never => { throw new Error(`Can't read selector at "${s.slice(p)}"`); };
  const ident = () => { const m = /^(?:\\.|[-\w -￿])+/.exec(s.slice(p)); if (!m) fail(); p += m![0].length; return m![0].replace(/\\(.)/g, "$1"); };
  const groups: Complex[] = [];
  let cur: Complex = { parts: [], combs: [] };
  for (;;) {
    const c: Compound = { classes: [], attrs: [], pseudos: [] };
    if (s[p] === "*") p++;
    else if (/[-\w]/.test(s[p] ?? "")) c.tag = ident().toLowerCase();
    for (;;) {
      if (s[p] === "#") { p++; c.id = ident(); }
      else if (s[p] === ".") { p++; c.classes.push(ident()); }
      else if (s[p] === "[") {
        const m = /^\[\s*([^\s~|^$*!=\]]+)\s*(?:([~|^$*!]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*))\s*(i)?\s*)?\]/.exec(s.slice(p));
        if (!m) fail();
        c.attrs.push([m![1].toLowerCase(), m![2] ?? "", m![3] ?? m![4] ?? m![5] ?? "", !!m![6]]); p += m![0].length;
      } else if (s[p] === ":") {
        p++; if (s[p] === ":") p++;
        const name = ident().toLowerCase();
        let arg = "";
        if (s[p] === "(") { let d = 0, q = p; for (; q < s.length; q++) { if (s[q] === "(") d++; else if (s[q] === ")" && --d === 0) break; } arg = s.slice(p + 1, q).trim(); p = q + 1; }
        c.pseudos.push([name, arg]);
      } else break;
    }
    cur.parts.push(c);
    const m = /^\s*([>+~,])\s*|^\s+/.exec(s.slice(p));
    if (!m || p >= s.length) { if (p < s.length) fail(); groups.push(cur); return groups; }
    p += m[0].length;
    if (m[1] === ",") { groups.push(cur); cur = { parts: [], combs: [] }; }
    else cur.combs.push(m[1] ?? " ");
  }
}

const siblings = (e: XEl) => (e.parent ? e.parent.kids.filter((k): k is XEl => k.type === "el") : [e]);
function nth(arg: string, i: number) { // i is 1-based
  const a = arg.replace(/\s/g, "").toLowerCase();
  if (a === "odd") return i % 2 === 1;
  if (a === "even") return i % 2 === 0;
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(a);
  if (!m) return i === +a;
  const A = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : +m[1], B = +(m[2] ?? 0);
  return A === 0 ? i === B : (i - B) / A >= 0 && Number.isInteger((i - B) / A);
}

function matchCompound(e: XEl, c: Compound): boolean {
  if (c.tag && e.name.toLowerCase() !== c.tag) return false;
  if (c.id !== undefined && e.attrs.id !== c.id) return false;
  const cls = (e.attrs.class ?? "").split(/\s+/);
  if (c.classes.some((k) => !cls.includes(k))) return false;
  for (const [n, op, v0, ci] of c.attrs) {
    const raw = e.attrs[n];
    if (raw === undefined) return false;
    const [a, v] = ci ? [raw.toLowerCase(), v0.toLowerCase()] : [raw, v0];
    if (op === "=" && a !== v) return false;
    if (op === "!=" && a === v) return false;
    if (op === "~=" && !a.split(/\s+/).includes(v)) return false;
    if (op === "|=" && a !== v && !a.startsWith(v + "-")) return false;
    if (op === "^=" && (!v || !a.startsWith(v))) return false;
    if (op === "$=" && (!v || !a.endsWith(v))) return false;
    if (op === "*=" && (!v || !a.includes(v))) return false;
  }
  for (const [name, arg] of c.pseudos) {
    const sib = siblings(e), i = sib.indexOf(e), same = sib.filter((x) => x.name === e.name), j = same.indexOf(e);
    const ok =
      name === "first-child" ? i === 0 : name === "last-child" ? i === sib.length - 1 : name === "only-child" ? sib.length === 1 :
      name === "nth-child" ? nth(arg, i + 1) : name === "nth-last-child" ? nth(arg, sib.length - i) :
      name === "first-of-type" ? j === 0 : name === "last-of-type" ? j === same.length - 1 : name === "only-of-type" ? same.length === 1 :
      name === "nth-of-type" ? nth(arg, j + 1) : name === "nth-last-of-type" ? nth(arg, same.length - j) :
      name === "empty" ? !e.kids.some((k) => k.type === "el" || (k.type === "text" && k.value)) :
      name === "root" ? e.parent?.name === "#document" :
      name === "not" ? !matches(e, parseSelector(arg)) :
      name === "is" || name === "where" ? matches(e, parseSelector(arg)) :
      name === "has" ? elements(e).some((d) => matches(d, parseSelector(arg))) :
      name === "contains" ? textOf(e).includes(arg.replace(/^["']|["']$/g, "")) :
      name === "checked" ? "checked" in e.attrs || "selected" in e.attrs :
      name === "disabled" ? "disabled" in e.attrs :
      (() => { throw new Error(`Unsupported pseudo-class :${name}`); })();
    if (!ok) return false;
  }
  return true;
}

function matchComplex(e: XEl, x: Complex, k = x.parts.length - 1): boolean {
  if (!matchCompound(e, x.parts[k])) return false;
  if (k === 0) return true;
  const comb = x.combs[k - 1];
  if (comb === ">") return !!e.parent && e.parent.name !== "#document" && matchComplex(e.parent, x, k - 1);
  if (comb === " ") { for (let a = e.parent; a && a.name !== "#document"; a = a.parent) if (matchComplex(a, x, k - 1)) return true; return false; }
  const sib = siblings(e), i = sib.indexOf(e);
  if (comb === "+") return i > 0 && matchComplex(sib[i - 1], x, k - 1);
  return sib.slice(0, i).some((s) => matchComplex(s, x, k - 1));
}
const matches = (e: XEl, g: Complex[]) => g.some((x) => matchComplex(e, x));

/** Elements matching a CSS selector, in document order. */
export const select = (doc: XEl, sel: string) => { const g = parseSelector(sel); return elements(doc).filter((e) => matches(e, g)); };

/** Resolve a link against a base URL (RFC 3986, enough for web pages). */
export function resolveUrl(href: string, base: string): string {
  if (!base || /^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  const m = /^([a-z][a-z0-9+.-]*:)?(\/\/[^/?#]*)?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(base)!;
  const [, scheme = "", auth = "", path = "", query = ""] = m;
  if (href.startsWith("//")) return scheme + href;
  if (href.startsWith("#")) return scheme + auth + path + query + href;
  if (href.startsWith("?")) return scheme + auth + path + href;
  const [hp, rest = ""] = /^([^?#]*)(.*)$/.exec(href)!.slice(1);
  const joined = hp.startsWith("/") ? hp : path.replace(/[^/]*$/, "") + hp;
  const segs: string[] = [];
  for (const sg of joined.split("/")) { if (sg === "..") { if (segs.length > 1) segs.pop(); } else if (sg !== ".") segs.push(sg); }
  if (/\/\.\.?$/.test(joined) || joined === "." || joined === "..") segs.push("");
  let res = segs.join("/");
  if (auth && !res.startsWith("/")) res = "/" + res;
  return scheme + auth + res + rest;
}

// ---- Property lists ----
export function parsePlist(data: Uint8Array): Json {
  if (new TextDecoder().decode(data.subarray(0, 8)) === "bplist00") return binaryPlist(data);
  const text = new TextDecoder().decode(data).replace(/^﻿/, "").trim();
  return text.startsWith("<") ? xmlPlist(parseXml(text)) : openStepPlist(text);
}

function xmlPlist(doc: XEl): Json {
  const kids = (e: XEl) => e.kids.filter((k): k is XEl => k.type === "el");
  const conv = (e: XEl): Json => {
    const t = textOf(e);
    switch (e.name) {
      case "dict": { const o: Record<string, Json> = {}, k = kids(e); for (let i = 0; i < k.length; i += 2) { if (k[i].name !== "key") throw new Error("Plist dict: expected <key>"); o[textOf(k[i])] = k[i + 1] ? conv(k[i + 1]) : null; } return o; }
      case "array": return kids(e).map(conv);
      case "string": case "date": return t;
      case "integer": return parseInt(t, 10);
      case "real": return parseFloat(t);
      case "true": return true;
      case "false": return false;
      case "data": return t.replace(/\s+/g, "");
      default: throw new Error(`Unknown plist element <${e.name}>`);
    }
  };
  const r = rootOf(doc);
  if (!r) throw new Error("Empty plist");
  const top = r.name === "plist" ? kids(r)[0] : r;
  return top ? conv(top) : null;
}

function binaryPlist(b: Uint8Array): Json {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), t = b.length - 32;
  if (t < 8) throw new Error("Truncated binary plist");
  const offSize = b[t + 6], refSize = b[t + 7], uint = (at: number, n: number) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
  const count = uint(t + 8, 8), top = uint(t + 16, 8), table = uint(t + 24, 8), int64 = (at: number) => dv.getInt32(at) * 4294967296 + dv.getUint32(at + 4);
  const offsets = Array.from({ length: count }, (_, i) => uint(table + i * offSize, offSize));
  const seen = new Set<number>();
  const obj = (ref: number): Json => {
    if (ref >= count) throw new Error("Bad object reference in plist");
    if (seen.has(ref)) throw new Error("Circular reference in plist");
    seen.add(ref);
    try {
      let at = offsets[ref];
      const m = b[at], hi = m >> 4, lo = m & 15;
      const size = (): number => { if (lo !== 15) return lo; const im = b[at + 1], n = 1 << (im & 15), v = uint(at + 2, n); at += 1 + n; return v; };
      if (m === 0x00) return null;
      if (m === 0x08) return false;
      if (m === 0x09) return true;
      if (hi === 1) { const n = 1 << lo; return n === 8 ? int64(at + 1) : n === 16 ? int64(at + 9) : uint(at + 1, n); }
      if (hi === 2) return lo === 2 ? dv.getFloat32(at + 1) : dv.getFloat64(at + 1);
      if (m === 0x33) return new Date(Date.UTC(2001, 0, 1) + dv.getFloat64(at + 1) * 1000).toISOString();
      if (hi === 4) { const n = size(); return b64(b.subarray(at + 1, at + 1 + n)); }
      if (hi === 5) { const n = size(); return String.fromCharCode(...b.subarray(at + 1, at + 1 + n)); }
      if (hi === 6) { const n = size(); let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(at + 1 + i * 2)); return s; }
      if (hi === 7) { const n = size(); return new TextDecoder().decode(b.subarray(at + 1, at + 1 + n)); }
      if (hi === 8) return { UID: uint(at + 1, lo + 1) };
      if (hi === 0xa || hi === 0xc) { const n = size(); return Array.from({ length: n }, (_, i) => obj(uint(at + 1 + i * refSize, refSize))); }
      if (hi === 0xd) { const n = size(), o: Record<string, Json> = {}; for (let i = 0; i < n; i++) o[String(obj(uint(at + 1 + i * refSize, refSize)))] = obj(uint(at + 1 + (n + i) * refSize, refSize)); return o; }
      throw new Error(`Unknown plist object type 0x${m.toString(16)}`);
    } finally { seen.delete(ref); }
  };
  return obj(top);
}

function openStepPlist(s: string): Json {
  let p = 0;
  const fail = (m: string): never => { throw new Error(`Plist error at ${lineCol(s, p)}: ${m}`); };
  const skip = () => { for (;;) { while (/\s/.test(s[p] ?? "")) p++; if (s.startsWith("//", p)) { while (p < s.length && s[p] !== "\n") p++; } else if (s.startsWith("/*", p)) { const e = s.indexOf("*/", p); p = e < 0 ? s.length : e + 2; } else return; } };
  const val = (): Json => {
    skip();
    const c = s[p];
    if (c === "{") { p++; const o: Record<string, Json> = {}; for (;;) { skip(); if (s[p] === "}") { p++; return o; } const k = String(val()); skip(); if (s[p++] !== "=") fail("expected ="); o[k] = val(); skip(); if (s[p] === ";") p++; else if (s[p] !== "}") fail("expected ;"); } }
    if (c === "(") { p++; const a: Json[] = []; for (;;) { skip(); if (s[p] === ")") { p++; return a; } a.push(val()); skip(); if (s[p] === ",") p++; else if (s[p] !== ")") fail("expected , or )"); } }
    if (c === "<") { const e = s.indexOf(">", p); const h = s.slice(p + 1, e).replace(/\s/g, ""); p = e + 1; return b64(Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16))); }
    if (c === '"' || c === "'") { let o = ""; p++; while (p < s.length && s[p] !== c) { if (s[p] === "\\") { const e = s[++p]; o += e === "n" ? "\n" : e === "t" ? "\t" : e; p++; } else o += s[p++]; } p++; return o; }
    const m = /^[\w.$/:+-]+/.exec(s.slice(p));
    if (!m) fail("unexpected character");
    p += m![0].length; return m![0];
  };
  const v = val();
  skip();
  if (p < s.length) fail("unexpected content after the property list");
  return v;
}

