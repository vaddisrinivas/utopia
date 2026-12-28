// The data channel (docs/design/channel.md): every app's lists, the settings apps may see, and events, as topics on one bus.
// It is a permission-checked layer in front of the store (library.data / library.save), not a second store: every save is
// published per list, and an app reaches data only through its handle (`open(app)`), which the walls below check.
//   <app>.<list>       an app's top-level list (or value)          settings.<key>   a look or language choice
//   <app>.<event>      something an app published                  command.<id>     a shell command ran (no params)
//   secret.<name>      an opaque handle, never the value
// Walls: an app reads its own topics plus granted ones (`reads`, and the older `uses`), writes and deletes only its own, publishes
// only under its own id, subscribes only to its own or granted topics, and changes another app's data only by calling that app's
// action (`writes: ["tasks.add"]`), each grant switchable off in Settings. Settings are read-only unless granted. The shell (and the
// AI, through shell commands, which confirm destructive ones) acts as the user.
import mitt from "mitt";
import type { JsonObject } from "@utopia/a2ui";
import { library } from "@utopia/util/libraryPort";
import { log } from "@utopia/net/log";
import { asks, RESERVED } from "@utopia/runtime/package";
export { asks, asksAny } from "@utopia/runtime/package";
import { links } from "@utopia/runtime/perms";
import { workOf } from "@utopia/net/manage";
import { mayOpen } from "@utopia/net/rules";
import { mayShow, openRows } from "@utopia/runtime/shut";
import { w } from "@utopia/util/say";
import { real, startData } from "@utopia/runtime/demoData";

export type Msg = { topic: string; from: string; data: unknown; before?: unknown };
export type Verb = "read" | "write" | "publish" | "subscribe" | "call";
/** The shell, and anything acting as the person (the assistant runs shell commands): no walls but secrets. */
export const USER = "$shell"; // no app id can hold a "$", so an app called "shell" (2.8.7 took one) is an app like any other
/** The settings apps may be granted: the look and the language. Nothing else in the store is reachable as a setting. */
const SETTINGS = ["theme", "accent", "density", "font", "look", "textScale", "highContrast", "reduceMotion", "lang"];

export class Denied extends Error {}
const split = (topic: string) => { const i = topic.indexOf("."); return i > 0 ? [topic.slice(0, i), topic.slice(i + 1)] : [topic, ""]; };
/** `food.meals` matches itself; `food.*` matches every topic of food. */
const matches = (pattern: string, topic: string) => pattern === topic || pattern === "*" || (pattern.endsWith(".*") && topic.startsWith(pattern.slice(0, -1)));

/** Off in Settings → the app's links (older switches name a use as "food/meals"). */
const off = (app: string, topic: string) => links.isOff(app, topic) || links.isOff(app, topic.replace(".", "/"));
const granted = (app: string, kind: keyof ReturnType<typeof asks>, topic: string) => {
  const p = library.mayUse(app);
  return !!p && library.granted(app) && !workOf(split(topic)[0], app) && asks(p.utopia)[kind].some((g) => matches(g, topic)) && !off(app, topic);
};
/** The other side's consent: an app's list is readable by others only if it `shares` it; settings only from the list above. */
const offered = (topic: string) => {
  const [o, k] = split(topic);
  return o === "settings" ? SETTINGS.includes(k) : !!library.mayUse(o)?.utopia.shares?.includes(k);
};

/** The one place that says who may do what on which topic. */
export function can(app: string, verb: Verb, topic: string): boolean {
  const [o, rest] = split(topic);
  if (topic === "*") return app === USER && verb === "subscribe"; // everything: only the shell (the workflow engine)
  if (!rest || !app) return false;
  if (o === "secret") return verb === "read" && (app === USER || granted(app, "reads", topic)); // a handle, never the value
  if (app === USER) return true;
  const own = o === app && !RESERVED.has(o);
  switch (verb) {
    case "read": return own || (granted(app, "reads", topic) && offered(topic));
    case "write": return own || (o === "settings" && SETTINGS.includes(rest) && granted(app, "writes", topic));
    case "publish": return own;
    case "subscribe": return own || granted(app, "subscribes", topic) || (granted(app, "reads", topic) && offered(topic));
    case "call": return !own && !RESERVED.has(o) && granted(app, "writes", topic) && !!library.get(o)?.utopia.actions?.[rest];
  }
}

