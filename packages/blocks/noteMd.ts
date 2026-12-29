// A note's Markdown text <-> Notion blocks (ADR 0073 §8: existing notes migrate losslessly, their text becomes the page body). Pure.
// Reads the Markdown the old Notes wrote (headings, lists, `- [ ]` tasks, quotes, code fences, tables, dividers, images, **bold** *italic* ~~strike~~ `code` [link](url));
// [[wiki links]] stay as written. blocksToMd is its inverse: blocksToMd(mdToBlocks(t)) reads as t (blank lines between blocks are the one thing that is normalised).
import type { Annotations, Block, RichText } from "./notion";
import { make, mention, plainOf, run, textOf } from "./editor";
import { newId } from "@utopia/util/id";
import { isDb } from "./notionTree";
import { propText } from "./notionView";

const NO: Annotations = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" };

/** `**bold** *italic* ~~strike~~ `code` [text](url)` as Notion rich text. */
export type Titles = ReadonlyMap<string, string>;
export function inline(text: string, titles?: Titles): RichText {
  const out: RichText = [];
  const re = /\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|`([^`\n]+)`|\*(?!\s)([^*\n]+)(?<!\s)\*|\[([^\]\n]+)\]\((https?:(?:[^()\s]|\([^()\s]*\))+)\)|\[\[([^\]\n|]+)\]\]/g;
  let at = 0, m: RegExpExecArray | null;
  const plain = (s: string) => { if (s) out.push(run(s)); };
  while ((m = re.exec(text))) {
    plain(text.slice(at, m.index));
    const known = m[7] !== undefined ? titles?.get(m[7].trim().toLowerCase()) : undefined;
    if (m[7] !== undefined && !known) { plain(m[0]); at = m.index + m[0].length; continue; } // a [[link]] to no note stays as written
    out.push(known ? mention(known, m[7].trim()) : m[1] !== undefined ? run(m[1], { bold: true }) : m[2] !== undefined ? run(m[2], { strikethrough: true }) : m[3] !== undefined ? run(m[3], { code: true }) : m[4] !== undefined ? run(m[4], { italic: true }) : run(m[5], {}, m[6]));
    at = m.index + m[0].length;
  }
  plain(text.slice(at));
  return out;
}
const wrap = (s: string, a: Partial<Annotations>) => (a.code ? `\`${s}\`` : a.bold ? `**${s}**` : a.italic ? `*${s}*` : a.strikethrough ? `~~${s}~~` : s);
/** Rich text back as Markdown. */
export function outline(rt: RichText | undefined): string {
  return (rt ?? []).map((r) => {
    const s = r.plain_text ?? (r.type === "text" ? r.text.content : ""), a = r.annotations ?? NO;
    const marked = [a.code && "code", a.bold && "bold", a.italic && "italic", a.strikethrough && "strikethrough"].filter(Boolean) as (keyof Annotations)[];
    if (r.type === "mention" && r.mention.type === "page") return `[[${s}]]`; // a mention of a note reads back as the [[link]] it came from
    const body = marked.reduce((acc, k) => wrap(acc, { [k]: true }), s), url = r.href ?? (r.type === "text" ? r.text.link?.url : null);
    return url ? `[${body}](${url})` : body;
  }).join("");
}

const rich = (b: Block, text: string, titles?: Titles): Block => { const r = inline(text, titles); return r.length ? ({ ...b, [b.type]: { ...(b as unknown as Record<string, object>)[b.type], rich_text: r } } as Block) : b; };
const cells = (line: string) => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

