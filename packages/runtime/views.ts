// @ts-expect-error json-logic-js ships no types
import jsonLogic from "json-logic-js";
import type { A2uiFunction } from "../../src/a2ui";

// Saved views: a filter, sort and grouping kept as data and run by one function (JSON Logic for the filter).
type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);
const str = (v: unknown) => (v == null ? "" : String(v));

const less = (a: unknown, b: unknown) => (typeof a === "number" && typeof b === "number" ? a - b : str(a).localeCompare(str(b), undefined, { numeric: true }));
/** A saved view `{where, by, group, search, limit}` run on a list: `where` is JSON Logic over the row (plus `$today`, `$now`), `by` a field or list of fields ("-due" is descending), `group` a field kept as `$group` and sorted first, `search` text any value must contain. */
export function view(list: unknown, v: unknown, now = new Date()): Row[] {
  const o = isRow(v) ? v : {}, today = new Date(now.getTime() - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), q = str(o.search).toLowerCase();
  let out = rows(list).filter((r) => (!o.where || jsonLogic.apply(o.where, { ...r, $today: today, $now: now.toISOString() })) && (!q || JSON.stringify(Object.values(r)).toLowerCase().includes(q)));
  const group = str(o.group), by = (Array.isArray(o.by) ? o.by : o.by ? [o.by] : []).map(str).filter(Boolean);
  if (group) out = out.map((r) => ({ ...r, $group: r[group] ?? "" }));
  const order = [...(group ? ["$group"] : []), ...by];
  if (order.length) out = [...out].sort((a, b) => { for (const k of order) { const d = k.startsWith("-"), f = d ? k.slice(1) : k, c = less(a[f], b[f]) * (d ? -1 : 1); if (c) return c; } return 0; });
  return Number(o.limit) > 0 ? out.slice(0, Number(o.limit)) : out;
}

export const viewFunctions: Record<string, A2uiFunction> = {
  /** A saved view run on a list: view(list: /tasks, view: {where: {"<=": [{"var": "due"}, {"var": "$today"}]}, by: ["-priority"], group: "list"}). Views are plain rows (name, where, by, group) in the app's data, so they sync. */
  view: { returnType: "any", run: ({ list, view: v }) => view(list, v) },
};
