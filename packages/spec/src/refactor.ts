// App-file tools over plain JSON: a canonical order (stable generator output), rename refactors (action, component id, field) and the
// static dataflow graph ("where does this number come from"). Pure; packages/tools/bin/utopia-check.mts is the CLI, packages/lsp the editor.
import { KEYS } from "./format";
import { isObj } from "@utopia/util/obj";
import { clone } from "@utopia/util/json";

type J = Record<string, unknown>;

/** Same app, keys in one order: name, description, messages, utopia; utopia's known keys in format order, then extensions A–Z; a component starts id, component. Data is untouched. */
export function canonical<T>(app: T): T {
  const a = clone(app) as unknown as J, top = ["name", "description", "messages", "utopia"];
  const sortComp = (c: unknown): unknown => (isObj(c) ? Object.fromEntries(["id", "component", ...Object.keys(c).filter((k) => k !== "id" && k !== "component").sort()].filter((k) => k in c).map((k) => [k, c[k]])) : c);
  if (Array.isArray(a.messages)) a.messages = a.messages.map((m) => (isObj(m) && isObj(m.createSurface) && Array.isArray(m.createSurface.components) ? { ...m, createSurface: { ...m.createSurface, components: m.createSurface.components.map(sortComp) } } : m));
  if (isObj(a.utopia)) { const u = a.utopia, known = KEYS.utopia; a.utopia = Object.fromEntries([...known.filter((k) => k in u), ...Object.keys(u).filter((k) => !known.includes(k)).sort()].map((k) => [k, u[k]])); }
  return Object.fromEntries([...top.filter((k) => k in a), ...Object.keys(a).filter((k) => !top.includes(k)).sort()].map((k) => [k, a[k]])) as T;
}

export type Rename = { kind: "action" | "component" | "field"; from: string; to: string; list?: string };
const NAME = /^[A-Za-z_][\w-]*$/;

/** Parse "action:old=new", "component:old=new" or "field:list.old=new". */
export function parseRename(s: string): Rename {
  const m = /^(action|component|field):([^=]+)=(.+)$/.exec(s);
  if (!m) throw new Error('rename like "action:old=new", "component:old=new" or "field:list.old=new"');
  const [, kind, from, to] = m;
  if (kind === "field") { const [list, ...f] = from.split("."); if (!list || !f.length) throw new Error('a field is named "list.field"'); return { kind, list, from: f.join("."), to }; }
  return { kind: kind as Rename["kind"], from, to };
}

/** One renaming under way: the copy being changed, and how many places so far. */
type Work = { r: Rename; a: J; u: J; surfaces: J[]; comps: J[]; hit: <V>(v: V) => V };
const walk = (v: unknown, f: (o: J) => void): void => { if (Array.isArray(v)) v.forEach((x) => walk(x, f)); else if (isObj(v)) { f(v); Object.values(v).forEach((x) => walk(x, f)); } };

function renameAction({ r, a, u, hit }: Work): void {
  const acts = isObj(u.actions) ? u.actions : {};
  if (!(r.from in acts)) throw new Error(`no action "${r.from}"`);
  if (r.to in acts) throw new Error(`"${r.to}" is already an action`);
  u.actions = Object.fromEntries(Object.entries(acts).map(([k, v]) => [k === r.from ? hit(r.to) : k, v]));
  walk(a, (o) => {
    if (isObj(o.event) && o.event.name === r.from) o.event.name = hit(r.to);
    if (o.call === r.from) o.call = hit(r.to);
    if (o.run === r.from && "every" in o) o.run = hit(r.to);
  });
  walk(u.settings, (o) => { if (o.run === r.from) o.run = hit(r.to); });
  walk([u.keys, u.widget, u.widgets, u.contributes], (o) => {
    if (o.action === r.from && (o.app === undefined || o.app === u.id)) o.action = hit(r.to); // a widget's button may run another app's
    if (Array.isArray(o.actions)) o.actions = o.actions.map((x) => (x === r.from ? hit(r.to) : x));
  });
  if (isObj(u.keys)) for (const [k, v] of Object.entries(u.keys)) if (v === r.from) u.keys[k] = hit(r.to);
}

