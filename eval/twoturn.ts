// Two-turn eval (--turns 2): turn 1 is the prompt; if the app is short of the target, turn 2 is a simulated person's correction built
// deterministically from what the target has and the app lacks ("also needs X, Y"). Reports pass@1 and pass@2.
import { facts, sameField } from "./reference/score";

const names = (s: Set<string>) => [...s].sort();
/** Target fields and action ops the app lacks, by the scorer's own matching (synonyms, compatible types). Sorted, so the same input gives the same text. */
export function missing(target: unknown, got: unknown): { fields: string[]; ops: string[] } {
  const t = facts(target), g = facts(got);
  const has = (f: string) => [...g.fields].some((x) => sameField(f, t.types.get(f), x, g.types.get(x)));
  return { fields: names(t.fields).filter((f) => !has(f)), ops: names(t.ops).filter((o) => !g.ops.has(o)) };
}
/** "" when nothing is missing (no second turn). Capped at 5 of each so the message stays a message. */
export function correction(target: unknown, got: unknown): string {
  const m = missing(target, got), parts = [m.fields.length ? `fields ${m.fields.slice(0, 5).join(", ")}` : "", m.ops.length ? `actions ${m.ops.slice(0, 5).join(", ")}` : ""].filter(Boolean);
  return parts.length ? `Also needs ${parts.join(" and ")}.` : "";
}
export type TwoTurn = { id: string; pass1: boolean; pass2: boolean };
/** pass@2 counts a first-turn pass too. */
export const passAt = (rows: TwoTurn[]) => ({ n: rows.length, pass1: rows.filter((r) => r.pass1).length, pass2: rows.filter((r) => r.pass1 || r.pass2).length });
export const passLine = (rows: TwoTurn[]) => { const p = passAt(rows); return `pass@1 ${p.pass1}/${p.n}  pass@2 ${p.pass2}/${p.n}`; };
