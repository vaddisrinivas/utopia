// Family templates → apps. A family template (catalog/families/<family>.template.json) lists parts (catalog/parts/*.json);
// a variant (catalog/variants/<family>/<id>.json) names one app: fields, seed, accent. compose() lays every part that fits the
// variant's fields into one spec-1 package (the shape forge writes), and the caller turns it into a spec-2 file. Pure and deterministic.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { check, lint, neededPerms, type UtopiaPackage } from "../../packages/runtime/package";
import { v1to2 } from "../../packages/spec/src/v1to2";
import { schemaUrl } from "../../src/brand";

export type Field = { key: string; label: string; type: "text" | "longtext" | "number" | "choice" | "bool" | "date"; options?: string[]; min?: number; max?: number; unit?: string };
export type Variant = {
  family: string; id: string; name: string; icon: string; color: string; category?: string; desc: string; item: string; items: string;
  fields: Field[]; seed: Record<string, unknown>[]; tip?: string; kind?: "list" | "counter" | "checklist" | "log";
  /** parts left out of this app (a part whose fields are missing is left out anyway) */
  omit?: string[];
  /** the parts a family marks `optIn` (photo, place, scan, person ...) this app takes */
  with?: string[];
  /** ids of older apps this one replaces: same list name and field keys, so saved data carries over */
  replaces?: string[];
  /** words the app's own screens use for the parts' headings, by part id, when the default wording does not fit */
  words?: Record<string, string>;
};
export type Template = { family: string; label: string; /** values every app of the family gives its parts (a file format, a currency, a lookup host) */ vars?: Record<string, J>; parts: string[]; /** parts an app takes only when it names them in `with` */ optIn?: string[]; /** features the family adds by hand beyond its parts, by feature number */ notes?: string };
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Part = {
  id: string; summary: string; needs?: string[]; provides?: string[]; perms?: string[]; hosts?: string[];
  computed?: J; ui?: J; draft?: J; data?: J; lists?: J; components?: J[]; top?: { id: string; order?: number }[]; tabs?: { title: string; child: string; order?: number }[];
  form?: { fields?: string[]; edit?: string[]; components?: J[] }; hooks?: Record<string, J[]>; extend?: { shape?: J; draft?: J; carry?: string[] }; schedule?: J[]; rowActions?: J[]; actions?: J; keys?: J; widget?: J[]; contributes?: J; accepts?: J; menu?: J[]; settings?: J[];
};
export const CAT = "https://utopia.dev/catalog/v1";
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const P = (path: string) => ({ "@path": path });
const C = (fn: string, args: Record<string, unknown> = {}) => ({ "@call": fn, args });

export const partFile = (id: string) => `catalog/parts/${id}.json`;
export const loadPart = (id: string): Part => JSON.parse(readFileSync(partFile(id), "utf8"));
export const loadTemplate = (family: string): Template => JSON.parse(readFileSync(`catalog/families/${family}.template.json`, "utf8"));
export const variantFiles = (): { family: string; id: string; file: string }[] =>
  !existsSync("catalog/variants") ? [] : readdirSync("catalog/variants", { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) =>
    readdirSync(`catalog/variants/${d.name}`).filter((f) => f.endsWith(".json")).sort().map((f) => ({ family: d.name, id: f.replace(/\.json$/, ""), file: `catalog/variants/${d.name}/${f}` })));

