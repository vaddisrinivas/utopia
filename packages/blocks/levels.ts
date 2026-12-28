import { isObj } from "@utopia/util/obj";

// Levels (ADR 0078): every UI piece and action comes at several heights, each a YAML shorthand for the one below; only level 0 reaches the renderer.
// A node is `{use: "Name", id, ...props}` among the components of a screen (UI), or an action written as a Step list / Action / Flow / Automation (actions).
// `long:` on a node drops one level: an array replaces what the node would expand to, an object is merged onto its first component.
//   UI      0 catalog component · 1 Styled · 2 Piece · 3 Block · 4 Page      (expandUI / expandOnce)
//   Action  0 op · 1 Step · 2 Action · 3 Flow · 4 Automation                 (actionOnce / expandActions)
// build() in workspaceTemplate.ts is these expanders applied to a blueprint; the short form (ADR 0077) is a Dashboard and a List per list.
import { cap } from "@utopia/util/text";
import { clone } from "@utopia/util/json";
export { cap };
type J = Record<string, any>;
export const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "x";
const words = (k: string) => cap(k.replace(/[-_]+/g, " "));
export const P = (path: string) => ({ "@path": path });
export const call = (fn: string, args: J) => ({ "@call": fn, args });
export const txt = (id: string, text: unknown, extra: J = {}) => ({ id, component: "Text", text, ...extra });
export const merge = (a: unknown, b: unknown): unknown => (isObj(a) && isObj(b) ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, k in b ? merge(a[k], b[k]) : a[k]])) : b === undefined ? a : b);

/** An error in a levelled node: `path` is where in the file, the message names the level and the node and says the fix. */
export class LevelError extends Error { constructor(public path: (string | number)[], public detail: string) { super(`${path.join(".")}: ${detail}`); } }

export type Level = { level: number; kind: "ui" | "action"; layer: string; doc: string; example: J; expand: (n: J) => J[] };
const NAMES = ["Primitive", "Styled", "Piece", "Block", "Page"], ACTION_NAMES = ["Op", "Step", "Action", "Flow", "Automation"];
export const levelName = (kind: "ui" | "action", n: number) => (kind === "ui" ? NAMES : ACTION_NAMES)[n];
const need = (n: J, ...keys: string[]) => { for (const k of keys) if (n[k] === undefined) throw new Error(`${n.use} needs ${k}, like ${k}: ${k === "child" ? "some_id" : k === "label" || k === "title" ? "Save" : "..."}`); };

// ---------- level 1: Styled (tokens and variants, no raw values) ----------
const button = (n: J) => { need(n, "label", "event"); return [{ id: n.id, component: "Button", child: `${n.id}_t`, action: { event: { name: n.event, ...(n.context ? { context: n.context } : {}) } }, ...(n.variant ? { variant: n.variant } : {}) }, txt(`${n.id}_t`, n.label)]; };
/** A Button node, for the places that draw one. */
export const btn = (id: string, label: string, event: string, extra: J = {}, context?: J): J => ({ use: "Button", id, label, event, ...(context ? { context } : {}), ...extra });

// ---------- level 2: Piece ----------
/** One form input; the key says which, the path says where the value lives. */
const fieldOf = (n: J): J[] => {
  need(n, "label", "path");
  const { id, label, kind = "text" } = n, value = P(n.path), checks = n.required ? { "@checks": [{ condition: call("required", { value }), message: `${label} is required` }] } : {};
  const one = (c: J) => (n.help ? [{ id, component: "Column", children: [`${id}_i`, `${id}_h`] }, { ...c, id: `${id}_i` }, txt(`${id}_h`, n.help, { variant: "caption" })] : [c]);
  switch (kind) {
    case "checkbox": return one({ id, component: "CheckBox", label, value });
    case "date": return one({ id, component: "DateTimeInput", label, enableDate: true, ...(n.time ? { enableTime: true } : {}), value });
    case "slider": return one({ id, component: "Slider", label, min: n.min ?? 0, max: n.max ?? 10, ...(n.steps ? { steps: n.steps } : {}), value });
    case "select": return one({ id, component: "ChoicePicker", label, displayStyle: "chips", value, options: (n.options ?? []).map((o: string) => ({ label: o, value: o })) });
    default: return one({ id, component: "TextField", label, variant: kind === "number" ? "number" : kind === "longtext" ? "longText" : ["email", "phone"].includes(kind) ? kind : "shortText", value, ...checks });
  }
};
const toolbar = (n: J): J[] => [{ id: n.id, component: "Row", align: "center", children: [n.titleId ?? `${n.id}_t`, ...(n.buttons ?? []).map((b: J) => b.id)] }, txt(n.titleId ?? `${n.id}_t`, `## ${n.title}`, { weight: 1 }), ...(n.buttons ?? []).map((b: J) => ({ use: "Button", ...b }))];
const emptyState = (n: J): J[] => { need(n, "path", "text"); return [txt(n.id, call("if", { condition: call("eq", { a: call("length", { value: P(n.path) }), b: 0 }), then: n.text, else: "" }), { variant: "caption" })]; };

