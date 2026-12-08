// CSV in and out of one list, by the list's shape (C3). Pure: the file picker and share sheet live in shell/CsvSheet.tsx.
import type { JsonObject } from "../a2ui";
import { newId } from "./id";
import { coerce, initialData, shapeOf, typeOf, type Shape, type UtopiaPackage } from "./package";
import { parseCsv, toCsv } from "./csvText";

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


export type Import = { mapped: string[]; unknown: string[]; items: Record<string, unknown>[] };
/** Columns match fields by header name, any case. Unknown columns are listed and skipped; an empty cell leaves the field out. Every item gets a new id. */
export function parseImport(pkg: UtopiaPackage, data: JsonObject | undefined, list: string, text: string): Import {
  const shape = columns(pkg, data, list), byName = new Map(Object.keys(shape).map((k) => [k.toLowerCase(), k]));
  const [head, ...rows] = parseCsv(text);
  if (!head) throw new Error("That file is empty");
  const map = head.map((h) => byName.get(h.trim().toLowerCase())), mapped = [...new Set(map.filter((x): x is string => !!x))];
  const unknown = head.filter((h, i) => !map[i] && h.trim());
  if (!mapped.length) throw new Error(`No column matches ${list}: expected ${Object.keys(shape).join(", ")}`);
  const items = rows.map((r) => ({ id: newId(), ...Object.fromEntries(map.flatMap((f, i) => (f && (r[i] ?? "") !== "" ? [[f, coerce(r[i], shape[f])]] : []))) }));
  return { mapped, unknown, items };
}

/** The data with the list extended (Append) or swapped (Replace). */
export const withItems = (data: JsonObject | undefined, list: string, items: Record<string, unknown>[], how: "append" | "replace"): JsonObject => ({
  ...data, [list]: [...(how === "append" && Array.isArray(data?.[list]) ? (data![list] as unknown[]) : []), ...items],
}) as JsonObject;
