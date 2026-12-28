import { isObj } from "@utopia/util/obj";
// utopia-check for `logic` (ADR 0067): shape, targets, names. Pure; returns plain-language problems.
type Obj = Record<string, unknown>;
const list = (v: unknown): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const KEYS = new Set(["type", "initial", "entry", "exit", "on", "always", "after", "invoke", "transaction", "states", "meta", "description", "tags", "history", "target", "output"]);

/** `known`: names the runtime has registered; when given, any other name is a problem. */
export function checkLogic(logic: unknown, known?: { guards?: string[]; actions?: string[]; actors?: string[] }): string[] {
  const out: string[] = [];
  if (logic === undefined) return out;
  if (!isObj(logic)) return ["logic: must be an object of named machines"];
  const has = (kind: "guards" | "actions" | "actors", n: unknown, at: string, what: string) => {
    if (typeof n !== "string") out.push(`${at}: ${what} must be a name (text), not inline code`);
    else if (known?.[kind] && !known[kind]!.includes(n)) out.push(`${at}: ${what} "${n}" isn't registered`);
  };
  for (const [name, m] of Object.entries(logic)) {
    const at = `logic.${name}`;
    if (!isObj(m) || !isObj(m.states)) { out.push(`${at}: needs "initial" and "states"`); continue; }
    if (typeof m.initial !== "string" || !(m.initial in m.states)) out.push(`${at}: initial "${String(m.initial)}" isn't a state`);
    const ids = new Set<string>(); // `#id` targets
    if (typeof m.id === "string") ids.add(m.id);
    const reached = new Set<string>([String(m.initial)]);
    const trans = (t: unknown, siblings: Obj, here: string) => {
      for (const x of list(t)) {
        const o = typeof x === "string" ? { target: x } : isObj(x) ? x : undefined;
        if (!o) { out.push(`${here}: a transition is a target name or { target, guard, actions }`); continue; }
        if (o.guard !== undefined) has("guards", o.guard, here, "guard");
        for (const a of list(o.actions)) has("actions", a, here, "action");
        const tg = o.target;
        if (tg === undefined) continue;
        if (typeof tg !== "string") { out.push(`${here}: target must be a state name`); continue; }
        const [first, next] = tg.replace(/^[#.]/, "").split(".");
        if (tg.startsWith("#") || tg.startsWith(".")) { reached.add(first); if (first === m.id && next) reached.add(next); } // "#machine.state"
        else if (!(first in siblings)) out.push(`${here}: target "${tg}" isn't a state`);
        else reached.add(first);
      }
    };
    const state = (s: unknown, siblings: Obj, key: string, path: string) => {
      const here = `${at}.${path}`;
      if (!isObj(s)) { out.push(`${here}: a state is an object`); return; }
      for (const k of Object.keys(s)) if (!KEYS.has(k)) out.push(`${here}: unknown key "${k}"`);
      for (const k of ["entry", "exit"]) for (const a of list(s[k])) has("actions", a, here, `${k} action`);
      for (const ev of Object.values(isObj(s.on) ? s.on : {})) trans(ev, siblings, here);
      trans(s.always, siblings, here);
      for (const ev of Object.values(isObj(s.after) ? s.after : {})) trans(ev, siblings, here);
      if (s.invoke !== undefined) {
        for (const inv of list(s.invoke)) {
          if (!isObj(inv)) { out.push(`${here}: invoke is an object`); continue; }
          has("actors", inv.src, here, "actor");
          if (inv.onError === undefined) out.push(`${here}: invoke "${String(inv.src)}" has no onError; errors are states, so give it one`);
          trans(inv.onDone, siblings, here); trans(inv.onError, siblings, here);
          const r = inv.retry;
          if (r !== undefined && !(isObj(r) && Number.isInteger(r.max) && (r.max as number) >= 0)) out.push(`${here}: retry is { max, delayMs?, factor? } with a whole number max`);
        }
      }
      if (s.transaction === true && !list(s.invoke).some((i) => isObj(i) && i.onError !== undefined) && !isObj(s.on)) out.push(`${here}: a transaction with no onError or events can never roll back`);
      if (isObj(s.states)) {
        if (typeof s.initial !== "string" || !(s.initial in s.states)) { if (s.type !== "parallel") out.push(`${here}: initial "${String(s.initial)}" isn't a child state`); }
        for (const [k, c] of Object.entries(s.states)) state(c, s.states as Obj, k, `${path}.${k}`);
      }
    };
    for (const [k, s] of Object.entries(m.states)) state(s, m.states, k, k);
    for (const k of Object.keys(m.states)) if (!reached.has(k)) out.push(`${at}.${k}: no transition leads here`);
  }
  return out;
}
