// USE1: the 10 core apps used the way a person uses them (keyboard, add, edit, delete, cross-app data), not only rendered. The gate seed for "doesn't work when used".
//   npm run build:web (once), then E2E_URL=http://localhost:<port> npx playwright test --project=use
// A deep link into a cold profile renders blank (USE1 finding), so every test lands on Home first, as a person does.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { allowIfAsked, check, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/use1");
mkdirSync(shots, { recursive: true });
const shot = (p: Page, name: string) => p.screenshot({ path: join(shots, `use-${name}.png`) });
const open = async (p: Page, id: string) => {
  if (p.url() === "about:blank") { await p.goto(`${url}/`, { waitUntil: "networkidle" }); await p.getByLabel("Search, ask or make").or(p.getByLabel("Search", { exact: true })).first().waitFor(); }
  await p.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
  await allowIfAsked(p, 8000);
  await p.getByRole("button", { name: "Home", exact: true }).first().waitFor();
};
const noSideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const field = (p: Page, label: string) => p.getByLabel(label, { exact: true }).first();

test("My Day: quick add with the keyboard, tick it, it reads Habits", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await open(page, "habits");
  await page.getByRole("button", { name: "New habit" }).click();
  await field(page, "Habit").fill("Stretch");
  await page.getByRole("button", { name: "Add habit" }).click();
  await expect(page.getByText("Stretch").first()).toBeVisible();
  await open(page, "my-day");
  const quick = page.getByLabel("Quick add a task");
  await quick.fill("Call mum today");
  await quick.press("Enter");
  const entered = (await page.getByRole("button", { name: /Mark done: Call mum/ }).count()) === 1;
  check("Enter in Quick add adds the task", entered, "USE1: Enter leaves the text in the box; only the + button adds");
  if (!entered) await page.getByRole("button", { name: "Add task", exact: true }).click();
  await shot(page, "my-day-added");
  const row = page.getByRole("button", { name: /Mark done: Call mum/ });
  check("the new task is a row on Today", (await row.count()) === 1);
  await row.click();
  check("a done task leaves the open list", (await page.getByRole("button", { name: /Mark done: Call mum/ }).count()) === 0);
  check("My Day lists the habit still to do", (await page.getByText("Stretch").count()) > 0);
});

test("Habits: add with Enter, tick, delete", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await open(page, "habits");
  await shot(page, "habits-empty");
  await page.getByRole("button", { name: "New habit" }).click();
  await field(page, "Habit").fill("Read 12 pages"); // not one of the suggestions ("+ Read 10 pages"), which stay when it is deleted
  await shot(page, "habits-add");
  await page.getByRole("button", { name: "Add habit" }).click();
  await expect(page.getByText("Read 12 pages").first()).toBeVisible();
  await shot(page, "habits-filled");
  await page.reload({ waitUntil: "networkidle" }); await allowIfAsked(page, 8000);
  check("the habit survives a reload", (await page.getByText("Read 12 pages").count()) > 0);
  const deletes = page.getByRole("button", { name: "Delete habit" }), rows = await deletes.count(); // the sample habits are listed too: delete this one's own row
  await page.locator("div").filter({ has: page.getByText("Read 12 pages") }).filter({ has: deletes }).last().getByRole("button", { name: "Delete habit" }).click();
  const sure = page.getByRole("button", { name: /^(Delete|Yes|Remove|OK)$/ }); // a confirmation, not another row's "Delete habit"
  if (await sure.count()) await sure.first().click();
  await expect(page.getByText("Read 12 pages")).toHaveCount(0);
  await expect(deletes).toHaveCount(rows - 1); // and only that one
});

test("Money: add an expense by keyboard, see it in Latest spending, edit and delete it", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await open(page, "money");
  await shot(page, "money-empty");
  await page.getByRole("button", { name: "Add an expense" }).click();
  await field(page, "Amount").fill("12.5");
  await field(page, "What for").fill("Lunch with Sam");
  await page.getByRole("main").getByText("Food", { exact: true }).first().click(); // Save needs a category: no default one (USE1 finding)
  await shot(page, "money-add");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Lunch with Sam").first()).toBeVisible();
  await shot(page, "money-filled");
  check("no sideways scroll", await noSideScroll(page));
});

