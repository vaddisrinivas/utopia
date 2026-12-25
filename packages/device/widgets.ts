// Widgets (ADR 0060): an app's own (`utopia.widgets`, else one derived from its glance lines or Stat tiles), custom ones the person built or the
// assistant wrote (a user document, never lost), the read grants a cross-app widget needs, and the isolated package a `Widget` draws.
import { isShut, unlocked } from "@utopia/runtime/shut";
import { check, parsePackage, CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";
import { schemaUrl } from "@utopia/util/brand";
import { AppRuntime } from "@utopia/runtime/runtime";
import { WIDGET_SIZES, type WidgetDef, type WidgetSize, type WidgetSource } from "@utopia/spec/src/format";
import { getAt, parsePointer, setAt, type JsonObject } from "@utopia/a2ui";
import { library } from "./device";
import { isOurs } from "@utopia/util/libraryPort";
import { widget as lines } from "./home";
import { prepare, withoutDemo } from "@utopia/runtime/demoData";
import { ls } from "@utopia/util/store";
import { log } from "@utopia/net/log";
import { w } from "@utopia/util/say";

export type { WidgetDef, WidgetSize, WidgetSource };
/** Components a widget may use: display only, no embedding of pages, no scripts. */
export const WIDGET_COMPONENTS = new Set(["Column", "Row", "List", "Text", "Stat", "Progress", "Ring", "Plot", "Chart", "Glyph", "Badge", "Heatmap", "Countdown", "Avatar", "Divider", "Section", "Button", "Image", "Icon", "Svg"]);
const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(ls().getItem(k) ?? "null") as T) ?? d; } catch { return d; } };
const put = (k: string, v: unknown) => ls().setItem(k, JSON.stringify(v));
const SIZES = new Set<string>(WIDGET_SIZES);
const ID = /^[a-z0-9][a-z0-9-]*$/;

// --- grants: the person's read permission per (widget, app); none until given; revocable ---
const GRANTS = "utopia:widget-grants";
export const grants = {
  all: (): Record<string, string[]> => read(GRANTS, {}),
  has: (widget: string, app: string) => (grants.all()[widget] ?? []).includes(app),
  set(widget: string, app: string, on: boolean) {
    const all = grants.all(), rest = (all[widget] ?? []).filter((a) => a !== app), next = on ? [...rest, app] : rest;
    if (next.length) all[widget] = next; else delete all[widget];
    put(GRANTS, all);
  },
  /** Plain words for what a widget would read: "Reads Money: /balance, /bills". */
  says: (w: WidgetDef, name: (app: string) => string = (a) => a) => (w.sources ?? []).map((s) => `Reads ${name(s.app)}: ${s.paths.join(", ")}`),
};

