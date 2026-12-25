// The maintained-code metric: hand-written, non-blank lines in the files git tracks, by area. Generated files (*.gen.*, the JSON Schema, lockfiles, built catalogs)
// and prose (*.md) and fixtures (test/golden, test/corpus, snapshots) are left out; tests are counted apart, never in the total.
//   npm run size:code            prints the breakdown, fails if the total is more than `maxJump` lines over `baseline` in scripts/size-budget.json
// A real addition raises the baseline in the same commit (say why); a rewrite that shrinks the code lowers it, so the win stays.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
// @ts-expect-error tsx-only script path
import { budgetProblem, parse as parseAllow, FILE as ALLOW } from "./core-allow.mts";

export const area = (f: string): string => {
  const top = f.split("/")[0];
  if (/\.test\.|^test\/(golden|corpus|fixtures|baselines|parity|__snapshots__)\/|__snapshots__/.test(f) || top === "test") return "tests";
  if (/\/vendor\/|\.icns$|\.gen\.|\.schema\.json$|^package-lock\.json$|^docs\/|^public\/|\.lock$|\.md$|\.(png|jpe?g|ttf|otf|webp|mp3|wav|riv|json5?)$/.test(f) && !f.startsWith("apps/")) return "skip";
  if (["src", "packages", "scripts", "apps", "games", "eval"].includes(top)) return top;
  if (top === "targets") return "native shells";
  if (["desktop", "modules", "plugins"].includes(top)) return "native shells";
  return f.includes("/") && top !== ".github" ? "skip" : "config"; // root files and .github
};
/** A raised baseline or budget needs a new "why" in the same file: returns the complaint, or undefined. `before` is the file as it was on master. */
export function reasonMissing(before: Record<string, unknown> | undefined, now: Record<string, unknown>): string | undefined {
  if (!before) return undefined;
  const up = ["baseline", "packages", "maxJump"].filter((k) => Number(now[k] ?? 0) > Number(before[k] ?? 0));
  return up.length && (!now.why || now.why === before.why) ? `scripts/size-budget.json raises ${up.join(", ")} without a new "why": say what the lines are for` : undefined;
}
/** Where the lines came from: `git diff --numstat` text to the folders that grew, largest first. */
export function grew(numstat: string, only?: string): string {
  const by: Record<string, number> = {};
  for (const l of numstat.split("\n")) {
    const [add, del, f] = l.split("\t");
    if (!f || add === "-" || ["skip", "tests", "apps"].includes(area(f)) || (only && area(f) !== only)) continue;
    const dir = f.split("/").slice(0, -1).slice(0, 2).join("/") || ".";
    by[dir] = (by[dir] ?? 0) + Number(add) - Number(del);
  }
  const top = Object.entries(by).filter(([, n]) => n > 0).sort(([, x], [, y]) => y - x).slice(0, 5);
  return top.length ? ` Grew since master: ${top.map(([d, n]) => `${d}/ +${n}`).join(", ")}.` : "";
}
export const lines = (text: string) => text.split("\n").filter((l) => l.trim()).length;

export function measure(files: string[], read: (f: string) => string) {
  const by: Record<string, number> = {};
  for (const f of files) { const a = area(f); if (a !== "skip") by[a] = (by[a] ?? 0) + lines(read(f)); }
  const { tests = 0, apps = 0, ...code } = by; // apps are data (spec files), counted apart like tests
  return { code, tests, apps, total: Object.values(code).reduce((a, b) => a + b, 0) };
}

if (process.argv[1]?.endsWith("size-code.mts")) {
  const files = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean);
  const m = measure(files, (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } }), budget = JSON.parse(readFileSync("scripts/size-budget.json", "utf8")) as { baseline: number; src?: number; packages?: number; maxJump: number; why?: string };
  let before: Record<string, unknown> | undefined;
  try { before = JSON.parse(execFileSync("git", ["show", "master:scripts/size-budget.json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { /* no master here (a clean clone): nothing to compare */ }
  const allow = parseAllow(readFileSync(ALLOW, "utf8")); budget.src = allow.budget.src; // the src ceiling lives in core-allow.yaml (ADR 0090): it only ratchets down; a raise needs an owner entry there
  let allowBefore; try { allowBefore = parseAllow(execFileSync("git", ["show", `master:${ALLOW}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { /* none on master yet */ }
  const noRaise = budgetProblem(allowBefore, allow); if (noRaise) { console.error(`::error::${noRaise}`); process.exitCode = 1; }
  const noWhy = reasonMissing(before, budget);
  if (noWhy) { console.error(`::error::${noWhy}`); process.exitCode = 1; }
  for (const [a, n] of Object.entries(m.code).sort(([, x], [, y]) => y - x)) console.log(`${a.padEnd(14)} ${String(n).padStart(8)}`);
  console.log(`${"total".padEnd(14)} ${String(m.total).padStart(8)}  (baseline ${budget.baseline}, may grow ${budget.maxJump} before this fails)\n${"apps (data)".padEnd(14)} ${String(m.apps).padStart(8)}  (counted apart)\n${"tests".padEnd(14)} ${String(m.tests).padStart(8)}  (counted apart)`);
  // src/ is the core (ADR 0059: the renderer, A2UI, the routes, boot) and the shell around it (ADR 0036); packages/ is everything else that is code. Each has its own budget, about 3% over what it is:
  // a feature that is a JSON app or a package should not show up in src/ at all, so growth there fails first.
  let numstat = "";
  try { numstat = execFileSync("git", ["diff", "--numstat", "--no-renames", "master...HEAD"], { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] }); } catch { /* no master here */ }
  for (const k of ["src", "packages"] as const) if (budget[k] && (m.code[k] ?? 0) > budget[k]!) { console.error(`::error::${k}/ is ${m.code[k]} lines, over its budget of ${budget[k]} by ${m.code[k]! - budget[k]!}${k === "src" ? ": core is frozen (docs/decisions/0059-core-freeze.md); is this a JSON app or a package instead?" : ": is that what this change should cost? If so, raise it in scripts/size-budget.json and say why."}${grew(numstat, k)}`); process.exitCode = 1; }
  if (m.total > budget.baseline + budget.maxJump) { console.error(`::error::maintained code is ${m.total - budget.baseline} lines over the baseline (limit ${budget.maxJump}): is that what this change should cost? If so, raise "baseline" in scripts/size-budget.json and say why. That is ${m.total - budget.baseline - budget.maxJump} over.${grew(numstat)}`); process.exit(1); }
}
