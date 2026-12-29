// @no-shell
// R5 (ADR 0073 §7, ADR 0070): the block editor's model and the database edits: slash, markdown shortcuts, Enter/Backspace/Tab, drag, numbering, undo groups, mentions, keys.
import { describe, expect, it } from "vitest";
import * as E from "@utopia/blocks/editor";
import * as D from "@utopia/blocks/notionEdit";
import { dbTable, dbViews } from "@utopia/blocks/dbPage";
import { rowsOf } from "@utopia/blocks/notionView";
import type { Block, Database, Page } from "@utopia/blocks/notion";

const p = (id: string, text: string, type = "paragraph"): Block => ({ ...E.make(type, text), id });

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
  it("what names a property follows its new name, and lets go of one that was removed", () => {
    const schema = { properties: { ...props, Other: { ...D.newProperty("Other", "select"), name: "Other" }, F: { id: "f", name: "F", type: "formula", formula: { expression: 'if(prop("Status") == "Status", 1, 0)' } } } }, db = { schema, rows: [] } as never;
    const views = [{ id: "b", name: "Board", type: "board", groupBy: "Status", properties: ["Name", "Status"], filter: { and: [{ property: "Status", select: { equals: "Status" } }, { property: "N", number: { equals: 1 } }] }, sorts: [{ property: "Status", direction: "ascending" }] }] as D.View[];
    const [v] = dbViews({ views, db, op: "rename", from: "Status", to: " Stage " });
    expect(v).toEqual({ id: "b", name: "Board", type: "board", groupBy: "Stage", properties: ["Name", "Stage"], filter: { and: [{ property: "Stage", select: { equals: "Status" } }, { property: "N", number: { equals: 1 } }] }, sorts: [{ property: "Stage", direction: "ascending" }] });
    expect(dbViews({ views, db, op: "rename", from: "Status", to: "Done" })).toEqual(views); // taken: the database refuses it too
    expect(JSON.stringify(dbTable({ db, op: "rename", from: "Status", to: "Stage" }).schema.properties.F)).toContain('prop(\\"Stage\\") == \\"Status\\"');
    expect(dbViews({ views: [{ do: [{ set: { Status: '=prop("Status")' } }] }] as never, db, op: "rename", from: "Status", to: "Stage" })).toEqual([{ do: [{ set: { Stage: '=prop("Stage")' } }] }]);
    expect(dbViews({ views, db, op: "drop", from: "Status" })[0]).toMatchObject({ groupBy: "Other", properties: ["Name"], filter: { property: "N" }, sorts: [] });
    const any = { or: [{ property: "Status", select: { equals: "a" } }, { property: "N", number: { equals: 1 } }, { and: [{ property: "Status", select: { equals: "b" } }, { property: "Name", title: { equals: "x" } }] }] };
    expect(dbViews({ views: [{ ...views[0]!, filter: any }], db, op: "drop", from: "Status" })[0]!.filter).toEqual({ or: [any.or[1], { property: "Name", title: { equals: "x" } }] });
  });
  it("Enter in the empty New option field changes nothing", () => {
    const db = { schema: { properties: props }, rows: [{ ...D.newRow({ properties: props }, "x", { Status: "Todo" }), id: "r" }] } as never;
    expect(dbTable({ db, ui: { pickRow: "r", pickProp: "Status" }, op: "pick", type: "new", raw: "" })).toBe(db);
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
it("an option with a comma in its name stays one option when another is picked", () => {
  const T = { id: "t", name: "T", type: "multi_select", multi_select: { options: [{ name: "Berlin, DE" }, { name: "b" }] } };
  const db = { schema: { properties: { T } }, rows: [{ id: "r", properties: { T: { type: "multi_select", multi_select: [{ name: "Berlin, DE" }] } } }] } as never;
  const next = dbTable({ db, ui: { pickRow: "r", pickProp: "T" }, op: "pick", raw: "b" } as never);
  expect((next.rows[0].properties.T as any).multi_select.map((o: any) => o.name)).toEqual(["Berlin, DE", "b"]);
});
it("only a word of its own parts two dates", () => {
  const D1 = { id: "d", name: "D", type: "date", date: {} } as never, of = (t: string) => { const d = (D.valueFor(D1, t) as any).date; return [d.start, d.end]; };
  expect([of("2026-01-05 to 2026-01-09"), of("2026-01-05→2026-01-09"), of("5 October 2026")]).toEqual([["2026-01-05", "2026-01-09"], ["2026-01-05", "2026-01-09"], ["5 October 2026", null]]);
});
it("sorts names as a person reads them and numbers with the empty ones last", () => {
  const db = { schema: { properties: {} }, rows: [["zebra", 5], ["Äpfel", null], ["apple", -1], ["Banana", 0]].map(([t, n], i) => ({ id: String(i), properties: { T: { type: "title", title: [{ plain_text: t }] }, N: { type: "number", number: n } } })) } as never;
  const by = (property: string, direction: string) => rowsOf(db, undefined, [{ property, direction }]);
  expect(by("T", "ascending").map((r) => r.title)).toEqual(["Äpfel", "apple", "Banana", "zebra"]);
  expect([by("N", "ascending"), by("N", "descending")].map((l) => l.map((r) => r.N))).toEqual([[-1, 0, 5, null], [5, 0, -1, null]]);
});
