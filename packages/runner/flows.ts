// @ts-expect-error json-logic-js ships no types
import jsonLogic from "json-logic-js";
import { ROOT_SCOPE, evaluate, toBoolean, type Json, type JsonObject } from "@utopia/a2ui";
import { inbound, open, startChannel, USER, type Msg } from "@utopia/sync/channel";
import { accountOf, builtIn, parseTarget, runAs, watchOnce, workflowTargets } from "@utopia/runtime/connectors";
import { library } from "@utopia/util/libraryPort";
import { native, net, onNet, onPower, power } from "@utopia/device/device";
import { drainCrossings, syncPlaces } from "./geofence";
import { run as runCap } from "@utopia/runtime/capabilities";
import { told } from "./headless";
import { newId } from "@utopia/util/id";
import { log } from "@utopia/net/log";
import { cast, changed, fill, stamp } from "@utopia/util/rules";
import { acceptsOf, initialData, needsScreen, scheduleOf, utopiaCatalogSpec } from "@utopia/runtime/package";
import { actionName, lastDue, runDue, startSchedules } from "./schedule";
import { applyYaml, flowsYaml, fromAutomation, isAutomation } from "./automation";
import { drainHooks, hookAddress } from "./webhooks";
import { makeLedger } from "./runs";
import { runDeviceJobs } from "@utopia/runtime/jobs/device";
import { Meter, adopt, allow, approve, held, irreversible, needs, revoke, standing } from "@utopia/net/guard";
import { firstRun, explain, finish, labelOf, newTrace, retry, type Trace } from "./trace";
import { netFetch } from "@utopia/net/fetch";
import { OS_WHENS } from "@utopia/device/osModes";
import { tryParse } from "@utopia/util/json";
const fetch = netFetch("flow", { kind: "flow" });

/**
 * Workflows are written in Home Assistant's automation format (automation.ts, docs/guide/workflows.md): `alias`, `id`, `mode`, `triggers`, `conditions`,
 * `actions`. Each is turned into the rules below, one per trigger, so there is one engine; the rules below also still work as they are.
 * A trigger can also be data: `when: "template"` polls a connector op or an https address (`poll: {use | url, every}`) and fires when `value_template`
 * (JsonLogic over {value, now}) turns true.
 *
 * Workflows are plain data in the Workflows app: {"flows": [{id, name, when, on: "app/list", then: "app/list" | "notify" | "speak" | "connector:<account>/<op>", run, set, item: {field: "… {field} …"}, text, enabled}]}.
 * `when` says what starts it: an item `added` to `on` (the default), `changed` (only `field`, and only to `is`, if given) or `removed`; or
 * something outside a save: `time` (`every`, `at`, `days`, as an app's schedule), `battery` (`below` or `above` a percent, `charging` true or false),
 * `network` (`is`: "online", "offline" or "wifi"), `place` (`lat`, `lng`, `radius` in metres, `on`: "arrive" or "leave"; phones only, geofence.ts),
 * and any kind added with addWhen(). Those fire on crossing, not on every reading.
 * From outside: `connector` (`use`: "<account>/<op>" of an op with `watch`, `args` its arguments) fires once per new item it lists;
 * `webhook` fires once per JSON posted to this device's address on your relay (webhooks.ts), only those whose `field` is `is` when given.
 * Then the shell adds an item to `then` (or notifies / speaks, or calls a connector: connectors.ts, its arguments from `item`), filling {field}
 * from the item; `set` changes fields of the item that started it; `run: "<app>/<action>"` runs an app's action headless (headless.ts), the item as its $event.
 * With no `item`, the two lists' `accepts` say which fields carry its text, url, file and date.
 * Every app involved must be opted in (Settings → Your data), so nothing moves between apps unless you said so.
 *
 * On the data channel (channel.ts, docs/design/channel.md) a rule is a subscription: `topic` ("tasks.tasks", the same as `on: "tasks/tasks"`;
 * or any other topic with `when: "event"`, such as "timer.done" or "command.reset_app"), `if` a condition over {item, before}
 * (JsonLogic: {"==": [{"var": "item.done"}, true]}; or the apps' own @path/@call expressions), then `steps` in order, each one's output feeding the next as {steps.1.id}: `run` an app's action (`args` its event),
 * `command` a shell command that takes nothing away, `then`/`set`/`item`/`text` as above, `delay` ("10m", "2h", "1d"), and `if` with
 * `do` and `else` (no delay inside). `device` is the one device it runs on, so synced devices never run it twice.
 */
export type Step = { then?: string; run?: string; command?: string; set?: Record<string, string>; item?: Record<string, string>; text?: string; title?: string; args?: Record<string, string>; delay?: string; if?: JsonObject | boolean; do?: Step[]; else?: Step[];
  variables?: JsonObject; stop?: string; error?: boolean; parallel?: Step[][]; repeat?: { count?: Json; while?: JsonObject | boolean; until?: JsonObject | boolean; for_each?: Json; do?: Step[] } };
