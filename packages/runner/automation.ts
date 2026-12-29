/* eslint-disable @typescript-eslint/no-explicit-any -- an automation is whatever YAML a person wrote: it is read defensively, and flows.ts runs the typed result */
import { newId } from "@utopia/util/id";
import { pad2 } from "@utopia/util/date";
import { UserError } from "@utopia/util/say";
import { parseText, toYaml } from "@utopia/blocks/yaml";
import type { Flow, Step } from "./flows";

/**
 * Home Assistant's automation format (home-assistant.io/docs/automation) is how workflows are written: `alias`, `id`, `mode` (+ `max`),
 * `triggers` (each with `trigger:` or `platform:`), `conditions` (all must hold), `actions` (in order); the singular keys work too.
 * This turns one into the rules flows.ts runs (one per trigger, so one engine), and an older rule (`when`, `then`, `steps`) into one for showing.
 *
 * Triggers: time (`at`), time_pattern (`minutes: "/5"`), state (`entity_id: "app/list"`, `event: added|changed|removed`, `attribute`, `to`),
 * numeric_state (`entity_id: battery` or a list + `attribute`; `above`, `below`), zone (`lat`, `lng`, `radius`, `event: enter|leave`), event
 * (`event_type`: a channel topic), webhook, template (`value_template` over a polled `poll: {use|url, every}`: fires when it turns true),
 * and ours: connector, network, battery, wifi, bluetooth, focus — any other name is the `when` of flows.ts with its fields as they are.
 * Conditions: and, or, not, state, numeric_state, time (after, before, weekday), trigger (id), template (`value_template`: JsonLogic or an app expression).
 * Actions: delay, variables, stop, if/then/else, choose, repeat (count, while, until, for_each), parallel; and `action:` notify, speak, add_item
 * (`target: "app/list"`), set_field, run_action (`target: "app/action"`), command, connector (`target: "account/op"`), each with `data`.
 */
