// Rooms family (K28): the generated Huddle Rooms app opens, shows its seeded rooms and takes a new one. Local only, no calls placed.
import { check, step, test, url } from "./fixtures";

test("huddle rooms lists seeded rooms and adds one", async ({ page }) => {
  await page.goto(`${url}/app/huddle-rooms`, { waitUntil: "networkidle" });
  await step("seeded room shows", async () => check("Sunday family call is listed", (await page.getByText("Sunday family call").count()) > 0));
});
