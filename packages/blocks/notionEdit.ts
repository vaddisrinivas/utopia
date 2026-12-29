// Editing a Notion database (ADR 0073 §7, ADR 0070 R5): cells by property type, add/rename/remove a property, add a row, the filter and sort a person builds, the views of a database.
// Pure and in Notion's own shapes, so every change is one write into the data model and syncs and undoes like any other.
import type { Database, NotionColor, Page, PropertySchema, PropertyType, PropertyValue } from "./notion";
import { parseNumber } from "@utopia/util/decimal";
import { newId } from "@utopia/util/id";
import { run } from "./editor";
import { plain } from "./notionView";

type Schema = Record<string, PropertySchema>;
const none = {} as Record<string, never>;
/** The property types a person can add or change inline (the computed and system ones are shown, not edited). */
export const EDITABLE: readonly PropertyType[] = ["rich_text", "number", "select", "multi_select", "status", "date", "checkbox", "url", "email", "phone_number", "people", "files"];
export const ADDABLE: readonly PropertyType[] = [...EDITABLE, "created_time", "last_edited_time"];

export function newProperty(name: string, type: PropertyType): PropertySchema {
  const id = newId(), base = { id, name } as const;
  switch (type) {
    case "number": return { ...base, type, number: { format: "number" } };
    case "select": case "multi_select": return { ...base, type, [type]: { options: [] } } as PropertySchema;
    case "status": return { ...base, type, status: { options: ["Not started", "In progress", "Done"].map((n) => ({ id: newId(), name: n })), groups: [] } };
    case "formula": return { ...base, type, formula: { expression: "" } };
    default: return { ...base, type, [type]: none } as PropertySchema;
  }
}
/** The empty value of a property: what a new row or a new column starts with. */
export function emptyValue(s: PropertySchema): PropertyValue {
  switch (s.type) {
    case "title": return { type: "title", title: [] };
    case "rich_text": return { type: "rich_text", rich_text: [] };
    case "number": return { type: "number", number: null };
    case "select": return { type: "select", select: null };
    case "status": return { type: "status", status: s.status.options[0] ? { name: s.status.options[0].name } : null };
    case "multi_select": return { type: "multi_select", multi_select: [] };
    case "date": return { type: "date", date: null };
    case "checkbox": return { type: "checkbox", checkbox: false };
    case "people": return { type: "people", people: [] };
    case "files": return { type: "files", files: [] };
    case "url": return { type: "url", url: null };
    case "email": return { type: "email", email: null };
    case "phone_number": return { type: "phone_number", phone_number: null };
    case "relation": return { type: "relation", relation: [] };
    case "created_time": return { type: "created_time", created_time: new Date().toISOString() };
    case "last_edited_time": return { type: "last_edited_time", last_edited_time: new Date().toISOString() };
    default: return { type: "rich_text", rich_text: [] };
  }
}
/** What a cell editor typed, as the property's Notion value. Text for select names, `a, b` for multi-select, `2026-01-05` or `2026-01-05 → 2026-01-09` for dates. */
export function valueFor(s: PropertySchema, raw: unknown): PropertyValue {
  const t = typeof raw === "string" ? raw : raw == null ? "" : String(raw);
  switch (s.type) {
    case "title": return { type: "title", title: t ? [run(t)] : [] };
    case "rich_text": return { type: "rich_text", rich_text: t ? [run(t)] : [] };
    case "number": { return { type: "number", number: parseNumber(t) }; }
    case "select": return { type: "select", select: t ? { name: t } : null };
    case "status": return { type: "status", status: t ? { name: t } : null };
    case "multi_select": return { type: "multi_select", multi_select: Array.isArray(raw) ? (raw as string[]).map((name) => ({ name })) : t.split(",").map((x) => x.trim()).filter(Boolean).map((name) => ({ name })) };
    case "date": { const [a, b] = t.split(/\s*(?:→|\.\.)\s*|\s+to\s+/); return { type: "date", date: a ? { start: a, end: b || null, time_zone: null } : null }; }
    case "checkbox": return { type: "checkbox", checkbox: raw === true || t === "true" || t === "✓" };
    case "url": return { type: "url", url: t || null };
    case "email": return { type: "email", email: t || null };
    case "phone_number": return { type: "phone_number", phone_number: t || null };
    default: return emptyValue(s);
  }
}
/** The row's page with one property set (and its last-edited time moved). */
export function setCell(page: Page, schema: PropertySchema, raw: unknown, now = new Date().toISOString()): Page {
  return { ...page, last_edited_time: now, properties: { ...page.properties, [schema.name]: { ...valueFor(schema, raw), id: schema.id } as PropertyValue } };
}
/** Options a select-like property has, plus a new one when `name` is new (a person typing a new option makes it). */
export function withOption(s: PropertySchema, name: string, color?: NotionColor): PropertySchema {
  if (s.type !== "select" && s.type !== "multi_select" && s.type !== "status") return s;
  const body = (s as unknown as Record<string, { options: { name: string }[] }>)[s.type];
  if (!name || body.options.some((o) => o.name === name)) return s;
  return { ...s, [s.type]: { ...body, options: [...body.options, { id: newId(), name, ...(color ? { color } : {}) }] } } as PropertySchema;
}