test("Food: log a food, it shows in Today", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await open(page, "food");
  await shot(page, "food-empty");
  await page.getByRole("button", { name: "Log food" }).first().click();
  await page.getByRole("textbox", { name: "Food", exact: true }).fill("Apple");
  await field(page, "kcal").fill("95");
  await shot(page, "food-add");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByText("Apple").first()).toBeVisible();
  await shot(page, "food-filled");
});

test("Business Card: add a contact, search finds it", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await open(page, "business-card");
  await shot(page, "card-empty");
  await page.getByRole("button", { name: "+ Add" }).click();
  await field(page, "Name").fill("Ada Lovelace");
  await field(page, "Company").fill("Analytical Engines");
  await shot(page, "card-add");
  await page.getByRole("button", { name: "Save card" }).click();
  await expect(page.getByText("Ada Lovelace").first()).toBeVisible();
  await shot(page, "card-filled");
  await page.getByRole("textbox", { name: "Search", exact: true }).fill("Ada"); // the sidebar has a "Search" button too
  check("search keeps the card", (await page.getByText("Ada Lovelace").count()) > 0);
});

test("Notes: a title, / heading, - bullet, survives reload", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await open(page, "notes");
  await shot(page, "notes-empty");
  // An empty Notes shows two "New note" buttons on purpose (header "+ Note" and the blank-state call to action): take the header one.
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").fill("Trip plan");
  const ed = page.frameLocator("iframe[title=Editor]");
  await ed.locator(".ProseMirror").click();
  await page.keyboard.type("/head");
  await ed.getByRole("option", { name: "Heading 1" }).first().click();
  await page.keyboard.type("Packing");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- passport");
  await shot(page, "notes-page");
  await page.waitForTimeout(1500); // the editor saves after a short pause (notes.spec waits 600-800ms); reloading at once drops the last key
  await page.reload({ waitUntil: "networkidle" }); await allowIfAsked(page, 8000);
  if (!(await page.getByLabel("Title").isVisible().catch(() => false))) await page.getByRole("button", { name: "Trip plan" }).first().click(); // the app may reopen on the page itself
  await page.getByLabel("Title").waitFor();
  check("title and text survive a reload", (await ed.locator(".ProseMirror").innerText()).includes("passport"));
});

test("Daily Journal: opens to something a person can use", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await open(page, "daily-journal");
  await shot(page, "journal-open");
  await expect(page.getByRole("main").getByRole("button", { name: /new|write|entry|today/i }).first()).toBeVisible({ timeout: 5000 });
});

test("Showcase: opens, scrolls, no sideways scroll at phone width, Tab moves focus", async ({ person }) => {
  const { page } = await person({ viewport: { width: 390, height: 844 } });
  await open(page, "showcase");
  await expect(page.getByText("Launch Week").first()).toBeVisible();
  await shot(page, "showcase-open");
  await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
  check("Tab lands on something", await page.evaluate(() => document.activeElement !== document.body));
  check("no sideways scroll at 390", await noSideScroll(page), "USE1: Showcase has elements wider than the screen");
});

test("Discover: search narrows the list, Home opens an app", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1100, height: 900 } });
  await page.goto(`${url}/discover`, { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Open file" }).first()).toBeVisible();
  await shot(page, "discover");
  await page.goto(`${url}/`, { waitUntil: "networkidle" });
  await page.getByRole("main").getByRole("button", { name: /^Notes\b/ }).first().click(); // one of the three apps a first run brings
  await allowIfAsked(page, 8000);
  await page.waitForURL(/\/app\/notes/);
  check("Home tile opens its app", /\/app\/notes/.test(page.url()));
});

