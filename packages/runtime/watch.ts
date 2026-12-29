import "./watchIntl";
import { ROOT_SCOPE, evaluate, resolvePath, toBoolean, toDisplayString, type EvalContext, type JsonObject } from "@utopia/a2ui";
import { blockMap, expandMessages } from "@utopia/spec/src/blocks";
import { AppRuntime } from "./runtime";
import { startData } from "./demoData";
import { initialData, type UtopiaPackage } from "./package";
import { acked, assemble, heard, known, late, mergeData, newer, numbered, outbox, outLetters, syncStatus, takeData, wipes } from "./watchSync";
import { isObj } from "@utopia/util/obj";
import { same, tryParse } from "@utopia/util/json";
import own from "./watchWords.json";
import { readText } from "./session/counted";

/**
 * The watch's headless runtime (ADR 0074, ADR 0071): the same AppRuntime every device runs, under quickjs-ng, built into one file by scripts/watch-bundle.mjs.
 * SwiftUI draws a plain tree (`screen()`): the small A2UI subset a wrist needs, and a fallback row for anything else, never a dead screen.
 * The host (Swift) provides `host.get/set` (storage; `lang` is the watch's language), `host.now`, `host.random`, `host.zone` (its time zone's name) and `host.fetch` (async, resolved through `__fetched`); nothing else is reachable.
 */
type Host = { get(key: string): string | null; set(key: string, value: string): void; now(): number; random(): number; fetch(id: string, req: string): void; zone?(): string };
declare const host: Host;

/** What SwiftUI draws. `ev` is an id for `act`; a row's `acts` are its swipe/tap buttons. */
export type Node =
  | { t: "col" | "row"; kids: Node[] }
  | { t: "text"; text: string; style?: "title" | "caption" | "plain" }
  | { t: "button"; label: string; ev?: number; icon?: string }
  | { t: "check"; label: string; on: boolean; ev?: number; w?: string }
  | { t: "list"; rows: { node: Node; acts: { label: string; ev: number }[] }[] }
  | { t: "image"; url: string; alt: string }
  | { t: "divider" }
  | { t: "num"; label: string; value: string; max?: number; n?: number }
  | { t: "fallback"; text: string };

type Def = { id: string; component: string; [k: string]: unknown };
const MAX_NODES = 300, MAX_ROWS = 40;
let rt: AppRuntime | undefined, pkg: UtopiaPackage | undefined, appId = "", events = new Map<number, { name: string; context: Record<string, unknown> }>(), nextEv = 1;
const queue = outbox(host);

/** Opens an app (a compiled package, as JSON) on its saved data. */
function open(pkgJson: string, dataJson?: string | null) {
  pkg = JSON.parse(pkgJson) as UtopiaPackage;
  appId = pkg.utopia.id;
  const saved = dataJson || host.get(`data:${appId}`);
  rt = new AppRuntime(pkg, saved ? readText<JsonObject>(saved) : startData(pkg), { // a fresh one has no examples in it, as on the phone (ADR 0077)
    save: (d) => { host.set(`data:${appId}`, JSON.stringify(d)); queue.mark(appId); }, // kept to send: now, or when this watch is paired
    toast: (m) => host.set("said", m),
    failed: (_k, m) => host.set("failed", m),
    native: async (kind) => { if (kind === "haptic") return void host.set("buzz", String(host.now())); throw new Error("The rest needs your phone"); },
  });
  const held = host.get(`in:${appId}`); // what the phone sent while this app was not open: joined now
  if (held) { host.set(`in:${appId}`, ""); merge(held); }
  return JSON.stringify({ name: pkg.name, id: appId, screens: rt.processor.surfaceIds(), current: rt.current });
}

const surface = () => rt!.processor.getSurface(rt!.current);
const ctxOf = (data: unknown, scope = ROOT_SCOPE): EvalContext => ({ data, scope, functions: (rt as unknown as { fns: EvalContext["functions"] }).fns });
const val = (v: unknown, ctx: EvalContext) => { try { return evaluate(v, ctx); } catch { return undefined; } };
const str = (v: unknown, ctx: EvalContext) => { const x = val(v, ctx); return x == null ? "" : toDisplayString(x); };

