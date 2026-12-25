// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

const win = vi.hoisted(() => ({ width: 400 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: win.width, height: 800, scale: 1, fontScale: 1 }) }));
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { columnsFor, stacked, windowClass } from "@utopia/core/layout";
import { A2uiSurface } from "@utopia/core/Surface";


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
  const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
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
  it("a stacked Row's `start` is about the row's tops, so the stacked children keep the full width", async () => {
    const boxOf = (c: HTMLElement) => [...c.querySelectorAll("div")].filter((d) => d.textContent === "AB").map((d) => getComputedStyle(d)).find((x) => x.flexDirection === "column" && x.alignItems !== "");
    const phone = await mount({ stackBelow: "medium", align: "start" }, 400);
    expect(boxOf(phone.container)?.alignItems).toBe("stretch"); phone.unmount();
    const centred = await mount({ stackBelow: "medium", align: "center" }, 400);
    expect(boxOf(centred.container)?.alignItems).toBe("center");
  });
  it("columns wraps children into cells", async () => {
    const r = await mount({ columns: { compact: 1, expanded: 2 } }, 1000);
    const cells = [...r.container.querySelectorAll("div")].filter((d) => d.textContent === "A" && getComputedStyle(d).flexBasis.includes("%"));
    expect(cells.length).toBeGreaterThan(0);
    expect(dirOf(r.container)).toBeTruthy();
  });
  it("a Row with columns fills its row, so equal cells resolve against the full width (LAYOUT2)", async () => {
    const r = await mount({ columns: { compact: 1, expanded: 2 } }, 1000);
    const row = [...r.container.querySelectorAll("div")].find((d) => d.textContent === "AB" && getComputedStyle(d).flexWrap === "wrap") as HTMLElement;
    expect(getComputedStyle(row).width).toBe("100%");
    const cells = [...row.children].map((d) => getComputedStyle(d));
    expect(cells.map((x) => x.flexBasis)).toEqual(["48%", "48%"]);
  });
  it("an expanded root Column lays its sections out in one column (LAYOUT2)", async () => {
    win.width = 1440;
    const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    const components = [{ id: "root", component: "Column", children: ["h1", "p1", "h2", "p2"] }, { id: "h1", component: "Text", text: "## One" }, { id: "p1", component: "Card", child: "t1" }, { id: "t1", component: "Text", text: "x" }, { id: "h2", component: "Text", text: "## Two" }, { id: "p2", component: "Card", child: "t2" }, { id: "t2", component: "Text", text: "y" }];
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
    const r = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
    const rows = [...r.container.querySelectorAll("div")].filter((d) => getComputedStyle(d).flexDirection === "row" && getComputedStyle(d).flexWrap === "wrap");
    expect(rows.filter((d) => d.textContent?.includes("One") && d.textContent.includes("Two"))).toEqual([]);
  });
});

describe("empty List (T023)", () => {
  async function list(items: unknown[], extra: Record<string, unknown>) {
    const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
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
  it("is one compact line: no big circle, the section's own small icon only when its data names one", async () => {
    const e = await list([], { empty: "Nothing here" });
    expect(e.container.querySelectorAll("svg").length).toBe(0);
    expect([...e.container.querySelectorAll("div")].every((d) => parseInt(getComputedStyle(d).width || "0", 10) !== 72)).toBe(true);
    cleanup();
    const g = await list([], { empty: "Nothing here", emptyIcon: "cart-outline" });
    expect(g.container.textContent).toContain("Nothing here");
  });
});

import { ago } from "@utopia/core/asof";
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
    const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Text", text: "42", asOf: new Date(Date.now() - 5 * 60_000).toISOString(), estimated: true }], dataModel: {} } }]);
    const r = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
    expect(r.container.textContent).toContain("≈ 42");
    expect(r.container.textContent).toContain("⏱");
  });
});

import { Content, useWindowClass, useShellClass } from "@utopia/core/layout";
// shellFrames pulls expo-router (not loadable under vitest); NavSlot gives Content.Provider value = window - 232 when the rail shows, null otherwise.
describe("content width class (LAYOUT1)", () => {
  const probe = (content: number | null) => {
    const seen: Record<string, unknown> = {};
    const P = () => { seen.cls = useWindowClass(); seen.shell = useShellClass(); return null; };
    render(createElement(Content.Provider, { value: content }, createElement(P)));
    return seen;
  };
  it("844 with the sidebar: app medium, shell expanded", () => { win.width = 844; expect(probe(844 - 232)).toEqual({ cls: "medium", shell: "expanded" }); });
  it("1100 with the sidebar: expanded", () => { win.width = 1100; expect(probe(1100 - 232)).toMatchObject({ cls: "expanded" }); });
  it("700 without the sidebar: medium from the window", () => { win.width = 700; expect(probe(null)).toEqual({ cls: "medium", shell: "medium" }); });
});

