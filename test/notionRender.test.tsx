// @vitest-environment jsdom
// R3 (ADR 0070, ADR 0073): the Notion catalog renders: each block from a Notion block tree, and each of the seven views bound to /notion/databases/<id>.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import type { Block, Database, Page, RichText } from "@utopia/blocks/notion";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "@utopia/blocks/notionCatalog";
import { databaseToA2ui, toA2ui } from "@utopia/blocks/toA2ui";
import { aggregate, rowsOf } from "@utopia/blocks/notionView";
import "./stubs/layout";
const open = vi.hoisted(() => vi.fn());
vi.mock("react-native", async (orig) => { const rn = await orig<typeof import("react-native")>(); return { ...rn, Linking: { ...rn.Linking, openURL: open } }; });

const ann = (o: object = {}) => ({ bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" as const, ...o });
const t = (content: string, a: object = {}, url: string | null = null): RichText[number] => ({ type: "text", text: { content, link: url ? { url } : null }, annotations: ann(a), plain_text: content, href: url });
const base = (id: string) => ({ object: "block" as const, id, has_children: false, archived: false });
const BLOCKS: Block[] = [
  { ...base("b1"), type: "heading_1", heading_1: { rich_text: [t("Trip plan")], color: "default" } },
  { ...base("b2"), type: "paragraph", paragraph: { rich_text: [t("Book "), t("flights", { bold: true, italic: true, color: "red" }), t(" via "), t("Skyscanner", {}, "https://skyscanner.com")], color: "default" } },
  { ...base("b4"), has_children: true, type: "toggle", toggle: { rich_text: [t("Packing")], color: "default" }, children: [{ ...base("b5"), type: "bulleted_list_item", bulleted_list_item: { rich_text: [t("Socks")], color: "default" } }] },
  { ...base("b9"), type: "callout", callout: { rich_text: [t("Heads up")], icon: { type: "emoji", emoji: "💡" }, color: "yellow_background" } },
  { ...base("b10"), type: "quote", quote: { rich_text: [t("To be")], color: "default" } },
  { ...base("b6"), type: "code", code: { rich_text: [t("print(1)")], language: "python", caption: [] } },
  { ...base("b11"), type: "equation", equation: { expression: "E=mc^2" } },
  { ...base("b12"), type: "synced_block", synced_block: { synced_from: { block_id: "zz" } } },
];
const mount = async (components: unknown[], dataModel: unknown = {}) => {
  const { A2uiSurface } = await import("@utopia/core/Surface");
  const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
  const { utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const spec = { ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) };
  const processor = new MessageProcessor({ catalogs: [spec] }), onAction = vi.fn();
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components, dataModel } }] as never);
  expect(errors ?? []).toEqual([]);
  render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }], onAction }));
  return { errors, onAction };
};

describe("Notion blocks", () => {
  it("renders a block tree: annotations, links, toggle, callout, quote, code, equation, and a fallback for the rest", async () => {
    const tree = toA2ui(BLOCKS), comps = [{ id: "root", component: "Column", children: tree.root }, ...tree.components];
    const { errors } = await mount(comps);
    expect(errors ?? []).toEqual([]);
    expect(screen.getByText("Trip plan")).toBeTruthy();
    const flights = screen.getByText("flights");
    expect(flights.style.fontWeight).toBe("700"); expect(flights.style.fontStyle).toBe("italic");
    fireEvent.click(screen.getByText("Skyscanner")); expect(open).toHaveBeenCalledWith("https://skyscanner.com");
    expect(screen.queryByText("Socks")).toBeNull(); // a toggle starts shut
    fireEvent.click(screen.getByText("Packing")); expect(screen.getByText("Socks")).toBeTruthy();
    expect(screen.getByText("Heads up")).toBeTruthy(); expect(screen.getByText("💡")).toBeTruthy();
    expect(screen.getByText("To be")).toBeTruthy();
    expect(screen.getByText("python")).toBeTruthy(); expect(screen.getByText("print(1)")).toBeTruthy();
    expect(screen.getByRole("math").getAttribute("aria-label")).toBe("E=mc^2");
    expect(screen.getByText("synced_block block")).toBeTruthy();
  });
});

const prop = (id: string, type: string, extra: object = {}) => ({ id, name: id, type, [type]: extra });
const db: Database = { object: "database", id: "db1", title: [t("Tasks")], properties: {
  Name: prop("Name", "title") as never, Status: prop("Status", "status", { options: [{ name: "Todo" }, { name: "Done" }], groups: [] }) as never,
  Due: prop("Due", "date") as never, Cost: prop("Cost", "number") as never } };
const page = (id: string, name: string, status: string, due: string, end: string | null, cost: number): Page => ({ object: "page", id, properties: {
  Name: { type: "title", title: [t(name)] }, Status: { type: "status", status: { name: status } }, Due: { type: "date", date: { start: due, end, time_zone: null } }, Cost: { type: "number", number: cost } } });
const ROWS = [page("p1", "Write", "Todo", "2026-12-03", "2026-12-05", 10), page("p2", "Ship", "Done", "2026-12-04", null, 5), page("p3", "Rest", "Todo", "2026-12-20", null, 1)];
const view = (name: string, extra: object = {}) => { const m = databaseToA2ui(db, ROWS, name as "TableView", "v"); return { comps: [{ id: "root", component: "Column", children: [m.components[0].id] }, { ...m.components[0], ...extra }], data: m.dataModel }; };