// ---------- level 3: Block ----------
const VIEW: Record<string, string> = { Table: "TableView", Board: "BoardView", Calendar: "CalendarView", Gallery: "GalleryView", ListView: "ListView", Timeline: "TimelineView", ChartPanel: "ChartView" };
/** A view of a Notion-style database (ADR 0073): `database` is its path, `open` the event a tapped row sends, the rest are the view's own props. */
const view = (use: string) => (n: J): J[] => { need(n, "database"); const { use: _u, id, database, open, long: _l, ...props } = n; return [{ id, component: VIEW[use], database: { path: database }, ...props, ...(open ? { onOpenRow: { event: { name: open, context: { id: P("id") } } } } : {}) }]; };
const formParts = (n: J): { ids: string[]; comps: J[] } => {
  need(n, "fields");
  const fields = n.fields.map((f: J, i: number) => ({ use: "Field", id: `${n.id}_${i}`, ...f })), buttons = [n.save, ...(n.extra ?? []), n.del, n.cancel].filter(Boolean).map((b: J) => ({ use: "Button", ...b }));
  return { ids: [...fields, ...buttons].map((c) => c.id), comps: [...fields, ...buttons] };
};
const form = (n: J): J[] => { const { ids, comps } = formParts(n); return [{ id: n.id, component: "Column", children: ids }, ...comps]; };
/** A list block: header (title, undo, export, add), search, empty note, then its views as tabs. `key` names its pieces and its database. */
const listBlock = (n: J): J[] => {
  need(n, "key", "path", "title", "views");
  const { key: s, path, title, noun = "Item", views, extras } = n, x = !!extras, name = n.name ?? title.toLowerCase();
  return [
    { id: n.id, component: "Column", children: [`lh_${s}`, ...(x ? [`q_${s}`, `empty_${s}`] : []), `vt_${s}`] },
    { use: "Toolbar", id: `lh_${s}`, titleId: `lt_${s}`, title, buttons: [...(x ? [btn(`undo_${s}`, "Undo", `undo_${s}`, { variant: "borderless" }), btn(`export_${s}`, "Export", `export_${s}`, { variant: "borderless" })] : []), btn(`add_${s}`, `+ ${noun}`, `new_${s}`, { variant: "primary" })] },
    ...(x ? [{ id: `q_${s}`, component: "TextField", label: `Search ${title.toLowerCase()}`, variant: "shortText", value: P(`/ui/q_${s}`) }, { use: "EmptyState", id: `empty_${s}`, path, text: `No ${name} yet. Tap + ${noun} to add one.` }] : []),
    { id: `vt_${s}`, component: "Tabs", tabs: views.map((v: J) => ({ title: v.title ?? v.use, child: v.id })) },
    ...views.flatMap(({ title: _t, props, ...v }: J) => { const w = { database: `/notion/databases/${s}`, open: `edit_${s}`, ...v, ...props }; return node(w, [n.id]).expand(w); }), // the views are drawn here, one level down
  ];
};
const detail = (n: J): J[] => { need(n, "fields"); return [{ id: n.id, component: "Column", children: n.fields.map((_: J, i: number) => `${n.id}_${i}`) }, ...n.fields.map((f: J, i: number) => ({ id: `${n.id}_${i}`, component: "Row", children: [`${n.id}_${i}l`, `${n.id}_${i}v`] })).flatMap((r: J, i: number) => [r, txt(`${r.id}l`, n.fields[i].label, { variant: "caption", weight: 1 }), txt(`${r.id}v`, n.fields[i].value)])]; };

