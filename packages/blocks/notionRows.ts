// Flat records to a Notion database (ADR 0073, T2): the app keeps its rows as they always were (so saved data opens unchanged) and this
// projects them into the Notion API shapes the seven views read: a Database (schema) and a Page per row. Pure; the rows are never written back from here.
import type { Database, Page, PropertySchema, PropertyValue, RichText } from "./notion";

export type RowProp = { name: string; field: string; type: "title" | "rich_text" | "number" | "select" | "multi_select" | "date" | "checkbox" | "url" | "email" | "phone_number"; options?: string[] };
export type RowSpec = { id: string; title: string; props: RowProp[] };

const ANN = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" as const };
const rich = (s: string): RichText => (s === "" ? [] : [{ type: "text", text: { content: s, link: null }, annotations: ANN, plain_text: s, href: null }]);
const str = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const named = (v: unknown) => (str(v) === "" ? null : { name: str(v) });

/** One field value as the Notion property value of that type. */
export function propValue(p: RowProp, v: unknown): PropertyValue {
  const id = p.type === "title" ? "title" : p.field;
  switch (p.type) {
    case "title": return { id, type: "title", title: rich(str(v)) };
    case "rich_text": return { id, type: "rich_text", rich_text: rich(str(v)) };
    case "number": return { id, type: "number", number: num(v) };
    case "select": return { id, type: "select", select: named(v) };
    case "multi_select": return { id, type: "multi_select", multi_select: (Array.isArray(v) ? v : v ? [v] : []).map((x) => ({ name: str(x) })) };
    case "date": return { id, type: "date", date: str(v) === "" ? null : { start: str(v), end: null, time_zone: null } };
    case "checkbox": return { id, type: "checkbox", checkbox: v === true || v === "true" };
    case "url": return { id, type: "url", url: str(v) || null };
    case "email": return { id, type: "email", email: str(v) || null };
    case "phone_number": return { id, type: "phone_number", phone_number: str(v) || null };
  }
}
const schemaOf = (p: RowProp): PropertySchema => {
  const id = p.type === "title" ? "title" : p.field, o = (p.options ?? []).map((name) => ({ name }));
  switch (p.type) {
    case "number": return { id, name: p.name, type: "number", number: { format: "number" } };
    case "select": return { id, name: p.name, type: "select", select: { options: o } };
    case "multi_select": return { id, name: p.name, type: "multi_select", multi_select: { options: o } };
    default: return { id, name: p.name, type: p.type, [p.type]: {} } as PropertySchema;
  }
};

/** The rows as a Notion database: `{schema, rows}`, the shape every view's `database.path` points at. A row with no id gets a stable one from its place. */
export function notionDb(list: unknown, spec: RowSpec): { schema: Database; rows: Page[] } {
  const rows = (Array.isArray(list) ? list : []).filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r));
  const schema: Database = { object: "database", id: spec.id, title: rich(spec.title), properties: Object.fromEntries(spec.props.map((p) => [p.name, schemaOf(p)])) };
  const pages: Page[] = rows.map((r, i) => ({
    object: "page", id: str(r.id) || `row-${i}`, parent: { type: "database_id", database_id: spec.id },
    properties: Object.fromEntries(spec.props.map((p) => [p.name, propValue(p, r[p.field])])),
  }));
  return { schema, rows: pages };
}

/** A page's property values back as flat fields: the inverse of `notionDb` for what the properties hold (an export or import round trip). */
export function fieldsOf(page: Page, spec: RowSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of spec.props) {
    const v = page.properties[p.name] as unknown as Record<string, unknown> | undefined;
    if (!v) continue;
    const x = v[v.type as string] as unknown;
    out[p.field] = p.type === "title" || p.type === "rich_text" ? (x as RichText).map((t) => t.plain_text ?? "").join("")
      : p.type === "select" ? ((x as { name: string } | null)?.name ?? "")
      : p.type === "multi_select" ? (x as { name: string }[]).map((o) => o.name)
      : p.type === "date" ? ((x as { start: string } | null)?.start ?? "")
      : x ?? (p.type === "number" ? null : "");
  }
  return out;
}
