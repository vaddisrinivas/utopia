// L37 (ADR 0077 §5): a family app with a generated demo track: Show me a demo plays it to its closing caption, then asks keep or start fresh.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { allowIfAsked, check, clearSampleData, sample, step, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/L37");
mkdirSync(shots, { recursive: true });

test("a generated tour plays to its end and asks keep or start fresh", async ({ person }) => {
  const { page } = await person({ viewport: { width: 1000, height: 900 } });
  await page.goto(`${url}/app/advent-tasks`, { waitUntil: "networkidle" });
  await allowIfAsked(page);
  await sample(page);
  await clearSampleData(page);
  await page.goto(`${url}/app/advent-tasks`, { waitUntil: "networkidle" });
  await step("cleared of its samples the app offers a demo", async () => {
    await page.getByRole("button", { name: "Show me a demo" }).waitFor({ timeout: 15000 });
    await page.screenshot({ path: join(shots, "1-empty.png") });
  });
  await page.getByRole("button", { name: "Show me a demo" }).click();
  await step("the generated tour opens with the app's own words", async () => {
    await page.getByText(/Advent Plan: Daily family activities/).waitFor({ timeout: 15000 });
    await page.screenshot({ path: join(shots, "2-tour.png") });
  });
  await step("it plays to the end by itself and asks keep or start fresh", async () => {
    await page.getByText("Keep the sample data or start fresh?").waitFor({ timeout: 60000 });
    check("keep and start fresh are offered", (await page.getByRole("button", { name: "Start fresh" }).count()) > 0);
    await page.screenshot({ path: join(shots, "3-ask.png") });
  });
});
