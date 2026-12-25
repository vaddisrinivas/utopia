// @no-shell
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error tsx-only script path (a .mts import)
import { ImpossiblePrompts, evaluate } from "../scripts/eval-impossible.mts";

const caps = { providers: [{ name: "voice" }], ops: [{ name: "fetch.page" }] };
const known = [{ id: "vision-ask" }];
const p = (id: string, ...needs: string[]) => ({ id, prompt: "a long enough prompt", needs });

describe("impossible-app eval", () => {
  it("tags failures by missing block, ranks by prompts blocked, passes covered", () => {
    const r = evaluate([p("a", "voice", "fetch"), p("b", "vision-ask", "hologram"), p("c", "hologram", "vision-ask"), p("d", "hologram")], caps, known);
    expect(r.passed).toBe(1);
    expect(r.failed.map((f: { id: string }) => f.id)).toEqual(["b", "c", "d"]);
    expect(r.missing.map((m: { need: string; status: string; prompts: string[] }) => [m.need, m.status, m.prompts.length])).toEqual([["hologram", "new-gap", 3], ["vision-ask", "known-gap", 2]]);
  });
  it("the shipped prompt file is valid: >=100 unique ids, no personal data", () => {
    const prompts = ImpossiblePrompts.parse(JSON.parse(readFileSync("eval/impossible/prompts.json", "utf8")));
    expect(new Set(prompts.map((x: { id: string }) => x.id)).size).toBe(prompts.length);
    expect(JSON.stringify(prompts)).not.toMatch(/@\w+\.\w+|\d{3}-\d{3}-\d{4}/);
  });
  it("rejects fewer than 100 prompts", () => { expect(ImpossiblePrompts.safeParse([p("a", "voice")]).success).toBe(false); });
});
