// XML and HTML: a strict XML parser (well-formedness errors with line/column), a forgiving HTML parser,
// serializers, pretty/minify, XML⇄JSON, CSS selectors, and Apple property lists (XML, binary, OpenStep).
import { selectAll, type Options } from "css-select";
import { ElementType, parseDocument } from "htmlparser2";
import { isTag, type AnyNode } from "domhandler";
import { isObj, type Json } from "./dataLib";
import { b64 } from "./kit";

export type XEl = { type: "el"; name: string; attrs: Record<string, string>; kids: XNode[]; parent?: XEl };
export type XLeaf = { type: "text" | "cdata" | "comment" | "pi" | "doctype"; value: string; name?: string; parent?: XEl };
export type XNode = XEl | XLeaf;

const NAME = /^[A-Za-z_:À-￿][-A-Za-z0-9_:.·À-￿]*/;
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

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

/** Forgiving HTML parse (htmlparser2: implied end tags, void and raw-text elements, unquoted attributes, all entities). */
export function parseHtml(src: string): XEl {
  const conv = (n: AnyNode, parent: XEl): void => {
    if (n.type === ElementType.Text) push(parent, { type: "text", value: n.data });
    else if (n.type === ElementType.Comment) push(parent, { type: "comment", value: n.data });
    else if (n.type === ElementType.Directive) { const d = n.data; if (d[0] === "!") push(parent, { type: "doctype", value: d.slice(1) }); }
    else if (isTag(n)) { const e = el(n.name, { ...n.attribs }); push(parent, e); n.children.forEach((c) => conv(c, e)); }
  };
  const doc = el("#document");
  parseDocument(String(src ?? "").replace(/\r\n?/g, "\n")).children.forEach((c) => conv(c, doc));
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

// ---- CSS selectors (css-select over this file's tree) ----
const isEl = (n: XNode): n is XEl => n.type === "el";
const findAll = (test: (e: XEl) => boolean, ns: XNode[]): XEl[] => ns.filter(isEl).flatMap((e) => [...(test(e) ? [e] : []), ...findAll(test, e.kids)]);
const adapter: NonNullable<Options<XNode, XEl>["adapter"]> = {
  isTag: isEl, getName: (e) => e.name.toLowerCase(), getChildren: (n) => (isEl(n) ? n.kids : []), getParent: (e) => (e.parent?.name === "#document" ? null : e.parent ?? null),
  getSiblings: (n) => n.parent?.kids ?? [n], getText: textOf, getAttributeValue: (e, a) => e.attrs[a], hasAttrib: (e, a) => a in e.attrs,
  removeSubsets: (ns) => ns.filter((n) => !ns.some((m) => m !== n && isEl(m) && elements(m).includes(n as XEl))),
  findAll, findOne: (test, ns) => findAll(test, ns)[0] ?? null, existsOne: (test, ns) => findAll(test, ns).length > 0,
};
const pseudos = { checked: (e: XEl) => "checked" in e.attrs || "selected" in e.attrs, root: (e: XEl) => e.parent?.name === "#document" };

/** Elements matching a CSS selector, in document order. */
export const select = (doc: XEl, sel: string): XEl[] => selectAll(sel, doc, { adapter, pseudos });

/** Resolve a link against a base URL (RFC 3986). */
export function resolveUrl(href: string, base: string): string {
  if (!base || /^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  try { return new URL(href, base).href; } catch { return href; }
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

