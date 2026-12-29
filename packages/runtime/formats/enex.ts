// Evernote .enex → note rows. ENEX is XML: one <note> per note with title, tags, dates, attributes, the body as ENML (XHTML with <en-todo>, <en-media>) and attachments as base64 <resource>s.
// The body becomes Markdown, tags become `labels`, attachments become `files` ({name, mime, size, hash, data}). Nothing is dropped: the note's other fields and the original ENML stay in `$raw`.
// Size: the export is cut into <note> blocks with indexOf and each block parsed alone, so memory is the text plus one note at a time.
import { XMLParser } from "fast-xml-parser";
import { md5 } from "@noble/hashes/legacy.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { unb64 } from "@utopia/util/bytes";
import { LATIN1 } from "./apkg";
import type { ImportRow } from "./formats";
import { asList as arr, asObj as obj, asText as str } from "@utopia/util/obj";

type Node = Record<string, unknown>;

const note = new XMLParser({ htmlEntities: true, ignoreAttributes: false, parseTagValue: false, trimValues: false, cdataPropName: "#cdata", isArray: (n) => ["tag", "resource"].includes(n) });
const body = new XMLParser({ htmlEntities: true, ignoreAttributes: false, attributeNamePrefix: "@_", preserveOrder: true, parseTagValue: false, trimValues: false });
for (const [name, char] of LATIN1) body.addEntity(name, char);

/** ENEX times are `20261201T093000Z`. */
const when = (v: unknown) => { const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z?$/.exec(str(v).trim()); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : str(v).trim(); };

type OrderedNode = Record<string, unknown>;
type Ctx = { list: "" | "ul" | "ol" | "todo"; n: number; pre: boolean };
/** One element being written: what is around it, what it holds, and what has been written before it. */
type El = { tag: string; attrs: Record<string, unknown>; kids: OrderedNode[]; ctx: Ctx; before: string; files: (hash: string) => string; inner: (c?: Ctx) => string };

/** A block stands on its own line: heading marks, quotes and code fences go around it. */
function block({ tag, ctx, before, inner }: El): string {
  const t = inner(tag === "pre" ? { ...ctx, pre: true } : ctx).trim();
  const mark = /^h[1-6]$/.test(tag) ? `${"#".repeat(Number(tag[1]))} ` : tag === "blockquote" ? "> " : "";
  return `${before && !before.endsWith("\n") ? "\n" : ""}${tag === "pre" ? `\`\`\`\n${t}\n\`\`\`` : mark + t}\n`;
}
/** `mark` around the words, the spaces beside them outside: "**Hello** world". */
const outside = (t: string, mark: (words: string) => string) => t.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a: string, words: string, b: string) => `${a}${words && mark(words)}${b}`);
const around = (mark: string) => ({ inner }: El) => outside(inner(), (t) => `${mark}${t}${mark}`);
function link({ attrs, inner }: El): string {
  const href = str(attrs["@_href"]), t = inner();
  return !href ? t : t.trim() ? outside(t, (w) => `[${w}](${href})`) : `[${href}](${href})`;
}
const style = (attrs: El["attrs"], name: string) => new RegExp(`--en-${name}:\\s*true`).test(str(attrs["@_style"])); // Evernote 10 keeps a checklist's ticks in the style
/** Later lines stand under the words of the first; Evernote puts a list in a list beside the item it belongs to. */
const under = (t: string, list: Ctx["list"]) => t.replace(/\n(?=[^\n])/g, list === "ol" ? "\n   " : "\n  ");
function list({ tag, attrs, ctx, before, inner }: El): string {
  const t = inner({ ...ctx, list: style(attrs, "todo") ? "todo" : (tag as Ctx["list"]), n: 0 });
  return ctx.list ? under(`\n${t}`, ctx.list).slice(1) : `${before && !before.endsWith("\n") ? "\n" : ""}${t}`;
}
function item({ attrs, ctx, inner }: El): string {
  const mark = ctx.list === "ol" ? `${++ctx.n}.` : ctx.list === "todo" ? `- [${style(attrs, "checked") ? "x" : " "}]` : "-";
  return `${mark} ${under(inner({ ...ctx, list: "", n: 0 }).trim(), ctx.list)}\n`;
}
const row = ({ kids, files, ctx }: El) => `| ${kids.map((k) => md([k], files, ctx).trim()).join(" | ")} |\n`;
const cell = ({ inner }: El) => inner().replace(/\|/g, "\\|").replace(/\n/g, " ");
const media = ({ attrs, files }: El) => { const name = files(str(attrs["@_hash"])); return `${str(attrs["@_type"]).startsWith("image/") ? "!" : ""}[${name}](${name})`; };

/** What each ENML tag becomes; any other tag is just what it holds. */
const TAGS = new Map<string, (el: El) => string>(Object.entries({
  br: () => "\n",
  div: block, p: block, h1: block, h2: block, h3: block, h4: block, h5: block, h6: block, blockquote: block, pre: block, table: block,
  b: around("**"), strong: around("**"), i: around("*"), em: around("*"), s: around("~~"), strike: around("~~"), del: around("~~"),
  code: ({ inner }: El) => `\`${inner()}\``,
  hr: () => "\n---\n",
  a: link, ul: list, ol: list, li: item, tr: row, td: cell, th: cell,
  "en-todo": ({ attrs }: El) => `- [${str(attrs["@_checked"]) === "true" ? "x" : " "}] `,
  "en-media": media,
  "en-crypt": () => "[encrypted text]",
}));

