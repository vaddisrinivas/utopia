import { isObj } from "@utopia/util/obj";
import { tryParse } from "@utopia/util/json";
import { x31 } from "@utopia/util/hash";
/**
 * The blocks of the visual workflow editor, as data: each block is a template of the Home Assistant automation it stands for, so the same
 * table makes the block, writes the automation (`toAutomation`) and reads one back into blocks (`fromAutomation`). Pure: no Blockly import.
 * Template values: "#name" a text field, "#n:name" a number, "#j:name" JSON (else text); "@group:name" a stack of blocks of that group.
 * The first key of a template (and of each nested object) is what an automation must have to be read as that block.
 */
export type Spec = { type: string; group: string; title: string; tpl: any; opts?: Record<string, string[]>; def?: Record<string, string> };
export const COLOUR: Record<string, number> = { trigger: 40, condition: 210, action: 160, option: 290, root: 330 };
const b = (group: string, type: string, title: string, tpl: any, extra: Pick<Spec, "opts" | "def"> = {}): Spec => ({ type, group, title, tpl, ...extra });
const EVENT = { event: ["added", "changed", "removed"] };

export const SPECS: Spec[] = [
  b("root", "automation", "workflow", { alias: "#alias", id: "#id", mode: "#mode", triggers: "@trigger:when", conditions: "@condition:only_if", actions: "@action:then" }, { opts: { mode: ["single", "restart", "queued", "parallel"] }, def: { alias: "New workflow", mode: "single" } }),
  b("trigger", "t_state", "a list's items are", { trigger: "state", entity_id: "#app_list", event: "#event", attribute: "#field", to: "#j:becomes", id: "#id" }, { opts: EVENT, def: { event: "added" } }),
  b("trigger", "t_time", "at", { trigger: "time", at: "#time", id: "#id" }, { def: { time: "08:00" } }),
  b("trigger", "t_pattern", "every", { trigger: "time_pattern", minutes: "#minutes", id: "#id" }, { def: { minutes: "/5" } }),
  b("trigger", "t_battery", "battery", { trigger: "numeric_state", entity_id: "battery", above: "#n:above", below: "#n:below", id: "#id" }, { def: { below: "20" } }),
  b("trigger", "t_number", "a number", { trigger: "numeric_state", entity_id: "#app_list", attribute: "#field", above: "#n:above", below: "#n:below", id: "#id" }),
  b("trigger", "t_zone", "a place: you", { trigger: "zone", event: "#event", lat: "#n:lat", lng: "#n:lng", radius: "#n:radius", id: "#id" }, { opts: { event: ["enter", "leave"] }, def: { event: "enter", radius: "100" } }),
  b("trigger", "t_event", "event", { trigger: "event", event_type: "#topic", id: "#id" }),
  b("trigger", "t_webhook", "a webhook arrives", { trigger: "webhook", id: "#id" }),
  b("trigger", "t_template", "this turns true", { trigger: "template", value_template: "#j:rule", id: "#id" }),
  b("condition", "c_state", "field", { condition: "state", attribute: "#field", state: "#j:is" }),
  b("condition", "c_number", "number", { condition: "numeric_state", attribute: "#field", above: "#n:above", below: "#n:below" }),
  b("condition", "c_time", "time", { condition: "time", after: "#after", before: "#before", weekday: "#j:weekdays" }),
  b("condition", "c_trigger", "started by", { condition: "trigger", id: "#j:trigger_id" }),
  b("condition", "c_template", "rule", { condition: "template", value_template: "#j:rule" }),
  b("condition", "c_and", "all of", { condition: "and", conditions: "@condition:all" }),
  b("condition", "c_or", "any of", { condition: "or", conditions: "@condition:any" }),
  b("condition", "c_not", "none of", { condition: "not", conditions: "@condition:none" }),
  b("action", "a_notify", "notify", { action: "notify", data: { message: "#message", title: "#title" } }, { def: { message: "{title}" } }),
  b("action", "a_speak", "say", { action: "speak", data: { message: "#message" } }, { def: { message: "{title}" } }),
  b("action", "a_add", "add item to", { action: "add_item", target: "#app_list", data: "#j:fields" }, { def: { fields: '{"title": "{title}"}' } }),
  b("action", "a_set", "change fields", { action: "set_field", data: "#j:fields" }),
  b("action", "a_run", "run app action", { action: "run_action", target: "#app_action", data: "#j:with" }),
  b("action", "a_command", "command", { action: "command", target: "#command", data: "#j:with" }),
  b("action", "a_connector", "connector", { action: "connector", target: "#account_op", data: "#j:with" }),
  b("action", "a_delay", "wait", { delay: "#j:time" }, { def: { time: "00:00:10" } }),
  b("action", "a_vars", "variables", { variables: "#j:values" }),
  b("action", "a_stop", "stop", { stop: "#why" }),
  b("action", "a_if", "if", { if: "@condition:all", then: "@action:then", else: "@action:else" }),
  b("action", "a_choose", "choose", { choose: "@option:options", default: "@action:default" }),
  b("option", "o_when", "when", { conditions: "@condition:all", sequence: "@action:do" }),
  b("action", "a_count", "repeat", { repeat: { count: "#n:times", sequence: "@action:do" } }, { def: { times: "3" } }),
  b("action", "a_while", "repeat while", { repeat: { while: "@condition:all", sequence: "@action:do" } }),
  b("action", "a_until", "repeat until", { repeat: { until: "@condition:all", sequence: "@action:do" } }),
  b("action", "a_each", "for each", { repeat: { for_each: "#j:items", sequence: "@action:do" } }),
];
/** A block holding any part this editor has no block for, as JSON text, so nothing is lost. */
export const RAW = ["trigger", "condition", "action", "option"].map((g) => b(g, `raw_${g}`, "other (JSON)", { json: "#json" }));
const BY_TYPE = Object.fromEntries([...SPECS, ...RAW].map((s) => [s.type, s]));