export type Flow = {
  id: string; name?: string; when?: string; on?: string; field?: string; is?: string; every?: string; at?: string; days?: string[]; below?: number | ""; above?: number | ""; charging?: boolean | ""; lat?: number; lng?: number; radius?: number;
  then?: string; run?: string; set?: Record<string, string>; item?: Record<string, string>; text?: string; enabled?: boolean; use?: string; args?: Record<string, string>;
  topic?: string; if?: JsonObject | boolean; steps?: Step[]; device?: string;
  mode?: "single" | "restart" | "queued" | "parallel"; max?: number; tid?: string; every_minutes?: number; value_template?: JsonObject | boolean; poll?: { use?: string; args?: Record<string, string>; url?: string; every?: string };
  // as written in the automation format (automation.ts)
  alias?: string; trigger?: Json; triggers?: Json; condition?: Json; conditions?: Json; action?: Json; actions?: Json; variables?: JsonObject; initial_state?: boolean;
  from?: string; // where it came from when not made here ("catalog", a link, a synced device): it starts off until the person reviews it
  ui?: Json; // where an editor put things (the visual editor's blocks): the engine never reads it
};
type Row = JsonObject & { id?: string };
const SKIP = ["view", "ui", "draft", "stats"], ON = ["added", "changed", "removed"];
const kind = (f: Flow) => f.when ?? "added";
const REPLAYED = ["webhook", "connector"]; // from outside, so a delivery can come twice
/** This device, as a rule's `device` names it: made once, kept here, never synced. */
export const deviceId = () => {
  const ls = globalThis.localStorage, had = ls.getItem("utopia:deviceId");
  if (had) return had;
  const id = newId();
  ls.setItem("utopia:deviceId", id);
  return id;
};
const all = () => ((library.data("workflows")?.flows ?? []) as Flow[]).filter((f) => f && typeof f === "object");
/** The rules on, for this device, each with its source list as `on` ("tasks.tasks" → "tasks/tasks"). */
const rules = () => all().filter((f) => f.enabled !== false && f.initial_state !== false && (!f.device || f.device === deviceId()) && !held(f as never)).flatMap(expand).map(norm); // one waiting for review (from outside, or changed since approved) doesn't run
/** The workflows waiting for the person to review them: from outside, or changed since they approved. */
export const heldFlows = () => all().filter((f) => held(f as never));
/** A rule as the engine runs it: an automation becomes one rule per trigger (a broken one is logged and skipped). */
const expand = (f: Flow): Flow[] => {
  if (!isAutomation(f)) return [f];
  try {
    return fromAutomation(f);
  } catch (e) {
    log("workflows", "workflow", `${f.alias || f.name || f.id}: ${(e as Error).message}`);
    return [];
  }
};
const norm = (f: Flow): Flow => (f.on || !f.topic || kind(f) === "event" ? f : { ...f, on: f.topic.replace(".", "/") });
jsonLogic.rm_operation("log"); // it would print a rule's data to the console
/** An object with one key that isn't @path/@call is JsonLogic; anything else is an app expression. */
const holds = (cond: unknown, data: unknown): boolean => {
  if (cond == null || cond === "") return true;
  if (jsonLogic.is_logic(cond) && !Object.keys(cond as object)[0].startsWith("@")) return jsonLogic.truthy(jsonLogic.apply(cond, data));
  return toBoolean(evaluate(cond, { data, scope: ROOT_SCOPE, functions: utopiaCatalogSpec.functions }));
};
let depth = 0; // a flow that feeds another flow is fine; a loop stops after a few hops
/** One run: which rule, on which item, and what happened. */
export type Run = { at: number; flow: string; item: string; ok: boolean; text: string; trace?: Trace; by?: string };
/** The last 100 runs, newest first. */
export const flowRuns = (): Run[] => {
  try {
    return JSON.parse(globalThis.localStorage.getItem("utopia:flowRuns") ?? "[]") as Run[];
  } catch {
    return [];
  }
};
/** Adds a run to the list in Your data: a rule's, or an app's schedule (`app` names it in the device log). */
const logRun = (r: Omit<Run, "at">, app = "workflows") => {
  if (!r.ok) log(app, "workflow", "run failed"); // successful runs are listed in Your data; the log keeps room for failures
  const at = Date.now();
  globalThis.localStorage.setItem("utopia:flowRuns", JSON.stringify([{ at, ...r }, ...flowRuns()].slice(0, 100)));
  if (r.by === "webhook") makeLedger(globalThis.localStorage).add({ at, ok: r.ok, source: "webhook", flow: r.flow, ...(!r.ok && { error: r.text }) }); // the run ledger lists webhook-fired runs beside the passes (K15)
};
const record = (f: Flow, item: Row, ok: boolean, text: string, tr?: Trace) => logRun({ by: kind(f), flow: f.name || f.id, item: String(item.title ?? item.name ?? item.text ?? item.id ?? ""), ok, text, ...(tr && { trace: finish(tr, f.steps?.length ?? 0) }) });
// a failure is recorded and sent to the inbox, never swallowed
const fail = (f: Flow, item: Row, e: unknown, tr?: Trace) => {
  const text = e instanceof Error ? e.message : String(e);
  record(f, item, false, text, tr);
  library.note({ app: "workflows", title: `${f.name || "Workflow"} failed`, body: text, src: { kind: "workflow" } });
};

const legacy = (f: Flow) => !!(f.then || f.run || (f.set && Object.keys(f.set).length) || !f.steps?.length);
const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** What a condition can look at: the item, what it was before, each step's output, the trigger's id, and the time (`now.time` "08:30", `now.date`, `now.weekday` "mon"). */
const facts = (f: Flow, item: Row, outs: unknown[] = [], before?: Row, now = Date.now()) => ({ item, before, steps: context(item, outs).steps, trigger: { id: f.tid }, now: { ...stamp(now), weekday: WEEK[new Date(now).getDay()] } });
/** A rule fires once for one item, if its `if` holds: recorded, and a failure sent to the inbox. Its `steps` run after, in order. */
function fire(f: Flow, item: Row, before?: Row) {
  const tr = newTrace();
  try {
    const seen = facts(f, item, [], before), hold = holds(f.if, seen);
    if (f.if !== undefined && (f.if as unknown) !== "") tr.ifs.push(explain(f.if, seen, hold)); // the values the condition looked at, kept on the run
    if (!hold || (REPLAYED.includes(kind(f)) && !firstRun(f.id, item, before))) return; // a hook or a connector item delivered twice within seconds (a second tab, a replay) runs once
  } catch (e) {
    return fail(f, item, e, tr);
  }
  if (!allow({ [`flow:${f.id}`]: [120, 2000], [`kind:${kind(f)}`]: [300, 5000] })) return record(f, item, true, "Skipped: too many runs just now", tr); // loops and storms can't run away
  depth++;
  try {
    const said = legacy(f) ? act(f, item, false, (e) => fail(f, item, e, tr)) : "";
    if (!f.steps?.length) record(f, item, true, said, tr);
    else start(f, item, said, tr);
  } catch (e) {
    fail(f, item, e, tr);
  } finally {
    depth--;
  }
}
class Stop extends Error {}
const meters = new WeakMap<Trace, Meter>();
const baseId = (f: Flow) => f.id.split("#")[0];
/** The data of every app a rule names, before it runs: a run that fails halfway puts them back, so nothing is left half done. */
const snapshot = (f: Flow) => needs(f as never).apps.filter((a) => library.get(a)).map((a) => [a, JSON.stringify(library.data(a) ?? null)] as const);
/** Puts the snapshot back after a failure (only for what changed, and not after a step that can't be undone); what it replaced is kept under Workflows undo. */
function rollBack(f: Flow, was: ReturnType<typeof snapshot>): string {
  if (needs(f as never).irreversible.length) return "";
  const undone = was.filter(([a, json]) => JSON.stringify(library.data(a) ?? null) !== json);
  if (!undone.length) return "";
  const keep = read<{ at: number; flow: string; app: string; data: unknown }[]>("utopia:flowUndo", []);
  globalThis.localStorage.setItem("utopia:flowUndo", JSON.stringify([...undone.map(([app]) => ({ at: Date.now(), flow: f.name || f.id, app, data: library.data(app) ?? null })), ...keep].slice(0, 10)));
  for (const [a, json] of undone) { library.save(a, (JSON.parse(json) ?? {}) as never); told(a); }
  return ` · Everything it changed was put back (${undone.map(([a]) => a).join(", ")})`;
}
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(globalThis.localStorage.getItem(k) ?? "") as T; } catch { return d; } };
/** What the last failed workflows changed before they were put back, newest first: the person can copy any of it back. */
export const flowUndo = () => read<{ at: number; flow: string; app: string; data: unknown }[]>("utopia:flowUndo", []);
const live = new Map<string, { n: number; gen: number; tail: Promise<unknown> }>();
/** One run of a rule's steps, as its `mode` allows: single (an automation's default) skips it while one is going, restart ends the one going, queued waits for it, parallel runs beside it (`max` at most, 10 if not said). Rules with no mode always run. */
function start(f: Flow, item: Row, said: string, tr: Trace) {
  const s = live.get(f.id) ?? { n: 0, gen: 0, tail: Promise.resolve() };
  live.set(f.id, s);
  if (f.mode === "restart") (s.gen++, writeLater(later().filter((l) => l.flow !== f.id)));
  const mine = s.gen, alive = () => s.gen === mine;
  if (f.mode && (f.mode === "single" ? s.n : f.mode !== "restart" && s.n >= Math.max(1, f.max ?? 10))) return record(f, item, true, f.mode === "single" ? "Skipped: still running" : "Skipped: too many running", tr);
  s.n++;
  meters.set(tr, new Meter());
  const was = snapshot(f), go = () => runSteps(f, f.steps!, item, [], 0, alive, tr).catch((e) => { throw e instanceof Stop ? e : Object.assign(e instanceof Error ? e : new Error(String(e)), { message: `${e instanceof Error ? e.message : e}${rollBack(f, was)}` }); }).finally(() => s.n--), p = f.mode === "queued" ? s.tail.then(go) : go();
  s.tail = p.catch(() => undefined);
  void p.then((r) => record(f, item, true, [said, ...r].filter(Boolean).join(" · "), tr), (e) => (e instanceof Stop ? record(f, item, true, `Stopped${e.message ? `: ${e.message}` : ""}`, tr) : fail(f, item, e, tr)));
}

