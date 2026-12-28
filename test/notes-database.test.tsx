// @vitest-environment jsdom
// A database put into a note (packages/kit/components/doc/docPage.tsx): from the editor's `/` menu and from the button under the text, what undo and Remove do, and what the rest of Notes makes of it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, forwardRef, useImperativeHandle } from "react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import type { Block } from "@utopia/blocks/notion";
import { fromSlash, make } from "@utopia/blocks/editor";
import { blocksToMd } from "@utopia/blocks/noteMd";
import { linked, widgetRows } from "@utopia/blocks/notionLink";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "@utopia/blocks/notionCatalog";
import "./stubs/layout";

type Page = { say: (m: object) => void; told: { t: string; blocks?: Block[]; more?: { title: string }[] }[] };
const pages: Page[] = [];
vi.doMock("react-native-webview", () => {
  const WebView = forwardRef(function Editor({ onMessage }: { onMessage: (e: object) => void }, ref) {
    const me = pageOf(ref);
    me.say = (m) => onMessage({ nativeEvent: { data: JSON.stringify({ v: 1, ...m }) } });
    useImperativeHandle(ref, () => ({ injectJavaScript: (js: string) => void me.told.push(JSON.parse(/\{data:(.*)\}\)\);true$/.exec(js)![1]!)) }));
    return null;
  });
  return { WebView, default: WebView };
});
const byRef = new Map<unknown, Page>();
const pageOf = (ref: unknown) => { let p = byRef.get(ref); if (!p) { byRef.set(ref, (p = { say: () => undefined, told: [] })); pages.push(p); } return p; };
afterEach(() => { cleanup(); pages.length = 0; byRef.clear(); });

const wait = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const open = async (children: Block[], more: object = {}) => {
  const { A2uiSurface } = await import("@utopia/core/Surface"), { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog"), { utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const p = new MessageProcessor({ catalogs: [{ ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) }] });
  p.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components: [{ id: "root", component: "DocPage", list: "/pages", note: "z" }], dataModel: { pages: [{ id: "z", title: "Z", children, tags: [], parent: "", ...more }], checks: [] } } }] as never);
  render(createElement(A2uiSurface, { processor: p, surfaceId: "s", catalogs: [{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }] })); await wait(200);
  act(() => pages.forEach((e) => e.say({ t: "ready" })));
  return () => (p.getSurface("s")!.data as { pages: { children: Block[]; body: string }[] }).pages[0];
};
const click = async (name: string | RegExp) => { act(() => void fireEvent.click(screen.getByRole("button", { name }))); await wait(); };
const above = make("paragraph", "above"), below = make("paragraph", "below"), db = () => fromSlash("database", (s) => s);
const kinds = (b: Block[]) => b.map((x) => x.type);

const full = () => { const b = db() as unknown as { id: string; child_database: { widget?: object; database: { rows: unknown[] } } }; b.child_database.widget = { pending: true }; b.child_database.database.rows = [{ object: "page", id: "r1", properties: { Name: { id: "title", type: "title", title: [{ type: "text", text: { content: "Pay | rent" }, plain_text: "Pay | rent" }] }, Status: { id: "status", type: "select", select: { name: "Todo" } }, Date: { id: "date", type: "date", date: { start: "2026-12-23" } } } }]; return b as unknown as Block; };

