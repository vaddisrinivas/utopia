// @vitest-environment jsdom
// The one collection (ADR 0040): what the migration carries over (who sees an action, its screen reader name, danger never the row's tap) and what the renderer does with it.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import { collections } from "../scripts/lib/collection";

const win = vi.hoisted(() => ({ width: 1200 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: win.width, height: 800, scale: 1, fontScale: 1 }) }));

const ev = (name: string) => ({ event: { name, context: { id: { "@path": "id" } } } });
const ROWS = [{ id: "a", name: "Alpha", price: "10.5", mine: true }, { id: "b", name: "Bravo", price: "10.25", mine: false }, { id: "c", name: "Charlie", price: "9", mine: true }];
const EDIT = { label: "Edit", visible: { "@path": "mine" }, a11y: { "@call": "concat", args: { values: ["Edit ", { "@path": "name" }] } }, action: ev("edit") };
const mount = async (list: Record<string, unknown>, width = 1200, data: unknown = ROWS) => {
  win.width = width;
  const { A2uiSurface } = await import("@utopia/core/Surface");
  const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const components = [{ id: "root", component: "List", children: { path: "/rows" }, item: { title: "name", meta: [{ field: "price", label: "Price" }] }, ...list }];
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: { rows: data } } }]);
  const onAction = vi.fn();
  const view = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction }));
  return { view, errors, onAction };
};
const names = () => screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);

describe("the migration carries an extracted button's visible condition and screen reader label", () => {
  const app = () => ({ messages: [{ createSurface: { components: [
    { id: "root", component: "List", children: { componentId: "row", path: "/rows" } },
    { id: "row", component: "Row", children: ["t", "edit", "gone"] },
    { id: "t", component: "Text", text: { "@path": "name" } },
    { id: "edit", component: "Button", child: "et", variant: "borderless", visible: { "@path": "/view/teacher" }, action: ev("edit"), "@accessibility": { label: "Edit campaign" } },
    { id: "et", component: "Text", text: "Edit" },
    { id: "gone", component: "Button", child: "gt", variant: "danger", action: ev("remove") },
    { id: "gt", component: "Text", text: "Remove" },
  ] } }] });
  it("an action keeps `visible` and `a11y`; a danger button is an action, never the primary", () => {
    const list = (collections(app()).messages[0].createSurface.components as Record<string, unknown>[])[0];
    expect(list.item).toBeDefined();
    expect(list.primary).toBeUndefined();
    expect(list.actions).toEqual([
      { label: "Edit", action: ev("edit"), visible: { "@path": "/view/teacher" }, a11y: "Edit campaign" },
      { label: "Remove", action: ev("remove"), danger: true },
    ]);
  });
  it("a button inside a container with a condition inherits it (both must hold)", () => {
    const a = app(), cs = a.messages[0].createSurface.components as Record<string, unknown>[];
    Object.assign(cs[1], { visible: { "@path": "/view/open" } });
    const list = (collections(a).messages[0].createSurface.components as { actions?: { visible?: unknown }[] }[])[0];
    expect(list.actions?.[0].visible).toEqual({ "@call": "and", args: { values: [{ "@path": "/view/teacher" }, { "@path": "/view/open" }] } });
  });
});

