// Notes is a Notion page (ADR 0073 §8, lane N2) in a real browser: "+ Note" opens a block page, a title, "/" makes a heading, "- " a bullet, a property, a sub-page in the tree; it all survives a reload.
//   npm run build:web (once), then E2E_URL=http://localhost:$(scripts/lane.sh port N2) npx playwright test --project=notes
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fromSlash, make } from "../../packages/blocks/editor";
import { allowIfAsked, check, sample, test, url } from "./fixtures";
import { squeezed } from "./squeezed";

const shots = join(homedir(), ".cache/utopia-shots/R11");
mkdirSync(shots, { recursive: true });
const shot = (p: Page, name: string) => p.screenshot({ path: join(shots, `${name}.png`) });
const ed = (page: Page) => page.frameLocator("iframe[title=Editor]"); // the editor is one page in an iframe (web) or WebView (phones): the same everywhere
const texts = async (page: Page) => [await ed(page).locator(".ProseMirror").innerText()]; // (old list reader below)
const open = async (page: Page) => { await page.goto(`${url}/app/notes`, { waitUntil: "networkidle" }); await allowIfAsked(page, 12000); await page.getByRole("button", { name: "New note" }).first().waitFor(); };

test("Notes: + Note, a title, / heading, - bullet, a property, reload keeps it", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 900 });
  await open(page);
  await shot(page, "01-home-page-tree");
  check("the sidebar is a page tree", (await page.getByRole("list", { name: "Pages" }).count()) === 1);
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").waitFor();
  check("the page has no form fields or TEXT box", (await page.getByLabel("Folder", { exact: true }).count()) === 0 && (await page.getByRole("button", { name: "Save" }).count()) === 0);
  await page.getByLabel("Title").fill("Trip plan");
  await ed(page).locator(".ProseMirror").click();
  await page.keyboard.type("/head");
  await ed(page).getByRole("option", { name: /^Heading 1/ }).click();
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
  await ed(page).locator(".ProseMirror").click({ position: { x: 300, y: 150 } }); await page.keyboard.press("End"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  await page.keyboard.type("/sketch");
  await ed(page).getByRole("option", { name: /^Drawing/ }).click();
  await ed(page).getByLabel(/Drawing, 0 strokes/).waitFor();
  await ed(page).getByLabel(/Drawing, 0 strokes/).scrollIntoViewIfNeeded(); await page.waitForTimeout(600); // the page grows to hold the new block: measure once it stands still
  const box = (await ed(page).getByLabel(/Drawing, 0 strokes/).boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + 120, box.y + 80, { steps: 8 }); await page.mouse.up();
  await expect(ed(page).getByLabel(/Drawing, 1 stroke/), "a sketch block takes a stroke").toHaveCount(1);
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
  check("its table is a table", (await ed(page).getByRole("table").count()) === 1);
  await page.waitForTimeout(800);
  await shot(page, "04-migrated-launch-plan");
});

