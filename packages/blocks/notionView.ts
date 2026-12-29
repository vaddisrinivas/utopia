// Notion database rows to the flat rows the views draw (ADR 0073, R3). Pure. A view reads the Notion objects as they are; this only flattens, filters, sorts, groups and counts.
import type { FormulaValue, Page, PropertySchema, PropertyValue, RichText, RollupValue } from "./notion";

export type Flat = Record<string, unknown> & { id: string; title: string; _i: number };
export type Db = { schema: { properties: Record<string, PropertySchema> }; rows: Page[] };

export const plain = (rt: RichText | undefined): string => (rt ?? []).map((r) => r.plain_text ?? (r.type === "text" ? r.text.content : r.type === "equation" ? r.equation.expression : "")).join("");
const day = (d: string | undefined | null) => (d ? d.slice(0, 10) : "");

const num = (n: number | null) => (n === null ? "" : String(n));
const yes = (on: boolean | null | undefined) => (on ? "✓" : "");
const formulaText = (f: FormulaValue): string => {
  if (f.type === "string") return f.string ?? "";
  if (f.type === "number") return num(f.number);
  if (f.type === "boolean") return yes(f.boolean);
  return f.date ? day(f.date.start) : "";
};
const rollupText = (r: RollupValue): string => {
  if (r.type === "number") return num(r.number);
  if (r.type === "date") return r.date ? day(r.date.start) : "";
  return String(r.array.length);
};
/** What a cell shows, by the property's type. */
const TEXT: { [T in PropertyValue["type"]]: (v: Extract<PropertyValue, { type: T }>) => string } = {
  title: (v) => plain(v.title),
  rich_text: (v) => plain(v.rich_text),
  number: (v) => num(v.number),
  select: (v) => v.select?.name ?? "",
  status: (v) => v.status?.name ?? "",
  multi_select: (v) => v.multi_select.map((o) => o.name).join(", "),
  date: (v) => (v.date ? day(v.date.start) + (v.date.end ? ` → ${day(v.date.end)}` : "") : ""),
  people: (v) => v.people.map((u) => u.name ?? u.person?.email ?? u.id).join(", "),
  files: (v) => v.files.map((f) => f.name ?? "").join(", "),
  checkbox: (v) => yes(v.checkbox),
  url: (v) => v.url ?? "",
  email: (v) => v.email ?? "",
  phone_number: (v) => v.phone_number ?? "",
  formula: (v) => formulaText(v.formula),
  relation: (v) => (v.relation.length ? String(v.relation.length) : ""),
  rollup: (v) => rollupText(v.rollup),
  created_time: (v) => v.created_time,
  last_edited_time: (v) => v.last_edited_time,
};

/** A property value as the text a cell shows. */
export function propText(v: PropertyValue | undefined): string {
  if (!v) return "";
  const by = v as unknown as { type: string } & Record<string, { name?: string; person?: { email?: string }; id?: string } | undefined>;
  if (by.type === "created_by" || by.type === "last_edited_by") { const u = by[by.type]; return u?.name ?? u?.person?.email ?? u?.id ?? ""; }
  return Object.hasOwn(TEXT, v.type) ? (TEXT[v.type] as (v: PropertyValue) => string)(v) : ""; // a type this doesn't know shows nothing
}
/** The comparable value: numbers and checkboxes stay typed, a date is its first day. */
const typed = (v: PropertyValue | undefined): unknown => (!v ? "" : v.type === "number" ? v.number : v.type === "checkbox" ? v.checkbox : v.type === "date" ? day(v.date?.start) : propText(v));

/** One page as a flat row: `title`, `_i` (its place in the database's rows), and each property by name. A date property also gives `<name>.end`. */
export function flat(page: Page, i: number): Flat {
  const row: Flat = { id: page.id, title: "", _i: i };
  for (const [name, v] of Object.entries(page.properties)) {
    if (v.type === "title") row.title = plain(v.title);
    row[name] = typed(v);
    if (v.type === "date") row[`${name}.end`] = day(v.date?.end);
  }
  return row;
}

