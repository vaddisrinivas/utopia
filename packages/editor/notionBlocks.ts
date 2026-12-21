// Notion blocks <-> BlockNote blocks (ADR 0073 §2 mapping, ADR 0092). Pure data, no DOM: the editor page and the tests share it. The data stays Notion's block JSON; BlockNote's document is a view of it.
// A block keeps its Notion id as the BlockNote id, and the Notion block it came from is remembered (`Origin`): what the editor has no field for (colour, icon, meta, unknown fields) comes back untouched.
// Blocks the editor has no block for (database, synced block, embeds, sketch...) travel inside one atom, `opaque`, verbatim.
import { newId } from "@utopia/util/id";
import type { Block, RichText, RichTextItem } from "@utopia/blocks/notion";

export const CONVERTER_VERSION = 1;
type Rec = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- Notion and BlockNote JSON, both open shapes
export type BN = { id: string; type: string; props?: Rec; content?: any; children?: BN[] }; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Origin = Map<string, Block>;
const NOANN = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" };
const pay = (b: Block): Rec => ((b as unknown as Rec)[b.type] as Rec) ?? {};
const kids = (b: Block): Block[] => b.children ?? [];
const SIMPLE: Record<string, string> = { paragraph: "paragraph", bulleted_list_item: "bulletListItem", numbered_list_item: "numberedListItem", to_do: "checkListItem", toggle: "toggleListItem", quote: "quote", callout: "callout", divider: "divider" };
const BACK = Object.fromEntries(Object.entries(SIMPLE).map(([k, v]) => [v, k]));
const lang = (l: unknown) => (l === "plain text" ? "text" : String(l ?? "text")), unlang = (l: unknown) => (l === "text" ? "plain text" : String(l));
const text = (rt: RichText | undefined) => (rt ?? []).map((r) => r.plain_text ?? "").join("");

// ---- rich text <-> inline content ----
const STY: [keyof typeof NOANN, string][] = [["bold", "bold"], ["italic", "italic"], ["strikethrough", "strike"], ["underline", "underline"], ["code", "code"]];
export function inlineToBN(rt: RichText | undefined): Rec[] {
  return (rt ?? []).flatMap((r): Rec[] => {
    if (r.type === "mention" && r.mention.type === "page") return [{ type: "mention", props: { id: (r.mention.page as { id: string }).id, title: r.plain_text ?? "" } }];
    if (r.type !== "text") return [{ type: "rt", props: { item: JSON.stringify(r) } }];
    if (!r.text.content) return [];
    const a = (r.annotations ?? NOANN) as typeof NOANN, styles: Rec = Object.fromEntries(STY.filter(([k]) => a[k]).map(([, s]) => [s, true]));
    if (a.color !== "default") styles[a.color.endsWith("_background") ? "backgroundColor" : "textColor"] = a.color.replace("_background", "");
    const t = { type: "text", text: r.text.content, styles }, url = r.href ?? r.text.link?.url;
    return [url ? { type: "link", href: url, content: [t] } : t];
  });
}
const item = (content: string, styles: Rec, href: string | null): RichTextItem => {
  const color = styles.backgroundColor && styles.backgroundColor !== "default" ? `${styles.backgroundColor}_background` : styles.textColor && styles.textColor !== "default" ? styles.textColor : "default";
  return { type: "text", text: { content, link: href ? { url: href } : null }, annotations: { ...Object.fromEntries(STY.map(([k, s]) => [k, !!styles[s]])), color }, plain_text: content, href } as unknown as RichTextItem;
};
export function inlineFromBN(content: Rec[] | string | undefined): RichText {
  if (typeof content === "string") return content ? [item(content, {}, null)] : [];
  const out: RichText = [];
  for (const c of Array.isArray(content) ? content : []) {
    const runs: RichText = c.type === "link" ? (c.content as Rec[]).map((t) => item(t.text, t.styles ?? {}, c.href)) : c.type === "text" ? [item(c.text, c.styles ?? {}, null)]
      : c.type === "mention" ? [{ type: "mention", mention: { type: "page", page: { id: c.props.id } }, annotations: NOANN, plain_text: c.props.title, href: null } as unknown as RichTextItem]
      : c.type === "rt" ? [JSON.parse(c.props.item) as RichTextItem] : [];
    for (const r of runs) { // runs that read the same become one
      const p = out.at(-1);
      if (p?.type === "text" && r.type === "text" && JSON.stringify(p.annotations) === JSON.stringify(r.annotations) && p.href === r.href) out[out.length - 1] = { ...p, text: { ...p.text, content: p.text.content + r.text.content }, plain_text: p.text.content + r.text.content } as RichTextItem;
      else out.push(r);
    }
  }
  return out;
}

/** Synced-block copies show the original's children (Notion: `synced_from.block_id`); the stored copy stays an empty reference, so nothing is duplicated on save. Cycles and missing originals leave the block as it is. */
export function expandSynced(blocks: Block[], from: Origin, seen: ReadonlySet<string> = new Set()): Block[] {
  return blocks.map((b) => {
    const sf = b.type === "synced_block" ? pay(b).synced_from?.block_id as string | undefined : undefined, src = sf && !seen.has(sf) ? from.get(sf) : undefined;
    if (!src) return b;
    return { ...b, children: expandSynced(kids(src), from, new Set([...seen, sf!])) } as Block;
  });
}