/** The steps from `from` on: each one's output is {steps.N} for the ones after it. A `delay` keeps the rest for later (drained each check). A rule that `alive` says was restarted stops. */
async function runSteps(f: Flow, list: Step[], item: Row, outs: unknown[], from = 0, alive = () => true, tr: Trace = newTrace(), lead = true): Promise<string[]> {
  const said: string[] = [];
  for (let i = from; i < list.length && alive(); i++) {
    const s = list[i] ?? {}, ctx = context(item, outs);
    meters.get(tr)?.tick(); // a run has a step and time budget
    if (lead) tr.top = i + 1;
    if (s.delay) {
      const ms = span(s.delay);
      writeLater([...later(), { flow: f.id, at: Date.now() + ms, item, outs, next: i + 1 }]);
      said.push(`Waiting ${s.delay}`);
      return said;
    }
    if (s.variables) { // later steps (and conditions) read them as {name}, like the item's own fields
      item = { ...item, ...Object.fromEntries(Object.entries(s.variables).map(([k, x]) => [k, typeof x === "string" ? fill(x, ctx) : x])) } as Row;
      outs.push(null);
      continue;
    }
    if (s.stop !== undefined) throw s.error ? new Error(s.stop || "Stopped") : new Stop(s.stop);
    if (s.parallel) {
      const got = await Promise.all(s.parallel.map((b) => runSteps(f, noDelay(b), item, [...outs], 0, alive, tr, false)));
      outs.push(null);
      said.push(...got.flat());
      continue;
    }
    if (s.repeat) {
      said.push(...(await loop(f, s.repeat, item, outs, alive, tr)));
      outs.push(null);
      continue;
    }
    if (s.if !== undefined) {
      const sub = [...outs], seen = facts(f, item, outs), hold = holds(s.if, seen);
      tr.ifs.push(explain(s.if, seen, hold));
      const got = await runSteps(f, branch(f, s, item, outs), item, sub, 0, alive, tr, false);
      outs.push(sub.length > outs.length ? sub[sub.length - 1] : null);
      said.push(...got);
      continue;
    }
    const out: { v?: unknown } = {}, label = labelOf(s as Record<string, unknown>);
    try {
      const text = await retry(() => step(f, s, ctx, out)); // a network that blinks gets two more tries (1 s, 4 s)
      tr.steps.push({ n: tr.steps.length + 1, label, status: "done", text });
      said.push(text);
    } catch (e) {
      tr.steps.push({ n: tr.steps.length + 1, label, status: "failed", text: e instanceof Error ? e.message : String(e) });
      throw e;
    }
    outs.push(out.v ?? null);
  }
  return said;
}
/** `repeat`: `count` times, or `for_each` item of a list (given, or the dotted name of one: "steps.1.items"), `while` its condition holds or `until` it does; 100 at most. {repeat.index} and {repeat.item} say where it is. */
async function loop(f: Flow, r: NonNullable<Step["repeat"]>, item: Row, outs: unknown[], alive: () => boolean, tr: Trace) {
  const body = noDelay(r.do ?? []), src = typeof r.for_each === "string" ? r.for_each.split(".").reduce<unknown>((o, k) => (o as Row | undefined)?.[k], context(item, outs)) : r.for_each;
  const each = r.for_each === undefined ? undefined : Array.isArray(src) ? src : [], n = Math.min(each ? each.length : r.count === undefined ? Infinity : Number(fill(r.count, item)) || 0, 100), said: string[] = [];
  for (let i = 0; i < n && alive(); i++) {
    const it = { ...item, repeat: { index: i + 1, first: i === 0, last: i === n - 1, item: each?.[i] ?? null } } as Row;
    if (r.while !== undefined && !holds(r.while, facts(f, it, outs))) break;
    said.push(...(await runSteps(f, body, it, [...outs], 0, alive, tr, false)));
    if (r.until !== undefined && holds(r.until, facts(f, it, outs))) break;
  }
  return said;
}
const context = (item: Row, outs: unknown[]): Row => ({ ...item, steps: Object.fromEntries(outs.map((o, j) => [j + 1, o])) as JsonObject });
const delays = (l: Step[] = []): boolean => l.some((x) => x?.delay || delays(x?.do) || delays(x?.else) || delays(x?.repeat?.do) || x?.parallel?.some(delays));
const noDelay = (l: Step[]) => {
  if (delays(l)) throw new Error("A delay can't sit inside an if, choose, repeat or parallel: put it before.");
  return l;
};
const branch = (f: Flow, s: Step, item: Row, outs: unknown[]) => noDelay((holds(s.if, facts(f, item, outs)) ? s.do : s.else) ?? []);
const span = (d: string) => {
  const m = /^(\d+)\s*(s|m|h|d)$/.exec(String(d).trim()), n = m ? Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2] as "s"] : NaN;
  if (!(n > 0)) throw new Error(`"${d}" isn't a delay: say 30s, 10m, 2h or 1d.`);
  return n;
};
type Later = { flow: string; at: number; item: Row; outs: unknown[]; next: number };
const LATER = "utopia:flowLater";
const later = (): Later[] => { try { return JSON.parse(globalThis.localStorage.getItem(LATER) ?? "[]") as Later[]; } catch { return []; } };
const writeLater = (l: Later[]) => (l.length ? globalThis.localStorage.setItem(LATER, JSON.stringify(l)) : globalThis.localStorage.removeItem(LATER));
/** Delayed steps that came due: the rest of their rule, once each (a rule since removed or edited away drops them). */
function drainLater(now: number) {
  const due = later().filter((l) => l.at <= now);
  if (!due.length) return;
  writeLater(later().filter((l) => l.at > now));
  for (const l of due) {
    const f = rules().find((r) => r.id === l.flow);
    if (f?.steps) { const tr = newTrace(); void runSteps(f, f.steps, l.item, l.outs, l.next, undefined, tr).then((s) => record(f, l.item, true, s.join(" · "), tr), (e) => fail(f, l.item, e, tr)); }
  }
}

