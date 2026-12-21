// Evernote .enex → note rows. ENEX is XML: one <note> per note with title, tags, dates, attributes, the body as ENML (XHTML with <en-todo>, <en-media>) and attachments as base64 <resource>s.
// The body becomes Markdown, tags become `labels`, attachments become `files` ({name, mime, size, hash, data}). Nothing is dropped: the note's other fields and the original ENML stay in `$raw`.
// Size: the export is cut into <note> blocks with indexOf and each block parsed alone, so memory is the text plus one note at a time.
import { XMLParser } from "fast-xml-parser";
import type { ImportRow } from "./formats";

type Node = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
const obj = (v: unknown): Node => (v && typeof v === "object" && !Array.isArray(v) ? (v as Node) : {});

const note = new XMLParser({ ignoreAttributes: false, parseTagValue: false, trimValues: false, cdataPropName: "#cdata", isArray: (n) => ["tag", "resource"].includes(n) });
const body = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", preserveOrder: true, parseTagValue: false, trimValues: false });

/** ENEX times are `20261201T093000Z`. */
const when = (v: unknown) => { const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z?$/.exec(str(v).trim()); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : str(v).trim(); };

type OrderedNode = Record<string, unknown>;
/** ENML (preserveOrder tree) as Markdown. `files` gives the name of the attachment an <en-media> hash points at. */
function md(nodes: OrderedNode[], files: (hash: string) => string, ctx = { list: "" as "" | "ul" | "ol", n: 0, pre: false }): string {
  let out = "";
  for (const n of nodes) {
    if ("#text" in n) { out += ctx.pre ? str(n["#text"]) : str(n["#text"]).replace(/\s+/g, " "); continue; }
    const tag = Object.keys(n).find((k) => k !== ":@")!, attrs = obj(n[":@"]), kids = arr(n[tag]) as OrderedNode[], inner = (c = ctx) => md(kids, files, c);
    switch (tag) {
      case "br": out += "\n"; break;
      case "div": case "p": case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": case "blockquote": case "pre": case "table": {
        const t = inner(tag === "pre" ? { ...ctx, pre: true } : ctx).trim();
        const mark = /^h[1-6]$/.test(tag) ? `${"#".repeat(Number(tag[1]))} ` : tag === "blockquote" ? "> " : "";
        out += `${out && !out.endsWith("\n") ? "\n" : ""}${tag === "pre" ? `\`\`\`\n${t}\n\`\`\`` : mark + t}\n`; break;
      }
      case "b": case "strong": out += `**${inner().trim()}**`; break;
      case "i": case "em": out += `*${inner().trim()}*`; break;
      case "u": case "span": case "font": case "en-note": case "tbody": case "thead": case "center": out += inner(); break;
      case "s": case "strike": case "del": out += `~~${inner().trim()}~~`; break;
      case "code": out += `\`${inner()}\``; break;
      case "hr": out += "\n---\n"; break;
      case "a": { const href = str(attrs["@_href"]), t = inner().trim(); out += href ? `[${t || href}](${href})` : t; break; }
      case "ul": case "ol": out += `${inner({ ...ctx, list: tag, n: 0 })}`; break;
      case "li": { ctx.n++; out += `${ctx.list === "ol" ? `${ctx.n}.` : "-"} ${inner().trim()}\n`; break; }
      case "tr": out += `| ${kids.map((k) => md([k], files, ctx).trim()).join(" | ")} |\n`; break;
      case "td": case "th": out += inner().replace(/\|/g, "\\|").replace(/\n/g, " "); break;
      case "en-todo": out += `- [${str(attrs["@_checked"]) === "true" ? "x" : " "}] `; break;
      case "en-media": { const name = files(str(attrs["@_hash"])); out += `${str(attrs["@_type"]).startsWith("image/") ? "!" : ""}[${name}](${name})`; break; }
      case "en-crypt": out += "[encrypted text]"; break;
      default: out += inner();
    }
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
      return { name, mime, size: Math.floor((data.length * 3) / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0), data, ...(ra["source-url"] ? { url: str(ra["source-url"]) } : {}) };
    });
    // en-media names a resource by the MD5 of its bytes: ENEX keeps it only in a resource's recognition data, so the rest are matched by position
    const bodyXml = enml.replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/gi, "");
    const tree = body.parse(bodyXml) as OrderedNode[];
    let k = 0;
    const hashOf = (h: string) => hashes.get(h.toLowerCase()) ?? (hashes.set(h.toLowerCase(), files[Math.min(k++, files.length - 1)]?.name ?? h), hashes.get(h.toLowerCase())!);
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