// ---------- level 4: Page ----------
/** The home page: title and share, a tip, the stat row, then the lists (one, or tabs for several). */
const dashboard = (n: J): J[] => {
  need(n, "title");
  const stats: J[] = n.stats ?? [], body: J[] = n.body ?? [], tabs: J[] | undefined = n.tabs;
  return [
    { id: n.id ?? "root", component: "Column", children: ["head", ...(n.tip ? ["tip"] : []), "stats", ...(tabs ? ["lists"] : body.map((b) => b.id))] },
    { id: "head", component: "Row", align: "center", children: ["title", "share"] }, txt("title", `# ${n.title}`, { weight: 1 }),
    { id: "share", component: "Button", variant: "borderless", child: "share_i", action: { event: { name: "share" } }, "@accessibility": { label: `Share ${n.title}` } }, { id: "share_i", component: "Icon", name: "share" },
    ...(n.tip ? [txt("tip", n.tip, { variant: "caption" })] : []), { id: "stats", component: "Row", children: stats.map((s) => s.id) },
    ...stats.map((s) => ({ use: "Stat", ...s })), ...(tabs ? [{ id: "lists", component: "Tabs", tabs }] : []), ...body,
  ];
};
/** `after`: catalog components shown under the form (a live total, a QR code). */
const editor = (n: J): J[] => { need(n, "title"); const { ids, comps } = formParts(n), after: J[] = n.after ?? []; return [{ id: "root", component: "Column", children: ["title", ...ids, ...after.map((c) => c.id)] }, txt("title", `## ${n.title}`), ...comps, ...after]; };
const listPage = (n: J): J[] => { need(n, "title", "list"); return [{ id: "root", component: "Column", children: ["title", n.list.id] }, txt("title", `# ${n.title}`), { use: "List", ...n.list }]; };
const detailPage = (n: J): J[] => { need(n, "title", "fields"); return [{ id: "root", component: "Column", children: ["title", "detail", ...(n.buttons ?? []).map((b: J) => b.id)] }, txt("title", `# ${n.title}`), { use: "Detail", id: "detail", fields: n.fields }, ...(n.buttons ?? []).map((b: J) => ({ use: "Button", ...b }))]; };
const settings = (n: J): J[] => { need(n, "title", "sections"); return [{ id: "root", component: "Column", children: ["title", ...n.sections.map((_: J, i: number) => `sec${i}`)] }, txt("title", `# ${n.title}`), ...n.sections.map((s: J, i: number) => ({ use: "Section", id: `sec${i}`, title: s.title, body: s.fields.map((_: J, j: number) => `sec${i}_${j}`) })), ...n.sections.flatMap((s: J, i: number) => s.fields.map((f: J, j: number) => ({ use: "Field", id: `sec${i}_${j}`, ...f })))]; };
const wizard = (n: J): J[] => { need(n, "title", "steps", "done"); const last = n.steps.length - 1; return [{ id: "root", component: "Column", children: ["title", "steps"] }, txt("title", `# ${n.title}`), { id: "steps", component: "Tabs", tabs: n.steps.map((s: J, i: number) => ({ title: s.title, child: `step${i}` })) },
  ...n.steps.flatMap((s: J, i: number) => [{ id: `step${i}`, component: "Column", children: [...s.fields.map((_: J, j: number) => `step${i}_${j}`), ...(i === last ? ["done"] : [])] }, ...s.fields.map((f: J, j: number) => ({ use: "Field", id: `step${i}_${j}`, ...f }))]), btn("done", n.done.label ?? "Done", n.done.event, { variant: "primary" })]; };

