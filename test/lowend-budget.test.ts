// @no-shell
// Moto G60 budgets (ADR 0067): what an app costs to open on a phone ~6x slower than this Mac (Moto G60: Snapdragon 732G, 4 GB; measured
// as 4-6x on JS-bound work), as a test. Per app: JSON size on disk, and CPU ms to parse + compile + lint + start the runtime (the first screen's
// data step, before any pixels). Budgets are on the Mac number x MOTO; the worst apps are named so a slowdown or a bloat fails here.
// Table: `PERF_PRINT=1 npx vitest run test/lowend-budget.test.ts`. Change a budget only with the reason in the commit.
import { readFileSync, statSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { fullFiles, compile, KEPT } from "../scripts/lib/catalog";
import { AppRuntime } from "@utopia/runtime/runtime";

const MOTO = 6, FIRST_SCREEN_MS = 400, TOTAL_MB = 26.6, /* 18.6 -> 26.6 (owner, 2026-12-24): apps became apps of a family (FREEZE/catalog-size.md) */ /* 18.4 → 18.6 (front desk decision, 2026-12-22): the 2.8.8 fixes, about 600 bytes in each of 718 apps; catalog now 18.59 MB. */ /* 17 → 18.4 (GF3): FX0 regenerated 98 family apps with their full part set, +1.6 MB (~16 KB each); catalog now 18.3 MB */ APP_KB = 450, APPS_OVER_200KB = 10;
const REF_MS = 80; // see perf-budget.test.ts: how slow this machine is right now, never below 1
const load = (() => { let best = Infinity; for (let i = 0; i < 5; i++) { const t = process.cpuUsage(); let x = 0; for (let j = 0; j < 2e5; j++) x += JSON.parse(JSON.stringify({ j, s: "abcdefgh".repeat(4) })).j; const { user, system } = process.cpuUsage(t); best = Math.min(best, (user + system) / 1000); } return Math.max(1, best / REF_MS); })();

const rows: { id: string; kb: number; ms: number }[] = [];
for (const { id } of fullFiles().filter((f) => KEPT.has(f.id))) {
  const file = `apps/${id}.utopia.json`;
  let best = Infinity;
  for (let i = 0; i < 2; i++) {
    const t = process.cpuUsage();
    const rt = new AppRuntime(compile(JSON.parse(readFileSync(file, "utf8"))), undefined, { toast: () => {}, native: async () => undefined });
    void rt.current;
    const { user, system } = process.cpuUsage(t); best = Math.min(best, (user + system) / 1000);
  }
  rows.push({ id, kb: Math.round(statSync(file).size / 1024), ms: best });
}
const top = (k: "kb" | "ms", n = 10) => [...rows].sort((a, b) => b[k] - a[k]).slice(0, n);
afterAll(() => { if (process.env.PERF_PRINT) process.stderr.write(`\nload factor ${load.toFixed(2)}\n| app | KB | Mac ms | Moto ms |\n|---|--:|--:|--:|\n${top("ms", 15).map((r) => `| ${r.id} | ${r.kb} | ${r.ms.toFixed(0)} | ${(r.ms * MOTO).toFixed(0)} |`).join("\n")}\n${rows.length} apps, ${(rows.reduce((s, r) => s + r.kb, 0) / 1024).toFixed(1)} MB, ${rows.filter((r) => r.kb > 200).length} over 200 KB\n`); });

describe("Moto G60 budgets", () => {
  it("every app starts its runtime within the first-screen budget", () => {
    const slow = rows.filter((r) => (r.ms / load) * MOTO > FIRST_SCREEN_MS).map((r) => `${r.id} ${((r.ms / load) * MOTO).toFixed(0)}ms`);
    expect(slow).toEqual([]);
  });
  it("no app JSON is bigger than the per-app budget", () => expect(rows.filter((r) => r.kb > APP_KB).map((r) => `${r.id} ${r.kb}KB`)).toEqual([]));
  it("few apps are over 200 KB, and the whole catalog stays under budget", () => {
    expect(rows.filter((r) => r.kb > 200).length).toBeLessThanOrEqual(APPS_OVER_200KB);
    expect(fullFiles().reduce((s, f) => s + Math.round(statSync(`apps/${f.id}.utopia.json`).size / 1024), 0) / 1024) /* the size counts every file */
      .toBeLessThanOrEqual(TOTAL_MB);
  });
});
