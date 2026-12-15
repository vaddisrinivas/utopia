// The behaviour gate (test/golden.test.ts): one readable text snapshot per catalog app of what it does today, so every core rewrite step
// (processor, expressions, store, renderer) can prove it changed nothing an app shows, saves or computes.
// It reads only public module APIs: AppRuntime (data, stack, onAction, processor.getSurface), library, registry, runHeadless, evaluate.
// Renderer-neutral: screens are the resolved A2UI component tree (type, id, resolved props), never pixels or DOM.
// Deterministic: a fixed clock, seeded randomness, UTC, en-US, no network, a fake device (parity's frozen() + fakeDevice).
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { A2UI_VERSION, ROOT_SCOPE, evaluate, getAt, resolvePath, tryEvaluate, type ComponentDef, type EvalContext, type JsonObject, type Scope } from "../../src/a2ui";
import { resetBudgets } from "../../packages/runtime/budget";
import { library } from "../../packages/device/device";
import { runHeadless } from "../../packages/runner/headless";
import { initialData, surfaces, utopiaCatalogSpec, type UtopiaPackage } from "../../packages/runtime/package";
import { actions as registryActions, validate } from "../../packages/runtime/registry";
import { AppRuntime } from "../../packages/runtime/runtime";
import { fakeDevice } from "../fakeDevice";
import { frozen } from "../parity/replay";

/** The instant every app runs at (UTC). */
export const AT = Date.parse(process.env.GOLDEN_AT ?? "2026-03-14T15:09:26.000Z");
/** The random seed (mulberry32). GOLDEN_AT / GOLDEN_SEED move them to list the apps that read the clock or randomness. */
const SEED = Number(process.env.GOLDEN_SEED ?? 7);
const ROWS = 1; // template rows printed in full; the rest are one hashed line
const MAX_ROWS = 500; // the renderer's own cap
const WIDE = 72; // a printed value longer than this is cut and hashed

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const stable = (v: unknown) => (v === undefined ? "∅" : JSON.stringify(sorted(v)) ?? String(v));
export const hash = (s: string) => bytesToHex(sha256(utf8ToBytes(s))).slice(0, 10);
/** One value on one line: JSON with sorted keys; a long one is cut and hashed, so a change still shows. */
const short = (v: unknown, wide = WIDE) => { const s = stable(v), c = [...s]; return c.length <= wide ? s : `${c.slice(0, wide - 18).join("")}…#${hash(s)}`; }; // by code point: never half an emoji

// ---------------------------------------------------------------------------------------------------------------------------------
// Screens: the resolved component tree, as the renderer (src/renderer/Surface.tsx) walks it.

type Walk = { comps: Readonly<Record<string, ComponentDef>>; data: unknown; out: string[]; events: Map<string, { screen: string; context: unknown }>; screen: string };
const SKIP = new Set(["id", "component", "@catalogId"]);
const REFS = ["child", "content", "trigger"];

function node(w: Walk, id: unknown, scope: Scope, chain: readonly string[], pad: string): void {
  if (typeof id !== "string") return void (id != null && w.out.push(`${pad}?${short(id, 40)}`));
  const def = w.comps[id];
  if (!def) return void w.out.push(`${pad}?${id}`); // a missing reference renders nothing
  if (chain.includes(id) || chain.length >= 32) return void w.out.push(`${pad}↻${id}`);
  const ctx: EvalContext = { data: w.data, scope, functions: utopiaCatalogSpec.functions, locale: "en-US" };
  const props: string[] = [], kids: (() => void)[] = [], next = [...chain, id], inner = `${pad}  `;
  for (const [k, v] of Object.entries(def)) {
    if (SKIP.has(k)) continue;
    if (REFS.includes(k)) kids.push(() => (k !== "child" && w.out.push(`${inner}${k}:`), node(w, v, scope, next, k === "child" ? inner : `${inner}  `)));
    else if (k === "children") kids.push(() => (isObj(def.item) ? collection(w, def, scope, next, inner) : children(w, v, scope, next, inner)));
    else if (isObj(def.item) && (k === "primary" || k === "actions" || k === "bulk")) continue; // a collection's actions run in an item's scope: collection() prints them
    else if (k === "tabs" && Array.isArray(v)) {
      props.push(`tabs=${short(v.map((t) => (isObj(t) ? tryEvaluate(t.title, ctx) : t)))}`);
      v.forEach((t, i) => kids.push(() => (w.out.push(`${inner}tab ${i}:`), node(w, isObj(t) ? t.child : undefined, scope, next, `${inner}  `))));
    } else if (k === "action") props.push(`action=${action(w, v, ctx)}`);
    else props.push(`${k}=${short(tryEvaluate(v, ctx))}`);
  }
  w.out.push(`${pad}${def.component}#${id}${props.length ? ` ${props.join(" ")}` : ""}`);
  kids.forEach((k) => k());
}

