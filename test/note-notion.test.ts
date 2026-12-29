// @no-shell
// N2 (ADR 0073 §8): a Notion export lands as pages inside Notes and goes back out as Notion pages and databases.
import { describe, expect, it } from "vitest";
import { make } from "@utopia/blocks/editor";
import { notesToNotion, notionToNotes } from "@utopia/blocks/noteNotion";
import type { NotionExport } from "@utopia/blocks/convert";
import type { Database, Page } from "@utopia/blocks/notion";

const rt = (s: string) => [{ type: "text", text: { content: s, link: null }, plain_text: s, href: null }] as never;
const page: Page = { object: "page", id: "pg1", icon: { type: "emoji", emoji: "📘" }, properties: { Name: { id: "title", type: "title", title: rt("Reading list") } }, children: [make("heading_1", "Books"), make("to_do", "Dune")] };
const database: Database = { object: "database", id: "db1", title: rt("Tasks"), properties: { Name: { id: "title", name: "Name", type: "title", title: {} }, Status: { id: "s", name: "Status", type: "select", select: { options: [{ name: "Todo" }, { name: "Done" }] } } } };
const row: Page = { object: "page", id: "r1", properties: { Name: { id: "title", type: "title", title: rt("Pay rent") }, Status: { id: "s", type: "select", select: { name: "Todo" } } } };
const x: NotionExport = { pages: [page], databases: [{ database, rows: [row], views: [{ name: "Table", type: "TableView" }, { name: "Board", type: "BoardView", props: { groupBy: "Status" } }] }] };

describe("Notion in Notes", () => {
  it("a page becomes a note with its blocks, a database a note holding a database block", () => {
    const notes = notionToNotes(x);
    expect(notes[0].updated).toMatch(/Z$/);
    expect(notes.map((n) => [n.title, n.icon])).toEqual([["Reading list", "📘"], ["Tasks", "🗄️"]]);
    expect(notes[0].children).toEqual(page.children);
    expect(notes[0].body).toBe("# Books\n- [ ] Dune");
    const b = notes[1].children![0] as unknown as { type: string; child_database: { views: { type: string; groupBy?: string }[]; database: { rows: unknown[] } } };
    expect(b.type).toBe("child_database");
    expect(b.child_database.views.map((v) => v.type)).toEqual(["table", "board"]);
    expect(b.child_database.views[1].groupBy).toBe("Status");
    expect(b.child_database.database.rows).toHaveLength(1);
  });
  it("what lands in Notes goes back out as the same pages and databases", () => {
    const back = notesToNotion(notionToNotes(x));
    expect(back.pages.map((p) => [p.id, p.children])).toEqual([["pg1", page.children], ["db1", []]]);
    expect(back.databases).toHaveLength(1);
    expect(back.databases[0].rows).toEqual([row]);
    expect(back.databases[0].views!.map((v) => v.type)).toEqual(["TableView", "BoardView"]);
  });
  it("an id Notes already has is not reused, and the Trash stays out of an export", () => {
    expect(notionToNotes(x, new Set(["pg1"]))[0].id).not.toBe("pg1");
    expect(notesToNotion([{ ...notionToNotes(x)[0], trashed: true }]).pages).toEqual([]);
  });
  it("a note's checklist goes out below its text; another note's doesn't", () => {
    const [note] = notionToNotes(x), out = notesToNotion([note!], [{ page: note!.id, text: "Milk", done: true }, { page: "other", text: "Not here" }]);
    expect(out.pages[0]!.children!.slice(page.children!.length)).toMatchObject([{ type: "to_do", to_do: { checked: true, rich_text: [{ plain_text: "Milk" }] } }]);
  });
  it("a locked note stays out of an export", () => {
    expect(notesToNotion(notionToNotes(x).map((n) => ({ ...n, locked: true })))).toEqual({ pages: [], databases: [] });
  });
});
it("a page keeps the day it was made and last changed", () => {
  const page = { object: "page", id: "p", created_time: "2020-01-01T00:00:00.000Z", last_edited_time: "2021-01-01T00:00:00.000Z", properties: {} } as unknown as Page;
  expect(notionToNotes({ databases: [], pages: [page] })[0]).toMatchObject({ created: page.created_time, updated: page.last_edited_time });
});