/** What the parts read from a variant: its fields by role, and the pieces of JSON that depend on all of them. */
export function derive(v: Variant): Record<string, J> {
  const f = v.fields, title = f.find((x) => x.type === "text") ?? f[0], num = f.find((x) => x.type === "number"), choice = f.find((x) => x.type === "choice");
  const bool = f.find((x) => x.type === "bool"), dates = f.filter((x) => x.type === "date"), date = dates[0], end = dates[1], notes = f.find((x) => x.type === "longtext");
  const text2 = f.find((x) => x.type === "text" && x !== title);
  const kind = v.kind ?? (bool ? "checklist" : num ? "log" : "list");
  const future = !!date && /due|deadline|expir|birthday|renew|event|next|appoint|start|when|trip|depart|return|schedul|plan|until|by\b/i.test(`${date.label} ${date.key}`);
  const nums = f.filter((x) => x.type === "number");
  const rest = f.filter((x) => x !== title && x.type !== "bool" && x.type !== "longtext");
  const meta = rest.map((x) => x.key).slice(0, 4);
  const label = (x: Field) => (x.unit ? `${x.label} (${x.unit})` : x.label);
  const own = (k: string) => f.some((x) => x.key === k);
  const blank = (x: Field) => (x.type === "number" ? x.min ?? 0 : x.type === "bool" ? false : x.type === "choice" ? [x.options?.[0] ?? ""] : "");
  const input = (x: Field) =>
    x.type === "choice" ? { id: `in_${x.key}`, component: "ChoicePicker", label: x.label, displayStyle: "chips", value: P(`/draft/${x.key}`), options: x.options!.map((o) => ({ label: o, value: o })) }
    : x.type === "bool" ? { id: `in_${x.key}`, component: "CheckBox", label: x.label, value: P(`/draft/${x.key}`) }
    : x.type === "date" ? { id: `in_${x.key}`, component: "DateTimeInput", label: x.label, enableDate: true, value: P(`/draft/${x.key}`) }
    : x.type === "number" && x.max !== undefined && x.max - (x.min ?? 0) <= 100 ? { id: `in_${x.key}`, component: "Slider", label: label(x), min: x.min ?? 0, max: x.max, steps: x.max - (x.min ?? 0), value: P(`/draft/${x.key}`) }
    : { id: `in_${x.key}`, component: "TextField", label: label(x), variant: x.type === "number" ? "number" : x.type === "longtext" ? "longText" : "shortText", value: P(`/draft/${x.key}`) };
  const example = (x: Field) => (x.type === "text" && typeof v.seed[0]?.[x.key] === "string" ? { placeholder: `e.g. ${v.seed[0][x.key]}` } : {});
  const inputs = f.map((x) => ({ ...input(x), ...example(x), ...(x === title ? { "@checks": [{ condition: C("required", { value: P(`/draft/${x.key}`) }), message: `${x.label} is required` }] } : {}) }));
  const photo = !own("photo"), place = !own("place");
  const descKeys = [...(date && !future ? [date.key] : []), ...(num ? [num.key] : [])];
  const stat = (id: string, label: string, value: J, caption?: string) => ({ id, component: "Stat", label, value, ...(caption ? { caption } : {}) });
  const statList = [
    stat("st_count", cap(v.items), P("/view/s/count")),
    ...(bool ? [stat("st_done", bool.label, C("formatString", { value: "${/view/s/done}/${/view/s/count}" }))] : []),
    ...(num && (kind === "counter" || kind === "log") ? [stat("st_total", `Total ${num.label}`, P("/view/s/total"), num.unit)] : []),
    ...(date && !future ? [stat("st_week", "This week", P("/view/s/week"), kind === "log" ? num?.unit : undefined)] : []),
    ...(future ? [stat("st_soon", "Next 7 days", P("/view/s/soon"))] : []),
    ...(num ? [stat("st_avg", `Avg ${num.label}`, P("/view/s/avg"), num.unit)] : []),
  ].slice(0, 3);
  const widgetStats = statList.map((x) => (x.id === "st_done" ? { label: bool!.label, value: "/view/s/done", of: "/view/s/count" } : { label: String(x.label), value: (x.value as { "@path": string })["@path"], ...(x.caption ? { unit: String(x.caption) } : {}) }));
  const rep = f.find((x) => x.key === "repeat" && x.type === "choice");
  const every = (o: string) => (/dai|^day/i.test(o) ? "day" : /week/i.test(o) ? "week" : /month/i.test(o) ? "month" : /year|annual/i.test(o) ? "year" : "");
  const everyExpr = rep ? rep.options!.slice().reverse().reduce<J>((else_, o) => (every(o) ? C("if", { condition: C("eq", { a: P("/ui/row/repeat"), b: o }), then: every(o), else: else_ }) : else_), "") : "";
  const FILLS_TITLE = ["title", "name", "text", "task", "summary", "item", "what"];
  return {
    folderOk: own("folder") || undefined, parentOk: own("parent") || undefined, altUnit: ALT[num?.unit ?? ""], vegaX: date?.key ?? choice?.key ?? title.key, vegaXType: date ? "temporal" : "nominal", captionKey: text2?.key ?? choice?.key ?? date?.key,
    repeat: rep?.key, everyExpr,
    nextItem: Object.fromEntries(f.map((x) => [x.key, x === bool ? false : date && x === date ? C("nextDate", { date: P(`/ui/row/${x.key}`), every: everyExpr }) : P(`/ui/row/${x.key}`)])),
    ocrInto: notes?.key ?? title.key, quickOk: FILLS_TITLE.includes(title.key) || undefined, quickHint: `e.g. ${typeof v.seed[0]?.[title.key] === "string" ? v.seed[0][title.key] : v.item} tomorrow`,
    widgetLines: widgetStats.map((w) => ({ ...w, ...("of" in w ? {} : {}) })), homeLines: statList.flatMap((x) => { const p = (x.value as { "@path"?: string })["@path"]; return p ? [{ label: String(x.label), value: p }] : []; }),
    stats: statList, statIds: statList.map((x) => x.id), widgetStats,
    app: v.name, id: v.id, items: v.items, item: v.item, Items: cap(v.items), Item: cap(v.item), kind, desc: v.desc,
    title: title.key, titleLabel: title.label, num: num?.key, numLabel: num?.label, numUnit: num?.unit ?? "", num2: nums[1]?.key, num2Label: nums[1]?.label,
    choice: choice?.key, choiceLabel: choice?.label, choiceOptions: choice ? [{ label: "All", value: "" }, ...choice.options!.map((o) => ({ label: o, value: o }))] : undefined, choiceValues: choice?.options,
    bool: bool?.key, boolLabel: bool?.label, date: date?.key, dateLabel: date?.label, end: end?.key, endLabel: end?.label, notes: notes?.key, notesLabel: notes?.label?.toLowerCase(),
    text2: text2?.key, future: future || undefined, back: date && !future ? true : undefined, counter: kind === "counter" && num ? true : undefined,
    log: kind === "log" && num ? true : undefined, today: C("today"),
    sortKey: date ? date.key : title.key, sortDesc: !!date && !future, meta, inputs, inputIds: f.map((x) => `in_${x.key}`),
    photoOk: photo || undefined, placeOk: place || undefined, hasNum: !!num || undefined,
    columnsData: choice?.options?.map((o) => ({ name: o, label: o, value: o })),
    gridMeta: rest.concat(bool ? [bool] : []).slice(0, 5).map((x) => ({ field: x.key, label: x.label, ...(x.type === "number" ? { editable: "number", total: "sum" } : x.type === "bool" ? { editable: "check" } : x.type === "text" ? { editable: true } : {}) })),
    blankItem: Object.fromEntries(f.map((x) => [x.key, x === title ? `New ${v.item}` : x.type === "choice" ? x.options?.[0] ?? "" : blank(x)])),
    draft: Object.fromEntries(f.map((x) => [x.key, blank(x)])),
    fromDraft: Object.fromEntries(f.map((x) => [x.key, x.type === "choice" ? C("first", { value: P(`/draft/${x.key}`) }) : P(`/draft/${x.key}`)])),
    shape: Object.fromEntries(f.map((x) => [x.key, x.type])),
    seed: v.seed.map((r, i) => ({ id: `s${i + 1}`, ...r })),
    fieldLabels: Object.fromEntries(f.map((x) => [x.key, x.label])),
    placeholder: typeof v.seed[0]?.[title.key] === "string" ? `e.g. ${v.seed[0][title.key]}` : `New ${v.item}`,
    searchPlaceholder: `Find ${v.items}…`, shareLabel: `Share ${v.items}`, editLabel: `Edit ${v.item}`, deleteLabel: `Delete ${v.item}`,
    people: C("pluck", { list: P("/view/list"), field: title.key }), tip: v.tip,
    sortOptions: [{ label: title.label, value: title.key }, ...f.filter((x) => ["date", "number"].includes(x.type) || x === choice).map((x) => ({ label: x.label, value: x.key }))],
    descExpr: descKeys.length ? C("or", { values: descKeys.map((k) => C("eq", { a: P("/view/sortBy"), b: k })) }) : false,
    rowCtx: { id: P("id"), ...Object.fromEntries(f.map((x) => [x.key, P(x.key)])) },
    rowItem: Object.fromEntries(f.map((x) => [x.key, P(`/$event/${x.key}`)])),
  };
}

