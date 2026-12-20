// Deterministic repairs before check(): each fix is logged, a clean app is untouched, the result passes check().
import { describe, expect, it } from "vitest";
import { autofix, clampTime } from "../packages/ai/autofix";
import { check } from "../packages/runtime/package";
import habits from "../apps/habits.utopia.json";
import { v2to1 } from "../packages/spec/src/v1to2";

const base = () => structuredClone(v2to1(habits as never)) as never as { utopia: Record<string, unknown> };

describe("autofix", () => {
  it("leaves a valid app alone", () => {
    const app = base(), r = autofix(app);
    expect(check(app, false, true)).toEqual([]);
    expect(r.fixes).toEqual([]);
    expect(r.pkg).toBe(app);
  });
  it("adds a permission an op needs and removes one nothing needs", () => {
    const app = base();
    app.utopia.permissions = ["flows"];
    app.utopia.actions = { ...(app.utopia.actions as object), ping: [{ ask: "hi", to: "/reply" }] };
    (app.utopia.permissions as string[]).push("camera");
    const r = autofix(app);
    expect((r.pkg.utopia.permissions as string[])).toContain("ai");
    expect((r.pkg.utopia.permissions as string[])).not.toContain("camera");
    expect(r.fixes.join()).toMatch(/added permissions .*ai/);
    expect(r.fixes.join()).toMatch(/removed permissions camera/);
    expect(check(r.pkg, false, true).filter((x) => /permission/.test(x))).toEqual([]);
  });
  it("drops unknown keys and clamps times, logging each", () => {
    const app = base();
    app.utopia.bogusKey = 1;
    app.utopia.schedule = [{ run: Object.keys(app.utopia.actions as object)[0], every: "day", at: "25:99", nope: true }];
    const r = autofix(app);
    expect(r.pkg.utopia.bogusKey).toBeUndefined();
    expect((r.pkg.utopia.schedule as { at: string; nope?: boolean }[])[0]).toMatchObject({ at: "23:59" });
    expect((r.pkg.utopia.schedule as { nope?: boolean }[])[0].nope).toBeUndefined();
    expect(r.fixes.length).toBe(3);
    expect(app.utopia.bogusKey).toBe(1); // the input is not mutated
  });
  it("clampTime reads am/pm and out-of-range values", () => {
    expect(clampTime("7pm")).toBe("19:00");
    expect(clampTime("7:5")).toBe("07:05");
    expect(clampTime("noon")).toBeUndefined();
  });
  it("passes a non-app through", () => {
    expect(autofix("x").fixes).toEqual([]);
  });
});
