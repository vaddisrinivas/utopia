#!/usr/bin/env node
// Prune with data: lists test files that add no unique covered lines. A review list only: this never deletes or edits a test (ADR 0059).
//   node scripts/coverage-unique.mjs [dir]            read <dir>/<test name>.json, one istanbul/v8 coverage-final.json per test file (default review/coverage-per-test)
//   node scripts/coverage-unique.mjs --collect [t...] first run each test file (all of test/ by default) alone with coverage into that dir: slow, run it on demand
// A line counts as covered by a test when a statement starting on it ran. A test is listed when every line it covers is covered by some other test too.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Covered `file:line` keys of one coverage-final.json. */
export function linesOf(cov) {
  const out = new Set();
  for (const [file, f] of Object.entries(cov)) for (const [id, n] of Object.entries(f.s ?? {})) if (n > 0) out.add(`${file}:${f.statementMap[id].start.line}`);
  return out;
}

/** `{name: Set<line>}` → the tests with no line of their own, and every test's unique count. */
export function unique(byTest) {
  const seen = new Map();
  for (const lines of Object.values(byTest)) for (const l of lines) seen.set(l, (seen.get(l) ?? 0) + 1);
  const rows = Object.entries(byTest).map(([name, lines]) => ({ name, covered: lines.size, unique: [...lines].filter((l) => seen.get(l) === 1).length }));
  return { rows, redundant: rows.filter((r) => r.unique === 0).map((r) => r.name).sort() };
}

export function render(u, date = new Date().toISOString().slice(0, 10)) {
  return [`# Tests adding no unique covered lines (${date})`, "", "Review list only: nothing is deleted. A test may still guard behaviour the line counts cannot see (order, values, error text).", "",
    ...(u.redundant.length ? u.redundant.map((n) => `- ${n}`) : ["- none"]), "", `${u.redundant.length} of ${u.rows.length} test files.`, ""].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), collect = args.includes("--collect"), rest = args.filter((a) => a !== "--collect");
  let dir = "review/coverage-per-test";
  if (collect) {
    const tests = rest.length ? rest : readdirSync("test").filter((f) => /\.test\.tsx?$/.test(f)).map((f) => `test/${f}`);
    mkdirSync(dir, { recursive: true });
    for (const t of tests) {
      const out = join(dir, `.run-${basename(t)}`);
      spawnSync("npx", ["vitest", "run", t, "--coverage", "--coverage.reporter=json", `--coverage.reportsDirectory=${out}`, "--coverage.thresholds.lines=0", "--coverage.thresholds.functions=0", "--coverage.thresholds.branches=0", "--coverage.thresholds.statements=0"], { stdio: "ignore" });
      try { writeFileSync(join(dir, `${basename(t)}.json`), readFileSync(join(out, "coverage-final.json"))); } catch { console.error(`no coverage for ${t}`); }
    }
  } else if (rest[0]) dir = rest[0];
  const byTest = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => [f.replace(/\.json$/, ""), linesOf(JSON.parse(readFileSync(join(dir, f), "utf8")))]));
  const text = render(unique(byTest));
  mkdirSync("review", { recursive: true });
  writeFileSync("review/coverage-unique.md", text);
  console.log(text);
}
