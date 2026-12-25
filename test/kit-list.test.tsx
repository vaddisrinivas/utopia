// @vitest-environment jsdom
// Every branch of the List: empty, bound (collection, reorder, picked), a horizontal strip (tiles, card shelf, tab bar, pill) and a column.
import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { btn, mount, txt, type Part } from "./mountSurface";
import { Hoist } from "@utopia/core/chrome";
import { VirtualPage } from "@utopia/core/baseCatalog";

const list = (children: unknown, more: Part = {}): Part => ({ id: "root", component: "List", children, ...more });
const stat = (id: string, value: string): Part => ({ id, component: "Stat", label: id, value });
const H = { direction: "horizontal" };
const hoisted = (el: ReactNode) => createElement(Hoist.Provider, { value: true }, el);
const paged = (el: ReactNode) => createElement(VirtualPage.Provider, { value: { at: () => ({ y: 0, h: 600 }), content: () => null, on: () => () => undefined } }, el);
const ROWS = Array.from({ length: 80 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}` }));
const bound = { componentId: "row", path: "/rows" };
const nav = (id: string, to: string) => btn(id, id, { variant: "borderless", action: { event: { name: "go", context: { to } } } });
const tabs = [list(["a", "b"], H), ...nav("a", "s"), ...nav("b", "other")];

describe("an empty list", () => {
  it("says why, with its scope", async () => {
    const m = await mount([list([], { empty: "Nothing here", scope: "this week", emptyIcon: "home" })], {}, { name: "empty" });
    expect(m.view.container.textContent).toContain("Nothing here");
    expect(m.view.container.textContent).toContain("this week");
    expect(m.view.container.querySelector('[role="status"]')).not.toBeNull();
  });
  it("counts an item list's rows, and draws rows when there are some", async () => {
    const def = [list({ path: "/rows" }, { item: { title: "name" }, empty: "None" })];
    expect((await mount(def, { rows: [] }, { name: "empty-item" })).view.container.textContent).toContain("None");
    expect((await mount(def, { rows: ROWS.slice(0, 2) }, { name: "item" })).view.container.textContent).toContain("Row 1");
  });
});
describe("a bound column", () => {
  const two = { rows: ROWS.slice(0, 2), on: [] };
  const row = txt("row", { "@path": "name" });
  it("is a reorder list with drag, a picked list with select or keys", async () => {
    expect((await mount([list(bound, { drag: { path: "/rows" } }), row], two, { name: "drag" })).view.container.textContent).toContain("Row 1");
    expect((await mount([list(bound, { select: { "@path": "/on" } }), row], two, { name: "select" })).view.container.querySelectorAll("[data-row]")).toHaveLength(2);
    expect((await mount([list(bound, { keys: true }), row], two, { name: "keys" })).view.container.querySelectorAll("[data-row]")).toHaveLength(2);
  });
  it("shows only the rows near the screen when long on a page", async () => {
    const m = await mount([list(bound), row], { rows: ROWS }, { wrap: paged, name: "long" });
    expect(m.view.container.textContent).toContain("Row 29");
    expect(m.view.container.textContent).not.toContain("Row 30");
    const all = await mount([list(bound), row], { rows: ROWS }, { name: "long-nopage" });
    expect(all.view.container.textContent).toContain("Row 79");
  });
});
describe("a horizontal strip", () => {
  it("makes tiles of stats, nothing when all read zero", async () => {
    const two = [list(["x", "y"], H), stat("x", "4"), stat("y", "0")];
    expect((await mount(two, {}, { name: "tiles" })).view.container.textContent).toContain("4");
    expect((await mount([list(["x", "y"], H), stat("x", "0"), stat("y", "0")], {}, { name: "tiles-zero" })).view.container.textContent).toBe("");
  });
  it("makes a card grid of buttons with a width, at most `rows` lines of it", async () => {
    const cards = (more: Part) => [list(["a", "b"], { ...H, ...more }), ...btn("a", "A", { width: 200 }), ...btn("b", "B", { width: 200 })];
    expect((await mount(cards({ rows: 1 }), {}, { width: 390, name: "cards-phone" })).view.getAllByRole("button")).toHaveLength(1); // unmeasured: one column
    expect((await mount(cards({}), {}, { name: "cards-desk" })).view.getAllByRole("button")).toHaveLength(2);
  });
  it("hands a section bar to the route, but not from a medium window", async () => {
    expect((await mount(tabs, {}, { width: 390, wrap: hoisted, name: "hoist-phone" })).view.queryAllByRole("button")).toHaveLength(0);
    expect((await mount(tabs, {}, { width: 700, wrap: hoisted, name: "hoist-medium" })).view.getAllByRole("button")).toHaveLength(2);
  });
  it("draws plain tabs as one bar, scrolling on a phone", async () => {
    expect((await mount(tabs, {}, { width: 390, name: "bar-phone" })).view.getAllByRole("button")).toHaveLength(2);
    expect((await mount(tabs, {}, { name: "bar-desk" })).view.getAllByRole("button")).toHaveLength(2);
  });
  it("lets buttons that are buttons wrap", async () => {
    const solid = [list(["a", "b"], H), ...btn("a", "A"), ...btn("b", "B")];
    expect((await mount(solid, {}, { name: "solid" })).view.getAllByRole("button")).toHaveLength(2);
    const swatch = [list(["a"], H), { id: "a", component: "Button", child: "g", variant: "borderless", action: { event: { name: "a" } } }, { id: "g", component: "Glyph", name: "home" }];
    expect((await mount(swatch, {}, { name: "swatch" })).view.getAllByRole("button")).toHaveLength(1);
  });
  it("is nothing when empty, wraps a one-button-per-option row, else scrolls", async () => {
    expect((await mount([list([], H)], {}, { name: "strip-empty" })).view.container.textContent).toBe("");
    const pill = [list(["r"], H), { id: "r", component: "Row", children: ["c"] }, { id: "c", component: "Column", children: ["t"] }, txt("t", "Small")];
    expect((await mount(pill, {}, { name: "pill" })).view.container.textContent).toBe("Small");
    expect((await mount([list(["t"], H), txt("t", "One")], {}, { name: "strip" })).view.container.textContent).toBe("One");
  });
});
describe("a column", () => {
  it("makes lines of text rows of one panel, anything else a scroller, tilting with depth", async () => {
    expect((await mount([list(["a", "b"]), txt("a", "A"), txt("b", "B")], {}, { name: "lines" })).view.container.textContent).toBe("AB");
    const mixed = [list(["a", "b"], { align: "center" }), txt("a", "A"), { id: "b", component: "Divider" }];
    expect((await mount(mixed, {}, { name: "mixed" })).view.container.textContent).toBe("A");
    expect((await mount([list(["a", "b"], { depth: true }), txt("a", "A"), { id: "b", component: "Divider" }], {}, { name: "deep" })).view.container.textContent).toBe("A");
  });
});