/** One component being drawn: its definition, where its data is read from, and how many nodes are still allowed. */
type At = { d: Def; ctx: EvalContext; scope: EvalContext["scope"]; data: unknown; defs: Readonly<Record<string, Def>>; left: { n: number } };

/** One of the watch's own lines in its language (`host.get("lang")`: "de-AT"); `part`: what the phone draws for it, by its name in the code. Both are in watchWords.json. */
const say = (line: string, part = ""): string => { const l: Record<string, string> = (own.lang as Record<string, Record<string, string>>)[(host.get("lang") ?? "en").split(/[-_]/)[0]!] ?? {}, what = (own.what as Record<string, string>)[part]; return what ? (l["{what}: open on your phone"] ?? "{what}: open on your phone").replace("{what}", l[what] ?? what) : l[line] ?? line; };

function node(defs: Readonly<Record<string, Def>>, data: unknown, id: string, scope = ROOT_SCOPE, left = { n: MAX_NODES }): Node {
  const d = defs[id];
  if (!d || --left.n < 0) return { t: "fallback", text: d ? "…" : id };
  const at: At = { d, ctx: ctxOf(data, scope), scope, data, defs, left };
  if (Object.hasOwn(DRAW, d.component)) return DRAW[d.component](at);
  return { t: "fallback", text: str(d.label ?? d.text ?? d.title, at.ctx) || say("Open this on your phone", d.component) };
}

/** What an action does, `go` included. */
const opsOf = (a: unknown): Record<string, unknown>[] => {
  if (!isObj(a) || !isObj(a.event)) return [];
  if (a.event.name === "go") return isObj(a.event.context) ? [{ go: a.event.context.to }] : [];
  const ops = pkg?.utopia.actions?.[String(a.event.name)];
  return Array.isArray(ops) ? (ops as unknown[]).filter(isObj) : [];
};
/** The places a screen's text fields write to: nothing can be typed here. */
const typed = (defs: Def[]) => new Set(defs.flatMap((d) => (d.component === "TextField" && isObj(d.value) ? [d.value["@path"]] : [])));
/** An op that goes no further while a text field is empty ("Task is required"). */
const wantsText = (op: Record<string, unknown>, fields: Set<unknown>) =>
  isObj(op.if) && op.if["@call"] === "isEmpty" && isObj(op.if.args) && isObj(op.if.args.value) && fields.has(op.if.args.value["@path"]) && Array.isArray(op.then) && op.then.every((o) => isObj(o) && "toast" in o);
const defsOf = (id: unknown) => Object.values(rt?.processor.getSurface(String(id))?.components ?? {}) as Def[];
/** A form whose own button wants text. The first screen, or one that shows a list of items, is a place to go to all the same. */
function wantsTyping(screen: unknown) {
  const defs = defsOf(screen), fields = typed(defs);
  return screen !== rt!.processor.surfaceIds()[0] && !defs.some((d) => d.component === "List" && isObj(d.item)) && defs.some((d) => opsOf(d.action).some((o) => wantsText(o, fields)));
}
/** Not offered here: what deletes (the phone asks first, nothing here can), and what can't be done without typing. */
const offered = (a: unknown, ctx: EvalContext) => {
  const ops = opsOf(a);
  if (!ops.length) return true;
  const fields = typed(defsOf(rt!.current));
  return !ops.some((o) => "remove" in o || ("go" in o && wantsTyping(o.go)) || (wantsText(o, fields) && toBoolean(val(o.if, ctx))));
};

/** A container's children: the ids it names, or one copy of a component per row of its data. */
function kids({ d, ctx, scope, data, defs, left }: At, c: unknown): Node[] {
  if (Array.isArray(c)) return c.filter((k) => { const d = defs[String(k)]; return offered(d?.action, ctx) && (d?.visible === undefined || toBoolean(val(d.visible, ctx))); }).map((k) => node(defs, data, String(k), scope, left));
  if (!isObj(c) || typeof c.path !== "string") return [];
  const view = String(c.componentId ?? (isObj(d.item) ? d.item.view : "")), rows = val({ "@path": c.path }, ctx), base = resolvePath(c.path, scope.base);
  return Array.isArray(rows) && base && view ? rows.slice(0, MAX_ROWS).map((_, i) => node(defs, data, view, { base: [...base, String(i)], index: i, parent: scope }, left)) : [];
}

