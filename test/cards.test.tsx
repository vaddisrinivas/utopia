// @vitest-environment jsdom
// The generic layout parts: Page, Section with "See all", and a card collection (a horizontal List of width Buttons): a swipeable shelf on a phone, a wrapping grid on a tablet or desktop, no scrollbar.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "../src/a2ui";
import { cardColumns } from "../src/renderer/layout";

const win = vi.hoisted(() => ({ width: 400 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: win.width, height: 800, scale: 1, fontScale: 1 }) }));
afterEach(cleanup);

const APPS = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"].map((name, i) => ({ id: `a${i}`, name }));
const mount = async (list: Record<string, unknown>, width: number) => {
  win.width = width;
  const { A2uiSurface } = await import("../src/renderer/Surface");
  const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("../src/utopia/package");
  const components = [
    { id: "root", component: "Page", children: ["sec"] },
    { id: "sec", component: "Section", title: "Games", action: { event: { name: "seeAll", context: { id: "games" } } }, children: ["list"] },
    { id: "list", component: "List", direction: "horizontal", children: { componentId: "card", path: "/apps" }, ...list },
    { id: "card", component: "Button", width: 156, child: "name", action: { event: { name: "pick", context: { id: { "@path": "id" } } } } },
    { id: "name", component: "Text", text: { "@path": "name" } },
  ];
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: { apps: APPS } } }]);
  const onAction = vi.fn();
  const view = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction }));
  return { view, errors, onAction };
};
const shown = () => APPS.filter((a) => screen.queryByText(a.name)).map((a) => a.name);
const wraps = (c: HTMLElement) => [...c.querySelectorAll("div")].some((d) => getComputedStyle(d).flexWrap === "wrap" && d.textContent === "Alpha");
const scrolls = (c: HTMLElement) => [...c.querySelectorAll("div")].some((d) => /auto|scroll/.test(getComputedStyle(d).overflowX) && d.textContent?.includes("Alpha"));

describe("card columns", () => {
  it("fit as many cards as the width holds, at least one", () => {
    expect([cardColumns(1100, 156, 12), cardColumns(560, 156, 12), cardColumns(300, 156, 12), cardColumns(100, 156, 12), cardColumns(0, 156, 12)]).toEqual([6, 3, 1, 1, 1]);
  });
});

describe("a card collection", () => {
  it("is a shelf on a phone with `rows`: every card, in a row you swipe, no scrollbar", async () => {
    const { view, errors } = await mount({ rows: 2 }, 400);
    expect(errors).toEqual([]);
    expect(shown()).toEqual(APPS.map((a) => a.name));
    expect(scrolls(view.container)).toBe(true);
    expect(wraps(view.container)).toBe(false);
    expect(view.container.innerHTML).toMatch(/r-scrollbarWidth/); // react-native-web's class for scrollbar-width: none
  });
  it("is a wrapping grid on a desktop, cut to `rows` lines", async () => {
    const { view } = await mount({ rows: 1 }, 1440); // no layout in jsdom: a line holds one card
    expect(wraps(view.container) || view.container.innerHTML.includes("flex-wrap")).toBe(true);
    expect(scrolls(view.container)).toBe(false);
    expect(shown()).toEqual(["Alpha"]);
  });
  it("without `rows` is the whole collection as a grid, on a phone too", async () => {
    const { view } = await mount({}, 400);
    expect(shown()).toEqual(APPS.map((a) => a.name));
    expect(scrolls(view.container)).toBe(false);
  });
  it("a card runs its own action", async () => {
    const { onAction } = await mount({}, 1440);
    fireEvent.click(screen.getByText("Charlie"));
    expect(onAction.mock.calls[0][0].action).toMatchObject({ name: "pick", context: { id: "a2" } });
  });
});

describe("Page and Section", () => {
  it("Page keeps the content to the theme's width, centred", async () => {
    const { view } = await mount({}, 1440);
    const page = [...view.container.querySelectorAll("div")].find((d) => getComputedStyle(d).maxWidth === "1200px");
    expect(page).toBeTruthy();
  });
  it("Section titles itself as a heading and its See all runs the action with the context", async () => {
    const { onAction } = await mount({}, 1440);
    expect(screen.getByRole("heading", { name: "Games" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See all Games" }));
    expect(onAction.mock.calls[0][0].action).toMatchObject({ name: "seeAll", context: { id: "games" } });
  });
  it("a Section without an action has no See all", async () => {
    win.width = 1440;
    const { A2uiSurface } = await import("../src/renderer/Surface");
    const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
    const { CATALOG_ID, utopiaCatalogSpec } = await import("../src/utopia/package");
    const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components: [{ id: "root", component: "Section", title: "Packs", children: ["t"] }, { id: "t", component: "Text", text: "x" }], dataModel: {} } }]);
    render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction: () => undefined }));
    expect(screen.getByRole("heading", { name: "Packs" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("a List with select and keys", () => {
  const picked = async () => {
    const { A2uiSurface } = await import("../src/renderer/Surface");
    const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
    const { CATALOG_ID, utopiaCatalogSpec } = await import("../src/utopia/package");
    const components = [
      { id: "root", component: "List", keys: true, select: { "@path": "/chosen" }, children: { componentId: "card", path: "/apps" } },
      { id: "card", component: "Button", child: "name", action: { event: { name: "pick", context: { id: { "@path": "id" } } } } },
      { id: "name", component: "Text", text: { "@path": "name" } },
    ];
    const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: { apps: APPS, chosen: [] } } }]);
    const onAction = vi.fn();
    render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction }));
    return { processor, onAction };
  };
  it("Cmd-click toggles, Shift-click takes a range, Esc clears, a plain click still acts", async () => {
    const { processor, onAction } = await picked(), chosen = () => (processor.getSurface("s") as unknown as { data: { chosen: string[] } }).data.chosen;
    fireEvent.click(screen.getByText("Bravo"), { metaKey: true });
    expect(chosen()).toEqual(["a1"]);
    fireEvent.click(screen.getByText("Delta"), { shiftKey: true });
    expect(chosen()).toEqual(["a1", "a2", "a3"]);
    fireEvent.keyDown(screen.getByText("Delta"), { key: "Escape" });
    expect(chosen()).toEqual([]);
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Echo"));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
  it("ArrowDown and ArrowUp move focus between the rows", async () => {
    await picked();
    const rows = screen.getAllByRole("button");
    rows[0].focus();
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(rows[1]);
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(rows[0]);
  });
});