describe("the collection renderer", () => {
  const open = { label: "Open", action: ev("open") };
  it("shows an action only where its `visible` holds, read in the item's scope", async () => {
    await mount({ primary: open, actions: [EDIT, { label: "Remove", danger: true, action: ev("remove") }] });
    fireEvent.click(screen.getByRole("button", { name: "More for Bravo" }));
    expect(screen.queryByRole("button", { name: "Edit Bravo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
    cleanup();
    await mount({ primary: open, actions: [EDIT, { label: "Remove", danger: true, action: ev("remove") }] });
    fireEvent.click(screen.getByRole("button", { name: "More for Alpha" }));
    expect(screen.getByRole("button", { name: "Edit Alpha" })).toBeTruthy(); // the action's own accessibility label names the menu item
  });
  it("a hidden primary has no button in that row", async () => {
    await mount({ primary: { ...EDIT, label: "Edit" } });
    expect(names().filter((n) => n?.startsWith("Edit "))).toEqual(["Edit Alpha", "Edit Charlie"]);
  });
  it("names the primary button from `a11y`, else its label and the item", async () => {
    await mount({ primary: { ...open, a11y: { "@call": "concat", args: { values: ["Open the ", { "@path": "name" }] } } } });
    expect(screen.getByRole("button", { name: "Open the Alpha" })).toBeTruthy();
    cleanup();
    await mount({ primary: open });
    expect(screen.getByRole("button", { name: "Open Alpha" })).toBeTruthy();
  });
  it("a destructive primary is never run by a row tap: it moves to the menu, which asks", async () => {
    const { onAction } = await mount({ primary: { label: "Remove", danger: true, action: ev("remove") }, actions: [open] }, 400);
    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(onAction).not.toHaveBeenCalled(); // no primary: the row opens its menu
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onAction).not.toHaveBeenCalled(); // asks first
    expect(screen.getByText("Remove?")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" }).at(-1)!);
    expect(onAction).toHaveBeenCalledTimes(1);
  });
  it("a lone destructive action is not promoted to the primary", async () => {
    const { onAction } = await mount({ actions: [{ label: "Clear", danger: true, action: ev("clear") }] }, 400);
    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(onAction).not.toHaveBeenCalled();
  });
  it("sorts a numeric column by value: 9, 10.25, 10.5", async () => {
    await mount({ primary: open });
    fireEvent.click(screen.getByRole("columnheader", { name: /Price/ }));
    const order = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);
    expect(order()).toEqual(["Charlie", "Bravo", "Alpha"]);
    fireEvent.click(screen.getByRole("columnheader", { name: /Price/ }));
    expect(order()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });
  it("the table's header has a (hidden) spacer for each column the rows have at their end", async () => {
    await mount({ primary: open, actions: [EDIT] });
    const [head, first] = screen.getAllByRole("row"), cols = (r: Element) => r.children.length;
    expect(cols(head)).toBe(cols(first)); // name, price, primary, ⋯
    expect(head.lastElementChild?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("Escape in a list with a selection", () => {
  it("clears the selection and says it handled the key, so the global Escape doesn't also go back", async () => {
    win.width = 1200;
    const { A2uiSurface } = await import("@utopia/core/Surface");
    const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
    const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");
    const components = [{ id: "root", component: "List", children: { componentId: "row", path: "/rows" }, select: { "@path": "/picked" } }, { id: "row", component: "Text", text: { "@path": "name" } }];
    const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: { rows: ROWS, picked: ["a"] } } }]);
    render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog] }));
    const press = () => { const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }); screen.getByText("Alpha").dispatchEvent(e); return e.defaultPrevented; };
    expect(press()).toBe(true);
    expect((processor.getSurface("s")!.data as { picked: string[] }).picked).toEqual([]);
    await act(async () => {});
    expect(press()).toBe(false); // nothing left to clear: Escape is the app's again
  });
});

it("two showings of one repeating event are two rows with their own keys", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await mount({}, 1200, [{ id: "s1", key: "s1@2026-01-05", occ: "2026-01-05", name: "Stand-up" }, { id: "s1", key: "s1@2026-01-06", occ: "2026-01-06", name: "Stand-up" }, { id: "s1", key: "s1@2026-01-06+1", occ: "2026-01-06", name: "Stand-up" }]);
  expect(error.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
  error.mockRestore();
});

it("a phone row says each thing once: what stands under the name is not repeated in the small line", async () => {
  const { view } = await mount({ item: { title: "name", sub: "price", meta: ["price", "id"] } }, 390);
  expect(view.container.textContent?.split("10.25").length).toBe(2);
});
