// CSV in and out of one list, by the list's shape (C3). Pure: the file picker and share sheet live in shell/sys/import.ts and appsettings.ts.
import type { JsonObject } from "@utopia/a2ui";
import { newId } from "@utopia/util/id";
import { coerce, initialData, shapeOf, typeOf, type Shape, type UtopiaPackage } from "@utopia/runtime/package";
import { parseCsv, toCsv } from "@utopia/blocks/csvText";

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const HIDDEN = new Set(["id", "at"]); // the runtime adds these; they are not columns

/** The lists an app has: those with a shape, or holding items now. */
export function csvLists(pkg: UtopiaPackage, data: JsonObject | undefined): string[] {
  const keys = new Set([...Object.keys(initialData(pkg)), ...Object.keys(data ?? {})]);
  return [...keys].filter((k) => { const v = (data ?? initialData(pkg))[k]; return shapeOf(pkg, k) || (Array.isArray(v) && v.some(isObj)); });
}

/** The columns of a list: its shape, else the fields of the items it holds. */
export function columns(pkg: UtopiaPackage, data: JsonObject | undefined, list: string): Shape {
  const shape = shapeOf(pkg, list);
  if (shape) return shape;
  const items = data?.[list];
  const out: Shape = {};
  if (Array.isArray(items)) for (const it of items) if (isObj(it)) for (const [k, v] of Object.entries(it)) { const t = HIDDEN.has(k) ? undefined : typeOf(v); if (t && !out[k]) out[k] = t; }
  return out;
}

export const csvName = (pkg: UtopiaPackage, list: string) => `${pkg.utopia.id}-${list}.csv`.replace(/[^\w.-]+/g, "-");

/** One header row of field names, then an item per row. Choices that hold several values are JSON, like any object in toCsv. */
export function exportCsv(pkg: UtopiaPackage, data: JsonObject | undefined, list: string): string {
  const cols = Object.keys(columns(pkg, data, list)), items = Array.isArray(data?.[list]) ? (data![list] as unknown[]).filter(isObj) : [];
  return toCsv([cols, ...items.map((it) => cols.map((c) => it[c]))]);
}


/** Nothing the file said is thrown away: columns with no field, the file's own record, and a value before it was converted go to the item's `$raw` (a sidecar the app ignores, kept by backup and JSON export). */
export function keepRaw(item: Record<string, unknown>, row: Record<string, unknown>, unmapped: string[], original: Record<string, unknown> = {}) {
  const columns = Object.fromEntries(unmapped.filter((k) => row[k] !== undefined).map((k) => [k, row[k]])), raw = { ...(row.$raw !== undefined ? { record: row.$raw } : {}), ...(Object.keys(columns).length ? { columns } : {}), ...(Object.keys(original).length ? { original } : {}) };
  return Object.keys(raw).length ? { ...item, $raw: raw } : item;
}

export type Import = { mapped: string[]; unknown: string[]; lost: string[]; items: Record<string, unknown>[] };

/** What a CSV export leaves out of this list: item keys that aren't columns, ids and times, other lists, and what a single cell can't hold. */
export function exportLoss(pkg: UtopiaPackage, data: JsonObject | undefined, list: string): string[] {
  const cols = columns(pkg, data, list), items = Array.isArray(data?.[list]) ? (data![list] as unknown[]).filter(isObj) : [];
  const extra = [...new Set(items.flatMap((it) => Object.keys(it)))].filter((k) => !HIDDEN.has(k) && !(k in cols));
  const pics = Object.entries(cols).filter(([, t]) => t === "image").map(([f]) => f);
  return [
    ...extra.map((k) => `field ${k} (it is not one of the list's columns)`),
    ...pics.map((f) => `pictures in ${f} (only their addresses are written)`),
    "item ids and edit times (importing again adds new items)",
    ...Object.keys(data ?? {}).filter((k) => k !== list && Array.isArray(data![k]) && (data![k] as unknown[]).length).map((k) => `list ${k} (one CSV holds one list)`),
  ];
}
/** Columns match fields by header name, any case. Unknown columns are listed and skipped; an empty cell leaves the field out. Every item gets a new id. */
export function parseImport(pkg: UtopiaPackage, data: JsonObject | undefined, list: string, text: string): Import {
  const shape = columns(pkg, data, list), byName = new Map(Object.keys(shape).map((k) => [k.toLowerCase(), k]));
  const [head, ...rows] = parseCsv(text);
  if (!head) throw new Error("That file is empty");
  const map = head.map((h) => byName.get(h.trim().toLowerCase())), mapped = [...new Set(map.filter((x): x is string => !!x))];
  const unknown = head.filter((h, i) => !map[i] && h.trim());
  if (!mapped.length) throw new Error(`No column matches ${list}: expected ${Object.keys(shape).join(", ")}`);
  const ext = head.findIndex((h) => /^(external ?id|id)$/i.test(h.trim())), isKey = (h: string) => /^(external ?id|id)$/i.test(h.trim()); // the source's own key for the row: importing again updates it in place
  const items = rows.map((r) => {
    const item: Record<string, unknown> = { id: ext >= 0 && r[ext] ? `csv-${r[ext].replace(/[^\w.-]+/g, "_")}` : newId() }, original: Record<string, unknown> = {}, row: Record<string, unknown> = {};
    head.forEach((h, i) => { if (!map[i] && h.trim() && !isKey(h) && (r[i] ?? "") !== "") row[h] = r[i]; });
    map.forEach((f, i) => { if (f && (r[i] ?? "") !== "") { item[f] = coerce(r[i], shape[f]); if (JSON.stringify(item[f]) !== JSON.stringify(r[i])) original[f] = r[i]; } });
    return keepRaw(item, row, Object.keys(row), original); // nothing the file said is thrown away
  });
  const left = unknown.filter((h) => !isKey(h));
  return { mapped, unknown: left, lost: left.map((h) => `column ${h} (kept with each item in $raw)`), items };
}

/** The data with the list extended (Append) or swapped (Replace). Appending an item whose id is already there is the same item: fields it lacked are filled in, and where the file says something different the person's value stays and the file's goes to `$alt` (both kept, nothing overwritten silently). Importing the same file twice adds nothing. */
export const withItems = (data: JsonObject | undefined, list: string, items: Record<string, unknown>[], how: "append" | "replace"): JsonObject => {
  const had = how === "append" && Array.isArray(data?.[list]) ? (data![list] as unknown[]) : [], fresh = new Map(items.map((it) => [it.id, it]));
  const seen = new Set<unknown>(), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const kept = had.map((it) => {
    if (!isObj(it) || !fresh.has(it.id)) return it;
    seen.add(it.id);
    const { $raw, $alt, ...row } = fresh.get(it.id)!, mine = it as Record<string, unknown>, differs = Object.entries(row).filter(([k, v]) => k !== "id" && k !== "at" && k in mine && !same(mine[k], v));
    return { ...row, ...mine, ...($raw !== undefined && !("$raw" in mine) ? { $raw } : {}), ...(differs.length ? { $alt: { ...(isObj(mine.$alt) ? mine.$alt : {}), ...Object.fromEntries(differs) } } : {}) };
  });
  return { ...data, [list]: [...kept, ...items.filter((it) => !seen.has(it.id))] } as JsonObject;
};