test("Notes: a database template opens as a page with view tabs", async ({ person }) => {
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
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").fill("Hub");
  await ed(page).locator(".ProseMirror").click();
  await page.keyboard.type("See [[Launch");
  await ed(page).getByRole("listbox").waitFor();
  await shot(page, "07-double-bracket-picker");
  await ed(page).getByRole("option", { name: "Launch plan" }).click();
  check("the pick is a link to the page, the typed [[ gone", (await ed(page).getByRole("link", { name: "Launch plan" }).count()) === 1 && !(await texts(page)).join("|").includes("[["), (await texts(page)).join("|"));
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
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").fill("Chunks");
  const frames = page.locator("iframe[title=Editor]");
  await frames.first().contentFrame().locator(".ProseMirror").click();
  await page.keyboard.type("Above the table");
  await page.waitForTimeout(1500);
  await page.keyboard.type("/datab");
  await ed(page).getByRole("option", { name: /^Database/ }).click();
  await page.getByRole("tab", { name: "Table" }).waitFor();
  check("the database sits between two editors", (await frames.count()) === 2 && (await page.getByRole("tab", { name: "Table" }).count()) === 1);
  await frames.nth(1).contentFrame().locator(".ProseMirror").click();
  await page.keyboard.type("Below the table");
  await expect(frames.nth(1).contentFrame().locator(".ProseMirror")).toHaveText("Below the table");
  const at = () => frames.nth(1).contentFrame().locator(".ProseMirror").evaluate((el) => (el as unknown as { editor: { state: { selection: { $from: { parentOffset: number } } } } }).editor.state.selection.$from.parentOffset);
  for (let n = await at(); n > 0; n--) { await page.keyboard.press("ArrowLeft"); await expect.poll(at).toBe(n - 1); } // the caret to the start (Home scrolls on a Mac), one step at a time: the editor learns of the caret a moment after the key
  await page.keyboard.press("ArrowUp");
  await frames.first().contentFrame().locator(".ProseMirror-focused").waitFor(); // the caret has crossed into the upper chunk
  await page.keyboard.type("!");
  await expect(frames.first().contentFrame().locator(".ProseMirror"), "ArrowUp at the start of the lower chunk reaches the end of the upper one").toHaveText("Above the table!");
  await page.waitForTimeout(600);
  await shot(page, "10-database-between-chunks");
  await page.reload({ waitUntil: "networkidle" });
  await allowIfAsked(page, 12000);
  if (!(await page.getByLabel("Title").isVisible().catch(() => false))) await page.getByRole("button", { name: "Chunks" }).first().click();
  await page.getByRole("tab", { name: "Table" }).waitFor();
  await page.waitForTimeout(800);
  const all = async () => (await Promise.all([0, 1].map((i) => frames.nth(i).contentFrame().locator(".ProseMirror").innerText().catch(() => "")))).join("|");
  check("both chunks and the database survive a reload", (await all()).includes("Above the table") && (await all()).includes("Below the table") && (await page.getByRole("tab", { name: "Table" }).count()) === 1);
});