/** One step for one item (dry: what it would do). `out.v` is what the next steps read as {steps.N}: the item added or changed, or the run's result. */
async function step(f: Flow, s: Step, item: Row, out: { v?: unknown }): Promise<string> {
  if (s.command) {
    const { commandOf, command } = await import("../../src/shell/commands"), c = commandOf(s.command);
    if (!c) throw new Error(`No command ${s.command}`);
    if (c.destructive) throw new Error(`${c.title} takes something away, so a workflow can't run it: only you can.`);
    const r = await command(s.command, Object.fromEntries(Object.entries(s.args ?? {}).map(([k, v]) => [k, fill(v, item)])));
    if (!r.ok) throw new Error(r.text);
    out.v = { ok: true, text: r.text };
    return r.text;
  }
  const own = standing((all().find((x) => x.id === baseId(f)) ?? f) as never);
  if (s.then && irreversible(s.then) && !own) throw new Error(`${s.then} can't be undone, and this workflow isn't allowed to do it unasked: approve it in Workflows first.`);
  if (s.run) {
    const what = runnable(s.run), [app, action] = s.run.split("/");
    depth++;
    try {
      const r = await runCap({ cap: `${app}.${action}`, args: s.args ? Object.fromEntries(Object.entries(s.args).map(([k, v]) => [k, fill(v, item)])) : item, caller: { kind: "flow", id: f.id }, standing: own });
      if (!r.ok) throw new Error(r.text);
      out.v = { ok: true, text: r.text };
    } finally {
      depth--;
    }
    return `Ran ${what}`;
  }
  return plain(f, s, item, false, out);
}
/** A step that adds to a list, notifies, speaks, calls a connector (`then`) or changes the item (`set`), as a rule's own fields do. */
const plain = (f: Flow, s: Step, item: Row, dry: boolean, out: { v?: unknown } = {}) => {
  const g: Flow = { ...f, name: s.title ? fill(s.title, item) : f.name, then: s.then, set: s.set, item: s.item, text: s.text, run: undefined };
  return s.set && Object.keys(s.set).length ? setStep(g, item, dry, out) : thenStep(g, item, dry, undefined, out);
};


/**
 * One message on the channel: the rules subscribed to its topic. A list's message fires the rules on it for each item added, changed or
 * removed; any other topic fires its `when: "event"` rules once, the message's data as the item. A sync never saves this way, so synced
 * changes fire nothing. The topic's app must be opted in to workflows (a command's or a webhook's needs nothing more).
 */
export function onTopic(m: Msg) {
  const o = m.topic.slice(0, m.topic.indexOf("."));
  if (depth > 3 || !(o === "command" || o === "webhook" || library.flows(o))) return;
  const on = m.topic.replace(".", "/"), key = on.slice(o.length + 1), pkg = library.get(o);
  for (const f of rules()) {
    if (kind(f) === "event") { if (f.topic === m.topic || (f.topic?.endsWith(".*") && m.topic.startsWith(f.topic.slice(0, -1)))) fire(f, rowOf(m.data)); continue; }
    if (!ON.includes(kind(f)) || f.on !== on || !Array.isArray(m.data)) continue;
    const was = (m.before ?? (pkg ? initialData(pkg)[key] : undefined) ?? []) as Row[]; // never saved yet: its sample items aren't "new"
    const old = new Map((Array.isArray(was) ? was : []).map((i) => [i?.id, i]));
    const now = (m.data as Row[]).filter((i) => i && typeof i === "object"), ids = new Set(now.map((i) => i.id));
    const hit = kind(f) === "removed" ? [...old.values()].filter((i) => i && typeof i === "object" && !ids.has(i.id))
      : kind(f) === "changed" ? now.filter((i) => old.has(i.id) && changed(f, old.get(i.id)!, i))
      : now.filter((i) => !old.has(i.id));
    hit.forEach((item) => fire(f, item, kind(f) === "changed" ? old.get(item.id) : undefined));
  }
}
/** A save as the channel publishes it, one message per list (tests and callers without the channel running). */
export function runFlows(id: string, before: JsonObject | undefined, after: JsonObject) {
  for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after)])) if (!k.startsWith("$") && JSON.stringify(before?.[k]) !== JSON.stringify(after[k])) onTopic({ topic: `${id}.${k}`, from: id, data: after[k] ?? null, before: before?.[k] });
}

/**
 * A `when` that isn't a save (time; battery, network, place… add their own with addWhen): `read` what it watches once per check (null: can't tell
 * here, so nothing changes), `test` one rule against it with what that rule noted last time. A rule seen for the first time only notes, so it fires on
 * a change, never on what already was. `listen` (optional) calls a check when what it watches changes while Utopia runs, and returns what stops it.
 * `each`: read once per rule (what it reads depends on the rule, which it gets with its note). `events`: what it reads is gone once read
 * (a queue), so a rule fires on its first check too. `fire` may be a list: one firing each.
 */
