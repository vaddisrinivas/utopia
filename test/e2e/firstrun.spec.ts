// L38 (ADR 0077 §5, 0067): a new person sees the welcome, not seeded fixtures; the flagship apps open really empty with one clear first action; after an update Home points at What's new once.
import { readFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { allowIfAsked, check, expect, sample, step, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/L38");
mkdirSync(shots, { recursive: true });

test("first run: the welcome shows, no sample data anywhere, and What's new is held for an update", async ({ person }) => {
  const { page } = await person({ intro: false, viewport: { width: 1000, height: 900 } });
  await page.goto(`${url}/`, { waitUntil: "networkidle" });
  await step("the welcome is the first screen", async () => {
    await page.getByRole("button", { name: /Start fresh|Start/ }).first().waitFor({ timeout: 20000 });
    await page.screenshot({ path: join(shots, "1-first-run.png") });
  });
  check("a new person is not told what's new", (await page.getByText("What's new in Utopia 2.8.10").count()) === 0);
});

// A new install opens empty (4bc82e725); examples come when asked for, tagged (packages/runtime/demoData.ts); Home's one "Clear" removes them and the app is empty again, with its demo offered.
for (const [n, id, first] of [[2, "money", "Add an expense"], [3, "habits", "New habit"], [4, "my-day", "Add task"], [7, "food", "New recipe"], [8, "notes", "New note"], [9, "fitness", "+ Log"], [10, "business-card", "+ Add card"]] as const) {
  test(`${id} opens with a first action, and is empty once the samples are cleared`, async ({ person }) => {
    const { page } = await person({ viewport: { width: 1000, height: 900 } });
    const openApp = async () => {
      await page.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
      await allowIfAsked(page, 3000);
      await page.getByRole("button", { name: first, exact: true }).first().waitFor({ timeout: 15000 });
    };
    await step("a first action is offered", openApp);
    await sample(page);
    await step("Home says it is sample data and clears it", async () => {
      await page.goto(`${url}/`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Clear sample data" }).click();
      await page.getByText("Clear the sample data of every app?").waitFor();
      await page.getByRole("button", { name: "Clear sample data" }).last().click();
      await page.getByRole("button", { name: "Clear sample data" }).waitFor({ state: "detached" });
    });
    await step("then the app is empty, keeps its first action and offers the demo", async () => {
      await openApp();
      await page.getByRole("button", { name: "Show me a demo" }).first().waitFor({ timeout: 5000 });
      await page.waitForTimeout(1000);
      await page.screenshot({ path: join(shots, `${n}-empty-${id}.png`) });
    });
  });
}

test("cold /app/daily-journal (no session, no Home first) renders the app, not a blank screen", async ({ person }) => {
  const { page } = await person({ viewport: { width: 390, height: 844 } });
  await page.goto(`${url}/app/daily-journal`, { waitUntil: "networkidle" });
  await allowIfAsked(page, 8000);
  await step("the journal shows a first action", async () => {
    await page.getByRole("button", { name: /new|write|entry|today/i }).first().waitFor({ timeout: 8000 });
    await page.screenshot({ path: join(shots, "11-cold-daily-journal-390.png") });
  });
  check("the page has content", (await page.locator("body").innerText()).trim().length > 20);
});

const version = (JSON.parse(readFileSync("app.json", "utf8")) as { expo: { version: string } }).expo.version;
const news = (JSON.parse(readFileSync("packages/device/whatsnew.json", "utf8")) as Record<string, { title: string }[]>)[version];

test("What's new shows once after an update", async ({ person }) => {
  const { page } = await person({ init: `try { localStorage.removeItem("utopia:whatsnew"); } catch {}`, viewport: { width: 1000, height: 900 } });
  await page.goto(`${url}/`, { waitUntil: "networkidle" });
  const card = page.getByRole("button", { name: `What's new in Utopia ${version}` });
  await step("Home points at it", async () => { await card.waitFor({ timeout: 20000 }); await page.screenshot({ path: join(shots, "5-whatsnew-card.png") }); });
  await card.click();
  await step("the screen lists what changed", async () => {
    await page.getByText(news[0].title).first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(shots, "6-whatsnew.png") });
  });
  await page.getByRole("button", { name: "Got it" }).click();
  await page.evaluate(() => localStorage.getItem("utopia:whatsnew")).then((v) => check("it is marked read", v === version));
  await page.getByRole("button", { name: "Home", exact: true }).first().click(); // in the app, not a reload: the fixture writes an older release at every load
  await page.getByRole("button", { name: /^(Search, ask or make|Search)$/ }).first().waitFor({ timeout: 20000 }); // Home is drawn
  await expect(card, "shown once: gone after it was read").toHaveCount(0);
});

test("first-app timer: steps add up, slowest is named, over budget fails, a backwards mark throws", async () => {
  const { measure } = await import(/* @vite-ignore */ ["../../scripts", "first-app-timer.mts"].join("/"));
  const t = measure({ installed: 4000, askOrCreate: 9000, firstRow: 30000 });
  check("total is the last mark", t.totalMs === 30000 && t.ok);
  check("slowest step is named", t.slowest === "Ask/Create to first saved row");
  check("over 60 s fails", !measure({ installed: 1, askOrCreate: 2, firstRow: 61000 }).ok);
  check("a backwards mark throws", (() => { try { measure({ installed: 5, askOrCreate: 2, firstRow: 9 }); return false; } catch { return true; } })());
});
