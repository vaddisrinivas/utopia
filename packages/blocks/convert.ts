// The one versioned Notion <-> Utopia converter (ADR 0073). A Notion API change touches only this file and notion.ts.
// A Notion export (databases with rows, pages, API JSON verbatim) becomes spec-3 apps: each database an app with a data
// collection (Notion schema + rows) and one A2UI screen per view; the loose pages an app with one screen per page. Pure.
import { slug as slugOf } from "@utopia/util/text";
const kebab = (s: string) => slugOf(s, { fallback: "x" });
import { schemaUrl } from "@utopia/util/brand";
import { NOTION_COMPONENT_TYPES } from "./notionCatalog";
import { databaseToA2ui, toA2ui, type Component } from "./toA2ui";
import { fromA2ui } from "./fromA2ui";
import type { Database, Page, PropertySchema, RichText } from "./notion";

/** The Notion API version this converter reads and writes. Bump it with the mapping, nowhere else. */
export const NOTION_API_VERSION = "2022-06-28";

export type ViewKind = "TableView" | "BoardView" | "CalendarView" | "GalleryView" | "ListView" | "TimelineView" | "ChartView";
export type ViewSpec = { name: string; type: ViewKind; /** Extra view props (groupBy, dateProperty, chartType, filter, sorts...); required ones default from the schema. */ props?: Record<string, unknown> };
export type NotionExport = { databases: { database: Database; rows: Page[]; views?: ViewSpec[] }[]; pages: Page[] };
/** The live app's catalog (spec 2 file, ADR 0073): Notion apps are ordinary Utopia apps, drawn by the Notion components in it. */
const UTOPIA_CATALOG_ID = "https://utopia.dev/catalog/v1";
export type UtopiaApp = {
  $schema: string; spec: "2"; name: string; description: string;
  utopia: {
    v: 1; id: string; icon: string; color: string; category: string; wants: string[];
    notion: { apiVersion: string; kind: "database" | "pages"; views?: ViewSpec[] };
    data: { schema: Record<string, unknown> };
    actions?: Record<string, unknown[]>;
  };
  messages: Record<string, unknown>[];
};

const plain = (rt: RichText | undefined) => (rt ?? []).map((r) => r.plain_text ?? (r.type === "text" ? r.text.content : "")).join("");
const ident = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;
const slug = (s: string) => s.replace(/[^\p{XID_Continue}]/gu, "_");

/** A Notion ids that is not a valid A2UI id (UUIDs are not) gets a safe one; the mapping rides in the screen metadata. */
function safeIds(ids: string[]) {
  const map: Record<string, string> = {}, used = new Set<string>(["root"]);
  for (const id of ids) {
    let s = ident.test(id) && id !== "root" ? id : `n_${slug(id)}`;
    while (used.has(s)) s += "_";
    used.add(s);
    if (s !== id) map[s] = id;
  }
  return map;
}

const envOut = (c: Component): Component => {
  const o: Component = { ...c };
  if ((c.component === "Row" || c.component === "Column") && !o.children) o.children = [];
  return o;
};
const envIn = (c: Component): Component => { const { "@catalogId": _c, ...o } = c; return o as Component; };
const rename = (c: Component, f: (id: string) => string): Component => ({ ...c, id: f(c.id), ...(Array.isArray(c.children) ? { children: (c.children as string[]).map(f) } : {}) });

const SCHEMA = { $schema: schemaUrl() };
const txt = (id: string, text: unknown, extra: Record<string, unknown> = {}) => ({ id, component: "Text", text, ...extra });
const dataSchema = { type: "object", properties: {} };
const meta = (name: string, description: string, id: string, kind: "database" | "pages", wants: string[], rest: Record<string, unknown> = {}) => ({
  ...SCHEMA, spec: "2" as const, name, description,
  utopia: { v: 1 as const, id, icon: kind === "database" ? "table" : "notebook-outline", color: "#37352f", category: "Notion", wants: [...new Set(wants)].map((w) => `component:${w}`), notion: { apiVersion: NOTION_API_VERSION, kind, ...rest }, data: { schema: dataSchema } },
});

/** One page as a surface of its own: Back, then the blocks (ids kept; `ids` maps the ones A2UI can't take). */
function pageScreen(page: Page) {
  const { children = [], ...head } = page;
  const tree = toA2ui(children), ids = safeIds(tree.components.map((c) => c.id));
  const to = (id: string) => Object.keys(ids).find((k) => ids[k] === id) ?? id;
  const comps = tree.components.map((c) => envOut(rename(c, to)));
  comps.unshift({ id: "root", component: "Column", children: [BACK, ...tree.root.map(to)] }, ...backButton());
  return { version: "1.0", createSurface: { surfaceId: `page_${slug(page.id)}`, catalogId: UTOPIA_CATALOG_ID, components: comps, dataModel: {}, metadata: { extensions: { notion: { kind: "page", page: head, ids, hasChildren: !!page.children } } } } };
}
const BACK = "ni_back";
const backButton = () => [{ id: BACK, component: "Button", variant: "borderless", child: `${BACK}_t`, action: { event: { name: "back" } } }, txt(`${BACK}_t`, "Back")];

