// Workspace templates (ADR 0073, T2): a plain record app (lists of rows, an add/edit form, a list) as a blueprint, and a blueprint as a Workspace app:
// the rows stay exactly as saved (same list names, same field names), a Notion database is projected from them (notionDb) and drawn by the Notion views,
// the same add / edit / delete actions go through append, merge and remove-item (which D1 routes through data.write). Everything here is pure and re-runnable.
import { schemaUrl } from "@utopia/util/brand";
import type { RowProp, RowSpec } from "./notionRows";
import { btn, call, cap, expandUI, P, slug } from "./levels";
import { calc } from "./calc";
import { isObj } from "@utopia/util/obj";

type J = Record<string, unknown>;
export type Kind = "text" | "longtext" | "number" | "slider" | "date" | "checkbox" | "select" | "url" | "email" | "phone";
export type Field = { key: string; label: string; kind: Kind; options?: string[]; min?: number; max?: number; steps?: number; time?: boolean; money?: string; /** a formula over the other fields, worked out when the row is saved (calc.ts) */ calc?: string };
/** A short-form action (ADR 0077): a button on the edit page that sets fields on the row. */
export type ListAction = { key: string; label: string; set: J };
/** A button on an open row that opens a link or a document made from its fields (`{field}` and `{field|inr}` in the templates): upi (a pay link + QR), wa (a WhatsApp message), pdf, share. */
export type Link = { key: string; label: string; upi?: string; amount?: string; name?: string; note?: string; wa?: string; pdf?: string; share?: string; text?: string; title?: string };
export type Listing = { key: string; noun: string; title: string; fields: Field[]; seed: J[]; views?: string[]; actions?: ListAction[]; links?: Link[] };
/** A number on the home page: the sum of a list's field, or how many rows (matching `where`) it has. */
export type Stat = { label: string; sum?: string; count?: string; where?: J };
/** A daily notification when rows match: `text` has {n} for how many. */
export type Alert = { key: string; list: string; where: J; text: string; at: string };
export type Blueprint = { id: string; name: string; description: string; icon: string; color: string; category: string; tip?: string; lists: Listing[]; stats?: Stat[]; alerts?: Alert[]; /** short form (ADR 0077): the defaults every app repeats (search, undo, export, empty states, accessibility, locale) */ extras?: { locale: string } };

export const NOTION_VIEWS = ["TableView", "BoardView", "CalendarView", "GalleryView", "ListView", "TimelineView", "ChartView"] as const;
const NOTION_TYPE: Record<Kind, RowProp["type"]> = { text: "rich_text", longtext: "rich_text", number: "number", slider: "number", date: "date", checkbox: "checkbox", select: "select", url: "url", email: "email", phone: "phone_number" };
const singular = (s: string) => (/ies$/.test(s) ? s.slice(0, -3) + "y" : /(ss|us)$/.test(s) ? s : s.replace(/s$/, ""));

// ---------- extract: an old record app -> blueprint ----------
const comps = (app: J): J[] => ((app.messages as J[]) ?? []).flatMap((m) => ((m.createSurface as J)?.components as J[]) ?? []);
const draftKey = (c: J) => { const v = c.value; return isObj(v) && typeof v["@path"] === "string" && (v["@path"] as string).startsWith("/draft/") ? (v["@path"] as string).slice(7) : undefined; };
const surfaces = (app: J): J[] => ((app.messages as J[]) ?? []).map((m) => m.createSurface as J);

export type Why = "heavy" | "nolist";
const HEAVY_COMPONENTS = new Set(["Map", "Sketch", "Media", "Video", "ARScene", "Skia", "Rive", "Lottie", "Svg", "Embed", "Board", "TimeGrid", "Game", "Scene", "Canvas"]);
const HEAVY_NATIVES = new Set(["record", "motion", "steps", "health", "ocr", "picture", "network", "connector", "publish", "loop", "tool", "pickFile", "dropFile", "unlock", "awake", "navigate", "events", "badge"]);
/** The ten core apps and the showcase stay real apps (ADR 0073, docs/roadmap/prep/progress.md LOCKED line). */
export const KEEP = new Set(["notes", "money", "habits", "fitness", "fitness-ai", "fitness-glance", "fitness-pro", "fitness-shared", "fitness-simple", "food", "food-ai", "food-glance", "food-pro", "food-shared", "food-simple", "party-game", "party-game-ai", "party-game-glance", "party-game-pro", "party-game-shared", "party-game-simple", "my-day", "showcase", "workspace", "tasks", "calendar", "contacts", "journal"]);