test("Notes: the editor grows with its text, arrows move the caret, the / menu is navigable and unclipped, one back arrow, cover and icon", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1100, height: 700 });
  await open(page);
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").fill("Keys");
  const pm = ed(page).locator(".ProseMirror");
  await pm.click();
  for (let i = 1; i <= 30; i++) { await page.keyboard.type(`line ${i}`); if (i < 30) await page.keyboard.press("Enter"); }
  const f = page.locator("iframe[title=Editor]"); await page.waitForTimeout(800);
  await expect.poll(async () => (await f.boundingBox())!.height - (await pm.evaluate((e) => e.getBoundingClientRect().height)), { timeout: 20000 }).toBeGreaterThanOrEqual(-1); // the iframe follows its text
  const h = (await f.boundingBox())!.height, sc = await ed(page).locator("html").evaluate((e) => [e.scrollHeight, e.clientHeight, Math.round(document.querySelector(".ProseMirror")!.getBoundingClientRect().height), document.body.scrollHeight, document.querySelectorAll(".menu").length]);
  check("the editor is taller than the old 360px box and has no inner scroll", h > 700 && sc[0] <= sc[1] + 1, `${h} ${sc}`);
  const caret = () => pm.evaluate(() => { const s = getSelection()!; return `${s.anchorNode?.textContent}|${s.anchorOffset}`; });
  await page.keyboard.press("ArrowUp");
  check("ArrowUp moves to the previous block", (await caret()).startsWith("line 29"), await caret());
  await page.keyboard.press("ArrowDown");
  check("ArrowDown moves back", (await caret()).startsWith("line 30"), await caret());
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowLeft");
  check("ArrowLeft at block start goes to the end of the previous block", (await caret()).startsWith("line 29|7"), await caret());
  await page.keyboard.press("ArrowRight");
  check("ArrowRight crosses into the next block", (await caret()).startsWith("line 30|0"), await caret());
  await page.keyboard.press("Backspace");
  check("Backspace at block start merges with the previous block", (await pm.locator("p").count()) === 29 && (await pm.innerText()).includes("line 29line 30"));
  await page.keyboard.press("Enter");
  check("Enter splits the block", (await pm.locator("p").count()) === 30);
  for (let i = 0; i < 45; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter"); await page.keyboard.type("/");
  const menu = ed(page).getByRole("listbox");
  await menu.waitFor();
  await page.keyboard.press("ArrowDown");
  check("the / menu selection follows the arrow keys", (await menu.getByRole("option", { selected: true }).innerText()).startsWith("Heading 2"));
  const mb = (await menu.boundingBox())!, fb = (await f.boundingBox())!;
  check("the menu is not clipped by the editor", mb.y + mb.height <= fb.y + fb.height + 1, `${mb.y + mb.height} ${fb.y + fb.height}`);
  await page.keyboard.press("Enter");
  await expect(pm.locator("h2"), "Enter picks the item").toHaveCount(1); await expect(menu).toHaveCount(0);
  await page.keyboard.type("/"); await menu.waitFor(); await page.keyboard.press("Escape");
  await expect(menu, "Escape closes the menu").toHaveCount(0);
  check("the page has one way back to the notes", (await page.getByRole("button", { name: "Back to notes" }).count()) === 1); // the bar's arrow, when there is one, leaves the app
  await page.getByRole("button", { name: "Add cover" }).first().click();
  const cover = page.getByLabel("Cover", { exact: true }).first();
  const cb = (await cover.boundingBox())!;
  check("the cover is about 200px tall and wider than the text column", cb.height >= 190 && cb.height <= 210 && Math.abs(cb.width - (await page.getByLabel("Page", { exact: true }).boundingBox())!.width) < 2, `${cb.width}x${cb.height}`);
  await page.getByRole("menuitem", { name: "Ocean" }).click();
  check("the cover picker is a dialog; Esc closes it", (await page.getByRole("dialog", { name: "Cover" }).count()) === 1 && (await page.keyboard.press("Escape"), await page.getByRole("dialog", { name: "Cover" }).count()) === 0);
  await page.getByRole("button", { name: "Add icon" }).click();
  await page.getByRole("menuitem", { name: "💡" }).click();
  const ib = (await page.getByRole("button", { name: "Icon", exact: true }).boundingBox())!;
  const xs = [(await page.getByRole("button", { name: "Icon", exact: true }).boundingBox())!.x, (await page.getByLabel("Title").boundingBox())!.x, (await f.boundingBox())!.x + 40];
  check("icon, title and body share one left edge", Math.max(...xs) - Math.min(...xs) < 2, xs.join(" "));
  check("the icon is large and overlaps the cover's bottom edge", ib.height >= 60 && ib.y < cb.y + cb.height, `${ib.y} ${cb.y + cb.height}`);
  if (process.env.R94_SHOTS) for (const [n, w, hh] of [["phone", 390, 844], ["landscape", 844, 390], ["desktop", 1440, 900]] as const) { // proof shots: top of the page (cover, icon), then the / menu at the end of 30 lines
    await page.setViewportSize({ width: w, height: hh }); await page.waitForTimeout(600);
    await page.getByLabel("Add cover").or(page.getByLabel("Cover", { exact: true }).first()).first().scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
    await page.screenshot({ path: join(process.env.R94_SHOTS, `${n}-top.png`) });
    await page.getByRole("button", { name: "Edit cover" }).click(); await page.waitForTimeout(300); await page.screenshot({ path: join(process.env.R94_SHOTS, `${n}-picker.png`) }); await page.keyboard.press("Escape");
    await pm.locator("p").last().click(); for (let i = 0; i < 45; i++) await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await page.keyboard.type("/"); await menu.waitFor(); await page.waitForTimeout(400);
    await page.screenshot({ path: join(process.env.R94_SHOTS, `${n}-slash.png`) });
    await page.keyboard.press("Escape"); await page.keyboard.press("Backspace");
  }
});

