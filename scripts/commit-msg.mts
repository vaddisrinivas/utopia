// commit-msg hook body (ADR 0059): a commit that stages a core path must link an Accepted ADR ("ADR 0059"), and a commit on a lane branch (lane/<ID>) must cite one.
// Install once: git config core.hooksPath scripts/hooks      Plain Node (type stripping), no install needed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
// @ts-expect-error tsx-only script path
import { accepted, isCore, linked } from "./core-guard.mts";
// @ts-expect-error tsx-only script path
import { commitProblem, edited, FILE, FITNESS, fitnessProblem, onlyLowers, raised } from "./core-allow.mts";

export function problem(msg: string, staged: string[], branch: string, ok = accepted()): string | undefined {
  const text = msg.split("\n").filter((l) => !l.startsWith("#")).join("\n"), cited = linked(text), good = cited.some((n) => ok.has(n));
  if (/^(Merge|Revert|fixup!|squash!)/.test(text)) return undefined;
  if (!text.trim()) return "empty commit message";
  const core = staged.filter(isCore);
  if (core.length && !good) return `changes core (${core.slice(0, 3).join(", ")}) without linking an Accepted ADR: add "ADR NNNN" to the message (docs/decisions/0059-core-freeze.md)`;
  if (/^lane\//.test(branch) && !cited.length) return `lane commits cite their ADR: add "(ADR NNNN)" to the message (docs/roadmap/LANES.md)`;
  return undefined;
}

if (process.argv[1]?.endsWith("commit-msg.mts")) {
  const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).trim();
  const msg = readFileSync(process.argv[2], "utf8"), staged = git("diff", "--cached", "--name-only").split("\n").filter(Boolean);
  let lower = false; try { lower = staged.includes(FILE) && onlyLowers(git("show", `HEAD:${FILE}`), git("show", `:${FILE}`)); } catch { /* unparsable or new: not a pure ratchet */ }
  let onMaster = true; try { git("cat-file", "-e", `master:${FILE}`); } catch { onMaster = false; } // until the file exists on master, creating it is free (ADR 0090)
  let up = false; try { if (staged.includes(FITNESS)) up = raised(JSON.parse(git("show", `master:${FITNESS}`)), JSON.parse(git("show", `:${FITNESS}`))); } catch { /* absent on master: nothing to compare */ }
  const blob = (r: string) => { try { return git("rev-parse", r); } catch { return undefined; } };
  const own = edited(staged, blob), top = git("rev-parse", "--show-toplevel"), p = commitProblem(msg, own, top, lower, onMaster) ?? fitnessProblem(msg, own, top, up) ?? problem(msg, staged, git("rev-parse", "--abbrev-ref", "HEAD"));
  if (p) { console.error(`commit-msg: ${p}`); process.exit(1); }
}