export type When = {
  read: (now: number, f: Flow, was: never) => unknown;
  test: (f: Flow, seen: never, was: never, now: number) => { fire?: Row | Row[]; note: unknown };
  listen?: (check: () => void) => () => void;
  each?: boolean;
  events?: boolean;
};
const whens: Record<string, When> = {};
export const addWhen = (k: string, w: When) => void (whens[k] = w);
Object.entries(OS_WHENS).forEach(([k, w]) => addWhen(k, w)); // wifi, bluetooth, focus (device/osModes.ts)
const NOTED = "utopia:flowWhen"; // an outside trigger's templates can also use {date} and {time} when it fired (stamp)
const noted = (): Record<string, unknown> => {
  try {
    return JSON.parse(globalThis.localStorage.getItem(NOTED) ?? "{}") ?? {};
  } catch {
    return {};
  }
};
let queue = Promise.resolve();
/** Checks every rule whose `when` isn't a save, one check at a time: at start, back in the foreground, each minute, when a listener hears a change, and in a background run. */
export const checkWhens = (now = Date.now()) => (queue = queue.then(() => checkNow(now)).catch(() => undefined));
async function checkNow(now: number) {
  drainLater(now);
  const last = noted(), next: Record<string, unknown> = {}, seen = new Map<string, unknown>(), due: [Flow, Row][] = [];
  for (const f of rules().filter((r) => whens[kind(r)])) {
    const w = whens[kind(f)], k = `${f.id}\n${JSON.stringify(f)}`, by = w.each ? k : kind(f); // an edited rule starts again
    if (!seen.has(by)) seen.set(by, await Promise.resolve().then(() => w.read(now, f, last[k] as never)).catch(() => null));
    const v = seen.get(by);
    if (v == null) {
      if (k in last) next[k] = last[k]; // can't tell here: nothing changed
      continue;
    }
    const t = w.test(f, v as never, last[k] as never, now);
    next[k] = t.note;
    if (t.fire && (k in last || w.events)) for (const x of [t.fire].flat()) due.push([f, { ...stamp(now), ...x }]);
  }
  if (JSON.stringify(next) !== JSON.stringify(last)) globalThis.localStorage.setItem(NOTED, JSON.stringify(next)); // noted before firing, so another tab doesn't fire it too
  due.forEach(([f, item]) => fire(f, item));
}

// time: once each time it comes due, never a backlog (as an app's schedule); notes when it last fired
addWhen("time", {
  read: (now) => now,
  test: (f, _, was: number | undefined, now) => {
    const s = scheduleOf({ ...f, run: f.id }), go = was !== undefined && !!s && lastDue(s, now) > was;
    return { fire: go ? {} : undefined, note: was === undefined || go ? now : was };
  },
});

// battery and network: fire on crossing into the state the rule names (and again only after leaving it), noting whether it held
const num = (v: unknown) => (v === "" || v == null || !Number.isFinite(Number(v)) ? undefined : Number(v));
const crossed = (holds: boolean, was: boolean | undefined, item: Row) => ({ note: holds, fire: holds && was === false ? item : undefined });
addWhen("battery", {
  read: () => power(),
  test: (f, p: { level: number; charging: boolean }, was: boolean | undefined) => {
    const below = num(f.below), above = num(f.above), plugged = typeof f.charging === "boolean" ? f.charging : undefined;
    const holds = (below !== undefined || above !== undefined || plugged !== undefined) && (below === undefined || p.level < below) && (above === undefined || p.level > above) && (plugged === undefined || p.charging === plugged);
    return crossed(holds, was, { level: p.level, charging: p.charging });
  },
  listen: (check) => onPower(check),
});
addWhen("network", {
  read: () => net(),
  test: (f, n: { online: boolean; wifi: boolean }, was: boolean | undefined) => crossed(f.is === "offline" ? !n.online : f.is === "wifi" ? n.online && n.wifi : n.online, was, n),
  listen: (check) => onNet(check),
});

// from outside: an item as a rule's templates see it: its plain fields, plus {title} and {url} where the service names them otherwise, and {json}, all of it
const str = (...v: unknown[]) => String(v.find((x) => typeof x === "string" || typeof x === "number") ?? "");
const rowOf = (x: unknown): Row => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return { text: str(x) || JSON.stringify(x) };
  const o = x as Record<string, unknown>, props = Object.values((o.properties ?? {}) as Record<string, { type?: string; title?: { plain_text?: string }[] }>);
  const notion = props.find((p) => p?.type === "title")?.title?.map((t) => t.plain_text ?? "").join(""); // a Notion page's title property
  return { ...Object.fromEntries(Object.entries(o).filter(([, v]) => v === null || typeof v !== "object")) as Row, title: str(o.title, o.summary, o.name, notion, o.identifier), url: str(o.url, o.html_url, o.htmlLink), json: JSON.stringify(o) };
};
// connector: polls the op at most every 5 minutes per rule (and at once on open); notes the last 200 ids it saw and fires for the others, 20 at most at a time
const polled = new Map<string, number>(), POLL = 5 * 60_000;
addWhen("connector", {
  each: true,
  read: (now, f, was: { at?: number } | undefined) => {
    const k = JSON.stringify(f);
    if (!f.use || now - (polled.get(k) ?? -Infinity) < POLL) return null;
    polled.set(k, now);
    return watchOnce(f.use, f.args ?? {}, was?.at, (a) => library.get(a)?.utopia.connectors).catch((e: Error) => {
      log("workflows", "workflow", `${f.name || f.id}: ${e.message}`);
      throw e;
    });
  },
  test: (_, rows: { id: string; item: unknown }[], was: { ids?: string[] } | undefined, now) => {
    const old = new Set(was?.ids ?? []);
    return { note: { at: now, ids: [...new Set([...rows.map((r) => r.id), ...old])].slice(0, 200) }, fire: rows.filter((r) => !old.has(r.id)).slice(0, 20).map((r) => ({ ...rowOf(r.item), id: r.id })) };
  },
});
// webhook: what was posted to this device's address since the last check (the relay forgets it once drained), each once
addWhen("webhook", {
  events: true,
  read: async () => { const posted = await drainHooks(); posted?.forEach(hookToChannel); if (posted?.length) await runDeviceJobs(posted.map((p) => ({ kind: "webhook" as const, text: JSON.stringify(p) }))); return posted; }, // durable jobs hear it too (ADR 0065)
  test: (f, posted: unknown[]) => ({ note: 0, fire: posted.map(rowOf).filter((r) => !f.field || (f.is ? str(r[f.field]) === f.is : r[f.field] != null)) }),
});
/** A posted JSON that names a `topic` also goes on the channel, but only an event topic of an app switched on for workflows (channel.ts inbound). */
const hookToChannel = (posted: unknown) => {
  const t = (posted as { topic?: unknown })?.topic;
  if (typeof t === "string") try { inbound("webhook", t, posted, library.flows); } catch (e) { log("workflows", "workflow", (e as Error).message); }
};
// place: the geofence task (geofence.ts) leaves each arrive/leave crossing in a queue; a rule fires for its own region, that way (once each)
addWhen("place", {
  events: true,
  read: async () => { const c = drainCrossings(); if (c.length) await runDeviceJobs(c.map((x) => ({ kind: "location" as const, ...x }))); return c; }, // durable jobs hear each crossing too (ADR 0065)
  test: (f, crossings: { id: string; type: string }[]) => ({ note: 0, fire: crossings.filter((c) => c.id === f.id && c.type === (f.on === "leave" ? "leave" : "arrive")).map(() => ({})) }),
});

