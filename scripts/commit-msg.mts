// commit-msg hook body (ADR 0059): a commit that stages a core path must link an Accepted ADR ("ADR 0059"), and a commit on a lane branch (lane/<ID>) must cite one.
// Install once: git config core.hooksPath scripts/hooks      Plain Node (type stripping), no install needed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
// @ts-expect-error tsx-only script path
import { accepted, isCore, linked } from "./core-guard.mts";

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
  const p = problem(readFileSync(process.argv[2], "utf8"), git("diff", "--cached", "--name-only").split("\n").filter(Boolean), git("rev-parse", "--abbrev-ref", "HEAD"));
  if (p) { console.error(`commit-msg: ${p}`); process.exit(1); }
}
