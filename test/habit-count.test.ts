// A habit counted to a goal. The number field saves what was typed, so people's saved habits hold the goal as text ("3").
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui/expressions";
import { expect, it } from "vitest";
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