// time_pattern: every N minutes (`every_minutes`, from an automation's `minutes: "/N"`), once per period passed, never a backlog
addWhen("time_pattern", {
  read: (now) => now,
  test: (f, _, was: number | undefined, now) => {
    const p = Number(f.every_minutes) * MINUTE, b = p > 0 ? Math.floor(now / p) : undefined;
    return { note: b, fire: b !== undefined && was !== undefined && b > was ? {} : undefined };
  },
});

// template: a trigger defined as data (Home Assistant's template trigger). `poll` reads a connector op (`use`: "<account>/<op>", `args`) or an https
// address (`url`) every `every` (5m at least 1m), and `value_template` (JsonLogic or an app expression over {value, now}) is tested on what came
// back (with no `poll`, over the clock alone). It fires when it turns true, never while it stays true.
const MINUTE = 60_000, polledAt = new Map<string, number>();
const pollOnce = async (p: NonNullable<Flow["poll"]>): Promise<unknown> => {
  if (p.use) {
    const [key, op] = p.use.split("/");
    return runAs("workflows", await accountOf(key, (a) => library.get(a)?.utopia.connectors), op, p.args ?? {});
  }
  const u = new URL(String(p.url));
  if (u.protocol !== "https:") throw new Error("A poll reads an https address.");
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u.host} said ${r.status}`);
  const t = await r.text();
  if (t.length > 1e6) throw new Error(`${u.host} sent more than 1 MB`);
  return tryParse(t, t);
};
addWhen("template", {
  each: true,
  read: async (now, f) => {
    if (!f.poll) return { value: null };
    const k = JSON.stringify(f);
    if (now - (polledAt.get(k) ?? -Infinity) < Math.max(MINUTE, f.poll.every ? span(f.poll.every) : 5 * MINUTE)) return null;
    polledAt.set(k, now);
    return { value: await pollOnce(f.poll).catch((e: Error) => { log("workflows", "workflow", `${f.name || f.id}: ${e.message}`); throw e; }) };
  },
  test: (f, v: { value: unknown }, was: boolean | undefined, now) => {
    let on = false;
    try { on = holds(f.value_template, { value: v.value, item: rowOf(v.value), now: facts(f, {}, [], undefined, now).now }); } catch (e) { log("workflows", "workflow", `${f.name || f.id}: ${(e as Error).message}`); }
    return crossed(on, was, v.value == null ? {} : rowOf(v.value));
  },
});

/** Dry run: what the rule would do for the newest item in its source list (or right now, when it isn't about a list), without doing it. */
export function testFlow(rule: Flow): { ok: boolean; text: string } {
  if (!isAutomation(rule)) return testOne(rule);
  try {
    const got = fromAutomation(rule).map(testOne);
    return { ok: got.every((g) => g.ok), text: got.map((g) => g.text).join(" | ") };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
}
const testOne = (rule: Flow): { ok: boolean; text: string } => {
  const f = norm(rule);
  const list = ON.includes(kind(f));
  if (!list && kind(f) !== "event" && !whens[kind(f)]) return { ok: false, text: `This Utopia doesn't know when "${kind(f)}".` };
  const [app, key] = (f.on ?? "").split("/"), pkg = library.get(app);
  const items = ((pkg && key ? (library.data(app) ?? initialData(pkg))[key] : []) ?? []) as Row[];
  const rows = items.filter((i) => i && typeof i === "object"), at = (i: Row) => (typeof i.at === "string" ? i.at : "");
  const item = !list ? stamp(Date.now()) : rows.reduce<Row | undefined>((best, i) => (!best || at(i) > at(best) ? i : best), undefined) ?? rows[rows.length - 1]; // newest by its `at`; apps add at either end
  if (!item) return { ok: false, text: `No items in ${f.on || "the source list"} to try it on.` };
  try {
    if (!holds(f.if, facts(f, item))) return { ok: true, text: "Wouldn't run: its condition isn't met for this item" };
    return { ok: true, text: [legacy(f) ? act(f, item, true) : "", ...dry(f, f.steps ?? [], item)].filter(Boolean).join(" · ") };
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
};

/** The steps as a test run says them; output a later step reads ({steps.N}) is blank until it really runs. */
const dry = (f: Flow, list: Step[], item: Row): string[] => list.flatMap((s) => {
  if (s?.delay) return [`Would wait ${span(s.delay) && s.delay}`];
  if (s?.if !== undefined) return dry(f, branch(f, s, item, []), item);
  if (s?.variables) return [];
  if (s?.stop !== undefined) return [`Would stop${s.stop ? `: ${s.stop}` : ""}`];
  if (s?.repeat) return dry(f, noDelay(s.repeat.do ?? []), item);
  if (s?.parallel) return s.parallel.flatMap((b) => dry(f, noDelay(b), item));
  if (s?.command) return [`Would run the command ${s.command}`];
  if (s?.run) return [`Would run ${runnable(s.run)}`];
  return [plain(f, s ?? {}, item, true)];
});

/** The rule's steps for one item, in order: `then`, `set`, `run`. A rule with none still says what's missing. */
function act(f: Flow, item: Row, dry: boolean, onError?: (e: unknown) => void): string {
  const sets = !!f.set && typeof f.set === "object" && Object.keys(f.set).length > 0;
  return [f.then || (!sets && !f.run) ? thenStep(f, item, dry, onError) : "", sets ? setStep(f, item, dry) : "", f.run ? runStep(f, item, dry, onError) : ""].filter(Boolean).join(" · ");
}