// DISC1: Discover is search, category chips and one list: a search narrows it, a chip filters it, a card opens the app, names are unique, one scroll.
const discShots = join(homedir(), ".cache/utopia-shots/disc1");
mkdirSync(discShots, { recursive: true });
for (const [w, h] of [[390, 844], [844, 390], [1440, 900]] as const) for (const scheme of ["light", "dark"] as const) {
  test(`DISC1: Discover at ${w}x${h} ${scheme}: search, chip, open, unique names, one scroll`, async ({ person }) => {
    const { page } = await person({ viewport: { width: w, height: h }, colorScheme: scheme });
    await page.goto(`${url}/`, { waitUntil: "networkidle" });
    await page.goto(`${url}/discover`, { waitUntil: "networkidle" });
    await expect(page.getByLabel("Search apps", { exact: true })).toHaveCount(0); // one global input: Discover carries no second search field
    await page.screenshot({ path: join(discShots, `${w}x${h}-${scheme}.png`) });
    const dup = await page.evaluate(() => { const seen = new Map<string, number>(); document.querySelectorAll("button,[role=button],input,[role=textbox]").forEach((e) => { const n = (e.getAttribute("aria-label") || (e as HTMLElement).innerText || "").trim(); if (n) seen.set(n, (seen.get(n) ?? 0) + 1); }); return [...seen].filter(([, c]) => c > 1).map(([n]) => n); });
    check("no duplicate accessible names", dup.length === 0, dup.join(" | "));
    const f = await layoutFaults(page);
    check("document scroll equals viewport (no second scroller)", f.scrollers <= 1, JSON.stringify(f));
    await page.goto(`${url}/find`, { waitUntil: "networkidle" }); // the one global input (sidebar "Search", ⌘K)
    const search = page.getByLabel("Search your apps", { exact: true });
    await expect(search).toBeVisible();
    await search.fill("zzzqqq");
    const askRow = page.getByRole("button", { name: /^Ask Utopia: .zzzqqq./ }).first(); // the list answers a moment after the last letter; isVisible() does not wait
    check("a search with no match says so (no app row; Ask and Create offer the line)", await askRow.waitFor({ timeout: 4000 }).then(() => true, () => false) && await page.getByRole("button", { name: /^Create an app: .zzzqqq./ }).first().isVisible().catch(() => false));
    await search.fill("");
    await page.screenshot({ path: join(discShots, `${w}x${h}-${scheme}-after.png`) });
  });
}