const list = (v: any): any[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const tgt = (t: any): string | undefined => (typeof t === "string" ? t : t?.entity_id);
const v = (name: string) => ({ var: name });
const day = (d: unknown) => String(d).slice(0, 3).toLowerCase();
const clockOf = (t: unknown) => String(t).replace(/^(\d):/, "0$1:").slice(0, 5); // "8:00" and "08:00:00" are "08:00"

/** True for a rule written in the automation format. */
export const isAutomation = (f: any) => !!f && typeof f === "object" && !!(f.trigger || f.triggers || f.action || f.actions || f.condition || f.conditions);

/** One condition (or a list: all of them) as JsonLogic over {item, before, now, trigger, steps}; an app expression or JsonLogic passes as it is. */
export function cond(c: any): unknown {
  if (Array.isArray(c)) return c.length === 1 ? cond(c[0]) : { and: c.map(cond) };
  if (typeof c === "boolean" || c === null || typeof c !== "object" || !c.condition) return c;
  const k = c.condition, f = c.attribute ?? c.field, x = v(`item.${f}`), all = () => list(c.conditions).map(cond);
  if (k === "and" || k === "or") return { [k]: all() };
  if (k === "not") return { "!": { or: all() } };
  if (k === "template") return c.value_template ?? c.value;
  if (k === "state" || k === "numeric_state") {
    if (!f) throw new Error(`A ${k} condition needs an \`attribute\`: the field it looks at.`);
    if (k === "state") return Array.isArray(c.state) ? { in: [x, c.state] } : { "==": [x, c.state] };
    const parts = [c.above != null && { ">": [x, c.above] }, c.below != null && { "<": [x, c.below] }].filter(Boolean);
    if (!parts.length) throw new Error("A numeric_state condition needs `above` or `below`.");
    return { and: [{ "!=": [{ cat: x }, ""] }, ...parts] }; // an empty field is no number, not 0
  }
  if (k === "time") {
    const t = v("now.time"), a = c.after && clockOf(c.after), b = c.before && clockOf(c.before);
    const clock = a && b ? { [a <= b ? "and" : "or"]: [{ ">=": [t, a] }, { "<": [t, b] }] } : a ? { ">=": [t, a] } : b ? { "<": [t, b] } : true;
    return c.weekday ? { and: [clock, { in: [v("now.weekday"), list(c.weekday).map(day)] }] } : clock;
  }
  if (k === "trigger") return { in: [v("trigger.id"), list(c.id).map(String)] };
  throw new Error(`Condition "${k}" isn't one this Utopia knows.`);
}

/** One trigger as the fields of a rule (`also`: a condition it adds). */
function trig(t: any): Partial<Flow> & { also?: unknown } {
  const { trigger: p0, platform, id: _id, ...r } = t ?? {}, p = p0 ?? platform;
  if (!p) throw new Error("A trigger needs a `trigger:` (time, state, numeric_state, zone, event, webhook, template…).");
  const on = tgt(r.entity_id ?? r.on), field = r.attribute ?? r.field, no = /state$/.test(p) && ["for", "not_from", "not_to"].find((k) => k in r);
  if (no) throw no === "for" ? new UserError("`for` isn't supported in a trigger. Take it out and put a `delay` first in the actions.") : new UserError("`{key}` isn't supported in a trigger. Take it out and check the value in `conditions`.", { key: no });
  switch (p) {
    case "time": return { when: "time", every: r.every ?? (r.weekday || r.days ? "week" : "day"), at: clockOf(r.at ?? "00:00"), days: r.days ?? (r.weekday && list(r.weekday)) };
    case "time_pattern": {
      const n = (x: unknown) => /^\/(\d+)$/.exec(String(x ?? ""))?.[1];
      if (r.every_minutes) return { when: "time_pattern", every_minutes: Number(r.every_minutes) }; // as toAutomation writes an older rule
      if (n(r.minutes) || n(r.hours)) return { when: "time_pattern", every_minutes: n(r.minutes) ? +n(r.minutes)! : +n(r.hours)! * 60 };
      return { when: "time", every: r.hours == null ? "hour" : "day", at: `${pad2(r.hours ?? 0)}:${pad2(r.minutes ?? 0)}` };
    }
    case "state":
      if ((r.to !== undefined || r.from !== undefined) && !field) throw new Error("A state trigger with `from` or `to` needs an `attribute`: the field that changes.");
      return { when: r.event ?? "changed", on, field, is: r.to === undefined ? undefined : String(r.to), also: r.from === undefined ? undefined : { in: [{ cat: v(`before.${field}`) }, list(r.from).map(String)] } };
    case "numeric_state":
      if (on === "battery") return { when: "battery", below: r.below, above: r.above };
      if (!field) throw new Error("A numeric_state trigger needs an `attribute` (or `entity_id: battery`).");
      return { when: r.event ?? "changed", on, field, also: cond({ condition: "numeric_state", attribute: field, above: r.above, below: r.below }) };
    case "zone": return { when: "place", lat: r.lat, lng: r.lng, radius: r.radius, on: r.event === "leave" ? "leave" : "arrive" };
    case "event": return { when: "event", topic: r.event_type ?? r.topic };
    default: return { when: p, ...r };
  }
}

/** HA's delay (seconds, "HH:MM:SS", {minutes: 5}) as ours ("10m"). */
const delayOf = (d: any): string => {
  if (typeof d === "number") return `${d}s`;
  const m = typeof d === "string" ? /^(\d+):(\d\d)(?::(\d\d))?$/.exec(d.trim()) : null;
  if (m) return `${+m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0)}s`;
  return d && typeof d === "object" ? `${(d.days ?? 0) * 86400 + (d.hours ?? 0) * 3600 + (d.minutes ?? 0) * 60 + (d.seconds ?? 0)}s` : String(d);
};
const acts = (l: any[]): Step[] => l.flatMap(act);
function act(a: any): Step[] {
  if (!a || typeof a !== "object") throw new Error(`An action should be a mapping, not ${JSON.stringify(a)}.`);
  if (a.enabled === false) return [];
  if ("delay" in a) return [{ delay: delayOf(a.delay) }];
  if ("variables" in a) return [{ variables: a.variables }];
  if ("stop" in a) return [{ stop: String(a.stop ?? ""), error: !!a.error }];
  if (a.if !== undefined) return [{ if: cond(a.if) as never, do: acts(list(a.then)), else: acts(list(a.else)) }];
  if (a.choose) return list(a.choose).reduceRight<Step[]>((rest, c) => [{ if: cond(c.conditions) as never, do: acts(list(c.sequence)), else: rest }], acts(list(a.default)));
  if (a.repeat) {
    const r = a.repeat;
    return [{ repeat: { count: r.count, while: r.while === undefined ? undefined : (cond(r.while) as never), until: r.until === undefined ? undefined : (cond(r.until) as never), for_each: r.for_each, do: acts(list(r.sequence)) } }];
  }
  if (a.parallel) return [{ parallel: list(a.parallel).map((x) => (x?.sequence ? acts(list(x.sequence)) : act(x))) }];
  if (a.wait_for_trigger || a.wait_template) throw new Error("wait_for_trigger isn't supported here: use delay.");
  const kind = String(a.action ?? a.service ?? "").split(".")[0], to = tgt(a.target), d = a.data;
  switch (kind) {
    case "notify": case "speak": return [{ then: kind, text: d?.message ?? d?.text, title: d?.title }];
    case "add_item": return [{ then: to, item: d }];
    case "set_field": return [{ set: d }];
    case "run_action": return [{ run: to, args: d }];
    case "command": return [{ command: to, args: d }];
    case "connector": return [{ then: `connector:${to}`, item: d }];
  }
  throw new Error(`Action "${a.action ?? a.service ?? JSON.stringify(a).slice(0, 40)}" isn't one this Utopia knows.`);
}

/** An automation as the rules flows.ts runs: one per trigger (`id`, or `id#2`…), all with its conditions and actions. Throws what's wrong, in plain words. */
export function fromAutomation(a: Flow): Flow[] {
  const ts = list(a.triggers ?? a.trigger).flatMap((t, i) => (Array.isArray(t?.at) ? t.at : [undefined]).map((at: unknown) => ({ ...t, ...(at !== undefined && { at }), id: t?.id ?? String(i) }))), name = a.alias ?? a.name ?? a.id ?? "", own = list(a.conditions ?? a.condition);
  const id = a.id ?? (String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || undefined);
  if (!id) throw new Error("An automation needs an `id` or an `alias`.");
  if (!ts.length) throw new Error(`${name || id}: needs a trigger.`);
  const steps = [...(a.variables ? [{ variables: a.variables } as Step] : []), ...acts(list(a.actions ?? a.action))];
  return ts.map((t, i) => {
    const { also, ...w } = trig(t), c = [own.length ? cond(own) : undefined, also].filter((x) => x !== undefined);
    return { ...w, id: ts.length > 1 ? `${id}#${i + 1}` : id, name, enabled: a.enabled ?? a.initial_state, device: a.device, mode: a.mode ?? "single", max: a.max, tid: String(t.id), if: (c.length > 1 ? { and: c } : c[0]) as never, steps };
  });
}

/** Refuses a rule with a part that isn't of the kind it is read as (a list of steps written as a mapping with a `length`, a target that is a list): the engine and the review would read it differently. */
function sound(s: any): void {
  if (!s || typeof s !== "object" || Array.isArray(s)) throw new UserError("A step should be a mapping, not {what}.", { what: JSON.stringify(s)?.slice(0, 40) });
  for (const k of ["then", "run", "command", "use", "on", "topic"]) if (s[k] != null && typeof s[k] !== "string") throw new UserError("`{key}` should be text.", { key: k });
  if (s.parallel != null && !Array.isArray(s.parallel)) throw new UserError("`parallel` should be a list of lists.");
  for (const l of [s.steps, s.do, s.else, s.repeat?.do, ...(s.parallel ?? [])]) if (l != null) { if (!Array.isArray(l)) throw new UserError("Steps should be a list."); l.forEach(sound); }
}
/** Nested deeper than any rule a person makes: walking it would end every rule's run. Level by level, so this can't overflow itself. */
const tooDeep = (f: unknown) => { let l = [f], n = 0; while (l.length && n++ < 100) l = l.flatMap((x) => (x && typeof x === "object" ? Object.values(x) : [])); return l.length > 0; };
/** The rules the engine runs for one as it was written, and the only reading of it: the review, the approval and the run all take this. Throws what's wrong. */
export function asRun(f: Flow): Flow[] {
  if (tooDeep(f)) throw new UserError("It is nested too deep.");
  const fs = isAutomation(f) ? fromAutomation(f) : [f];
  fs.forEach(sound);
  return fs;
}

// the other way, for showing an older rule in the new format
const back = (s: Step): any => {
  if (s.delay) return { delay: s.delay };
  if (s.if !== undefined) return { if: s.if, then: (s.do ?? []).map(back), else: s.else?.map(back) };
  if (s.variables) return { variables: s.variables };
  if (s.stop !== undefined) return { stop: s.stop, error: s.error || undefined };
  if (s.repeat) return { repeat: { ...s.repeat, do: undefined, sequence: (s.repeat.do ?? []).map(back) } };
  if (s.parallel) return { parallel: s.parallel.map((b) => ({ sequence: b.map(back) })) };
  if (s.command) return { action: "command", target: s.command, data: s.args };
  if (s.run) return { action: "run_action", target: s.run, data: s.args };
  if (s.set && Object.keys(s.set).length) return { action: "set_field", data: s.set };
  if (s.then === "notify" || s.then === "speak") return { action: s.then, data: { message: s.text, title: s.title } };
  if (s.then?.startsWith("connector:")) return { action: "connector", target: s.then.slice(10), data: s.item };
  return { action: "add_item", target: s.then, data: s.item };
};
const KEYS = ["on", "field", "is", "every", "at", "days", "below", "above", "charging", "lat", "lng", "radius", "use", "args", "topic", "value_template", "poll", "every_minutes"] as const;
/** A rule in the automation format (one already in it as it is). */
export function toAutomation(f: Flow): Record<string, unknown> {
  if (isAutomation(f)) return f;
  const kind = f.when ?? "added", state = ["added", "changed", "removed"].includes(kind), clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined && x !== ""));
  const trigger = state ? clean({ trigger: "state", entity_id: f.on ?? f.topic?.replace(".", "/"), event: kind, attribute: f.field, to: f.is }) : clean({ trigger: kind, ...Object.fromEntries(KEYS.map((k) => [k, f[k]])) });
  const sets = !!f.set && Object.keys(f.set).length > 0;
  const own: Step[] = f.steps?.length ? [] : [...(f.then || (!sets && !f.run) ? [{ then: f.then, item: f.item, text: f.text }] : []), ...(sets ? [{ set: f.set }] : []), ...(f.run ? [{ run: f.run }] : [])];
  return clean({ alias: f.name, id: f.id, enabled: f.enabled, device: f.device, triggers: [trigger], conditions: f.if === undefined ? undefined : [{ condition: "template", value_template: f.if }], actions: [...own, ...(f.steps ?? [])].map(back) });
}

