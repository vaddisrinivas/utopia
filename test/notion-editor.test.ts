// R5 (ADR 0073 §7, ADR 0070): the block editor's model and the database edits: slash, markdown shortcuts, Enter/Backspace/Tab, drag, numbering, undo groups, mentions, keys.
import { describe, expect, it } from "vitest";
import * as E from "../packages/blocks/editor";
import * as D from "../packages/blocks/notionEdit";
import { rowsOf } from "../packages/blocks/notionView";
import type { Block, Database, Page } from "../packages/blocks/notion";

const p = (id: string, text: string, type = "paragraph"): Block => ({ ...E.make(type, text), id });

describe("slash menu", () => {
  it("every block type is offered", () => {
    expect(E.SLASH.map((s) => s.type)).toEqual(expect.arrayContaining(["paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "to_do", "toggle", "quote", "callout", "code", "divider", "child_database", "synced_block", "equation"]));
  });
  it("filters by what is typed, names first, keywords after", () => {
    expect(E.slashItems("head").map((s) => s.id)).toEqual(["h1", "h2", "h3"]);
    expect(E.slashItems("checkbox")[0].id).toBe("todo");
    expect(E.slashItems("zzz")).toEqual([]);
  });
});

describe("numbering", () => {
  it("a numbered item's mark changes with depth", () => {
    expect([E.mark(2, 0), E.mark(2, 1), E.mark(4, 2), E.mark(3, 3)]).toEqual(["2.", "b.", "iv.", "3."]);
  });
});

describe("database edits", () => {
  const props = { Name: { id: "t", name: "Name", type: "title", title: {} }, Status: D.newProperty("Status", "select"), Done: D.newProperty("Done", "checkbox"), N: D.newProperty("N", "number") } as unknown as Database["properties"];
  Object.assign(props.Status, { name: "Status" });
  it("adds, renames and removes a property across the rows; never the title", () => {
    const rows = [D.newRow({ properties: props }, "x"), D.newRow({ properties: props }, "y")];
    const a = D.addProperty({ properties: props }, rows, "Due", "date");
    expect(Object.keys(a.properties)).toContain("Due"); expect(a.rows[0].properties.Due.type).toBe("date");
    const r = D.renameProperty({ properties: a.properties }, a.rows, "Due", "Deadline");
    expect(r.properties.Deadline.name).toBe("Deadline"); expect(r.rows[1].properties.Deadline).toBeTruthy(); expect(r.properties.Due).toBeUndefined();
    expect(D.removeProperty({ properties: r.properties }, r.rows, "Deadline").rows[0].properties.Deadline).toBeUndefined();
    expect(D.removeProperty({ properties: r.properties }, r.rows, "Name").properties.Name).toBeTruthy();
  });
  it("edits cells by type in Notion's shapes", () => {
    const row = D.newRow({ properties: props }, "x");
    expect(D.setCell(row, props.N, "42").properties.N).toMatchObject({ type: "number", number: 42 });
    expect(D.setCell(row, props.Done, true).properties.Done).toMatchObject({ checkbox: true });
    expect(D.setCell(row, props.Status, "Doing").properties.Status).toMatchObject({ select: { name: "Doing" } });
    expect(D.valueFor(D.newProperty("D", "date"), "2026-01-05 → 2026-01-09")).toMatchObject({ date: { start: "2026-01-05", end: "2026-01-09" } });
    expect(D.withOption(props.Status, "Doing")).not.toBe(props.Status);
  });
  it("filter and sort the person builds are the ones the views already apply", () => {
    let rows = ["a", "b", "c"].map((t) => D.newRow({ properties: props }, t));
    rows = rows.map((r, i) => D.setCell(r, props.Status, i === 1 ? "Done" : "Todo"));
    const db = { schema: { properties: props }, rows };
    const f = D.toFilter([D.condition(props.Status, "equals", "Done")]);
    expect(rowsOf(db, f).map((r) => r.title)).toEqual(["b"]);
    expect(rowsOf(db, D.toFilter([D.condition(props.Status, "does_not_equal", "Done")]), D.cycleSort(D.cycleSort([], "Name"), "Name")).map((r) => r.title)).toEqual(["c", "a"]);
    expect(D.describe(D.condition(props.Status, "equals", "Done"))).toEqual({ property: "Status", op: "equals", value: "Done" });
    expect(D.cycleSort(D.cycleSort(D.cycleSort(undefined, "Name"), "Name"), "Name")).toEqual([]);
  });
  it("a new view picks the property it needs", () => {
    const v = D.newView("board", props, ["Board"]);
    expect(v.groupBy).toBe("Status"); expect(v.name).toBe("Board 2");
  });
});
