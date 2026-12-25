// SC1: the Workspace showcase app in a real browser: the hub, tasks board, calendar, people, money and share screens, at phone and desktop widths.
//   npm run build:web (once), then E2E_URL=http://localhost:$(scripts/lane.sh port SC1) npx playwright test --project=sc1 --workers=1
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { allowIfAsked, check, sample, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/SC1");
mkdirSync(shots, { recursive: true });
const SCREENS: [string, string][] = [["Tasks", "Count points by owner"], ["Calendar", "Share .ics"], ["People", "Add from my contacts"], ["Money", "Work out totals"], ["Share and import", "Dictate"]];

for (const [tag, size] of [["phone", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 900 }]] as const) {
  test(`Workspace at ${tag}: the hub and every database screen open`, async ({ person }) => {
    const { page } = await person();
    await page.setViewportSize(size);
    const shot = async (name: string) => { await page.waitForTimeout(1200); await page.screenshot({ path: join(shots, `${tag}-${name}.png`) }); };
    await page.goto(`${url}/app/notes`, { waitUntil: "networkidle" }); // Notes keeps its own data: its examples, and one note of the person's own
    await allowIfAsked(page, 12000);
    await sample(page, 15000);
    await page.getByRole("button", { name: "New note" }).first().click();
    await page.getByLabel("Title", { exact: true }).fill("My own plan");
    await page.waitForFunction(() => (localStorage.getItem("utopia:data:notes") ?? "").includes("My own plan"));
    await page.waitForTimeout(500); // the write reaches IndexedDB a moment later
    await page.goto(`${url}/app/workspace`, { waitUntil: "networkidle" });
    await allowIfAsked(page, 12000);
    await sample(page, 15000);
    await page.getByText("Open tasks").first().waitFor({ timeout: 15000 });
    await shot("1-hub");
    for (const [i, [name, probe]] of SCREENS.entries()) {
      await page.getByText(name, { exact: true }).last().click();
      await page.getByText(probe, { exact: true }).first().waitFor({ timeout: 15000 });
      check(`${name} opens`, true);
      await shot(`${i + 2}-${name.toLowerCase().replace(/\W+/g, "-")}`);
      await page.getByRole("button", { name: "Back" }).first().click();
      await page.getByText("Open tasks").first().waitFor({ timeout: 15000 });
    }
    check("the hub lists a note read from the Notes app", (await page.getByText("My own plan").count()) > 0);
    check("and leaves the Notes app's examples out (4bc82e725)", (await page.getByText("Welcome to Notes").count()) === 0);
  });
}
