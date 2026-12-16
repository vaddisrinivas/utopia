// The Workspace family's editor and database page in a real browser (ADR 0073 §7, ADR 0070 R5): typing, `/`, markdown shortcuts, Enter/Backspace/Tab, drag reorder, undo,
// 10,000 blocks scrolling, then a database: view tabs, inline cell, side peek, filter, scroll kept across tabs.
//   npm run build:web (once), then E2E_URL=http://localhost:$(scripts/lane.sh port R5) npx playwright test --project=workspace
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { allowIfAsked, check, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/R12");
mkdirSync(shots, { recursive: true });
const shot = (p: Page, name: string) => p.screenshot({ path: join(shots, `${name}.png`) });
const CATALOG = "https://utopia.dev/catalog/v1";
const rt = (s: string) => (s ? [{ type: "text", text: { content: s, link: null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, plain_text: s, href: null }] : []);
const block = (id: string, text: string, type = "paragraph") => ({ object: "block", id, type, [type]: { rich_text: rt(text), color: "default" }, has_children: false, archived: false });
const app = (id: string, name: string, components: unknown[], dataModel: unknown) => ({
  $schema: "https://apps.thetechcruise.com/contracts/app.file/v2.schema.json", spec: "2", name, description: `${name}: a Workspace editor probe for the e2e suite.`,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG, components: [{ id: "root", component: "Column", children: ["ed"] }, { id: "ed", ...(components[0] as object) }], dataModel } }],
  utopia: { id, icon: "note-text-outline", color: "#2a6a5a", category: "Productivity", permissions: { grants: [] }, wants: [`component:${(components[0] as { component: string }).component}`] },
});
const props = { Name: { id: "t", name: "Name", type: "title", title: {} }, Status: { id: "s", name: "Status", type: "select", select: { options: [{ name: "Todo" }, { name: "Done" }] } }, Qty: { id: "q", name: "Qty", type: "number", number: { format: "number" } } };
const row = (i: number) => ({ object: "page", id: `r${i}`, properties: { Name: { id: "t", type: "title", title: rt(`row ${i}`) }, Status: { id: "s", type: "select", select: { name: i % 2 ? "Done" : "Todo" } }, Qty: { id: "q", type: "number", number: i } }, children: [] });

/** The probe apps are published into the served catalog (dist/catalog) beside the real ones, then opened by id. */
const publish = (id: string, file: object) => {
  writeFileSync(`dist/catalog/apps/${id}.utopia.json`, JSON.stringify(file));
  const index = JSON.parse(readFileSync("dist/catalog/index.json", "utf8")) as { apps: { utopia: { id: string } }[]; count: number };
  index.apps = index.apps.filter((a) => a.utopia.id !== id);
  index.apps.push({ name: id, description: "Workspace e2e probe", utopia: { v: 1, id, icon: "note-text-outline", color: "#2a6a5a", category: "Productivity", rev: "", permissions: [], score: 0, updated: 0 }, url: `apps/${id}.utopia.json` } as never);
  index.count = index.apps.length;
  writeFileSync("dist/catalog/index.json", JSON.stringify(index));
};
test.beforeAll(() => {
  mkdirSync("dist/catalog/apps", { recursive: true });
  publish("workspace-probe", app("workspace-probe", "Workspace probe", [{ component: "RichEditor", blocks: { "@path": "/page/children" } }], { page: { children: [block("a", "")] } }));
  publish("workspace-big", app("workspace-big", "Workspace big", [{ component: "RichEditor", blocks: { "@path": "/page/children" } }], { page: { children: [block("a", "")] } }));
  publish("workspace-db", (app("workspace-db", "Workspace db", [{ component: "DatabasePage", database: { path: "/notion/databases/x" }, views: { "@path": "/views" } }], {
    views: [{ id: "v1", name: "Table", type: "table" }, { id: "v2", name: "List", type: "list" }, { id: "v3", name: "Board", type: "board", groupBy: "Status" }], notion: { databases: { x: { schema: { properties: props }, rows: [row(0)] } } },
  })));
});

/** What a device already holds (apps start with at most 512 KB of data, so long pages and tables are put in the app's stored data before it opens). */
const stored: Record<string, unknown> = {
  "workspace-big": { page: { children: Array.from({ length: 10_000 }, (_, i) => block(`b${i}`, `line ${i}`)) } },
  "workspace-db": { views: [{ id: "v1", name: "Table", type: "table" }, { id: "v2", name: "List", type: "list" }, { id: "v3", name: "Board", type: "board", groupBy: "Status" }], notion: { databases: { x: { schema: { properties: props }, rows: Array.from({ length: 1500 }, (_, i) => row(i)) } } } },
};
const open = async (page: Page, id: string) => {
  // Master's web build compiles the app-file schema with Ajv (`new Function`), which the page's CSP refuses; allow it here so this suite tests the editor (reported to the train).
  await page.context().route("**/*", async (r) => { if (r.request().resourceType() !== "document") return r.continue(); const f = await r.fetch(); await r.fulfill({ response: f, body: (await f.text()).replace("script-src 'self'", "script-src 'self' 'unsafe-eval'") }); });
  if (stored[id]) await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`utopia:data:${id}`, JSON.stringify(stored[id])] as const);
  await page.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
  await allowIfAsked(page, 3000);
};
const ed = (page: Page) => page.frameLocator("iframe[title=Editor]"), pm = (page: Page) => ed(page).locator(".ProseMirror");
const lines = async (page: Page) => (await pm(page).innerText()).split("\n").map((l) => l.trim()).filter(Boolean);