/** A button's action: its event name and context as it would be sent now (or the local function call it makes). */
function action(w: Walk, a: unknown, ctx: EvalContext): string {
  if (!isObj(a)) return short(a);
  if (isObj(a.functionCall)) return `call:${String(a.functionCall["@call"])}`;
  const e = isObj(a.event) ? a.event : {};
  let context: unknown = {};
  try {
    context = isObj(e.context) ? evaluate(e.context, ctx) : {};
  } catch (err) {
    return `${String(e.name)}!${(err as Error).message}`;
  }
  if (typeof e.name === "string" && !w.events.has(e.name)) w.events.set(e.name, { screen: w.screen, context }); // the first real button feeds the action run
  return `${String(e.name)}${short(context, 64)}`;
}

function children(w: Walk, list: unknown, scope: Scope, chain: readonly string[], pad: string) {
  if (Array.isArray(list)) return list.forEach((c) => node(w, c, scope, chain, pad));
  if (!isObj(list) || typeof list.componentId !== "string" || typeof list.path !== "string") return void (list != null && w.out.push(`${pad}children=${short(list)}`));
  const base = resolvePath(list.path, scope.base), items = base ? getAt(w.data, base) : undefined;
  const n = Array.isArray(items) ? Math.min(items.length, MAX_ROWS) : 0;
  w.out.push(`${pad}rows ${list.path} ×${n}`);
  let rest: string[] | undefined;
  for (let i = 0; i < n; i++) {
    const at = w.out.length, row: Scope = { base: [...base!, String(i)], index: i, parent: scope };
    node(w, list.componentId, row, chain, `${pad}  `);
    if (i >= ROWS) (rest ??= []).push(...w.out.splice(at)); // the rest are hashed, not printed
  }
  if (rest) w.out.push(`${pad}  … ${n - ROWS} more rows #${hash(rest.join("\n"))}`);
}

/** A collection (ADR 0040): its items as the renderer shows them (`item.view` per item, or its fields), then its actions as the first item would send them. */
function collection(w: Walk, def: ComponentDef, scope: Scope, chain: readonly string[], pad: string) {
  const item = def.item as JsonObject, path = String((def.children as JsonObject | undefined)?.path ?? "");
  if (typeof item.view === "string") children(w, { componentId: item.view, path }, scope, chain, pad);
  const base = resolvePath(path, scope.base), items = base ? getAt(w.data, base) : undefined, n = Array.isArray(items) ? Math.min(items.length, MAX_ROWS) : 0;
  if (typeof item.view !== "string") {
    w.out.push(`${pad}rows ${path} ×${n}`);
    const shown = (i: number) => Object.entries(item).map(([k, f]) => `${k}=${short((Array.isArray(f) ? f : [f]).map((x) => getAt(w.data, [...base!, String(i), String(isObj(x) ? x.field : x)])))}`).join(" ");
    if (n) w.out.push(`${pad}  item ${shown(0)}`);
    if (n > ROWS) w.out.push(`${pad}  … ${n - ROWS} more rows #${hash(Array.from({ length: n - ROWS }, (_, i) => shown(i + ROWS)).join("\n"))}`);
  }
  const acts = [...(isObj(def.primary) ? [["primary", def.primary]] : []), ...(Array.isArray(def.actions) ? def.actions.map((a) => ["action", a]) : []), ...(Array.isArray(def.bulk) ? def.bulk.map((a) => ["bulk", a]) : [])] as [string, JsonObject][];
  for (const [kind, a] of acts) {
    if (!n && kind !== "bulk") continue; // an empty list has no item to act on, as before: its rows' buttons never rendered
    const row: Scope = n && kind !== "bulk" ? { base: [...base!, "0"], index: 0, parent: scope } : scope, ctx: EvalContext = { data: w.data, scope: row, functions: utopiaCatalogSpec.functions, locale: "en-US" };
    w.out.push(`${pad}${kind} ${short(tryEvaluate(a.label, ctx))} action=${action(w, a.action, ctx)}`);
  }
}

