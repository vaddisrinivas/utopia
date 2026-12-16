// A2UI flat component list -> Notion block tree: the exact inverse of toA2ui. Edits to `richText`, `value` (to_do) or `expression`
// made on the A2UI side are written back into the block.
import type { Block, Database, Page } from "./notion";
import type { Component, DbModel, Tree } from "./toA2ui";

export function fromA2ui({ root, components }: Tree): Block[] {
  const byId = new Map(components.map((c) => [c.id, c]));
  const build = (id: string): Block => {
    const c = byId.get(id);
    if (!c) throw new Error(`fromA2ui: unknown component id ${id}`);
    const meta = structuredClone(c.notion as Record<string, unknown>);
    const type = meta.type as string, p = { ...((meta[type] as Record<string, unknown> | undefined) ?? {}) };
    if (c.richText !== undefined && (type !== "equation")) p.rich_text = structuredClone(c.richText);
    if (type === "to_do") p.checked = !!c.value;
    if (type === "equation" && c.expression !== undefined) p.expression = c.expression;
    const kids = ((c.children as string[] | undefined) ?? []).map(build);
    const out: Record<string, unknown> = { ...meta, id };
    if (meta[type] !== undefined || Object.keys(p).length) out[type] = p;
    if (kids.length) { if (c.childrenIn === "payload") p.children = kids; else out.children = kids; }
    else if (c.childrenIn === "block") out.children = [];
    else if (c.childrenIn === "payload") p.children = [];
    return out as unknown as Block;
  };
  return root.map(build);
}

/** Back to the Notion database and its rows. */
export function databaseFromA2ui(m: Pick<DbModel, "dataModel">, id: string): { database: Database; rows: Page[] } {
  const d = m.dataModel.notion.databases[id];
  if (!d) throw new Error(`fromA2ui: no database ${id}`);
  return { database: structuredClone(d.schema) as Database, rows: structuredClone(d.rows) };
}
export type { Component };
