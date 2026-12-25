// @no-shell
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path (a .mts import)
import { cited, missing, pick, scoreApp, table, run, SHOWCASE_FAMILY, type Matrix, type Score } from "../scripts/flagship-score.mts";

const m: Matrix = { family: "x", rivals: [{ name: "r" }], features: [
  { n: 1, name: "a", status: "have", uses: ["function:today"] },
  { n: 2, name: "b", status: "config", uses: ["component:Chart"] },
  { n: 3, name: "c", status: "gap", uses: ["function:today"] },
  { n: 4, name: "d", status: "have" },
] };

describe("flagship score", () => {
  it("cites match quoted tokens only", () => { expect(cited('{"op":"today"}', "function:today")).toBe(true); expect(cited("todays", "function:today")).toBe(false); });
  it("counts non-gap features whose cites are all present", () => {
    const s = scoreApp("a", "x", m, '"today"');
    expect([s.used, s.gap, s.features]).toEqual([2, 1, 4]);
    expect(s.score).toBe(0.5);
  });
  it("leader diff lists gaps first, then features whose cites the app lacks", () => {
    expect(missing(m, '"today"')).toEqual(["gap c", "config b"]);
    expect(missing(m, '"today" "Chart"')).toEqual(["gap c"]);
  });
  it("pick puts previews last", () => {
    const mk = (app: string, score: number, preview = false): Score => ({ app, family: "x", rivals: 1, features: 1, have: 0, config: 0, gap: 0, used: 0, score, preview });
    expect(pick([mk("p", 0.9, true), mk("a", 0.5), mk("b", 0.6)], 2).map((s: Score) => s.app)).toEqual(["b", "a"]);
    expect(table([mk("a", 0.5)])).toContain("| a | x |");
  });
  it("scores all ten showcase apps from real files", () => {
    const out = run();
    for (const a of Object.keys(SHOWCASE_FAMILY)) expect(out).toContain(`| ${a} |`);
  });
});
