// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { keepTrial, reset, revertTrial, startTrial, trialLeft } from "../src/renderer/trial";
import { settleTrial } from "../src/renderer/trialStore";

const mem = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };

describe("reset (T020)", () => {
  it("clears one group and nothing else", () => {
    const s = mem({ "utopia:theme": "dark", "utopia:accent": "blue", "utopia:textScale": "large", "utopia:lang": "te" });
    expect(reset(s, "appearance").sort()).toEqual(["utopia:accent", "utopia:theme"]);
    expect([...s.m.keys()].sort()).toEqual(["utopia:lang", "utopia:textScale"]);
  });
  it("one key by name; unknown names do nothing, even a data key", () => {
    const s = mem({ "utopia:textScale": "large", "utopia:contacts": "x" });
    expect(reset(s, "utopia:contacts")).toEqual([]);
    expect(reset(s, "utopia:textScale")).toEqual(["utopia:textScale"]);
    expect(s.m.get("utopia:contacts")).toBe("x");
  });
});
describe("try for a while, keep or revert (T018)", () => {
  it("runs out and goes back at the next start", () => {
    const s = mem({ "utopia:theme": "light" });
    startTrial(s, { "utopia:theme": "dark", "utopia:accent": "rose" }, 30_000, 1000);
    expect(s.getItem("utopia:theme")).toBe("dark");
    expect(trialLeft(s, 11_000)).toBe(20);
    expect(settleTrial(s, 20_000)).toBe(false); // still inside the window
    expect(settleTrial(s, 31_001)).toBe(true);
    expect(s.getItem("utopia:theme")).toBe("light");
    expect(s.getItem("utopia:accent")).toBeNull();
    expect(s.getItem("utopia:trial")).toBeNull();
  });
  it("kept stays; a second trial remembers the first's original values", () => {
    const s = mem({ "utopia:theme": "light" });
    startTrial(s, { "utopia:theme": "dark" }, 1000);
    startTrial(s, { "utopia:theme": "light" }, 1000); // tried back and forth: the original is still "light"
    startTrial(s, { "utopia:theme": "dark" }, 1000);
    expect(revertTrial(s)).toBe(true);
    expect(s.getItem("utopia:theme")).toBe("light");
    startTrial(s, { "utopia:theme": "dark" }, 1000);
    expect(keepTrial(s)).toBe(true);
    expect(settleTrial(s, Date.now() + 99_999)).toBe(false);
    expect(s.getItem("utopia:theme")).toBe("dark");
    expect(revertTrial(s)).toBe(false);
  });
});