/** ENML (preserveOrder tree) as Markdown. `files` gives the name of the attachment an <en-media> hash points at. */
function md(nodes: OrderedNode[], files: (hash: string) => string, ctx: Ctx = { list: "", n: 0, pre: false }): string {
  let out = "";
  for (const n of nodes) {
    if ("#text" in n) { out += ctx.pre ? str(n["#text"]) : str(n["#text"]).replace(/\s+/g, " "); continue; }
    const tag = Object.keys(n).find((k) => k !== ":@")!, kids = arr(n[tag]) as OrderedNode[];
    const el: El = { tag, attrs: obj(n[":@"]), kids, ctx, before: out, files, inner: (c = ctx) => md(kids, files, c) };
    out += (TAGS.get(tag) ?? ((e: El) => e.inner()))(el);
  }
  return out;
}

/** The notes of an ENEX export. */
export function parseEnex(text: string): ImportRow[] {
  const rows: ImportRow[] = [], start = /<note[\s>]/g;
  for (let m = start.exec(text); m; m = start.exec(text)) {
    const end = text.indexOf("</note>", m.index);
    if (end < 0) break;
    start.lastIndex = end + 7;
    const n = obj(obj(note.parse(text.slice(m.index, end + 7))).note), attrs = obj(n["note-attributes"]);
    const enml = str(obj(n.content)["#cdata"] ?? n.content);
    const resources = arr(n.resource).map(obj), hashes = new Map<string, string>();
    const files = resources.map((r, i) => {
      const ra = obj(r["resource-attributes"]), d = obj(r.data), data = str(d["#text"] ?? d).replace(/\s+/g, ""), mime = str(r.mime);
      const name = str(ra["file-name"]) || `attachment-${i + 1}${/\/([\w.+-]+)$/.exec(mime) ? `.${/\/([\w.+-]+)$/.exec(mime)![1]}` : ""}`;
      const id = /objID="([0-9a-f]{32})"/i.exec(str(obj(r.recognition)["#cdata"] ?? r.recognition))?.[1]; // the MD5 <en-media> names, where Evernote kept it
      if (id) hashes.set(id.toLowerCase(), name);
      if (data.replace(/[^A-Za-z0-9+/]/g, "").length % 4 !== 1) hashes.set(bytesToHex(md5(unb64(data))), name); // a cut-off attachment has no bytes to name it by
      return { name, mime, size: Math.floor((data.length * 3) / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0), data, ...(ra["source-url"] ? { url: str(ra["source-url"]) } : {}) };
    });
    // en-media names a resource by the MD5 of its bytes; one that names no resource's takes, in order, those no other link names
    const named = new Set([...enml.matchAll(/\bhash="([0-9a-f]{32})"/gi)].map((m) => hashes.get(m[1].toLowerCase()))), free = files.filter((f) => !named.has(f.name)), pool = free.length ? free : files;
    const bodyXml = enml.replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/gi, "");
    const tree = body.parse(bodyXml) as OrderedNode[];
    let k = 0;
    const hashOf = (h: string) => hashes.get(h.toLowerCase()) ?? (hashes.set(h.toLowerCase(), pool[Math.min(k++, pool.length - 1)]?.name ?? h), hashes.get(h.toLowerCase())!);
    const text2 = md(tree, hashOf).replace(/\n{3,}/g, "\n\n").trim();
    const title = str(n.title).trim(), created = when(n.created), updated = when(n.updated);
    const tags = arr(n.tag).map((t) => str(t).trim()).filter(Boolean);
    const { content: _c, resource: _r, title: _t, created: _cr, updated: _u, tag: _tag, ...rest } = n;
    const row: ImportRow = { externalId: `${created}-${title}`.replace(/\s+/g, "_"), title, text: text2 };
    if (created) row.created = created;
    if (updated) row.updated = updated;
    if (tags.length) row.labels = tags;
    if (attrs["source-url"]) row.url = str(attrs["source-url"]);
    if (attrs.author) row.author = str(attrs.author);
    if (n.notebook) row.notebook = str(n.notebook);
    if (files.length) row.files = files;
    row.$raw = { ...rest, enml };
    rows.push(row);
  }
  return rows;
}