export type Table = { schema: Database | { properties: Schema }; rows: Page[] };
/** A database with a new property: every row gets its empty value. */
export function addProperty(db: { properties: Schema }, rows: Page[], name: string, type: PropertyType): { properties: Schema; rows: Page[] } {
  let n = name.trim() || "Property", k = 1;
  while (db.properties[n]) n = `${name.trim() || "Property"} ${++k}`;
  const s = newProperty(n, type);
  return { properties: { ...db.properties, [n]: s }, rows: rows.map((r) => ({ ...r, properties: { ...r.properties, [n]: { ...emptyValue(s), id: s.id } as PropertyValue } })) };
}
const canRename = (props: Schema, from: string, to: string) => !!to.trim() && to.trim() !== from && !props[to.trim()] && !!props[from];
const REFS = ["property", "groupBy", "dateProperty", "relation_property_name"];
/** Everything beside the rows that names a property (views, buttons, automations, reminders, formulas), after `from` became `to`. */
export function renameRefs<T>(v: T, props: Schema, from: string, to: string): T {
  if (!canRename(props, from, to)) return v;
  const name = to.trim(), f = (x: unknown, key = ""): unknown => (typeof x === "string" ? (REFS.includes(key) && x === from ? name : x.replaceAll(`prop(${JSON.stringify(from)})`, `prop(${JSON.stringify(name)})`))
    : Array.isArray(x) ? x.map((y) => (key === "properties" && y === from ? name : f(y))) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [(key === "set" || key === "add") && k === from ? name : k, f(y, k)])) : x);
  return f(v) as T;
}
/** A filter without the conditions on a property, also inside `and` and `or`; undefined when none is left. */
const without = (f: Record<string, unknown>, gone: string): Record<string, unknown> | undefined => {
  const k = ["and", "or"].find((x) => Array.isArray(f[x]));
  if (!k) return f.property === gone ? undefined : f;
  const list = (f[k] as Record<string, unknown>[]).flatMap<Record<string, unknown>>((x) => without(x, gone) ?? []);
  return list.length > 1 ? { [k]: list } : list[0];
};
/** The views without a property that was removed: its conditions, sorts and column go, a board or calendar takes the next property that fits. */
export function dropRefs(views: View[], props: Schema, gone: string): View[] {
  if (props[gone]?.type === "title" || !props[gone]) return views;
  const rest = Object.fromEntries(Object.entries(props).filter(([k]) => k !== gone));
  return views.map((v) => { const next = newView(v.type, rest); return { ...v, ...(v.filter && { filter: without(v.filter, gone) }), ...(v.sorts && { sorts: v.sorts.filter((s) => s.property !== gone) }), ...(v.properties && { properties: v.properties.filter((p) => p !== gone) }), ...(v.groupBy === gone && { groupBy: next.groupBy }), ...(v.dateProperty === gone && { dateProperty: next.dateProperty }) }; });
}
export function renameProperty(db: { properties: Schema }, rows: Page[], from: string, to: string): { properties: Schema; rows: Page[] } {
  if (!canRename(db.properties, from, to)) return { properties: db.properties, rows };
  const name = to.trim();
  const swap = <T,>(o: Record<string, T>, f: (v: T) => T) => Object.fromEntries(Object.entries(o).map(([k, v]) => (k === from ? [name, f(v)] : [k, v])));
  return { properties: renameRefs(swap(db.properties, (s) => ({ ...s, name })), db.properties, from, to), rows: rows.map((r) => ({ ...r, properties: swap(r.properties, (v) => v) })) };
}
/** The title property is never removed (a database needs one). */
export function removeProperty(db: { properties: Schema }, rows: Page[], name: string): { properties: Schema; rows: Page[] } {
  if (db.properties[name]?.type === "title" || !db.properties[name]) return { properties: db.properties, rows };
  const drop = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== name));
  return { properties: drop(db.properties), rows: rows.map((r) => ({ ...r, properties: drop(r.properties) })) };
}
export const titleOf = (db: { properties: Schema }) => Object.values(db.properties).find((p) => p.type === "title")?.name ?? "Name";
/** A new row: every property empty, the title set; a `group` presets one property (a card added to a board column). */
export function newRow(db: { properties: Schema }, title = "", preset: Record<string, unknown> = {}, now = new Date().toISOString()): Page {
  const properties = Object.fromEntries(Object.values(db.properties).map((s) => [s.name, { ...(s.type === "title" ? valueFor(s, title) : s.name in preset ? valueFor(s, preset[s.name]) : emptyValue(s)), id: s.id } as PropertyValue]));
  return { object: "page", id: newId(), created_time: now, last_edited_time: now, properties, children: [] };
}
export const rowTitle = (db: { properties: Schema }, r: Page) => { const t = r.properties[titleOf(db)]; return t?.type === "title" ? plain(t.title) : ""; };

