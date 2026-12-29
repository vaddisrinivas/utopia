// The database page as JSON (ADR 0079): view tabs, filter and property panels, option picker and side peek composed from the renderer's generic pieces
// (Column, Row, Button, TextField, Modal, TableView and the other views, RecordView). The page runs in a Frame over a small model: /database, /views, /pages (the host's data),
// /ui (what is open: transient) and /d (derived from those by `dbDerive`, below). Controls write with local ops `{local: [{set, to}]}`, the edits are the `dbViews` and `dbTable` functions.
import type { Page, PropertySchema, PropertyValue } from "./notion";
import * as D from "./notionEdit";
import { newId } from "@utopia/util/id";
import { w } from "@utopia/util/say";
import { propText, type Db } from "./notionView";

type J = Record<string, any>;
/** The options a cell has: one may have ", " in its name. */
const namesOf = (v?: PropertyValue) => (v?.type === "multi_select" ? v.multi_select.map((o) => o.name) : [propText(v)].filter(Boolean));
const P = (path: string) => ({ "@path": path }), C = (fn: string, args: J) => ({ "@call": fn, args });
const eq = (a: unknown, b: unknown) => C("eq", { a, b }), when = (condition: unknown, then: unknown, otherwise: unknown) => C("if", { condition, then, else: otherwise });
const set = (path: string, to: unknown) => ({ set: path, to }), run = (...ops: J[]) => ({ local: ops });
const text = (id: string, t: unknown, extra: J = {}) => ({ id, component: "Text", text: t, ...extra });
const label = (l: unknown) => ({ "@accessibility": { label: l } });
const button = (id: string, name: unknown, action: unknown, extra: J = {}) => [{ id, component: "Button", child: `${id}_t`, action, variant: "borderless", ...label(name), ...extra }, text(`${id}_t`, extra.shown ?? name)];
const view = (type: string, extra: J = {}) => ({ id: `v_${type}`, component: `${type[0].toUpperCase()}${type.slice(1)}View`, database: { path: "/database" }, filter: P("/d/cur/filter"), sorts: P("/d/cur/sorts"), properties: P("/d/cur/properties"), visible: P(`/d/show/${type}`), onOpenRow: run(set("/ui/peek", P("id"))), ...extra });
const tpl = (id: string, path: string) => ({ componentId: id, path });
const DEFAULT: D.View = { id: "table", name: "Table", type: "table" };