/** Why an app is not a plain record app, or "" when it is one. */
export function whyNot(app: J): string {
  const id = String((app.utopia as J)?.id ?? "");
  if (KEEP.has(id)) return "kept: core app";
  const found = new Set<string>();
  const walk = (v: unknown) => { if (Array.isArray(v)) v.forEach(walk); else if (isObj(v)) { if (typeof v.component === "string" && HEAVY_COMPONENTS.has(v.component)) found.add(v.component); if (v.op === "native" && typeof v.name === "string" && HEAVY_NATIVES.has(v.name)) found.add(`native:${v.name}`); Object.values(v).forEach(walk); } };
  walk(app);
  if (found.size) return `heavy: ${[...found].join(", ")}`;
  const props = ((app.utopia as J)?.data as J | undefined)?.schema as J | undefined;
  const lists = isObj(props?.properties) ? Object.values(props!.properties as J).filter((v) => isObj(v) && v.type === "array" && isObj(v.items) && v.items.type === "object") : [];
  if (!lists.length) return "no list of records";
  const bad = Object.entries(props!.properties as J).filter(([, v]) => isObj(v) && v.type === "array" && isObj(v.items) && v.items.type === "object").filter(([k, v]) => !SAFE.test(k) || RESERVED.has(k) || Object.keys(((v as J).items as J).properties as J ?? {}).some((f) => !SAFE.test(f) || f === "id"));
  return bad.length ? `odd names: ${bad.map(([k]) => k).join(", ")}` : Object.values(props!.properties as J).some((v) => isObj(v) && v.type === "array" && isObj(v.items) && v.items.type === "object" && !Object.keys((v.items.properties as J) ?? {}).length) ? "a list with no fields" : "";
}
const SAFE = /^[A-Za-z]\w*$/, RESERVED = new Set(["draft", "ui", "view", "notion"]);

export function extract(app: J): Blueprint {
  const u = app.utopia as J, schema = (((u.data as J).schema as J).properties as J), home = surfaces(app)[0], seedModel = (home?.dataModel as J) ?? {};
  const all = comps(app);
  const lists: Listing[] = Object.entries(schema).filter(([, v]) => isObj(v) && v.type === "array" && isObj(v.items) && v.items.type === "object").map(([key, v], li) => {
    const props = ((v as J).items as J).properties as J ?? {};
    const fields: Field[] = Object.entries(props).map(([fk, fv]) => {
      const t = fv as J, c = li === 0 ? all.find((x) => draftKey(x) === fk) : undefined, base: Field = { key: fk, label: typeof c?.label === "string" && c.label ? (c.label as string) : cap(fk.replace(/[-_]+/g, " ")), kind: "text" };
      if (c?.component === "CheckBox" || t.type === "boolean") base.kind = "checkbox";
      else if (c?.component === "DateTimeInput" || t.format === "date") { base.kind = "date"; if (c?.enableTime) base.time = true; }
      else if (c?.component === "Slider") Object.assign(base, { kind: "slider", min: c.min, max: c.max, steps: c.steps });
      else if (c?.component === "ChoicePicker" && Array.isArray(c.options)) { base.kind = "select"; base.options = (c.options as J[]).map((o) => String(o.value)).filter((o) => o !== ""); }
      else if (c?.component === "TextField" && c.variant === "number") base.kind = "number";
      else if (c?.component === "TextField" && c.variant === "longText") base.kind = "longtext";
      else if (c?.component === "TextField" && c.variant === "email") base.kind = "email";
      else if (c?.component === "TextField" && c.variant === "phone") base.kind = "phone";
      else if (t.type === "number") base.kind = "number";
      else if (t.format === "uri") base.kind = "url";
      return base;
    });
    // the title is the field the form requires, else the first plain text field, else the first field
    const required = all.find((c) => Array.isArray(c["@checks"]) && li === 0 && fields.some((f) => draftKey(c) === f.key))?.value as J | undefined;
    const reqKey = required && typeof required["@path"] === "string" ? (required["@path"] as string).slice(7) : undefined;
    const title = fields.find((f) => f.key === reqKey && (f.kind === "text" || f.kind === "longtext"))?.key ?? fields.find((f) => f.kind === "text")?.key ?? fields.find((f) => f.kind === "longtext")?.key ?? fields[0]?.key ?? "";
    const add = li === 0 ? all.find((c) => c.component === "Text" && typeof c.text === "string" && /^\+ (?!Add$)\S/.test(c.text as string))?.text as string | undefined : undefined; // a bare "+ Add" (a long name shortened to fit) names nothing
    const noun = add ? add.slice(2).trim() : cap(singular(key.replace(/[-_]+/g, " ")));
    const seed = Array.isArray(seedModel[key]) ? (seedModel[key] as unknown[]).filter(isObj) : [];
    return { key, noun, title, fields, seed };
  });
  const tip = all.find((c) => c.id === "tip" && typeof c.text === "string")?.text as string | undefined;
  return { id: String(u.id), name: String(app.name ?? u.id), description: String(app.description ?? ""), icon: String(u.icon ?? "view-list"), color: String(u.color ?? "#5c6bc0"), category: String(u.category ?? "Life"), ...(tip ? { tip } : {}), lists };
}

