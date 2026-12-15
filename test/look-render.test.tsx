// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { figures } from "../src/renderer/money";
import { prettyDates, when } from "../src/renderer/when";

describe("dates as people read them", () => {
  const now = new Date(2026, 11, 12, 9, 0); // Sat 12 Dec 2026
  it("names the close days, then the weekday, then the date", () => {
    expect(when("2026-12-12 09:00", "en-US", now)).toBe("Today, 9:00 AM");
    expect(when("2026-12-13", "en-US", now)).toBe("Tomorrow");
    expect(when("2026-12-14 15:00", "en-US", now)).toBe("Monday, 3:00 PM");
    expect(when("2026-12-24 12:00", "en-US", now)).toBe("Thu, Dec 24, 12:00 PM");
    expect(when("2027-01-02", "en-US", now)).toBe("Sat, Jan 2, 2027");
    expect(when("2026-12-11", "en-US", now)).toBe("Yesterday");
  });
  it("only touches whole dates", () => {
    expect(prettyDates("Dentist 2026-12-14 15:00 and 2026-12", "en-US", now)).toBe("Dentist Monday, 3:00 PM and 2026-12");
    expect(prettyDates("2026-13-40", "en-US", now)).toBe("2026-13-40");
    expect(prettyDates("v1.2.3 build 20261214", "en-US", now)).toBe("v1.2.3 build 20261214");
  });
});

describe("the renderer's shared layout", () => {
  const React = require("react") as typeof import("react");
  const mount = async (components: object[], data: Record<string, unknown>, width = 1400) => {
    const { cleanup, render, screen } = await import("@testing-library/react");
    const { A2uiSurface } = await import("../src/renderer/Surface");
    const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
    const { MessageProcessor } = await import("../src/a2ui");
    const { CATALOG_ID, utopiaCatalogSpec } = await import("../packages/runtime/package");
    const { Dimensions } = await import("react-native");
    Object.defineProperty(Dimensions, "get", { value: () => ({ width, height: 900, scale: 1, fontScale: 1 }), configurable: true });
    const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: data } }]);
    const view = render(React.createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction: () => undefined }));
    return { screen, cleanup, ...view };
  };

  it("sums a donut's centre as money, rounded, never joined or run on with float noise", async () => {
    const m = await mount([{ id: "root", component: "Plot", variant: "donut", title: "Spending", data: { "@path": "/rows" }, currency: "USD" }], { rows: [{ label: "Food", value: 0.1 }, { label: "Fun", value: 0.2 }, { label: "Bills", value: "231.9" }] });
    expect(figures([0.1, 0.2, 231.9], "USD", "en-US").total).toBe("$232.20");
    expect(figures([0.1, 0.2], "", "en-US").total).toBe("0.30"); // not 0.30000000000000004
    expect(figures([55000, 0.1, Number.NaN], "", "en-US").total).toBe("55,000.10");
    expect(m.container.textContent).not.toMatch(/\d{6,}/);
    expect(m.container.textContent).toContain("$231.90"); // the legend, with the same decimals
    m.cleanup();
  });

  it("shows plain legend values with one number of decimals", async () => {
    const m = await mount([{ id: "root", component: "Plot", variant: "donut", data: { "@path": "/rows" } }], { rows: [{ label: "A", value: 231.9 }, { label: "B", value: 18.75 }, { label: "C", value: 5 }] });
    expect(m.container.textContent).toContain("231.90");
    expect(m.container.textContent).toContain("5.00");
    m.cleanup();
  });

  it("writes an agenda line as a day and what it is for, and the close day by name", async () => {
    const day = new Date(Date.now() + 864e5), iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const m = await mount([{ id: "root", component: "Text", text: `${iso} 15:00 · Dentist` }], {});
    expect(m.container.textContent).toContain("Tomorrow, 3:00 PM");
    expect(m.container.textContent).toContain("Dentist");
    expect(m.container.textContent).not.toContain(iso);
    m.cleanup();
  });

  it("fills the tab for the screen shown, in a bar of tabs", async () => {
    const m = await mount([{ id: "root", component: "List", direction: "horizontal", children: { componentId: "b", path: "/nav" } }, { id: "b", component: "Button", variant: "borderless", child: "t", action: { event: { name: "go", context: { to: { "@path": "to" } } } } }, { id: "t", component: "Text", text: { "@path": "label" } }], { nav: [{ label: "Home", to: "s" }, { label: "Money", to: "money" }] });
    expect(m.container.querySelector('[aria-current="page"]')?.textContent).toBe("Home");
    expect(m.container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    m.cleanup();
  });

  it("lays two sections side by side on a wide screen and one column on a phone", async () => {
    const parts = [{ id: "root", component: "Column", children: ["h1", "l1", "h2", "l2"] }, { id: "h1", component: "Text", text: "## One" }, { id: "l1", component: "List", children: { componentId: "x", path: "/a" } }, { id: "h2", component: "Text", text: "## Two" }, { id: "l2", component: "List", children: { componentId: "x", path: "/a" } }, { id: "x", component: "Text", text: { "@path": "n" } }];
    const wideView = await mount(parts, { a: [{ n: "a" }] }, 1400), cells = (e: HTMLElement) => [...e.querySelectorAll("div")].filter((d) => getComputedStyle(d).flexWrap === "wrap" && d.children.length === 2);
    expect(cells(wideView.container).length).toBe(1);
    wideView.cleanup();
    const phone = await mount(parts, { a: [{ n: "a" }] }, 390);
    expect(cells(phone.container).length).toBe(0);
    phone.cleanup();
  });
});
