// SC3: the Home object finder in a real browser (web fallback: 3D floor map and list; AR says what this device can't do). Shots at phone and desktop.
//   npm run build:web (once), then E2E_URL=http://localhost:$(scripts/lane.sh port SC3) npx playwright test --project=homefinder --workers=1
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { allowIfAsked, check, test, textHas, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/SC3");
mkdirSync(shots, { recursive: true });
const tab = (p: Page, name: string) => p.getByRole("tab", { name }).or(p.getByText(name, { exact: true })).first().click();

for (const [label, size] of [["phone", { width: 375, height: 812 }], ["desktop", { width: 1440, height: 900 }]] as const) {
  test(`home finder ${label}: find, map, tags, home, pin, AR fallback`, async ({ person }) => {
    const { page } = await person();
    await page.setViewportSize(size);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${url}/app/home-finder`, { waitUntil: "networkidle" });
    await allowIfAsked(page, 3000);
    await page.getByText("Try with sample data").click({ timeout: 25000 }).catch(() => undefined); // the seeded pins are the sample data
    await textHas(page, /Find my things/);
    await page.getByText("Passport").first().waitFor({ timeout: 25000 });
    await page.waitForTimeout(800);
    for (const name of ["Keys", "Passport", "Wallet", "Headphones"]) check(`Find lists ${name} at ${size.width}px`, await page.getByText(name, { exact: true }).first().isVisible());
    check(`the title shows at ${size.width}px`, await page.getByText("Find my things").first().isVisible());
    await page.screenshot({ path: join(shots, `${label}-find.png`) });
    await page.getByText("Keys").first().click();
    await textHas(page, /Keys: Kitchen, [\d.]+ m away/);
    await page.screenshot({ path: join(shots, `${label}-found.png`) });
    await page.getByText("Show the arrow in AR").first().click();
    await textHas(page, /AR here: iPhone/);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(shots, `${label}-ar-fallback.png`) });
    await page.getByText("Back", { exact: true }).first().click();
    await page.getByText("Back", { exact: true }).first().click();
    await tab(page, "Map");
    await textHas(page, /You face/);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(shots, `${label}-map.png`) });
    await tab(page, "Tags");
    await page.screenshot({ path: join(shots, `${label}-tags.png`) });
    await tab(page, "Home");
    await textHas(page, /What each device can't do/);
    await page.screenshot({ path: join(shots, `${label}-home.png`) });
    check("no page errors", errors.length === 0, errors.join("; "));
  });
}
