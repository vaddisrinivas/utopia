import { describe, expect, it } from "vitest";
import { fromA2ui, databaseFromA2ui } from "../packages/blocks/fromA2ui";
import { PROPERTY_TYPES, type Block, type Database, type Page, type RichText } from "../packages/blocks/notion";
import { NOTION_COMPONENT_TYPES, notionCatalog } from "../packages/blocks/notionCatalog";
import { databaseToA2ui, toA2ui } from "../packages/blocks/toA2ui";

const ann = (o: object = {}) => ({ bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" as const, ...o });
const t = (content: string, a: object = {}, url: string | null = null): RichText[number] => ({ type: "text", text: { content, link: url ? { url } : null }, annotations: ann(a), plain_text: content, href: url });
const base = (id: string) => ({ object: "block" as const, id, created_time: "2026-12-01T10:00:00.000Z", last_edited_time: "2026-12-02T10:00:00.000Z", has_children: false, archived: false });

const sample = (): Block[] => [
  { ...base("b1"), type: "heading_1", heading_1: { rich_text: [t("Trip plan")], color: "default", is_toggleable: false } },
  { ...base("b2"), type: "paragraph", paragraph: { rich_text: [t("Book "), t("flights", { bold: true, italic: true, color: "red" }), t(" via "), t("Skyscanner", {}, "https://skyscanner.com")], color: "default" } },
  { ...base("b3"), type: "to_do", to_do: { rich_text: [t("Passport")], checked: true, color: "default" } },
  { ...base("b4"), has_children: true, type: "toggle", toggle: { rich_text: [t("Packing")], color: "default" },
    children: [{ ...base("b5"), type: "bulleted_list_item", bulleted_list_item: { rich_text: [t("Socks")], color: "default" } }, { ...base("b6"), type: "code", code: { rich_text: [t("print(1)")], language: "python", caption: [] } }] },
  { ...base("b7"), has_children: true, type: "column_list", column_list: {},
    children: [
      { ...base("c1"), has_children: true, type: "column", column: {}, children: [{ ...base("c1p"), type: "paragraph", paragraph: { rich_text: [t("left")], color: "default" } }] },
      { ...base("c2"), has_children: true, type: "column", column: {}, children: [{ ...base("c2i"), type: "image", image: { type: "external", external: { url: "https://x.test/a.png" }, caption: [t("pic")] } }] },
    ] },
  { ...base("b8"), type: "divider", divider: {} },
  { ...base("b9"), type: "callout", callout: { rich_text: [t("Heads up")], icon: { type: "emoji", emoji: "💡" }, color: "yellow_background" } },
  { ...base("b10"), type: "quote", quote: { rich_text: [t("To be")], color: "default" } },
  { ...base("b11"), type: "equation", equation: { expression: "E=mc^2" } },
  { ...base("b12"), type: "synced_block", synced_block: { synced_from: { block_id: "zz" } } },
  { ...base("b13"), type: "bookmark", bookmark: { url: "https://a.test", caption: [] } },
];

const db: Database = {
  object: "database", id: "db1", title: [t("Everything")], created_time: "2026-12-01T00:00:00.000Z", last_edited_time: "2026-12-01T00:00:00.000Z",
  properties: {
    Name: { id: "title", name: "Name", type: "title", title: {} }, Notes: { id: "n", name: "Notes", type: "rich_text", rich_text: {} },
    Amount: { id: "a", name: "Amount", type: "number", number: { format: "dollar" } },
    Kind: { id: "k", name: "Kind", type: "select", select: { options: [{ id: "o1", name: "A", color: "red" }] } },
    Tags: { id: "tg", name: "Tags", type: "multi_select", multi_select: { options: [{ id: "o2", name: "x", color: "blue" }] } },
    State: { id: "s", name: "State", type: "status", status: { options: [{ id: "o3", name: "Done", color: "green" }], groups: [{ id: "g", name: "Complete", color: "green", option_ids: ["o3"] }] } },
    When: { id: "d", name: "When", type: "date", date: {} }, Who: { id: "p", name: "Who", type: "people", people: {} }, Files: { id: "f", name: "Files", type: "files", files: {} },
    Ok: { id: "c", name: "Ok", type: "checkbox", checkbox: {} }, Link: { id: "u", name: "Link", type: "url", url: {} }, Mail: { id: "e", name: "Mail", type: "email", email: {} },
    Phone: { id: "ph", name: "Phone", type: "phone_number", phone_number: {} }, Calc: { id: "fo", name: "Calc", type: "formula", formula: { expression: "prop(\"Amount\") * 2" } },
    Rel: { id: "r", name: "Rel", type: "relation", relation: { database_id: "db2", type: "single_property", single_property: {} } },
    Roll: { id: "ro", name: "Roll", type: "rollup", rollup: { relation_property_name: "Rel", rollup_property_name: "Amount", function: "sum" } },
    Made: { id: "ct", name: "Made", type: "created_time", created_time: {} }, Edited: { id: "lt", name: "Edited", type: "last_edited_time", last_edited_time: {} },
  },
};
const row: Page = {
  object: "page", id: "pg1", created_time: "2026-12-01T00:00:00.000Z", last_edited_time: "2026-12-01T00:00:00.000Z", parent: { type: "database_id", database_id: "db1" }, icon: null, cover: null,
  properties: {
    Name: { id: "title", type: "title", title: [t("Row one")] }, Notes: { id: "n", type: "rich_text", rich_text: [t("hi", { bold: true })] }, Amount: { id: "a", type: "number", number: 12.5 },
    Kind: { id: "k", type: "select", select: { id: "o1", name: "A", color: "red" } }, Tags: { id: "tg", type: "multi_select", multi_select: [{ id: "o2", name: "x", color: "blue" }] },
    State: { id: "s", type: "status", status: { id: "o3", name: "Done", color: "green" } }, When: { id: "d", type: "date", date: { start: "2026-12-15", end: "2026-12-16", time_zone: null } },
    Who: { id: "p", type: "people", people: [{ object: "user", id: "u1" }] }, Files: { id: "f", type: "files", files: [{ type: "external", name: "a", external: { url: "https://x.test/a" } }] },
    Ok: { id: "c", type: "checkbox", checkbox: true }, Link: { id: "u", type: "url", url: "https://x.test" }, Mail: { id: "e", type: "email", email: "a@b.test" }, Phone: { id: "ph", type: "phone_number", phone_number: null },
    Calc: { id: "fo", type: "formula", formula: { type: "number", number: 25 } }, Rel: { id: "r", type: "relation", relation: [{ id: "x1" }], has_more: false },
    Roll: { id: "ro", type: "rollup", rollup: { type: "array", array: [{ type: "number", number: 3 }], function: "show_original" } },
    Made: { id: "ct", type: "created_time", created_time: "2026-12-01T00:00:00.000Z" }, Edited: { id: "lt", type: "last_edited_time", last_edited_time: "2026-12-01T00:00:00.000Z" },
  },
};

describe("Notion <-> A2UI (ADR 0073)", () => {
  it("round trips a realistic block tree deep-equal", () => {
    const blocks = sample();
    const copy = structuredClone(blocks);
    const tree = toA2ui(blocks);
    expect(blocks).toEqual(copy); // input untouched
    expect(fromA2ui(JSON.parse(JSON.stringify(tree)))).toEqual(copy); // survives a JSON wire trip
  });

  it("block id is component id, children by id, flat list, same output twice", () => {
    const tree = toA2ui(sample());
    expect(tree.root).toEqual(["b1", "b2", "b3", "b4", "b7", "b8", "b9", "b10", "b11", "b12", "b13"]);
    const byId = Object.fromEntries(tree.components.map((c) => [c.id, c]));
    expect(byId.b4.children).toEqual(["b5", "b6"]);
    expect(byId.b4.component).toBe("Toggle");
    expect(byId.b7.component).toBe("Row");
    expect(byId.c1.component).toBe("Column");
    expect(byId.b3).toMatchObject({ component: "CheckBox", label: "Passport", value: true });
    expect(byId.c2i).toMatchObject({ component: "Image", url: "https://x.test/a.png" });
    expect(byId.b2.richText).toEqual((sample()[1] as { paragraph: { rich_text: RichText } }).paragraph.rich_text);
    expect(tree.components.every((c) => typeof c.children === "undefined" || (c.children as string[]).every((k) => byId[k]))).toBe(true);
    expect(toA2ui(sample())).toEqual(tree);
  });

  it("unknown block types survive verbatim", () => {
    const tree = toA2ui(sample());
    const u = tree.components.find((c) => c.id === "b12")!;
    expect(u.component).toBe("NotionBlock");
    expect(u.blockType).toBe("synced_block");
    expect(fromA2ui(tree).find((b) => b.id === "b12")).toEqual(sample().find((b) => b.id === "b12"));
  });

  it("A2UI-side edits flow back; payload-nested children are kept in place", () => {
    const tree = toA2ui(sample());
    const edit = tree.components.map((c) => (c.id === "b3" ? { ...c, value: false } : c));
    expect((fromA2ui({ ...tree, components: edit })[2] as { to_do: { checked: boolean } }).to_do.checked).toBe(false);
    const nested = [{ ...base("t"), type: "toggle", toggle: { rich_text: [t("h")], color: "default", children: [{ ...base("k"), type: "paragraph", paragraph: { rich_text: [t("x")], color: "default" } }] } }] as Block[];
    expect(fromA2ui(toA2ui(nested))).toEqual(nested);
  });

  it("a database with every property type round trips, view binds by path", () => {
    expect(new Set(Object.values(db.properties).map((p) => p.type))).toEqual(new Set(PROPERTY_TYPES));
    expect(new Set(Object.values(row.properties).map((p) => p.type))).toEqual(new Set(PROPERTY_TYPES));
    const m = databaseToA2ui(structuredClone(db), [structuredClone(row)], "BoardView");
    const back = databaseFromA2ui(JSON.parse(JSON.stringify(m)), "db1");
    expect(back).toEqual({ database: db, rows: [row] });
    expect(m.components[0]).toMatchObject({ component: "BoardView", database: { path: "/notion/databases/db1" } });
  });

  it("default view id is a valid, stable A2UI id even for UUID database ids", () => {
    const uuid = { ...structuredClone(db), id: "1a2b3c4d-0000-4e5f-8a9b-abcdef012345" };
    const a = databaseToA2ui(uuid, [], "TableView").components[0].id;
    expect(a).toMatch(/^[\p{XID_Start}_][\p{XID_Continue}]*$/u);
    expect(databaseToA2ui(uuid, [], "TableView").components[0].id).toBe(a);
  });

  it("catalog lists blocks, 7 views and embed", () => {
    expect(NOTION_COMPONENT_TYPES).toEqual(expect.arrayContaining(["RichText", "Toggle", "Callout", "Quote", "Code", "Equation", "TableView", "BoardView", "CalendarView", "GalleryView", "ListView", "TimelineView", "ChartView", "Embed"]));
    expect(NOTION_COMPONENT_TYPES.filter((n) => n.endsWith("View") && n !== "RecordView")).toHaveLength(7);
    for (const c of Object.values(notionCatalog.components)) expect(c.required).toContain("component");
  });
});