/** Remembers what a tap would run and answers with its id; `ifFails` is the context when it can't be worked out. */
function tapId(a: unknown, ctx: EvalContext, ifFails?: Record<string, unknown>) {
  if (!isObj(a) || !isObj(a.event) || typeof a.event.name !== "string") return undefined;
  const context = isObj(a.event.context) ? (val(a.event.context, ctx) as Record<string, unknown>) ?? ifFails : {};
  events.set(nextEv, { name: a.event.name, context: context as Record<string, unknown> });
  return nextEv++;
}

const one = ({ defs, data, scope, left }: At, id: unknown) => (typeof id === "string" ? [node(defs, data, id, scope, left)] : []);
/** `children`, or the one part a Card, Glass or Gradient holds. */
const column = (at: At): Node => ({ t: "col", kids: at.d.children === undefined ? one(at, at.d.child) : kids(at, at.d.children) });
const titled = (at: At, d: Record<string, unknown>): Node[] => [{ t: "text", text: str(d.title, at.ctx), style: "title" }, ...one(at, d.child)];
/** Every tab, one under the other: a wrist has no room for a tab bar. */
const tabs = (at: At): Node => ({ t: "col", kids: Array.isArray(at.d.tabs) ? at.d.tabs.filter(isObj).flatMap((t) => titled(at, t)) : [] });
function words({ d, ctx }: At): Node {
  const t = str(d.text, ctx), head = /^#{1,3}\s+/.test(t);
  return { t: "text", text: t.replace(/^#{1,3}\s+/, ""), style: head ? "title" : d.variant === "caption" ? "caption" : "plain" };
}
function button({ d, ctx, defs }: At): Node {
  const c = typeof d.child === "string" ? defs[d.child] : undefined;
  const icon = c?.component === "Icon" && isObj(d["@accessibility"]) ? { icon: str(c.name, ctx) } : undefined, spoken = icon && (d["@accessibility"] as JsonObject).label; // an icon's name is no word to read
  return { t: "button", label: str(spoken ?? (c ? c.text ?? c.label ?? c.name : d.label ?? d.text), ctx) || "Go", ev: tapId(d.action, ctx, {}), ...icon };
}
/** A box with no action of its own says which path to write. */
function checkBox({ d, ctx, scope }: At): Node {
  const p = isObj(d.value) && typeof d.value["@path"] === "string" ? resolvePath(d.value["@path"], scope.base) : null;
  return { t: "check", label: str(d.label, ctx), on: toBoolean(val(d.value, ctx)), ev: tapId(d.action, ctx, {}), ...(!d.action && p ? { w: "/" + p.join("/") } : {}) };
}
function list(at: At): Node {
  const { d, ctx, scope, data, defs, left } = at;
  const raw = isObj(d.children) ? val({ "@path": d.children.path }, ctx) : undefined, item = isObj(d.item) && (d.item.view || d.item.title) ? d.item : undefined, base = isObj(d.children) ? resolvePath(String(d.children.path), scope.base) : null;
  if (!Array.isArray(raw) || !base || !item) return column(at);
  const acts = (d.primary ? [d.primary] : Array.isArray(d.actions) ? d.actions : []).filter((a) => isObj(a) && !a.danger && offered(a.action, ctx)); // a wrist has room for the main one
  return { t: "list", rows: raw.slice(0, MAX_ROWS).map((_, i) => {
    const row = { base: [...base, String(i)], index: i, parent: scope };
    return { node: item.view ? node(defs, data, String(item.view), row, left) : fields(item, raw[i]), acts: rowActs(acts, ctxOf(data, row)) };
  }) };
}
/** A row shown by its fields: its title, and the others on one line below. */
function fields(item: Record<string, unknown>, row: unknown): Node {
  const get = (k: unknown) => toDisplayString((isObj(row) ? row[String(isObj(k) ? k.field : k)] : undefined) ?? ""), more = [...new Set([item.sub, ...(Array.isArray(item.meta) ? item.meta : [])])].map(get).filter(Boolean).join(" · ");
  return { t: "col", kids: [{ t: "text", text: get(item.title), style: "plain" }, ...(more ? [{ t: "text" as const, text: more, style: "caption" as const }] : [])] };
}
const rowActs = (acts: unknown[], ctx: EvalContext) => acts.flatMap((a) => {
  const e = isObj(a) ? tapId(a.action, ctx) : undefined;
  return e ? [{ label: str((a as Record<string, unknown>).label, ctx) || "·", ev: e }] : [];
});
const image = ({ d, ctx }: At): Node => ({ t: "image", url: str(d.url ?? d.src, ctx), alt: str(d.description ?? d.name ?? d.label, ctx) });
function progress({ d, ctx }: At): Node {
  const m = d.max === undefined ? 1 : Number(val(d.max, ctx)) || 1, n = Number(val(d.value, ctx)) || 0;
  return { t: "num", label: str(d.label, ctx), value: `${Math.round((Math.max(0, Math.min(1, n / m))) * 100)}%`, max: m, n };
}

/** What the watch draws for each component it knows; any other says to open the phone. */
const DRAW: Record<string, (at: At) => Node> = {
  Column: column, Card: column, Glass: column, Gradient: column, Page: column, Section: column,
  Disclosure: (at) => ({ t: "col", kids: titled(at, at.d) }),
  Tabs: tabs,
  Row: (at) => ({ t: "row", kids: kids(at, at.d.children) }),
  Text: words, Badge: words,
  Button: button,
  CheckBox: checkBox,
  List: list,
  Image: image, Icon: image, Avatar: image,
  Divider: () => ({ t: "divider" }),
  Progress: progress, Ring: progress,
  Stat: ({ d, ctx }) => ({ t: "num", label: str(d.label, ctx), value: str(d.value, ctx) }),
};

// money, dates with zones, phone numbers and units need libraries the wrist has no room for (900 KB): such an app says so, never an empty or wrong value
const PHONE_ONLY = /"@call":\s*"(money|date|phone|unit)[A-Z]/;

function screen() {
  const s = surface();
  events = new Map(); nextEv = 1;
  if (PHONE_ONLY.test(JSON.stringify(pkg))) return JSON.stringify({ tree: { t: "fallback", text: say("Open this on your phone") }, canBack: false, said: "" });
  const root = s ? node(s.components as Record<string, Def>, s.data, s.components.root ? "root" : Object.keys(s.components)[0]) : ({ t: "fallback", text: "Nothing to show" } as Node);
  return JSON.stringify({ tree: root, canBack: rt!.stack.length > 1, said: host.get("said") ?? "" });
}

/** A tap: runs the action the tree's `ev` names, on this device's own data. */
async function act(ev: number | string) {
  const e = events.get(Number(ev));
  if (!e || !rt) return "gone";
  host.set("said", "");
  const r = await rt.onAction({ version: "1.0", action: { name: e.name, surfaceId: rt.current, sourceComponentId: "", timestamp: new Date(host.now()).toISOString(), context: e.context } } as never);
  return r.status;
}
const write = (path: string, value: string) => { rt!.write(path, value === "true"); return "ok"; };
const back = () => (rt!.stack.length > 1 ? rt!.run([{ back: true }], {}).then((r) => r.status) : "ok");

/**
 * What the phone sent for this app (ADR 0069 over the relay, sealed by the host), joined cell by cell (watchSync.ts): a field only one side changed takes that side's value,
 * so edits to different fields of one row both stay. A field both changed takes the phone's value here, and this watch's own is kept in `$conflicts` (path, mine, theirs, at),
 * which goes to the phone with the next letter: its conflict screen shows both. Returns how many places changed.
 */
function merge(json: string) {
  const its = JSON.parse(json);
  if (!rt || late(host, appId, its)) return "0";
  const agreed = tryParse<unknown>(host.get(`base:${appId}`), null), base = known(host, appId, its, agreed), mine = rt.data as Record<string, unknown>, r = mergeData(base, mine, its, "theirs");
  const meant = base ? r.clashes : mergeData(initialData(pkg!), mine, its, "theirs").clashes, clashes = r.clashes.filter((c) => meant.some((x) => same(x.path, c.path))); // a first exchange: the app's starting data is nobody's value
  if (wipes(mine, r.data)) host.set(`undo:${appId}`, JSON.stringify(mine)); // a whole table taken away by the other side: this copy is kept, `undo` puts it back
  let n = 0;
  for (const k of new Set([...Object.keys(mine), ...Object.keys(r.data)])) {
    if (k.startsWith("$") || JSON.stringify(mine[k]) === JSON.stringify(r.data[k])) continue;
    rt.write(`/${k}`, r.data[k] as never); n++; // gone on the phone: gone here too, or the next send would bring it back
  }
  const kept = Array.isArray(mine.$conflicts) ? (mine.$conflicts as unknown[]) : [], fresh = clashes.map((c) => ({ ...c, at: host.now() }));
  if (fresh.length) { rt.write("/$conflicts", [...kept, ...fresh].slice(-50) as never); n += fresh.length; }
  host.set(`base:${appId}`, JSON.stringify(r.base));
  heard(host, appId, its, agreed, r.base);
  return String(n);
}

/** The phone's data for an app that is not open: kept until it is (`open` joins it). */
const hold = (app: string, json: string) => (host.set(`in:${app}`, newer(host.get(`in:${app}`), json)), "ok");
/** What waits to go to the phone: each app with a change not yet sent, with its count. */
const pending = () => JSON.stringify(queue.pending());
/** What to send for an app (n: the queue count being sent): `done` when there is nothing to send, else the letters, and whether they are parts that an ack must clear. Too big for 80 parts: no letters, it stays queued. */
const syncOut = (app: string, n: number | string) => {
  const d = host.get(`data:${app}`);
  if (!d) return JSON.stringify({ done: true });
  const base = tryParse<unknown>(host.get(`base:${app}`), null), letters = outLetters(host, app, numbered(host, app, JSON.parse(d), base), base, Number(n));
  return JSON.stringify({ big: letters.length > 0 && !letters[0].includes('"t":"sync"'), letters });
};
/** Another device's letter: an `app` part (kept as `pkg:<id>` when whole), a `data` part (when whole, the data is held for its app and an ack goes back), or an `ack` for parts sent from here. Returns `{app}`, `{data, ack}` or `{}`. */
const receive = (json: string) => {
  const id = assemble(host, json);
  if (id) return JSON.stringify({ app: id });
  if (acked(host, queue, json)) return "{}";
  let who = ""; try { who = String(JSON.parse(json).id); } catch { return "{}"; }
  const t = takeData(host, json, JSON.parse(host.get(`base:${who}`) || "null"), (theirs) => !!hold(who, theirs));
  if (!t) return "{}";
  return JSON.stringify({ data: t.app, ack: t.ack });
};
/** The data held for an app (from `receive`), taken out. */
const held = (app: string) => { const d = host.get(`in:${app}`) ?? ""; host.set(`in:${app}`, ""); return d; };
/** What to tell the person about an app's data: "", "Syncing…" or "Not synced yet". */
const status = (app: string) => syncStatus(host, queue, app);
/** Puts back what a whole-table delete from the other side took away (the copy kept before it was joined). */
const undo = () => {
  const u = host.get(`undo:${appId}`);
  if (!u || !rt) return "0";
  const o = JSON.parse(u) as Record<string, unknown>;
  for (const k of Object.keys(o)) if (JSON.stringify(rt.data[k]) !== JSON.stringify(o[k])) rt.write(`/${k}`, o[k] as never);
  host.set(`undo:${appId}`, "");
  return "1";
};

// host.fetch answers come back here (the watch has its own network; ADR 0074)
const waiting = new Map<number, (r: unknown) => void>();
let fid = 0;
(globalThis as { fetch?: unknown }).fetch = (url: string, init?: unknown) => new Promise((ok) => { const n = ++fid; waiting.set(n, ok); host.fetch(String(n), JSON.stringify({ url, init })); });
const fetched = (id: number | string, json: string) => { const r = JSON.parse(json), n = Number(id); waiting.get(n)?.({ ok: r.status < 400, status: r.status, text: async () => r.body ?? "", json: async () => JSON.parse(r.body ?? "null") }); waiting.delete(n); return "ok"; };

(globalThis as { utopiaWatch?: unknown }).utopiaWatch = { open, screen, act, write, back, fetched, merge, pending, hold, held, status, undo, idle: (app: string) => (host.set(`await:${app}`, ""), "ok"), syncOut, sent: (app: string, n: number | string) => queue.sent(app, Number(n)), receive, data: () => JSON.stringify(rt?.data ?? {}) };
export { expandMessages, blockMap };
