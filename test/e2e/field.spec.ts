// K27: Field and survey apps open in a browser with their sample records and the place and photo buttons.
import { sample, step, test, url } from "./fixtures";

for (const id of ["field-survey", "field-inspection"]) {
  test(`${id}: opens with sample records`, async ({ person }) => {
    const { page } = await person({ viewport: { width: 390, height: 844 } });
    test.setTimeout(90_000);
    await page.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Allow & open" }).click({ timeout: 20_000 }).catch(() => undefined); // only a first open asks
    await sample(page);
    await step("a sample record is listed", async () => {
      await page.getByText(id === "field-survey" ? "Rao household" : "Pump house").first().waitFor();
    });
  });
}
