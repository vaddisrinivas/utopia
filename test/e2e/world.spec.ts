// Physical world (K30): AR placements, physics toys and haptic patterns, each a list the person owns.
// npx playwright test --project=world   (apps generated from catalog/families/world.template.json via npm run gen:family)
import { allowIfAsked, check, sample, step, test, url } from "./fixtures";

const apps: [string, string[]][] = [
  ["world-placements", ["Armchair", "Floor lamp", "Bookshelf"]],
  ["world-toys", ["Rubber ball", "Wood blocks", "Balloon"]],
  ["world-haptics", ["Door knock", "Metronome", "Engine"]],
];
for (const [id, rows] of apps) {
  test(`${id} opens with its sample items`, async ({ person }) => {
    const { page } = await person({ viewport: { width: 400, height: 860 } });
    await page.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
    await allowIfAsked(page);
    await sample(page);
    await step("its examples are listed", async () => {
      await page.getByText(rows[0]).first().waitFor({ timeout: 15000 });
      for (const t of rows) check(`${t} is listed`, (await page.getByText(t).count()) > 0);
    });
  });
}
