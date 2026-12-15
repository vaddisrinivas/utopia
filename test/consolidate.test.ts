import { describe, expect, it } from "vitest";
import { CATALOG_ID, type UtopiaPackage } from "../packages/runtime/package";
import { mergeData, planMerge } from "../packages/ai/consolidate";

const app = (id: string, lists: object, data: object, actions: object = {}): UtopiaPackage => ({ name: id.toUpperCase(), description: id, utopia: { v: 1, id, lists, actions }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: data, components: [{ id: "root", component: "Text", text: "x" }] } }] } as never);
const a = app("todos", { Tasks: { title: "text", due: "date" } }, { Tasks: [{ id: "1", title: "Milk", due: "2026-01-01" }] }, { add: [] });
const b = app("chores", { tasks: { title: "text", due: "text", room: "text" }, rooms: { name: "text" } }, { tasks: [{ id: "1", title: "Milk!", due: "soon", room: "Kitchen" }, { id: "2", title: "Sweep", room: "Hall" }], rooms: [{ id: "r", name: "Hall" }] }, { add: [], sweep: [] });

describe("merging one app into another (U085)", () => {
  const plan = planMerge(a, b);
  it("plans where each list and field goes and lists every clash", () => {
    expect(plan.lists.map((l) => [l.from, l.to, l.rows])).toEqual([["tasks", "Tasks", 2], ["rooms", "rooms", 1]]);
    expect(plan.lists[0].fields.map((f) => [f.from, f.to])).toEqual([["title", "title"], ["due", "due"], ["room", "room"]]);
    expect(plan.conflicts).toEqual(expect.arrayContaining([expect.stringContaining("tasks.due: CHORES has text, TODOS has date"), expect.stringContaining("action add:")]));
    expect(plan.actions).toEqual([{ from: "add", to: "chores_add" }, { from: "sweep", to: "sweep" }]);
  });
  it("merges rows: same id fills blanks and keeps what a had, others are added, unmapped fields are reported", () => {
    const edited = structuredClone(plan); edited.lists[0].fields[2].to = null; // the person leaves "room" out
    const out = mergeData(edited, { Tasks: [{ id: "1", title: "Milk", due: "2026-01-01" }] }, { tasks: [{ id: "1", title: "Milk!", extra: 1, room: "K" }, { id: "2", title: "Sweep", room: "H" }], rooms: [{ id: "r", name: "Hall" }] });
    expect(out).toMatchObject({ added: 2, matched: 1, dropped: ["tasks.extra", "tasks.room"] });
    expect(out.data.Tasks).toEqual([{ id: "1", title: "Milk", due: "2026-01-01" }, { id: "2", title: "Sweep" }]);
    expect(out.data.rooms).toEqual([{ id: "r", name: "Hall" }]);
  });
  it("a skipped list is left alone", () => {
    const p = structuredClone(plan); p.lists[1].skip = true;
    expect(mergeData(p, {}, { rooms: [{ id: "r" }] }).data.rooms).toBeUndefined();
  });
});
