import { describe, expect, it } from "vitest";
import { MessageProcessor, type ServerMessage } from "../src/a2ui";
import { catalogFor } from "../packages/runtime/package";
import { NOTION_API_VERSION, appsToNotion, groupNotionObjects, notionToApps, type NotionExport } from "../packages/blocks/convert";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES, notionCatalog } from "../packages/blocks/notionCatalog";
import type { Block, Database, Page, RichText } from "../packages/blocks/notion";
import basic from "../spec/a2ui-v1.0/basic_catalog.json";

const ann = { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" as const };
const t = (content: string, a: object = {}): RichText[number] => ({ type: "text", text: { content, link: null }, annotations: { ...ann, ...a }, plain_text: content, href: null });
const U = (n: number) => `1429989f-e8ac-4eff-9a91-${String(n).padStart(12, "0")}`;
const B = { object: "block" as const, created_time: "2026-12-01T10:00:00.000Z", last_edited_time: "2026-12-02T10:00:00.000Z", has_children: false, archived: false };
const user = { object: "user" as const, id: U(900) };

const db: Database = {
  object: "database", id: U(1), title: [t("Tasks")], description: [t("All tasks")], created_time: "2026-12-01T00:00:00.000Z", last_edited_time: "2026-12-01T00:00:00.000Z", icon: { type: "emoji", emoji: "✅" }, parent: { type: "workspace", workspace: true },
  properties: {
    Name: { id: "title", name: "Name", type: "title", title: {} }, Notes: { id: "n", name: "Notes", type: "rich_text", rich_text: {} },
    Amount: { id: "a", name: "Amount", type: "number", number: { format: "dollar" } },
    Kind: { id: "k", name: "Kind", type: "select", select: { options: [{ id: "o1", name: "A", color: "red" }] } },
    Tags: { id: "tg", name: "Tags", type: "multi_select", multi_select: { options: [{ id: "o2", name: "x", color: "blue" }] } },
    State: { id: "s", name: "State", type: "status", status: { options: [{ id: "o3", name: "Done", color: "green" }], groups: [{ id: "g", name: "Complete", color: "green", option_ids: ["o3"] }] } },
    When: { id: "d", name: "When", type: "date", date: {} }, Who: { id: "p", name: "Who", type: "people", people: {} }, Files: { id: "f", name: "Files", type: "files", files: {} },
    Ok: { id: "c", name: "Ok", type: "checkbox", checkbox: {} }, Link: { id: "u", name: "Link", type: "url", url: {} }, Mail: { id: "e", name: "Mail", type: "email", email: {} },
    Phone: { id: "ph", name: "Phone", type: "phone_number", phone_number: {} }, Calc: { id: "fo", name: "Calc", type: "formula", formula: { expression: "prop(\"Amount\") * 2" } },
    Rel: { id: "r", name: "Rel", type: "relation", relation: { database_id: U(1), type: "single_property", single_property: {} } },
    Roll: { id: "ro", name: "Roll", type: "rollup", rollup: { relation_property_name: "Rel", rollup_property_name: "Amount", function: "sum" } },
    Made: { id: "ct", name: "Made", type: "created_time", created_time: {} }, Edited: { id: "le", name: "Edited", type: "last_edited_time", last_edited_time: {} },
    Mystery: { id: "my", name: "Mystery", type: "verification", verification: { state: "x" } } as never,
  },
};
const row = (n: number, children?: Block[]): Page => ({
  object: "page", id: U(10 + n), created_time: "2026-12-01T00:00:00.000Z", last_edited_time: "2026-12-01T00:00:00.000Z", parent: { type: "database_id", database_id: U(1) }, archived: false, url: "https://notion.so/x",
  properties: {
    Name: { id: "title", type: "title", title: [t(`Task ${n}`)] }, Notes: { id: "n", type: "rich_text", rich_text: [t("hi", { bold: true })] }, Amount: { id: "a", type: "number", number: 4.5 },
    Kind: { id: "k", type: "select", select: { id: "o1", name: "A", color: "red" } }, Tags: { id: "tg", type: "multi_select", multi_select: [{ id: "o2", name: "x", color: "blue" }] },
    State: { id: "s", type: "status", status: { id: "o3", name: "Done", color: "green" } }, When: { id: "d", type: "date", date: { start: "2026-12-20", end: null, time_zone: null } },
    Who: { id: "p", type: "people", people: [user] }, Files: { id: "f", type: "files", files: [{ type: "external", external: { url: "https://x.test/a.pdf" }, name: "a.pdf" }] },
    Ok: { id: "c", type: "checkbox", checkbox: true }, Link: { id: "u", type: "url", url: "https://a.test" }, Mail: { id: "e", type: "email", email: "a@b.test" }, Phone: { id: "ph", type: "phone_number", phone_number: null },
    Calc: { id: "fo", type: "formula", formula: { type: "number", number: 9 } }, Rel: { id: "r", type: "relation", relation: [{ id: U(11) }], has_more: false },
    Roll: { id: "ro", type: "rollup", rollup: { type: "number", number: 4.5, function: "sum" } }, Made: { id: "ct", type: "created_time", created_time: "2026-12-01T00:00:00.000Z" }, Edited: { id: "le", type: "last_edited_time", last_edited_time: "2026-12-01T00:00:00.000Z" },
    Mystery: { id: "my", type: "verification", verification: { state: "verified" } } as never,
  },
  ...(children ? { children } : {}),
});
const page: Page = {
  object: "page", id: U(50), created_time: "2026-12-01T00:00:00.000Z", last_edited_time: "2026-12-01T00:00:00.000Z", parent: { type: "workspace", workspace: true }, icon: { type: "emoji", emoji: "📝" }, cover: null,
  properties: { title: { id: "title", type: "title", title: [t("Trip plan")] } },
  children: [
    { ...B, id: U(60), type: "heading_1", heading_1: { rich_text: [t("Trip")], color: "default", is_toggleable: false } },
    { ...B, id: U(61), type: "paragraph", paragraph: { rich_text: [t("Book "), t("flights", { bold: true })], color: "default" } },
    { ...B, id: U(62), type: "to_do", to_do: { rich_text: [t("Passport")], checked: true, color: "default" } },
    { ...B, id: U(63), has_children: true, type: "toggle", toggle: { rich_text: [t("Packing")], color: "default" }, children: [{ ...B, id: U(64), type: "bulleted_list_item", bulleted_list_item: { rich_text: [t("Socks")], color: "default" } }] },
    { ...B, id: U(65), has_children: true, type: "column_list", column_list: {}, children: [{ ...B, id: U(66), has_children: true, type: "column", column: {}, children: [{ ...B, id: U(67), type: "image", image: { type: "external", external: { url: "https://x.test/a.png" }, caption: [] } }] }] },
    { ...B, id: U(68), type: "divider", divider: {} }, { ...B, id: U(69), type: "callout", callout: { rich_text: [t("Hi")], icon: { type: "emoji", emoji: "💡" }, color: "yellow_background" } },
    { ...B, id: U(70), type: "quote", quote: { rich_text: [t("To be")], color: "default" } }, { ...B, id: U(71), type: "code", code: { rich_text: [t("x=1")], language: "python", caption: [] } },
    { ...B, id: U(72), type: "equation", equation: { expression: "E=mc^2" } }, { ...B, id: U(73), type: "synced_block", synced_block: { synced_from: { block_id: "zz" } } },
  ],
};
const sample: NotionExport = {
  databases: [{ database: db, rows: [row(1), row(2, [{ ...B, id: U(80), type: "paragraph", paragraph: { rich_text: [t("body")], color: "default" } }])], views: [{ name: "Table", type: "TableView" }, { name: "Board", type: "BoardView", props: { groupBy: "State" } }, { name: "Cal", type: "CalendarView" }] }],
  pages: [page],
};

const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v;
const bytes = (v: unknown) => JSON.stringify(sorted(v));

const notionSpec = { id: NOTION_CATALOG_ID, components: new Set<string>(NOTION_COMPONENT_TYPES), functions: {} };
const requiredOf = (type: string): string[] => {
  const n = (notionCatalog.components as Record<string, { required?: string[] }>)[type];
  if (n) return n.required ?? [];
  const b = (basic as unknown as { components: Record<string, { required?: string[]; allOf?: { required?: string[] }[] }> }).components[type];
  return b.required ?? b.allOf?.flatMap((a) => a.required ?? []) ?? [];
};

describe("Notion <-> Utopia converter (ADR 0073)", () => {
  it("round-trips byte-equal across every property type and common blocks", () => {
    const apps = notionToApps(sample);
    expect(apps.map((a) => a.name)).toEqual(["Tasks", "Pages"]);
    expect(apps[0].utopia.notion.apiVersion).toBe(NOTION_API_VERSION);
    expect(bytes(appsToNotion(JSON.parse(JSON.stringify(apps))))).toBe(bytes(sample));
  });

  it("makes one spec 2 app per database (its views as tabs on home) and a page list with a screen per page, all valid A2UI and catalog-shaped", () => {
    const apps = notionToApps(sample);
    expect(apps[0].spec).toBe("2");
    expect(apps[0].messages).toHaveLength(1);
    expect(apps[1].messages).toHaveLength(2);
    let n = 0;
    for (const app of apps) for (const m of app.messages) {
      const p = new MessageProcessor({ catalogs: [catalogFor(app.utopia as never)] });
      const errors = p.process({ version: "1.0", ...m } as ServerMessage);
      expect(errors).toEqual([]);
      const s = p.getSurface((m as { createSurface: { surfaceId: string } }).createSurface.surfaceId)!;
      expect(s.components.root).toBeTruthy();
      for (const c of Object.values(s.components)) {
        for (const r of requiredOf(c.component)) expect(c, `${c.component}.${r}`).toHaveProperty(r);
        n++;
      }
    }
    expect(n).toBeGreaterThan(15);
  });

  it("keeps an unknown property type and unknown block verbatim", () => {
    const apps = notionToApps(sample), back = appsToNotion(apps);
    expect(back.databases[0].database.properties.Mystery).toEqual(db.properties.Mystery);
    expect((back.databases[0].rows[0].properties as Record<string, unknown>).Mystery).toEqual({ id: "my", type: "verification", verification: { state: "verified" } });
    expect(back.pages[0].children!.at(-1)).toEqual(page.children!.at(-1));
  });

  it("groups loose API objects into databases, rows and pages; refuses another API version", () => {
    const g = groupNotionObjects([page, row(1), db, row(2)]);
    expect(g.databases[0].rows.map((r) => r.id)).toEqual([row(1).id, row(2).id]);
    expect(g.pages).toEqual([page]);
    const apps = notionToApps(g);
    apps[0].utopia.notion.apiVersion = "1999-01-01";
    expect(() => appsToNotion(apps)).toThrow(/version/);
  });
});
