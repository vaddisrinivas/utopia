import { describe, expect, it } from "vitest";
import { extractJson, SYSTEM } from "../packages/ai/prompt";
import { PROMPTS, runOne } from "../packages/ai/appEval";
import type { AI } from "../packages/ai/ai";

describe("EV1: our side of the gpt-6-luna failures", () => {
  it("a JSON syntax error names the text around it, so a repair round can fix that spot", () => {
    const bad = `{"a": [1, 2 3], "b": "xyz"}`;
    expect(() => extractJson(bad)).toThrow(/near: .*2 3/);
  });
  it("the prompt says about.reasons values are plain strings", () => {
    expect(SYSTEM).toMatch(/about\.reasons[^\n]*string/i);
  });
  it("a 'not a fit' talk reply is asked once to build anyway; the eval then scores the app", async () => {
    const seen: string[] = [];
    const talk = JSON.stringify({ say: "A checklist is simpler.", notAFit: true });
    const ai2: AI = { name: "t", reply: async (m) => { seen.push(m[0].content); return seen.length === 1 ? talk : "{}"; } };
    await runOne(ai2, PROMPTS[0], "freehand", { attempts: 1 });
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen[1]).toMatch(/Build the app now/);
  });
});