// ---------- shape: what makes templates the same ----------
/** The kinds of a list's fields, with the title first: the signature two lists must share (±) to be one template. */
// "remind" is the tick that asks for a reminder (ADR 0089 apps keep it with the row), not part of what a record holds.
export const kindsOf = (l: Listing): string[] => l.fields.filter((f) => f.key !== "remind").map((f) => (f.key === l.title ? "title" : f.kind === "slider" ? "number" : f.kind === "longtext" ? "text" : f.kind === "url" || f.kind === "email" || f.kind === "phone" ? "text" : f.kind)).sort();
export const shapeOf = (b: Blueprint): string => kindsOf(b.lists[0]).join(",");

/** The generic blueprint of a shape: what the template file is made from. */
export function genericOf(shape: string, id: string, name: string, description: string): Blueprint {
  const names: Record<string, string[]> = { title: ["Name"], text: ["Detail", "Notes", "Place", "Extra"], number: ["Amount", "Count", "Score", "Value"], date: ["Date", "Due", "End"], checkbox: ["Done", "Flag", "Pinned"], select: ["Type", "Group", "Kind"] };
  const used: Record<string, number> = {};
  const fields: Field[] = shape.split(",").filter(Boolean).map((k) => {
    const n = (used[k] = (used[k] ?? 0) + 1) - 1, label = names[k]?.[n] ?? `${cap(k)} ${n + 1}`, key = slug(label).toLowerCase();
    return k === "title" ? { key, label, kind: "text" as Kind } : { key, label, kind: k as Kind, ...(k === "select" ? { options: ["A", "B", "C"] } : {}) };
  });
  fields.sort((a, b) => (a.label === "Name" ? -1 : b.label === "Name" ? 1 : 0));
  return { id, name, description, icon: "view-list", color: "#5c6bc0", category: "Tools", lists: [{ key: "records", noun: "Record", title: "name", fields, seed: [] }] };
}

// ---------- build: blueprint -> Workspace app (spec 2 file) ----------
const rowSpec = (l: Listing): RowSpec => {
  const seen = new Set<string>();
  return { id: slug(l.key), title: cap(l.key.replace(/[-_]+/g, " ")), props: [...l.fields].sort((a, b) => (a.key === l.title ? -1 : b.key === l.title ? 1 : 0)).map((f) => {
    let name = f.label; while (seen.has(name)) name += "​"; seen.add(name); // distinct property names, never a visible change
    return { name, field: f.key, type: f.key === l.title ? "title" : NOTION_TYPE[f.kind], ...(f.kind === "select" ? { options: f.options ?? [] } : {}) } as RowProp;
  }) };
};
const dflt = (f: Field): unknown => (f.kind === "checkbox" ? false : f.kind === "number" ? 0 : f.kind === "slider" ? f.min ?? 0 : f.kind === "select" ? (f.options?.length ? [f.options[0]] : [""]) : "");