const REG: Record<string, Omit<Level, "kind" | "layer"> & { kind?: "ui" }> = {
  Card: { level: 1, doc: "A raised box around one child.", example: { use: "Card", id: "c", child: "t", depth: true }, expand: (n) => (need(n, "child"), [{ id: n.id, component: "Card", child: n.child, ...(n.depth ? { depth: true } : {}) }]) },
  Chip: { level: 1, doc: "A small pill: label, tone, icon.", example: { use: "Chip", id: "c", label: "Paid", tone: "good" }, expand: (n) => (need(n, "label"), [{ id: n.id, component: "Badge", text: n.label, ...(n.tone ? { tone: n.tone } : {}), ...(n.icon ? { icon: n.icon } : {}) }]) },
  Button: { level: 1, doc: "A button: label, the event it sends, a variant (primary, borderless, danger).", example: { use: "Button", id: "b", label: "Save", event: "save", variant: "primary" }, expand: button },
  Badge: { level: 1, doc: "A pill with a text, a tone and an icon.", example: { use: "Badge", id: "b", text: "New", tone: "accent" }, expand: (n) => (need(n, "text"), [{ id: n.id, component: "Badge", text: n.text, ...(n.tone ? { tone: n.tone } : {}), ...(n.icon ? { icon: n.icon } : {}) }]) },
  Divider: { level: 1, doc: "A line.", example: { use: "Divider", id: "d" }, expand: (n) => [{ id: n.id, component: "Divider" }] },
  Section: { level: 2, doc: "A title and a body (ids of what goes under it).", example: { use: "Section", id: "s", title: "Fees", body: ["t1"] }, expand: (n) => (need(n, "title", "body"), [{ id: n.id, component: "Column", children: [`${n.id}_t`, ...n.body] }, txt(`${n.id}_t`, `### ${n.title}`)]) },
  Field: { level: 2, doc: "Label, input, help and a required check: kind is text, longtext, number, date, checkbox, select, slider, email, phone.", example: { use: "Field", id: "amt", label: "Amount", kind: "number", path: "/draft/amount", required: true, help: "In rupees" }, expand: fieldOf },
  Stat: { level: 2, doc: "A big number with a label.", example: { use: "Stat", id: "n", label: "Pupils", value: P("/count") }, expand: (n) => (need(n, "label", "value"), [{ id: n.id, component: "Stat", label: n.label, value: n.value }]) },
  ListItem: { level: 2, doc: "A tappable row: title, an optional subtitle, sends an event.", example: { use: "ListItem", id: "i", title: "Asha", subtitle: "Class 5", event: "open" }, expand: (n) => (need(n, "title", "event"), [{ id: n.id, component: "Button", variant: "borderless", child: `${n.id}_c`, action: { event: { name: n.event, ...(n.context ? { context: n.context } : {}) } } }, { id: `${n.id}_c`, component: "Column", children: [`${n.id}_a`, ...(n.subtitle ? [`${n.id}_b`] : [])] }, txt(`${n.id}_a`, n.title), ...(n.subtitle ? [txt(`${n.id}_b`, n.subtitle, { variant: "caption" })] : [])]) },
  EmptyState: { level: 2, doc: "A note shown while a list has no rows.", example: { use: "EmptyState", id: "e", path: "/fees", text: "No fees yet." }, expand: emptyState },
  Toolbar: { level: 2, doc: "A title with buttons at its end.", example: { use: "Toolbar", id: "tb", title: "Fees", buttons: [{ id: "add", label: "+ Fee", event: "new_fee", variant: "primary" }] }, expand: toolbar },
  Form: { level: 3, doc: "Fields, then Save, extra actions, Delete and Cancel.", example: { use: "Form", id: "f", fields: [{ label: "Name", path: "/draft/name", required: true }], save: { id: "save", label: "Save", event: "save", variant: "primary" }, cancel: { id: "cancel", label: "Cancel", event: "cancel", variant: "borderless" } }, expand: form },
  List: { level: 3, doc: "A list with header, search, empty note and views (tabs).", example: { use: "List", id: "lc_fees", key: "fees", path: "/fees", title: "Fees", noun: "Fee", extras: true, views: [{ use: "Table", id: "v_t", props: {} }, { use: "ListView", id: "v_l", props: {} }] }, expand: listBlock },
  Table: { level: 3, doc: "Rows as a table.", example: { use: "Table", id: "t", database: "/notion/databases/fees", open: "edit_fees" }, expand: view("Table") },
  Board: { level: 3, doc: "Rows as cards in columns of a select field.", example: { use: "Board", id: "b", database: "/notion/databases/fees", groupBy: "Status" }, expand: view("Board") },
  Calendar: { level: 3, doc: "Rows on a month calendar by a date field.", example: { use: "Calendar", id: "c", database: "/notion/databases/fees", dateProperty: "Due" }, expand: view("Calendar") },
  ChartPanel: { level: 3, doc: "Rows as a chart (count or sum by a field).", example: { use: "ChartPanel", id: "ch", database: "/notion/databases/fees", chartType: "bar", groupBy: "Status", aggregate: "count" }, expand: view("ChartPanel") },
  Detail: { level: 3, doc: "Label and value pairs of one row.", example: { use: "Detail", id: "d", fields: [{ label: "Pupil", value: P("/draft/name") }] }, expand: detail },
  Gallery: { level: 3, doc: "Rows as a gallery of cards.", example: { use: "Gallery", id: "g", database: "/notion/databases/fees" }, expand: view("Gallery") },
  ListView: { level: 3, doc: "Rows as a plain list.", example: { use: "ListView", id: "l", database: "/notion/databases/fees" }, expand: view("ListView") },
  Timeline: { level: 3, doc: "Rows as bars along a date field.", example: { use: "Timeline", id: "tl", database: "/notion/databases/fees", dateProperty: "Due" }, expand: view("Timeline") },
  ListPage: { level: 4, doc: "A page that is one List block under a title.", example: { use: "ListPage", title: "Fees", list: { id: "lc_fees", key: "fees", path: "/fees", title: "Fees", noun: "Fee", views: [{ use: "Table", id: "v_t", props: {} }] } }, expand: listPage },
  DetailPage: { level: 4, doc: "A page of one record: title, details, buttons.", example: { use: "DetailPage", title: "Asha", fields: [{ label: "Class", value: "5" }], buttons: [{ id: "edit", label: "Edit", event: "edit_fee" }] }, expand: detailPage },
  EditorPage: { level: 4, doc: "A page that edits one record: title and a form.", example: { use: "EditorPage", title: "New fee", fields: [{ label: "Pupil", path: "/draft/pupil", required: true }], save: { id: "save", label: "Save", event: "save", variant: "primary" }, cancel: { id: "cancel", label: "Cancel", event: "cancel", variant: "borderless" } }, expand: editor },
  Dashboard: { level: 4, doc: "The home page: title and share, a tip, stats, then lists.", example: { use: "Dashboard", id: "root", title: "Tuition", tip: "Tap a fee to edit it.", stats: [{ id: "st", label: "Fees", value: P("/view/fees/count") }], body: [{ use: "List", id: "lc_fees", key: "fees", path: "/fees", title: "Fees", noun: "Fee", views: [{ use: "Table", id: "v_t", props: {} }] }] }, expand: dashboard },
  SettingsPage: { level: 4, doc: "Settings: sections of fields.", example: { use: "SettingsPage", title: "Settings", sections: [{ title: "Reminders", fields: [{ label: "Remind me", kind: "checkbox", path: "/ui/remind" }] }] }, expand: settings },
  Wizard: { level: 4, doc: "Steps of fields, then a Done button.", example: { use: "Wizard", title: "Set up", done: { label: "Finish", event: "finish" }, steps: [{ title: "You", fields: [{ label: "Name", path: "/draft/name" }] }, { title: "Shop", fields: [{ label: "Shop", path: "/draft/shop" }] }] }, expand: wizard },
};
export const LEVELS: Record<string, Level> = Object.fromEntries(Object.entries(REG).map(([k, v]) => [k, { kind: "ui" as const, layer: levelName("ui", v.level), ...v }]));

