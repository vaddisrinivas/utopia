// CSV in and out of one list, by the list's shape (C3). Pure: the file picker and share sheet live in shell/sys/import.ts and appsettings.ts.
import type { JsonObject } from "@utopia/a2ui";
import { newId } from "@utopia/util/id";
import { decimalMark } from "@utopia/util/decimal";
import { hash32 } from "@utopia/util/hash";
import { coerce, initialData, shapeOf, typeOf, type Shape, type UtopiaPackage } from "@utopia/runtime/package";
import { toCsv } from "@utopia/blocks/csvText";
import { readTable } from "@utopia/runtime/formats/csv";
import { isObj, safeKeys } from "@utopia/util/obj";
import { same } from "@utopia/util/json";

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
  return Object.keys(raw).length ? { ...item, $raw: safeKeys(raw) } : item; // names a sync would lose are renamed on the way in
}

export type Import = { mapped: string[]; unknown: string[]; lost: string[]; items: Record<string, unknown>[]; unread: Unread[] };

/** A number field whose text was not understood: the data row (1 is the first), the field, and the text, which the item keeps. */
export type Unread = { row: number; field: string; text: string };
export const unread = (items: Record<string, unknown>[], shape: Shape): Unread[] => items.flatMap((it, i) => Object.entries(shape).flatMap(([field, t]) => (t === "number" && typeof it[field] === "string" ? [{ row: i + 1, field, text: it[field] as string }] : [])));

/** A row's id from the source's own key. A key of ASCII letters, digits, "_", "." and "-" is used as it is; any other keeps its letters and marks, plus a hash of the exact key, so two keys never share an id. */
export const itemId = (source: string | undefined, ext: unknown) => {
  if (!source || ext == null || ext === "") return newId();
  const key = String(ext);
  return /^[\w.-]+$/.test(key) ? `${source}-${key}` : `${source}-${key.replace(/[^\p{L}\p{M}\p{N}.-]+/gu, "_")}+${hash32(key).toString(36)}`;
};

/** Ids for the rows of one file, in order: a key used again gets +2, +3. `$was` is the id earlier versions gave the row, which `withItems` looks for. */
export const keyed = (source: string | undefined) => {
  const seen = new Map<string, number>();
  return (ext: unknown): { id: string; $was?: string } => {
    const base = itemId(source, ext), n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const id = n > 1 ? `${base}+${n}` : base, was = source && ext != null && ext !== "" ? `${source}-${String(ext).replace(/[^\w.-]+/g, "_")}` : id;
    return was === id ? { id } : { id, $was: was };
  };
};

/** What a CSV export of this list does not hold. Ids and times are left out too, but they are not something a person sees. */
export type Loss = { pictures: boolean; files: boolean; lists: string[]; fields: string[] };
const NOT_A_LIST = /^(\$.*|view|ui|draft|stats)$/;
/** A value that only names something kept on this device: the cell holds the name, not the thing. A web address or a `data:` picture is whole. */
// error-ok: not a message: the pattern finds values that name a kept file
const keptFiles = (v: unknown): string[] => (typeof v === "string" ? (/^(media|file|blob|content):/.test(v) ? [v] : []) : v && typeof v === "object" ? Object.values(v).flatMap(keptFiles) : []);
export function exportLoss(pkg: UtopiaPackage, data: JsonObject | undefined, list: string): Loss {
  const cols = columns(pkg, data, list), items = Array.isArray(data?.[list]) ? (data![list] as unknown[]).filter(isObj) : [];
  const kept = items.flatMap((it) => Object.entries(it).flatMap(([k, v]) => (k.startsWith("$") ? [] : keptFiles(v).map((f) => cols[k] === "image" || /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(f)))));
  const own = items.flatMap((it) => [...Object.keys(it).filter((k) => !HIDDEN.has(k) && k[0] !== "$" && !(k in cols)), ...Object.keys(isObj(it.$raw) && isObj(it.$raw.columns) ? it.$raw.columns : {})]);
  return {
    pictures: kept.includes(true), files: kept.includes(false),
    lists: Object.entries(data ?? {}).filter(([k, v]) => k !== list && !NOT_A_LIST.test(k) && Array.isArray(v) && v.length).map(([k]) => k),
    fields: [...new Set(own)],
  };
}