// set: changes the item that started the rule, in its own list (a removed one is gone)
function setStep(f: Flow, item: Row, dry: boolean, out: { v?: unknown } = {}): string {
  const [app, key] = (f.on ?? "").split("/"), pkg = library.get(app), d = library.data(app) ?? (pkg ? initialData(pkg) : undefined);
  const list = (d?.[key] ?? []) as Row[], i = kind(f) === "removed" || item.id === undefined ? -1 : list.findIndex((x) => x?.id === item.id);
  if (!d || i < 0) throw new Error("There's no item to change: set changes the item that started the rule, which must still be there.");
  const vals = Object.fromEntries(Object.entries(f.set!).map(([k, v]) => [k, cast(fill(v, item), list[i][k])]));
  const what = Object.entries(vals).map(([k, v]) => `${k}: ${v}`).join(", ");
  if (dry) return `Would set ${what}`;
  if (Object.entries(vals).every(([k, v]) => list[i][k] === v)) return `Already ${what}`; // nothing to save, so a rule that sets what started it stops here
  library.save(app, { ...d, [key]: list.map((x, j) => (j === i ? { ...x, ...vals } : x)) });
  out.v = { ...list[i], ...vals };
  told(app); // its open screen starts again from this, so its next tap doesn't save over it
  return `Set ${what}`;
}

// run: an opted-in app's action, headless (all its gates), with the item as its $event
const runnable = (run: string) => {
  const [app, action] = run.split("/"), pkg = library.get(app);
  if (!pkg || !action || !pkg.utopia.actions?.[action]) throw new Error(`The rule runs no action here (${run}).`);
  if (!library.flows(app)) throw new Error(`${pkg.name} is not switched on for workflows (Your data).`);
  return `${pkg.name} › ${actionName(action)}`;
};
function runStep(f: Flow, item: Row, dry: boolean, onError?: (e: unknown) => void): string {
  const [app, action] = (f.run ?? "").split("/"), what = runnable(f.run ?? "");
  if (dry) return `Would run ${what}`;
  depth++; // what the run saves is one more hop
  void runCap({ cap: `${app}.${action}`, args: item, caller: { kind: "flow", id: f.id }, standing: standing((all().find((x) => x.id === baseId(f)) ?? f) as never) }).then((r) => { if (!r.ok) throw new Error(r.text); }).catch(onError).finally(() => depth--);
  return `Ran ${what}`;
}

function thenStep(f: Flow, item: Row, dry: boolean, onError?: (e: unknown) => void, out: { v?: unknown } = {}): string {
  const [srcApp, srcKey] = (f.on ?? "").split("/"), from = acceptsOf(library.get(srcApp), srcKey) ?? {};
  const said = from.text ? `{${from.text}}` : "{text}{name}{title}"; // the item's text: the field its list declares, else a guess
  const title = f.name || "Workflow", text = fill(f.text || said, item);
  if (f.then === "notify" || f.then === "speak") {
    if (dry) return `Would ${f.then}: ${text}`;
    if (f.then === "speak") library.note({ app: "workflows", title, body: text, info: true, src: { kind: "workflow" } }); // a reminder reaches the inbox itself when it comes due
    void native(f.then, f.then === "notify" ? { title, body: text, inSeconds: 1 } : text, "workflows").catch(onError);
    return `${f.then === "notify" ? "Notified" : "Spoke"}: ${text}`;
  }
  const call = parseTarget(f.then ?? "");
  if (call) { // an outside service: `item` names the op's arguments ({text} when it has none)
    const [key, op] = call, args = Object.fromEntries(Object.entries(f.item ?? { text: said }).map(([k, v]) => [k, fill(v, item)]));
    const what = `${key} › ${op}: ${Object.values(args).filter(Boolean).join(" · ")}`;
    if (dry) return `Would send to ${what}`;
    void accountOf(key, (a) => library.get(a)?.utopia.connectors).then((u) => runAs("workflows", u, op, args)).then(() => library.note({ app: "workflows", title, body: `Sent to ${what}`, info: true, src: { kind: "workflow" } }), onError);
    return `Sending to ${what}`;
  }
  const [app, list] = (f.then ?? "").split("/"), pkg = library.get(app);
  if (!pkg || !list) throw new Error(`The rule has no target list (${f.then || "empty"}).`);
  if (!library.flows(app)) throw new Error(`${pkg.name} is not switched on for workflows (Your data).`);
  // no item template: each field the target declares takes the same role from the source (its declared field, else one named like the role)
  const to = acceptsOf(pkg, list) ?? {}, made = { [to.text ?? "text"]: said, ...Object.fromEntries((["url", "file", "date"] as const).flatMap((r) => (to[r] ? [[to[r], `{${from[r] ?? r}}`]] : []))) };
  const d = library.data(app) ?? initialData(pkg), row: Row = Object.fromEntries(Object.entries(f.item ?? made).map(([k, v]) => [k, fill(v, item)]));
  // shaped like the list's own items, as a shared item is (home's drop): yes/no fields start false (so "to do" views show it), numbers are numbers
  const like = ((d[list] ?? []) as Row[]).find((i) => i && typeof i === "object") ?? {};
  for (const [k, v] of Object.entries(like)) if (k !== "id") row[k] = !(k in row) ? (typeof v === "boolean" ? false : typeof v === "number" ? 0 : "") : cast(String(row[k]), v);
  const what = `${pkg.name}: ${Object.values(row).filter(Boolean).join(" · ")}`;
  if (dry) return `Would add to ${what}`;
  const added = { id: newId(), ...row };
  library.save(app, { ...d, [list]: [...((d[list] ?? []) as Row[]), added] });
  out.v = added;
  told(app);
  library.note({ app, title, body: `Added to ${what}`, info: true, src: { kind: "workflow" } }); // listed, never counted: a run that worked asks nothing of you
  return `Added to ${what}`;
}

/** What the Workflows app sees to build rules: the lists of opted-in apps, by name only — never their data — and the connectors you let it use. */
export const targets = () => [
  ...library.all().filter((p) => library.flows(p.utopia.id) && p.utopia.id !== "workflows").flatMap((p) =>
    Object.entries(library.data(p.utopia.id) ?? initialData(p)).filter(([k, v]) => Array.isArray(v) && !SKIP.includes(k) && !k.startsWith("$"))
      .map(([k]) => ({ label: `${p.name} › ${k}`, value: `${p.utopia.id}/${k}` }))),
  ...workflowTargets((a) => library.get(a)?.utopia.connectors),
];
/** What a `when: "connector"` rule can watch ("<account>/<op>"), and this device's webhook address ("" without a relay). */
export const watchTargets = () => workflowTargets((a) => library.get(a)?.utopia.connectors, true);
export { hookAddress, revoke as revokeFlow };

/** The actions a rule may `run`: opted-in apps' actions that need no screen, by name. */
export const actionTargets = () => library.all().filter((p) => library.flows(p.utopia.id) && p.utopia.id !== "workflows").flatMap((p) =>
  Object.entries(p.utopia.actions ?? {}).filter(([, ops]) => !needsScreen(ops)).map(([a]) => ({ label: `${p.name} › ${actionName(a)}`, value: `${p.utopia.id}/${a}` })));