/** The rows of the page. `w` words are looked up when the page is built, so a language switch shows at once. */
export function dbComponents(): J[] {
  const active = P("/d/cur/id"), toggle = (panel: string) => run(set("/ui/panel", when(eq(P("/ui/panel"), panel), "", panel)));
  const views = (op: string, extra: J = {}) => C("dbViews", { views: P("/views"), db: P("/database"), op, id: active, ...extra });
  const table = (op: string, extra: J = {}) => C("dbTable", { db: P("/database"), views: P("/views"), ui: P("/ui"), op, ...extra });
  const patch = (key: string, to: unknown) => set("/views", views("patch", { patch: { [key]: to } }));
  const filter = (op: string, extra: J = {}) => C("dbFilter", { db: P("/database"), filter: P("/d/cur/filter"), op, ...extra });
  const pickOp = (name: unknown) => run(set("/database", table("pick", { raw: name })));
  return [
    { id: "root", component: "Column", weight: 1, children: ["db_tabs", "db_rename", "db_add", "db_filter", "db_props", "db_body", "db_picker", "db_peek"] },
    // ---- tabs and tools ----
    { id: "db_tabs", component: "Row", align: "center", children: ["db_tab_list", "db_plus", "db_gap", "db_bfilter", "db_bprops", "db_bnew"], ...{ "@accessibility": { role: "tablist" } } },
    { id: "db_tab_list", component: "Row", children: tpl("db_tab", "/d/tabs") },
    { id: "db_tab", component: "Button", child: "db_tab_t", variant: "borderless", "@accessibility": { role: "tab", label: P("name"), selected: P("on") },
      action: run(set("/ui/rename", when(P("on"), when(P("/ui/rename"), false, true), false)), set("/ui/view", P("id"))) },
    text("db_tab_t", P("name")),
    ...button("db_plus", w("Add a view"), toggle("add"), { shown: "+" }),
    text("db_gap", "", { weight: 1 }),
    ...button("db_bfilter", w("Filter"), toggle("filter")),
    ...button("db_bprops", w("Properties"), toggle("props")),
    ...button("db_bnew", w("New"), run(set("/ui/new", C("uid", {})), set("/database", table("row", { id: P("/ui/new") })), set("/ui/peek", P("/ui/new")))),
    // ---- rename / delete the view ----
    { id: "db_rename", component: "Row", align: "center", visible: P("/ui/rename"), children: ["db_name", "db_del", "db_done"] },
    { id: "db_name", component: "TextField", label: w("View name"), value: P("/d/cur/name"), weight: 1, action: run(set("/views", views("patch", { patch: { name: P("/$value") } }))) },
    ...button("db_del", w("Delete view"), run(set("/ui/view", ""), set("/views", views("remove")), set("/ui/rename", false)), { visible: P("/d/many") }),
    ...button("db_done", w("Done"), run(set("/ui/rename", false))),
    // ---- add a view ----
    { id: "db_add", component: "Row", visible: eq(P("/ui/panel"), "add"), children: tpl("db_add_one", "/d/types"), "@accessibility": { role: "menu" } },
    ...button("db_add_one", P("label"), run(set("/ui/new", C("uid", {})), set("/views", views("add", { type: P("type"), newId: P("/ui/new") })), set("/ui/view", P("/ui/new")), set("/ui/panel", ""))),
    // ---- filter ----
    { id: "db_filter", component: "Column", visible: eq(P("/ui/panel"), "filter"), children: ["db_conds", "db_fadd"] },
    { id: "db_conds", component: "Column", children: tpl("db_cond", "/d/conds") },
    { id: "db_cond", component: "Row", align: "center", children: ["db_cprop", "db_cop", "db_cval", "db_cdel"] },
    text("db_cprop", P("property")),
    ...button("db_cop", w("Condition"), run(patch("filter", filter("cycle", { i: P("i") }))), { shown: P("opLabel") }),
    { id: "db_cval", component: "TextField", label: w("Value"), value: P("value"), visible: P("needs"), weight: 1, action: run(patch("filter", filter("value", { i: P("i"), value: P("/$value") }))) },
    ...button("db_cdel", w("Remove filter"), run(patch("filter", filter("remove", { i: P("i") }))), { shown: "✕" }),
    { id: "db_fadd", component: "Row", children: tpl("db_fadd_one", "/d/fprops") },
    ...button("db_fadd_one", P("label"), run(patch("filter", filter("add", { prop: P("name") }))), { shown: P("plus") }),
    // ---- properties ----
    { id: "db_props", component: "Column", visible: eq(P("/ui/panel"), "props"), children: ["db_plist", "db_padd"] },
    { id: "db_plist", component: "Column", children: tpl("db_prow", "/d/props") },
    { id: "db_prow", component: "Row", align: "center", children: ["db_pname", "db_ptype", "db_pdel"] },
    { id: "db_pname", component: "TextField", label: w("Property name"), value: P("name"), weight: 1, action: run(...["views", "buttons", "automations", "reminders", "stats"].map((k) => set(`/${k}`, C("dbViews", { views: P(`/${k}`), db: P("/database"), op: "rename", from: P("name"), to: P("/$value") }))), set("/database", table("rename", { from: P("name"), to: P("/$value") }))) },
    text("db_ptype", P("type"), { variant: "caption" }),
    ...button("db_pdel", P("delLabel"), run(set("/views", views("drop", { from: P("name") })), set("/database", table("remove", { name: P("name") }))), { shown: "✕", visible: P("canDelete") }),
    { id: "db_padd", component: "Row", children: tpl("db_padd_one", "/d/addable") },
    ...button("db_padd_one", P("label"), run(set("/database", table("add", { type: P("type") }))), { shown: P("plus") }),
    // ---- the views ----
    { id: "db_body", component: "Column", weight: 1, children: ["v_table", "v_board", "v_gallery", "v_calendar", "v_timeline", "v_chart"] },
    view("table", { editable: true, scroll: P("/ui/scroll"), scrollKey: P("/d/cur/id"), onSort: run(patch("sorts", C("dbSorts", { sorts: P("/d/cur/sorts"), property: P("/$value") }))), onPick: run(set("/ui/pickRow", P("id")), set("/ui/pickProp", P("/$value"))), visible: P("/d/show/grid") }),
    view("board", { groupBy: P("/d/cur/groupBy") }), view("gallery"), view("calendar", { dateProperty: P("/d/cur/dateProperty") }), view("timeline", { dateProperty: P("/d/cur/dateProperty") }),
    view("chart", { groupBy: P("/d/cur/groupBy"), chartType: "bar" }),
    // ---- option picker ----
    { id: "db_picker", component: "Modal", open: P("/d/pick/open"), onClose: run(set("/ui/pickRow", "")), content: "db_pick_body" },
    { id: "db_pick_body", component: "Column", "@accessibility": { label: P("/ui/pickProp") }, children: ["db_opts", "db_newopt", "db_clear", "db_pdone"] },
    { id: "db_opts", component: "Column", children: tpl("db_opt", "/d/opts") },
    ...button("db_opt", P("name"), run(set("/database", table("pick", { raw: P("name") })), set("/ui/pickRow", when(P("multi"), P("/ui/pickRow"), ""))), { "@accessibility": { role: "option", label: P("name"), selected: P("on") } }),
    { id: "db_newopt", component: "TextField", label: w("New option"), placeholder: w("Create an option"), value: P("/ui/newOpt"), onSubmit: run(set("/database", table("pick", { type: "new", raw: P("/ui/newOpt") })), set("/ui/newOpt", ""), set("/ui/pickRow", when(P("/d/pick/multi"), P("/ui/pickRow"), ""))) },
    ...button("db_clear", w("Clear"), run(set("/database", table("pick", { raw: "" })), set("/ui/pickRow", "")), { visible: C("neq", { a: P("/d/pick/multi"), b: true }) }),
    ...button("db_pdone", w("Done"), run(set("/ui/pickRow", ""))),
    // ---- side peek ----
    { id: "db_peek", component: "Modal", side: true, wide: P("/ui/full"), open: P("/d/peek"), onClose: run(set("/ui/peek", "")), "@accessibility": { label: w("Page") }, content: "db_peek_body" },
    { id: "db_peek_body", component: "Column", children: ["db_peek_bar", "db_record"] },
    { id: "db_peek_bar", component: "Row", children: ["db_pclose", "db_pfull"] },
    ...button("db_pclose", w("Close"), run(set("/ui/peek", ""))),
    ...button("db_pfull", when(P("/ui/full"), w("Side peek"), w("Open as page")), run(set("/ui/full", when(P("/ui/full"), false, true)))),
    { id: "db_record", component: "RecordView", database: { path: "/database" }, rowId: P("/ui/peek"), pages: P("/pages"), onPick: run(set("/ui/pickRow", P("/ui/peek")), set("/ui/pickProp", P("/$value"))) },
  ];
}