type Cond = Record<string, unknown>;
const test = (v: PropertyValue | undefined, c: Cond): boolean => {
  const t = propText(v), n = v && v.type === "number" ? v.number : undefined, [kind, rule] = Object.entries(c).find(([k]) => k !== "property")!, r = (rule ?? {}) as Record<string, unknown>;
  void kind;
  if ("equals" in r) return typeof r.equals === "number" ? n === r.equals : typeof r.equals === "boolean" ? !!typed(v) === r.equals : t === r.equals;
  if ("does_not_equal" in r) return t !== r.does_not_equal;
  if ("contains" in r) return t.toLowerCase().includes(String(r.contains).toLowerCase());
  if ("does_not_contain" in r) return !t.toLowerCase().includes(String(r.does_not_contain).toLowerCase());
  if ("starts_with" in r) return t.toLowerCase().startsWith(String(r.starts_with).toLowerCase());
  if ("greater_than" in r) return n !== undefined && n !== null && n > Number(r.greater_than);
  if ("less_than" in r) return n !== undefined && n !== null && n < Number(r.less_than);
  if ("before" in r) return !!t && day(t) < String(r.before);
  if ("after" in r) return !!t && day(t) > String(r.after);
  if ("is_empty" in r) return t === "";
  if ("is_not_empty" in r) return t !== "";
  return true;
};
/** A Notion filter object (property conditions, `and`, `or`), the common conditions. Anything unknown matches. */
export const passes = (page: Page, f: Cond | undefined): boolean => {
  if (!f || !Object.keys(f).length) return true;
  if (Array.isArray(f.and)) return (f.and as Cond[]).every((x) => passes(page, x));
  if (Array.isArray(f.or)) return (f.or as Cond[]).some((x) => passes(page, x));
  return typeof f.property === "string" ? test(page.properties[f.property], f) : true;
};

/** The database's rows after `filter` and `sorts` (Notion's own shapes), flattened. */
export function rowsOf(db: Db, filter?: Cond, sorts?: { property?: string; direction?: string; timestamp?: string }[]): Flat[] {
  let pages = db.rows.map((p, i) => [p, i] as const).filter(([p]) => passes(p, filter));
  for (const s of [...(sorts ?? [])].reverse()) {
    const dir = s.direction === "descending" ? -1 : 1, key = (p: Page) => (s.property ? typed(p.properties[s.property]) : s.timestamp === "created_time" ? p.created_time : p.last_edited_time) ?? "";
    pages = [...pages].sort(([a], [b]) => { const x = key(a), y = key(b); if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1; /* empty ones last, either way */ return dir * (typeof x === "string" && typeof y === "string" ? x.localeCompare(y) : x === y ? 0 : (x as number) < (y as number) ? -1 : 1); });
  }
  return pages.map(([p, i]) => flat(p, i));
}

/** The option names of a select or status property, in the schema's order. */
export const optionsOf = (db: Db, prop: string): string[] => {
  const s = db.schema.properties[prop] as unknown as Record<string, { options?: { name: string }[] }> | undefined;
  return (s?.select ?? s?.status ?? s?.multi_select)?.options?.map((o) => o.name) ?? [];
};

/** Rows grouped by a property, then counted or summed: `[{label, value}]`, largest group order kept as first seen. */
export function aggregate(rows: Flat[], groupBy: string, how: "count" | "sum" | "average" | "min" | "max" = "count", valueProp?: string): { label: string; value: number }[] {
  const groups = new Map<string, number[]>();
  for (const r of rows) { const k = String(r[groupBy] ?? "") || "—"; (groups.get(k) ?? groups.set(k, []).get(k)!).push(Number(valueProp ? r[valueProp] : 1) || 0); }
  return [...groups].map(([label, v]) => ({ label, value: how === "count" ? v.length : how === "sum" ? v.reduce((a, b) => a + b, 0) : how === "average" ? v.reduce((a, b) => a + b, 0) / v.length : how === "min" ? Math.min(...v) : Math.max(...v) }));
}
