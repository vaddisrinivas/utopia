// ADR 0065 (D1): the `data` tool family: filter, sort, group, join, stats and CSV, as pure functions on rows given in the call (no storage, no network).
// An app lists them in `utopia.uses` ("data.filter") and calls them through `tool.call`; the comparisons are storage's own (sync/storage/base.ts), the `rule` form is json-logic.
// @ts-expect-error json-logic-js ships no types
import jsonLogic from "json-logic-js";
import { matches, run, total } from "@utopia/sync/storage/base";
import { parseCsv, toCsv } from "@utopia/blocks/csvText";
import type { Doc } from "../../spec/v3/storage";

type Row = Record<string, unknown>;
const rows = (v: unknown, name = "rows"): Row[] => { if (!Array.isArray(v) || !v.every((r) => r && typeof r === "object" && !Array.isArray(r))) throw new Error(`${name} must be a list of objects`); return v as Row[]; };
const str = (v: unknown, name: string) => { if (typeof v !== "string" || !v) throw new Error(`${name} must be a field name`); return v; };
const num = (r: Row, f: string) => r[f];

/** The p-th percentile (0..100, linear between neighbours) of numbers. */
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), i = (Math.min(100, Math.max(0, p)) / 100) * (s.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

type Tool = (input: Row) => unknown;
export const DATA_TOOLS: Record<string, { name: string; summary: string; run: Tool }> = {
  "data.filter": { name: "Filter rows", summary: "Keep rows that match `where` (field = value, or { $lt, $lte, $gt, $gte, $in, $prefix }) and/or a json-logic `rule` over the row.", run: (i) => {
    const r = rows(i.rows), where = i.where as Row | undefined, rule = i.rule;
    return r.filter((d) => matches(d as Doc, where) && (rule === undefined || !!jsonLogic.apply(rule, d)));
  } },
  "data.sort": { name: "Sort rows", summary: "Sort by one or more fields; missing values go last.", run: (i) => {
    const by = (Array.isArray(i.by) ? i.by : [i.by]).map((b) => (typeof b === "string" ? { field: b, dir: "asc" as const } : { field: str((b as Row)?.field, "by.field"), dir: (b as Row).dir === "desc" ? ("desc" as const) : ("asc" as const) }));
    return run(rows(i.rows) as Doc[], { orderBy: by }).rows;
  } },
  "data.group": { name: "Group rows", summary: "Group by a field; each group has its rows, count and (with `op` and `field`) sum, avg, min or max.", run: (i) => {
    const by = str(i.by, "by"), op = (i.op ?? "count") as "count" | "sum" | "avg" | "min" | "max", field = i.field as string | undefined, g = new Map<string, Row[]>();
    for (const r of rows(i.rows)) { const k = String(r[by] ?? ""); g.set(k, [...(g.get(k) ?? []), r]); }
    return [...g].map(([key, rs]) => ({ key, count: rs.length, value: total(rs as Doc[], { op, field }), rows: rs }));
  } },
  "data.join": { name: "Join two lists", summary: "Match each `left` row to the `right` rows whose `rightOn` (default id) equals its `on` field; `kind` inner (default) or left. Right fields are added under `as`.", run: (i) => {
    const on = str(i.on, "on"), rightOn = typeof i.rightOn === "string" ? i.rightOn : "id", as = typeof i.as === "string" ? i.as : "to", idx = new Map<string, Row[]>();
    for (const r of rows(i.right, "right")) { const k = JSON.stringify(r[rightOn]); idx.set(k, [...(idx.get(k) ?? []), r]); }
    return rows(i.left, "left").flatMap((l) => { const m = idx.get(JSON.stringify(l[on])) ?? []; return m.length ? m.map((r) => ({ ...l, [as]: r })) : i.kind === "left" ? [{ ...l, [as]: null }] : []; });
  } },
  "data.stats": { name: "Statistics of a field", summary: "count, sum, avg, min, max and percentiles (`p`: [50, 90]) of a number field; non-numbers are skipped.", run: (i) => {
    const f = str(i.field, "field"), xs = rows(i.rows).map((r) => num(r, f)).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
    const ps = Array.isArray(i.p) ? (i.p as unknown[]).map(Number) : [];
    return { count: xs.length, sum: xs.reduce((a, b) => a + b, 0), avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, min: xs.length ? Math.min(...xs) : null, max: xs.length ? Math.max(...xs) : null, percentiles: Object.fromEntries(ps.map((p) => [String(p), percentile(xs, p)])) };
  } },
  "data.csv.parse": { name: "CSV to rows", summary: "Parse CSV text (RFC 4180): the first line is the header unless `header` is false (then columns are c0, c1…).", run: (i) => {
    if (typeof i.text !== "string") throw new Error("text must be CSV text");
    const all = parseCsv(i.text, typeof i.delimiter === "string" ? i.delimiter : ","), head = i.header === false ? all[0]?.map((_, k) => `c${k}`) ?? [] : all[0] ?? [], body = i.header === false ? all : all.slice(1);
    return body.filter((r) => r.length > 1 || r[0] !== "").map((r) => Object.fromEntries(head.map((h, k) => [h, r[k] ?? ""])));
  } },
  "data.csv.stringify": { name: "Rows to CSV", summary: "Write rows as CSV text: a header line of `columns` (default: the fields of the first rows), then a line per row.", run: (i) => {
    const r = rows(i.rows), cols = Array.isArray(i.columns) ? (i.columns as string[]) : [...new Set(r.flatMap(Object.keys))];
    return (toCsv([cols, ...r.map((x) => cols.map((c) => x[c]))], typeof i.delimiter === "string" ? i.delimiter : ","));
  } },
};
export const isDataTool = (id: string) => Object.hasOwn(DATA_TOOLS, id);
/** A data tool by id, run on its input. Throws a plain sentence on bad input. */
export const runDataTool = (id: string, input: Row) => DATA_TOOLS[id].run(input);