const ALT: Record<string, string> = { kg: "lb", lb: "kg", g: "oz", oz: "g", km: "mi", mi: "km", m: "ft", ft: "m", l: "gal", L: "gal", gal: "l", ml: "oz", cm: "in", in: "cm" };
const VAR = /\{\{(\*?)([A-Za-z0-9_]+)\}\}/g, WHOLE = /^\{\{(\*?)([A-Za-z0-9_]+)\}\}$/;
const truthy = (x: J) => (Array.isArray(x) ? x.length > 0 : x !== undefined && x !== null && x !== false && x !== "");
/** Fill a part with a variant's values: "{{x}}" alone is the value itself, inside text it is its text, `{$if: "x", then, else}` picks, and "{{*x}}" in an array splices. */
export function fill(node: J, vars: Record<string, J>): J {
  if (typeof node === "string") {
    const w = WHOLE.exec(node);
    if (w) return vars[w[2]];
    return node.replace(VAR, (_, __, k) => String(vars[k] ?? ""));
  }
  if (Array.isArray(node)) return node.flatMap((x) => {
    if (typeof x === "string") { const w = WHOLE.exec(x); if (w?.[1]) return (vars[w[2]] as J[]) ?? []; }
    if (x && typeof x === "object" && "$if" in x) { const on = truthy(vars[x.$if]) ? x.then : x.else; return on === undefined ? [] : Array.isArray(on) ? fill(on, vars) : [fill(on, vars)]; }
    const r = fill(x, vars);
    return r === undefined ? [] : [r];
  });
  if (node && typeof node === "object") {
    if ("$if" in node) return truthy(vars[node.$if]) ? fill(node.then, vars) : node.else === undefined ? undefined : fill(node.else, vars);
    const out: Record<string, J> = {};
    for (const [k, v] of Object.entries(node)) {
      const key = k.includes("{{") ? k.replace(VAR, (_, __, n) => String(vars[n] ?? "")) : k; // a key named by a field the app lacks is left out
      if (key === "" || key === "undefined") continue;
      const r = fill(v, vars);
      if (r !== undefined) out[key] = r;
    }
    return out;
  }
  return node;
}

