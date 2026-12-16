// SC6: Automations in a browser: sample rules, a dry run that changes nothing, a run that is logged, undo, and the history. Shots: ~/.cache/utopia-shots/SC6.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { step, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/SC6");
mkdirSync(shots, { recursive: true });

for (const [name, viewport] of [["phone", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 860 }]] as const) {
  test(`${name}: dry run, run, undo and history`, async ({ person }) => {
    const { page } = await person({ viewport });
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${url}/app/automations`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Allow & open" }).click({ timeout: 20_000 }).catch(() => undefined); // only a first open asks
    await page.getByText("Try with sample data").click();
    await step("the sample rules are listed with what they touch, in words", async () => {
      await page.getByText("Morning briefing").first().waitFor();
      await page.getByText("Sends you a notification").first().waitFor();
      await page.waitForTimeout(900); // let the screen finish fading in
      await page.screenshot({ path: join(shots, `e2e-home-${name}.png`) });
    });
    await step("a run and its undo are in the history", async () => {
      await page.getByRole("button", { name: "Run now", exact: true }).first().click();
      await page.getByRole("button", { name: "Undo last run", exact: true }).click();
      await page.getByRole("button", { name: "History", exact: true }).first().click();
      await page.getByText("Put back what the last run changed").waitFor();
      await page.waitForTimeout(900); // let the screen finish fading in
      await page.screenshot({ path: join(shots, `e2e-history-${name}.png`) });
      await page.getByRole("button", { name: "Back" }).first().click();
    });
    await step("a dry run says nothing changed", async () => {
      await page.getByRole("button", { name: "Dry run", exact: true }).first().click();
      await page.getByText(/Nothing has changed/).waitFor();
      await page.waitForTimeout(900); // let the screen finish fading in
      await page.screenshot({ path: join(shots, `e2e-dry-${name}.png`) });
    });
  });
}
