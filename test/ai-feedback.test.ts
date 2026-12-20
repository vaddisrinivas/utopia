import { describe, expect, it } from "vitest";
import { feedback } from "../packages/ai/feedback";

describe("repair feedback", () => {
  it("adds the allowed values to a problem that did not list them", () => {
    expect(feedback(["unknown permission cam"])).toMatch(/allowed permissions: .*ai/);
    expect(feedback(["action x: unknown op {\"foo\":1}"])).toMatch(/allowed ops: .*add/);
  });
  it("leaves a problem that already lists its choices alone", () => {
    const p = 'action x: unknown op {"a":1}; use one of set, add';
    expect(feedback([p])).toBe(p);
  });
  it("appends the scripted play results and what autofix repaired", () => {
    const t = feedback(["a"], ["add changed no data at /items"], ["added permissions ai"]);
    expect(t).toMatch(/add changed no data at \/items/);
    expect(t).toMatch(/Already fixed for you .*added permissions ai/);
  });
});

import { generate, type AI } from "../packages/ai/ai";
import habits from "../apps/habits.utopia.json";
import { v2to1 } from "../packages/spec/src/v1to2";

describe("generate with autofix and a probe", () => {
  const app = () => { const a = structuredClone(v2to1(habits as never)) as never as { utopia: Record<string, unknown> }; a.utopia.permissions = ["camera"]; return a; };
  it("repairs permissions in code (one call) and logs the fix", async () => {
    let calls = 0;
    const ai: AI = { name: "m", reply: async () => (calls++, JSON.stringify(app())) };
    const fixes: string[] = [];
    const out = await generate(ai, "habits", undefined, undefined, { fixes, specFirst: false });
    expect(calls).toBe(1);
    expect(fixes.join()).toMatch(/removed permissions camera/);
    expect(out.utopia.permissions ?? []).not.toContain("camera");
  });
  it("sends the scripted play result to the repair round", async () => {
    const seen: string[] = [];
    const ai: AI = { name: "m", reply: async (m) => (seen.push(m.at(-1)!.content), JSON.stringify(app())) };
    let n = 0;
    await generate(ai, "habits", undefined, undefined, { specFirst: false, probe: async () => (n++ ? [] : ["add ran but changed no data at /items"]) });
    expect(seen.length).toBe(2);
    expect(seen[1]).toMatch(/add ran but changed no data at \/items/);
  });
});