/** The level of a node (0 for a catalog component). */
export const levelOf = (c: J): number => (typeof c.use === "string" ? LEVELS[c.use]?.level ?? -1 : 0);
const node = (c: J, at: (string | number)[]): Level => {
  const l = typeof c.use === "string" ? LEVELS[c.use] : undefined;
  if (!l) throw new LevelError(at, `unknown level node "${c.use}"; use ${Object.keys(LEVELS).join(", ")}`);
  return l;
};
/** One level down: every node of the highest level present becomes the nodes (or catalog components) one level below, in place. */
export function expandOnce(comps: J[], at: (string | number)[] = []): J[] {
  const top = Math.max(0, ...comps.map((c, i) => (c.use ? node(c, [...at, i]).level : 0)));
  if (!top) return comps;
  return comps.flatMap((c, i) => {
    if (!c.use || node(c, [...at, i]).level !== top) return [c];
    const l = node(c, [...at, i]), { long, ...n } = c;
    if (Array.isArray(long)) return long;
    let out: J[];
    try { out = l.expand(n); } catch (e) { throw e instanceof LevelError ? e : new LevelError([...at, i], `level ${l.level} (${l.layer}) ${c.use}${c.id ? ` "${c.id}"` : ""}: ${(e as Error).message}`); }
    if (isObj(long) && out.length) out = [merge(out[0], long) as J, ...out.slice(1)];
    return out;
  });
}
/** A screen's components with every node expanded to catalog components (or only down to `to`). */
export function expandUI(comps: J[], at: (string | number)[] = [], to = 0): J[] {
  for (let i = 0; i < 12; i++) { const next = expandOnce(comps, at); if (next === comps || Math.max(0, ...next.map(levelOf)) <= to) return next; comps = next; }
  throw new LevelError(at, "levels nest too deep (a node expands to itself)");
}

