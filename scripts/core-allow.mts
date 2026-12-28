// Core access is granted only by docs/decisions/core-allow.yaml (ADR 0090). Plain functions + a small CLI, used by freeze.mts, size-code.mts and commit-msg.mts; `lane` and `ratchet` are run by hand.
//   npx tsx scripts/core-allow.mts lane <ID> [tree]   exit 1 + reason unless the lane's core changes are covered by an open entry and net <= maxNet (tree: the lane worktree, default cwd)
//   npx tsx scripts/core-allow.mts ratchet            lower budget.src to the current src total when core shrank (writes the file; the owner commits it)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import YAML from "yaml";
// @ts-expect-error tsx-only script path
import { isCore } from "./core-guard.mts";

export const FILE = "docs/decisions/core-allow.yaml";
export type Entry = { lane: string; status?: string; paths: string[]; maxNet: number; reason: string; whyNotOuter?: string; principles?: string; approvedBy: string; date: string };
export type Allow = { version: number; budget: { src: number; raises?: { lane: string; lines: number; reason: string; approvedBy: string; date: string }[] }; entries: Entry[] };
export const REASONS = ["dep-break", "impossible", "better-in-core"];
/** An open entry must say why core (one of REASONS), why registry/tokens/JSON cannot do it, and which principle it keeps. */
export const entryProblem = (e: Entry): string | undefined =>
  !REASONS.includes(e.reason) ? `${FILE}: entry ${e.lane} needs reason: ${REASONS.join("|")}` : !e.whyNotOuter?.trim() ? `${FILE}: entry ${e.lane} needs a whyNotOuter` : !e.principles?.trim() ? `${FILE}: entry ${e.lane} needs principles` : undefined;
export const parse = (text: string): Allow => YAML.parse(text) as Allow;

