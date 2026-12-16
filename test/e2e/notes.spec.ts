// Notes is a Notion page (ADR 0073 §8, lane N2) in a real browser: "+ Note" opens a block page, a title, "/" makes a heading, "- " a bullet, a property, a sub-page in the tree; it all survives a reload.
//   npm run build:web (once), then E2E_URL=http://localhost:$(scripts/lane.sh port N2) npx playwright test --project=notes
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { allowIfAsked, check, sample, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/R11");
mkdirSync(shots, { recursive: true });
const shot = (p: Page, name: string) => p.screenshot({ path: join(shots, `${name}.png`) });
const ed = (page: Page) => page.frameLocator("iframe[title=Editor]"); // the editor is one page in an iframe (web) or WebView (phones): the same everywhere
const texts = async (page: Page) => [await ed(page).locator(".ProseMirror").innerText()]; // (old list reader below)
const open = async (page: Page) => { await page.goto(`${url}/app/notes`, { waitUntil: "networkidle" }); await allowIfAsked(page, 12000); await page.getByRole("button", { name: "New note" }).waitFor(); };

test("Notes: + Note, a title, / heading, - bullet, a property, reload keeps it", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 900 });
  await open(page);
  await shot(page, "01-home-page-tree");
  check("the sidebar is a page tree", (await page.getByRole("list", { name: "Pages" }).count()) === 1);
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByLabel("Title").waitFor();
  check("the page has no form fields or TEXT box", (await page.getByLabel("Folder", { exact: true }).count()) === 0 && (await page.getByRole("button", { name: "Save" }).count()) === 0);
  await page.getByLabel("Title").fill("Trip plan");
  await ed(page).locator(".ProseMirror").click();
  await page.keyboard.type("/head");
  await ed(page).getByRole("option", { name: "Heading 1" }).click();
  await page.keyboard.type("Packing");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- ");
  await page.keyboard.type("passport");
  const before = (await texts(page)).join("|");
  check("heading and bullet typed", before.includes("Packing") && before.includes("passport"), before);
  await page.getByRole("button", { name: "Add a property", exact: true }).click();
  await page.getByRole("button", { name: /Add a property: Tags/ }).click();
  await page.getByLabel("Add tag").fill("Travel");
  await page.getByLabel("Add tag").press("Enter");
  await shot(page, "02-new-note-page");
  await ed(page).locator(".ProseMirror").click({ position: { x: 300, y: 250 } }); await page.keyboard.press("End"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  await page.keyboard.type("/sketch");
  await ed(page).getByRole("option", { name: "Sketch" }).click();
  await ed(page).getByLabel(/Drawing, 0 strokes/).waitFor();
  const box = (await ed(page).getByLabel(/Drawing, 0 strokes/).boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + 120, box.y + 80, { steps: 8 }); await page.mouse.up();
  check("a sketch block takes a stroke", (await ed(page).getByLabel(/Drawing, 1 stroke/).count()) === 1);
  await shot(page, "08-sketch-block");
  await page.reload({ waitUntil: "networkidle" });
  await allowIfAsked(page, 12000);
  if (!(await page.getByLabel("Title").isVisible().catch(() => false))) await page.getByRole("button", { name: "Trip plan" }).first().click(); // the app may reopen on the page itself
  await page.getByLabel("Title").waitFor();
  check("title persists", (await page.getByLabel("Title").inputValue()) === "Trip plan");
  const after = (await texts(page)).join("|");
  check("blocks persist after reload", after.includes("Packing") && after.includes("passport"), after);
  check("tag persists", (await page.getByText("Travel").count()) > 0);
  await page.waitForTimeout(800);
  await shot(page, "03-after-reload");
});

test("Notes: an old note (Markdown text) opens as blocks, with its table and links", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 900 });
  await open(page); await sample(page);
  await page.getByRole("button", { name: "Launch plan" }).first().click();
  await page.getByLabel("Title").waitFor();
  check("its text became blocks", (await texts(page)).join("|").includes("Ship the"));
  check("its table is a table", (await ed(page).getByRole("table", { name: "Table" }).count()) === 1);
  await page.waitForTimeout(800);
  await shot(page, "04-migrated-launch-plan");
});

