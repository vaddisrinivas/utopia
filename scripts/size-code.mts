// The maintained-code metric: hand-written, non-blank lines in the files git tracks, by area. Generated files (*.gen.*, the JSON Schema, lockfiles, built catalogs)
// and fixtures (test/golden, test/corpus, snapshots) are left out; tests are counted apart, never in the total.
//   npm run size:code            prints the breakdown, fails if the total is more than `maxJump` lines over `baseline` in scripts/size-budget.json
// A real addition raises the baseline in the same commit (say why); a rewrite that shrinks the code lowers it, so the win stays.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export const area = (f: string): string => {
  const top = f.split("/")[0];
  if (/\.test\.|^test\/(golden|corpus|fixtures|baselines|parity|__snapshots__)\/|__snapshots__/.test(f) || top === "test") return "tests";
  if (/\.gen\.|\.schema\.json$|^package-lock\.json$|^docs\/|^public\/|\.lock$|\.(png|jpe?g|ttf|otf|webp|mp3|wav|riv|json5?)$/.test(f) && !f.startsWith("apps/")) return "skip";
  if (["src", "packages", "scripts", "apps", "games", "eval"].includes(top)) return top;
  if (top === "targets") return "native shells";
  if (["desktop", "modules", "plugins"].includes(top)) return "native shells";
  return f.includes("/") && top !== ".github" ? "skip" : "config"; // root files and .github
};
export const lines = (text: string) => text.split("\n").filter((l) => l.trim()).length;

export function measure(files: string[], read: (f: string) => string) {
  const by: Record<string, number> = {};
  for (const f of files) { const a = area(f); if (a !== "skip") by[a] = (by[a] ?? 0) + lines(read(f)); }
  const { tests = 0, apps = 0, ...code } = by; // apps are data (spec files), counted apart like tests
  return { code, tests, apps, total: Object.values(code).reduce((a, b) => a + b, 0) };
}

if (process.argv[1]?.endsWith("size-code.mts")) {
  const files = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean);
  const m = measure(files, (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } }), budget = JSON.parse(readFileSync("scripts/size-budget.json", "utf8")) as { baseline: number; shell?: number; maxJump: number };
  for (const [a, n] of Object.entries(m.code).sort(([, x], [, y]) => y - x)) console.log(`${a.padEnd(14)} ${String(n).padStart(8)}`);
  console.log(`${"total".padEnd(14)} ${String(m.total).padStart(8)}  (baseline ${budget.baseline}, may grow ${budget.maxJump} before this fails)\n${"apps (data)".padEnd(14)} ${String(m.apps).padStart(8)}  (counted apart)\n${"tests".padEnd(14)} ${String(m.tests).padStart(8)}  (counted apart)`);
  // The shell (ADR 0036) is src/: parser, renderer, bridges, capabilities. It should shrink as screens become apps; growing past its budget fails.
  if (budget.shell && (m.code.src ?? 0) > budget.shell) { console.error(`::error::the shell (src/) is ${m.code.src} lines, over its budget of ${budget.shell}: is this a capability or bridge, not UI?`); process.exitCode = 1; }
  if (m.total > budget.baseline + budget.maxJump) { console.error(`::error::maintained code is ${m.total - budget.baseline} lines over the baseline (limit ${budget.maxJump}): is that what this change should cost? If so, raise "baseline" in scripts/size-budget.json and say why.`); process.exit(1); }
}