export const glob = (g: string) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\0/g, ".*")}$`);
/** Why this lane may not leave `files` (path -> net lines vs its merge-base) in core, or undefined. Only open, owner-approved entries grant anything. */
export function laneProblem(id: string, allow: Allow, files: Record<string, number>): string | undefined {
  const core = Object.keys(files).filter(isCore);
  if (!core.length) return undefined;
  const e = (allow.entries ?? []).filter((x) => x.lane === id && x.status !== "merged" && x.approvedBy === "owner");
  if (!e.length) return `lane ${id} changes core (${core.slice(0, 4).join(", ")}) but ${FILE} has no open entry for it: only the owner adds one (ADR 0090)`;
  const bad = e.map(entryProblem).find(Boolean); if (bad) return bad;
  const out = core.filter((f) => !e.some((x) => x.paths.some((p) => glob(p).test(f))));
  if (out.length) return `lane ${id} touches core outside its ${FILE} entry (${e.flatMap((x) => x.paths).join(", ")}): ${out.slice(0, 4).join(", ")}`;
  const net = core.reduce((a, f) => a + files[f], 0), max = Math.max(...e.map((x) => x.maxNet));
  return net > max ? `lane ${id} adds ${net} net lines to core, its ${FILE} entry allows ${max}` : undefined;
}
/** The budget may only rise with a new `raises` entry; `before` is the file on master. */
export function budgetProblem(before: Allow | undefined, now: Allow): string | undefined {
  if (!before || now.budget.src <= before.budget.src) return undefined;
  return (now.budget.raises?.length ?? 0) > (before.budget.raises?.length ?? 0) ? undefined : `${FILE} raises budget.src ${before.budget.src} -> ${now.budget.src} without a new budget.raises entry (owner only, ADR 0090)`;
}
/** After a merge: the ceiling follows the code down, never up. */
export const ratchet = (ceiling: number, srcTotal: number): number => Math.min(ceiling, srcTotal);
/** commit-msg rule: a commit that changes core-allow.yaml needs "Approved-by: owner" and may not come from a lane worktree. A pure ratchet (budget.src lowered, nothing else) is exempt. */
export function commitProblem(msg: string, staged: string[], top: string, ratchetOnly = false, onMaster = true): string | undefined {
  if (!staged.includes(FILE) || ratchetOnly || !onMaster) return undefined;
  if (top.includes("/.claude/worktrees/")) return `${FILE} cannot be changed from a lane worktree (ADR 0090): the owner edits it in the main checkout`;
  return /^Approved-by: owner\s*$/m.test(msg) ? undefined : `${FILE} changes need the trailer "Approved-by: owner" (ADR 0090)`;
}
/** Staged files that really differ from master: a merge that brings master's own blob is not an edit. `blob(ref)` returns the object id or undefined. */
export const edited = (staged: string[], blob: (ref: string) => string | undefined): string[] => staged.filter((f) => blob(`:${f}`) !== blob(`master:${f}`));
export const FITNESS = "test/core-fitness.json";
/** True when any number in `now` is higher than the same path in `before` (new keys count as raised). */
export function raised(before: unknown, now: unknown): boolean {
  if (typeof now === "number") return typeof before !== "number" || now > before;
  if (now && typeof now === "object") return Object.entries(now).some(([k, v]) => raised((before as Record<string, unknown> | undefined)?.[k], v));
  return false;
}
/** commit-msg rule: raising a core-fitness ceiling is owner-only, like core-allow.yaml; decreases are free. */
export function fitnessProblem(msg: string, staged: string[], top: string, wasRaised: boolean): string | undefined {
  if (!staged.includes(FITNESS) || !wasRaised) return undefined;
  if (top.includes("/.claude/worktrees/")) return `${FITNESS} cannot be raised from a lane worktree (ADR 0090): the owner edits it in the main checkout`;
  return /^Approved-by: owner\s*$/m.test(msg) ? undefined : `raising ${FITNESS} needs the trailer "Approved-by: owner" (ADR 0090)`;
}
/** True when the staged change to the file only lowers budget.src. */
export function onlyLowers(oldText: string, newText: string): boolean {
  const a = parse(oldText), b = parse(newText);
  return b.budget.src < a.budget.src && JSON.stringify({ ...a, budget: { ...a.budget, src: 0 } }) === JSON.stringify({ ...b, budget: { ...b.budget, src: 0 } });
}

const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
function laneFiles(tree: string): Record<string, number> {
  const base = git("-C", tree, "merge-base", "master", "HEAD").trim(), out: Record<string, number> = {};
  for (const l of git("-C", tree, "diff", "--numstat", base).split("\n").filter(Boolean)) { const [a, d, f] = l.split("\t"); if (isCore(f)) out[f] = (Number(a) || 0) - (Number(d) || 0); }
  return out;
}
if (process.argv[1]?.endsWith("core-allow.mts")) {
  const [cmd, id, tree = "."] = process.argv.slice(2);
  if (cmd === "lane") {
    // the entries come from master, never from the lane's own copy: a lane cannot grant itself access
    let text = process.env.CORE_ALLOW_TEXT ?? ""; // tests and dry runs; otherwise master's copy, and no copy means no grants
    if (!text) try { text = git("-C", tree, "show", `master:${FILE}`); } catch { text = "version: 1\nbudget: { src: 0 }\nentries: []"; }
    const p = laneProblem(id, parse(text), laneFiles(tree));
    if (p) { console.error(p); process.exit(1); }
  } else if (cmd === "ratchet") {
    // size-code.mts imports this file: awaiting it at the top level here never settles, so the work runs after this module has finished
    // @ts-expect-error tsx-only script path
    void import("./size-code.mts").then(({ measure }: { measure: (f: string[], r: (f: string) => string) => { code: { src?: number } } }) => {
      const files = git("ls-files").split("\n").filter(Boolean), m = measure(files, (f: string) => { try { return readFileSync(f, "utf8"); } catch { return ""; } });
      const allow = parse(readFileSync(FILE, "utf8")), next = ratchet(allow.budget.src, m.code.src ?? 0);
      if (next < allow.budget.src) { writeFileSync(FILE, readFileSync(FILE, "utf8").replace(/^(  src: )\d+/m, `$1${next}`)); console.log(`ratchet: src ceiling ${allow.budget.src} -> ${next}`); } else console.log("ratchet: nothing to lower");
    });
  }
}