/** The rules as YAML, each in the automation format; `note` gives a comment to put above one. */
/** One rule for the text; one that can't run as it was written, since it may not turn into the other format (only its name when it is nested too deep to write). */
const inText = (f: Flow) => { try { asRun(f); return toAutomation(f); } catch { return tooDeep(f) ? { id: f.id, alias: String(f.alias ?? f.name ?? "") } : f; } };
export const flowsYaml = (flows: Flow[], note: (f: Flow) => string = () => "") => flows.map((f) => note(f).replace(/^(?=.)/gm, "# ").replace(/(.)$/, "$1\n") + toYaml([inText(f)])).join("") || toYaml([]);
/** Text (YAML or JSON) typed or pasted in, or a rule as the app's form made it: a list replaces the rules; one rule is added (or replaces the one with its `id`). Throws what's wrong with any of it. */
export function applyYaml(text: unknown, have: Flow[]): Flow[] {
  const v = typeof text === "string" ? parseText(text) : text, got = list(v).filter((x) => x && typeof x === "object").map((x: Flow) => ({ ...x, id: x.id ?? newId() }));
  if (!got.length) throw new Error("There is no rule in that text.");
  got.forEach(asRun);
  return Array.isArray(v) ? got : [...have.filter((h) => !got.some((g) => g.id === h.id)), ...got];
}