// --- checking: one gate for custom, catalog and assistant widgets ---
type Checked = { ok: true; widget: WidgetDef } | { ok: false; text: string };
const SCRIPT = /<script|javascript:|\bon[a-z]+\s*=|"native"\s*:|"script"\s*:/i;
/** The widget's surface as an app file, so the one `check` (utopia-check) judges it. */
const shape = (w: WidgetDef, fill: unknown = 0): JsonObject => (w.sources ?? []).reduce((d, s) => s.paths.reduce((x, p) => setAt(x, [s.app, ...(parsePointer(p) ?? [])], fill), d), {} as JsonObject);
/** Placeholders for the actions a widget names: the check wants each button's event to exist; a tap never runs them (the Widget sends it to the real app). */
const stub = (w: WidgetDef) => Object.fromEntries((w.actions ?? []).map((a) => [a, [{ op: "toast", message: a }]]));
const asFile = (w: WidgetDef, id = `widget-${w.id}`, probe = false, model?: JsonObject) => ({ $schema: schemaUrl(), spec: "2", name: w.title, description: `Widget: ${w.title}`, utopia: { id, ...(w.actions?.length && { actions: stub(w) }) }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: CATALOG_ID, dataModel: model ?? (probe ? shape(w) : {}), components: w.components } }] });
/** `granted`: the cross-app sources (other than `own`) this widget may read. Text is plain words for a person, never a stack trace. */
export function checkWidget(input: unknown, o: { own?: string; granted?: (app: string) => boolean } = {}): Checked {
  let v = input;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return { ok: false, text: "That wasn't a widget: it isn't valid JSON." }; } }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, text: "That wasn't a widget: expected one object." };
  const w = v as Partial<WidgetDef>;
  if (typeof w.id !== "string" || !ID.test(w.id)) return { ok: false, text: "The widget needs an id of lowercase letters, numbers and dashes." };
  if (typeof w.title !== "string" || !w.title.trim()) return { ok: false, text: "The widget needs a title." };
  if (!Array.isArray(w.sizes) || !w.sizes.length || !w.sizes.every((s) => SIZES.has(s))) return { ok: false, text: "The widget needs sizes from s, m, l and xl." };
  if (!Array.isArray(w.components) || !w.components.length || !w.components.some((c) => c?.id === "root")) return { ok: false, text: "The widget needs components, one with the id root." };
  if (SCRIPT.test(JSON.stringify(w.components))) return { ok: false, text: "Widgets can't run code or call the device: only show data." };
  const bad = w.components.find((c) => !c || typeof c.component !== "string" || !WIDGET_COMPONENTS.has(c.component));
  if (bad) return { ok: false, text: `Widgets can't use “${String((bad as { component?: unknown })?.component)}”: only display parts.` };
  for (const s of w.sources ?? []) {
    if (!s || typeof s.app !== "string" || !Array.isArray(s.paths) || !s.paths.every((p) => typeof p === "string" && parsePointer(p)?.length)) return { ok: false, text: "A source needs an app and paths such as /balance." };
    if (s.app !== o.own && !o.granted?.(s.app)) return { ok: false, text: `This widget reads ${s.app}, which you haven't allowed: allow it first.` };
  }
  const extra = checkExtras(w as WidgetDef, o);
  if (extra) return { ok: false, text: extra };
  const problems = check(asFile(w as WidgetDef, undefined, true));
  return problems.length ? { ok: false, text: `The widget isn't valid: ${problems[0]}.` } : { ok: true, widget: w as WidgetDef };
}

