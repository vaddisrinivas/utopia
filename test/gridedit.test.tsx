// @vitest-environment jsdom
// grid-edit: a wide List with editable `meta` columns is the ARIA grid: cells you edit in place, arrow keys, a totals row, add and remove a row.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import { coerce, neighbour, total } from "@utopia/blocks/grid";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: 1200, height: 800, scale: 1, fontScale: 1 }) }));

const ROWS = [{ id: "a", name: "Oats", qty: 2, price: 3.5, bought: false }, { id: "b", name: "Milk", qty: 1, price: 1.25, bought: true }, { id: "c", name: "Rice", qty: 5, price: 2, bought: false }];
const META = [{ field: "qty", label: "Qty", editable: "number", total: "sum" }, { field: "price", label: "Price", editable: "number", total: "sum" }, { field: "bought", label: "Bought", editable: "check" }];
const mount = async (list: Record<string, unknown> = {}, rows: unknown[] = ROWS, extra: Record<string, unknown> = {}) => {
  const { A2uiSurface } = await import("@utopia/core/Surface");
  const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const components = [{ id: "root", component: "List", children: { path: "/rows" }, item: { title: "name", meta: META }, ...list }];
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: { rows, ...extra } } }]);
  const onAction = vi.fn();
  render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction }));
  return { errors, onAction, data: () => processor.getSurface("s")!.data as { rows: Record<string, unknown>[] } };
};

describe("grid helpers", () => {
  it("keeps typed text a number only once it is one", () => {
    expect(coerce("number", "12.5")).toBe(12.5); expect(coerce("number", "12.")).toBe("12."); expect(coerce("number", "-")).toBe("-"); expect(coerce("number", "")).toBe(""); expect(coerce("text", "12")).toBe("12");
  });
  it("totals numbers, counts filled cells, averages, ignores text", () => {
    expect(total([2, 1, "5", "x", ""], "sum")).toBe(8); expect(total([2, 1, "", null], "count")).toBe(2); expect(total([1, 2], "avg")).toBe(1.5); expect(total([], "avg")).toBeUndefined(); expect(total([0.1, 0.2], "sum")).toBe(0.3);
  });
  it("moves like the ARIA grid keys and stops at the edges", () => {
    expect(neighbour(0, 0, "ArrowDown", false, 3, 4)).toEqual([1, 0]); expect(neighbour(1, 1, "Enter", true, 3, 4)).toEqual([0, 1]); expect(neighbour(0, 0, "ArrowUp", false, 3, 4)).toBeNull(); expect(neighbour(2, 3, "ArrowRight", false, 3, 4)).toBeNull(); expect(neighbour(0, 0, "a", false, 3, 4)).toBeNull();
  });
});

describe("an editable table", () => {
  it("is a grid of named cells: a row's cell is labelled by its column and the item", async () => {
    const { errors } = await mount();
    expect(errors).toEqual([]);
    expect(screen.getByRole("grid")).toBeTruthy();
    expect(screen.getAllByRole("gridcell").length).toBeGreaterThanOrEqual(12);
    expect((screen.getByLabelText("Qty, Oats") as HTMLInputElement).value).toBe("2");
    expect(screen.getByLabelText("Bought, Milk").getAttribute("aria-checked")).toBe("true");
  });
  it("typing in a cell writes the number to the data; a checkbox cell toggles", async () => {
    const { data } = await mount();
    await act(async () => fireEvent.change(screen.getByLabelText("Price, Rice"), { target: { value: "2.75" } }));
    expect(data().rows[2].price).toBe(2.75);
    await act(async () => fireEvent.click(screen.getByLabelText("Bought, Oats")));
    expect(data().rows[0].bought).toBe(true);
  });
  it("typing 12.05 one key at a time shows each step and stores 12.05", async () => {
    const { data } = await mount();
    const cell = screen.getByLabelText("Price, Rice") as HTMLInputElement, seen: string[] = [];
    for (const k of "12.05") { await act(async () => fireEvent.change(cell, { target: { value: (seen.length ? cell.value : "") + k } })); seen.push(cell.value); }
    expect(seen).toEqual(["1", "12", "12.", "12.0", "12.05"]);
    expect(data().rows[2].price).toBe(12.05);
  });
  it("arrow keys and Enter move between cells; Left and Right wait for the caret to reach the edge", async () => {
    await mount();
    const qty = screen.getByLabelText("Qty, Oats") as HTMLInputElement;
    qty.focus();
    fireEvent.keyDown(qty, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByLabelText("Qty, Milk"));
    fireEvent.keyDown(document.activeElement!, { key: "Enter", shiftKey: true });
    expect(document.activeElement).toBe(qty);
    qty.setSelectionRange(0, 0);
    fireEvent.keyDown(qty, { key: "ArrowRight" }); // caret at the start of "2": it stays in the cell
    expect(document.activeElement).toBe(qty);
    qty.setSelectionRange(1, 1);
    fireEvent.keyDown(qty, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByLabelText("Price, Oats"));
  });
  it("shows the totals row under the columns that ask for one", async () => {
    const { data } = await mount();
    const foot = screen.getByText("Total").closest('[role="row"]') as HTMLElement;
    expect(within(foot).getByText("8")).toBeTruthy();
    expect(within(foot).getByText("6.75")).toBeTruthy();
    await act(async () => fireEvent.change(screen.getByLabelText("Qty, Rice"), { target: { value: "10" } }));
    expect(within(foot).getByText("13")).toBeTruthy();
    expect(data().rows[2].qty).toBe(10);
  });
  it("adds a row with grid.add and removes one with grid.remove, in the row's scope", async () => {
    const { onAction } = await mount({ grid: { add: { label: "Add item", action: { event: { name: "add" } } }, remove: { label: "Remove", action: { event: { name: "del", context: { id: { "@path": "id" } } } } } } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add item" })));
    expect(onAction.mock.calls[0][0].action.name).toBe("add");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Remove Milk" })));
    expect(onAction.mock.calls[1][0].action).toMatchObject({ name: "del", context: { id: "b" } });
  });
  it("a view of a stored list writes to the stored row, found by id; the first column edits with item.edit", async () => {
    const view = [ROWS[2], ROWS[0]];
    const { data } = await mount({ children: { path: "/view" }, item: { title: "name", edit: true, meta: META }, grid: { list: "/rows" } }, ROWS, { view });
    await act(async () => fireEvent.change(screen.getByLabelText("Qty, Oats"), { target: { value: "9" } }));
    expect(data().rows[0].qty).toBe(9);
    await act(async () => fireEvent.change(screen.getByLabelText("Name, Rice"), { target: { value: "Brown rice" } }));
    expect(data().rows[2].name).toBe("Brown rice");
  });
  it("without editable columns it stays the read-only table", async () => {
    await mount({ item: { title: "name", meta: [{ field: "qty", label: "Qty" }] } });
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.getByRole("table")).toBeTruthy();
  });
});