/** The parts of a family that fit one variant (every `needs` variable present, not omitted), in the family's order. */
export const applied = (t: Template, v: Variant, vars = derive(v)): string[] =>
  t.parts.filter((p) => !v.omit?.includes(p) && (!t.optIn?.includes(p) || v.with?.includes(p)) && !Object.keys(loadPart(p).lists ?? {}).includes(v.items) && (loadPart(p).needs ?? []).every((n) => truthy(vars[n])));

export function compose(v: Variant): UtopiaPackage {
  const t = loadTemplate(v.family), vars = derive(v), ids = applied(t, v, vars);
  // what parts add to the item itself (a photo, a place): the shape, the blank draft, what a save and a copy carry
  const ext = ids.map((id) => loadPart(id).extend ?? {});
  for (const e of ext) {
    Object.assign(vars.shape, e.shape); Object.assign(vars.draft, e.draft);
    for (const k of [...Object.keys(e.shape ?? {}), ...(e.carry ?? [])]) { vars.fromDraft[k] = P(`/draft/${k}`); vars.rowItem[k] = P(`/$event/${k}`); vars.rowCtx[k] = P(k); vars.blankItem[k] = ""; vars.nextItem[k] = P(`/ui/row/${k}`); }
  }
  for (const id of ids) vars[`has_${id}`] = true;
  for (const [k, x] of Object.entries(t.vars ?? {})) vars[k] = fill(x, vars);
  if (vars.lookup) { vars.lookupHost = vars.lookup.host; vars.lookupUrl = vars.lookup.url; vars.lookupName = vars.lookup.name; vars.lookupNote = vars.lookup.note; vars.notesOk = !!vars.notes; vars.notesTarget = vars.notes; }
  const parts = ids.map((id) => fill(loadPart(id), vars) as Part);
  const merge = <T,>(pick: (p: Part) => Record<string, T> | undefined) => Object.assign({}, ...parts.map(pick));
  const cat = <T,>(pick: (p: Part) => T[] | undefined) => parts.flatMap((p) => pick(p) ?? []);
  // a part may restate a component by id to add to it (a List gets `drag`): later parts are laid over earlier ones
  const byId = new Map<string, J>();
  for (const c of cat((p) => p.components)) byId.set(c.id, { ...byId.get(c.id), ...c });
  const list = byId.get("list");
  if (list?.actions) list.actions = [...list.actions.slice(0, -1), ...cat((p) => p.rowActions), list.actions.at(-1)];
  const comps = (_: "home") => [...byId.values()];
  const tops = parts.flatMap((p) => p.top ?? []).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  // what a person reaches for now sits above the views; the utilities (share, import, print, ask) wait in the last view, "More"
  const moreIds = tops.filter((x) => (x.order ?? 50) >= 60).map((x) => x.id), top = tops.filter((x) => (x.order ?? 50) < 60).map((x) => x.id);
  if (moreIds.length) byId.set("t_more", { id: "t_more", component: "Column", children: moreIds });
  const tabs = [...parts.flatMap((p) => p.tabs ?? []), ...(moreIds.length ? [{ title: "More", child: "t_more", order: 99 }] : [])].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  const menu = parts.flatMap((p) => p.menu ?? []);
  const home = [
    { id: "root", component: "Column", children: ["head", ...top, ...(tabs.length > 1 ? ["tabs"] : tabs.map((x) => x.child))] },
    ...(tabs.length > 1 ? [{ id: "tabs", component: "Tabs", tabs: tabs.map((x) => ({ title: x.title, child: x.child })) }] : []),
    ...comps("home"),
  ];
  const formFields = parts.flatMap((p) => p.form?.fields ?? []), editFields = parts.flatMap((p) => p.form?.edit ?? []), formComps = parts.flatMap((p) => p.form?.components ?? []);
  const form = (edit: boolean) => [
    { id: "root", component: "Column", children: ["title", ...vars.inputIds.flatMap((id: string) => [id, ...(id === `in_${vars.title}` ? formFields.filter((x) => x.startsWith("f_title")) : []), ...(id === `in_${vars.notes}` ? formFields.filter((x) => x.startsWith("f_notes")) : [])]), ...formFields.filter((x) => !x.startsWith("f_title") && !x.startsWith("f_notes")), ...(edit ? editFields : []), "save", ...(edit ? ["del"] : []), "cancel"] },
    { id: "title", component: "Text", text: `## ${edit ? "Edit" : "New"} ${v.item}` },
    ...[...[...vars.inputs, ...formComps].reduce((m, c) => m.set(c.id, { ...m.get(c.id), ...c }), new Map<string, J>()).values()],
    { id: "save", component: "Button", child: "save_t", variant: "primary", action: { event: { name: "save" } } }, { id: "save_t", component: "Text", text: "Save" },
    ...(edit ? [{ id: "del", component: "Button", child: "del_t", action: { event: { name: "remove" } } }, { id: "del_t", component: "Text", text: `Delete ${v.item}` }] : []),
    { id: "cancel", component: "Button", child: "cancel_t", variant: "borderless", action: { event: { name: "cancel" } } }, { id: "cancel_t", text: "Cancel", component: "Text" },
  ];
  const hooks = (name: string) => cat((p) => p.hooks?.[name]);
  const actions: Record<string, J> = merge((p) => p.actions);
  for (const name of ["after_save", "after_toggle"]) {
    const h = hooks(name);
    if (h.length) actions[name] = h;
    else for (const a of Object.values(actions)) if (Array.isArray(a)) pruneCall(a, name);
  }
  const widget = cat((p) => p.widget);
  const accepts = Object.assign({}, ...parts.map((p) => p.accepts));
  const contributes = parts.reduce((o, p) => (p.contributes ? { ...o, ...p.contributes } : o), {} as J);
  const draft = { ...vars.draft, ...merge((p) => p.draft) }, ui = { q: "", editing: "", ...merge((p) => p.ui) };
  const data = merge((p) => p.data);
  const pkg = {
    name: v.name, description: v.desc,
    utopia: {
      v: 1, id: v.id, icon: v.icon, color: v.color, ...(v.category ? { category: v.category } : {}), permissions: [...new Set(cat((p) => p.perms))],
      ...(cat((p) => p.hosts).length ? { hosts: [...new Set(cat((p) => p.hosts))] } : {}),
      computed: merge((p) => p.computed), actions, lists: { [v.items]: vars.shape, ...merge((p) => p.lists) },
      ...(widget.length ? { widget: widget.slice(0, 3) } : {}), ...(Object.keys(contributes).length ? { contributes } : {}),
      ...(/^[A-Za-z0-9_]+$/.test(v.items) ? { shares: [v.items] } : {}), ...(Object.keys(accepts).length ? { accepts } : {}),
      ...(Object.keys(merge((p) => p.keys)).length ? { keys: merge((p) => p.keys) } : {}),
      ...(parts.some((p) => p.settings) ? { settings: cat((p) => p.settings) } : {}),
      ...(parts.some((p) => p.schedule) ? { schedule: cat((p) => p.schedule) } : {}),
    },
    messages: [
      { version: "1.0", createSurface: { surfaceId: "home", catalogId: CAT, dataModel: { [v.items]: vars.seed, ...data, draft, ui, view: {} }, components: home } },
      { version: "1.0", createSurface: { surfaceId: "add", catalogId: CAT, components: form(false) } },
      { version: "1.0", createSurface: { surfaceId: "edit", catalogId: CAT, components: form(true) } },
    ],
  };
  void menu;
  const need = neededPerms(pkg as unknown as UtopiaPackage);
  (pkg.utopia as J).permissions = (pkg.utopia.permissions as string[]).filter((x) => need.has(x));
  return pkg as unknown as UtopiaPackage;
}