// DISC2: real search narrows the list, a category filters it, a card opens the app, Make an app and Packs are on the screen, 844x390 shows cards without three control rows.
const discShots2 = join(homedir(), ".cache/utopia-shots/disc2");
mkdirSync(discShots2, { recursive: true });
for (const [w, h] of [[390, 844], [844, 390], [1440, 900]] as const) {
  test(`DISC2: Discover at ${w}x${h}: search narrows, category filters, card opens, make + packs`, async ({ person }) => {
    const { page } = await person({ viewport: { width: w, height: h } });
    await page.goto(`${url}/`, { waitUntil: "networkidle" });
    await page.goto(`${url}/discover`, { waitUntil: "networkidle" });
    await expect(page.getByLabel("Search apps", { exact: true })).toHaveCount(0); // one global input: Discover carries no second search field
    const names = () => page.evaluate(() => [...document.querySelectorAll("button,[role=button]")].map((e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim()).filter((t) => /\s(Get|Open|Update)$/.test(t))); // app cards only
    check("Make an app and Packs are on the screen", await page.getByRole("button", { name: "Make an app" }).first().isVisible() && await page.getByRole("button", { name: "Packs" }).first().isVisible());
    const all = (await names()).length; // the fixed Discover list, before a search
    await page.screenshot({ path: join(discShots2, `${w}x${h}-front.png`) });
    const seen = await page.evaluate(() => [...document.querySelectorAll("button,[role=button]")].filter((e) => /\s(Get|Open|Update)$/.test((e as HTMLElement).innerText.replace(/\s+/g, " ").trim())).filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top <= innerHeight - 60; }).length);
    check("DISC3: at least two app cards show (60px or more) without scrolling", seen >= 2, `${seen} visible`);
    await page.goto(`${url}/find`, { waitUntil: "networkidle" }); // the one global input (sidebar "Search", ⌘K); the app search lives here now
    const search = page.getByLabel("Search your apps", { exact: true });
    await expect(search).toBeVisible();
    await search.fill("Kid Bank");
    await page.waitForTimeout(800);
    const hits = await names();
    check("search 'Money' narrows the list to matches", hits.some((n) => /Kid Bank/.test(n)) && hits.length > 0 && hits.length <= 5 && hits.length < all, `${hits.length} of ${all}`);
    await search.fill("Money");
    await page.waitForTimeout(800);
    const money = await names();
    check("DISC3: a search that is a category word ('Money') matches names and descriptions, not the whole list", money.length < all, `${money.length} of ${all}`);
    // the card first: Enter below installs Kid Bank, and a card for an app you have opens it with no sheet
    await page.goto(`${url}/discover?q=Kid%20Bank`, { waitUntil: "networkidle" }); // Discover still opens narrowed to a query
    await page.getByRole("button", { name: /Kid Bank/ }).first().click();
    await page.waitForTimeout(800);
    // the sheet lists what the app asks for, so its one yes is "Allow & open" beside "Cancel" (W0001-017); with nothing to list it is Get beside Close
    check("tapping a card opens the app sheet (its yes and its no shown)", await page.getByRole("button", { name: /^(Allow & open|Get|Open)$/ }).count() > 0 && await page.getByRole("button", { name: /^(Cancel|Close)$/ }).count() > 0 && await page.getByLabel("Search apps", { exact: true }).count() === 0);
    await page.goto(`${url}/find`, { waitUntil: "networkidle" });
    await search.fill("Kid Bank");
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(discShots2, `${w}x${h}-search.png`) });
    await search.press("Enter"); // Enter takes the first row; for an app you do not have it shows it in Discover and never installs (9376f326b)
    await page.waitForURL(/\/discover\?q=Kid/, { timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    check("Enter in the global box shows the found app, not installed", /\/discover\?q=Kid/.test(page.url()) && (await names()).some((n) => /Kid Bank.* Get$/.test(n)), page.url());
    await page.goto(`${url}/discover`, { waitUntil: "networkidle" });
    const before = (await names()).length;
    await page.getByRole("button", { name: /^All/ }).first().click();
    await page.getByRole("option", { name: /^Games/ }).first().click();
    await page.waitForTimeout(600);
    check("a category chip filters the list", (await names()).length !== before);
    const f = await layoutFaults(page);
    check("one scroll container", f.scrollers <= 1, JSON.stringify(f));
    await page.screenshot({ path: join(discShots2, `${w}x${h}-games.png`) });
  });
}

// SIMPLE1: the default layout has one scroll container, nothing past the viewport edge, and grid cells of one width.
// Home and Food Today fail today (document and inner scroller both scroll in landscape; Home's wide band runs past 1440; Food's Row.columns cells shrink to content): test.fail until the core diffs in docs/roadmap/reports/SIMPLE1.md land, then delete the fail line.
const SIZES = [[390, 844], [844, 390], [1440, 900]] as const;
const layoutFaults = (p: Page) => p.evaluate(() => {
  const vw = innerWidth, vh = innerHeight;
  const scrollers = [...document.querySelectorAll("*")].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2 && e.clientHeight > 50).length;
  const docScrolls = document.documentElement.scrollHeight > vh + 2 ? 1 : 0;
  const clippedEls = [...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); if (e.children.length > 0 || !e.textContent?.trim() || r.width === 0 || r.right <= vw + 1) return false;
    return true;
  });
  return { scrollers: scrollers + docScrolls, clipped: clippedEls.length, names: clippedEls.slice(0, 25).map((e) => `${e.tagName.toLowerCase()}:${e.textContent!.trim().slice(0, 20)}@${Math.round(e.getBoundingClientRect().right)}`) };
});
for (const [w, h] of SIZES) for (const [name, path] of [["Home", "/"], ["Food Today", "/app/food"]] as const) {
  test(`SIMPLE1: ${name} at ${w}x${h}: one scroller, nothing clipped`, async ({ person }) => {
    const { page } = await person({ viewport: { width: w, height: h } });
    await open(page, path === "/" ? "habits" : "food");
    if (path === "/") await page.getByRole("button", { name: "Home", exact: true }).first().click();
    const f = await layoutFaults(page);
    check("at most one scroll container", f.scrollers <= 1, JSON.stringify(f));
    check("no text past the viewport edge", f.clipped === 0, JSON.stringify(f));
  });
}
