// The long run lists one known loss apart (support/clockMonths.ts). No other loss may hide in that list.
import { expect, it } from "vitest";
import { line, tally, type Life } from "./support/clockMonths";

const ok: Life = { lost: [], back: [], apart: false, months: true }, bad = { ...ok, lost: ["v1"] };
const run = (x: Life, rightClocks = ok) => { let t = 0; const c = tally(100, () => t); const is = c.add(x, () => rightClocks); t = 100; return [is, c.verdict()]; };
const many = (lives: number, lost: number) => { let t = 0; const c = tally(100, () => t); for (let i = 0; i < lives; i++) c.add(i < lost ? bad : ok, () => ok); t = 100; return c.end(); };

it("a loss that is gone with right clocks is the known one: listed, and the run goes on", () => expect(run(bad)).toEqual(["clockMonths", "NO OTHER LOSS"]));
it.each<[string, Life, Life?]>([
  ["no clock was off by a month", { ...bad, months: false }],
  ["it is lost with right clocks too", bad, bad],
  ["another value is lost with right clocks", bad, { ...ok, lost: ["v2"] }],
  ["the devices disagree as well", { ...bad, apart: true }],
  ["something deleted came back as well", { ...bad, back: ["v2"] }],
  ["nothing is lost, but a deleted entry came back", { ...ok, back: ["v2"] }],
])("a new find makes the run red: %s", (_, x, right) => expect(run(x, right)).toEqual(["other", "RED"]));
it("a red history is listed with what the same one does with right clocks", () => {
  expect(line("other", "seed 7", { ...ok, back: ["v2"] }, () => ok)).toBe("other seed 7: back v2; a clock wrong by months: yes; with right clocks: nothing");
  expect(line("other", "seed 8", { ...bad, apart: true, months: false }, () => bad)).toBe("other seed 8: lost v1, devices disagree; a clock wrong by months: no; with right clocks: lost v1");
});
it("goes on after a find and stays red; every find is counted by its kind, and only the first of a kind are listed", () => {
  let t = 0; const c = tally(100, () => t, 2), back = { ...ok, back: ["v2"] };
  const lines = [1, 2, 3].map((seed) => { c.add(back, () => ok); return c.listed("other", "days", seed, back, () => ok); });
  c.add(bad, () => ok); c.listed("clockMonths", "months", 4, bad, () => ok);
  expect([c.going(), c.verdict(), lines.map((x) => x?.slice(0, 12))]).toEqual([true, "RED", ["other seed 1", "other seed 2", undefined]]);
  t = 100; c.add(ok, () => ok);
  expect([c.going(), c.verdict(), c.n.lives, c.end()[0]]).toEqual([false, "RED", 5, expect.stringMatching(/^RED, 3 other finds, 1 of 5 /)]);
  expect(c.kinds()).toEqual(['3 x other "days": back; with right clocks: nothing (the first 2 are listed)', '1 x clockMonths "months": lost; with right clocks: nothing']);
});
it("a run cut short, or one with no wrong clock in it, never says no other loss", () => {
  let t = 0; const c = tally(100, () => t);
  c.add(ok, () => ok); t = 99; expect([c.going(), c.verdict(), c.end()[0]]).toEqual([true, "CUT SHORT", expect.stringMatching(/^CUT SHORT/)]);
  t = 100; expect([c.going(), c.verdict()]).toEqual([false, "NO OTHER LOSS"]);
  expect(run({ ...ok, months: false })[1]).toBe("CUT SHORT");
});
it("the closing line counts the known loss, and a line of its own says when it is clearly more than 1 in 200", () => {
  expect(many(2000, 10)).toEqual(["no other loss, 10 of 2000 histories with a clock wrong by months lost a value (2000 histories in all)"]);
  expect([many(2000, 15).length, many(20, 1).length]).toEqual([1, 1]); // still chance
  expect(many(2000, 20)).toEqual([expect.stringMatching(/^no other loss, 20 of 2000/), "MORE THAN KNOWN: 1 in 100, known was 1 in 200"]);
});
