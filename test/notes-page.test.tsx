// @vitest-environment jsdom
// N2 (ADR 0073 §8): Notes is a Notion page: an old note (Markdown text, photo, checklist rows) turns into blocks when opened, the title and properties edit in place, typing writes the blocks and the
// Markdown mirror, and the page tree nests sub-pages under their parent.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { MessageProcessor } from "../src/a2ui";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "../packages/blocks/notionCatalog";
import "./stubs/layout";
afterEach(cleanup);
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
  return { data: () => processor.getSurface("s")!.data as Record<string, any> };
};
const rows = () => [
  { id: "a", icon: "🚀", title: "Launch plan", body: "## Goals\n- ship\n\nSee [[Team sync]]", tags: ["Work"], folder: "Work", color: "", pinned: true, photo: "", parent: "" },
  { id: "b", icon: "", title: "Team sync", body: "- [ ] invite", tags: [], folder: "", color: "", pinned: false, photo: "", parent: "a" },
  { id: "c", icon: "", title: "Gone", body: "", tags: [], pinned: false, trashed: true, parent: "" },
];
const page = (id: string) => mount([{ id: "root", component: "DocPage", list: "/pages", note: { "@path": "/ui/open" } }], { pages: rows(), checks: [{ id: "k1", page: "b", text: "milk", done: true }], tagset: [], ui: { open: id } });

describe("Notes page", () => {
  it("opening an old note turns its text, checklist and links into blocks, once", async () => {
    const m = await page("b");
    const row = m.data().pages[1];
    expect(row.children.map((b: { type: string }) => b.type)).toEqual(["to_do", "to_do"]);
    expect(m.data().checks).toEqual([]); // its checklist rows are blocks now
    expect(row.body).toBe("- [ ] invite"); // the Markdown mirror
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Team sync");
  });
  it("[[links]] to other notes become mentions", async () => {
    const m = await page("a");
    const kinds = m.data().pages[0].children.flatMap((b: any) => (b[b.type].rich_text ?? []).map((r: { type: string }) => r.type));
    expect(kinds).toContain("mention");
  });
  it("the title and properties edit in place; empty properties are collapsed", async () => {
    const m = await page("b");
    expect(screen.queryByLabelText("Add tag")).toBeNull(); // no tags: the row is not shown, only "Add a property"
    await act(async () => { fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Weekly sync" } }); });
    expect(m.data().pages[1].title).toBe("Weekly sync");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Add a property" })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Add a property: Tags/ })); });
    const tag = screen.getByLabelText("Add tag");
    await act(async () => { fireEvent.change(tag, { target: { value: "Team" } }); });
    await act(async () => { fireEvent.keyDown(tag, { key: "Enter" }); (tag as HTMLInputElement).blur(); });
    // (Enter on a TextInput is an onSubmitEditing: react-native-web turns keyDown Enter into it)
    expect(m.data().pages[1].tags).toEqual(["Team"]);
    expect(m.data().tagset.map((t: { name: string }) => t.name)).toEqual(["Team"]);
  });
  it("a database in the page is a database page: view tabs, add a row, saved in the note", async () => {
    const db = { type: "child_database", id: "d1", object: "block", has_children: false, child_database: { title: "DB", database: { schema: { properties: { Name: { id: "t", name: "Name", type: "title", title: {} } } }, rows: [] }, views: [{ id: "v1", name: "Table", type: "table" }, { id: "v2", name: "Board", type: "board", groupBy: "Name" }] } };
    const m = await mount([{ id: "root", component: "DocPage", list: "/pages", note: { "@path": "/ui/open" } }], { pages: [{ id: "z", title: "Z", children: [db], tags: [], parent: "" }], ui: { open: "z" }, checks: [] });
    expect(screen.getByRole("tab", { name: "Table" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Board" })).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /New|Add a row|Add row/ })); });
    expect(m.data().pages[0].children[0].child_database.database.rows).toHaveLength(1);
  });
  it("the page tree nests sub-pages, lists favourites, hides the Trash", async () => {
    await mount([{ id: "root", component: "Tree", list: "/pages", selected: { "@path": "/ui/open" }, onOpen: { event: { name: "open" } } }], { pages: rows(), ui: { open: "b" } });
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toContain("Launch plan");
    expect(names).toContain("Team sync");
    expect(names).not.toContain("Gone");
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.getAttribute("aria-level"))).toEqual(["1", "1", "2"]); // Favourites: Launch plan; Pages: Launch plan > Team sync
  });
});