/** One view of a database as a component bound to its path; the required props default from the schema. */
function viewComp(db: Database, rows: Page[], v: ViewSpec, id: string) {
  const m = databaseToA2ui(db, rows, v.type, id);
  const first = (...types: string[]) => Object.values(db.properties).find((p) => types.includes((p as PropertySchema).type))?.name;
  const need: Record<string, unknown> = v.type === "BoardView" ? { groupBy: first("status", "select") } : v.type === "CalendarView" || v.type === "TimelineView" ? { dateProperty: first("date") } : v.type === "ChartView" ? { chartType: "bar", groupBy: first("status", "select") } : {};
  Object.assign(m.components[0], need, v.props);
  return envOut(m.components[0]);
}

/** A database as the app's home: its views as tabs over the one data model that holds the schema and rows verbatim. */
function dbHome(db: Database, rows: Page[], views: ViewSpec[]) {
  const comps = views.map((v, i) => viewComp(db, rows, v, `view_${i}`));
  const body = comps.length === 1 ? [] : [{ id: "tabs", component: "Tabs", tabs: views.map((v, i) => ({ title: v.name, child: `view_${i}` })) }];
  return { version: "1.0", createSurface: { surfaceId: "home", catalogId: UTOPIA_CATALOG_ID, dataModel: { notion: { databases: { [db.id]: { schema: db, rows } } } }, components: [{ id: "root", component: "Column", children: [comps.length === 1 ? "view_0" : "tabs"] }, ...body, ...comps] } };
}

export function notionToApps(x: NotionExport): UtopiaApp[] {
  const apps: UtopiaApp[] = x.databases.map(({ database, rows, views }) => {
    const vs = views ?? [{ name: "Table", type: "TableView" as const }];
    return { ...meta(plain(database.title) || "Untitled", plain(database.description), `notion-${kebab(database.id)}`, "database", vs.map((v) => v.type), views ? { views } : {}), messages: [dbHome(database, rows, vs)] } as UtopiaApp;
  });
  if (x.pages.length) {
    const screens = x.pages.map(pageScreen), titleOf = (p: Page) => plain((Object.values(p.properties).find((v) => v.type === "title") as { title?: RichText } | undefined)?.title) || "Untitled";
    const actions = Object.fromEntries(x.pages.map((p, i) => [`open_${i}`, [{ op: "go", screen: screens[i].createSurface.surfaceId }]]));
    const home = { version: "1.0", createSurface: { surfaceId: "home", catalogId: UTOPIA_CATALOG_ID, dataModel: {}, components: [{ id: "root", component: "Column", children: x.pages.map((_, i) => `open_${i}`) }, ...x.pages.flatMap((p, i) => [{ id: `open_${i}`, component: "Button", variant: "borderless", child: `open_${i}_t`, action: { event: { name: `open_${i}` } } }, txt(`open_${i}_t`, titleOf(p))])] } };
    const a = meta("Pages", "Notion pages", "notion-pages", "pages", NOTION_COMPONENT_TYPES.filter((t) => JSON.stringify(screens).includes(`"component":"${t}"`)));
    apps.push({ ...a, utopia: { ...a.utopia, actions }, messages: [home, ...screens] } as UtopiaApp);
  }
  return apps;
}

type Ext = { kind: string; page?: Page; ids?: Record<string, string>; hasChildren?: boolean };
export function appsToNotion(apps: UtopiaApp[]): NotionExport {
  const out: NotionExport = { databases: [], pages: [] };
  for (const app of apps) {
    const n = app.utopia.notion;
    if (n.apiVersion !== NOTION_API_VERSION) throw new Error(`appsToNotion: Notion API version ${n.apiVersion} is not ${NOTION_API_VERSION}`);
    if (n.kind === "database") {
      const dbs = (app.messages[0] as { createSurface: { dataModel: { notion: { databases: Record<string, { schema: Database; rows: Page[] }> } } } }).createSurface.dataModel.notion.databases;
      for (const c of Object.values(dbs)) out.databases.push({ database: structuredClone(c.schema), rows: structuredClone(c.rows), ...(n.views ? { views: structuredClone(n.views) } : {}) });
      continue;
    }
    for (const msg of app.messages) {
      const s = (msg as { createSurface: { components: Component[]; metadata?: { extensions: { notion: Ext } } } }).createSurface, e = s.metadata?.extensions.notion;
      if (!e) continue; // the home list of pages
      const comps = s.components.filter((c) => c.id !== "root" && c.id !== BACK && c.id !== `${BACK}_t`).map(envIn), ids = e.ids ?? {};
      const from = (id: string) => ids[id] ?? id;
      const root = (s.components.find((c) => c.id === "root")!.children as string[]).filter((id) => id !== BACK).map(from);
      const children = fromA2ui({ root, components: comps.map((c) => rename(c, from)) });
      out.pages.push({ ...structuredClone(e.page!), ...(e.hasChildren ? { children } : {}) });
    }
  }
  return out;
}

/** Notion API objects in any order (databases, pages) into an export: pages whose parent is a database become its rows. */
export function groupNotionObjects(objects: (Database | Page)[]): NotionExport {
  const out: NotionExport = { databases: [], pages: [] };
  const byId = new Map<string, NotionExport["databases"][number]>();
  for (const o of objects) if (o.object === "database") { const d = { database: o, rows: [] as Page[] }; byId.set(o.id, d); out.databases.push(d); }
  for (const o of objects) {
    if (o.object !== "page") continue;
    const p = o.parent, dbId = p && (p.type === "database_id" ? p.database_id : p.type === "data_source_id" ? p.database_id : undefined);
    const d = dbId ? byId.get(dbId) : undefined;
    if (d) d.rows.push(o); else out.pages.push(o);
  }
  return out;
}