/** Markdown text as a Notion block tree. Blank lines only separate; an empty text is no blocks. */
export function mdToBlocks(md: string, titles?: Titles): Block[] {
  const lines = String(md ?? "").replace(/\r\n?/g, "\n").split("\n"), out: Block[] = [];
  const stack: { depth: number; block: Block }[] = []; // list items still open, to nest an indented item under
  const add = (b: Block, depth = -1) => {
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    const parent = depth >= 0 ? stack[stack.length - 1] : undefined;
    if (parent) parent.block.children = [...(parent.block.children ?? []), b], parent.block.has_children = true;
    else out.push(b);
    if (depth >= 0) stack.push({ depth, block: b }); else stack.length = 0;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { stack.length = 0; continue; }
    let m: RegExpExecArray | null;
    if ((m = /^\s*```([\w+#-]*)(?:\s[^`]*)?$/.exec(line))) {
      const body: string[] = [];
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i]);
      add(make("code", body.join("\n"), m[1] ? { language: m[1] } : {}));
    } else if (/^\|.*\|\s*$/.test(line.trim()) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
      const head = cells(line), width = head.length, body: string[][] = [head];
      i++;
      while (i + 1 < lines.length && /^\|.*\|\s*$/.test(lines[i + 1].trim())) body.push(cells(lines[++i]));
      const rows = body.map((r) => ({ object: "block", id: newId(), type: "table_row", table_row: { cells: Array.from({ length: width }, (_, k) => inline(r[k] ?? "", titles)) }, has_children: false, archived: false }) as unknown as Block);
      add({ object: "block", id: newId(), type: "table", table: { table_width: width, has_column_header: true, has_row_header: false }, has_children: true, archived: false, children: rows } as unknown as Block);
    } else if ((m = /^(\s*)[-*+] \[([ xX])\] ?(.*)$/.exec(line))) add(rich(make("to_do", "", { checked: m[2] !== " " }), m[3], titles), Math.floor(m[1].replace(/\t/g, "  ").length / 2));
    else if ((m = /^(\s*)[-*+] (.*)$/.exec(line))) add(rich(make("bulleted_list_item"), m[2], titles), Math.floor(m[1].replace(/\t/g, "  ").length / 2));
    else if ((m = /^(\s*)\d+[.)] (.*)$/.exec(line))) add(rich(make("numbered_list_item"), m[2], titles), Math.floor(m[1].replace(/\t/g, "  ").length / 2));
    else if ((m = /^(#{1,3})(?:#*) (.*)$/.exec(line))) add(rich(make(`heading_${m[1].length}`), m[2], titles));
    else if ((m = /^> ?(.*)$/.exec(line))) add(rich(make("quote"), m[1], titles));
    else if (/^(---|\*\*\*|___)\s*$/.test(line)) add(make("divider"));
    else if ((m = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(line))) add({ object: "block", id: newId(), type: "image", image: { type: "external", external: { url: m[2] }, caption: inline(m[1]) }, has_children: false, archived: false } as unknown as Block);
    else add(rich(make("paragraph"), line, titles));
  }
  return out;
}

/** Rows as a Markdown table, the first one its head. */
const grid = (rows: string[][]) => { const line = (r: string[]) => `| ${r.join(" | ")} |`; return rows.length ? [line(rows[0]), `|${rows[0].map(() => "---").join("|")}|`, ...rows.slice(1).map(line)].join("\n") : ""; };
/** Text as it stands in a table: a bar in it is no end of the cell. */
const cell = (x: string) => x.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
const tableMd = (b: Block) => grid((b.children ?? []).map((r) => ((r as unknown as { table_row: { cells: RichText[] } }).table_row.cells ?? []).map((c) => cell(outline(c)))));
const dbMd = (b: Block) => { if (!isDb(b)) return ""; const { title, database: db } = b.child_database, cols = Object.keys(db.schema.properties); return (title ? `**${title}**\n\n` : "") + grid([cols, ...db.rows.map((r) => cols.map((k) => propText(r.properties[k])))].map((r) => r.map(cell))); };
const marker = (b: Block, n: number): string => {
  const t = outline((b as unknown as Record<string, { rich_text?: RichText }>)[b.type]?.rich_text);
  switch (b.type) {
    case "heading_1": return `# ${t}`; case "heading_2": return `## ${t}`; case "heading_3": return `### ${t}`;
    case "bulleted_list_item": return `- ${t}`; case "numbered_list_item": return `${n}. ${t}`;
    case "to_do": return `- [${(b as unknown as { to_do: { checked?: boolean } }).to_do.checked ? "x" : " "}] ${t}`;
    case "quote": case "callout": return `> ${t}`; case "toggle": return `▸ ${t}`; case "divider": return "---";
    case "code": return "```" + String((b as unknown as { code: { language?: string } }).code.language === "plain text" ? "" : (b as unknown as { code: { language?: string } }).code.language ?? "") + "\n" + textOf(b) + "\n```";
    case "equation": return `$$${textOf(b)}$$`;
    case "image": { const p = (b as unknown as { image: { external?: { url: string }; file?: { url: string }; caption?: RichText } }).image; return `![${plainOf(p.caption)}](${p.external?.url ?? p.file?.url ?? ""})`; }
    case "table": return tableMd(b);
    case "child_database": return dbMd(b);
    default: return t;
  }
};
const LISTY = new Set(["bulleted_list_item", "numbered_list_item", "to_do"]);
/** A block tree as Markdown text (list children indented two spaces per level). */
export function blocksToMd(blocks: Block[], depth = 0): string {
  let n = 0, prev: Block | null = null, text = "";
  for (const b of blocks) {
    n = b.type === "numbered_list_item" ? n + 1 : 0;
    const own = marker(b, n).split("\n").map((l, i) => (i === 0 || b.type !== "code" ? "  ".repeat(depth) + l : l)).join("\n");
    const sep = !prev ? "" : (LISTY.has(prev.type) && LISTY.has(b.type)) || prev.type.startsWith("heading") ? "\n" : "\n\n";
    text += sep + own;
    if (b.children?.length && b.type !== "table") text += "\n" + blocksToMd(b.children, depth + 1);
    prev = b;
  }
  return text;
}
/** A note row as it was: its Markdown text, the page's children as the one truth once it has them. */
export const bodyOf = (row: { body?: unknown; children?: unknown }): string => (Array.isArray(row.children) ? blocksToMd(row.children as Block[]) : String(row.body ?? ""));

/** The blocks an old note becomes: a photo (an image block first), its Markdown text, then the rows of its separate checklist as to-dos. Nothing the note held is dropped. */
export function noteBlocks(row: { body?: unknown; photo?: unknown; blocks?: unknown }, checks: { text?: string; done?: boolean }[] = [], titles?: Titles): Block[] {
  const photo = String(row.photo ?? "");
  return [
    ...(photo ? [{ object: "block", id: newId(), type: "image", image: { type: "external", external: { url: photo }, caption: [] }, has_children: false, archived: false } as unknown as Block] : []),
    ...mdToBlocks(String(row.body ?? ""), titles),
    ...jsonBlocks(row.blocks),
    ...checks.map((x) => rich(make("to_do", "", { checked: !!x.done }), String(x.text ?? ""), titles)),
  ];
}

/** Blocks a template carries as JSON text (a database with its views): none for text that is not a block array. */
const jsonBlocks = (v: unknown): Block[] => { try { const x = typeof v === "string" && v ? JSON.parse(v) : null; return Array.isArray(x) ? x : []; } catch { return []; } };