/** Everything the page shows that is worked out from its data: the active view, tabs, conditions, properties, picker options. `/d` in the model. */
export function dbDerive({ db, views, ui }: { db?: Db; views?: D.View[]; ui?: J }): J {
  const props = db?.schema?.properties ?? {}, rows = db?.rows ?? [], list = views?.length ? views : [DEFAULT], u = ui ?? {};
  const cur = list.find((v) => v.id === u.view) ?? list[0], name = (s: PropertySchema) => s.name;
  const conds = D.conditions(cur.filter).map((f, i) => { const d = D.describe(f), s = props[d.property], op = s ? D.opsFor(s.type).find((o) => o.id === d.op) : undefined; return { i, property: d.property, opLabel: op?.label ?? d.op, needs: op?.needs !== false, value: String(d.value ?? "") }; });
  const row = rows.find((r) => r.id === u.pickRow), ps = props[String(u.pickProp)], pick = row && ps ? { open: true, multi: ps.type === "multi_select" } : { open: false, multi: false };
  const have = row && ps ? namesOf(row.properties[ps.name]) : [], body = ps ? (ps as unknown as Record<string, { options?: { name: string }[] }>)[ps.type] : undefined;
  return {
    cur: { ...cur, name: cur.name, grid: cur.type === "table" || cur.type === "list" },
    show: { grid: cur.type === "table" || cur.type === "list", board: cur.type === "board", gallery: cur.type === "gallery", calendar: cur.type === "calendar", timeline: cur.type === "timeline", chart: cur.type === "chart" },
    many: list.length > 1,
    tabs: list.map((v) => ({ id: v.id, name: v.name, on: v.id === cur.id })),
    types: D.VIEW_TYPES.map((type) => ({ type, label: w(type[0].toUpperCase() + type.slice(1)) })),
    conds,
    fprops: Object.values(props).map((s) => ({ name: name(s), label: w("Filter by {name}", { name: s.name }), plus: `+ ${s.name}` })),
    props: Object.values(props).map((s) => ({ name: s.name, type: s.type, canDelete: s.type !== "title", delLabel: w("Delete property {name}", { name: s.name }) })),
    addable: D.ADDABLE.map((type) => ({ type, label: w("Add {type} property", { type }), plus: `+ ${type}` })),
    pick, opts: (body?.options ?? []).map((o) => ({ name: o.name, on: have.includes(o.name), multi: pick.multi })),
    peek: !!u.peek && rows.some((r) => r.id === u.peek),
  };
}

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const propsOf = (db?: Db) => db?.schema?.properties ?? {};
/** The views after one edit: `add` (type, newId), `remove`, `patch` (the active view's fields); `rename` (property `from`, `to`; also for the buttons, automations and reminders) and `drop` (property `from`), asked before the database changes. */
export function dbViews({ views, db, op, id, type, newId: nid, patch, from = "", to = "" }: { views?: D.View[]; db?: Db; op: string; id?: string; type?: D.ViewType; newId?: string; patch?: Partial<D.View>; from?: string; to?: string }): D.View[] {
  if (op === "rename") return D.renameRefs(views, propsOf(db), String(from), String(to)) as D.View[];
  const vs = views?.length ? views : [DEFAULT];
  if (op === "add") return [...vs, { ...D.newView(type ?? "table", propsOf(db), vs.map((v) => v.name)), id: nid || newId() }];
  if (op === "remove") return vs.length > 1 ? vs.filter((v) => v.id !== id) : vs;
  if (op === "drop") return D.dropRefs(vs, propsOf(db), String(from));
  return vs.map((v) => (v.id === id ? { ...v, ...patch } : v));
}
/** The filter after one edit: `add` (prop), `remove`, `cycle` (next condition on that row), `value` (i, value). Undefined when no condition is left. */
export function dbFilter({ db, filter, op, i, prop, value }: { db?: Db; filter?: J; op: string; i?: number; prop?: string; value?: unknown }): J | undefined {
  const props = db?.schema?.properties ?? {}, all = D.conditions(filter), at = Number(i);
  if (op === "add") { const s = props[String(prop)]; return s ? D.toFilter([...all, D.condition(s, D.opsFor(s.type)[0].id, "")]) : filter; }
  if (op === "remove") return D.toFilter(all.filter((_, j) => j !== at));
  const d = all[at] && D.describe(all[at]), s = d && props[d.property], ops = s ? D.opsFor(s.type) : [];
  if (!d || !s) return filter;
  const next = op === "cycle" ? ops[(ops.findIndex((o) => o.id === d.op) + 1) % ops.length].id : d.op;
  return D.toFilter(all.map((x, j) => (j === at ? D.condition(s, next, op === "value" ? value : d.value) : x)));
}
/** The sorts after a click on a column: ascending, descending, off. */
export const dbSorts = ({ sorts, property }: { sorts?: D.Sort[]; property?: string }) => D.cycleSort(sorts, String(property));
/** The option picked; none for Enter in the empty New option field. */
const optionOf = (raw: unknown, type?: string) => { const t = String(raw ?? ""); return type === "new" && !t.trim() ? undefined : t; };
/** The database after one edit: `row` (a new row, `id`, in the active view's first group), `add`/`rename`/`remove` a property, `pick` (the open picker's cell to `raw`; a new name makes the option). */
export function dbTable({ db, views, ui, op, id, type, from, to, name, raw }: { db?: Db; views?: D.View[]; ui?: J; op: string; id?: string; type?: string; from?: string; to?: string; name?: string; raw?: unknown }): Db {
  const base = db ?? { schema: { properties: {} }, rows: [] } as unknown as Db, props = base.schema.properties, rows = base.rows as Page[];
  const put = (r: { properties: Record<string, PropertySchema>; rows: Page[] }) => ({ ...base, schema: { ...base.schema, properties: r.properties }, rows: r.rows }) as Db;
  if (op === "row") {
    const cur = (views?.length ? views : [DEFAULT]).find((v) => v.id === ui?.view) ?? (views?.[0] ?? DEFAULT), by = cur.groupBy ? props[cur.groupBy] : undefined;
    const first = by ? (by as unknown as Record<string, { options?: { name: string }[] }>)[by.type]?.options?.[0]?.name : undefined;
    return { ...base, rows: [...rows, { ...D.newRow({ properties: props }, "", by && first ? { [by.name]: first } : {}), id: id || newId() }] } as Db;
  }
  if (op === "add") return put(D.addProperty({ properties: props }, rows, w("Property"), type as never));
  if (op === "rename") return put(D.renameProperty({ properties: props }, rows, String(from), String(to)));
  if (op === "remove") return put(D.removeProperty({ properties: props }, rows, String(name)));
  const at = rows.findIndex((r) => r.id === ui?.pickRow), s = props[String(ui?.pickProp)], pick = optionOf(raw, type);
  if (at < 0 || !s || pick === undefined) return base;
  const cur = namesOf(rows[at].properties[s.name]), multi = s.type === "multi_select";
  const value = multi ? (cur.includes(pick) ? cur.filter((x) => x !== pick) : [...cur, pick]) : pick, next = D.withOption(s, pick);
  return { ...base, schema: { ...base.schema, properties: { ...props, [s.name]: next } }, rows: rows.map((r, i) => (i === at ? D.setCell(r, next, value) : r)) } as Db;
}