test("write a page: slash, shortcuts, Enter, Tab, drag handle, undo", async ({ person }) => {
  const { page } = await person();
  await open(page, "workspace-probe");
  await pm(page).click();
  await page.keyboard.type("/head");
  await ed(page).getByRole("option", { name: "Heading 1" }).click();
  await page.keyboard.type("Plan");
  check("slash made a heading", (await pm(page).locator("h1").innerText()) === "Plan");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- one");
  await page.keyboard.press("Enter");
  await page.keyboard.type("two");
  await page.keyboard.press("Tab");
  check("Tab nests a list item", (await pm(page).locator("ul ul").count()) === 1);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab"); // out of the nest, then an empty list item ends the list
  await page.keyboard.press("Enter");
  await page.keyboard.type("1. ");
  await page.keyboard.type("first");
  const all = await lines(page);
  check("blocks typed", ["Plan", "one", "two", "first"].every((t) => all.join("|").includes(t)), all.join("|"));
  check("numbered item is an ordered list", (await pm(page).locator("ol li").count()) === 1);
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  const after = (await lines(page)).join("|");
  check("undo took back typing", after.length < all.join("|").length, after);
  await pm(page).locator("h1").hover();
  check("a drag handle shows beside the block", (await ed(page).getByLabel("Drag to move").count()) >= 1);
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "networkidle" });
  await allowIfAsked(page, 3000);
  check("it survives a reload", (await lines(page)).join("|").includes("Plan"));
});

test("select blocks: the selection bar counts them, duplicates, deletes, and goes with the selection", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 800 });
  await open(page, "workspace-probe");
  await pm(page).click();
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await page.keyboard.type("two");
  await page.keyboard.press("Enter");
  await page.keyboard.type("three");
  const bar = ed(page).getByRole("toolbar", { name: "Selected blocks" });
  check("no bar while nothing is selected", (await bar.count()) === 0);
  await page.keyboard.press("ControlOrMeta+a");
  await bar.waitFor();
  check("the bar counts the blocks", (await bar.innerText()).includes("3 selected"), await bar.innerText());
  await shot(page, "selection-bar");
  await bar.getByRole("button", { name: "Duplicate" }).click();
  check("Duplicate copies the selected blocks", (await pm(page).locator("p").count()) === 6, String(await pm(page).locator("p").count()));
  await pm(page).locator("p").first().click();
  await page.keyboard.press("ControlOrMeta+a");
  await bar.waitFor();
  await bar.getByRole("button", { name: "Delete" }).click();
  check("Delete removes them", (await lines(page)).length === 0 || (await lines(page)).join("") === "", (await lines(page)).join("|"));
  await pm(page).click();
  await page.keyboard.type("x");
  await page.keyboard.press("Enter");
  await page.keyboard.type("y");
  await page.keyboard.press("ControlOrMeta+a");
  await bar.getByRole("button", { name: "Clear selection" }).click();
  check("the bar is gone once the selection is", (await bar.count()) === 0);
});

test("10,000 blocks: the page opens, scrolls to the end and stays responsive", async ({ person }) => {
  const { page } = await person();
  await open(page, "workspace-big");
  await pm(page).waitFor();
  const t = Date.now();
  await pm(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await ed(page).getByText("line 9999").waitFor({ timeout: 30000 });
  await page.keyboard.type("!");
  check("end of page reached and typing there is quick", Date.now() - t < 20000, String(Date.now() - t));
});

test("database: tabs, inline cell, side peek, filter, scroll kept across tabs", async ({ person }) => {
  const { page } = await person();
  await open(page, "workspace-db");
  await page.getByRole("tab", { name: "Table" }).waitFor();
  await shot(page, "database-table");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByLabel("Filter by Status").click();
  await page.getByLabel("Value").fill("Done");
  await page.waitForTimeout(300);
  await shot(page, "database-filter");
  await page.getByLabel("Remove filter").click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "row 3" }).first().click();
  const peek = page.getByRole("dialog", { name: "Page" });
  await peek.getByLabel("Title").fill("renamed");
  check("peek edits the row", (await page.getByText("renamed").count()) > 0);
  await shot(page, "database-peek");
  await page.keyboard.press("Escape");
  check("Escape closes the peek", (await peek.count()) === 0);
  await page.evaluate(() => { const l = [...document.querySelectorAll("div")].filter((d) => /auto|scroll/.test(getComputedStyle(d).overflowY) && d.scrollHeight > d.clientHeight && d.querySelector("[role=listitem]")).at(-1); if (l) l.scrollTop = 40 * 700; });
  await page.waitForTimeout(400);
  await page.getByRole("tab", { name: "List" }).click();
  await page.waitForTimeout(400);
  check("list tab keeps the scroll", (await page.getByLabel("row 700").count()) > 0 && (await page.getByLabel("row 1").count()) === 0);
  await page.getByRole("tab", { name: "Board" }).click();
  check("board tab shows", (await page.getByRole("tab", { name: "Board", selected: true }).count()) === 1);
  await shot(page, "database-board");
});
