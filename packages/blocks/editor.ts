// The block model the Notes editor (packages/editor, Tiptap) and the converters share (ADR 0073 §7, ADR 0079): Notion rich_text helpers, a fresh block, list marks and the `/` menu's items.
// Editing itself (Enter, Backspace, Tab, drag, undo, markdown shortcuts) is Tiptap's; packages/blocks/tiptapDoc.ts turns its document into these blocks.
import type { Annotations, Block, RichText, RichTextItem } from "./notion";
import { newId } from "@utopia/util/id";

export type Id = string;
const pay = (b: Block) => (b as unknown as Record<string, Record<string, unknown>>)[b.type] ?? {};
const NOANN: Annotations = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" };

export const plainOf = (rt: RichText | undefined): string => (rt ?? []).map((r) => r.plain_text ?? (r.type === "text" ? r.text.content : r.type === "equation" ? r.equation.expression : "")).join("");
export const run = (content: string, annotations: Partial<Annotations> = {}, url: string | null = null): RichTextItem => ({ type: "text", text: { content, link: url ? { url } : null }, annotations: { ...NOANN, ...annotations }, plain_text: content, href: url });
export const mention = (id: Id, title: string): RichTextItem => ({ type: "mention", mention: { type: "page", page: { id } }, annotations: NOANN, plain_text: title, href: null });
export const TEXTY = new Set(["paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "to_do", "toggle", "quote", "callout", "code"]);
/** What a block reads as plain text (an equation is its expression, a divider nothing). */
export const textOf = (b: Block): string => (b.type === "equation" ? String(pay(b).expression ?? "") : TEXTY.has(b.type) ? plainOf(pay(b).rich_text as RichText) : "");
export const richOf = (b: Block): RichText => (TEXTY.has(b.type) ? ((pay(b).rich_text as RichText) ?? []) : []);
/** A fresh block of `type` holding `rich` (or the plain text). */
export function make(type: string, text: string | RichText = "", extra: Record<string, unknown> = {}): Block {
  const rich = typeof text === "string" ? (text ? [run(text)] : []) : text;
  const body = type === "divider" ? {} : type === "equation" ? { expression: typeof text === "string" ? text : plainOf(text) } : type === "code" ? { rich_text: rich, language: "plain text", caption: [], ...extra } : type === "to_do" ? { rich_text: rich, checked: false, ...extra } : { rich_text: rich, color: "default", ...extra };
  return { object: "block", id: newId(), type, [type]: body, has_children: false, archived: false } as unknown as Block;
}
/** "1." "a." "i.": a numbered item counts the run of numbered siblings before it, the mark changes with depth. */
export const mark = (n: number, depth: number) => { const d = depth % 3; return d === 0 ? `${n}.` : d === 1 ? `${String.fromCharCode(96 + ((n - 1) % 26) + 1)}.` : `${roman(n)}.`; };
const roman = (n: number) => { let s = ""; for (const [v, r] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const) while (n >= v) { s += r; n -= v; } return s; };

// ---- what the editor page's `/` menu lacks (the rest is BlockNote's own) ----
type Slash = { id: string; label: string; type: string; words: string; about: string; extra: Record<string, unknown> };
const SLASH: readonly Slash[] = [
  { id: "callout", label: "Callout", type: "callout", words: "callout note highlight info", about: "A highlighted note", extra: { icon: { type: "emoji", emoji: "💡" } } },
  { id: "database", label: "Database", type: "child_database", words: "database table board list view inline", about: "Rows as a table, a board or a list", extra: { title: "Database", views: [{ id: "v1", name: "Table", type: "table" }, { id: "v2", name: "Board", type: "board", groupBy: "Status" }, { id: "v3", name: "List", type: "list" }], database: { schema: { properties: { Name: { id: "title", name: "Name", type: "title", title: {} }, Status: { id: "status", name: "Status", type: "select", select: { options: [{ name: "Todo" }, { name: "Doing" }, { name: "Done" }] } }, Date: { id: "date", name: "Date", type: "date", date: {} } } }, rows: [] } } },
  { id: "sketch", label: "Drawing", type: "code", words: "sketch draw drawing pen whiteboard", about: "Sketch with your finger or pen", extra: { language: "sketch" } },
];
export type MenuBlock = { title: string; about: string; words: string[]; block: Block };
/** The entries the editor page's own `/` menu lacks, each with the block it puts in, in the person's language. A database only where the page can show one (DocPage).
 *  Equation and Synced block stay out: the page can neither draw nor edit them. */
export const menuBlocks = (say: (s: string) => string, databases: boolean): MenuBlock[] =>
  SLASH.filter((s) => databases || s.id !== "database").map((s) => ({ title: say(s.label), about: say(s.about), words: s.words.split(" "), block: fromSlash(s.id, say) }));
/** The block an entry puts in: its own copy. A database's title and view names are in the person's language. */
export function fromSlash(id: string, say: (s: string) => string): Block {
  const s = SLASH.find((x) => x.id === id)!, extra = structuredClone(s.extra) as { title?: string; views?: { name: string }[] };
  if (extra.title) extra.title = say(extra.title);
  extra.views?.forEach((v) => { v.name = say(v.name); });
  return make(s.type, "", extra);
}