/** The views a list gets: Table and List always, Board for a select, Calendar and Timeline for a date, Chart for a select or checkbox, Gallery from three fields. */
export function viewsOf(l: Listing): { type: (typeof NOTION_VIEWS)[number]; title: string; props: J }[] {
  const all = allViews(l);
  return l.views ? l.views.flatMap((v) => all.filter((x) => x.type === VIEW_OF[v])) : all;
}
const VIEW_OF: Record<string, string> = { list: "ListView", table: "TableView", board: "BoardView", calendar: "CalendarView", chart: "ChartView", timeline: "TimelineView", gallery: "GalleryView" };
const allViews = (l: Listing): { type: (typeof NOTION_VIEWS)[number]; title: string; props: J }[] => {
  const pn = rowSpec(l).props, by = (t: string) => pn.find((p) => p.type === t && p.type !== "title"), sel = by("select"), date = by("date"), box = by("checkbox"), numP = by("number");
  return [
    { type: "TableView", title: "Table", props: {} }, { type: "ListView", title: "List", props: {} },
    ...(sel ? [{ type: "BoardView" as const, title: "Board", props: { groupBy: sel.name } }] : []),
    ...(date ? [{ type: "CalendarView" as const, title: "Calendar", props: { dateProperty: date.name } }, { type: "TimelineView" as const, title: "Timeline", props: { dateProperty: date.name } }] : []),
    ...(pn.length >= 3 ? [{ type: "GalleryView" as const, title: "Gallery", props: {} }] : []),
    ...(sel || box ? [{ type: "ChartView" as const, title: "Chart", props: { chartType: "bar", groupBy: (sel ?? box)!.name, aggregate: numP ? "sum" : "count", ...(numP ? { valueProperty: numP.name } : {}) } }] : []),
  ];
};

export const saved = (l: Listing, f: Field, seen: string[] = []): unknown => {
  if (!f.calc) return f.kind === "select" ? call("first", { value: P(`/draft/${l.key}/${f.key}`) }) : P(`/draft/${l.key}/${f.key}`);
  if (seen.includes(f.key)) throw new Error(`${f.key} is worked out from itself`);
  return calc(f.calc, (n) => { const g = l.fields.find((x) => x.key === n); if (!g) throw new Error(`formula of ${f.key} uses ${n}, which is not a field of ${l.key}`); return saved(l, g, [...seen, f.key]); });
};
/** The field names a link template uses: "Hi {name}, ₹{amount|inr}" -> name, amount. */
export const holes = (src: string): string[] => [...src.matchAll(/\{(\w+)(?:\|\w+)?\}/g)].map((m) => m[1]);
/** A link template as a value of the row being edited: text with {field} (or {field|inr}, rupees with lakh/crore) filled from /draft. */
const tpl = (l: Listing, src: string): unknown => {
  const at = src.split(/\{(\w+)(?:\|(\w+))?\}/), values: unknown[] = [];
  for (let i = 0; i < at.length; i += 3) {
    if (at[i]) values.push(at[i]);
    if (i + 1 < at.length) { const f = l.fields.find((x) => x.key === at[i + 1]); if (!f) throw new Error(`{${at[i + 1]}} is not a field of ${l.key}`); const v = saved(l, f); values.push(at[i + 2] === "inr" ? call("moneyFormat", { value: v, currency: "INR", locale: "en-IN" }) : v); }
  }
  return values.length === 1 && at[2] === undefined ? values[0] : call("concat", { values });
};

const USE: Record<string, string> = { TableView: "Table", BoardView: "Board", CalendarView: "Calendar", GalleryView: "Gallery", ListView: "ListView", TimelineView: "Timeline", ChartView: "ChartPanel" };
const fieldNode = (l: Listing, f: Field, req: boolean): J => ({ id: `in_${slug(l.key)}_${slug(f.key)}`, label: f.label, kind: f.kind, path: `/draft/${l.key}/${f.key}`, required: req, options: f.options, min: f.min, max: f.max, steps: f.steps, time: f.time });
const surface = (surfaceId: string, components: J[], dataModel?: J) => ({ version: "1.0", createSurface: { surfaceId, catalogId: "https://utopia.dev/catalog/v1", ...(dataModel ? { dataModel } : {}), components } });

