#!/usr/bin/env node
// Mutation testing on demand: `node scripts/mutation.mjs [--report-only]`. Runs Stryker (stryker.demand.config.mjs) over packages/runtime/capabilities.ts,
// packages/runtime/logic and packages/sync/storage, then writes a short score report to review/mutation-demand/REPORT.md. Not in CI, not in the release gate (ADR 0059).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = "review/mutation-demand";

/** Score = (killed + timeout) / (all except ignored, no-coverage counts as a miss), per file and in all, from Stryker's mutation-testing-report JSON. */
export function score(report) {
  const rows = Object.entries(report.files ?? {}).map(([file, f]) => {
    const c = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 };
    for (const m of f.mutants) if (m.status in c) c[m.status]++;
    const total = c.Killed + c.Timeout + c.Survived + c.NoCoverage;
    return { file, ...c, total, pct: total ? (100 * (c.Killed + c.Timeout)) / total : 100 };
  });
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0), total = sum("total");
  return { rows, total, pct: total ? (100 * (sum("Killed") + sum("Timeout"))) / total : 100 };
}

export function render(s, date = new Date().toISOString().slice(0, 10)) {
  const line = (r) => `| ${r.file} | ${r.Killed + r.Timeout} | ${r.Survived} | ${r.NoCoverage} | ${r.pct.toFixed(1)}% |`;
  return [`# Mutation score ${date}`, "", `Overall: ${s.pct.toFixed(1)}% of ${s.total} mutants caught.`, "", "| File | Caught | Survived | No test | Score |", "| --- | --- | --- | --- | --- |", ...[...s.rows].sort((a, b) => a.pct - b.pct).map(line), ""].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--report-only")) {
    const r = spawnSync("npx", ["stryker", "run", "stryker.demand.config.mjs"], { stdio: "inherit" });
    if (r.status) process.exit(r.status);
  }
  const json = `${OUT}/mutation.json`;
  if (!existsSync(json)) { console.error(`no ${json}: run without --report-only first`); process.exit(1); }
  const text = render(score(JSON.parse(readFileSync(json, "utf8"))));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/REPORT.md`, text);
  console.log(text);
}