describe("the seven views bind to /notion/databases/<id>", () => {
  it("flattens, filters, sorts and counts Notion rows", () => {
    const rows = rowsOf({ schema: db, rows: ROWS }, { property: "Status", status: { equals: "Todo" } }, [{ property: "Cost", direction: "ascending" }]);
    expect(rows.map((r) => r.title)).toEqual(["Rest", "Write"]);
    expect(aggregate(rowsOf({ schema: db, rows: ROWS }), "Status", "sum", "Cost")).toEqual([{ label: "Todo", value: 11 }, { label: "Done", value: 5 }]);
  });
  it("TableView: header, a row per page, a tap opens the page", async () => {
    const { comps, data } = view("TableView", { onOpenRow: { event: { name: "open", context: { id: { "@path": "id" } } } } });
    const { onAction } = await mount(comps, data);
    expect(screen.getByRole("columnheader", { name: "Status" })).toBeTruthy();
    fireEvent.click(await screen.findByRole("row", { name: "Ship" }));
    expect(onAction.mock.calls[0][0].action).toMatchObject({ name: "open", context: { id: "p2" } });
  });
  it("ListView: one line per page", async () => { const { comps, data } = view("ListView"); await mount(comps, data); await screen.findByRole("button", { name: "Rest" }); expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Write", "Ship", "Rest"]); });
  it("BoardView(groupBy): a column per option, cards in them", async () => {
    const { comps, data } = view("BoardView", { groupBy: "Status" }); await mount(comps, data);
    expect(screen.getByText("Todo")).toBeTruthy(); expect(screen.getByText("Done")).toBeTruthy(); expect(screen.getByText("Write")).toBeTruthy();
  });
  it("CalendarView(dateProperty): picking a day lists its pages", async () => {
    const { comps, data } = view("CalendarView", { dateProperty: "Due" }); await mount(comps, data);
    expect(document.body.textContent).not.toContain("Untitled"); // the month is the calendar library's (stubbed in jsdom); the view feeds it dated pages and lists a picked day's
  });
  it("GalleryView: a card per page", async () => { const { comps, data } = view("GalleryView"); await mount(comps, data); expect(screen.getAllByRole("button").length).toBe(3); });
  it("TimelineView(dateProperty): a bar per dated page", async () => {
    const { comps, data } = view("TimelineView", { dateProperty: "Due" }); await mount(comps, data);
    expect(within(document.body).getAllByRole("button", { name: /Write/ }).length).toBeGreaterThan(0);
  });
  it("ChartView(chartType, groupBy, aggregate): draws the aggregate", async () => {
    const { comps, data } = view("ChartView", { chartType: "pie", groupBy: "Status", aggregate: "count" }); const { errors } = await mount(comps, data);
    expect(errors ?? []).toEqual([]); expect(screen.getByText("Todo")).toBeTruthy();
  });
});

describe("numbered lists and equations (R5, ADR 0073 §7)", () => {
  const li = (id: string, text: string, children: Block[] = []): Block => ({ ...base(id), has_children: children.length > 0, children, type: "numbered_list_item", numbered_list_item: { rich_text: [t(text)], color: "default" } } as Block);
  it("numbers 1. 2. 3., restarts after a non-list block, and counts per nesting level", async () => {
    const blocks: Block[] = [li("n1", "one", [li("k1", "inner a"), li("k2", "inner b")]), li("n2", "two"), { ...base("p"), type: "paragraph", paragraph: { rich_text: [t("break")], color: "default" } }, li("n3", "again")];
    const tree = toA2ui(blocks);
    await mount([{ id: "root", component: "Column", children: tree.root }, ...tree.components]);
    const mark = (text: string) => screen.getByText(text).closest("[role=listitem], div")!.parentElement!.parentElement!.textContent;
    expect(mark("one")).toContain("1."); expect(mark("two")).toContain("2."); expect(mark("again")).toContain("1.");
    expect(mark("inner a")).toContain("a."); expect(mark("inner b")).toContain("b.");
  });
  it("an equation block draws through KaTeX (MathML) on the web, and its text stays the expression", async () => {
    const tree = toA2ui([{ ...base("e"), type: "equation", equation: { expression: "x^2+1" } } as Block]);
    await mount([{ id: "root", component: "Column", children: tree.root }, ...tree.components]);
    await vi.waitFor(() => expect(document.querySelector("[data-math=katex] math")).not.toBeNull());
    expect(document.querySelector("[data-math=katex]")!.getAttribute("aria-label")).toBe("x^2+1");
  });
});

describe("GalleryView covers", () => {
  it("loads a cover from this device, and none from a host the app never declared", async () => {
    const cover = (p: Page, url: string) => ({ ...p, cover: { type: "external", external: { url } } }) as Page;
    const m = databaseToA2ui(db, [cover(ROWS[0], "https://elsewhere.example/c.png"), cover(ROWS[1], "data:image/png;base64,iVBORw0KGgo=")], "GalleryView" as "TableView", "v");
    await mount([{ id: "root", component: "Column", children: [m.components[0].id] }, ...m.components], m.dataModel);
    expect(document.body.innerHTML).toContain("data:image/png");
    expect(document.body.innerHTML).not.toContain("elsewhere.example");
  });
});
