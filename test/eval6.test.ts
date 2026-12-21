// EVAL6: the noise band over repeated runs counts passes per mode and names the prompts that flipped.
import { describe, expect, it } from "vitest";
import { noiseBand } from "../eval/noise";

const card = (oks: Record<string, boolean>, mode = "guided") => ({ runs: Object.entries(oks).map(([prompt, ok]) => ({ prompt, mode, ok })) });
describe("noiseBand", () => {
  it("reports passes, spread and flipped prompts across runs", () => {
    const [b] = noiseBand([card({ a: true, b: true, c: false }), card({ a: true, b: false, c: false }), card({ a: true, b: true, c: true })]);
    expect(b).toEqual({ mode: "guided", runs: 3, passes: [2, 1, 3], min: 1, max: 3, spread: 2, flaky: ["b", "c"] });
  });
  it("identical runs have spread 0 and no flipped prompts", () => {
    const [b] = noiseBand([card({ a: true }), card({ a: true })]);
    expect([b.spread, b.flaky]).toEqual([0, []]);
  });
  it("keeps modes apart", () => {
    expect(noiseBand([card({ a: true }, "guided"), card({ a: false }, "freehand")]).map((b) => b.mode)).toEqual(["freehand", "guided"]);
  });
});
