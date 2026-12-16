// @vitest-environment jsdom
// R5 (ADR 0073 §7): a database cell reads as a person expects: dates as dates, edit times relative, relations as chips of page titles, people by name, select and status in their colour,
// columns keep their width and the table scrolls sideways with the first column in view. (Shaped after an imported Notion Tasks + Projects export.)
import { act, cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { MessageProcessor } from "../src/a2ui";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "../packages/blocks/notionCatalog";
import { propText } from "../packages/blocks/notionView";
import { cellText, fmtDate, fmtWhen } from "../src/renderer/cells";
import "./stubs/layout";
afterEach(cleanup);

const rt = (s: string) => [{ type: "text", text: { content: s, link: null }, plain_text: s, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, href: null }];
const NOW = Date.parse("2026-12-15T12:40:00.000Z");
const projects = { schema: { properties: { Name: { id: "n", name: "Name", type: "title", title: {} } } }, rows: [{ object: "page", id: "p1", properties: { Name: { type: "title", title: rt("Launch site") } } }] };
const tasks = {
  schema: { properties: {
    Name: { id: "n", name: "Name", type: "title", title: {} }, Status: { id: "s", name: "Status", type: "status", status: { options: [{ name: "In progress", color: "blue" }, { name: "Done", color: "green" }], groups: [] } },
    Due: { id: "d", name: "Due", type: "date", date: {} }, Project: { id: "r", name: "Project", type: "relation", relation: { database_id: "projects" } },
    Owner: { id: "o", name: "Owner", type: "people", people: {} }, Created: { id: "c", name: "Created", type: "created_time", created_time: {} }, "Created by": { id: "m", name: "Created by", type: "created_by", created_by: {} },
    Tags: { id: "t", name: "Tags", type: "multi_select", multi_select: { options: [{ name: "urgent", color: "red" }] } } } },
  rows: [{ object: "page", id: "t1", properties: {
    Name: { type: "title", title: rt("Write copy") }, Status: { type: "status", status: { name: "In progress", color: "blue" } }, Due: { type: "date", date: { start: "2026-12-20", end: null, time_zone: null } },
    Project: { type: "relation", relation: [{ id: "p1" }] }, Owner: { type: "people", people: [{ object: "user", id: "u1", name: "Asha" }] }, Created: { type: "created_time", created_time: "2026-12-15T12:37:00.000Z" },
    "Created by": { type: "created_by", created_by: { object: "user", id: "u1", name: "Asha" } }, Tags: { type: "multi_select", multi_select: [{ name: "urgent" }] } } }],
};
const mount = async () => {
  const { A2uiSurface } = await import("../src/renderer/Surface");
  const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
  const { utopiaCatalogSpec } = await import("../packages/runtime/package");
  const spec = { ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) };
  const processor = new MessageProcessor({ catalogs: [spec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components: [{ id: "root", component: "TableView", database: { path: "/notion/databases/tasks" } }], dataModel: { notion: { databases: { tasks, projects } } } } }] as never);
  await act(async () => { render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }] })); await new Promise((r) => setTimeout(r, 60)); });
};

describe("cell text", () => {
  it("dates read as dates, edit times as how long ago, never ISO", () => {
    expect(fmtDate("2026-12-20", "en-US")).toBe("Dec 20, 2026");
    expect(fmtWhen("2026-12-15T12:37:00.000Z", NOW, "en-US")).toBe("3 minutes ago");
    expect(fmtWhen("2026-12-14T12:40:00.000Z", NOW, "en-US")).toBe("yesterday");
    expect(fmtWhen("2026-10-01T12:40:00.000Z", NOW, "en-US")).toMatch(/Oct 1, 2026/);
    expect(cellText({ type: "created_time", created_time: "2026-12-15T12:37:00.000Z" }, NOW)).not.toMatch(/T12:37/);
    expect(cellText({ type: "date", date: { start: "2026-12-20", end: "2026-12-22", time_zone: null } })).toMatch(/→/);
  });
  it("created-by and people have names", () => {
    expect(propText(tasks.rows[0].properties["Created by"] as never)).toBe("Asha");
    expect(propText(tasks.rows[0].properties.Owner as never)).toBe("Asha");
  });
});
describe("table view", () => {
  it("shows chips for status, tags, relation (titles) and people; dates formatted; columns keep a width", async () => {
    await mount();
    expect(screen.getByText("In progress")).toBeTruthy(); expect(screen.getByText("urgent")).toBeTruthy();
    expect(screen.getByText("Launch site")).toBeTruthy(); // the relation's page title, not "1"
    expect(document.body.textContent).toMatch(/Asha.*Asha/);
    expect(screen.getByText("Dec 20, 2026")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/2026-12-15T12:37/);
    const heads = screen.getAllByRole("columnheader");
    expect(heads.length).toBe(8); expect(heads.every((h) => h.style.width === "170px")).toBe(true);
    expect(heads[0].style.position).toBe("sticky"); // the first column stays in view
    const status = screen.getByText("In progress").parentElement!;
    expect(status.style.backgroundColor).not.toBe("");
  });
});

describe("the saved Tasks and Projects workspace", () => {
  it("renders its Tasks table without raw ISO dates or bare relation counts", async () => {
    const x = JSON.parse(readFileSync("test/fixtures/notion/tasks-projects.json", "utf8")) as { databases: { database: { id: string; properties: Record<string, { type: string }> }; rows: unknown[] }[] };
    const withRelation = x.databases.find((d) => Object.values(d.database.properties).some((p) => p.type === "relation"))!, dbs = Object.fromEntries(x.databases.map((d) => [d.database.id, { schema: d.database, rows: d.rows }]));
    const { A2uiSurface } = await import("../src/renderer/Surface");
    const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
    const { utopiaCatalogSpec } = await import("../packages/runtime/package");
    const spec = { ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) };
    const processor = new MessageProcessor({ catalogs: [spec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components: [{ id: "root", component: "TableView", database: { path: `/notion/databases/${withRelation.database.id}` } }], dataModel: { notion: { databases: dbs } } } }] as never);
    await act(async () => { render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }] })); await new Promise((r) => setTimeout(r, 80)); });
    expect(document.body.textContent).not.toMatch(/\d{4}-\d\d-\d\dT\d\d:\d\d/);
    const rel = Object.values(withRelation.database.properties).find((p) => p.type === "relation") as unknown as { name: string }, heads = screen.getAllByRole("columnheader");
    expect(heads.some((h) => h.textContent === rel.name)).toBe(true);
    expect(heads.every((h) => h.style.width === "170px")).toBe(true);
  });
});
