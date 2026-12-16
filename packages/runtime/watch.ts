import "./watchIntl";
import { ROOT_SCOPE, evaluate, resolvePath, toBoolean, toDisplayString, type EvalContext, type JsonObject } from "../../src/a2ui";
import { blockMap, expandMessages } from "../../src/renderer/blocks";
import { AppRuntime } from "./runtime";
import type { UtopiaPackage } from "./package";
import { acked, assemble, mergeData, outbox, outLetters, syncStatus, takeData, wipes } from "./watchSync";

/**
 * The watch's headless runtime (ADR 0074, ADR 0071): the same AppRuntime every device runs, under quickjs-ng, built into one file by scripts/watch-bundle.mjs.
 * SwiftUI draws a plain tree (`screen()`): the small A2UI subset a wrist needs, and a fallback row for anything else, never a dead screen.
 * The host (Swift) provides `host.get/set` (storage), `host.now`, `host.random` and `host.fetch` (async, resolved through `__fetched`); nothing else is reachable.
 */
type Host = { get(key: string): string | null; set(key: string, value: string): void; now(): number; random(): number; fetch(id: string, req: string): void };
declare const host: Host;

/** What SwiftUI draws. `ev` is an id for `act`; a row's `acts` are its swipe/tap buttons. */
export type Node =
  | { t: "col" | "row"; kids: Node[] }
  | { t: "text"; text: string; style?: "title" | "caption" | "plain" }
  | { t: "button"; label: string; ev?: number }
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
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Opens an app (a compiled package, as JSON) on its saved data. */
function open(pkgJson: string, dataJson?: string | null) {
  pkg = JSON.parse(pkgJson) as UtopiaPackage;
  appId = pkg.utopia.id;
  const saved = dataJson || host.get(`data:${appId}`);
  rt = new AppRuntime(pkg, saved ? (JSON.parse(saved) as JsonObject) : undefined, {
    save: (d) => { host.set(`data:${appId}`, JSON.stringify(d)); queue.mark(appId); }, // kept to send: now, or when this watch is paired
    toast: (m) => host.set("said", m),
    failed: (_k, m) => host.set("failed", m),
    native: async (kind) => { if (kind === "haptic") return void host.set("buzz", String(host.now())); throw new Error(`${kind} isn't available on the watch`); },
  });
  const held = host.get(`in:${appId}`); // what the phone sent while this app was not open: joined now
  if (held) { host.set(`in:${appId}`, ""); merge(held); }
  return JSON.stringify({ name: pkg.name, id: appId, screens: rt.processor.surfaceIds(), current: rt.current });
}

const surface = () => rt!.processor.getSurface(rt!.current);
const ctxOf = (data: unknown, scope = ROOT_SCOPE): EvalContext => ({ data, scope, functions: (rt as unknown as { fns: EvalContext["functions"] }).fns });
const val = (v: unknown, ctx: EvalContext) => { try { return evaluate(v, ctx); } catch { return undefined; } };
const str = (v: unknown, ctx: EvalContext) => { const x = val(v, ctx); return x == null ? "" : toDisplayString(x); };