/** A blueprint as a Workspace app: its data and actions, then the screens as Page nodes (Dashboard, EditorPage) that the levels (levels.ts) expand to catalog components. */
export function build(b: Blueprint): J {
  const actions: Record<string, unknown> = {}, computed: Record<string, unknown> = {}, draft: J = {}, ui: J = {}, model: J = {}, screens: J[] = [];
  const body: J[] = [], stats: J[] = [], single = b.lists.length === 1, x = b.extras;
  b.lists.forEach((l) => {
    const s = slug(l.key), path = `/${l.key}`, spec = rowSpec(l), done = l.fields.find((f) => f.kind === "checkbox"), num = (x && l.fields.find((f) => f.money)) || l.fields.find((f) => f.kind === "number" || f.kind === "slider"), words = l.key.replace(/[-_]+/g, " ");
    /* short-form seed rows have ids, so tapping one opens it */ model[l.key] = x ? l.seed.map((r, i) => ({ id: `${l.key}-${i + 1}`, ...r })) : l.seed; draft[l.key] = Object.fromEntries(l.fields.map((f) => [f.key, dflt(f)])); ui[`edit_${s}`] = "";
    computed[`/notion/databases/${s}`] = call("notionDb", { list: x ? call("filter", { list: P(path), search: P(`/ui/q_${s}`) }) : P(path), spec: spec as unknown as J });
    if (x) { ui[`q_${s}`] = ""; ui[`undo_${s}`] = ""; }
    computed[`/view/${s}/count`] = call("length", { value: P(path) });
    stats.push({ id: `st_${s}`, label: single ? l.noun + "s" : cap(words), value: P(`/view/${s}/count`) });
    if (num && single) { const total = call("round", { value: call("sum", { list: P(path), field: num.key }), digits: 2 }); computed[`/view/${s}/sum`] = x && num.money ? call("moneyFormat", { value: total, currency: num.money, locale: x.locale }) : total; stats.push({ id: `st_${s}_sum`, label: `Total ${num.label}`, value: P(`/view/${s}/sum`) }); }
    if (done && single) { computed[`/view/${s}/done`] = call("count", { list: P(path), where: { [done.key]: true } }); stats.push({ id: `st_${s}_done`, label: done.label, value: P(`/view/${s}/done`) }); }
    const req = (f: Field) => f.key === l.title, titleF = l.fields.find((f) => f.key === l.title), item = Object.fromEntries(l.fields.map((f) => [f.key, saved(l, f)]));
    const idle = [{ op: "reset", path: `/draft/${l.key}` }, { op: "add", path: `/ui/edit_${s}`, value: "" }, { op: "back", value: true }];
    actions[`new_${s}`] = [...(l.fields.find((f) => f.kind === "date") ? [{ op: "add", path: `/draft/${l.key}/${l.fields.find((f) => f.kind === "date")!.key}`, value: call("today", {}) }] : []), { op: "go", screen: `add_${s}` }];
    actions[`edit_${s}`] = [{ op: "add", path: `/ui/edit_${s}`, value: P("/$event/id") }, { op: "add", path: `/draft/${l.key}`, value: call("find", { list: P(path), id: P("/$event/id") }) }, { op: "go", screen: `edit_${s}` }];
    actions[`save_${s}`] = [{ op: "if", when: titleF ? call("isEmpty", { value: P(`/draft/${l.key}/${titleF.key}`) }) : false, then: [{ op: "toast", message: `${titleF?.label ?? "Name"} is required` }], else: [
      { op: "if", when: call("isEmpty", { value: P(`/ui/edit_${s}`) }), then: [{ op: "append", path, top: true, item }], else: [{ op: "merge", path, id: P(`/ui/edit_${s}`), with: item }] },
      { op: "native", name: "haptic" }, ...idle, { op: "toast", message: `${l.noun} saved` }] }];
    actions[`remove_${s}`] = [...(x ? [{ op: "add", path: `/ui/undo_${s}`, value: call("find", { list: P(path), id: P(`/ui/edit_${s}`) }) }] : []), { op: "remove-item", path, id: P(`/ui/edit_${s}`) }, ...idle, { op: "toast", message: `${l.noun} deleted` }];
    actions[`cancel_${s}`] = idle;
    if (x) {
      actions[`undo_${s}`] = [{ op: "if", when: call("isEmpty", { value: P(`/ui/undo_${s}`) }), then: [{ op: "toast", message: "Nothing to undo" }], else: [{ op: "append", path, top: true, item: P(`/ui/undo_${s}`) }, { op: "add", path: `/ui/undo_${s}`, value: "" }, { op: "toast", message: `${l.noun} restored` }] }];
      actions[`export_${s}`] = [{ op: "native", name: "shareFile", args: { name: `${b.id}-${l.key}.csv`, mime: "text/csv", text: call("csv", { list: P(path), keys: l.fields.map((f) => f.key), labels: l.fields.map((f) => f.label) }) } }]; // a CSV file (ADR 0077): the share sheet, or a download on the web
    }
    const links = (l.links ?? []).map((k) => {
      const name = `go_${s}_${slug(k.key)}`, url = k.upi !== undefined ? call("upiLink", { pa: tpl(l, k.upi), am: tpl(l, k.amount ?? ""), pn: tpl(l, k.name ?? ""), tn: tpl(l, k.note ?? "") }) : k.wa !== undefined ? call("waLink", { phone: tpl(l, k.wa), msg: tpl(l, k.text ?? "") }) : undefined;
      actions[name] = [url ? { op: "native", name: "openUrl", args: { url } } : k.pdf !== undefined ? { op: "native", name: "pdf", args: { title: tpl(l, k.title ?? k.label), text: tpl(l, k.pdf) } } : { op: "native", name: "share", args: { text: tpl(l, k.share ?? "") } }];
      return { name, label: k.label, qr: k.upi !== undefined ? call("if", { condition: call("gt", { a: tpl(l, k.amount ?? ""), b: 0 }), then: url, else: "" }) : undefined };
    });
    const qr = links.find((k) => k.qr), shown = l.fields.filter((f) => f.calc).map((f) => ({ id: `calc_${s}_${slug(f.key)}`, component: "Text", text: call("concat", { values: [`${f.label}: `, f.money ? call("moneyFormat", { value: saved(l, f), currency: f.money, locale: x?.locale ?? "en-IN" }) : call("if", { condition: call("eq", { a: saved(l, f), b: true }), then: "Yes", else: call("if", { condition: call("eq", { a: saved(l, f), b: false }), then: "No", else: saved(l, f) }) })] }) }));
    const after: J[] = [...shown, ...(qr ? [{ id: `qr_${s}`, component: "QR", value: qr.qr, size: 180 }] : [])];
    for (const a of l.actions ?? []) actions[`act_${slug(a.key)}`] = [{ op: "merge", path, id: P(`/ui/edit_${s}`), with: a.set }, ...idle, { op: "toast", message: a.label }];

    body.push({ use: "List", id: `lc_${s}`, key: s, path, title: cap(words), name: words, noun: l.noun, extras: !!x, views: viewsOf(l).map((v) => ({ use: USE[v.type], id: `v_${s}_${v.type}`, title: v.title, props: v.props })) });
    for (const mode of ["add", "edit"] as const) {
      const acts = mode === "edit" ? [...links.map((k) => btn(k.name, k.label, k.name)), ...(l.actions ?? []).map((a) => btn(`act_${slug(a.key)}`, a.label, `act_${slug(a.key)}`))] : [];
      screens.push(surface(`${mode}_${s}`, [{ use: "EditorPage", title: `${mode === "add" ? "New" : "Edit"} ${l.noun.toLowerCase()}`, fields: l.fields.filter((f) => !f.calc).map((f) => fieldNode(l, f, req(f))), after: mode === "edit" ? after : shown,
        save: btn("save", "Save", `save_${s}`, { variant: "primary" }), extra: acts, ...(mode === "edit" ? { del: btn("del", `Delete ${l.noun.toLowerCase()}`, `remove_${s}`) } : {}), cancel: btn("cancel", "Cancel", `cancel_${s}`, { variant: "borderless" }) }]));
    }
  });
  b.stats?.forEach((st, i) => { // the home page's own numbers (short form `stats`): a sum of a list's field, or a count
    const [lk, fk] = (st.sum ?? st.count ?? "").split("."), l = b.lists.find((x) => x.key === lk), f = l?.fields.find((x) => x.key === fk);
    if (i === 0) stats.length = 0;
    const path = `/view/stat${i}`, rows = st.where && st.sum ? call("filter", { list: P(`/${lk}`), where: st.where }) : P(`/${lk}`), total = st.sum ? call("round", { value: call("sum", { list: rows, field: fk }), digits: 2 }) : call("count", { list: P(`/${lk}`), ...(st.where ? { where: st.where } : {}) });
    computed[path] = st.sum && f?.money ? call("moneyFormat", { value: total, currency: f.money, locale: x?.locale ?? "en-IN" }) : total;
    stats.push({ id: `st_c${i}`, label: st.label, value: P(path) });
  });
  const home = surface("home", [{ use: "Dashboard", id: "root", title: b.name, ...(b.tip ? { tip: b.tip } : {}), stats, body, ...(single ? {} : { tabs: b.lists.map((l) => ({ title: cap(l.key.replace(/[-_]+/g, " ")), child: `lc_${slug(l.key)}` })) }) }], { ...model, draft, ui, notion: { databases: {} } });
  for (const m of [home, ...screens]) { // levels down to catalog components, then every button says what it does to a screen reader
    const s = m.createSurface as J, cs = (s.components = expandUI(s.components as never, ["messages", m === home ? 0 : screens.indexOf(m) + 1, "createSurface", "components"])) as J[];
    if (!x) continue;
    const label = (c: J) => cs.find((t) => t.id === c.child)?.text;
    for (const c of cs) if (c.component === "Button" && !c["@accessibility"] && typeof label(c) === "string") c["@accessibility"] = { label: label(c) };
    for (const c of cs) if (c.component === "TextField" && !c["@accessibility"] && typeof c.label === "string") c["@accessibility"] = { label: c.label };
  }
  const l0 = b.lists[0];
  actions.share = [{ op: "native", name: "share", args: call("concat", { values: [`${b.name}\n• `, call("join", { list: call("pluck", { list: P(`/${l0.key}`), field: l0.title }), sep: "\n• " })] }) }];
  const link = b.lists.some((l) => l.links?.some((k) => k.upi !== undefined || k.wa !== undefined)), grants = ["share", ...(link ? ["web"] : []), ...(b.alerts?.length ? ["notify"] : [])];
  const automations = Object.fromEntries((b.alerts ?? []).map((al) => { // a daily check: when rows match, notify
    const n = call("count", { list: P(`/${al.list}`), where: al.where });
    return [al.key, { trigger: { when: "time", every: "day", at: al.at }, action: { label: cap(al.key.replace(/[-_]+/g, " ")), steps: [{ op: "if", when: call("gt", { a: n, b: 0 }), then: [{ op: "native", name: "notify", args: { title: call("concat", { values: al.text.split("{n}").flatMap((t, i) => (i ? [n, t] : [t])) }) } }] }] }, budget: { runsPerHour: 1 } }];
  }));
  const props = JSON.parse(JSON.stringify(b.lists.map((l) => [l.key, { type: "array", items: { type: "object", properties: Object.fromEntries(l.fields.map((f) => [f.key, f.kind === "checkbox" ? { type: "boolean" } : f.kind === "number" || f.kind === "slider" ? { type: "number" } : f.kind === "date" ? { type: "string", format: "date" } : { type: "string" }])) } }])));
  return {
    $schema: schemaUrl(), spec: "2", name: b.name, description: b.description,
    utopia: { id: b.id, icon: b.icon, color: b.color, category: b.category, permissions: { grants }, wants: [...new Set(b.lists.flatMap((l) => viewsOf(l).map((v) => `component:${v.type}`)))],
      data: { computed, schema: { type: "object", properties: Object.fromEntries(props) }, shares: b.lists.map((l) => l.key) }, actions, ...(b.alerts?.length ? { automations } : {}), triggers: { accepts: { [l0.key]: { text: l0.title } } } },
    messages: [home, ...screens],
  };
}

