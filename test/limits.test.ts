import { describe, expect, it } from "vitest";
import habitsFile from "../apps/habits.utopia.json";
import { compile } from "../scripts/lib/catalog";
import { LIMITS, lint } from "@utopia/runtime/package";
import { registerTools } from "@utopia/runtime/toolhost";
import { AppRuntime } from "@utopia/runtime/runtime";
import { checkV1 as check, parseV1 } from "./support/v1";

const habits = compile(habitsFile) as any;
const nest = (n: number): unknown[] => (n === 1 ? [{ toast: "deep" }] : [{ if: true, then: nest(n - 1) }]);
const chain = (n: number) => { const a = structuredClone(habits); for (let i = 0; i < n; i++) a.utopia.actions[`c${i}`] = i + 1 < n ? [{ call: `c${i + 1}` }] : [{ toast: "end" }]; return a; };

describe("limits are grounded and sized to what was measured", () => {
  it("measures where nested ops and call chains really break (recorded in the LIMITS comment)", async () => {
    const t: Record<string, string> = {};
    for (const n of [16, 32, 64, 128, 1000, 5000]) {
      const a = structuredClone(habits); a.utopia.actions.deep = nest(n);
      const t0 = performance.now();
      let r = "ok";
      try { check(a); } catch (e) { r = String((e as Error).message).slice(0, 40); }
      t[`nest${n}`] = `${r} ${(performance.now() - t0).toFixed(0)}ms`;
    }
    for (const n of [64, 256, 1000, 5000]) { // the runtime's own recursion, past the guard (run() has none for nested ifs)
      const t0 = performance.now(); let r = "ok";
      try { const x = await new AppRuntime(parseV1(habits), undefined).run(nest(n) as any, {}); if (x.errors.length) r = x.errors[0].slice(0, 40); } catch (e) { r = String((e as Error).message).slice(0, 40); }
      t[`run${n}`] = `${r} ${(performance.now() - t0).toFixed(0)}ms`;
    }
    (await import("node:fs")).writeFileSync(process.env.LIMITS_OUT ?? "/dev/null", JSON.stringify(t));
    expect(t.nest64).toMatch(/^ok/); // the check's own recursion is fine far past the guard
  });
  it("measures check() time on big files (recorded in the LIMITS comment)", async () => {
    const t: Record<string, string> = {};
    for (const mb of [1, 2, 4, 8]) {
      const a = structuredClone(habits); a.messages[0].createSurface.dataModel.notes = "x".repeat(mb * 2 ** 20);
      const t0 = performance.now(); const r = check(a);
      t[`${mb}MB`] = `${r[0]?.slice(0, 30) ?? "ok"} ${(performance.now() - t0).toFixed(0)}ms`;
    }
    (await import("node:fs")).writeFileSync(process.env.LIMITS_OUT2 ?? "/dev/null", JSON.stringify(t));
  });
  it("an action chain at the depth limit runs; one over stops with the clear message", async () => {
    const run = async (n: number) => { const rt = new AppRuntime(parseV1(chain(n)), undefined); return rt.run([{ call: "c0" }], {}); };
    expect((await run(LIMITS.depth)).errors).toEqual([]);
    expect((await run(LIMITS.depth + 1)).errors.join()).toMatch(/more than 24 deep/);
  });
  it("more actions or functions than the limit is a lint warning, not a refusal", () => {
    const a = structuredClone(habits);
    for (let i = 0; i <= LIMITS.actions; i++) a.utopia.actions[`a${i}`] = [];
    for (let i = 0; i <= LIMITS.functions; i++) (a.utopia.functions ??= {})[`f${i}`] = { body: 1 };
    expect(check(a)).toEqual([]);
    const w = lint(parseV1(a));
    expect(w.some((m) => /actions; past \d+/.test(m))).toBe(true);
    expect(w.some((m) => /^functions: \d+; past \d+/.test(m))).toBe(true);
  });
  it("a script answer over scriptKB is refused with what to do", async () => {
    const a = structuredClone(habits);
    a.messages[0].createSurface.dataModel.notes = "";
    a.utopia.actions.big = [{ script: `return "x".repeat(${LIMITS.scriptKB * 1024 + 10})`, into: "/notes" }];
    registerTools({ js: async (_c: string, g: Record<string, unknown>) => ((g.__done as (x: unknown) => void)("x".repeat(LIMITS.scriptKB * 1024 + 10)), { output: [] }) } as never); // the sandbox itself is the tool host's; this stands in for a script that answers too much
    const rt = new AppRuntime(parseV1(a), undefined);
    expect((await rt.run([{ call: "big" }], {})).errors.join()).toMatch(/over 64 KB; return less/);
  });
});
