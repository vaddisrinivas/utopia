// Where a number comes from (docs/guide/explain.md): tap a total and see the rows that made it and the ones left out, what was filled in
// by default, which lists and actions feed it, and a what-if on a copy that saves nothing. Read-only: it never writes an app's data.
import { ROOT_SCOPE, evaluate, getAt, parsePointer, type JsonObject } from "@utopia/a2ui";
import { utopiaCatalogSpec, type UtopiaPackage } from "./package";
import { AppRuntime } from "./runtime";
import { getConfig } from "./appsettingsConfig";
import { isObj } from "@utopia/util/obj";

type Row = JsonObject;
/** Developer detail (function names, paths, kinds) shows only with Debug on: a debug build or the Debug switch on this device (ADR 0064). */
export const debugOn = () => getConfig().debug; // the user's config (ADR 0065), which counts EXPO_PUBLIC_UTOPIA_DEBUG and `utopia:debug`
const KIND: Record<string, string> = { sum: "Total", avg: "Average", min: "Lowest", max: "Highest", count: "Number of rows" };
const nameOf = (p: string) => { const t = (p.split("/").filter(Boolean).pop() ?? p).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const AGG = new Set(["sum", "avg", "min", "max", "count"]);
const ev = (expr: unknown, data: unknown): unknown => { try { return evaluate(expr as never, { data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions } as never); } catch { return undefined; } };
const list = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isObj) as Row[] : []);
/** The first aggregate (sum, avg, min, max, count) inside an expression, outermost first. */
function aggregate(e: unknown): { fn: string; args: Record<string, unknown> } | null {
  if (!isObj(e)) return null;
  if (typeof e["@call"] === "string" && AGG.has(e["@call"]) && isObj(e.args)) return { fn: e["@call"], args: e.args };
  for (const v of Object.values(e.args && isObj(e.args) ? e.args : e)) { const a = aggregate(v); if (a) return a; }
  return null;
}
/** A row in a few words: its title, name or text, else its first text field. Never an id (`id`, `…Id`): it means nothing to a person. */
const labelOf = (r: Row): string => { const k = ["title", "name", "text", "label"].find((x) => typeof r[x] === "string" && r[x]); return String(k ? r[k] : Object.entries(r).find(([f, v]) => typeof v === "string" && v && f !== "id" && !f.endsWith("Id"))?.[1] ?? "?").slice(0, 60); };
const same = (a: Row, b: Row) => (a.id !== undefined ? a.id === b.id : JSON.stringify(a) === JSON.stringify(b));

type Counted = { label: string; value?: unknown };
export type Explained = { fn: string; field?: string; total: unknown; counted: Counted[]; left: Counted[]; defaulted: Counted[] };
/** What made the number at `path` (a computed value): the rows it counted, the rows a filter left out, and the rows whose `field` was missing (sum, avg, min and max skip those, count does not look). Null for a value that is not an aggregate of a list. */
export function explainValue(pkg: UtopiaPackage, data: JsonObject, path: string): Explained | null {
  const expr = pkg.utopia.computed?.[path], agg = aggregate(expr);
  if (!agg) return null;
  const { fn, args } = agg, field = typeof args.field === "string" ? args.field : undefined, src = args.list;
  const filters = ["where", "search", "below", "above"].filter((k) => args[k] !== undefined);
  const inner = isObj(src) && (src["@call"] === "filter" || src["@call"] === "exclude") && isObj(src.args) ? src.args.list : undefined;
  let base: Row[], counted: Row[]; // everything the list held, and what the number used of it
  if (inner !== undefined) (base = list(ev(inner, data)), counted = list(ev(src, data)));
  else if (filters.length) (base = list(ev(src, data)), counted = list(ev({ "@call": "filter", args: { list: src, ...Object.fromEntries(filters.map((k) => [k, args[k]])) } }, data)));
  else base = counted = list(ev(src, data));
  const left = base.filter((r) => !counted.some((k) => same(k, r)));
  const missing = (r: Row) => !!field && fn !== "count" && (r[field] === undefined || r[field] === null || r[field] === "" || !Number.isFinite(Number(r[field])));
  const row = (r: Row): Counted => ({ label: labelOf(r), ...(field && { value: r[field] }) });
  return { fn: debugOn() ? fn : (KIND[fn] ?? fn), field, total: getAt(data, parsePointer(path) ?? []), counted: counted.slice(0, 50).map(row), left: left.slice(0, 50).map(row), defaulted: counted.filter(missing).slice(0, 50).map(row) };
}