/** The Notion database of one list, as the views read it (for tests and export). */
export const specOf = rowSpec;

// ---------- templates and options ----------
export type Options = Partial<Blueprint>;
/** Options: what a member changes on its template's generic blueprint (its name, words, list and field names, seed rows). */
export const optionsOf = (generic: Blueprint, member: Blueprint): Options =>
  Object.fromEntries(Object.entries(member).filter(([k, v]) => JSON.stringify((generic as Record<string, unknown>)[k]) !== JSON.stringify(v))) as Options;
/** A template with options as the Workspace app it opens as. */
export const expand = (generic: Blueprint, options: Options): J => build({ ...generic, ...options });
/** How many kinds two shapes differ by (a kind counted once per extra occurrence). */
export function shapeDistance(a: string, b: string): number {
  const n = (s: string) => s.split(",").filter(Boolean).reduce<Record<string, number>>((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {}), x = n(a), y = n(b);
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].reduce((d, k) => d + Math.abs((x[k] ?? 0) - (y[k] ?? 0)), 0);
}
/** The template id of a shape: ws-title-text2-number-date. */
export const templateId = (shape: string) => "ws-" + Object.entries(shape.split(",").filter(Boolean).reduce<Record<string, number>>((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {})).map(([k, n]) => (n > 1 ? `${k}${n}` : k)).join("-");
export const templateName = (shape: string) => "Records: " + Object.entries(shape.split(",").filter(Boolean).reduce<Record<string, number>>((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {})).map(([k, n]) => (n > 1 ? `${n} ${k}` : k)).join(", ");
