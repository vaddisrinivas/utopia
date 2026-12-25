// Custom note properties (FIX3-props): "+ Add a property" is always visible and adds a Text and a Select property that live on the note row; both survive a reload.
//   E2E_URL=http://127.0.0.1:8096 npx playwright test --project=notes-props
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Page } from "@playwright/test";
import { allowIfAsked, check, test, url } from "./fixtures";

const shots = "/private/tmp/claude-501/s/019747031734/scratchpad/props";
mkdirSync(shots, { recursive: true });
const open = async (page: Page) => { await page.goto(`${url}/app/notes`, { waitUntil: "networkidle" }); await allowIfAsked(page, 12000); await page.getByRole("button", { name: "New note" }).first().waitFor(); };
const add = async (page: Page, name: string, type: string, opts = "") => {
  await page.getByRole("button", { name: "Add a property", exact: true }).click();
  await page.getByLabel("Property name").fill(name);
  await page.getByRole("button", { name: `Type: ${type}` }).click();
  if (opts) await page.getByLabel("Options, separated by commas").fill(opts);
  await page.getByRole("button", { name: "Add", exact: true }).click();
};

test("Notes: add a Text and a Select property, reload keeps both", async ({ person }) => {
  const { page } = await person();
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Title").fill("Props note");
  check("Add a property is visible without hover", await page.getByRole("button", { name: "Add a property", exact: true }).isVisible());
  await add(page, "Owner", "Text");
  await page.getByLabel("Owner", { exact: true }).fill("Asha");
  await add(page, "Status", "Select", "Todo, Doing, Done");
  await page.getByRole("button", { name: "Status: Doing" }).click();
  await page.screenshot({ path: join(shots, "props-1440.png") });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({ path: join(shots, "props-360.png") });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(800);
  await page.reload({ waitUntil: "networkidle" });
  await allowIfAsked(page, 12000);
  if (!(await page.getByLabel("Title").isVisible().catch(() => false))) await page.getByRole("button", { name: "Props note" }).first().click();
  await page.getByLabel("Title").waitFor();
  check("text property persists", (await page.getByLabel("Owner", { exact: true }).inputValue()) === "Asha");
  check("select property persists", (await page.getByRole("button", { name: "Status: Doing" }).getAttribute("aria-pressed")) === "true");
  await page.getByRole("button", { name: "Remove property Owner" }).click();
  check("a property can be removed", (await page.getByLabel("Owner", { exact: true }).count()) === 0);
});