/** One screen as it opens on `data`. The only place that reads a surface's components (swap point for a new processor). */
function screen(rt: AppRuntime, id: string, data: unknown, events: Walk["events"]): string[] {
  const s = rt.processor.getSurface(id);
  if (!s) return [`  (no surface ${id})`];
  const w: Walk = { comps: s.components, data, out: [], events, screen: id };
  node(w, "root", ROOT_SCOPE, [], "  ");
  return w.out;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Data: what changed between two data models, path by path.

function delta(a: unknown, b: unknown, path = "", out: string[] = []): string[] {
  if (stable(a) === stable(b)) return out;
  if (isObj(a) && isObj(b)) for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) delta(a[k], b[k], `${path}/${k}`, out);
  else if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) a.forEach((x, i) => delta(x, b[i], `${path}/${i}`, out));
  else out.push(`${path || "/"} = ${short(b)}`);
  return out;
}
const own = (d: JsonObject) => { const { $apps: _, ...rest } = d; return rest; };

// ---------------------------------------------------------------------------------------------------------------------------------
// Args: what a caller would send each action.

const SAMPLE: Record<string, unknown> = { text: "Sample", longtext: "Line one\nLine two", number: 3, choice: "A", bool: true, date: "2026-03-14", image: "data:image/png;base64,iVBORw0KGgo=", url: "https://example.com" };
const eventArgs = (ops: unknown) => [...new Set([...JSON.stringify(ops ?? null).matchAll(/\$event\/(\w+)/g)].map((m) => m[1]))].filter((a) => a !== "item" && a !== "index");

/** Shared data an app reads from other apps (`uses`), from those apps' starting data in the catalog. */
const linkedFor = (pkg: UtopiaPackage, byId: (id: string) => UtopiaPackage | undefined) => () => {
  const out: Record<string, Record<string, unknown>> = {};
  for (const u of pkg.utopia.uses ?? []) {
    const [app, key] = String(u).split("/"), p = byId(app);
    if (p && key) (out[app] ??= {})[key] = initialData(p)[key] ?? null;
  }
  return out as JsonObject;
};

// ---------------------------------------------------------------------------------------------------------------------------------
// Expressions: every outermost `@call` an app has (screens, computed values, actions), evaluated at the root against its data.

export function calls(v: unknown, out: Map<string, unknown> = new Map(), inCall = false): Map<string, unknown> {
  if (Array.isArray(v)) v.forEach((x) => calls(x, out, inCall));
  else if (isObj(v)) {
    const here = "@call" in v;
    if (here && !inCall) out.set(stable(v), v);
    for (const x of Object.values(v)) calls(x, out, inCall || here);
  }
  return out;
}
/** Every function name used inside a value (nested calls too). */
export const fnNames = (v: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => fnNames(x, out));
  else if (isObj(v)) { if (typeof v["@call"] === "string") out.add(v["@call"]); Object.values(v).forEach((x) => fnNames(x, out)); }
  return out;
};

// ---------------------------------------------------------------------------------------------------------------------------------

export type Counts = { screens: number; nodes: number; actions: number; headless: number; expressions: number };