// ---- Notion -> BlockNote ----
const atom = (b: Block): BN => ({ id: b.id, type: "opaque", props: { block: JSON.stringify(b) } });
/** Remembers every block (and descendant) of `blocks` in `from`, so `fromBN` can hand untouched fields back. */
export function toBN(blocks: Block[], from: Origin = new Map()): BN[] {
  return blocks.map((b): BN => {
    from.set(b.id, b);
    const p = pay(b), rich = p.rich_text as RichText | undefined, ch = () => toBN(kids(b), from), t = b.type;
    if (t === "code") return p.language === "sketch" ? atom(b) : { id: b.id, type: "codeBlock", props: { language: lang(p.language) }, content: text(rich) ? [{ type: "text", text: text(rich), styles: {} }] : [], children: [] };
    if (t.startsWith("heading_")) return kids(b).length && !p.is_toggleable ? atom(b) : { id: b.id, type: "heading", props: { level: Number(t.slice(-1)), isToggleable: !!p.is_toggleable }, content: inlineToBN(rich), children: ch() };
    if (t === "table") return { id: b.id, type: "table", content: { type: "tableContent", headerRows: p.has_column_header ? 1 : undefined, headerCols: p.has_row_header ? 1 : undefined, rows: kids(b).map((r) => ({ cells: ((r as unknown as Rec).table_row?.cells ?? []).map((c: RichText) => inlineToBN(c)) })) } };
    if (t === "image" && (p.external ?? p.file)?.url) return { id: b.id, type: "image", props: { url: (p.external ?? p.file).url, caption: text(p.caption) } };
    if (!SIMPLE[t] || (t === "divider" && kids(b).length) || (!["bulleted_list_item", "numbered_list_item", "to_do", "toggle", "quote", "callout"].includes(t) && kids(b).length)) return atom(b);
    return { id: b.id, type: SIMPLE[t], props: { ...(t === "to_do" ? { checked: !!p.checked } : {}), ...(t === "callout" ? { icon: p.icon?.emoji ?? "" } : {}) }, ...(t === "divider" ? {} : { content: inlineToBN(rich) }), children: ch() };
  });
}

// ---- BlockNote -> Notion ----
const fresh = (id: string, type: string, payload: Rec, children: Block[]): Block => ({ object: "block", id, type, [type]: payload, has_children: children.length > 0, archived: false, ...(children.length ? { children } : {}) }) as unknown as Block;
export function fromBN(blocks: BN[], from: Origin = new Map()): Block[] {
  return blocks.map((n): Block => {
    if (n.type === "opaque") return JSON.parse(n.props!.block) as Block;
    const id = n.id || newId(), o = from.get(id), ch = fromBN(n.children ?? [], from), rich = inlineFromBN(n.content);
    const type = n.type === "heading" ? `heading_${n.props!.level}` : n.type === "codeBlock" ? "code" : n.type === "table" ? "table" : n.type === "image" ? "image" : BACK[n.type];
    // A block type the editor does not know is never stored as the editor's own `opaque` atom (it came back as an empty "opaque (opaque)" card): a URL becomes a Notion bookmark, anything else a paragraph.
    if (!type) { const url = String(n.props?.url ?? ""); return url ? fresh(id, "bookmark", { url, caption: [] }, []) : fresh(id, "paragraph", { rich_text: rich, color: "default" }, ch); }
    const same = o?.type === type, op = same ? pay(o!) : {};
    const keep = (payload: Rec, children: Block[]): Block => (same ? ({ ...o, id, [type]: { ...op, ...payload }, has_children: children.length > 0, children: children.length ? children : undefined } as unknown as Block) : fresh(id, type, payload, children));
    const clean = (b: Block) => { if (!b.children) delete b.children; return b; };
    switch (type) {
      case "code": return clean(keep({ rich_text: rich.length ? rich : [], language: same && lang(op.language) === n.props!.language ? op.language : unlang(n.props!.language), caption: op.caption ?? [] }, []));
      case "to_do": return clean(keep({ rich_text: rich, checked: !!n.props!.checked }, ch));
      case "callout": return clean(keep({ rich_text: rich, ...(n.props!.icon ? (op.icon?.emoji === n.props!.icon ? {} : { icon: { type: "emoji", emoji: n.props!.icon } }) : {}) }, ch));
      case "divider": return clean(keep({}, []));
      case "table": {
        const c = n.content as Rec, rows = (c.rows as Rec[]).map((r, i) => ({ object: "block", id: same ? kids(o!)[i]?.id ?? newId() : newId(), type: "table_row", table_row: { cells: r.cells.map((x: Rec) => inlineFromBN(Array.isArray(x) ? x : x.content)) }, has_children: false, archived: false }) as unknown as Block);
        return clean(keep({ table_width: Math.max(0, ...rows.map((r) => (r as unknown as Rec).table_row.cells.length)) || op.table_width, has_column_header: !!c.headerRows, has_row_header: !!c.headerCols }, rows));
      }
      case "image": { const same2 = text(op.caption) === n.props!.caption && (op.external ?? op.file)?.url === n.props!.url; return clean(keep(same2 ? {} : { type: "external", external: { url: n.props!.url }, file: undefined, caption: n.props!.caption ? [item(n.props!.caption, {}, null)] : [] }, [])); }
      default: return clean(keep({ rich_text: rich, ...(type.startsWith("heading_") ? (n.props!.isToggleable || op.is_toggleable !== undefined ? { is_toggleable: !!n.props!.isToggleable } : {}) : {}) }, ch));
    }
  });
}
