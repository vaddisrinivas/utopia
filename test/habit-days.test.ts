// Habits: a day starts by itself. Nobody has to press "New day" for yesterday's ticks to go, and a streak ends only when a day it was due on went by.
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui/expressions";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { open, shipped } from "./support/families";

const pkg = shipped("habits");
const day = (d: string) => vi.setSystemTime(new Date(`${d}T10:00:00`));
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); day("2026-12-07"); }); // a Monday
afterEach(() => { vi.useRealTimers(); });

const comps = pkg.messages.flatMap((m) => (m as { createSurface?: { components: Record<string, any>[] } }).createSurface?.components ?? []);
type App = ReturnType<typeof open>;
/** What a component of a habit's row works out to. */
const inRow = (a: App, i: number, what: unknown) => evaluate(what, { data: a.rt.data, scope: { ...ROOT_SCOPE, base: ["habits", String(i)] }, functions: (a.rt as unknown as { fns: never }).fns } as never);
const row = (a: App, i = 0) => ({ ticked: inRow(a, i, comps.find((c) => c.id === "row_check_icon")!.text) === "✅", streak: String(inRow(a, i, comps.find((c) => c.id === "row_streak")!.text)), yesterday: inRow(a, i, comps.find((c) => c.id === "row_yday")!.visible) });
const press = (a: App, button: string, i = 0) => a.act(comps.find((c) => c.id === button)!.action.event.name, inRow(a, i, comps.find((c) => c.id === button)!.action.event.context ?? {}) as object);
const habit = (more: object = {}) => ({ id: "a", at: "2026-12-01T08:00:00.000Z", name: "Read", done: false, streak: 0, days: [], goal: 0, unit: "", count: 0, paused: false, note: "", skipped: "", ...more });

it("yesterday's tick is gone in the morning and the streak goes on, with no button for a new day", async () => {
  const a = open(pkg, { habits: [habit()], log: [], stats: {} });
  for (const [d, n] of [["2026-12-07", 1], ["2026-12-08", 2], ["2026-12-09", 3]] as const) {
    day(d); await a.set("/ui/day", "");
    expect(row(a).ticked).toBe(false);
    await press(a, "row_check");
    expect([row(a).ticked, row(a).streak, a.at("/stats/done")]).toEqual([true, `🔥 ${n}`, 1]);
  }
  expect(comps.some((c) => c.text === "🌅 New day")).toBe(false);
  expect(a.rt.failures).toEqual([]);
});

it("days nobody opened the app count as missed: ticked on Monday, back on Friday is a new streak, and the old one is the best", async () => {
  const a = open(pkg, { habits: [habit({ streak: 5, done: true })], log: [{ id: "a-2026-12-07", habit: "a", name: "Read", date: "2026-12-07", kind: "done", note: "" }], stats: { lastDay: "2026-12-07" } });
  day("2026-12-08"); await a.set("/ui/day", "");
  expect(row(a).streak).toBe("🔥 5"); // today is still open
  day("2026-12-11"); await a.set("/ui/day", "");
  expect(row(a).streak).toBe("🔥 0");
  await press(a, "row_check");
  expect([row(a).streak, a.at("/view/best")]).toEqual(["🔥 1 · best 5", 5]);
});

it("a habit for Monday and Wednesday keeps its streak over Tuesday, is not due then, and loses it when Wednesday goes by", async () => {
  const a = open(pkg, { habits: [habit({ days: ["mon", "wed"], streak: 3 }), habit({ id: "b", paused: true, streak: 9 })], log: [], stats: { lastDay: "2026-12-07" } });
  await press(a, "row_check");
  day("2026-12-08"); await a.set("/ui/day", "");
  expect([a.at("/stats/total"), a.rows("view/rest").map((r) => r.id), row(a).streak]).toEqual([0, ["a", "b"], "🔥 4"]);
  day("2026-12-10"); await a.act("open_edit");
  expect(a.rows("habits").map((h) => h.streak)).toEqual([0, 9]);
});

it("forgot to tick yesterday: one press puts it right, also after today's tick, and can be taken back", async () => {
  const a = open(pkg, { habits: [habit({ streak: 4, done: true })], log: [{ id: "a-2026-12-07", habit: "a", name: "Read", date: "2026-12-07", kind: "done", note: "" }], stats: { lastDay: "2026-12-07" } });
  day("2026-12-08"); await a.set("/ui/day", ""); expect(row(a).yesterday).toBe(false);
  day("2026-12-09"); await a.set("/ui/day", ""); expect(row(a)).toMatchObject({ streak: "🔥 0", yesterday: true });
  await press(a, "row_check"); expect(row(a).streak).toBe("🔥 1 · best 4");
  await press(a, "row_yday");
  expect([row(a).streak, a.rows("log").map((r) => r.date).sort()]).toEqual(["🔥 6", ["2026-12-07", "2026-12-08", "2026-12-09"]]);
  await press(a, "row_yday");
  expect([row(a).streak, a.rows("log").length]).toEqual(["🔥 1 · best 4", 2]);
});

it("+1 taps start from 0 each day, and Skip can be taken back", async () => {
  const a = open(pkg, { habits: [habit({ goal: 3, unit: "glasses" })], log: [], tally: [], stats: {} });
  const count = () => a.rows("tally").filter((r) => r.day === a.at("/view/openDay")).reduce((n, r) => n + Number(r.amount), 0);
  await press(a, "row_plus"); await press(a, "row_plus"); expect(count()).toBe(2);
  day("2026-12-08"); await press(a, "row_plus"); expect([count(), row(a).ticked]).toEqual([1, false]);
  await press(a, "row_skip"); expect(a.rows("log").map((r) => r.kind)).toEqual(["skip"]);
  await press(a, "row_skip"); expect([a.rows("log"), a.rows("habits")[0].skipped]).toEqual([[], ""]);
});

it("an empty app offers habits to start with", async () => {
  const a = open(pkg, { habits: [] });
  await a.act("suggest", { name: "Drink water", goal: 8, unit: "glasses" });
  expect(a.rows("habits")).toMatchObject([{ name: "Drink water", goal: 8, unit: "glasses", streak: 0 }]);
});