// ---------- actions ----------
const steps = (v: unknown): J[] => (Array.isArray(v) ? v : []);
/** Level 1: a Step is one verb. */
const STEP: Record<string, (v: any) => J[]> = {
  set: (v) => Object.entries(v).map(([path, value]) => ({ op: "add", path, value })),
  add: (v) => [{ op: "append", path: v.to, ...(v.top === false ? {} : { top: true }), item: v.item }],
  remove: (v) => [{ op: "remove-item", path: v.from, id: v.id }],
  open: (v) => [{ op: "go", screen: v }],
  toast: (v) => [{ op: "toast", message: v }],
  call: (v) => [{ op: "call", action: v }],
  notify: (v) => [{ op: "native", name: "notify", args: { title: v } }],
  log: (v) => [{ op: "append", path: "/log", top: true, item: { at: call("today", {}), text: v } }],
};
export const STEP_VERBS = Object.keys(STEP);
const isStep = (s: unknown): s is J => isObj(s) && !("op" in s) && !("use" in s);
/** Steps become ops; ops pass through; nested then/else lists of an `if` are walked. */
export function stepOps(list: unknown[], at: (string | number)[] = []): J[] {
  return list.flatMap((s, i) => {
    if (isObj(s) && "op" in s) return [{ ...s, ...(Array.isArray(s.then) ? { then: stepOps(s.then, [...at, i, "then"]) } : {}), ...(Array.isArray(s.else) ? { else: stepOps(s.else, [...at, i, "else"]) } : {}) }];
    const k = isStep(s) ? Object.keys(s).filter((x) => x in STEP) : [];
    if (k.length !== 1) throw new LevelError([...at, i], `level 1 (Step): a step has one verb: ${STEP_VERBS.join(", ")}`);
    return STEP[k[0]]((s as J)[k[0]]);
  });
}
const touched = (list: J[]): string[] => [...new Set(list.flatMap((s) => (isStep(s) ? ("set" in s ? Object.keys(s.set) : "add" in s ? [s.add.to] : "remove" in s ? [s.remove.from] : []) : [])))];
type Out = { actions: Record<string, unknown>; ui?: J; schedule?: J[]; flows?: J[] };
const OKEY = (name: string) => `/ui/ok_${name}`;
/** Level 2: an Action is a name, steps, a confirm (default when it removes something) and an undo. */
function action(name: string, a: J): Out {
  const body = steps(a.steps), risky = body.some((s) => isStep(s) && "remove" in s), confirm = a.confirm ?? risky, label = a.label ?? words(name);
  const text = typeof confirm === "string" ? confirm : `${label}?`, ui: J = {}, snaps = a.undo ? touched(body) : [];
  const run: J[] = [...snaps.map((p, i) => ({ op: "add", path: `/ui/undo_${name}_${i}`, value: P(p) })), ...(a.undo ? [{ op: "add", path: `/ui/undo_${name}`, value: true }] : []), ...body];
  const row = body.find((s) => isStep(s) && "remove" in s)?.remove.id ?? true; // the yes is for this row only: the next Delete, on another one, asks again
  const actions: Record<string, unknown> = { [name]: confirm ? [{ op: "if", when: call("eq", { a: P(OKEY(name)), b: row }), then: [{ op: "add", path: OKEY(name), value: false }, ...run], else: [{ op: "add", path: OKEY(name), value: row }, { op: "toast", message: `${text} Tap again to confirm.` }] }] : run };
  if (confirm) ui[`ok_${name}`] = false;
  if (a.undo) { // only what a run kept is put back: before the first one there is nothing, and "" is not the list
    ui[`undo_${name}`] = false; snaps.forEach((_, i) => (ui[`undo_${name}_${i}`] = ""));
    actions[`undo_${name}`] = [{ op: "if", when: P(`/ui/undo_${name}`), then: [...snaps.map((p, i) => ({ op: "add", path: p, value: P(`/ui/undo_${name}_${i}`) })), { op: "add", path: `/ui/undo_${name}`, value: false }, { op: "toast", message: `${label} undone` }], else: [{ op: "toast", message: "Nothing to undo" }] }];
  }
  return { actions, ui };
}
/** Level 3: a Flow runs several actions (names, or Actions written inline), then notifies and logs. */
function flow(name: string, f: J): Out {
  const inline: Record<string, unknown> = {}, calls = steps(f.actions).map((a, i) => { if (typeof a === "string") return { call: a }; const n = `${name}_${i + 1}`; inline[n] = { use: "Action", ...a }; return { call: n }; });
  return { actions: { ...inline, [name]: { use: "Action", label: f.label, steps: [...calls, ...(f.notify ? [{ notify: f.notify }] : []), ...(f.log ? [{ log: f.log === true ? words(name) : f.log }] : [])], ...(f.confirm !== undefined ? { confirm: f.confirm } : {}), ...(f.undo ? { undo: true } : {}) } } };
}
/** Level 4: an Automation is a trigger plus a flow (an action name, a Flow or an Action), with a budget and an approval. The time triggers also become `utopia.schedule`; every trigger becomes a workflow rule that waits for the person's review (`from`) while `approval` is on. */
function automation(name: string, a: J): Out {
  need({ use: "Automation", ...a }, "trigger");
  const t = a.trigger, inner = a.flow ?? a.action ?? name, own = isObj(inner), when = typeof t === "string" ? { when: t } : t;
  const actions = own ? { [name]: { use: a.flow ? "Flow" : "Action", ...inner } } : {};
  return { actions, ...(when.when === "time" ? { schedule: [{ run: own ? name : inner, ...(["every", "at", "days"] as const).reduce((m, k) => (when[k] === undefined ? m : { ...m, [k]: when[k] }), {}) }] } : {}),
    flows: [{ id: name, name: words(name), ...when, run: `${a.app ?? "app"}/${own ? name : inner}`, ...(a.budget?.runsPerHour ? { max: a.budget.runsPerHour } : {}), ...(a.approval === false ? {} : { from: "levels" }) }] };
}
const hasStep = (list: unknown[]): boolean => list.some((s) => isStep(s) || (isObj(s) && [s.then, s.else].some((l) => Array.isArray(l) && hasStep(l))));
/** The level of an action as written: 4 Automation, 3 Flow, 2 Action, 1 a list with Steps, 0 ops. */
export const actionLevel = (def: unknown): number => (isObj(def) && typeof def.use === "string" ? { Automation: 4, Flow: 3, Action: 2 }[def.use] ?? -1 : Array.isArray(def) && hasStep(def) ? 1 : 0);
/** One level down for the action `name` written as `def`: the actions (and other pieces) it becomes. */
export function actionOnce(name: string, def: J | unknown[], at: (string | number)[] = []): Out {
  const lv = actionLevel(def), fail = (m: string) => new LevelError(at, `level ${lv} (${ACTION_NAMES[lv]}) action "${name}": ${m}`);
  try {
    if (Array.isArray(def)) return { actions: { [name]: stepOps(def, at) } };
    const { use, long, ...a } = def as J;
    if (Array.isArray(long)) return { actions: { [name]: long } };
    const o = use === "Action" ? action(name, a) : use === "Flow" ? flow(name, a) : use === "Automation" ? automation(name, a) : undefined;
    if (!o) throw new Error(`unknown action level "${use}"; use Action, Flow, Automation, or a list of ops and steps`);
    if (isObj(long)) o.actions[name] = merge(o.actions[name], long);
    return o;
  } catch (e) { throw e instanceof LevelError ? e : fail((e as Error).message); }
}
/** An actions map with every Step, Action, Flow and Automation expanded to ops; also the `ui` defaults they need, and the schedule and workflow rules of automations. */
export function expandActions(actions: J, at: (string | number)[] = []): Out {
  const out: Out = { actions: {}, ui: {}, schedule: [], flows: [] };
  const todo = Object.entries(actions);
  for (let n = 0; todo.length; ) {
    const [name, def] = todo.shift()!, lv = actionLevel(def);
    if (lv === 0) { out.actions[name] = def; continue; }
    if (++n > 1000) throw new LevelError(at, "actions nest too deep");
    if (lv < 0) throw new LevelError([...at, name], `unknown action level "${(def as J).use}"; use Action, Flow, Automation`);
    const o = actionOnce(name, def as J, [...at, name]);
    todo.push(...Object.entries(o.actions)); Object.assign(out.ui!, o.ui); out.schedule!.push(...(o.schedule ?? [])); out.flows!.push(...(o.flows ?? []));
  }
  return out;
}

