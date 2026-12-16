// Notion database rows to the flat rows the views draw (ADR 0073, R3). Pure. A view reads the Notion objects as they are; this only flattens, filters, sorts, groups and counts.
import type { Page, PropertySchema, PropertyValue, RichText } from "./notion";

export type Flat = Record<string, unknown> & { id: string; title: string; _i: number };
export type Db = { schema: { properties: Record<string, PropertySchema> }; rows: Page[] };

export const plain = (rt: RichText | undefined): string => (rt ?? []).map((r) => r.plain_text ?? (r.type === "text" ? r.text.content : r.type === "equation" ? r.equation.expression : "")).join("");
const day = (d: string | undefined | null) => (d ? d.slice(0, 10) : "");

/** A property value as the text a cell shows. */
export function propText(v: PropertyValue | undefined): string {
  if (!v) return "";
  const by = v as unknown as { type: string } & Record<string, { name?: string; person?: { email?: string }; id?: string } | undefined>;
  if (by.type === "created_by" || by.type === "last_edited_by") { const u = by[by.type]; return u?.name ?? u?.person?.email ?? u?.id ?? ""; }
  switch (v.type) {
    case "title": return plain(v.title);
    case "rich_text": return plain(v.rich_text);
    case "number": return v.number === null ? "" : String(v.number);
    case "select": return v.select?.name ?? "";
    case "status": return v.status?.name ?? "";
    case "multi_select": return v.multi_select.map((o) => o.name).join(", ");
    case "date": return v.date ? day(v.date.start) + (v.date.end ? ` → ${day(v.date.end)}` : "") : "";
    case "people": return v.people.map((u) => u.name ?? u.person?.email ?? u.id).join(", ");
    case "files": return v.files.map((f) => f.name ?? "").join(", ");
    case "checkbox": return v.checkbox ? "✓" : "";
    case "url": return v.url ?? "";
    case "email": return v.email ?? "";
    case "phone_number": return v.phone_number ?? "";
    case "formula": { const f = v.formula; return f.type === "string" ? (f.string ?? "") : f.type === "number" ? (f.number === null ? "" : String(f.number)) : f.type === "boolean" ? (f.boolean ? "✓" : "") : f.date ? day(f.date.start) : ""; }
    case "relation": return v.relation.length ? String(v.relation.length) : "";
    case "rollup": { const r = v.rollup; return r.type === "number" ? (r.number === null ? "" : String(r.number)) : r.type === "date" ? (r.date ? day(r.date.start) : "") : String(r.array.length); }
    case "created_time": return v.created_time;
    case "last_edited_time": return v.last_edited_time;
    default: return "";
  }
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
    pages = [...pages].sort(([a], [b]) => { const x = key(a), y = key(b); return x === y ? 0 : (x as string) < (y as string) ? -dir : dir; });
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
