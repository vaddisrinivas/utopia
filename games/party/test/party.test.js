import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { count, deal, pay, settle, standings } from "../src/rules.js";

const game = JSON.parse(readFileSync(new URL("../games/odd-pack.party.json", import.meta.url), "utf8"));

describe("Odd Pack rules", () => {
  it("the game file is well formed: four answers a prompt that fit a controller tile", () => {
    expect(game.prompts.length).toBeGreaterThanOrEqual(game.rounds);
    for (const p of game.prompts) { expect(p.a).toHaveLength(4); for (const a of p.a) expect(a.length).toBeLessThanOrEqual(24); expect(p.q.length).toBeLessThan(80); }
  });
  it("the same seed deals the same game, with no prompt twice before all are used", () => {
    expect(deal(game.prompts, 6, 7)).toEqual(deal(game.prompts, 6, 7));
    expect(new Set(deal(game.prompts, game.prompts.length, 3)).size).toBe(game.prompts.length);
  });
  it("the odd one out scores 3, the herd 0, the middle 1; a unanimous round pays nobody and a perfect split pays 1 each", () => {
    expect(pay([3, 1, 0, 0])).toEqual([0, 3, 0, 0]);
    expect(pay([2, 2, 1, 0])).toEqual([0, 0, 3, 0]);
    expect(pay([2, 1, 1, 0])).toEqual([0, 3, 3, 0]);
    expect(pay([3, 2, 1, 0])).toEqual([0, 1, 3, 0]);
    expect(pay([4, 0, 0, 0])).toEqual([0, 0, 0, 0]);
    expect(pay([1, 1, 0, 0])).toEqual([1, 1, 0, 0]);
  });
  it("settles a round into running totals", () => {
    const picks = { a: 0, b: 0, c: 1 };
    expect(count(picks)).toEqual([2, 1, 0, 0]);
    expect(settle({ a: 1 }, picks)).toEqual({ a: 1, b: 0, c: 3 });
  });
  it("ranks highest first, ties by name", () => {
    expect(standings({ a: 3, b: 3, c: 5 }, { a: "Bo", b: "Al", c: "Cy" }).map((r) => r.name)).toEqual(["Cy", "Al", "Bo"]);
  });
});