/** Every place one component can point at another. */
function repoint({ r, hit }: Work, c: J): void {
  if (c.id === r.from) c.id = hit(r.to);
  for (const k of ["child", "trigger", "content"]) if (c[k] === r.from) c[k] = hit(r.to);
  if (Array.isArray(c.children)) c.children = c.children.map((x) => (x === r.from ? hit(r.to) : x));
  if (isObj(c.children) && c.children.componentId === r.from) c.children.componentId = hit(r.to);
  if (isObj(c.item) && c.item.view === r.from) c.item.view = hit(r.to); // a collection's item view (ADR 0040)
  if (Array.isArray(c.tabs)) c.tabs.forEach((t) => isObj(t) && t.child === r.from && (t.child = hit(r.to)));
}
function renameComponent(w: Work): void {
  const { r, surfaces, comps } = w;
  if (!comps.some((c) => c.id === r.from)) throw new Error(`no component "${r.from}"`);
  for (const s of surfaces) {
    const own = (Array.isArray(s.components) ? s.components : []).filter(isObj) as J[], ids = new Set(own.map((c) => c.id));
    if (!ids.has(r.from)) continue;
    if (ids.has(r.to)) throw new Error(`"${r.to}" is already a component`);
    for (const c of own) repoint(w, c);
  }
}

/** The key itself, in an object that has it, keeping the order. */
function renameKey({ r, hit }: Work, o: J): void {
  if (!(r.from in o)) return;
  const e = Object.entries(o);
  for (const k of Object.keys(o)) delete o[k];
  e.forEach(([k, v]) => { o[k === r.from ? r.to : k] = v; });
  hit(r.to);
}
function renameInModel(w: Work, model: J): void {
  const { r, hit } = w;
  const names = (xs: unknown) => Array.isArray(xs) && xs.forEach((x, i) => x === r.from && ((xs[i] = hit(r.to)), 0));
  names(model.required);
  for (const k of ["unique", "checks"]) (Array.isArray(model[k]) ? model[k] as unknown[] : []).forEach((x) => isObj(x) && names(x.fields));
  if (isObj(model.relations)) renameKey(w, model.relations);
  if (isObj(model.states) && model.states.field === r.from) model.states.field = hit(r.to);
  walk(model.checks, (o) => typeof o["@path"] === "string" && (o["@path"] = (o["@path"] as string).replace(new RegExp(`^/\\$row/${r.from}(?=/|$)`), () => hit(`/$row/${r.to}`))));
}

