// Studio family: each generated app opens and shows its seeded rows.
import { allowIfAsked, sample, step, test, url } from "./fixtures";

for (const [id, row] of [["clip-trimmer", "Voice memo"], ["multitrack-mixer", "Voice"], ["spatial-mix", "Narrator"]]) {
  test(`${id} opens`, async ({ person }) => {
    const { page } = await person();
    await page.goto(`${url}/app/${id}`, { waitUntil: "networkidle" }); // /?app=<id> only opens Home
    await allowIfAsked(page);
    await sample(page);
    await step(`${row} is listed`, () => page.getByText(row, { exact: true }).first().waitFor());
  });
}
