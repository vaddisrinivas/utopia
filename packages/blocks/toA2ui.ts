// Notion block tree -> A2UI flat component list (ADR 0073). Deterministic: block id = component id, children by id, DFS pre-order.
// Every component keeps the whole block under "notion" (minus id and children), so nothing is ever dropped and fromA2ui rebuilds it exactly.
import type { Block, Database, Page, RichText } from "./notion";

export type Component = { id: string; component: string; [prop: string]: unknown };
export type Tree = { root: string[]; components: Component[] };

const plain = (rt: RichText | undefined) => (rt ?? []).map((r) => r.plain_text ?? (r.type === "text" ? r.text.content : r.type === "equation" ? r.equation.expression : "")).join("");
const payload = (b: Block) => (b as unknown as Record<string, Record<string, unknown> | undefined>)[b.type] ?? {};

/** Component type and catalog props for one block. Unknown types become NotionBlock. */
function shape(b: Block): { component: string; props: Record<string, unknown> } {
  const p = payload(b), rt = (p.rich_text ?? []) as RichText;
  switch (b.type) {
    case "paragraph": case "heading_1": case "heading_2": case "heading_3": case "bulleted_list_item": case "numbered_list_item":
      return { component: "RichText", props: { variant: b.type, richText: rt } };
    case "to_do": return { component: "CheckBox", props: { label: plain(rt), value: !!p.checked, richText: rt } };
    case "toggle": return { component: "Toggle", props: { richText: rt } };
    case "quote": return { component: "Quote", props: { richText: rt } };
    case "callout": return { component: "Callout", props: { richText: rt, icon: p.icon ?? null } };
    case "code": return { component: "Code", props: { richText: rt, language: p.language ?? "plain text" } };
    case "equation": return { component: "Equation", props: { expression: p.expression ?? "" } };
    case "divider": return { component: "Divider", props: {} };
    case "image": { const f = p as { type?: string; external?: { url: string }; file?: { url: string } }; return { component: "Image", props: { url: f.external?.url ?? f.file?.url ?? "" } }; }
    case "column_list": return { component: "Row", props: {} };
    case "column": return { component: "Column", props: {} };
    default: return { component: "NotionBlock", props: { blockType: b.type } };
  }
}

export function toA2ui(blocks: Block[]): Tree {
  const components: Component[] = [];
  /** `number` is a numbered item's place in the run of numbered siblings it is in (it restarts after any other block), `depth` how deep it sits: the renderer writes 1. a. i. from them. */
  const list = (bs: Block[], depth: number): string[] => { let n = 0; return bs.map((b) => walk(b, b.type === "numbered_list_item" ? ++n : (n = 0), depth)); };
  const walk = (b: Block, number = 0, depth = 0): string => {
    const { id, children: top, ...rest } = b as Block & { children?: Block[] };
    const p = payload(b), inPayload = !top && Array.isArray(p.children);
    const kids = (top ?? (inPayload ? (p.children as Block[]) : [])) ;
    let meta: Record<string, unknown> = rest;
    if (inPayload) { const { children: _c, ...pp } = p; meta = { ...rest, [b.type]: pp }; }
    const { component, props } = shape(b);
    const c: Component = { id, component, ...props, ...(b.type === "numbered_list_item" ? { listNumber: number, listDepth: depth } : {}), notion: meta };
    if (top) c.childrenIn = "block"; else if (inPayload) c.childrenIn = "payload";
    components.push(c);
    if (kids.length) c.children = list(kids, depth + 1);
    return id;
  };
  const root = list(blocks, 0);
  return { root, components };
}

export type DbModel = { dataModel: { notion: { databases: Record<string, { schema: Omit<Database, "id"> & { id: string }; rows: Page[] }> } }; components: Component[] };

/** A database and its rows as A2UI: the data model holds the Notion objects verbatim, one view component binds to its path. */
export function databaseToA2ui(db: Database, rows: Page[], view: "TableView" | "BoardView" | "CalendarView" | "GalleryView" | "ListView" | "TimelineView" | "ChartView" = "TableView", id = `view_${db.id.replace(/[^A-Za-z0-9_]/g, "_")}`): DbModel {
  return {
    dataModel: { notion: { databases: { [db.id]: { schema: db, rows } } } },
    components: [{ id, component: view, database: { path: `/notion/databases/${db.id}` } }],
  };
}
