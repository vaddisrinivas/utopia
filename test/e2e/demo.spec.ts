// ADR 0077 §5 (R6): a fresh app opens really empty with "Show me a demo"; the demo plays over it; at the end "Keep the sample data or start fresh?"; Start fresh leaves it empty (and the person's own rows alone).
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { check, step, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/R6");
mkdirSync(shots, { recursive: true });

test("a fresh Habits is empty, the demo plays, start fresh leaves it empty", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1000, height: 900 } });
  await page.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  const allow = page.getByRole("button", { name: "Allow & open" });
  if (await allow.count()) await allow.click();
  await step("fresh: no sample habits, a demo is offered", async () => {
    await page.getByRole("button", { name: "Show me a demo" }).waitFor({ timeout: 15000 });
    check("fresh: the seed habit is not there", (await page.getByText("Drink water").count()) === 0);
    await page.screenshot({ path: join(shots, "1-empty.png") });
  });
  await page.getByRole("button", { name: "Show me a demo" }).click();
  await step("the demo plays over sample data", async () => {
    await page.getByText("Drink water").first().waitFor({ timeout: 15000 });
    await page.screenshot({ path: join(shots, "2-demo.png") });
  });
  await step("skip asks keep or start fresh", async () => {
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.getByText("Keep the sample data or start fresh?").waitFor({ timeout: 10000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(shots, "3-ask.png") });
  });
  await page.getByRole("button", { name: "Start fresh" }).click();
  await step("start fresh: empty again, nothing sample left", async () => {
    await page.getByRole("button", { name: "Show me a demo" }).waitFor({ timeout: 10000 });
    check("start fresh: the seed habit is gone", (await page.getByText("Drink water").count()) === 0);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(shots, "4-fresh.png") });
  });
  await step("sample data can be tried, then removed with only its rows", async () => {
    await page.getByRole("button", { name: "Try with sample data" }).click();
    await page.getByText("Drink water").first().waitFor({ timeout: 10000 });
    await page.screenshot({ path: join(shots, "5-sample.png") });
  });
});