function node(defs: Readonly<Record<string, Def>>, data: unknown, id: string, scope = ROOT_SCOPE, left = { n: MAX_NODES }): Node {
  const d = defs[id], ctx = ctxOf(data, scope);
  if (!d || --left.n < 0) return { t: "fallback", text: d ? "…" : id };
  const kids = (c: unknown): Node[] => {
    if (Array.isArray(c)) return c.map((k) => node(defs, data, String(k), scope, left));
    if (isObj(c) && typeof c.path === "string") { // a template: one copy of a component per row
      const view = String(c.componentId ?? (isObj(d.item) ? d.item.view : "")), rows = val({ "@path": c.path }, ctx), base = resolvePath(c.path, scope.base);
      return Array.isArray(rows) && base && view ? rows.slice(0, MAX_ROWS).map((_, i) => node(defs, data, view, { base: [...base, String(i)], index: i, parent: scope }, left)) : [];
    }
    return [];
  };
  const ev = (a: unknown) => {
    if (!isObj(a) || !isObj(a.event) || typeof a.event.name !== "string") return undefined;
    const context = isObj(a.event.context) ? (val(a.event.context, ctx) as Record<string, unknown>) ?? {} : {};
    events.set(nextEv, { name: a.event.name, context });
    return nextEv++;
  };
  switch (d.component) {
    case "Column": case "Card": case "Page": case "Section": return { t: "col", kids: kids(d.children) };
    case "Row": return { t: "row", kids: kids(d.children) };
    case "Text": case "Badge": {
      const t = str(d.text, ctx), head = /^#{1,3}\s+/.test(t);
      return { t: "text", text: t.replace(/^#{1,3}\s+/, ""), style: head ? "title" : d.variant === "caption" ? "caption" : "plain" };
    }
    case "Button": {
      const c = typeof d.child === "string" ? defs[d.child] : undefined;
      return { t: "button", label: str(c ? c.text ?? c.label ?? c.name : d.label ?? d.text, ctx) || "Go", ev: ev(d.action) };
    }
    case "CheckBox": {
      const p = isObj(d.value) && typeof d.value["@path"] === "string" ? resolvePath(d.value["@path"], scope.base) : null;
      return { t: "check", label: str(d.label, ctx), on: toBoolean(val(d.value, ctx)), ev: ev(d.action), ...(!d.action && p ? { w: "/" + p.join("/") } : {}) };
    }
    case "List": {
      const raw = isObj(d.children) ? val({ "@path": d.children.path }, ctx) : undefined, view = isObj(d.item) ? String(d.item.view) : "", base = isObj(d.children) ? resolvePath(String(d.children.path), scope.base) : null;
      if (!Array.isArray(raw) || !base || !view) return { t: "col", kids: kids(d.children) };
      const acts = Array.isArray(d.actions) ? d.actions : [];
      return { t: "list", rows: raw.slice(0, MAX_ROWS).map((_, i) => {
        const s = { base: [...base, String(i)], index: i, parent: scope }, c = ctxOf(data, s);
        return { node: node(defs, data, view, s, left), acts: acts.flatMap((a) => { if (!isObj(a)) return []; const e = (() => { const x = a.action; if (!isObj(x) || !isObj(x.event) || typeof x.event.name !== "string") return undefined; events.set(nextEv, { name: x.event.name, context: (isObj(x.event.context) ? val(x.event.context, c) : {}) as Record<string, unknown> }); return nextEv++; })(); return e ? [{ label: String(a.label ?? "·"), ev: e }] : []; }) };
      }) };
    }
    case "Image": case "Icon": case "Avatar": return { t: "image", url: str(d.url ?? d.src, ctx), alt: str(d.description ?? d.name ?? d.label, ctx) };
    case "Divider": return { t: "divider" };
    case "Progress": case "Ring": { const m = d.max === undefined ? 1 : Number(val(d.max, ctx)) || 1, n = Number(val(d.value, ctx)) || 0; return { t: "num", label: str(d.label, ctx), value: `${Math.round((Math.max(0, Math.min(1, n / m))) * 100)}%`, max: m, n }; }
    case "Stat": return { t: "num", label: str(d.label, ctx), value: str(d.value, ctx) };
    default: return { t: "fallback", text: str(d.label ?? d.text ?? d.title, ctx) || `${d.component}: open on your phone` };
  }
}

function screen() {
  const s = surface();
  events = new Map(); nextEv = 1;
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
 * so edits to different fields of one row both stay. A field both changed takes the phone's value here, and this watch's own is kept in `$conflicts` (path, mine, theirs) for
 * the phone's diff screen; the phone keeps both too. Returns how many places changed.
 */
function merge(json: string) {
  if (!rt) return "0";
  const mine = rt.data as Record<string, unknown>, r = mergeData(JSON.parse(host.get(`base:${appId}`) || "null"), mine, JSON.parse(json), "theirs");
  if (wipes(mine, r.data)) host.set(`undo:${appId}`, JSON.stringify(mine)); // a whole table taken away by the other side: this copy is kept, `undo` puts it back
  let n = 0;
  for (const k of new Set([...Object.keys(mine), ...Object.keys(r.data)])) {
    if (k.startsWith("$") || JSON.stringify(mine[k]) === JSON.stringify(r.data[k])) continue;
    if (r.data[k] !== undefined) { rt.write(`/${k}`, r.data[k] as never); n++; }
  }
  const kept = Array.isArray(mine.$conflicts) ? (mine.$conflicts as unknown[]) : [], fresh = r.clashes.filter((c) => !kept.some((x) => JSON.stringify(x) === JSON.stringify(c)));
  if (fresh.length) { rt.write("/$conflicts", [...kept, ...fresh] as never); n += fresh.length; }
  host.set(`base:${appId}`, JSON.stringify(r.base));
  return String(n);
}

/** The phone's data for an app that is not open: kept until it is (`open` joins it). */
const hold = (app: string, json: string) => (host.set(`in:${app}`, json), "ok");
/** What waits to go to the phone: each app with a change not yet sent, with its count. */
const pending = () => JSON.stringify(queue.pending());
/** What to send for an app (n: the queue count being sent): `done` when there is nothing to send, else the letters, and whether they are parts that an ack must clear. Too big for 80 parts: no letters, it stays queued. */
const syncOut = (app: string, n: number | string) => {
  const d = host.get(`data:${app}`);
  if (!d) return JSON.stringify({ done: true });
  const letters = outLetters(host, app, JSON.parse(d), JSON.parse(host.get(`base:${app}`) || "null"), Number(n));
  return JSON.stringify({ big: letters.length > 0 && !letters[0].includes('"t":"sync"'), letters });
};
/** Another device's letter: an `app` part (kept as `pkg:<id>` when whole), a `data` part (when whole, the data is held for its app and an ack goes back), or an `ack` for parts sent from here. Returns `{app}`, `{data, ack}` or `{}`. */
const receive = (json: string) => {
  const id = assemble(host, json);
  if (id) return JSON.stringify({ app: id });
  if (acked(host, queue, json)) return "{}";
  let who = ""; try { who = String(JSON.parse(json).id); } catch { return "{}"; }
  const t = takeData(host, json, JSON.parse(host.get(`base:${who}`) || "null"));
  if (!t) return "{}";
  if (t.theirs) host.set(`in:${t.app}`, t.theirs);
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
