// NOTION1: synced blocks and buttons survive the editor untouched; cross-database rollups follow the relation.
import { describe, expect, it } from "vitest";
import { fromBN, toBN, type Origin } from "@utopia/editor/notionBlocks";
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
});

it("a code block and a caption with no plain_text keep their words", () => {
  const bare = [{ type: "text", text: { content: "print(1)" } }], o: Origin = new Map();
  const doc = [{ object: "block", id: "c", type: "code", code: { language: "python", rich_text: bare } }, { object: "block", id: "i", type: "image", image: { type: "external", external: { url: "https://x.test/a.png" }, caption: bare } }] as unknown as Block[];
  const bn = JSON.stringify(toBN(doc, o));
  expect(bn.split("print(1)")).toHaveLength(3);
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
