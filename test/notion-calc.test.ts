// @no-shell
// N3 (ADR 0073): formulas and rollups in Notion's own syntax, evaluated live, and a Notion import/export that keeps them.
import { describe, expect, it } from "vitest";
import { compile, refreshDb, rollup, type Db, type Lookup } from "@utopia/blocks/notionCalc";
import { notesToNotion, notionToNotes } from "@utopia/blocks/noteNotion";
import type { NotionExport } from "@utopia/blocks/convert";
import type { Page, PropertySchema, PropertyValue } from "@utopia/blocks/notion";

const rt = (s: string) => [{ type: "text", text: { content: s, link: null }, plain_text: s, href: null }] as never;
const NOW = Date.parse("2026-12-15T10:00:00Z");
const row = (id: string, p: Record<string, PropertyValue>): Page => ({ object: "page", id, properties: p });
const t = (s: string): PropertyValue => ({ type: "title", title: rt(s) });
const n = (x: number | null): PropertyValue => ({ type: "number", number: x });
const d = (s: string): PropertyValue => ({ type: "date", date: { start: s, end: null, time_zone: null } });
const cb = (b: boolean): PropertyValue => ({ type: "checkbox", checkbox: b });
const schema = (o: Record<string, PropertySchema>) => ({ properties: o });
const P = (name: string, type: string, body: object = {}): PropertySchema => ({ id: name, name, type, [type]: body }) as never;
const f = (expr: string, page: Page, props: Record<string, PropertySchema> = {}) => {
  const v = compile(expr)({ page, schema: props, now: NOW });
  return v;
};