export type Source = { path: string; kind: "computed" | "list" | "value" | "shared"; actions: string[]; from: Source[] };
const pointers = (e: unknown, out = new Set<string>()): Set<string> => { if (Array.isArray(e)) e.forEach((x) => pointers(x, out)); else if (isObj(e)) for (const [k, v] of Object.entries(e)) k === "@path" && typeof v === "string" ? out.add(v) : pointers(v, out); return out; };
const top = (p: string) => `/${p.split("/")[1] ?? ""}`;
/** The actions whose ops write under `root` (a list or value), by name. */
const writers = (pkg: UtopiaPackage, root: string): string[] => Object.entries(pkg.utopia.actions ?? {}).filter(([, ops]) => JSON.stringify(ops, (k, v) => (["set", "add", "remove", "patch", "toggle", "inc", "move", "reset", "each"].includes(k) && typeof v === "string" && (top(v) === root || v === root) ? "@@hit" : v)).includes("@@hit")).map(([n]) => n);
/** Where a number comes from, without code: the computed values and lists it reads, down to the data, and the actions that write that data. */
export function sources(pkg: UtopiaPackage, path: string, seen = new Set<string>()): Source {
  const root = top(path), computed = pkg.utopia.computed?.[path];
  if (seen.has(path)) return { path, kind: "computed", actions: [], from: [] };
  seen.add(path);
  if (path.startsWith("/$apps/")) return { path, kind: "shared", actions: [], from: [] };
  if (computed !== undefined) return { path, kind: "computed", actions: [], from: [...pointers(computed)].filter((p) => p !== path).map((p) => sources(pkg, p, seen)) };
  const isList = Object.keys(pkg.utopia.lists ?? {}).includes(root.slice(1));
  return { path, kind: isList ? "list" : "value", actions: writers(pkg, root), from: [] };
}
/** `sources` as lines a person reads: "Total ← expenses (list; written by add, remove)". */
export const sourceLines = (s: Source, depth = 0): string[] => [debugOn() ? `${"  ".repeat(depth)}${s.path} (${s.kind}${s.actions.length ? `; written by ${s.actions.join(", ")}` : ""})` : `${"  ".repeat(depth)}${nameOf(s.path)}`, ...s.from.flatMap((x) => sourceLines(x, depth + 1))]; // plain: only the name of each thing, unless Debug is on

/** What-if on a copy: sets `path` to `value` in a copy of the data, runs the app's computed values, and returns each one that changed (before, after). Saves nothing. */
export function whatIf(pkg: UtopiaPackage, data: JsonObject, path: string, value: unknown): { path: string; before: unknown; after: unknown }[] {
  const copy = (d: JsonObject) => new AppRuntime(pkg, structuredClone(d), { save: () => undefined }, true);
  const was = copy(data), now = copy(data);
  void now.run([{ set: path, to: value as never }], {}).catch(() => undefined);
  return Object.keys(pkg.utopia.computed ?? {}).flatMap((p) => { const seg = parsePointer(p) ?? [], a = getAt(was.data, seg), b = getAt(now.data, seg); return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ path: p, before: a, after: b }]; });
}

/** Rows that do not look like the rest of their list: a number field holding text, a date field in another format, a choice spelled two ways, stray spaces. With the rows as examples; no score. */
export function oddRows(rows: Row[]): { field: string; row: string; why: string }[] {
  const out: { field: string; row: string; why: string }[] = [], fields = new Set(rows.flatMap((r) => Object.keys(r)));
  for (const f of fields) {
    if (f === "id" || f === "at") continue;
    const vals = rows.map((r) => ({ r, v: r[f] })).filter((x) => x.v !== undefined && x.v !== null && x.v !== "");
    if (vals.length < 3) continue;
    const kind = (v: unknown) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) && typeof v !== "boolean") ? "number" : typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? "date" : typeof v === "string" && /^\d{1,2}[/.]\d{1,2}[/.]\d{2,4}$/.test(v) ? "otherdate" : typeof v;
    const counts = new Map<string, number>();
    for (const x of vals) counts.set(kind(x.v), (counts.get(kind(x.v)) ?? 0) + 1);
    const [main, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (n >= vals.length * 0.6) for (const x of vals) if (kind(x.v) !== main && (main === "number" || main === "date")) out.push({ field: f, row: labelOf(x.r), why: `${JSON.stringify(x.v)} in a ${main} field` });
    const texts = vals.filter((x) => typeof x.v === "string").map((x) => ({ ...x, s: String(x.v) }));
    for (const x of texts) if (x.s !== x.s.trim() || /\s{2,}/.test(x.s)) out.push({ field: f, row: labelOf(x.r), why: `extra spaces in ${JSON.stringify(x.s)}` });
    const spell = new Map<string, Map<string, number>>();
    for (const x of texts) { const k = x.s.trim().toLowerCase(), m = spell.get(k) ?? new Map(); m.set(x.s.trim(), (m.get(x.s.trim()) ?? 0) + 1); spell.set(k, m); }
    for (const m of spell.values()) if (m.size > 1) { const [keep] = [...m].sort((a, b) => b[1] - a[1])[0]; for (const [s] of m) if (s !== keep) for (const x of texts.filter((t) => t.s.trim() === s)) out.push({ field: f, row: labelOf(x.r), why: `${JSON.stringify(s)} is spelled ${JSON.stringify(keep)} elsewhere` }); }
  }
  return out.slice(0, 30);
}
