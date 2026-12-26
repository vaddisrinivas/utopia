// Post-2.7 freeze (ADR 0075 amendment): once the v2.7.0 tag exists, a commit touching frozen paths (core-guard's CORE) must link an Accepted ADR and say "necessity: bug|security|primitive", or its lane (subject prefix) has an owner core-allow entry covering every core file (ADR 0094).
//   node scripts/freeze.mts [range]   default: v2.7.0..HEAD. No tag yet: no-op. Commits at or before the tag (or its Mirror-Of commit, for a mirror snapshot tag) are never checked. FREEZE_TAG overrides the tag name.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { accepted, CORE, isCore, linked } from "./core-guard.mts";
import { FILE, glob, parse } from "./core-allow.mts";

const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
export const NECESSITY = /^necessity:\s*(bug|security|primitive)\b/im;

/** True when an owner core-allow entry of `lane` covers every file (any status: merged entries record the grant). */
const owned = (lane: string, files: string[], es = existsSync(FILE) ? parse(readFileSync(FILE, "utf8")).entries ?? [] : []) => { const e = es.filter((x) => x.lane === lane && x.approvedBy === "owner"); return !!e.length && files.every((f) => e.some((x) => x.paths.some((p) => glob(p).test(f)))); };

/** Commits of `range` that change frozen paths without an Accepted ADR and a necessity line: "hash subject: files". */
export function violations(range: string, ok = accepted(new URL("../docs/decisions", import.meta.url).pathname)): string[] {
  const out: string[] = [];
  // only the commits that touch core are read (--full-history: none is simplified away): reading every commit since the tag took two minutes
  for (const c of git("log", "--no-merges", "--full-history", "--format=%H", range, "--", ...CORE.map((p) => `:(top)${p}`)).split("\n").filter(Boolean)) {
    const files = git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", c).split("\n").filter(isCore);
    const msg = git("log", "-1", "--format=%B", c);
    if (!files.length || owned(/^(\w+):/.exec(git("log", "-1", "--format=%s", c))?.[1] ?? "", files) || (linked(msg).some((n) => ok.has(n)) && NECESSITY.test(msg))) continue;
    out.push(`${c.slice(0, 9)} ${git("log", "-1", "--format=%s", c)}: ${files.slice(0, 4).join(", ")}${files.length > 4 ? ` and ${files.length - 4} more` : ""}`);
  }
  return out;
}

/** The commit the freeze starts from: a mirror-snapshot tag carries "Mirror-Of: <master commit>" (use it when that commit exists here); else the tag itself. */
export function frozenPoint(tag: string): string {
  const of = /^Mirror-Of:\s*([0-9a-f]{40})\s*$/m.exec(git("log", "-1", "--format=%B", `refs/tags/${tag}^{commit}`))?.[1];
  if (of) { try { git("cat-file", "-e", `${of}^{commit}`); return of; } catch { /* not in this clone */ } }
  return tag;
}

if (process.argv[1]?.endsWith("freeze.mts")) {
  const tag = process.env.FREEZE_TAG ?? "v2.7.0";
  try { git("rev-parse", "--verify", "--quiet", `refs/tags/${tag}`); } catch { console.log(`freeze: no ${tag} tag yet, nothing frozen`); process.exit(0); }
  const bad = violations(process.argv[2] ?? `${frozenPoint(tag)}..HEAD`);
  if (bad.length) { console.error(`::error::frozen since ${tag} (ADR 0075): these commits need an Accepted ADR ("ADR NNNN") and "necessity: bug|security|primitive":\n  ${bad.join("\n  ")}`); process.exit(1); }
  console.log(`freeze: no unrecorded change to frozen paths since ${tag}`);
}
