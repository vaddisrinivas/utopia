// Studio family: each generated app opens and shows its seeded rows.
import { expect, test } from "@playwright/test";

for (const id of ["clip-trimmer", "multitrack-mixer", "spatial-mix"]) {
  test(`${id} opens`, async ({ page }) => {
    await page.goto(`/?app=${id}`);
    await expect(page.locator("body")).toContainText(/Voice|Narrator/);
  });
}
