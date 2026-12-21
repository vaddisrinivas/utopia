// NOTION1: synced blocks and buttons survive the editor untouched; copies expand to the original's children; cross-database rollups follow the relation.
import { describe, expect, it } from "vitest";
import { expandSynced, fromBN, toBN, type Origin } from "@utopia/editor/notionBlocks";
import { refreshDb, type Db } from "@utopia/blocks/notionCalc";
import type { Block, Page, PropertySchema } from "@utopia/blocks/notion";

const rt = (s: string) => [{ type: "text", text: { content: s, link: null }, plain_text: s, href: null }];
const para = (id: string, s: string) => ({ object: "block", id, type: "paragraph", paragraph: { rich_text: rt(s) }, has_children: false, archived: false }) as unknown as Block;
const synced = (id: string, from: string | null, children: Block[] = []) => ({ object: "block", id, type: "synced_block", synced_block: { synced_from: from ? { block_id: from } : null }, has_children: children.length > 0, children, archived: false }) as unknown as Block;
const button = { object: "block", id: "btn", type: "button", button: { label: "Add row" }, has_children: false, archived: false } as unknown as Block;

describe("synced blocks and buttons", () => {
  it("round-trip verbatim through the editor", () => {
    const doc = [synced("s1", null, [para("p1", "shared")]), synced("s2", "s1"), button];
    const o: Origin = new Map();
    expect(fromBN(toBN(doc, o), o)).toEqual(doc);
  });
  it("a copy shows the original's children, the stored copy stays a reference", () => {
    const doc = [synced("s1", null, [para("p1", "shared")]), synced("s2", "s1")], o: Origin = new Map();
    toBN(doc, o);
    const out = expandSynced(doc, o);
    expect(out[1].children?.map((c) => c.id)).toEqual(["p1"]);
    expect(doc[1].children).toEqual([]);
  });
  it("cycles and missing originals leave the block alone", () => {
    const doc = [synced("a", "b", []), synced("b", "a", []), synced("c", "zzz")], o: Origin = new Map();
    toBN(doc, o);
    expect(() => expandSynced(doc, o)).not.toThrow();
    expect(expandSynced(doc, o)[2]).toBe(doc[2]);
  });
});

describe("cross-database rollup", () => {
  const P = (name: string, type: string, body: object = {}): PropertySchema => ({ id: name, name, type, [type]: body }) as never;
  const num = (x: number) => ({ type: "number", number: x }) as never;
  it("sums a number property across the related database", () => {
    const items: Db = { schema: { id: "items", properties: { Cost: P("Cost", "number") } }, rows: [{ object: "page", id: "i1", properties: { Cost: num(2) } }, { object: "page", id: "i2", properties: { Cost: num(5) } }] as Page[] };
    const trips: Db = {
      schema: { id: "trips", properties: { Items: P("Items", "relation", { database_id: "items" }), Total: P("Total", "rollup", { relation_property_name: "Items", rollup_property_name: "Cost", function: "sum" }) } },
      rows: [{ object: "page", id: "t1", properties: { Items: { type: "relation", relation: [{ id: "i1" }, { id: "i2" }] } } }] as unknown as Page[],
    };
    const out = refreshDb(trips, (id) => (id === "items" ? items : undefined));
    expect((out.rows[0].properties.Total as { rollup: { number: number } }).rollup.number).toBe(7);
  });
});
