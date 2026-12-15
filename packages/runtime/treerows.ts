import type { A2uiFunction } from "../../src/a2ui";

// Nested rows (subtasks, outlines, folders, sub-categories): a flat list with a parent field, read in outline order.
type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
const str = (v: unknown) => (v == null ? "" : String(v));
const key = (v: unknown, d: string) => (typeof v === "string" && v ? v : d);

/** Rows in outline order with `depth`, `hasChildren` and `collapsed`: children follow their parent (field `parent`), a row whose parent is missing is a root, a cycle is cut. Rows under a collapsed row (its id in `collapsed`, or `collapsed: true` on it) are left out. */
export function tree(list: unknown, parent?: unknown, collapsed?: unknown): Row[] {
  const all = rows(list), pk = key(parent, "parent"), ids = new Set(all.map((r) => str(r.id))), kids = new Map<string, Row[]>(), shut = new Set((Array.isArray(collapsed) ? collapsed : []).map(str)), seen = new Set<string>(), out: Row[] = [];
  for (const r of all) { const p = str(r[pk]), at = p && p !== str(r.id) && ids.has(p) ? p : ""; kids.set(at, [...(kids.get(at) ?? []), r]); }
  const hide = (at: string) => { for (const r of kids.get(at) ?? []) if (!seen.has(str(r.id))) { seen.add(str(r.id)); hide(str(r.id)); } }; // what is under a closed row is seen, not shown
  const walk = (at: string, depth: number) => {
    for (const r of kids.get(at) ?? []) {
      const id = str(r.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const n = kids.get(id)?.length ?? 0, closed = n > 0 && (shut.has(id) || r.collapsed === true);
      out.push({ ...r, depth, parent: at || null, hasChildren: n > 0, collapsed: closed });
      if (!closed) walk(id, depth + 1); else hide(id);
    }
  };
  walk("", 0);
  for (const r of all) if (!seen.has(str(r.id))) { seen.add(str(r.id)); out.push({ ...r, depth: 0, parent: null, hasChildren: false, collapsed: false }); walk(str(r.id), 1); } // only a cycle is left
  return out;
}

export const treeFunctions: Record<string, A2uiFunction> = {
  /** Nested rows: tree(list: /tasks, parent: "parent", collapsed: /ui/shut) → rows in outline order with depth, hasChildren, collapsed; indent a List row by `depth`. */
  tree: { returnType: "any", run: ({ list, parent, collapsed }) => tree(list, parent, collapsed) },
};