// The bus is mitt, which has no `food.*` patterns: each subscription listens to everything and matches its own.
const bus = mitt<Record<string, Msg>>();
const on = (pattern: string, f: (m: Msg) => void) => {
  const h = (_: string, m: Msg) => { if (matches(pattern, m.topic)) try { f(m); } catch (e) { log("", "workflow", `${m.topic}: ${(e as Error).message}`); } };
  bus.on("*", h);
  return () => bus.off("*", h);
};
const emit = (m: Msg) => bus.emit(m.topic, m);

/** Another app's, shut by its lock: it gives nothing until it is opened. Closed on this device by a manager or an order: not to a workflow or the shell either, and nothing goes in. An app's own reads and its last save go on. */
const closed = (app: string, topic: string) => { const [o] = split(topic); return app !== o && !!library.get(o) && (app === USER ? !mayOpen(o) : !mayShow(o, `app:${app}`)); };
/** A list as this reader gets it: another app, without the entries the person locked one by one. */
const given = (app: string, topic: string, v: unknown) => (app !== USER && app !== split(topic)[0] && Array.isArray(v) ? openRows(v, split(topic)[0]) : v);
const enter = (app: string, topic: string) => { if (closed(app, topic)) throw new Denied(`${library.get(split(topic)[0])?.name} is closed on this device`); };
const value = (topic: string): unknown => {
  const [o, k] = split(topic);
  if (o === "secret") return { handle: `secret:${k}` };
  if (o === "settings") return globalThis.localStorage?.getItem(`utopia:${k}`) ?? null;
  const p = library.get(o);
  return p ? (real(p, library.data(o))[k] ?? null) : null;
};
const put = (topic: string, v: unknown) => {
  const [o, k] = split(topic);
  if (o === "settings") return v == null ? globalThis.localStorage.removeItem(`utopia:${k}`) : (globalThis.localStorage.setItem(`utopia:${k}`, String(v)), emit({ topic, from: USER, data: v }));
  const p = library.get(o);
  if (!p) throw new Error(`No app ${o} here`);
  const d = library.data(o) ?? startData(p);
  if (d.$locked) throw new Error(`${p.name} is locked`);
  library.save(o, { ...d, [k]: v as JsonObject }); // the save publishes it
};

const deny = (app: string, verb: Verb, topic: string) => {
  if (!can(app, verb, topic)) throw new Denied(`${app} may not ${verb} ${topic}`);
};

