// @vitest-environment jsdom
// drag-reorder: a List with `drag`: a handle per row, Alt+Arrow and screen-reader actions, a mouse drag to a new place or another group, "Undo".
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { moveRow, slotAt } from "@utopia/blocks/reorder";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

const TASKS = [{ id: "a", title: "Plan", list: "Today" }, { id: "b", title: "Cook", list: "Today" }, { id: "c", title: "Read", list: "Later" }];
const L = (xs: { id: string }[]) => xs.map((x) => x.id).join("");
const ROW = 40;
beforeEach(() => void vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) { // rows stacked 40 px apart
  const i = this?.getAttribute?.("role") === "listitem" ? [...(this.parentElement?.children ?? [])].indexOf(this) : 0;
  return { x: 0, y: i * ROW, top: i * ROW, left: 0, width: 300, height: ROW, right: 300, bottom: i * ROW + ROW, toJSON: () => ({}) };
}));
afterEach(() => (cleanup(), vi.restoreAllMocks()));

const show = (drag: unknown = true, shown = "/tasks", rows: object[] = TASKS) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t" },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { tasks: rows, view: [TASKS[2], TASKS[0]] }, components: [
      { id: "root", component: "Column", children: ["l"] },
      { id: "l", component: "List", drag, children: { componentId: "t", path: shown } },
      { id: "t", component: "Text", text: { "@path": "title" } },
    ] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return rt;
};
const tasks = (rt: AppRuntime) => (rt.data as { tasks: { id: string; list: string }[] }).tasks;

describe("moveRow / slotAt", () => {
  it("moves a row to a slot, and says nothing changed when it lands where it was", () => {
    expect(L(moveRow(TASKS, 0, 3)! as never)).toBe("bca");
    expect(L(moveRow(TASKS, 2, 0)! as never)).toBe("cab");
    expect(moveRow(TASKS, 1, 1)).toBeNull();
    expect(moveRow(TASKS, 1, 2)).toBeNull();
    expect(moveRow(TASKS, 9, 0)).toBeNull();
  });
  it("takes the group of the row it lands next to", () => {
    expect(moveRow(TASKS, 0, 3, "list", 2)).toMatchObject([{ id: "b" }, { id: "c" }, { id: "a", list: "Later" }]);
    expect(moveRow(TASKS, 1, 3, "list", 2)).toMatchObject([{ id: "a" }, { id: "c", list: "Later" }, { id: "b", list: "Later" }]);
  });
  it("finds the slot under a height", () => { expect(slotAt([20, 60, 100], 0)).toBe(0); expect(slotAt([20, 60, 100], 70)).toBe(2); expect(slotAt([20, 60, 100], 500)).toBe(3); });
});

describe("List drag", () => {
  it("gives each row a named handle and no handles without `drag`", () => {
    show();
    expect(screen.getAllByRole("button", { name: /^Reorder / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Reorder Plan", "Reorder Cook", "Reorder Read"]);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    cleanup();
    show(false);
    expect(screen.queryByRole("button", { name: /^Reorder / })).toBeNull();
  });
  it("the line that says how many rows there are is no row: nothing to move", () => {
    show(true, "/tasks", Array.from({ length: 501 }, (_, i) => ({ id: String(i), title: `Row ${i}` })));
    expect(screen.getByText("500 / 501")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(500);
    expect(screen.queryByRole("button", { name: "Reorder Row 500" })).toBeNull();
  });
  it("the keyboard moves a row: arrows on its handle, Alt+arrows anywhere on the row; the handle follows", async () => {
    const rt = show();
    await act(async () => fireEvent.keyDown(screen.getByRole("button", { name: "Reorder Plan" }), { key: "ArrowDown" }));
    expect(L(tasks(rt))).toBe("bac");
    await act(async () => fireEvent.keyDown(screen.getByText("Read"), { key: "ArrowUp", altKey: true }));
    expect(L(tasks(rt))).toBe("bca");
    await act(async () => fireEvent.keyDown(screen.getByText("Read"), { key: "ArrowUp" })); // no Alt on the text: nothing
    expect(L(tasks(rt))).toBe("bca");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reorder Read" })); // focus follows the row that moved
  });
  it("a drag with the mouse drops a row among the others, and Undo puts the order back", async () => {
    const rt = show();
    const handle = screen.getByRole("button", { name: "Reorder Plan" });
    await act(async () => fireEvent.mouseDown(handle, { clientX: 5, clientY: 20, buttons: 1 }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20)))); // the rows are measured when one is lifted (the platform answers a moment later)
    await act(async () => fireEvent.mouseMove(handle, { clientX: 5, clientY: 60, buttons: 1 }));
    await act(async () => fireEvent.mouseMove(handle, { clientX: 5, clientY: 100, buttons: 1 }));
    await act(async () => fireEvent.mouseUp(handle, { clientX: 5, clientY: 100 }));
    expect(L(tasks(rt))).toBe("bca");
    expect(screen.getByRole("status").textContent).toContain("Moved Plan");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Undo" })));
    expect(L(tasks(rt))).toBe("abc");
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("a filtered view moves its rows in the stored list named by `list`, found by id", async () => {
    const rt = show({ list: "/tasks" }, "/view"); // the view shows Read and Plan; Plan goes above Read
    await act(async () => fireEvent.keyDown(screen.getByRole("button", { name: "Reorder Plan" }), { key: "ArrowUp" }));
    expect(L(tasks(rt))).toBe("bac");
  });
  it("in a grouped list a row taken to another group takes its value", async () => {
    const rt = show({ group: "list" });
    await act(async () => fireEvent.keyDown(screen.getByRole("button", { name: "Reorder Cook" }), { key: "ArrowDown" }));
    expect(tasks(rt).map((t) => `${t.id}:${t.list}`)).toEqual(["a:Today", "c:Later", "b:Later"]);
  });
});

describe("Undo after later changes", () => {
  it("puts the moved row back and keeps what was done since", async () => {
    const rt = show();
    await act(async () => void fireEvent.keyDown(screen.getByRole("button", { name: "Reorder Plan" }), { key: "ArrowDown" }));
    expect(L(tasks(rt))).toBe("bac");
    await act(async () => rt.write("/tasks", [{ ...tasks(rt)[0], title: "Cook rice" }, tasks(rt)[1], { id: "d", title: "New", list: "Later" }])); // one edited, one deleted, one added
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Undo" })));
    expect(L(tasks(rt))).toBe("abd");
    expect((tasks(rt)[1] as { title?: string }).title).toBe("Cook rice");
  });
});