/** The lists one computed value is built from, through the views already worked out. */
function sources(e: unknown, lists: Set<string>, views: Map<string, Set<string>>): Set<string> {
  const own = new Set<string>();
  for (const m of JSON.stringify(e).matchAll(/(?:"@path":"|\$\{)\/([^"}/]+)([^"}]*)/g)) {
    const t = `/${m[1]}${m[2]}`;
    if (lists.has(m[1])) own.add(m[1]);
    for (const [q, l] of views) if (t === q || t.startsWith(`${q}/`)) l.forEach((x) => own.add(x));
  }
  return own;
}
/** A computed view built from this list alone (a filter, a sort, a slice of it, and views of those) has this list's rows. */
function viewsOf(u: J, list: string): string[] {
  const lists = new Set(Object.keys(isObj(u.lists) ? u.lists : {})), views = new Map<string, Set<string>>(), computed = Object.entries(isObj(u.computed) ? u.computed : {});
  for (let grew = true; grew;) {
    grew = false;
    for (const [p, e] of computed) {
      const own = sources(e, lists, views);
      if (own.size !== (views.get(p)?.size ?? 0)) { views.set(p, own); grew = true; }
    }
  }
  return [...views].filter(([, l]) => l.size === 1 && l.has(list)).map(([p]) => p);
}

/** A relative path or `${field}` text in a row's template. */
function renameRead({ r, hit }: Work, o: J): void {
  const rel = new RegExp(`^${r.from}(?=/|$)`);
  if (typeof o["@path"] === "string" && rel.test(o["@path"] as string)) o["@path"] = hit((o["@path"] as string).replace(rel, r.to));
}
function renameReadAndText(w: Work, o: J): void {
  renameRead(w, o);
  const tpl = new RegExp(`\\$\\{${w.r.from}(?=[/}])`, "g");
  for (const [k, v] of Object.entries(o)) if (typeof v === "string" && tpl.test(v)) o[k] = w.hit(v.replace(tpl, `\${${w.r.to}`));
}
/** A collection's field name, on its own or as {field}. */
function renameName({ r, hit }: Work, f: unknown): unknown {
  if (f === r.from) return hit(r.to);
  return isObj(f) && f.field === r.from ? { ...f, field: hit(r.to) } : f;
}
/** The row template of one list reads this list's fields by relative path. */
function renameInList(w: Work, l: J): void {
  const { r, hit, comps } = w, seen = new Set<unknown>();
  const sub = (id: unknown) => {
    const c = comps.find((x) => x.id === id);
    if (!c || seen.has(id)) return;
    seen.add(id);
    walk(c, (o) => renameReadAndText(w, o));
    [c.child, ...(Array.isArray(c.children) ? c.children : [])].forEach(sub);
  };
  sub((l.children as J).componentId);
  if (!isObj(l.item)) return;
  // a collection (ADR 0040): its item view, its field names, and its actions read the item by relative path the same way
  sub(l.item.view);
  for (const [k, v] of Object.entries(l.item)) if (k !== "view") l.item[k] = Array.isArray(v) ? v.map((f) => renameName(w, f)) : v === r.from ? hit(r.to) : v;
  walk([l.primary, l.actions, l.bulk], (o) => renameRead(w, o));
}

function renameField(w: Work): void {
  const { r, u, surfaces, comps } = w;
  const list = r.list!, shape = isObj(u.lists) && isObj(u.lists[list]) ? u.lists[list] as J : undefined;
  if (!shape || !(r.from in shape)) throw new Error(`list "${list}" has no declared field "${r.from}" (declare it in utopia.lists first)`);
  if (r.to in shape) throw new Error(`"${r.to}" is already a field of ${list}`);
  renameKey(w, shape);
  if (isObj(u.model) && isObj(u.model[list])) renameInModel(w, u.model[list] as J);
  for (const s of surfaces) if (isObj(s.dataModel) && Array.isArray(s.dataModel[list])) s.dataModel[list].forEach((it) => isObj(it) && renameKey(w, it));
  walk(u.actions, (o) => { for (const [op, extra] of [["add", "item"], ["patch", "with"]] as const) if (o[op] === `/${list}` && isObj(o[extra])) renameKey(w, o[extra] as J); });
  const mine = viewsOf(u, list), feeds = (path: unknown) => path === `/${list}` || (typeof path === "string" && mine.some((p) => path === p || path.startsWith(`${p}/`)));
  for (const l of comps.filter((c) => c.component === "List" && isObj(c.children) && feeds(c.children.path))) renameInList(w, l);
}

const RENAMERS = { action: renameAction, component: renameComponent, field: renameField };
/** The app with one thing renamed everywhere it is mentioned, and how many places changed. Throws if it isn't there or the new name is taken. */
export function rename(app: unknown, r: Rename): { app: unknown; changes: number } {
  if (!NAME.test(r.to)) throw new Error(`"${r.to}" isn't a plain name`);
  const a = clone(app) as J, u = isObj(a.utopia) ? a.utopia : {};
  let n = 0;
  const surfaces = (Array.isArray(a.messages) ? a.messages : []).flatMap((m) => (isObj(m) && isObj(m.createSurface) ? [m.createSurface as J] : []));
  const comps = surfaces.flatMap((s) => (Array.isArray(s.components) ? s.components.filter(isObj) as J[] : []));
  RENAMERS[r.kind]({ r, a, u, surfaces, comps, hit: <V,>(v: V): V => (n++, v) });
  return { app: a, changes: n };
}

/** `from → to` edges of the app's dataflow: component → data (reads), component → action (event), action → data (writes), action → action (call), computed → data (reads), data → computed. */
export function graph(app: unknown): { from: string; to: string; how: string }[] {
  const a = app as J, u = isObj(a.utopia) ? a.utopia : {}, out: { from: string; to: string; how: string }[] = [];
  const paths = (v: unknown): string[] => { const s = new Set<string>(); walkStrings(v, (x) => { for (const m of x.matchAll(/\$\{(\/[^}]+)\}/g)) s.add(m[1]); }); walk(v, (o) => typeof o["@path"] === "string" && s.add(o["@path"] as string)); return [...s].filter((p) => p.startsWith("/")); };
  const walk = (v: unknown, f: (o: J) => void): void => { if (Array.isArray(v)) v.forEach((x) => walk(x, f)); else if (isObj(v)) { f(v); Object.values(v).forEach((x) => walk(x, f)); } };
  const walkStrings = (v: unknown, f: (s: string) => void): void => { if (typeof v === "string") f(v); else if (Array.isArray(v)) v.forEach((x) => walkStrings(x, f)); else if (isObj(v)) Object.values(v).forEach((x) => walkStrings(x, f)); };
  const add = (from: string, to: string, how: string) => out.some((e) => e.from === from && e.to === to && e.how === how) || out.push({ from, to, how });
  const comps = (Array.isArray(a.messages) ? a.messages : []).flatMap((m): J[] => { const cs = isObj(m) && isObj(m.createSurface) ? m.createSurface : undefined; return cs && Array.isArray(cs.components) ? cs.components.filter(isObj).map((c) => ({ ...c, s: cs.surfaceId })) : []; });
  for (const c of comps) {
    const id = `component ${String(c.s)}/${String(c.id)}`, { s: _s, action, ...rest } = c;
    paths(rest).forEach((p) => add(id, `data ${p}`, "reads"));
    if (isObj(action) && isObj(action.event) && typeof action.event.name === "string") add(id, `action ${action.event.name}`, "event");
    if (isObj(c.children) && typeof c.children.path === "string") add(id, `data ${c.children.path}`, "reads");
  }
  for (const [name, ops] of Object.entries(isObj(u.actions) ? u.actions : {})) {
    walk(ops, (o) => {
      for (const k of ["set", "add", "remove", "patch", "toggle", "inc", "move", "reset"]) if (typeof o[k] === "string") add(`action ${name}`, `data ${o[k] as string}`, "writes");
      if (typeof o.call === "string") add(`action ${name}`, `action ${o.call}`, "call");
      if (isObj(o.into) || typeof o.into === "string") { const t = typeof o.into === "string" ? o.into : undefined; if (t) add(`action ${name}`, `data ${t}`, "writes"); }
    });
    paths(ops).forEach((p) => add(`action ${name}`, `data ${p}`, "reads"));
  }
  for (const [path, expr] of Object.entries(isObj(u.computed) ? u.computed : {})) { add(`computed ${path}`, `data ${path}`, "writes"); paths(expr).forEach((p) => add(`computed ${path}`, `data ${p}`, "reads")); }
  return out;
}