/** The optional WID1 fields: buttons (their app must be the widget's own or one of its sources), look tokens, the AI cap. A problem in plain words, or nothing. */
function checkExtras(w: WidgetDef, o: { own?: string }): string | undefined {
  const apps = new Set([...(o.own ? [o.own] : []), ...(w.sources ?? []).map((s) => s.app)]);
  for (const b of w.buttons ?? []) {
    if (!b || typeof b.label !== "string" || !b.label.trim() || typeof b.action !== "string" || !b.action || typeof b.app !== "string") return "A button needs a label, an app and an action.";
    if (o.own === undefined && !(w.sources ?? []).length) continue; // a widget with no sources is its own app's; the app is checked when the widget is placed
    if (!apps.has(b.app)) return `The button “${b.label}” runs ${b.app}, which this widget doesn't read: add it as a source.`;
  }
  const l = w.look;
  if (l && ((l.radius !== undefined && !(l.radius >= 0 && l.radius <= 40)) || (l.pad !== undefined && !(l.pad >= 0 && l.pad <= 32)) || (l.tint !== undefined && l.tint !== "wallpaper" && l.tint !== "none") || (l.accent !== undefined && !/^#[0-9a-f]{6}$/i.test(l.accent)))) return "The look is out of range: radius 0-40, pad 0-32, accent like #1a73e8, tint wallpaper or none.";
  if (w.ai && !(Number.isInteger(w.ai.perDay) && w.ai.perDay >= 1 && w.ai.perDay <= 100)) return "The AI cap is a whole number of calls a day, 1 to 100.";
}

// --- share: a widget is JSON; data and grants never travel, so the importer is asked about every app again ---
const SHARE = "utopia-widget";
/** The widget as a file or link payload. */
export const shareOut = (w: WidgetDef): string => JSON.stringify({ kind: SHARE, v: 1, widget: w }, null, 1);
/** A shared widget, checked; `needs` lists the apps the person must allow before it shows anything. */
export function shareIn(text: string): { ok: true; widget: WidgetDef; needs: string[] } | { ok: false; text: string } {
  let v: { kind?: string; widget?: unknown };
  try { v = JSON.parse(text); } catch { return { ok: false, text: "That wasn't a widget: it isn't valid JSON." }; }
  if (v?.kind !== SHARE) return { ok: false, text: "That isn't a shared widget." };
  const c = checkWidget(v.widget, { granted: () => true });
  return c.ok ? { ok: true, widget: c.widget, needs: [...new Set((c.widget.sources ?? []).map((s) => s.app))] } : c;
}

/** The size the preview shows: the one picked, else large, else the biggest it has. */
export const pickSize = (w: WidgetDef | null, s: string): WidgetSize => (w?.sizes.includes(s as WidgetSize) ? (s as WidgetSize) : w?.sizes.includes("l") ? "l" : w?.sizes.at(-1) ?? "m");

// --- an app's widgets ---
/** A number as the app means it: money in the person's currency (`unit: "currency"`), else with its unit; with `of`, a progress ring beside it. */
const valueOf = (ptr: string, unit?: string) =>
  unit === "currency" ? { "@call": "formatCurrency", args: { value: { "@path": ptr }, currency: { "@path": "/settings/currency" } } }
  : unit ? { "@call": "formatString", args: { value: `\${${ptr}} ${unit}` } } : { "@path": ptr };
const stat = (id: string, label: string, ptr: string, from?: WidgetSize, unit?: string, of?: string) => of
  ? [{ id, component: "Row", children: [`${id}v`, `${id}r`], justify: "spaceBetween", align: "stretch", ...(from && { from }) },
     { id: `${id}v`, component: "Stat", label, value: valueOf(ptr, unit) },
     { id: `${id}r`, component: "Ring", value: { "@call": "percent", args: { value: { "@path": ptr }, total: { "@path": of } } }, max: 100, size: 48 }]
  : [{ id, component: "Stat", label, value: valueOf(ptr, unit), ...(from && { from }) }];
/** Every app has at least one widget: its own, else one from its glance lines (the numbers it already shows on the phone and watch), else its name. */
export function widgetsOf(pkg: UtopiaPackage): WidgetDef[] {
  if (pkg.utopia.widgets?.length) return pkg.utopia.widgets;
  const decl = pkg.utopia.widget?.length ? pkg.utopia.widget : undefined;
  const g = lines(pkg);
  const rows = decl ? decl.map((d, i) => ({ id: `s${i}`, label: d.label, ptr: d.value, unit: d.unit, of: d.of })) : [];
  const comps = (rows.length
    ? [{ id: "root", component: "Column", children: rows.map((r) => r.id) }, ...rows.flatMap((r, i) => stat(r.id, r.label, r.ptr, i ? "l" : undefined, r.unit, r.of) as WidgetDef["components"])]
    : g?.stats.length
      ? [{ id: "root", component: "Column", children: g.stats.slice(0, 3).map((_, i) => `s${i}`) }, ...g.stats.slice(0, 3).flatMap((s, i) => [{ id: `s${i}`, component: "Stat", label: s.label, value: s.value, ...(i && { from: "l" }) }])]
      : [{ id: "root", component: "Column", children: ["t"] }, { id: "t", component: "Text", text: pkg.name, variant: "h3" }]) as WidgetDef["components"];
  return [{ id: "glance", title: pkg.name, sizes: ["s", "m", "l", "xl"], components: comps, refresh: "change" }];
}
/** One app's widget by id (the first when none is named). */
export const findWidget = (pkg: UtopiaPackage, id?: string): WidgetDef | undefined => {
  const def = widgetsOf(pkg).find((w) => !id || w.id === id);
  return def && isShut(pkg.utopia.id) ? { ...def, components: [{ id: "root", component: "Text", text: w("This app is locked.") }] } : def; // shut: it has no data to read
};

/** Every widget on the device, apps' own and custom, for the Add-widget sheet: grouped by app, custom under "yours". */
export type Offer = { app: string; name: string; icon: string; widget: WidgetDef; custom?: true };
export function offers(apps: UtopiaPackage[] = library.all()): Offer[] {
  return [...apps.flatMap((p) => widgetsOf(p).map((widget) => ({ app: p.utopia.id, name: p.name, icon: p.utopia.icon ?? "", widget }))),
    ...custom.list().map((widget) => ({ app: "yours", name: "Yours", icon: "", widget, custom: true as const }))];
}

// --- custom widgets: a user document; every save keeps the copy it replaced ---
const CUSTOM = "utopia:widgets", HIST = "utopia:widgets:history";
type Saved = WidgetDef & { rev?: number };
export const custom = {
  list: (): WidgetDef[] => read<Saved[]>(CUSTOM, []),
  history: (id: string): Saved[] => read<Saved[]>(HIST, []).filter((w) => w.id === id),
  /** Saves (a new one, or a new version of the same id); the old copy goes to history. Throws with plain words if it isn't valid. */
  save(w: unknown, granted: (app: string) => boolean = (a) => grants.has((w as WidgetDef)?.id, a)): WidgetDef {
    const c = checkWidget(w, { granted });
    if (!c.ok) throw new Error(c.text);
    const { sample: _preview, ...kept } = c.widget, all = custom.list() as Saved[], old = all.find((x) => x.id === c.widget.id), next: Saved = { ...kept, rev: (old?.rev ?? 0) + 1 };
    if (old) put(HIST, [old, ...read<Saved[]>(HIST, [])].slice(0, 50));
    put(CUSTOM, old ? all.map((x) => (x.id === next.id ? next : x)) : [...all, next]);
    return next;
  },
  remove(id: string) { // kept in history: removal can be undone
    const old = (custom.list() as Saved[]).find((x) => x.id === id);
    if (old) { put(HIST, [old, ...read<Saved[]>(HIST, [])].slice(0, 50)); put(CUSTOM, custom.list().filter((x) => x.id !== id)); }
  },
};

// --- the builder: sources and a layout, no code ---
export type Layout = "stat" | "list" | "ring" | "chart" | "mixed";
export const LAYOUTS: Layout[] = ["stat", "list", "ring", "chart", "mixed"];
import { cap as capText } from "@utopia/util/text";
const cap = (s: string) => capText(s.replace(/[-_]/g, " "));
/** A widget from picked sources and a layout. Each source path is mounted at the same path under its app id (`/money/balance`). */
export function build(o: { title: string; sources: WidgetSource[]; layout: Layout; id?: string; field?: string }): WidgetDef {
  const first = o.sources[0], p0 = first?.paths[0] ?? "/value", at = (s: WidgetSource, p: string) => `/${s.app}${p}`, name = (p: string) => cap(p.split("/").pop() ?? p);
  const stats = o.sources.flatMap((s) => s.paths.map((p) => ({ label: name(p), ptr: at(s, p) })));
  const id = o.id ?? (o.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "widget");
  const head = { id: "t", component: "Text", text: o.title, variant: "caption" };
  const sFor = (i: number) => ({ id: `s${i}`, component: "Stat", label: stats[i].label, value: { "@path": stats[i].ptr } });
  const c = (kids: string[], more: WidgetDef["components"]): WidgetDef["components"] => [{ id: "root", component: "Column", children: ["t", ...kids] }, head, ...more];
  const ptr = first ? at(first, p0) : p0;
  const components = o.layout === "list"
    ? [...c(["l"], [{ id: "l", component: "List", children: { componentId: "r", path: ptr } }, { id: "r", component: "Text", text: { "@path": o.field ?? "title" } }])]
    : o.layout === "ring"
      ? c(["g"], [{ id: "g", component: "Ring", value: { "@path": ptr }, max: 100 }])
      : o.layout === "chart"
        ? c(["p"], [{ id: "p", component: "Plot", variant: "line", data: { "@path": ptr } }])
        : o.layout === "mixed"
          ? c(["s0", "l"], [sFor(0), { id: "l", component: "Plot", variant: "bar", data: { "@path": stats[1]?.ptr ?? ptr } }])
          : c(stats.slice(0, 3).map((_, i) => `s${i}`), stats.slice(0, 3).map((_, i) => sFor(i)));
  return { id, title: o.title, sizes: o.layout === "stat" ? ["s", "m", "l"] : ["m", "l", "xl"], components, sources: o.sources, refresh: "change" };
}

// --- the assistant: text in, a checked widget out (never code; only granted sources) ---
/** The model's reply (JSON, maybe fenced) as a checked widget, or why not in plain words. Nothing is saved here: the person previews it first. */
export function fromAssistant(reply: string, granted: (app: string) => boolean): Checked {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(reply), text = (m ? m[1] : reply).trim();
  return checkWidget(text, { granted });
}
/** What the assistant is told it may use: the granted sources and the allowed parts. */
export const assistantBrief = (apps: { app: string; paths: string[] }[]) =>
  `Write ONE widget as JSON: {"id","title","sizes":["s","m","l","xl"],"components":[{"id":"root",...}],"sources":[{"app","paths"}]}. Parts allowed: ${[...WIDGET_COMPONENTS].join(", ")}. Bind with {"@path":"/<app>/<path>"}. Only these sources: ${apps.map((a) => `${a.app} (${a.paths.join(", ")})`).join("; ") || "none"}. No code, no actions.`;

// --- reading: what a widget sees ---
/** An app's data as a widget reads it: the person's own rows, never sample rows (ADR 0077). */
const mine = (pkg: UtopiaPackage, saved: JsonObject | undefined) => { const d = prepare(pkg, saved); return d && unlocked(withoutDemo(d)); };
/** All it has to show; nothing while it is shut. */
const openData = (pkg: UtopiaPackage): JsonObject => (isShut(pkg.utopia.id) ? {} : AppRuntime.values(pkg, mine(pkg, library.data(pkg.utopia.id))));
/** The data a widget is drawn from. Its own app (no `sources`): that app's data as it opens. Sources: only granted apps' declared paths, each at /<app>/<path>; nothing without a grant. */
export function dataFor(def: WidgetDef, own: UtopiaPackage | undefined, widgetKey = def.id): JsonObject {
  if (!def.sources?.length) return own ? openData(own) : (def.sample as JsonObject | undefined) ?? {};
  let out: JsonObject = {};
  for (const s of def.sources) {
    const pkg = library.get(s.app);
    if (!pkg || (s.app !== own?.utopia.id && !grants.has(widgetKey, s.app))) continue;
    const d = openData(pkg);
    for (const p of s.paths) { const seg = parsePointer(p); if (seg?.length) { const v = getAt(d, seg); if (v !== undefined) out = setAt(out, [s.app, ...seg], v); } }
  }
  return !Object.keys(out).length && def.sample ? (def.sample as JsonObject) : out; // a draft's made-up data, only while nothing real can be read; custom.save drops it
}
/** The package a `Widget` runs: only the widget's surface (no actions of its own: taps go to the real app through the action engine), under a name no app has. */
/** The widget's parts for one size: a part with `from` ("m", "l", "xl") shows only from that size up, so a small tile keeps its one number and a large one shows all. */
export function forSize(def: WidgetDef, size: WidgetSize): WidgetDef {
  const rank = (s: unknown) => WIDGET_SIZES.indexOf(s as WidgetSize), gone = new Set(def.components.filter((c) => c.from !== undefined && rank(c.from) > rank(size)).map((c) => c.id));
  return gone.size ? { ...def, components: def.components.filter((c) => !gone.has(c.id)).map((c) => (Array.isArray(c.children) ? { ...c, children: c.children.filter((k) => !gone.has(String(k))) } : c)) } : def;
}
export function widgetPackage(def: WidgetDef, own?: UtopiaPackage, model?: JsonObject): UtopiaPackage {
  try {
    const base = parsePackage(asFile(def, `widget-${def.id}`, false, model ?? (def.sample as JsonObject | undefined) ?? (def.sources?.length ? shape(def, null) : undefined))); // a source not granted stays empty, never a made-up 0
    if (own && !def.sources?.length) base.utopia = { ...own.utopia, id: `widget-${own.utopia.id}-${def.id}`, actions: stub(def), schedule: undefined, widgets: undefined };
    return base;
  } catch (e) { // one widget that can't be drawn says so on its own card; it never takes the screen down
    log(own?.utopia.id ?? "", "action", `a widget can't be drawn: ${String(e)}`);
    const text = w("This widget can't be shown");
    return parsePackage(asFile({ ...def, sources: undefined, sample: undefined, actions: undefined, components: [{ id: "root", component: "Text", text, variant: "caption" }] }, `widget-${def.id}`, false, {}));
  }
}
/** May `host` draw this widget? Home (a system app) any; another app only one its owner marked shareable. */
export const mayShow = (def: WidgetDef, host: string) => isOurs(host) || def.shareable === true;
