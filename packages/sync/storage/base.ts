// ADR 0066: where / order / limit / aggregate over rows already in memory (the data tools, packages/native/toolData.ts).
import type { Agg, Doc, Page, Query, Where } from "../../../spec/v3/storage";

const sameValue = (a: unknown, b: unknown) => (typeof a === "object" || typeof b === "object" ? JSON.stringify(a) === JSON.stringify(b) : a === b);
/** Comparison operators in a where value: `{ $lt: 5 }`, `{ $gte, $lte, $gt }`, `{ $in: [..] }`, `{ $prefix: "ab" }`. Anything else is plain equality. */
const isOp = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => k.startsWith("$"));
const kind = (x: unknown) => (typeof x === "number" || typeof x === "string" ? typeof x : "");
const test = (x: unknown, op: string, v: unknown): boolean => {
  const ok = kind(x) !== "" && kind(x) === kind(v); // numbers against numbers, text against text; a missing value never matches
  switch (op) {
    case "$lt": return ok && (x as number) < (v as number);
    case "$lte": return ok && (x as number) <= (v as number);
    case "$gt": return ok && (x as number) > (v as number);
    case "$gte": return ok && (x as number) >= (v as number);
    case "$prefix": return typeof x === "string" && typeof v === "string" && x.startsWith(v);
    case "$in": return Array.isArray(v) && v.some((y) => sameValue(x, y));
    default: throw new Error(`"${op}" isn't a way to compare.`);
  }
};
export const matches = (d: Doc, w?: Where) => !w || Object.entries(w).every(([k, v]) => (isOp(v) ? Object.entries(v).every(([op, a]) => test(d[k], op, a)) : sameValue(d[k], v)));
const none = (x: unknown) => x === undefined || x === null;
/** Missing values sort last, whichever way. */
const cmp = (a: unknown, b: unknown, dir: number) => (a === b ? 0 : none(a) ? 1 : none(b) ? -1 : ((a as number) < (b as number) ? -1 : 1) * dir);

/** where / orderBy / limit / cursor (an offset) over rows already in memory. */
export function run(rows: Doc[], q: Query = {}): Page {
  let r = rows.filter((d) => matches(d, q.where));
  if (q.orderBy?.length) r = r.sort((a, b) => { for (const o of q.orderBy!) { const c = cmp(a[o.field], b[o.field], o.dir === "desc" ? -1 : 1); if (c) return c; } return 0; });
  else r = r.sort((a, b) => cmp(a.id, b.id, 1));
  const from = Number(q.cursor ?? 0), to = q.limit === undefined ? r.length : from + q.limit;
  return { rows: r.slice(from, to), ...(to < r.length ? { cursor: String(to) } : {}) };
}

export function total(rows: Doc[], agg: Agg): number {
  const v = agg.op === "count" && !agg.field ? rows.map(() => 1) : rows.map((d) => d[agg.field ?? ""]).filter((x): x is number => typeof x === "number");
  if (agg.op === "count") return v.length;
  if (!v.length) return 0;
  return agg.op === "sum" ? v.reduce((a, b) => a + b, 0) : agg.op === "avg" ? v.reduce((a, b) => a + b, 0) / v.length : agg.op === "min" ? Math.min(...v) : Math.max(...v);
}
