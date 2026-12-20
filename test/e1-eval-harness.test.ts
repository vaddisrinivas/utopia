import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDED_KINDS, PROMPTS, leaderboard, markdown, mock, resolveAttempts, runOne, summarize, type Run } from "../packages/ai/appEval";
import { guideFor } from "../packages/ai/guide";

describe("E1: the eval harness measures the right thing", () => {
  it("attempts default to 3; fewer than 2 needs --no-repair", () => {
    expect(resolveAttempts(undefined, false)).toBe(3);
    expect(() => resolveAttempts(1, false)).toThrow(/--no-repair/);
    expect(resolveAttempts(1, true)).toBe(1);
    expect(resolveAttempts(undefined, true)).toBe(1);
    expect(() => resolveAttempts(0, true)).toThrow();
  });
  it("guided is scored only on what the tracker path promises", async () => {
    const m = mock({ app: JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8")), spec: {} });
    const p = PROMPTS.find((x) => x.id === "t6-solar")!;
    const g = await runOne(m.gen, p, "guided", { attempts: 3, judge: m.judge });
    expect(g.verdicts.length).toBeLessThan(p.features.length);
    expect(g.verdicts.every((v) => v.by === "judge" || GUIDED_KINDS.has(p.features.find((f) => f.id === v.id)?.kind))).toBe(true);
    const f = await runOne(m.gen, p, "freehand", { attempts: 3, judge: m.judge });
    expect(f.verdicts.length).toBe(p.features.length);
  });
  it("dry run: every prompt, both modes, mocked models, scoring and scorecard hold together", async () => {
    const m = mock({ app: JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8")), spec: {} });
    const runs: Run[] = [];
    for (const p of PROMPTS) for (const mode of ["guided", "freehand"] as const) runs.push(await runOne(m.gen, p, mode, { attempts: 3, judge: m.judge }));
    expect(runs.length).toBe(PROMPTS.length * 2);
    expect(runs.every((r) => r.ok && r.stat?.valid && r.coverage >= 0 && r.coverage <= 1)).toBe(true);
    expect(runs.filter((r) => r.mode === "guided").every((r) => r.verdicts.length > 0)).toBe(true);
    expect(summarize(runs).map((r) => r.mode)).toEqual(["guided", "freehand", "all"]);
    expect(markdown({ model: "mock", date: "d", attempts: 3, judge: "mock", priceNote: "", judgeCalls: 0, runs })).toContain("Highest tier passed");
    expect(leaderboard(runs).best.tier).toBeGreaterThanOrEqual(0);
  });
  it("the building-block guide tells the model the game object has no id key", () => {
    expect(guideFor("a physics game with a ball")).toMatch(/never an "id"/);
  });
});

describe("eval-apps script imports", () => {
  it("only imports RN-free modules (it runs under plain tsx)", () => {
    const src = readFileSync("scripts/eval-apps.mts", "utf8");
    expect(src).not.toMatch(/from "[^"]*appEval"/);
  });
});