describe("Column padding (ERRPAD1)", () => {
  it("a numeric padding is a space token, so a Column's text does not touch the screen edge", async () => {
    const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    const components = [{ id: "root", component: "Column", padding: 4, children: ["a"] }, { id: "a", component: "Text", text: "Hello" }];
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
    const r = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
    const col = [...r.container.querySelectorAll("div")].find((d) => d.textContent === "Hello" && getComputedStyle(d).paddingLeft !== "");
    expect(parseFloat(getComputedStyle(col as HTMLElement).paddingLeft)).toBeGreaterThan(0);
  });
});

describe("align on a container places its children, not the container (FIX1-align)", () => {
  it("sibling rows with align:center share one left edge: none is shrunk and centred in its Column", async () => {
    const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    const row = (id: string, text: string) => [{ id, component: "Row", align: "center", children: [`${id}t`] }, { id: `${id}t`, component: "Text", text }];
    const components = [{ id: "root", component: "Column", children: ["r1", "r2"] }, ...row("r1", "Renew library card"), ...row("r2", "Call the plumber")];
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
    const r = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
    const selfCentred = [...r.container.querySelectorAll("div")].filter((d) => getComputedStyle(d).alignSelf === "center"); // jsdom has no layout, so assert the style that shrinks and centres a row
    expect(selfCentred.map((d) => d.textContent)).toEqual([]);
  }, 90000); // the first mount imports the whole renderer
});

describe("weighted Row children may shrink (FIX2-layout)", () => {
  it("a child with weight in a Row gets min-width 0 so a stepper field cannot overflow into its neighbour", async () => {
    const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    const components = [{ id: "root", component: "Row", children: ["a", "b"] }, { id: "a", component: "Text", text: "EUR", weight: 1 }, { id: "b", component: "Text", text: "Worth", weight: 2 }];
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
    const r = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
    const weighted = [...r.container.querySelectorAll("div")].filter((d) => getComputedStyle(d).flexGrow === "2" || getComputedStyle(d).flexGrow === "1").filter((d) => ["EUR", "Worth"].includes(d.textContent ?? ""));
    expect(weighted.length).toBeGreaterThan(0);
    for (const d of weighted) expect(getComputedStyle(d).minWidth).toBe("0px");
    const row = [...r.container.querySelectorAll("div")].find((d) => d.textContent === "EURWorth" && getComputedStyle(d).flexDirection === "row");
    expect(getComputedStyle(row!).width).toBe("100%"); // a row of weighted children fills its parent, so a label beside a switch never collapses to one letter per line
    const field = [{ id: "root", component: "Row", children: ["m", "s"] }, { id: "m", component: "TextField", label: "Minutes", variant: "number", value: "5", weight: 1 }, { id: "s", component: "TextField", label: "Serves", variant: "number", value: "2", weight: 1 }];
    r.unmount();
    processor.process([{ version: "1.0", createSurface: { surfaceId: "t", catalogId: BASIC_CATALOG_ID, components: field, dataModel: {} } }]);
    const r2 = render(createElement(A2uiSurface, { processor, surfaceId: "t", catalogs: [basicRendererCatalog] }));
    const inputs = [...r2.container.querySelectorAll("input")];
    expect(inputs.length).toBe(2);
    for (const i of inputs) expect(getComputedStyle(i).minWidth).toBe("0px"); // a number field's input shrinks to its half of the row, so the stepper is not pushed off the screen (group 15)
  }, 90000);
});

describe("window resize", () => {
  it("a Button keeps its hooks in order when the window grows past 1024", async () => {
    win.width = 400;
    const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    const components = [{ id: "root", component: "Button", child: "t", action: { event: { name: "x" } } }, { id: "t", component: "Text", text: "Go" }];
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const tree = () => createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [{ ...basicRendererCatalog }] });
    const r = render(tree());
    win.width = 1440;
    r.rerender(tree());
    expect(error.mock.calls.filter((c) => /order of Hooks|more hooks|fewer hooks/.test(String(c[0])))).toEqual([]);
    error.mockRestore();
  });
});
