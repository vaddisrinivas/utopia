// Rooms family (K28): the generated Huddle Rooms app opens, shows its seeded rooms and takes a new one. Local only, no calls placed.
import { allowIfAsked, sample, step, test, url } from "./fixtures";

test("huddle rooms lists seeded rooms and adds one", async ({ person }) => {
  const { page } = await person({ viewport: { width: 400, height: 860 } });
  await page.goto(`${url}/app/huddle-rooms`, { waitUntil: "networkidle" });
  await allowIfAsked(page);
  await sample(page);
  await step("the seeded room shows", () => page.getByText("Sunday family call").first().waitFor());
  await step("a new room is listed, and still there after a reload", async () => {
    await page.getByRole("textbox", { name: "Quick add" }).fill("Roof repair");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByText("Roof repair").first().waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("Roof repair").first().waitFor();
  });
});
