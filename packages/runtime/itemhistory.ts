import type { A2uiFunction } from "../../src/a2ui";

// One item's history, read from the app's History (restore.ts keeps the last versions of each app and its data).
type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
const str = (v: unknown) => (v == null ? "" : String(v));

/** An item's earlier versions from History (`versions`: newest first {at, why, data}): the item now, then each earlier state that differs, with the fields that differ from the next newer one. The `item` of a version is a whole row, so restoring it is a `patch` with it. */
export function itemHistory(versions: unknown, now: unknown, list: unknown, id: unknown): Row[] {
  const get = (d: unknown) => (isRow(d) && Array.isArray(d[str(list)]) ? ((d[str(list)] as unknown[]).find((r) => isRow(r) && r.id === id) as Row | undefined) ?? null : null);
  const out: Row[] = [], later = { item: get(now) as Row | null };
  out.push({ at: "", why: "now", item: later.item, changed: [] });
  for (const v of rows(versions)) {
    const item = get(v.data), a = JSON.stringify(item), b = JSON.stringify(later.item);
    if (a === b) continue;
    const fields = new Set([...Object.keys(item ?? {}), ...Object.keys(later.item ?? {})]);
    out.push({ at: new Date(Number(v.at)).toISOString(), why: str(v.why), item, changed: [...fields].filter((k) => JSON.stringify(item?.[k]) !== JSON.stringify(later.item?.[k])), ...(item ? {} : { deleted: true }) });
    later.item = item;
  }
  return out;
}

export const historyFunctions: Record<string, A2uiFunction> = {
  /** One item's earlier versions from the app's History: itemHistory(list: "notes", id: "n1") → [{at, why, item, changed}] newest first (the first is now). Needs the app's History kept (the last 5 versions). */
  itemHistory: { returnType: "any", run: ({ list, id }, ctx) => { const d = isRow(ctx?.data) ? ctx.data : {}; return itemHistory(isRow(d.$apps) ? d.$apps.$history : [], d, list, id); } },
};
