// @no-shell
import { describe, expect, it } from "vitest";
import { view } from "@utopia/runtime/views";
import { utopiaFunctions as U } from "@utopia/runtime/functions";

const now = new Date(2026, 11, 14, 9, 0);
const tasks = [
  { id: "1", title: "Pay rent", due: "2026-12-10", priority: 1, list: "home", done: false },
  { id: "2", title: "Call Sam", due: "2026-12-14", priority: 3, list: "work", done: false },
  { id: "3", title: "Plan trip", due: "2026-12-30", priority: 2, list: "home", done: false },
  { id: "4", title: "Old", due: "2026-11-01", priority: 1, list: "work", done: true },
];
const ids = (l: Record<string, unknown>[]) => l.map((r) => r.id);

describe("saved views", () => {
  it("filters with JSON Logic over the row, with today available", () => {
    const due = { where: { and: [{ "<=": [{ var: "due" }, { var: "$today" }] }, { "!": { var: "done" } }] } };
    expect(ids(view(tasks, due, now))).toEqual(["1", "2"]);
    expect(ids(view(tasks, { where: { in: [{ var: "list" }, ["home"]] } }, now))).toEqual(["1", "3"]);
  });
  it("sorts by fields, descending with a minus, and limits", () => {
    expect(ids(view(tasks, { by: ["priority", "-due"] }, now))).toEqual(["1", "4", "3", "2"]);
    expect(ids(view(tasks, { by: "-due", limit: 2 }, now))).toEqual(["3", "2"]);
  });
  it("groups with the group first, and searches text", () => {
    const g = view(tasks, { group: "list", by: "due" }, now);
    expect(g.map((r) => `${r.$group}:${r.id}`)).toEqual(["home:1", "home:3", "work:4", "work:2"]);
    expect(ids(view(tasks, { search: "sam" }, now))).toEqual(["2"]);
  });
  it("an empty or missing view gives the list, and it is a formula", () => {
    expect(ids(view(tasks, undefined, now))).toEqual(["1", "2", "3", "4"]);
    expect(view("nope", {}, now)).toEqual([]);
    expect(ids(U.view.run({ list: tasks, view: { where: { "==": [{ var: "id" }, "3"] } } }, {} as never) as never)).toEqual(["3"]);
  });
});
it("a view's search finds quotes, and words without their accents", () => { for (const [search, n] of [["cafe", 1], ['"big"', 1], ["tea", 0]] as const) expect(view([{ id: "1", t: 'the "big" café' }], { search })).toHaveLength(n); });