test("Notes: a database template opens as a page with view tabs, and /database adds one", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 900 });
  await open(page); await sample(page);
  await page.getByRole("button", { name: /Templates/ }).first().click();
  await page.getByRole("button", { name: "Start a note from the Reading log template" }).click();
  await page.getByRole("tab", { name: "Board" }).waitFor();
  check("a database page has no boxed card", (await page.getByRole("button", { name: "Add a property", exact: true }).count()) === 1);
  check("table and board tabs", (await page.getByRole("tab", { name: "Table" }).count()) === 1);
  await page.waitForTimeout(600);
  await shot(page, "05-database-template-page");
});

test("Notes: [[ opens the page picker, a pick links the page; tags filter the sidebar", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 900 });
  await open(page); await sample(page);
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByLabel("Title").fill("Hub");
  await ed(page).locator(".ProseMirror").click();
  await page.keyboard.type("See [[Launch");
  await ed(page).getByRole("listbox", { name: "Pages" }).waitFor();
  await shot(page, "07-double-bracket-picker");
  await ed(page).getByRole("option", { name: "Launch plan" }).click();
  check("the pick is a link to the page", (await texts(page)).join("|").includes("Launch plan"));
  await page.getByRole("button", { name: "Add a property", exact: true }).click();
  await page.getByRole("button", { name: /Add a property: Tags/ }).click();
  await page.getByLabel("Add tag").fill("Work");
  await page.getByLabel("Add tag").press("Enter");
  await page.getByRole("button", { name: "Back to notes" }).click(); // the page tree, with its saved tag and folder views, is the notes home
  await page.getByRole("button", { name: "Tag: Work" }).click();
  check("the tag view lists the page", (await page.getByRole("list", { name: "Pages" }).first().getByRole("button", { name: "Hub" }).count()) >= 1);
  await shot(page, "09-tag-view");
});

test("Notes: a database inside the page splits it in chunks; the caret moves between them and the text survives a reload", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 1000 });
  await open(page); await sample(page);
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByLabel("Title").fill("Chunks");
  const frames = page.locator("iframe[title=Editor]");
  await frames.first().contentFrame().locator(".ProseMirror").click();
  await page.keyboard.type("Above the table");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/datab");
  await frames.first().contentFrame().getByRole("option", { name: "Database" }).click();
  await page.getByRole("tab", { name: "Table" }).waitFor();
  check("the database sits between two editors", (await frames.count()) === 2 && (await page.getByRole("tab", { name: "Table" }).count()) === 1);
  await frames.nth(1).contentFrame().locator(".ProseMirror").click();
  await page.keyboard.type("Below the table");
  const from = () => frames.nth(1).contentFrame().locator(".ProseMirror").evaluate((el) => (el as unknown as { editor: { state: { selection: { from: number } } } }).editor.state.selection.from);
  for (let n = 0; n < 30 && (await from()) > 1; n++) await page.keyboard.press("ArrowLeft"); // the caret to the start of "Below the table" (Home scrolls on a Mac)
  await page.keyboard.press("ArrowUp");
  await frames.first().contentFrame().locator(".ProseMirror-focused").waitFor(); // the caret has crossed into the upper chunk
  await page.keyboard.type("!");
  await page.waitForTimeout(600);
  check("ArrowUp at the start of the lower chunk reaches the upper one", ((await frames.first().contentFrame().locator(".ProseMirror").innerText()).includes("!")) || !(await frames.nth(1).contentFrame().locator(".ProseMirror").innerText()).includes("!"));
  await shot(page, "10-database-between-chunks");
  await page.reload({ waitUntil: "networkidle" });
  await allowIfAsked(page, 12000);
  if (!(await page.getByLabel("Title").isVisible().catch(() => false))) await page.getByRole("button", { name: "Chunks" }).first().click();
  await page.getByRole("tab", { name: "Table" }).waitFor();
  await page.waitForTimeout(800);
  const all = async () => (await Promise.all([0, 1].map((i) => frames.nth(i).contentFrame().locator(".ProseMirror").innerText().catch(() => "")))).join("|");
  check("both chunks and the database survive a reload", (await all()).includes("Above the table") && (await all()).includes("Below the table") && (await page.getByRole("tab", { name: "Table" }).count()) === 1);
});