/** The whole golden for one app. Runs inside a fixed clock and seed, so it is the same on every run and in any order. */
export function golden(pkg: UtopiaPackage, byId: (id: string) => UtopiaPackage | undefined, counts: Counts): Promise<string> {
  return frozen(AT, async () => {
    const id = pkg.utopia.id, out: string[] = [`# ${id} — ${pkg.name}`], linked = pkg.utopia.uses?.length ? linkedFor(pkg, byId) : undefined;
    const toasts: string[] = [];
    const runtime = (saved?: JsonObject, p = pkg) => {
      const dev = fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors);
      const rt = new AppRuntime(p, saved, { toast: (m) => toasts.push(m), ask: async (q) => (/JSON/.test(q) ? '["AI says hi"]' : "AI says hi"), native: dev.native, linked });
      return { rt, dev };
    };

    // 1. data: starting data, save, reload, a partial save, a migration
    const { rt: rt0 } = runtime(), start = own(rt0.data);
    out.push("", "## data", `start #${hash(stable(start))} ${Object.entries(start).map(([k, v]) => `${k}:${Array.isArray(v) ? `[${v.length}]` : typeof v}`).join(" ")}`);
    for (const [path] of Object.entries(pkg.utopia.computed ?? {})) out.push(`computed ${path} = ${short(getAt(rt0.data, resolvePath(path) ?? []))}`);
    const install = () => (library.install(pkg, ""), library.grant(id));
    install();
    library.save(id, start);
    const back = library.data(id), { rt: rt1 } = runtime(back);
    out.push(`reload ${stable(back) === stable(start) ? "same" : delta(start, back).join("; ")}; reopen ${stable(own(rt1.data)) === stable(start) ? "same" : delta(start, own(rt1.data)).join("; ")}`);
    const first = Object.keys(start).find((k) => !k.startsWith("$"));
    if (first) {
      const { [first]: _, ...partial } = start, { rt } = runtime(partial as JsonObject);
      out.push(`without /${first}: ${stable(own(rt.data)) === stable(start) ? "filled" : delta(start, own(rt.data)).join("; ")}`);
    }
    const v1: UtopiaPackage = { ...pkg, utopia: { ...pkg.utopia, dataVersion: 1, migrations: { 1: [{ set: "/$golden", to: { "@call": "length", args: { value: Object.keys(start).join() } } }] } } as UtopiaPackage["utopia"] };
    const { rt: m } = runtime(start, v1);
    out.push(`migrate 0→1: ${delta(start, own(m.data)).join("; ") || "none"}${m.failures.length ? ` failures=${short(m.failures)}` : ""}`);
    const { rt: m2 } = runtime({ ...start, $version: 2 }, v1);
    out.push(`newer data kept: ${stable(own(m2.data).$version)}`);
    library.remove(id);
    install();
    const listed = new Map(registryActions(id).map((a) => [a.action, a])); // the registry reads what is installed
    library.remove(id);

    // 2. screens: every surface on the starting data
    const events: Walk["events"] = new Map();
    for (const s of surfaces(pkg)) {
      const lines = screen(rt0, s, rt0.data, events);
      counts.screens++;
      counts.nodes += lines.length;
      out.push("", `## screen ${s}`, ...lines);
    }
    if (rt0.errors.length || rt0.failures.length) out.push("", `open errors=${short(rt0.errors.map((e) => e.message), 400)} failures=${short(rt0.failures, 400)}`);

    // 3. actions: each on a fresh copy, sent what its first button sends, else typed sample args; then the headless path for callable ones
    out.push("", "## actions");
    for (const name of Object.keys(pkg.utopia.actions ?? {}).sort()) {
      const button = events.get(name), reg = listed.get(name);
      const typed = Object.fromEntries((reg?.args ?? eventArgs(pkg.utopia.actions?.[name]).map((a) => ({ name: a, type: "text" }))).map((a) => [a.name, SAMPLE[a.type] ?? "Sample"]));
      const event = (button?.context as Record<string, unknown>) ?? (reg ? validate(id, name, typed) ?? {} : typed);
      const { rt, dev } = runtime();
      if (button) rt.stack = [button.screen];
      const before = own(rt.data), from = rt.current;
      toasts.length = 0;
      await rt.onAction({ version: A2UI_VERSION, action: { name, surfaceId: rt.current, sourceComponentId: "golden", timestamp: new Date().toISOString(), context: event } });
      counts.actions++;
      const d = delta(before, own(rt.data)), bits = [
        rt.current !== from && `→${rt.current}`,
        toasts.length && `toast=${short(toasts, 120)}`,
        dev.calls.length && `native=${short(dev.calls, 160)}`,
        rt.failures.length && `failed=${short(rt.failures, 200)}`,
        rt.errors.length && `errors=${short(rt.errors.map((e) => e.message), 200)}`,
      ].filter(Boolean);
      out.push(`${name} ${button ? "button" : reg ? "args" : "event"}=${short(event, 80)}${bits.length ? ` ${bits.join(" ")}` : ""}`, ...d.map((x) => `  ${x}`));
      if (!reg) continue;
      install();
      resetBudgets(); // the per-minute call budget is in memory and the clock stands still: each run starts a fresh minute
      const ran = await runHeadless(id, name, validate(id, name, typed) ?? {}), after = library.data(id);
      counts.headless++;
      out.push(`  headless ${ran.ok ? "ok" : "refused"} ${short(ran.text, 80)}${after ? ` ${delta(start, after).length ? `#${hash(delta(start, after).join("\n"))}` : "unchanged"}` : ""}`);
      library.remove(id);
    }

    // 4. expressions: every outermost call, at the root, against the starting data and an empty event
    const all = calls([pkg.messages, pkg.utopia.computed ?? {}, pkg.utopia.actions ?? {}]);
    out.push("", `## expressions ×${all.size}`);
    const ctx: EvalContext = { data: { ...rt0.data, $event: {} }, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions, locale: "en-US" };
    for (const [, expr] of [...all].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      let r: string;
      try {
        r = short(evaluate(expr, ctx), 64);
      } catch (e) {
        r = `! ${[...(e as Error).message].slice(0, 80).join("")}`;
      }
      counts.expressions++;
      out.push(`${short(expr, 60)} → ${r}`);
    }
    return `${out.join("\n")}\n`;
  }, SEED);
}
