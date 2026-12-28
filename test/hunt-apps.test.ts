// The first-class apps used like a person does (hunt of 27 December): blank text adds nothing, a day's list holds that day, no heading stands over nothing, a hint has room.
import { evaluate, ROOT_SCOPE } from "@utopia/a2ui/expressions";
import { expect, it } from "vitest";
import { open, shipped } from "./support/families";

type C = { id: string; text?: unknown; children?: unknown };
type Any = Record<string, unknown>;
const all = (id: string) => shipped(id).messages.flatMap((m) => (m as { createSurface?: { components: C[] } }).createSurface?.components ?? []);
const parts = (id: string, surface: string) => shipped(id).messages.flatMap((m) => { const s = (m as { createSurface?: { surfaceId: string; components: C[] } }).createSurface; return s?.surfaceId === surface ? s.components : []; });

const says = (a: ReturnType<typeof open>, c: C, base: string[] = []) => String(evaluate(c.text, { data: a.rt.data, scope: { ...ROOT_SCOPE, base }, functions: (a.rt as unknown as { fns: never }).fns } as never) ?? "");
const money = (id: string) => all("money").filter((c) => JSON.stringify(c.text ?? "").includes(id));
it("My Day: a quick task of spaces only adds no task", async () => {
  const a = open(shipped("my-day"), { tasks: [], ui: { quick: "   " } });
  await a.act("quick", {});
  expect(a.rows("tasks")).toEqual([]);
});
it("Habits: a name of spaces only adds no habit", async () => {
  const a = open(shipped("habits"), { habits: [] }), save = Object.entries(shipped("habits").utopia.actions!).find(([, ops]) => /Habit added/.test(JSON.stringify(ops)))![0];
  a.set("/draft/name", "   "); a.set("/form/name", "   ");
  await a.act(save, {});
  expect(a.rows("habits")).toEqual([]);
});
it("My Day: before a day is tapped, the list under the calendar holds today's tasks only", () => {
  const today = new Date().toLocaleDateString("en-CA");
  const a = open(shipped("my-day"), { tasks: [{ id: "1", title: "now", due: today }, { id: "2", title: "later", due: "2099-01-01" }, { id: "3", title: "undated", due: "" }], ui: { day: "" } });
  expect((a.rt.data.view as { day: { title: string }[] }).day.map((t) => t.title)).toEqual(["now"]);
});
it("My Day: with no lists yet, Lists shows no empty heading", () => {
  const say = (projects: object[]) => { const a = open(shipped("my-day"), { projects }); return parts("my-day", "lists").map((c) => String(evaluate(c.text, { data: a.rt.data, scope: ROOT_SCOPE, functions: (a.rt as unknown as { fns: never }).fns } as never) ?? "")).filter((t) => /Your lists|Board/.test(t)); };
  expect(say([])).toEqual([]);
  expect(say([{ id: "p", name: "Home" }])).toEqual(["### Your lists", "### Board"]);
});
it("Money: the hint of a new expense is not followed by a button, which would share its line and leave it one word wide on a phone", () => {
  const add = parts("money", "add"), ids = add.find((c) => c.id === "root")!.children as string[];
  expect(ids[ids.indexOf("f_hint") + 1]).toBe("f_name");
});
it("Money: an expense in one's own money does not say 'paid 0'; one in another says what was paid", () => {
  const row = { id: "e", name: "Lunch", amount: 12.5, cat: "Food", date: "2026-12-27", who: "", orig: 0, cur: "" };
  const a = open(shipped("money"), { expenses: [row, { ...row, id: "f", orig: 10, cur: "EUR" }] }), lines = money(" · paid ");
  expect(lines).toHaveLength(2);
  for (const c of lines) expect([says(a, c, ["expenses", "0"]).includes("paid"), says(a, c, ["expenses", "1"]).includes("paid 10 EUR")]).toEqual([false, true]);
});
it("Money: one entry is '1 entry'; without a budget nobody is over it", () => {
  const month = new Date().toLocaleDateString("en-CA"), a = open(shipped("money"), { expenses: [{ id: "e", name: "Lunch", amount: 12.5, cat: "Food", date: month, who: "" }], budgets: [], income: 0 });
  expect(says(a, money("list_n} entries")[0])).toMatch(/in 1 entry$/);
  expect(says(a, money("over your budget for the month")[0])).toBe("");
});
it("Money: the budget templates are there on the first day, so their Use buttons do something", async () => {
  const { startData } = await import("@utopia/runtime/demoData"), a = open(shipped("money"), { ...startData(shipped("money")), income: 1000 } as never);
  await a.act("use_template", { id: "zero", tpl: "zero" });
  expect(a.rows("budgets").length).toBeGreaterThan(3);
});
it("Money: nobody made up pays for a first expense, and money without a payer has a name in the totals", async () => {
  const { startData } = await import("@utopia/runtime/demoData"), start = startData(shipped("money"));
  expect((start.settings as { me: string }).me).toBe("");
  const a = open(shipped("money"), { expenses: [{ id: "e", name: "Lunch", amount: 12.5, cat: "Food", date: new Date().toLocaleDateString("en-CA"), who: "" }] });
  expect((a.rt.data.view as { bywho: object[] }).bywho).toEqual([{ label: "—", value: 12.5 }]);
});
it("Money, Calendar: a choice with nothing to choose is not drawn (it said 'None', or a calendar called '0')", () => {
  const shown = (id: string, list: Any, has: (c: Any) => boolean) => { const a = open(shipped(id), {}); for (const [k, v] of Object.entries(list)) a.set(`/${k}`, v as never); return all(id).filter((c) => has(c as never)).map((c) => says(a, { ...c, text: (c as Any).visible ?? true })); };
  const who = (c: Any) => c.id === "who" && c.component === "ChoicePicker", cal = (c: Any) => ["cho13", "newcal"].includes(String(c.id)) || (c.component === "Row" && JSON.stringify(c.children).includes('"cals"'));
  expect(shown("money", { people: [] }, who)).toEqual(["false"]);
  expect(shown("money", { people: [{ id: "p", name: "Bo" }] }, who)).toEqual(["true"]);
  expect(shown("planner-event-calendar", { calendars: [] }, cal)).toEqual(["false", "false", "false"]);
  expect(shown("planner-event-calendar", { calendars: [{ id: "0", value: "0", label: "Own" }] }, cal)).toEqual(["true", "true", "true"]);
});
it.each([["planner-event-calendar", "tex7", "quick_add"], ["money", "pn", "add_person"], ["grocery-run", "in_q", "quick"], ["grocery-run", "in_ing", "ing_add"], ["food", "sh_f", "add_shop"], ["food", "c_q", "find_recipes"]])("%s: Enter in a one-line box does what the button next to it does (%s)", (id, field, name) => {
  const box = all(id).find((c) => c.id === field) as { onSubmit?: unknown };
  expect(box.onSubmit).toEqual({ event: { name } });
});
it("Workspace: a date is picked, not typed as YYYY-MM-DD", () => expect(JSON.stringify(shipped("workspace"))).not.toContain("YYYY-MM-DD)"));
it("Workspace: Add with nothing written adds no empty card, event or entry", async () => {
  const a = open(shipped("workspace"), { tasks: [], events: [], ledger: [] });
  for (const [box, act] of [["/ws/t/title", "ws_task_add"], ["/ws/e/title", "ws_event_add"], ["/ws/m/name", "ws_money_add"]]) { a.set(box, " "); await a.act(act, {}); }
  expect([a.rows("tasks"), a.rows("events"), a.rows("ledger")]).toEqual([[], [], []]);
  a.set("/ws/t/title", "Paint"); await a.act("ws_task_add", {}); a.set("/ws/m/amount", 5); await a.act("ws_money_add", {});
  expect([a.rows("tasks").length, a.rows("ledger").length]).toEqual([1, 1]);
});
it("Fitness: a first day has no made-up streak or best; the example keeps its own", async () => {
  const { startData } = await import("@utopia/runtime/demoData"), start = open(shipped("fitness"), startData(shipped("fitness")) as never), best = (a: typeof start) => (a.rt.data.view as Any).top_stats;
  expect([best(start), (start.rt.data.stats as Any).streak, (start.rt.data.run_stats as Any).best]).toEqual([0, 0, 0]);
  await start.act("f_touch", { date: new Date().toLocaleDateString("en-CA") });
  expect([best(start), (start.rt.data.stats as Any).streak]).toEqual([1, 1]);
});