const ph = (v: unknown) => (typeof v === "string" ? /^([@#])(?:(\w+):)?(\w+)$/.exec(v) : null);
/** Every placeholder of a template, in order: kind "@" (a stack of `tag` blocks) or "#" (a field; `tag` n|j). */
export function holes(tpl: any): { kind: string; tag?: string; name: string }[] {
  const m = ph(tpl);
  if (m) return [{ kind: m[1]!, tag: m[2], name: m[3]! }];
  return tpl && typeof tpl === "object" ? Object.values(tpl).flatMap(holes) : [];
}

const list = (v: any): any[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const empty = (v: unknown) => v === undefined || v === "" || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
const chain = (s: any): any[] => { const o = []; for (let x = s?.block; x; x = x.next?.block) o.push(x); return o; };

function value(tag: string | undefined, text: string): unknown {
  if (text === "") return undefined;
  if (tag === "n") return Number.isFinite(+text) ? +text : text;
  if (tag === "j") { return tryParse(text, text); }
  return text;
}
/** A value as field text; a string that would read back as something else (a number, JSON) keeps its quotes. */
const show = (tag: string | undefined, v: unknown): string => {
  if (v == null) return "";
  if (tag !== "j") return String(v);
  if (typeof v !== "string") return JSON.stringify(v);
  if (v === "") return '""';
  try { JSON.parse(v); return JSON.stringify(v); } catch { return v; }
};

/** One saved block as the part of an automation it stands for. */
function out(s: any): any {
  const spec = BY_TYPE[s.type];
  if (!spec) return undefined;
  if (s.type.startsWith("raw_")) return value("j", s.fields?.json ?? "");
  const fill = (t: any): any => {
    const m = ph(t);
    if (!m) return isObj(t) ? Object.fromEntries(Object.entries(t).map(([k, x]) => [k, fill(x)] as const).filter(([, x]) => x === "" || !empty(x))) : t; // "" here was written as "" (a blank field gives undefined)
    return m[1] === "@" ? chain(s.inputs?.[m[3]!]).map(out).filter((x) => x !== undefined) : value(m[2], String(s.fields?.[m[3]!] ?? ""));
  };
  return fill(spec.tpl);
}
/** The automation a saved workspace shows: its workflow block, with the blocks inside as triggers, conditions and actions. */
export function toAutomation(state: any): Record<string, any> {
  const root = (state?.blocks?.blocks ?? []).find((x: any) => x.type === "automation");
  return root ? { ...out(root), ...tryParse(root.data ?? "{}", {}) } : {};
}

/** Does this part of an automation fit that template? Its first key must be there; later keys only when they hold a fixed word; nothing the block couldn't show. */
function fits(tpl: any, o: any): boolean {
  if (!isObj(tpl)) return true;
  if (!isObj(o)) return false;
  return Object.keys(o).every((k) => ({ service: "action", platform: "trigger" }[k] ?? k) in tpl) && Object.entries(tpl).every(([k, t], i) => {
    const x = read(o, k);
    if (x === undefined) return i > 0 && (isObj(t) || !!ph(t));
    const m = ph(t);
    return m ? m[1] === "@" || m[2] === "j" || x === null || typeof x !== "object" : isObj(t) ? fits(t, x) : k === "action" ? String(x).split(".")[0] === t : x === t;
  });
}
const read = (o: any, k: string) => (k === "action" ? o?.action ?? o?.service : k === "trigger" ? o?.trigger ?? o?.platform : o?.[k]);

/** One part as a saved block; one no block fits (or a bare string) becomes an "other (JSON)" block. */
function into(group: string, o: any): any {
  const spec = group === "root" ? BY_TYPE.automation! : SPECS.find((s) => s.group === group && fits(s.tpl, o));
  if (!spec) return { type: `raw_${group}`, fields: { json: JSON.stringify(o) } };
  const fields: Record<string, string> = {}, inputs: Record<string, any> = {};
  const fill = (t: any, x: any) => {
    const m = ph(t);
    if (!m) return void (isObj(t) && Object.entries(t).forEach(([k, y]) => fill(y, read(x, k))));
    if (m[1] === "#") { fields[m[3]!] = show(m[2], x); return; }
    const kids = list(x).map((y) => into(m[2]!, y));
    if (kids.length) inputs[m[3]!] = { block: kids.reduceRight<any>((next, k) => (next ? { ...k, next: { block: next } } : k), undefined) };
  };
  fill(spec.tpl, o);
  for (const k of Object.keys(spec.opts ?? {})) if (fields[k] === "" && spec.def?.[k]) fields[k] = spec.type === "t_state" ? "changed" : spec.def[k]!; // a dropdown can't be empty; a list trigger that names no event is one for changes
  return { type: spec.type, fields, inputs };
}
/** An automation (or a rule's older keys, as the app shows them) as a saved workspace: blocks only, the editor adds layout. */
export function fromAutomation(a: any): any {
  const { name, trigger, condition, action, ui: _, ...rest } = a, { alias = name, id, mode, triggers = trigger, conditions = condition, actions = action, ...more } = rest;
  return { blocks: { languageVersion: 0, blocks: [{ ...into("root", { alias, id, mode, triggers, conditions, actions }), data: JSON.stringify(more), x: 20, y: 20 }] } }; // `data`: the keys no field shows, kept on the block
}

/** The automation without its layout (`ui`), and a short fingerprint of it: layout is trusted only while the workflow is as it was saved. */
export const bare = ({ ui: _ui, ...a }: Record<string, any>) => a;
export function fingerprint(a: Record<string, any>): string {
  return x31(JSON.stringify(bare(a)));
}