describe("formulas (Notion syntax)", () => {
  const pg = row("a", { Name: t("Pay rent"), Qty: n(3), Rate: n(2.5), Due: d("2026-12-20"), Done: cb(false), Tags: { type: "multi_select", multi_select: [{ name: "x" }, { name: "y" }] } });
  it("arithmetic, prop, if, concat, round", () => {
    expect(f('prop("Qty") * prop("Rate")', pg)).toBe(7.5);
    expect(f('round(prop("Qty") / 7 * 100) / 100', pg)).toBe(0.43);
    expect(f('round(10 / 4, 1)', pg)).toBe(2.5);
    expect(f('if(prop("Done"), "yes", "no")', pg)).toBe("no");
    expect(f('prop("Done") ? 1 : 2 + 3', pg)).toBe(5);
    expect(f('concat(prop("Name"), " x", prop("Qty"))', pg)).toBe("Pay rent x3");
    expect(f('prop("Name") + "!"', pg)).toBe("Pay rent!");
    expect(f('2 ^ 3 ^ 2', pg)).toBe(512);
    expect(f('-prop("Qty") + 10 % 4', pg)).toBe(-1);
    expect(f('prop("Qty") > 2 and not prop("Done")', pg)).toBe(true);
    expect(f('prop("Qty") >= 4 or prop("Done")', pg)).toBe(false);
    expect(f('length(prop("Tags"))', pg)).toBe(2);
    expect(f('prop("Name").upper().length()', pg)).toBe(8);
    expect(f('prop("Missing")', pg)).toBeNull();
    expect(f('prop("Qty") / 0', pg)).toBeNull();
  });
  it("dates: now, dateBetween, dateAdd, formatDate", () => {
    expect(f('dateBetween(prop("Due"), now(), "days")', pg)).toBe(4);
    expect(f('dateBetween(now(), prop("Due"), "days")', pg)).toBe(-4);
    expect(f('dateBetween(today(), prop("Due"), "weeks")', pg)).toBe(0);
    expect(f('formatDate(dateAdd(prop("Due"), 2, "days"), "MMM D, YYYY")', pg)).toBe("Dec 22, 2026");
    expect(f('dateBetween(dateAdd(today(), 3, "months"), today(), "months")', pg)).toBe(3);
    expect(f('prop("Due") < now()', pg)).toBe(false);
    expect(f('month(prop("Due")) + year(prop("Due"))', pg)).toBe(2038);
  });
  it("a day and an hour are the person's own, not UTC's", () => {
    const zone = process.env.TZ; process.env.TZ = "Asia/Kolkata"; // Node reads it again on assignment
    try {
      const at = (s: string) => compile(s)({ page: pg, schema: {}, now: Date.parse("2026-12-19T20:00:00Z") }); // 01:30 on the 20th there
      expect(at("today()")).toEqual({ d: "2026-12-20" });
      expect(at('formatDate(now(), "D HH:mm")')).toBe("20 01:30");
      expect([at("date(now())"), at("hour(now())"), at("date(prop(\"Due\"))")]).toEqual([20, 1, 20]);
    } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
  });
  it("a number inside text, and the date of nothing", () => {
    expect(["1,200", "12 USD", "3 people", "-4.5", "none"].map((s) => f(`toNumber("${s}")`, pg))).toEqual([1200, 12, 3, -4.5, 0]);
    expect(f('formatDate(prop("Missing"))', pg)).toBe("");
  });
  it("sum over a list and a rollup", () => {
    expect(f("sum(1, 2, 3)", pg)).toBe(6);
    expect(f('sum(prop("R"))', row("b", { R: { type: "rollup", rollup: { type: "array", function: "show_original", array: [n(1), n(4)] } } }))).toBe(5);
    expect(f('sum(prop("R")) * 2', row("b", { R: { type: "rollup", rollup: { type: "number", number: 7, function: "sum" } } }))).toBe(14);
  });
  it("says what is wrong when it cannot read one", () => {
    expect(() => compile("prop(")).toThrow();
    expect(() => compile("nope(1)")).toThrow(/unknown function/);
    expect(() => compile("1 # 2")).toThrow(/can't read/);
  });
});

describe("rollup functions", () => {
  const vals = [n(2), n(4), n(null), n(6)];
  it("counts, sums and the rest", () => {
    const go = (fn: string, v = vals, c = v.length) => { const r = rollup(fn, v, c); return r && r.type !== "array" ? (r.type === "number" ? r.number : r.date) : r; };
    expect(go("count")).toBe(4);
    expect(go("count_values")).toBe(3);
    expect(go("empty")).toBe(1);
    expect(go("sum")).toBe(12);
    expect(go("average")).toBe(4);
    expect(go("median")).toBe(4);
    expect(go("min")).toBe(2);
    expect(go("max")).toBe(6);
    expect(go("range")).toBe(4);
    expect(go("percent_not_empty")).toBe(0.75);
    expect(go("percent_checked", [cb(true), cb(false), cb(true), cb(true)])).toBe(0.75);
    expect(go("checked", [cb(true), cb(false)])).toBe(1);
    expect(go("earliest_date", [d("2026-12-20"), d("2026-12-01")])).toEqual({ start: "2026-12-01", end: null, time_zone: null });
    expect(go("date_range", [d("2026-12-20"), d("2026-12-01")])).toEqual({ start: "2026-12-01", end: "2026-12-20", time_zone: null });
    expect(go("bogus")).toBeUndefined();
  });
});

describe("a database kept live", () => {
  const lines: Db = { schema: { id: "lines", ...schema({ Item: P("Item", "title"), Qty: P("Qty", "number", { format: "number" }), Price: P("Price", "number", { format: "number" }), Paid: P("Paid", "checkbox"), Total: P("Total", "formula", { expression: 'prop("Qty") * prop("Price")' }) }) }, rows: [
    row("l1", { Item: t("Pen"), Qty: n(2), Price: n(1.5), Paid: cb(true), Total: { type: "formula", formula: { type: "number", number: 0 } } }),
    row("l2", { Item: t("Book"), Qty: n(1), Price: n(12), Paid: cb(false), Total: { type: "formula", formula: { type: "number", number: 0 } } }),
  ] };
  const orders: Db = { schema: { id: "orders", ...schema({ Order: P("Order", "title"), Lines: P("Lines", "relation", { database_id: "lines" }), Sum: P("Sum", "rollup", { relation_property_name: "Lines", rollup_property_name: "Total", function: "sum" }), PaidPct: P("PaidPct", "rollup", { relation_property_name: "Lines", rollup_property_name: "Paid", function: "percent_checked" }), Big: P("Big", "formula", { expression: 'if(prop("Sum") > 10, "big", "small")' }) }) }, rows: [
    row("o1", { Order: t("Mine"), Lines: { type: "relation", relation: [{ id: "l1" }, { id: "l2" }] }, Sum: { type: "rollup", rollup: { type: "number", number: null, function: "sum" } }, PaidPct: { type: "rollup", rollup: { type: "number", number: null, function: "percent_checked" } }, Big: { type: "formula", formula: { type: "string", string: null } } }),
  ] };
  const look: Lookup = (id) => (id === "lines" ? refreshDb(lines, undefined, NOW) : id === "orders" ? orders : undefined);
  it("formula values are written into the rows, once, and rollups follow the relation", () => {
    const a = refreshDb(lines, look, NOW);
    expect(a.rows.map((r) => (r.properties.Total as { formula: { number: number } }).formula.number)).toEqual([3, 12]);
    expect(refreshDb(a, look, NOW)).toBe(a);
    const b = refreshDb(orders, look, NOW);
    const get = (name: string) => (b.rows[0].properties[name] as never as Record<string, Record<string, unknown>>)[name === "Big" ? "formula" : "rollup"];
    expect(get("Sum").number).toBe(15);
    expect(get("PaidPct").number).toBe(0.5);
    expect(get("Big").string).toBe("big");
    expect(refreshDb(b, look, NOW)).toBe(b);
  });
  it("a changed row changes its totals; an unreadable formula keeps the value it had", () => {
    const edited: Db = { ...lines, rows: lines.rows.map((r) => (r.id === "l1" ? { ...r, properties: { ...r.properties, Qty: n(10) } } : r)) };
    const a = refreshDb(edited, undefined, NOW);
    expect((a.rows[0].properties.Total as never as { formula: { number: number } }).formula.number).toBe(15);
    const odd: Db = { schema: { properties: { A: P("A", "title"), F: P("F", "formula", { expression: "fancy(1)" }) } }, rows: [row("x", { A: t("a"), F: { type: "formula", formula: { type: "string", string: "Notion said so" } } })] };
    expect(refreshDb(odd, undefined, NOW)).toBe(odd);
  });
});

describe("Notion import and export keep formulas and rollups", () => {
  const database = (id: string, props: Record<string, PropertySchema>) => ({ object: "database" as const, id, title: rt(id), properties: props });
  const x: NotionExport = { pages: [], databases: [
    { database: database("lines", { Item: P("Item", "title"), Qty: P("Qty", "number", { format: "number" }), Total: P("Total", "formula", { expression: 'prop("Qty") * 2' }) }), rows: [row("l1", { Item: t("Pen"), Qty: n(4), Total: { type: "formula", formula: { type: "number", number: 8 } } })] },
    { database: database("orders", { Order: P("Order", "title"), Lines: P("Lines", "relation", { database_id: "lines" }), Sum: P("Sum", "rollup", { relation_property_name: "Lines", rollup_property_name: "Total", function: "sum" }) }), rows: [row("o1", { Order: t("A"), Lines: { type: "relation", relation: [{ id: "l1" }] }, Sum: { type: "rollup", rollup: { type: "number", number: 8, function: "sum" } } })] },
  ] };
  it("expressions and rollup settings go in and come out unchanged, values stay what Notion computed", () => {
    const back = notesToNotion(notionToNotes(x));
    expect(back.databases.map((b) => b.database.properties)).toEqual(x.databases.map((b) => b.database.properties));
    expect(back.databases.map((b) => b.rows)).toEqual(x.databases.map((b) => b.rows));
  });
});

import { live } from "@utopia/blocks/notionLive";
import { addProperty, renameProperty } from "@utopia/blocks/notionEdit";
import { make } from "@utopia/blocks/editor";
import type { Block } from "@utopia/blocks/notion";

const dbBlock = (id: string, db: Db, title = id) => ({ ...make("child_database"), id, child_database: { title, views: [{ id: "v1", name: "Table", type: "table" }], database: db } }) as unknown as Block;
describe("a note's databases stay live in the app", () => {
  const lines = (qty: number): Db => ({ schema: { id: "lines", ...schema({ Item: P("Item", "title"), Qty: P("Qty", "number"), Total: P("Total", "formula", { expression: 'prop("Qty") * 10' }) }) }, rows: [row("l1", { Item: t("Pen"), Qty: n(qty), Total: { type: "formula", formula: { type: "number", number: null } } })] });
  const orders: Db = { schema: { id: "orders", ...schema({ Order: P("Order", "title"), Lines: P("Lines", "relation", { database_id: "lines" }), Sum: P("Sum", "rollup", { relation_property_name: "Lines", rollup_property_name: "Total", function: "sum" }) }) }, rows: [row("o1", { Order: t("A"), Lines: { type: "relation", relation: [{ id: "l1" }] }, Sum: { type: "rollup", rollup: { type: "number", number: null, function: "sum" } } })] };
  const total = (data: { pages: unknown }) => { const p = (data.pages as { children: Block[] }[])[1].children[0] as unknown as { child_database: { database: Db } }; return (p.child_database.database.rows[0].properties.Sum as never as { rollup: { number: number } }).rollup.number; };
  it("opening works every value out, an edit in one note's database moves another note's rollup", () => {
    const pages = [{ id: "n1", children: [dbBlock("b1", lines(2))] }, { id: "n2", children: [dbBlock("b2", orders)] }];
    const a = live({ pages }, undefined, NOW);
    expect(total(a.data as never)).toBe(20);
    expect(live(a.data, a.pages, NOW).data).toBe(a.data);
    const edited = [{ ...(a.data.pages as never[])[0] as object, children: [dbBlock("b1", lines(5))] }, (a.data.pages as never[])[1]];
    const b = live({ pages: edited }, a.pages, NOW);
    expect(total(b.data as never)).toBe(50);
  });
  it("a rollup follows its property in the other database to a new name, also when another one takes the old name", () => {
    const pages = [{ id: "n1", children: [dbBlock("b1", lines(2))] }, { id: "n2", children: [dbBlock("b2", orders)] }], a = live({ pages }, undefined, NOW), [first, second] = a.data.pages as { children: { child_database: { database: Db } }[] }[];
    const was = first.children[0].child_database.database, r = renameProperty(was.schema, was.rows, "Total", "Price"), next = (d: { properties: Db["schema"]["properties"]; rows: Db["rows"] }) => ({ ...was, schema: { ...was.schema, properties: d.properties }, rows: d.rows });
    const b = live({ pages: [{ ...first, children: [dbBlock("b1", next(r))] }, second] }, a.pages, NOW);
    expect(total(b.data as never)).toBe(20);
    const c = live({ pages: [{ ...first, children: [dbBlock("b1", next(addProperty(r, r.rows, "Total", "number")))] }, (b.data.pages as never[])[1]] }, b.pages, NOW);
    expect(total(c.data as never)).toBe(20);
  });
});
