// @vitest-environment jsdom
// R5 (ADR 0073 §7, ADR 0070): the Workspace editor and database page, driven the way a person does: type, `/`, shortcuts, Enter/Backspace/Tab, drag, undo, peek, view tabs, long pages.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { MessageProcessor } from "../src/a2ui";
import * as E from "../packages/blocks/editor";
import * as D from "../packages/blocks/notionEdit";
import type { Block, Page } from "../packages/blocks/notion";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "../packages/blocks/notionCatalog";
import "./stubs/layout";
afterEach(cleanup);
// jsdom has no Element.scrollTo (what a ScrollView calls): put the offset on scrollTop and say it scrolled.
Element.prototype.scrollTo = function (this: Element, o?: ScrollToOptions | number) { if (o && typeof o === "object") { this.scrollTop = o.top ?? this.scrollTop; this.dispatchEvent(new Event("scroll")); } } as never;

const mount = async (components: unknown[], dataModel: unknown) => {
  const { A2uiSurface } = await import("../src/renderer/Surface");
  const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
  const { utopiaCatalogSpec } = await import("../packages/runtime/package");
  const spec = { ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) };
  const processor = new MessageProcessor({ catalogs: [spec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components, dataModel } }] as never);
  expect(errors ?? []).toEqual([]);
  await act(async () => { render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }] })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  const data = () => processor.getSurface("s")!.data as Record<string, any>;
  return { data, blocks: () => data().page.children as Block[] };
};
const p = (id: string, text: string, type = "paragraph"): Block => ({ ...E.make(type, text), id });

describe("database page", () => {
  const props = { Name: { id: "t", name: "Name", type: "title", title: {} }, Status: { ...D.newProperty("Status", "select"), select: { options: [{ name: "Todo" }, { name: "Done" }] } }, N: D.newProperty("N", "number") } as any;
  const rows = (n: number): Page[] => Array.from({ length: n }, (_, i) => { let r = D.newRow({ properties: props }, `row ${i}`); r = D.setCell(r, props.Status, i % 2 ? "Done" : "Todo"); return r; });
  const db = (n: number) => mount([{ id: "root", component: "DatabasePage", database: { path: "/notion/databases/x" }, views: { "@path": "/views" } }], { views: [{ id: "v1", name: "Table", type: "table" }, { id: "v2", name: "List", type: "list" }, { id: "v3", name: "Board", type: "board", groupBy: "Status" }], notion: { databases: { x: { schema: { properties: props }, rows: rows(n) } } } });
  const rowsNow = (m: { data: () => any }) => m.data().notion.databases.x.rows as Page[];
  it("clicking a row opens a side peek where its title and properties edit", async () => {
    const m = await db(5);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Table", "List", "Board"]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "row 2" })); });
    const peek = screen.getByRole("dialog", { name: "Page" });
    const title = within(peek).getByLabelText("Title") as HTMLInputElement;
    expect(title.value).toBe("row 2");
    await act(async () => { fireEvent.change(title, { target: { value: "renamed" } }); });
    expect(D.rowTitle({ properties: props }, rowsNow(m)[2])).toBe("renamed");
    await act(async () => { fireEvent.click(within(peek).getByLabelText(/^Status:/)); });
    await act(async () => { fireEvent.click(screen.getByRole("option", { name: "Done" })); });
    expect(rowsNow(m)[2].properties.Status).toMatchObject({ select: { name: "Done" } });
    await act(async () => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(screen.queryByRole("dialog", { name: "Page" })).toBeNull();
  });
  it("an inline cell edits, a property adds, a filter narrows, a view adds", async () => {
    const m = await db(6);
    await act(async () => { fireEvent.click(screen.getAllByLabelText(/^N: /)[0]); });
    await act(async () => { fireEvent.change(document.querySelector("[aria-label=N]:is(input,textarea)")!, { target: { value: "7" } }); fireEvent.blur(document.querySelector("[aria-label=N]:is(input,textarea)")!, { target: { value: "7" } }); });
    expect(rowsNow(m)[0].properties.N).toMatchObject({ number: 7 });
    await act(async () => { fireEvent.click(screen.getByLabelText("Properties")); });
    await act(async () => { fireEvent.click(screen.getByLabelText("Add checkbox property")); });
    expect(Object.keys(m.data().notion.databases.x.schema.properties)).toContain("Property");
    await act(async () => { fireEvent.click(screen.getByLabelText("Filter")); });
    await act(async () => { fireEvent.click(screen.getByLabelText("Filter by Status")); });
    await act(async () => { fireEvent.change(screen.getByLabelText("Value"), { target: { value: "Done" } }); });
    expect(screen.queryAllByLabelText("row 0").length).toBe(0); expect(screen.queryAllByLabelText("row 1").length).toBeGreaterThan(0);
    await act(async () => { fireEvent.click(screen.getByLabelText("Add a view")); });
    await act(async () => { fireEvent.click(screen.getByLabelText("Gallery")); });
    expect(m.data().views.map((v: D.View) => v.type)).toEqual(["table", "list", "board", "gallery"]);
  });
  it("switching view tabs keeps the scroll position", async () => {
    await db(2000);
    const scroller = () => [...document.querySelectorAll("div")].filter((d) => ["auto", "scroll"].includes(getComputedStyle(d).overflowY) && d.querySelector("[role=listitem]")).at(-1)!;
    expect(screen.queryAllByLabelText("row 0").length).toBeGreaterThan(0);
    await act(async () => { const s = scroller(); s.scrollTop = 40 * 1000; fireEvent.scroll(s); });
    await waitFor(() => expect(screen.queryAllByLabelText("row 0").length).toBe(0), { timeout: 5000 }); // the window follows the scroll event: wait for it, not a fixed 50 ms
    await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "List" })); await new Promise((r) => setTimeout(r, 100)); });
    expect(screen.queryAllByLabelText("row 0").length).toBe(0); // the List tab starts where the Table was
    expect(screen.queryAllByLabelText("row 1000").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("listitem").length).toBeLessThan(1000);
    await act(async () => { fireEvent.click(screen.getByRole("tab", { name: "Board" })); });
    expect(screen.queryAllByRole("tab").length).toBe(3);
  });
});
