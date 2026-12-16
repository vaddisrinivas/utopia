// Editor document <-> Notion blocks (ADR 0073 §2, ADR 0079): the Notes editor is Tiptap (ProseMirror) in one bundle on every platform (packages/editor);
// the data stays Notion's block JSON. Blocks the editor has no node for (table, database, synced block, button, sketch, embeds…) travel inside one atom, `opaque`, verbatim.
// Every converted node keeps its block id (`bid`) and the block's other fields (`meta`), so a block you did not touch comes back as it went in.
import { newId } from "../runtime/id";
import type { Block, RichText, RichTextItem } from "./notion";
import { run } from "./editor";

export type PM = { type: string; attrs?: Record<string, unknown>; content?: PM[]; marks?: { type: string; attrs?: Record<string, unknown> }[]; text?: string };
type Rec = Record<string, unknown>;
const pay = (b: Block): Rec => ((b as unknown as Rec)[b.type] as Rec) ?? {};
const LIST: Record<string, [list: string, item: string]> = { bulleted_list_item: ["bulletList", "listItem"], numbered_list_item: ["orderedList", "listItem"], to_do: ["taskList", "taskItem"] };
const TEXT = new Set(["paragraph", "heading_1", "heading_2", "heading_3", "quote", "callout", "toggle", "code", "divider", ...Object.keys(LIST)]);
const kids = (b: Block): Block[] => b.children ?? [];

// ---- rich text <-> inline content ----
const MARK: [keyof NonNullable<RichTextItem["annotations"]>, string][] = [["bold", "bold"], ["italic", "italic"], ["strikethrough", "strike"], ["underline", "underline"], ["code", "code"]];
export function inline(rt: RichText | undefined): PM[] {
  return (rt ?? []).flatMap((r): PM[] => {
    if (r.type === "mention" && r.mention.type === "page") return [{ type: "mention", attrs: { id: (r.mention.page as { id: string }).id, title: r.plain_text ?? "" } }];
    if (r.type !== "text") return [{ type: "rt", attrs: { item: JSON.stringify(r) } }];
    if (!r.text.content) return [];
    const a = r.annotations, url = r.href ?? r.text.link?.url, marks = [
      ...MARK.filter(([k]) => a?.[k]).map(([, m]) => ({ type: m })), ...(url ? [{ type: "link", attrs: { href: url } }] : []),
      ...(a?.color && a.color !== "default" ? [{ type: "hue", attrs: { color: a.color } }] : []),
    ];
    return [{ type: "text", text: r.text.content, ...(marks.length ? { marks } : {}) }];
  });
}
export function richOf(nodes: PM[] | undefined): RichText {
  return (nodes ?? []).flatMap((n): RichText => {
    if (n.type === "mention") return [{ type: "mention", mention: { type: "page", page: { id: String(n.attrs?.id) } }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, plain_text: String(n.attrs?.title ?? ""), href: null }];
    if (n.type === "rt") return [JSON.parse(String(n.attrs?.item)) as RichTextItem];
    if (n.type === "hardBreak") return [run("\n")];
    if (n.type !== "text") return [];
    const has = (m: string) => !!n.marks?.some((x) => x.type === m), link = n.marks?.find((x) => x.type === "link")?.attrs?.href as string | undefined, color = n.marks?.find((x) => x.type === "hue")?.attrs?.color as string | undefined;
    return [run(n.text ?? "", { ...Object.fromEntries(MARK.map(([k, m]) => [k, has(m)])), ...(color ? { color } : {}) } as never, link ?? null)];
  }).reduce<RichText>((out, r) => { // runs that read the same become one
    const p = out.at(-1);
    if (p?.type === "text" && r.type === "text" && JSON.stringify(p.annotations) === JSON.stringify(r.annotations) && p.href === r.href) out[out.length - 1] = { ...p, text: { ...p.text, content: p.text.content + r.text.content }, plain_text: p.text.content + r.text.content };
    else out.push(r);
    return out;
  }, []);
}

// ---- blocks -> document ----
const meta = (b: Block): string => { const { children: _c, ...rest } = b as unknown as Rec, p = rest[b.type] as Rec | undefined; return JSON.stringify({ ...rest, ...(p ? { [b.type]: { ...p, rich_text: undefined } } : {}) }); };
const ids = (b: Block) => ({ bid: b.id, meta: meta(b) });
const opaque = (b: Block): PM => ({ type: "opaque", attrs: { block: JSON.stringify(b) } });
const para = (rt: RichText | undefined, b?: Block): PM => ({ type: "paragraph", ...(b ? { attrs: ids(b) } : {}), content: inline(rt) });
/** The first paragraph is the block's own text; its children follow it. */
const body = (b: Block): PM[] => [para(pay(b).rich_text as RichText), ...nodes(kids(b))];

