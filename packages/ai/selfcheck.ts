// Self-check after an AI edit (MT1): what a rewrite of the whole file tends to get wrong, found by code so the repair round can say it.
// Pure; no model. Parts are named the way the person would see them (list, action, relation, rule, state machine, schedule, share).
import { changes } from "@utopia/runtime/about";
import type { UtopiaPackage } from "@utopia/runtime/package";

type Obj = Record<string, any>;
export { EDIT_RULES } from "./extract";

const keys = (o: unknown) => Object.keys((o ?? {}) as Obj);
/** Named parts of an app that an edit could lose. */
export function parts(p: UtopiaPackage): Set<string> {
  const u = p.utopia as unknown as Obj, s = new Set<string>();
  for (const l of keys(u.lists)) s.add(`list ${l}`);
  for (const a of keys(u.actions)) s.add(`action ${a}`);
  for (const a of keys(u.computed)) s.add(`computed ${a}`);
  for (const [l, m] of Object.entries<Obj>(u.model ?? {})) {
    for (const r of keys(m.relations)) s.add(`relation ${l}.${r}`);
    if (m.states) s.add(`state machine ${l}`);
    for (const k of ["unique", "required", "checks"]) if (m[k]?.length) s.add(`rule ${l}.${k}`);
  }
  (u.schedule ?? []).forEach((_: unknown, i: number) => s.add(`schedule ${i + 1}`));
  (u.shares ?? []).forEach((_: unknown, i: number) => s.add(`share ${i + 1}`));
  return s;
}
/** Parts of `base` that `next` no longer has. */
export const dropped = (base: UtopiaPackage, next: UtopiaPackage): string[] => { const n = parts(next); return [...parts(base)].filter((x) => !n.has(x)); };

const REMOVAL = /\b(remov|delet|drop|get rid|without|replace|instead|simplif|merge|combine|rename)/i;
/** Notes for the repair round: the edit changed nothing, or it lost parts the request did not ask to lose. Empty = fine. */
export function editNotes(base: UtopiaPackage, next: UtopiaPackage, request: string): string[] {
  if (!changes(base, next).length && JSON.stringify(base) === JSON.stringify(next)) return ["the app is unchanged: make the change that was asked"];
  const lost = REMOVAL.test(request) ? [] : dropped(base, next);
  const asked = intentNotes(request, next);
  return [...asked, ...(lost.length ? [`the edit dropped ${lost.slice(0, 8).join(", ")}: restore ${lost.length > 1 ? "them" : "it"} unless the request asked to remove it`] : [])];
}

/** The in-app probe for `generate(..., { probe })`: opens the edited app headless and plays add / edit / run (appEval.ts, loaded only now). Notes about device calls are dropped: this host has no device. */
export const probeNotes = async (pkg: UtopiaPackage): Promise<string[]> =>
  (await (await import("./staticscore")).staticScore(pkg)).notes.filter((n) => !/native|device|not available|permission/i.test(n));

/** What a request in plain words needs in the file. [request words, what the edited app has (any of these parts), the hint]. Deterministic: no model judges it. */
const INTENT: [RegExp, RegExp, string][] = [
  [/\b(remind|reminder|notify|alert me|every (day|week|month|morning|evening)|each (day|week|month)|the (day|evening|night) before)\b/i, /^schedule /, "the request asks for a reminder or a repeat: add utopia.schedule [{run, every, at}] (and the notify permission with a notify op)"],
  [/\b(can'?t|cannot|must not|must never|never|no more than|at most|not more than|over (its |the )?(capacity|limit)|don'?t let|do not let|should not|refuse|only if|not allow)\b/i, /^(rule |state machine |relation )/, "the request asks for a rule: put it in the model (model.<list>.checks, required, unique, states with needs, or a relation with onDelete block), not only in text"],
  [/\b(link|linked|belongs? to|each .{1,30} (to|with) an? |pick (who|which)|assign|attach)\b/i, /^relation /, "the request links two lists: add model.<list>.relations.<field> {to, kind, onDelete} and an id field that points at the other list"],
  [/\b(share|shared|with (my|the) (partner|family|team|other|parents))\b/i, /^share /, "the request shares data: add the list name to utopia.shares"],
  [/\b(move|columns?|stages?|accept|decline|approve|workflow)\b/i, /^state machine /, "the request has steps or stages: add model.<list>.states {field, start, moves}"],
];
export function intentNotes(request: string, next: UtopiaPackage): string[] {
  const have = [...parts(next)];
  return INTENT.filter(([ask, need]) => ask.test(request) && !have.some((p) => need.test(p))).map(([, , hint]) => hint);
}
