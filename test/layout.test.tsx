// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const win = vi.hoisted(() => ({ width: 400 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: win.width, height: 800, scale: 1, fontScale: 1 }) }));
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "../src/a2ui";
import { columnsFor, stacked, windowClass } from "../src/renderer/layout";
import { A2uiSurface } from "../src/renderer/Surface";

afterEach(cleanup);

describe("window classes (U040)", () => {
  it("cuts at 600 and 840", () => {
    expect([360, 599, 600, 839, 840, 1440].map(windowClass)).toEqual(["compact", "compact", "medium", "medium", "expanded", "expanded"]);
  });
  it("stackBelow stacks narrower windows only", () => {
    expect([stacked("compact", "medium"), stacked("medium", "medium"), stacked("expanded", "expanded"), stacked("compact", "huge"), stacked("compact", undefined)]).toEqual([true, false, false, false, false]);
  });
  it("columns fall back to the nearest smaller class and ignore junk", () => {
    expect([columnsFor("expanded", { compact: 1, medium: 2 }), columnsFor("compact", { medium: 2 }), columnsFor("medium", { medium: 2 }), columnsFor("medium", { medium: 0 }), columnsFor("medium", "x"), columnsFor("medium", { medium: 99 })]).toEqual([2, 0, 2, 0, 0, 0]);
  });
});

async function mount(row: Record<string, unknown>, width: number) {
  win.width = width;
  const { basicRendererCatalog } = await import("../src/renderer/basicCatalog");
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  const components = [{ id: "root", component: "Row", children: ["a", "b"], ...row }, { id: "a", component: "Text", text: "A" }, { id: "b", component: "Text", text: "B" }];
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
  return render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
}
const dirOf = (c: HTMLElement) => getComputedStyle(c.querySelector("div div div") as HTMLElement).flexDirection;
describe("Row hints in the renderer", () => {
  it("stackBelow turns a Row into a column on a phone, keeps it a row on a tablet", async () => {
    const phone = await mount({ stackBelow: "medium" }, 400);
    const a = [...phone.container.querySelectorAll("div")].map((d) => getComputedStyle(d).flexDirection);
    expect(a).toContain("column"); phone.unmount();
    const tablet = await mount({ stackBelow: "medium" }, 900);
    const b = [...tablet.container.querySelectorAll("div")].filter((d) => d.textContent === "AB").map((d) => getComputedStyle(d).flexDirection);
    expect(b).toContain("row");
  });
  it("columns wraps children into cells", async () => {
    const r = await mount({ columns: { compact: 1, expanded: 2 } }, 1000);
    const cells = [...r.container.querySelectorAll("div")].filter((d) => d.textContent === "A" && getComputedStyle(d).flexBasis.includes("%"));
    expect(cells.length).toBeGreaterThan(0);
    expect(dirOf(r.container)).toBeTruthy();
  });
});

describe("empty List (T023)", () => {
  async function list(items: unknown[], extra: Record<string, unknown>) {
    const { basicRendererCatalog } = await import("../src/renderer/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    const components = [{ id: "root", component: "List", children: { componentId: "t", path: "/items" }, ...extra }, { id: "t", component: "Text", text: { "@path": "n" } }];
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: { items, q: "milk" } } }]);
    return render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
  }
  it("names the filters when nothing matches, and shows the rows when something does", async () => {
    const e = await list([], { empty: "Nothing here", scope: { "@call": "formatString", args: { value: "Filtered by “${/q}”" } } });
    expect(e.container.textContent).toContain("Nothing here");
    expect(e.container.textContent).toContain("Filtered by “milk”");
    cleanup();
    const f = await list([{ n: "Row A" }], { empty: "Nothing here" });
    expect(f.container.textContent).toContain("Row A");
    expect(f.container.textContent).not.toContain("Nothing here");
  });
});

import { ago } from "../src/renderer/asof";
describe("as of (T022)", () => {
  it("says how old a value is in the language given", () => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    expect(ago("2026-12-12T11:57:00Z", "en", now)).toBe("3 minutes ago");
    expect(ago(now - 2 * 86_400_000, "en", now)).toBe("2 days ago");
    expect(ago("2026-12-11T12:00:00Z", "en", now)).toBe("yesterday");
    expect(ago("nonsense", "en", now)).toBe("");
    expect(ago("2026-12-12T11:57:00Z", "es", now)).toBe("hace 3 minutos");
  });
  it("Text shows a badge and ≈ for an estimate", async () => {
    const { basicRendererCatalog } = await import("../src/renderer/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Text", text: "42", asOf: new Date(Date.now() - 5 * 60_000).toISOString(), estimated: true }], dataModel: {} } }]);
    const r = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
    expect(r.container.textContent).toContain("≈ 42");
    expect(r.container.textContent).toContain("⏱");
  });
});