function one(b: Block): PM {
  const p = pay(b), rich = p.rich_text as RichText | undefined;
  if (!TEXT.has(b.type) || (kids(b).length && !["quote", "callout", "toggle", ...Object.keys(LIST)].includes(b.type)) || (b.type === "code" && p.language === "sketch") || (b.type.startsWith("heading") && p.is_toggleable)) return opaque(b);
  switch (b.type) {
    case "paragraph": return para(rich, b);
    case "heading_1": case "heading_2": case "heading_3": return { type: "heading", attrs: { level: Number(b.type.slice(-1)), ...ids(b) }, content: inline(rich) };
    case "quote": return { type: "blockquote", attrs: ids(b), content: body(b) };
    case "callout": return { type: "callout", attrs: { ...ids(b), icon: (p.icon as { emoji?: string } | undefined)?.emoji ?? null }, content: body(b) };
    case "toggle": return { type: "toggle", attrs: ids(b), content: body(b) };
    case "code": return { type: "codeBlock", attrs: { language: String(p.language ?? "plain text"), ...ids(b) }, content: rich?.length ? [{ type: "text", text: rich.map((r) => r.plain_text ?? "").join("") }] : [] };
    case "divider": return { type: "horizontalRule", attrs: ids(b) };
    default: return { type: LIST[b.type][0], content: [{ type: LIST[b.type][1], attrs: { ...ids(b), ...(b.type === "to_do" ? { checked: !!p.checked } : {}) }, content: body(b) }] };
  }
}
/** Consecutive list items of one type share one list. */
function nodes(blocks: Block[]): PM[] {
  const out: PM[] = [];
  for (const b of blocks) {
    const n = one(b), last = out.at(-1);
    if (LIST[b.type] && n.type !== "opaque" && last?.type === n.type) last.content!.push(...n.content!);
    else out.push(n);
  }
  return out;
}
export const toDoc = (blocks: Block[]): PM => ({ type: "doc", content: blocks.length ? nodes(blocks) : [{ type: "paragraph" }] });

// ---- document -> blocks ----
const old = (n: PM, type: string): Rec => { try { const m = JSON.parse(String(n.attrs?.meta ?? "null")) as Rec | null; return m?.type === type ? m : {}; } catch { return {}; } };
function block(n: PM, type: string, payload: Rec, children: Block[] = [], from: PM = n): Block {
  const m = old(from, type), mp = (m[type] as Rec | undefined) ?? {};
  return { object: "block", archived: false, ...m, id: String(from.attrs?.bid ?? newId()), type, [type]: { ...mp, ...payload }, has_children: children.length > 0, ...(children.length ? { children } : {}) } as unknown as Block;
}
/** [first paragraph's text, the rest as blocks]. */
const split = (n: PM): [RichText, Block[]] => { const [h, ...rest] = n.content ?? []; return h?.type === "paragraph" ? [richOf(h.content), fromNodes(rest)] : [[], fromNodes(n.content ?? [])]; };
function fromNodes(list: PM[]): Block[] {
  return list.flatMap((n): Block[] => {
    switch (n.type) {
      case "paragraph": return [block(n, "paragraph", { rich_text: richOf(n.content) })];
      case "heading": return [block(n, `heading_${n.attrs?.level ?? 1}`, { rich_text: richOf(n.content) })];
      case "blockquote": { const [rt, ch] = split(n); return [block(n, "quote", { rich_text: rt }, ch)]; }
      case "toggle": { const [rt, ch] = split(n); return [block(n, "toggle", { rich_text: rt }, ch)]; }
      case "callout": { const [rt, ch] = split(n); return [block(n, "callout", { rich_text: rt, ...(n.attrs?.icon ? { icon: { type: "emoji", emoji: n.attrs.icon } } : {}) }, ch)]; }
      case "codeBlock": return [block(n, "code", { rich_text: n.content?.length ? [run(n.content.map((t) => t.text ?? "").join(""))] : [], language: n.attrs?.language ?? "plain text", caption: [] })];
      case "horizontalRule": return [block(n, "divider", {})];
      case "opaque": return [JSON.parse(String(n.attrs?.block)) as Block];
      case "bulletList": case "orderedList": case "taskList":
        return (n.content ?? []).map((li) => { const [rt, ch] = split(li), type = n.type === "bulletList" ? "bulleted_list_item" : n.type === "orderedList" ? "numbered_list_item" : "to_do"; return block(li, type, { rich_text: rt, ...(type === "to_do" ? { checked: !!li.attrs?.checked } : {}) }, ch); });
      default: return [];
    }
  });
}
/** An empty page is `[]`, not one empty paragraph. */
export function fromDoc(doc: PM): Block[] {
  const list = fromNodes(doc.content ?? []);
  const only = doc.content?.length === 1 && doc.content[0];
  return only && only.type === "paragraph" && !only.content?.length && !only.attrs?.bid ? [] : list;
}
