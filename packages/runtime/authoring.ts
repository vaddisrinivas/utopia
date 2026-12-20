// Authoring lint: screen ids, repeated labels in List rows, size/complexity thresholds, extension keys. Pure; package.ts's lint() adds these.
import type { UtopiaPackage } from "../../packages/spec/src/format";
import { checkLogic } from "./logic/check";
import { getAt, parsePointer } from "../../src/a2ui/pointer";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Extension keys: `x-<vendor>-name` or a reverse-DNS name (`com.example.thing`). Utopia never uses either, so no future key can clash. */
export const isExtensionKey = (k: string) => /^x-[a-z0-9]+-\S+$/i.test(k) || /^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)+$/i.test(k);

const LIMITS_WARN = { nesting: 5, chain: 5, fanIn: 20, components: 300 }; // nesting counts under --strict; components per screen: the hard limit is 400

const surfacesOf = (p: UtopiaPackage) => p.messages.flatMap((m) => ("createSurface" in m ? [m.createSurface as unknown as Record<string, unknown>] : []));
const defsOf = (s: Record<string, unknown>) => (Array.isArray(s.components) ? s.components.filter(isObj) : []);
const relative = (v: unknown) => /\$\{[^/$]|"@path":"[^/]/.test(JSON.stringify(v) ?? ""); // names something about this row

/** Screen ids are keys: kept apart from titles, so a translation or a reorder never renames them. */
function screenIds(p: UtopiaPackage, out: string[]) {
  for (const s of surfacesOf(p)) {
    const id = String(s.surfaceId);
    if (!/^[a-z][a-z0-9_-]*$/i.test(id)) out.push(`screen "${id}": an id is a key, not a title; use plain ASCII letters, digits, - or _ (a translation or a new title must never rename it)`);
    else if (/^(screen|page|view|step)[-_]?\d+$/i.test(id)) out.push(`screen "${id}": a positional id changes meaning when screens are reordered; name it for what it shows`);
  }
}

/** A Button in a List row with a fixed @accessibility.label says the same thing on every row (the author wrote one label, not one per row). */
function rowLabels(p: UtopiaPackage, out: string[]) {
  for (const s of surfacesOf(p)) {
    const defs = new Map(defsOf(s).map((d) => [d.id, d])), kids = (d: Record<string, unknown>) => [...(Array.isArray(d.children) ? d.children : []), d.child, d.trigger, d.content].flatMap((k) => (defs.has(k) ? [defs.get(k)!] : []));
    for (const list of defs.values()) {
      const tpl = isObj(list.children) ? defs.get(list.children.componentId) : undefined;
      if (list.component !== "List" || !tpl) continue;
      const seen = new Set<unknown>(), bad: string[] = [];
      const walk = (d: Record<string, unknown>) => {
        if (seen.has(d.id)) return;
        seen.add(d.id);
        const a = isObj(d["@accessibility"]) ? d["@accessibility"] : {};
        if (d.component === "Button" && typeof a.label === "string" && !relative(a.label)) bad.push(String(d.id));
        kids(d).forEach(walk);
      };
      walk(tpl);
      if (bad.length) out.push(`List ${String(list.id)}: ${bad.slice(0, 3).join(", ")} ${bad.length > 1 ? "have" : "has"} the same label on every row; give @accessibility.label the row's own title like "Edit \${title}"`);
    }
  }
}

/** Size thresholds: not errors, a prompt to split a large app before it is hard to follow. */
function metrics(p: UtopiaPackage, out: string[], strict: boolean) {
  const t = LIMITS_WARN, actions = isObj(p.utopia.actions) ? p.utopia.actions : {};
  const depth = (ops: unknown): number => (Array.isArray(ops) ? 1 + Math.max(0, ...ops.map((o) => (isObj(o) ? Math.max(0, ...["then", "else", "do"].map((b) => depth(o[b]))) : 0))) : 0);
  const calls = (ops: unknown): string[] => (Array.isArray(ops) ? ops.flatMap((o) => (isObj(o) ? [...(typeof o.call === "string" ? [o.call] : []), ...["then", "else", "do"].flatMap((b) => calls(o[b]))] : [])) : []);
  const chain = (n: string, seen: string[] = []): number => (seen.includes(n) ? seen.length : Math.max(seen.length + 1, ...calls(actions[n]).map((c) => (Object.hasOwn(actions, c) ? chain(c, [...seen, n]) : 0))));
  for (const [n, ops] of Object.entries(actions)) {
    if (strict && depth(ops) > t.nesting) out.push(`action ${n}: ${depth(ops)} levels of if/repeat inside each other (more than ${t.nesting}); split the inner part into its own action and call it`);
    if (chain(n) > t.chain) out.push(`action ${n}: calls ${chain(n)} actions deep (more than ${t.chain}); a long chain is hard to follow and slow to test`);
  }
  for (const [path, expr] of Object.entries(isObj(p.utopia.computed) ? p.utopia.computed : {})) {
    const n = new Set(JSON.stringify(expr).match(/"@path":"[^"]+"|\$\{[^}]+\}/g)).size;
    if (n > t.fanIn) out.push(`computed ${path}: reads ${n} different values (more than ${t.fanIn}); split it into smaller computed values`);
  }
  for (const s of surfacesOf(p)) if (defsOf(s).length > t.components) out.push(`screen ${String(s.surfaceId)}: ${defsOf(s).length} components (more than ${t.components}); blocks or a second screen keep it readable`);
}

const ARGS: Record<string, string[]> = { count: ["list", "where", "search", "below", "above", "only"], sum: ["list", "field"], avg: ["list", "field"], min: ["list", "field"], max: ["list", "field"], add: ["a", "b"], sub: ["a", "b"], mul: ["a", "b"], div: ["a", "b"], gt: ["a", "b"], lt: ["a", "b"], eq: ["a", "b"], neq: ["a", "b"], round: ["value", "digits"], sort: ["list", "by", "desc", "locale", "numeric"], percent: ["value", "total"] };
const MATH = new Set(["add", "sub", "mul", "div", "gt", "lt", "round", "percent"]), NUMERIC = /^-?(\d+\.?\d*|\.\d+)$/;

/** Calls whose arguments can't mean what they say: a wrong argument name, arithmetic on text, sum of a text field or of a field the list doesn't have. Types come from the starting data and `utopia.lists`; what can't be known is left alone. */
function flow(p: UtopiaPackage, out: string[]) {
  const start = Object.assign({}, ...surfacesOf(p).map((s) => (isObj(s.dataModel) ? s.dataModel : {}))) as Record<string, unknown>, lists = isObj(p.utopia.lists) ? p.utopia.lists : {};
  const kind = (v: unknown): "text" | "number" | undefined => {
    if (typeof v === "number") return "number";
    if (typeof v === "string" && !v.includes("${")) return NUMERIC.test(v.trim()) ? "number" : "text";
    const path = isObj(v) && typeof v["@path"] === "string" && v["@path"].startsWith("/") ? parsePointer(v["@path"]) : null, at = path?.length === 1 && !(path[0] in (isObj(p.utopia.computed) ? p.utopia.computed : {})) ? getAt(start, path) : undefined;
    return typeof at === "number" ? "number" : typeof at === "string" ? (NUMERIC.test(at.trim()) ? "number" : "text") : undefined;
  };
  const seen = new Set<string>(), tell = (m: string) => seen.has(m) || (seen.add(m), out.push(m));
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!isObj(v)) return;
    const name = v["@call"], args = isObj(v.args) ? v.args : {}, own = isObj(p.utopia.functions) && typeof name === "string" && name in p.utopia.functions;
    if (typeof name === "string" && name in ARGS && !own) {
      Object.keys(args).filter((k) => !ARGS[name].includes(k)).forEach((k) => tell(`${name}: no argument "${k}" (it takes ${ARGS[name].join(", ")})`));
      if (MATH.has(name)) for (const [k, a] of Object.entries(args)) if (ARGS[name].includes(k) && kind(a) === "text") tell(`${name}: ${k} is text (${isObj(a) ? String(a["@path"]) : JSON.stringify(a).slice(0, 20)}), not a number, so it counts as 0`);
      if (name === "eq" || name === "neq") { const [a, b] = [kind(args.a), kind(args.b)]; if (a && b && a !== b && isObj(args.a) !== isObj(args.b)) tell(`${name}: compares ${a} with ${b}, which are never equal`); }
      const lp = isObj(args.list) && typeof args.list["@path"] === "string" ? parsePointer(args.list["@path"]) : null, shape = lp?.length === 1 && isObj(lists[lp[0]]) ? lists[lp[0]] as Record<string, unknown> : undefined;
      if (shape && typeof args.field === "string" && ["sum", "avg", "min", "max"].includes(name)) {
        if (!(args.field in shape)) tell(`${name}: ${lp![0]} has no field "${args.field}" (it has ${Object.keys(shape).join(", ")})`);
        else if (!["number", "id"].includes(String(shape[args.field])) && !["date", "bool"].includes(String(shape[args.field]))) tell(`${name}: ${args.field} is ${String(shape[args.field])}, not a number`);
        else if (shape[args.field] === "id") tell(`${name}: ${args.field} is an id, which is never summed`);
      }
    }
    Object.values(v).forEach(walk);
  };
  walk([p.messages, p.utopia.computed, p.utopia.actions, p.utopia.functions]);
}

/** `move` reorders a list; a set or a bag has no order to keep. */
function kinds(p: UtopiaPackage, out: string[]) {
  const model = isObj(p.utopia.model) ? p.utopia.model : {};
  JSON.stringify(p.utopia.actions, (_, v) => { const m = isObj(v) && typeof v.move === "string" ? /^\/([^/]+)$/.exec(v.move)?.[1] : undefined, k = m && isObj(model[m]) ? (model[m] as Record<string, unknown>).kind : undefined; if (m && (k === "set" || k === "bag")) out.push(`move: ${m} is a ${String(k)}, which has no order to change; use kind "ordered" or drop the move`); return v; });
}

/** `strict` adds the checks most existing apps would fail (repeated row labels, deep nesting): `utopia-check --strict`. */
export function authoringLint(p: UtopiaPackage, strict = false): string[] {
  const out: string[] = [];
  screenIds(p, out);
  if (strict) rowLabels(p, out);
  metrics(p, out, strict);
  flow(p, out);
  kinds(p, out);
  out.push(...checkLogic((p.utopia as Record<string, unknown>).logic));
  return out;
}