/** What produces a data path: its starting value, the actions that write it, the computed value that sets it, and (one level down) what those read. */
export function whereFrom(app: unknown, path: string, edges = graph(app), depth = 3, seen = new Set<string>()): string[] {
  const lines: string[] = [], target = `data ${path}`, under = (p: string) => p === path || p.startsWith(`${path}/`) || path.startsWith(`${p}/`);
  if (seen.has(path) || depth < 0) return lines;
  seen.add(path);
  for (const e of edges.filter((x) => x.how === "writes" && x.to.startsWith("data ") && under(x.to.slice(5)))) {
    lines.push(`${"  ".repeat(3 - depth)}${path} ← ${e.from}`);
    if (e.from.startsWith("computed ")) edges.filter((x) => x.from === e.from && x.how === "reads").forEach((r) => lines.push(...whereFrom(app, r.to.slice(5), edges, depth - 1, seen)));
  }
  const top = path.split("/")[1], start = (Array.isArray((app as J).messages) ? (app as J).messages as unknown[] : []).some((m) => isObj(m) && isObj(m.createSurface) && isObj(m.createSurface.dataModel) && top in m.createSurface.dataModel);
  if (start && !target.includes("$")) lines.push(`${"  ".repeat(3 - depth)}${path} ← starting data`);
  return lines;
}