// ---- filters and sorts a person builds ----
export type Op = { id: string; label: string; needs: boolean };
const T: Op[] = [{ id: "contains", label: "contains", needs: true }, { id: "does_not_contain", label: "does not contain", needs: true }, { id: "equals", label: "is", needs: true }, { id: "does_not_equal", label: "is not", needs: true }, { id: "starts_with", label: "starts with", needs: true }, { id: "is_empty", label: "is empty", needs: false }, { id: "is_not_empty", label: "is not empty", needs: false }];
const N: Op[] = [{ id: "equals", label: "=", needs: true }, { id: "greater_than", label: ">", needs: true }, { id: "less_than", label: "<", needs: true }, { id: "is_empty", label: "is empty", needs: false }, { id: "is_not_empty", label: "is not empty", needs: false }];
const S: Op[] = [{ id: "equals", label: "is", needs: true }, { id: "does_not_equal", label: "is not", needs: true }, { id: "is_empty", label: "is empty", needs: false }, { id: "is_not_empty", label: "is not empty", needs: false }];
const D: Op[] = [{ id: "equals", label: "is", needs: true }, { id: "before", label: "is before", needs: true }, { id: "after", label: "is after", needs: true }, { id: "is_empty", label: "is empty", needs: false }, { id: "is_not_empty", label: "is not empty", needs: false }];
const B: Op[] = [{ id: "equals", label: "is", needs: true }];
/** The conditions a property type offers. */
export const opsFor = (type: PropertyType): Op[] => (type === "number" ? N : type === "select" || type === "status" ? S : type === "multi_select" ? [{ id: "contains", label: "contains", needs: true }, { id: "does_not_contain", label: "does not contain", needs: true }, ...S.slice(2)] : type === "date" || type === "created_time" || type === "last_edited_time" ? D : type === "checkbox" ? B : T);
const KEY: Partial<Record<PropertyType, string>> = { title: "title", rich_text: "rich_text", number: "number", select: "select", status: "status", multi_select: "multi_select", date: "date", checkbox: "checkbox", url: "url", email: "email", phone_number: "phone_number" };
/** A Notion filter condition: `{property: "Status", select: {equals: "Done"}}`. */
export function condition(s: PropertySchema, op: string, value: unknown = ""): Record<string, unknown> {
  const spec = opsFor(s.type).find((o) => o.id === op) ?? opsFor(s.type)[0], key = KEY[s.type] ?? "rich_text";
  const v = !spec.needs ? true : s.type === "number" ? parseNumber(value) : s.type === "checkbox" ? value === true || value === "true" : String(value);
  return { property: s.name, [key]: { [spec.id]: v } };
}
/** The conditions in a filter, the way the filter bar lists them (a flat `and`, or one condition). */
export const conditions = (f: Record<string, unknown> | undefined): Record<string, unknown>[] => (!f || !Object.keys(f).length ? [] : Array.isArray(f.and) ? (f.and as Record<string, unknown>[]) : [f]);
export const toFilter = (list: Record<string, unknown>[]): Record<string, unknown> | undefined => (list.length === 0 ? undefined : list.length === 1 ? list[0] : { and: list });
/** [property, op, value] of a condition, for showing it. */
export function describe(c: Record<string, unknown>): { property: string; op: string; value: unknown } {
  const [, rule] = Object.entries(c).find(([k]) => k !== "property") ?? ["", {}], [op, value] = Object.entries((rule ?? {}) as Record<string, unknown>)[0] ?? ["equals", ""];
  return { property: String(c.property ?? ""), op, value };
}
export type Sort = { property: string; direction: "ascending" | "descending" };
/** Clicking a column's sort: ascending, then descending, then off. */
export function cycleSort(sorts: Sort[] | undefined, property: string): Sort[] {
  const cur = (sorts ?? []).find((s) => s.property === property);
  return !cur ? [{ property, direction: "ascending" }] : cur.direction === "ascending" ? [{ property, direction: "descending" }] : [];
}

// ---- views ----
export const VIEW_TYPES = ["table", "board", "list", "gallery", "calendar", "timeline", "chart"] as const;
export type ViewType = (typeof VIEW_TYPES)[number];
export type View = { id: string; name: string; type: ViewType; filter?: Record<string, unknown>; sorts?: Sort[]; groupBy?: string; dateProperty?: string; properties?: string[] };
const NAMES: Record<ViewType, string> = { table: "Table", board: "Board", list: "List", gallery: "Gallery", calendar: "Calendar", timeline: "Timeline", chart: "Chart" };
/** A new view of `type`, with the property it needs chosen from the schema (a board groups by the first select or status; a calendar uses the first date). */
export function newView(type: ViewType, props: Schema, taken: readonly string[] = []): View {
  const list = Object.values(props), by = list.find((p) => p.type === "status") ?? list.find((p) => p.type === "select"), date = list.find((p) => p.type === "date");
  let name = NAMES[type], k = 1;
  while (taken.includes(name)) name = `${NAMES[type]} ${++k}`;
  return { id: newId(), name, type, ...(type === "board" || type === "chart" ? { groupBy: by?.name ?? list.find((p) => p.type === "title")?.name } : {}), ...(type === "calendar" || type === "timeline" ? { dateProperty: date?.name } : {}) };
}