/** An app's (or the shell's) way onto the channel: every call is checked against the walls. */
export function open(app: string) {
  const me = {
    can: (verb: Verb, topic: string) => can(app, verb, topic),
    read: (topic: string) => (deny(app, "read", topic), closed(app, topic) ? null : given(app, topic, value(topic))),
    write: (topic: string, v: unknown) => (deny(app, "write", topic), enter(app, topic), put(topic, v)),
    /** One item (by id) out of a list, or the whole list's items with no id. */
    remove: (topic: string, id?: string) => {
      deny(app, "write", topic); enter(app, topic);
      const list = value(topic);
      put(topic, id === undefined ? [] : (Array.isArray(list) ? list : []).filter((x) => (x as { id?: string })?.id !== id));
    },
    /** The app's whole data, as its screen saves it: only its own. */
    save: (data: JsonObject) => {
      if (RESERVED.has(app) || !library.get(app)) throw new Denied(`${app} has no data of its own`);
      return library.save(app, data);
    },
    publish: (event: string, data?: unknown) => {
      const topic = event.includes(".") ? event : `${app}.${event}`;
      deny(app, "publish", topic);
      emit({ topic, from: app, data: data ?? null });
    },
    subscribe: (topic: string, f: (m: Msg) => void) => (deny(app, "subscribe", topic), on(topic, (m) => void (closed(app, m.topic) || f({ ...m, data: given(app, m.topic, m.data), ...("before" in m && { before: given(app, m.topic, m.before) }) })))),
    /** Another app's action (`writes: ["tasks.add"]`): the only way to change its data. Runs headless, with all its own gates. */
    call: async (topic: string, event: Record<string, unknown> = {}) => {
      deny(app, "call", topic);
      const [o, action] = split(topic);
      return (await import("@utopia/runtime/capabilities")).run({ cap: `${o}.${action}`, args: event, caller: { kind: "app", id: app } }); // declared in `writes`, checked above
    },
    /** Other apps' granted lists, as a screen mounts them at /$apps/<app>/<key>. */
    linked: (): JsonObject => {
      const out: Record<string, Record<string, unknown>> = {}, p = library.mayUse(app);
      for (const g of p ? asks(p.utopia).reads : []) {
        const [o, k] = split(g), keys = k === "*" ? (library.mayUse(o)?.utopia.shares ?? []) : [k];
        for (const key of keys) if (o !== app && o !== "settings" && o !== "secret" && can(app, "read", `${o}.${key}`)) (out[o] ??= {})[key] = closed(app, g) ? null : given(app, g, value(`${o}.${key}`));
      }
      return out as JsonObject;
    },
  };
  return me;
}

const label = (t: string) => { const [o, k] = split(t); return o === "settings" ? w("your {k} setting", { k }) : o === "command" ? w("when you {k}", { k: k.replace(/_/g, " ") }) : `${library.get(o)?.name ?? o} › ${k === "*" ? w("everything it shares") : k}`; };
/** The consent screen's lines for what an app asks of the channel (`uses` keeps its own wording there). */
export const askLines = (a: { reads?: string[]; writes?: string[]; subscribes?: string[] }) => [
  ...(a.reads ?? []).map((t) => w("Read {what}", { what: label(t) })),
  ...(a.writes ?? []).map((t) => (t.startsWith("settings.") ? w("Change {what}", { what: label(t) }) : w("Run {what}", { what: label(t) }))),
  ...(a.subscribes ?? []).map((t) => w("Hear {what}", { what: label(t) })),
];

/** Outside callers (webhook, MCP) put events on the channel only into a topic of an app that let that source in. */
export function inbound(source: "webhook" | "mcp", topic: string, data: unknown, allowed: (app: string) => boolean) {
  const [o, rest] = split(topic);
  if (!rest || RESERVED.has(o) || !library.get(o) || !allowed(o) || library.get(o)?.utopia.shares?.includes(rest)) throw new Denied(`${source} may not publish to ${topic}`); // events only: never over a list
  enter(USER, topic);
  emit({ topic, from: source, data });
}

/** A shell command ran: its id and whether it worked, never its params (they may carry a key). */
export const ran = (id: string, ok: boolean) => emit({ topic: `command.${id}`, from: USER, data: { ok } });

let bridged: (() => void) | null = null;
/** Publishes every save, one message per list that changed, from then on. Once per start; returns what stops it. */
export function startChannel() {
  for (const id of library.ids().filter((x) => RESERVED.has(x))) {
    const title = w("{name} uses a name that is Utopia's own", { name: library.get(id)?.name ?? id });
    if (!library.inbox().some((n) => n.title === title)) library.note({ app: "utopia", title, body: w("An earlier version let it in. It could read lists other apps never shared; now it gets only what you allow and they share. If you don't know this app, remove it.") });
  }
  bridged ??= library.onSave((id, before, after) => {
    for (const k of new Set([...Object.keys(before ?? {}), ...Object.keys(after)])) {
      if (k.startsWith("$") || JSON.stringify(before?.[k]) === JSON.stringify(after[k])) continue;
      emit({ topic: `${id}.${k}`, from: id, data: after[k] ?? null, before: before?.[k] });
    }
  });
  return () => (bridged?.(), (bridged = null));
}