for (const [size, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) test(`Notes: a database in a note keeps its rows when a line comes in above it, and one inside a toggle opens (${size})`, async ({ person }) => { // BROWSER-46
  const { page } = await person({ viewport });
  const table = (name: string) => page.getByRole("tab", { name, exact: true }), text = (i: number) => page.locator("iframe[title=Editor]").nth(i).contentFrame().locator(".ProseMirror");
  type Saved = { title: string; children: { type: string; children?: Saved["children"]; child_database?: { database: { rows: unknown[] } } }[] };
  const saved = () => page.evaluate(() => (JSON.parse(localStorage.getItem("utopia:data:notes") ?? "{}").pages ?? []) as Saved[]);
  const trip = async () => (await saved()).find((n) => n.title === "Trip")?.children ?? [];
  const rows = (b: Saved["children"]) => b.find((x) => x.type === "child_database")?.child_database?.database.rows.length ?? 0;
  const addRow = async (name: string) => {
    await page.getByRole("button", { name: "New", exact: true }).click();
    const side = page.getByRole("dialog").last(), row = side.getByLabel("Title", { exact: true }); // exact: the table behind has "Edit title" buttons; the row opens at the side, inside the note or over it
    await row.fill(name); await side.getByRole("button", { name: "Close" }).click(); await expect(row).toHaveCount(0);
    await expect(page.getByText(name, { exact: true }).first(), `the row "${name}" shows`).toBeVisible();
  };
  const reads = async (where: string) => { // nothing cut off, nothing squeezed
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${where}: the page isn't wider than the screen`, wide <= 0, `${wide}px`);
    for (const b of [table("Table"), table("Board"), table("List"), page.getByRole("button", { name: "New", exact: true })]) {
      await b.scrollIntoViewIfNeeded(); const r = (await b.boundingBox())!;
      check(`${where}: ${await b.innerText()} stands whole on the screen`, r.x >= 0 && r.x + r.width <= viewport.width && r.y >= 0 && r.y + r.height <= viewport.height, JSON.stringify(r));
    }
    expect.soft(await page.evaluate(squeezed, 0), `${where}: no squeezed words`).toEqual([]);
  };
  await open(page);
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").fill("Trip");
  await text(0).click(); await page.keyboard.type("Things to pack");
  await page.keyboard.type("/datab"); await ed(page).getByRole("option", { name: /^Database/ }).click();
  await table("Table").waitFor();
  await text(1).click(); await page.keyboard.type("Leave at eight");
  await addRow("Tent");
  await text(0).click(); await page.keyboard.press("End"); await page.keyboard.press("Enter"); await page.keyboard.type("Ask Sam for the stove");
  await expect.poll(async () => (await trip()).findIndex((b) => b.type === "child_database"), { message: "the line above has moved the database down" }).toBe(2);
  await addRow("Stove");
  await expect.poll(async () => rows(await trip()), { message: "both rows are in this note's database" }).toBe(2);
  await expect(page.getByText("Tent", { exact: true }).first()).toBeVisible();
  await expect(text(0)).toContainText("Things to pack"); await expect(text(0)).toContainText("Ask Sam for the stove"); await expect(text(1)).toHaveText("Leave at eight");
  check("no other note got a database", (await saved()).every((n) => n.title === "Trip" || !JSON.stringify(n.children ?? []).includes("Stove")));
  await reads("a database in a note"); await shot(page, `11-database-${size}`);
  await table("Board").click(); await expect(page.getByText("Stove", { exact: true }).first()).toBeVisible();

  // Only an import brings a database inside a toggle, so one is put into the saved note
  await page.goto(`${url}/find`, { waitUntil: "networkidle" });
  const inside = fromSlash("database", (s) => s) as unknown as { child_database: { title: string } }; inside.child_database.title = "Meals";
  await page.evaluate((toggle) => {
    const key = "utopia:data:notes", d = JSON.parse(localStorage.getItem(key)!), note = d.pages.find((n: { title: string }) => n.title === "Trip");
    note.children = [toggle]; localStorage.setItem(key, JSON.stringify(d));
  }, { ...make("toggle", "Food"), children: [inside], has_children: true });
  await page.goto(`${url}/app/notes`, { waitUntil: "networkidle" }); await allowIfAsked(page, 12000);
  if (!(await page.getByLabel("Title").isVisible())) await page.getByRole("button", { name: "Trip" }).first().click();
  const card = ed(page).getByRole("button", { name: /Meals/ });
  if (!(await card.isVisible())) await ed(page).locator(".bn-toggle-button").click(); // a toggle starts folded
  await card.click();
  const over = page.getByRole("dialog", { name: "Database" }); await over.waitFor();
  await reads("a database from inside a toggle"); await shot(page, `12-database-in-toggle-${size}`);
  await addRow("Soup");
  await expect.poll(async () => rows((await trip())[0]?.children ?? []), { message: "the row is in the toggle's database" }).toBe(1);
  await over.getByRole("button", { name: "Close" }).first().click(); await expect(over).toHaveCount(0);
  await expect(card).toBeVisible();
});