/** A step list calls a hook no part defines: take the call out. */
function pruneCall(steps: J[], name: string) {
  for (let i = steps.length - 1; i >= 0; i--) {
    const x = steps[i];
    if (x?.call === name) steps.splice(i, 1);
    else if (x && typeof x === "object") for (const k of ["then", "else", "do"]) if (Array.isArray(x[k])) pruneCall(x[k], name);
  }
}
export const hashOf = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);

export type Matrix = { family: string; label: string; features: { n: number; area: string; name: string; status: "have" | "config" | "gap"; uses?: string[]; gap?: string }[] };
export const matrix = (family: string): Matrix => JSON.parse(readFileSync(`catalog/families/${family}.features.json`, "utf8"));
/** What the shell gives any app that declares a list: its import and export, history, conflicts, workflows' triggers on saved items, search. Counted for every app. */
const SHELL = new Set(["trigger:added", "trigger:changed", "trigger:removed", "trigger:connector", "doc:docs/guide/workflows.md", "doc:docs/guide/conflicts.md", "doc:docs/guide/importers.md", "doc:docs/guide/search.md", "op:import.csv", "op:library.export", "op:library.qr", "op:library.share", "op:history.restore", "op:conflicts.review", "op:removed.restore", "op:lock.lockTo", "doc:docs/guide/privacy.md"]);
export const provided = (parts: string[]) => new Set([...SHELL, ...parts.flatMap((p) => loadPart(p).provides ?? [])]);
export const covered = (m: Matrix, have: Set<string>) => m.features.filter((f) => f.status !== "gap" && (f.uses ?? []).every((u) => have.has(u)));


export const MARK = "x-utopia-generated";
/** The spec 2 file for a variant, with the marker that says a script made it. */
export function build(v: Variant): { file: string; text: string } {
  const pkg = compose(v) as unknown as UtopiaPackage;
  const problems = [...check(pkg, false, true), ...lint(pkg)];
  if (problems.length) throw new Error(`${v.id}: ${problems.slice(0, 3).join("; ")}`);
  const body = v1to2(pkg as never) as { utopia: Record<string, unknown> };
  const stamped = { $schema: schemaUrl(), ...body, utopia: { ...body.utopia, [MARK]: { family: v.family, variant: hashOf([v, readFileSync(`catalog/families/${v.family}.template.json`, "utf8"), applied(loadTemplate(v.family), v).map((p) => readFileSync(`catalog/parts/${p}.json`, "utf8"))]) } } };
  return { file: `apps/${v.id}.utopia.json`, text: JSON.stringify(stamped) };
}

