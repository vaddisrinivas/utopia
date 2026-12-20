// Multi-turn fix eval (MT1): a flawed app gets up to 3 follow-up messages from a scripted person; after each turn the same deterministic checks as the
// one-shot eval run again (check, opens, scripted add / edit / run, the structural checklist) and the loop stops on pass. Pure helpers; the runner is test/eval-multiturn.test.tsx.
export type Played = "pass" | "fail" | "n/a";
/** One check pass over an app: `met` / `unmet` are checklist feature ids that the structure can answer (the judge-only one is left out: no model in the checks). */
export type Check = { valid: boolean; renders: boolean; add: Played; edit: Played; run: Played; met: string[]; unmet: string[] };
export type Row = { id: string; kind: "fix" | "edit"; start: boolean; fixedAt: number | null; regressions: number; usd: number; ms: number; log?: { turn: number; msg: string; pass: boolean; unmet: string[]; regressed: string[]; notes?: string[] }[] };

export const passes = (c: Check) => c.valid && c.renders && c.add !== "fail" && c.edit !== "fail" && c.run !== "fail" && c.unmet.length === 0;
/** Everything that was fine before and is not now: play steps and checklist ids. */
export function regressions(prev: Check, now: Check): string[] {
  const out = (["add", "edit", "run"] as const).filter((k) => prev[k] !== "fail" && now[k] === "fail");
  return [...out, ...prev.met.filter((m) => now.unmet.includes(m)), ...(prev.renders && !now.renders ? ["renders"] : []), ...(prev.valid && !now.valid ? ["valid"] : [])];
}
const rate = (rows: Row[], turns = 3) => ({ n: rows.length, byTurn: Array.from({ length: turns }, (_, i) => rows.filter((r) => r.fixedAt !== null && r.fixedAt <= i + 1).length), regressions: rows.reduce((s, r) => s + r.regressions, 0) });
/** `byTurn[i]`: apps that passed by turn i+1 (cumulative). Apps that already pass at the start count as fixed at turn 1 only for edit rows (their request is turn 1). */
export const summary = (rows: Row[]) => ({ fix: rate(rows.filter((r) => r.kind === "fix")), edit: rate(rows.filter((r) => r.kind === "edit")), usd: rows.reduce((s, r) => s + r.usd, 0), ms: rows.reduce((s, r) => s + r.ms, 0) });