/** Columns match fields by header name, any case. Unknown columns are listed and skipped; an empty cell leaves the field out. Every item gets a new id. */
export function parseImport(pkg: UtopiaPackage, data: JsonObject | undefined, list: string, text: string, locale?: string): Import {
  const shape = columns(pkg, data, list), byName = new Map(Object.keys(shape).map((k) => [k.toLowerCase(), k]));
  const [head, ...rows] = readTable(text);
  if (!head) throw new Error("That file is empty");
  const map = head.map((h) => byName.get(h.trim().toLowerCase())), mapped = [...new Set(map.filter((x): x is string => !!x))];
  const unknown = head.filter((h, i) => !map[i] && h.trim());
  if (!mapped.length) throw new Error(`No column matches ${list}: expected ${Object.keys(shape).join(", ")}`);
  const ext = head.findIndex((h) => /^(external ?id|id)$/i.test(h.trim())), isKey = (h: string) => /^(external ?id|id)$/i.test(h.trim()); // the source's own key for the row: importing again updates it in place
  const id = keyed("csv"), marks = map.map((f, i) => (f ? decimalMark(rows.map((r) => r[i]), false) : undefined)); // one column is read one way
  const items = rows.map((r) => {
    const item: Record<string, unknown> = id(ext >= 0 ? r[ext] : ""), original: Record<string, unknown> = {}, row: Record<string, unknown> = {};
    head.forEach((h, i) => { if (!map[i] && h.trim() && !isKey(h) && (r[i] ?? "") !== "") row[h] = r[i]; });
    map.forEach((f, i) => { if (f && (r[i] ?? "") !== "") { item[f] = coerce(r[i], shape[f], { decimal: marks[i], locale }); if (JSON.stringify(item[f]) !== JSON.stringify(r[i])) original[f] = r[i]; } });
    return keepRaw(item, row, Object.keys(row), original); // nothing the file said is thrown away
  });
  const left = unknown.filter((h) => !isKey(h));
  return { mapped, unknown: left, unread: unread(items, shape), lost: left.map((h) => `column ${h} (kept with each item in $raw)`), items };
}

/** The data with the list extended (Append) or swapped (Replace). Appending an item whose id is already there is the same item: fields it lacked are filled in, and where the file says something different the person's value stays and the file's goes to `$alt` (both kept, nothing overwritten silently). Importing the same file twice adds nothing. */
export const withItems = (data: JsonObject | undefined, list: string, items: Record<string, unknown>[], how: "append" | "replace"): JsonObject => {
  const had = how === "append" && Array.isArray(data?.[list]) ? (data![list] as unknown[]) : [];
  const claimed = new Set<unknown>(), ids = new Set(items.map((it) => it.id)), count = new Map<unknown, number>();
  for (const it of had) if (isObj(it)) count.set(it.id, (count.get(it.id) ?? 0) + 1);
  const by = new Map<unknown, Record<string, unknown>[]>(); // an item is found by its id, or by the id an earlier version gave it
  for (const it of items) for (const k of [it.id, it.$was]) if (k !== undefined) (by.get(k) ?? by.set(k, []).get(k)!).push(it);
  const kept = had.map((it) => {
    if (!isObj(it)) return it;
    const mine = it as Record<string, unknown>, alike = (o: Record<string, unknown>) => Object.entries(o).filter(([k, v]) => k !== "id" && k[0] !== "$" && typeof v === "string" && v !== "" && mine[k] === v).length;
    let hit: Record<string, unknown> | undefined, best = -1;
    for (const o of by.get(mine.id) ?? []) { // the same id wins a tie; an old id counts only when some text agrees, since different rows could share one
      const n = alike(o), score = o.id === mine.id ? n + 0.5 : n || -1;
      if (!claimed.has(o) && score > best) [hit, best] = [o, score];
    }
    if (!hit) return it;
    claimed.add(hit);
    const { $raw, $alt, $was: _w, ...row } = hit, differs = Object.entries(row).filter(([k, v]) => k !== "id" && k !== "at" && k in mine && !same(mine[k], v));
    const moved = hit.id !== mine.id && ((count.get(mine.id) ?? 0) > 1 || ids.has(mine.id)); // rows that shared an id get their own; a row alone under its old id keeps it
    return { ...row, ...mine, ...(moved ? { id: row.id } : {}), ...($raw !== undefined && !("$raw" in mine) ? { $raw } : {}), ...(differs.length ? { $alt: { ...(isObj(mine.$alt) ? mine.$alt : {}), ...Object.fromEntries(differs) } } : {}) };
  });
  return { ...data, [list]: [...kept, ...items.filter((it) => !claimed.has(it)).map(({ $was: _w, ...it }) => it)] } as JsonObject;
};
