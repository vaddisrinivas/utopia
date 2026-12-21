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
/** The ids of the pages a rich text mentions. */
export const mentionIds = (rt: RichText | undefined): Id[] => (rt ?? []).flatMap((r) => (r.type === "mention" && r.mention.type === "page" ? [(r.mention.page as { id: Id }).id] : []));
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

// ---- slash menu ----
export type Slash = { id: string; label: string; type: string; words: string; extra?: Record<string, unknown>; hint?: string };
export const SLASH: readonly Slash[] = [
  { id: "text", label: "Text", type: "paragraph", words: "paragraph plain text" },
  { id: "h1", label: "Heading 1", type: "heading_1", words: "h1 title big heading", hint: "#" },
  { id: "h2", label: "Heading 2", type: "heading_2", words: "h2 heading medium", hint: "##" },
  { id: "h3", label: "Heading 3", type: "heading_3", words: "h3 heading small", hint: "###" },
  { id: "bullet", label: "Bulleted list", type: "bulleted_list_item", words: "bullet list unordered ul", hint: "-" },
  { id: "number", label: "Numbered list", type: "numbered_list_item", words: "number list ordered ol", hint: "1." },
  { id: "todo", label: "To-do list", type: "to_do", words: "todo task checkbox check", hint: "[]" },
  { id: "toggle", label: "Toggle list", type: "toggle", words: "toggle collapse fold", hint: ">" },
  { id: "quote", label: "Quote", type: "quote", words: "quote citation", hint: "\"" },
  { id: "callout", label: "Callout", type: "callout", words: "callout note highlight", extra: { icon: { type: "emoji", emoji: "💡" } } },
  { id: "code", label: "Code", type: "code", words: "code snippet program", hint: "```" },
  { id: "divider", label: "Divider", type: "divider", words: "divider line rule separator hr", hint: "---" },
  { id: "database", label: "Database", type: "child_database", words: "database table board list view inline", hint: "", extra: { title: "Database", views: [{ id: "v1", name: "Table", type: "table" }, { id: "v2", name: "Board", type: "board", groupBy: "Status" }, { id: "v3", name: "List", type: "list" }], database: { schema: { properties: { Name: { id: "title", name: "Name", type: "title", title: {} }, Status: { id: "status", name: "Status", type: "select", select: { options: [{ name: "Todo" }, { name: "Doing" }, { name: "Done" }] } }, Date: { id: "date", name: "Date", type: "date", date: {} } } }, rows: [] } } },
  { id: "synced", label: "Synced block", type: "synced_block", words: "synced sync mirror shared copy same everywhere", extra: { synced_from: null } },
  { id: "sketch", label: "Sketch", type: "code", words: "sketch draw drawing pen whiteboard", extra: { language: "sketch" } },
  { id: "equation", label: "Equation", type: "equation", words: "equation math formula latex" },
];
/** The menu's items for what was typed after `/`: names that start with it first, then ones that contain it, then keywords. */
export function slashItems(query: string): Slash[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SLASH];
  const rank = (s: Slash) => { const l = s.label.toLowerCase(); return l.startsWith(q) ? 0 : l.split(" ").some((w) => w.startsWith(q)) ? 1 : l.includes(q) ? 2 : s.words.split(" ").some((w) => w.startsWith(q)) ? 3 : 9; };
  return SLASH.map((s) => [s, rank(s)] as const).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1]).map(([s]) => s);
}
