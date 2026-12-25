// @no-shell
// Mutation testing on demand (ADR 0059): the scope is the three named places, the report maths holds, and nothing in CI or the gate runs it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { render, score } from "../scripts/mutation.mjs";
import cfg, { MUTATE, tests } from "../stryker.demand.config.mjs";

describe("mutation on demand", () => {
  it("is limited to capabilities, the logic layer and storage, with the vitest runner", () => {
    expect(cfg.mutate).toEqual(["packages/runtime/capabilities.ts", "packages/runtime/logic/**/*.ts", "packages/sync/storage/**/*.ts"]);
    expect(MUTATE).toBe(cfg.mutate);
    expect(cfg.testRunner).toBe("vitest");
    expect(cfg.plugins).toContain("@stryker-mutator/vitest-runner");
    expect(tests.length).toBeGreaterThan(0);
  });
  it("scores caught mutants per file and in all", () => {
    const m = (status: string) => ({ status });
    const s = score({ files: { "a.ts": { mutants: [m("Killed"), m("Timeout"), m("Survived"), m("Ignored")] }, "b.ts": { mutants: [m("Killed"), m("NoCoverage")] } } });
    expect(s.rows.map((r: { file: string; pct: number }) => [r.file, Math.round(r.pct)])).toEqual([["a.ts", 67], ["b.ts", 50]]);
    expect(s.total).toBe(5);
    expect(s.pct).toBeCloseTo(60);
    expect(render(s, "2026-12-15")).toMatch(/Overall: 60\.0% of 5 mutants[\s\S]*\| b\.ts \| 1 \| 0 \| 1 \| 50\.0% \|/);
  });
  it("is not in CI or the release gate", () => {
    for (const f of ["scripts/mirror.sh", "scripts/pregate.mjs", ".github/workflows/nightly-quality.yml"]) expect(readFileSync(f, "utf8")).not.toMatch(/mutation\.mjs|stryker\.demand/);
  });
});
