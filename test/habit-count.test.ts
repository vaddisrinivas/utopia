// A habit counted to a goal. The number field saves what was typed, so people's saved habits hold the goal as text ("3").
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui/expressions";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { apart, startClock } from "./support/apart";
import { open, shipped } from "./support/families";

const pkg = shipped("habits");
const meta = pkg.messages.flatMap((m) => (m as { createSurface?: { components: { id: string; text?: unknown }[] } }).createSurface?.components ?? []).find((c) => c.id === "row_meta")!.text;
const saved = (goal: unknown) => ({ habits: [{ id: "a", name: "Water", done: false, streak: 0, goal, unit: "glasses", count: 0 }], log: [] });

it.each([3, "3"])("goal %j shows 0/3 and is ticked on the third +1, not before", async (goal) => {
  const a = open(pkg, saved(goal));
  const line = () => String(evaluate(meta, { data: a.rt.data, scope: { ...ROOT_SCOPE, base: ["habits", "0"] }, functions: (a.rt as unknown as { fns: never }).fns } as never));
  const plus = () => { const h = a.rows("habits")[0]; return a.act("check", { id: h.id, done: h.done, streak: h.streak, name: h.name, do: "plus", count: h.count, goal: h.goal }); };
  expect(line()).toMatch(/^0\/3 glasses/);
  await plus();
  expect([line().slice(0, 3), a.rows("habits")[0].done]).toEqual(["1/3", false]);
  await plus(); expect(a.rows("habits")[0].done).toBe(false);
  await plus(); expect([a.rows("habits")[0].done, a.rows("habits")[0].streak]).toEqual([true, 1]);
});

it.each([0, "0", "", undefined])("no goal (%j): no count shown, one +1 ticks it", async (goal) => {
  const a = open(pkg, saved(goal));
  expect(String(evaluate(meta, { data: a.rt.data, scope: { ...ROOT_SCOPE, base: ["habits", "0"] }, functions: (a.rt as unknown as { fns: never }).fns } as never))).not.toContain("/");
  await a.act("check", { id: "a", done: false, streak: 0, name: "Water", do: "plus", count: 0, goal });
  expect(a.rows("habits")[0].done).toBe(true);
});

it("+1 is a button that says +1, not the row's chevron", () => {
  const all = pkg.messages.flatMap((m) => (m as { createSurface?: { components: Record<string, unknown>[] } }).createSurface?.components ?? []);
  const by = (id: unknown) => all.find((c) => c.id === id)!;
  expect(by("list").actions ?? []).toEqual([]); // a row's only action is drawn as ">"
  expect((by("row_btns").children as string[]).map((id) => by(by(id).child)?.text)).toContain("+1");
});

it("a long name ends in … instead of being cut off", () => {
  const all = pkg.messages.flatMap((m) => (m as { createSurface?: { components: Record<string, unknown>[] } }).createSurface?.components ?? []);
  expect(all.find((c) => c.id === "row_name")!.maxLines).toBe(2);
});

describe("two devices, one habit counted to a goal", () => {
  const start = { habits: [{ id: "a", at: "2026-12-01T08:00:00.000Z", name: "Water", done: false, streak: 3, goal: 4, unit: "glasses", count: 1 }], log: [], tally: [], stats: { lastDay: "2026-12-23" } };
  const line = (a: ReturnType<typeof open>) => String(evaluate(meta, { data: a.rt.data, scope: { ...ROOT_SCOPE, base: ["habits", "0"] }, functions: (a.rt as unknown as { fns: never }).fns } as never)).slice(0, 3);
  const plus = async (a: ReturnType<typeof open>) => { const h = a.rows("habits")[0]; await a.act("check", { id: "a", done: h.done, streak: h.streak, name: h.name, do: "plus", count: h.count, goal: h.goal }); };
  const shown = (a: ReturnType<typeof open>, o: unknown[]) => [line(a), o.length];
  beforeEach(startClock);
  afterEach(() => { vi.useRealTimers(); });
  it.each([0, 1] as const)("a glass tapped on each is two glasses, also with one still on 2.8.7 (device %j first)", async (first) => {
    expect(await apart(pkg, start, [[0, plus], [1, plus]], shown, first)).toEqual([["3/4", 0], ["3/4", 0]]);
    const old = parsePackage(JSON.parse(readFileSync("test/fixtures/habits-2.8.7.utopia.json", "utf8")), true);
    expect(await apart(pkg, start, [[0, plus], [1, plus]], shown, first, [pkg, old])).toEqual([["3/4", 0], ["3/4", 0]]);
  });
  it.each([0, 1] as const)("un-ticked on both before they sync is un-ticked once, never below zero (device %j first)", async (first) => {
    const full = { ...start, habits: [{ ...start.habits[0], done: true, streak: 4 }], tally: Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, at: `2026-12-23T08:0${i}:00.000Z`, item: "a", amount: 1, day: "2026-12-23" })) };
    const off = async (a: ReturnType<typeof open>) => { const h = a.rows("habits")[0]; await a.act("check", { id: "a", done: h.done, streak: h.streak, name: h.name, do: "" }); expect(line(a)).toBe("3/4"); };
    expect(await apart(pkg, full, [[0, off], [1, off]], shown, first)).toEqual([["3/4", 0], ["3/4", 0]]);
  });
  it("the goal reached by both together keeps the streak at the new day, which starts from 0", async () => {
    const a = open(pkg, { ...structuredClone(start), tally: [1, 2, 3].map((i) => ({ id: `t${i}`, at: `2026-12-23T1${i}:00:00.000Z`, item: "a", amount: 1, day: "2026-12-23" })) });
    expect(line(a)).toBe("4/4");
    vi.setSystemTime(Date.parse("2026-12-24T09:00:00Z")); await a.act("check", { do: "newday" });
    expect([line(a), a.rows("habits")[0].streak]).toEqual(["0/4", 4]);
    await plus(a); expect(line(a)).toBe("1/4");
    vi.setSystemTime(Date.parse("2027-01-04T09:00:00Z")); await a.act("check", { do: "newday" }); expect([line(a), a.rows("tally"), a.rt.failures]).toEqual(["0/4", [], []]);
  });
  it.each([4, "4"])("un-ticked after the goal (%j) was reached: one short again, and the new day gives no streak for it", async (goal) => {
    const a = open(pkg, { ...structuredClone(start), habits: [{ ...start.habits[0], goal }] }), tick = async () => { const h = a.rows("habits")[0]; await a.act("check", { id: "a", done: h.done, streak: h.streak, name: h.name, do: "" }); };
    for (let i = 0; i < 3; i++) await plus(a);
    expect([line(a), a.rows("habits")[0].done, a.rows("habits")[0].streak]).toEqual(["4/4", true, 4]);
    await tick(); expect([line(a), a.rows("habits")[0].done, a.rows("habits")[0].streak]).toEqual(["3/4", false, 3]);
    await plus(a); expect([line(a), a.rows("habits")[0].done]).toEqual(["4/4", true]); await tick();
    vi.setSystemTime(Date.parse("2026-12-24T09:00:00Z")); await a.act("check", { do: "newday" });
    expect([line(a), a.rows("habits")[0].streak, a.rt.failures]).toEqual(["0/4", 0, []]);
  });
});