describe("a database in a note", () => {
  it("a property renamed: the note's view and its reminders use the new name", async () => {
    const d = db() as unknown as { child_database: { views: object[]; reminders?: object[]; database: { schema: { properties: Record<string, object> } } } };
    d.child_database.database.schema.properties.Due = { id: "due", name: "Due", type: "date", date: {} };
    d.child_database.reminders = [{ property: "Due" }]; Object.assign(d.child_database.views[0], { sorts: [{ property: "Due", direction: "ascending" }] });
    const note = await open([d as unknown as Block]);
    await click("Properties");
    const box = screen.getAllByLabelText("Property name").find((e) => (e as HTMLInputElement).value === "Due")!;
    act(() => void fireEvent.change(box, { target: { value: "Deadline" } })); act(() => void fireEvent.blur(box)); await wait();
    const now = (note().children[0] as unknown as typeof d).child_database;
    expect(Object.keys(now.database.schema.properties)).toContain("Deadline");
    expect([now.reminders, now.views[0]]).toEqual([[{ property: "Deadline" }], expect.objectContaining({ sorts: [{ property: "Deadline", direction: "ascending" }] })]);
    expect("buttons" in now).toBe(false);
  });
  it("from the / menu: it stands between two editors, each with its own text, and neither is told to show the whole", async () => {
    const note = await open([above, below]);
    expect(pages[0].told.find((m) => m.t === "init")?.more?.map((m) => m.title)).toEqual(["Callout", "Database", "Drawing"]);
    const d = db(); act(() => pages[0].say({ t: "split", blocks: [above, d, below] })); await wait();
    expect(note().children.map((b) => b.id)).toEqual([above.id, d.id, below.id]);
    expect(["Table", "Board", "List"].every((name) => screen.getByRole("tab", { name }))).toBe(true);
    expect(pages).toHaveLength(2);
    act(() => pages[1].say({ t: "ready" }));
    expect(pages[1].told.find((m) => m.t === "init")?.blocks?.map((b) => b.id)).toEqual([below.id]);
    expect(pages[0].told.some((m) => m.t === "set")).toBe(false); // the page has already cut itself
    for (const name of ["Board", "List", "Table"]) { act(() => void fireEvent.click(screen.getByRole("tab", { name }))); await wait(); expect(screen.getByRole("tab", { name }).getAttribute("aria-selected")).toBe("true"); }
  });
  it("undo takes it away and gives the text back; one that holds rows stays", async () => {
    const note = await open([above, below]), d = db();
    act(() => pages[0].say({ t: "split", blocks: [above, d, below] })); await wait();
    act(() => pages[0].say({ t: "undo" })); await wait();
    expect(note().children.map((b) => b.id)).toEqual([above.id, below.id]);
    expect(pages[0].told.findLast((m) => m.t === "set")?.blocks?.map((b) => b.id)).toEqual([above.id, below.id]);
    act(() => pages[0].say({ t: "split", blocks: [above, d, below] })); await wait();
    await click(/^New$/);
    act(() => pages[0].say({ t: "undo" })); await wait();
    expect(kinds(note().children)).toEqual(["paragraph", "child_database", "paragraph"]);
  });
  it("from the button under the text: at the end, with a line under it; Remove asks once when it holds rows", async () => {
    const note = await open([above]);
    await click("Add a database");
    expect(kinds(note().children)).toEqual(["paragraph", "child_database", "paragraph"]);
    await click(/^New$/); await click("Remove database");
    expect(kinds(note().children)).toContain("child_database");
    await click("Remove it with its rows?");
    expect(kinds(note().children)).toEqual(["paragraph", "paragraph"]);
  });
  it("a database inside another block opens over the note, and what is added there stays in that block", async () => {
    const d = db(), note = await open([above, { ...make("toggle", "More"), children: [below, d], has_children: true } as Block]);
    expect(screen.queryByRole("tab", { name: "Board" })).toBeNull();
    act(() => pages[0].say({ t: "open", id: d.id })); await wait();
    expect(screen.getByRole("tab", { name: "Board" })).toBeTruthy();
    await click(/^New$/);
    const inner = note().children[1].children![1] as unknown as { id: string; child_database: { database: { rows: unknown[] } } };
    expect([inner.id, inner.child_database.database.rows.length]).toEqual([d.id, 1]);
    const close = screen.getAllByRole("button", { name: "Close" }); act(() => void fireEvent.click(close[0])); await wait();
    expect(screen.queryByRole("tab", { name: "Board" })).toBeNull();
  });
  it("rows once written into a note that had no such database are shown there as one, and its own text is still there", async () => {
    const d = full() as unknown as { child_database: { database: object } }, lost = { child_database: { database: d.child_database.database } };
    const bare = await open([null, lost] as never, { body: "- [ ] milk" }); await wait();
    expect(kinds(bare().children)).toEqual(["to_do", "child_database"]);
    expect(JSON.stringify(bare().children[1])).toContain("Pay | rent");
    cleanup();
    const had = await open([{ ...above, ...lost }, below] as never); await wait();
    expect(had().children).toMatchObject([above, { type: "child_database", id: `${above.id}-db`, child_database: { database: d.child_database.database } }, below]);
    expect(had().children[0]).toEqual(above);
  });
  it("emptying the text around it leaves lines to write on", async () => {
    const note = await open([db(), below]);
    act(() => pages[1].say({ t: "change", blocks: [] })); await wait(700);
    expect(kinds(note().children)).toEqual(["child_database", "paragraph"]);
  });
});

describe("the rest of Notes", () => {
  it("exports it as a Markdown table", () => {
    expect(blocksToMd([above, full(), below])).toBe("above\n\n**Database**\n\n| Name | Status | Date |\n|---|---|---|\n| Pay \\| rent | Todo | 2026-12-23 |\n\nbelow");
  });
  it("a copy of the note holds its own; a deleted note takes it along and brings it back", async () => {
    const { AppRuntime } = await import("@utopia/runtime/runtime"), { compile } = await import("../scripts/lib/catalog"), d = full();
    const rt = new AppRuntime(compile(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))), undefined, { toast: () => undefined, native: async () => undefined });
    const act = (name: string, context = {}) => rt.onAction({ action: { name, surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context } } as never);
    const all = () => (rt.data as { pages: { id: string; title: string; trashed?: boolean; children?: Block[] }[] }).pages, rows = (i: { children?: Block[] } | undefined) => (i?.children?.[1] as unknown as { child_database: { database: { rows: unknown[] } } }).child_database.database.rows;
    await rt.run([{ add: "/pages", item: { id: "n1", title: "Rent", children: [above, d, below], trashed: false, archived: false } }, { set: "/ui/open", to: "n1" }] as never, {});
    await act("duplicate");
    const copy = all().find((x) => x.title === "Rent (copy)")!; expect(rows(copy)).toHaveLength(1);
    await rt.run([{ patch: "/pages", id: copy.id, with: { children: [above, db(), below] } }] as never, {});
    expect(rows(all().find((x) => x.id === "n1"))).toHaveLength(1);
    await rt.run([{ set: "/ui/open", to: "n1" }] as never, {}); await act("trash");
    expect(all().find((x) => x.id === "n1")?.trashed).toBe(true);
    await act("restore", { id: "n1" });
    const back = all().find((x) => x.id === "n1"); expect([back?.trashed, rows(back).length]).toEqual([false, 1]);
  });
  it("a locked or deleted note's rows show on neither My day nor the Home widget", () => {
    const now = new Date("2026-12-23T12:00:00").getTime(), rows = (more: object) => { const n = [{ id: "z", title: "Z", children: [full()], ...more }]; return [linked(n, { id: "x", name: "", when: "today", sources: "*" } as never, now).length, widgetRows(n, now).length]; };
    expect(rows({})).toEqual([1, 1]);
    expect(rows({ locked: true })).toEqual([0, 0]);
    expect(rows({ trashed: true })).toEqual([0, 0]);
  });
});