/** A whole app with its levels expanded: screens' nodes to catalog components, actions to ops, automations to `utopia.schedule` (their workflow rules come from flowsOf). */
export function expandApp(app: J): J {
  const out = clone(app) as J;
  (out.messages ?? []).forEach((m: J, i: number) => { const s = m.createSurface; if (s?.components?.some((c: J) => c.use)) s.components = expandUI(s.components, ["messages", i, "createSurface", "components"]); });
  const u = out.utopia ?? {}, auto = isObj(u.automations) ? u.automations : {}, all = { ...(u.actions ?? {}), ...Object.fromEntries(Object.entries(auto).map(([k, v]) => [k, { use: "Automation", ...(v as J) }])) };
  if (Object.values(all).some((d) => actionLevel(d) !== 0)) {
    const r = expandActions(all, ["utopia", "actions"]);
    u.actions = r.actions; delete u.automations;
    if (r.schedule!.length) u.schedule = [...(u.schedule ?? []), ...r.schedule!];
    const home = out.messages?.[0]?.createSurface?.dataModel;
    if (home && Object.keys(r.ui!).length) home.ui = { ...r.ui, ...(home.ui ?? {}) };
  }
  return out;
}
/** The workflow rules of an app's automations (for the Workflows app; they start off, waiting for review, unless `approval: false`). */
export const flowsOf = (app: J): J[] => expandActions(Object.fromEntries(Object.entries(isObj(app.utopia?.automations) ? app.utopia.automations : {}).map(([k, v]) => [k, { use: "Automation", app: app.utopia?.id, ...(v as J) }])), ["utopia", "automations"]).flows!;
/** Does this app use any level node (a `use:` component, a Step list, an Action, Flow or Automation)? */
export const hasLevels = (app: unknown): boolean => isObj(app) && ((isObj(app.utopia) && (!!app.utopia.automations || Object.values(app.utopia.actions ?? {}).some((d) => actionLevel(d) !== 0))) || (Array.isArray(app.messages) && app.messages.some((m: J) => m?.createSurface?.components?.some?.((c: J) => c?.use))));