/** Rules worth suggesting from what's installed (opted in or not): each list that takes text into each other app's list that takes it, not already a rule. */
export const recipes = (): Flow[] => {
  const lists = library.all().filter((p) => p.utopia.id !== "workflows").flatMap((p) => Object.keys(p.utopia.accepts ?? {}).map((k) => ({ p, k })));
  const have = new Set(rules().map((f) => `${f.on}>${f.then ?? f.steps?.[0]?.then}`));
  return lists.flatMap((a) => lists.filter((b) => b.p !== a.p).map((b) => ({ from: `${a.p.utopia.id}/${a.k}`, to: `${b.p.utopia.id}/${b.k}`, name: `${a.p.name} › ${a.k} to ${b.p.name} › ${b.k}` })))
    .filter((r) => !have.has(`${r.from}>${r.to}`)).slice(0, 12)
    .map((r): Flow => ({ id: `recipe-${r.from.replace("/", "-")}-${r.to.replace("/", "-")}`, alias: r.name, triggers: [{ trigger: "state", entity_id: r.from, event: "added" }], actions: [{ action: "add_item", target: r.to }] }));
};

/** "Ask AI": a sentence → one rule, never saved here; you look at it (and its test run) before add_flow saves it. It may only name what this device has. */
export async function draftFlow(ai: { reply: (m: { role: "user"; content: string }[], e: "low", s: string) => Promise<string> }, sentence: string): Promise<Flow> {
  const lists = targets().map((t) => t.value), acts = actionTargets().map((a) => a.value);
  const text = await ai.reply([{ role: "user", content: sentence }], "low", [
    "Turn the person's sentence into one Utopia workflow in Home Assistant's automation format. Answer with JSON only, shaped like",
    '{"alias": "…", "mode": "single", "triggers": [{"trigger": "state", "entity_id": "app/list", "event": "added" | "changed" | "removed", "attribute": "done", "to": "true"} | {"trigger": "time", "at": "08:00"} | {"trigger": "event", "event_type": "app.topic"}], "conditions": [{"condition": "template", "value_template": {"==": [{"var": "item.done"}, true]}}], "actions": [{"action": "run_action", "target": "app/action", "data": {"field": "{title}"}}, {"delay": "00:10:00"}, {"action": "notify", "data": {"message": "{title}"}}, {"action": "add_item", "target": "app/list", "data": {"text": "{steps.1.text}"}}]}',
    "Leave out what you don't need. {field} is the item's field; {steps.N.field} is step N's output. Other actions: speak, set_field (data: the item's new fields), command, connector.",
    `Lists (entity_id and add_item's target are app/list): ${lists.join(", ") || "none"}. Actions for run_action: ${acts.join(", ") || "none"}.`,
  ].join("\n"));
  const { extractJson } = await import("@utopia/ai/prompt"), f = extractJson(text) as Flow | null;
  if (!f || typeof f !== "object" || Array.isArray(f)) throw new Error("The AI didn't make a rule from that: try saying it another way.");
  return { ...f, id: newId(), device: deviceId(), enabled: true };
}
/** Saves a rule (a confirmed draft, or a recipe) into the Workflows app, on this device unless it names one. */
export function addFlow(f: Flow) {
  const pkg = library.get("workflows");
  if (!pkg) throw new Error("Install Workflows first");
  const d = library.data("workflows") ?? initialData(pkg);
  const own = { ...f, id: f.id?.startsWith("recipe-") || !f.id ? newId() : f.id, device: f.device ?? deviceId(), enabled: f.from ? false : f.enabled ?? true }; // one from outside starts off, until the person reviews it
  if (!f.from) approve(own as never, true); // the person looked at it (and its test) before saving
  library.save("workflows", { ...d, flows: [...all(), own] as never });
  return f.name || "Workflow";
}

/** One run while Utopia is closed (background.ts): apps' schedules, then rules on time and the other outside triggers, listed as when open. */
export const runInBackground = async (now = Date.now()) => (await runDue(now, logRun), await checkWhens(now));

/** YAML (or JSON) the Workflows app was given: a list replaces the rules, one rule is added; what's wrong with it goes in `yamlErr`, which the app shows. */
export function takeYaml(text: string) {
  const d = library.data("workflows") ?? initialData(library.get("workflows")!);
  let flows = all(), yamlErr = "";
  try { flows = applyYaml(text, flows); flows.forEach((x) => x.from || approve(x as never, true)); } catch (e) { yamlErr = (e as Error).message; } // what the person typed is theirs
  library.save("workflows", { ...d, flows: flows as never, yamlIn: "", yamlErr });
  told("workflows"); // its open screen starts again from this
}
/** The rules as YAML in the automation format: what the Workflows app shows to edit (`$yaml`). */
export const rulesYaml = () => flowsYaml(all());

/** Rules with no device yet run on this one from now on (saved, so it syncs): a synced rule never runs on two devices. */
function claim() {
  const d = library.data("workflows"), flows = (d?.flows ?? []) as Flow[];
  if (!d || !flows.some((f) => f && typeof f === "object" && !f.device)) return;
  library.save("workflows", { ...d, flows: flows.map((f) => (f && typeof f === "object" && !f.device ? { ...f, device: deviceId() } : f)) as never });
}

/** Rules on every save; rules on time and the other outside triggers, and apps' schedules (schedule.ts), while Utopia is open. Returns what stops them. */
export const startFlows = () => {
  const places = () => void syncPlaces(rules(), (title, body) => library.note({ app: "workflows", title, body })); // watch the place rules' regions (geofence.ts); background location is asked for when the first is saved
  adopt(all() as never); // the first start with approvals: what is already set up is approved as it is
  claim();
  const ch = open(USER), unbridge = startChannel(), check = () => void checkWhens(), stop = startSchedules(logRun, check), unsync = library.onSynced(check); // a sync also drains webhooks
  const offs = [ch.subscribe("*", onTopic), ch.subscribe("workflows.flows", () => (places(), claim())), ch.subscribe("workflows.yamlIn", (m) => typeof m.data === "string" && m.data.trim() && takeYaml(m.data))]; // rules are subscriptions on the channel
  const off = () => (offs.forEach((o) => o()), unbridge());
  places(); // existing place rules watched again on each start
  const heard = Object.values(whens).flatMap((w) => {
    try {
      return w.listen ? [w.listen(check)] : [];
    } catch {
      return []; // can't listen here: checked on each tick instead
    }
  });
  void builtIn(); // the picker lists connectors' ops
  return () => (off(), stop(), unsync(), heard.forEach((h) => h()));
};
