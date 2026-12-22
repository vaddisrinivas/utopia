// The core is frozen (docs/decisions/0059-core-freeze.md): "we never ever want to touch core". Core is the renderer, A2UI, the routes and boot, and the native-op registry; every
// other feature is a JSON app (apps/) or a package (packages/). A commit that changes a core path needs an Accepted ADR it links ("ADR 0059" in its message, or in the PR body).
//   node scripts/core-guard.mts [range]     range: a git revision range (CI: base..head of the pull request; mirror.sh: since the last snapshot; default: since the last snapshot)
//   PR_BODY=...                             the pull request's text; an ADR linked there covers every commit of the range
// Plain Node (type stripping), so CI needs no install.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";

/** What counts as core. A path is core when it equals an entry or sits under one that ends in "/". */
export const CORE = [
  "packages/core/", "packages/a2ui/", "src/app/",                            // the renderer, the protocol, the routes and the boot (src/app/_layout.tsx) (ADR 0098)
  "src/renderer/", "src/a2ui/",                                              // tombstones: the old paths stay core for one release so a lane resurrecting one is flagged (ADR 0098)
  "packages/util/brand.ts", "packages/util/brandErrors.ts", "app.config.ts",   // who the app is, which natives it links
  "packages/native/registry.ts",                                            // the native-op registry: the one door to the hardware
  "bootstrap/",                                                             // the frozen bootstrap JSON every device boots (ADR 0076), signed in bootstrap/manifest.json by scripts/bootstrap-sign.mts
];
export const isCore = (f: string) => CORE.some((c) => (c.endsWith("/") ? f.startsWith(c) : f === c));

const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
/** Numbers of the Accepted ADRs (docs/decisions/NNNN-*.md with "- Status: Accepted"). */
export const accepted = (dir = "docs/decisions"): Set<string> => new Set(readdirSync(dir).flatMap((f) => (/^\d{4}-.*\.md$/.test(f) && /^- Status: Accepted\b/m.test(readFileSync(`${dir}/${f}`, "utf8")) ? [f.slice(0, 4)] : [])));
/** The ADR numbers a text links ("ADR 0036", "ADR-0036", "docs/decisions/0036-..."). */
export const linked = (text: string): string[] => [...text.matchAll(/(?:ADRs?[ -]?|decisions\/)(\d{4}\b(?:(?:,\s*|\s+and\s+)\d{4}\b)*)/gi)].flatMap((m) => m[1].match(/\d{4}/g)!); // "ADR 0036", "ADRs 0060, 0061 and 0063"

/** Commits of `range` that change core without linking an Accepted ADR (in the commit, or in `body`): "hash subject: files". */
/** The commit that froze core (it added ADR 0059): commits that don't descend from it came before the rule and are not held to it. */
const frozeAt = () => { try { return git("log", "--diff-filter=A", "--format=%H", "-1", "--", "docs/decisions/0059-core-freeze.md") || undefined; } catch { return undefined; } };
const after = (froze: string | undefined, c: string) => { if (!froze) return true; try { git("merge-base", "--is-ancestor", froze, c); return true; } catch { return false; } };
export function violations(range: string, body = "", ok = accepted(), froze = frozeAt()): string[] {
  const covered = linked(body).some((n) => ok.has(n)), out: string[] = [];
  for (const c of git("log", "--no-merges", "--format=%H", range).split("\n").filter(Boolean)) {
    if (!after(froze, c)) continue;
    const files = git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", c).split("\n").filter(isCore);
    if (!files.length || covered || linked(git("log", "-1", "--format=%B", c)).some((n) => ok.has(n))) continue;
    out.push(`${c.slice(0, 9)} ${git("log", "-1", "--format=%s", c)}: ${files.slice(0, 4).join(", ")}${files.length > 4 ? ` and ${files.length - 4} more` : ""}`);
  }
  return out;
}

if (process.argv[1]?.endsWith("core-guard.mts")) {
  // no range: what is new since the last snapshot of this branch (the Mirror-Of trailer of the latest snapshot on origin/main, as mirror.sh reads it)
  const since = () => { try { return git("log", "-1", "--grep=^Mirror-Of: [0-9a-f]\\{40\\}$", "-E", "--format=%B", "origin/main").match(/^Mirror-Of: ([0-9a-f]{40})$/m)?.[1]; } catch { return undefined; } };
  const range = process.argv[2] ?? process.env.CORE_GUARD_RANGE ?? `${since() ?? "none"}..HEAD`;
  if (!/\.\./.test(range) || !existsSync(".git")) { console.log(`core-guard: no range to check (${range}), skipped`); process.exit(0); }
  try { git("rev-parse", "--verify", "--quiet", range.split("..")[0]); } catch { console.log(`core-guard: ${range.split("..")[0]} is not here, skipped`); process.exit(0); }
  const bad = violations(range, process.env.PR_BODY ?? "");
  if (bad.length) {
    console.error(`::error::these commits change core (${CORE.join(", ")}) without linking an Accepted ADR:\n  ${bad.join("\n  ")}\nNew features are JSON apps (apps/) or packages (packages/), never core. If core really must change, write the ADR, get it Accepted, and name it ("ADR NNNN") in the commit message or the PR body (docs/decisions/0059-core-freeze.md).`);
    process.exit(1);
  }
  console.log(`core-guard: ${range}: no unrecorded change to core`);
}
