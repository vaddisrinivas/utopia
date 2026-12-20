// Care Circle (K26): one shared list of check-ins, medication doses and rota turns, the person cared for first.
// npx playwright test --project=e2e care   (opens the generated app: catalog/families/care.template.json via npm run gen:family)
import { check, step, test, url } from "./fixtures";

test("Care Circle opens with its three kinds of care item", async ({ person }) => {
  const { page } = await person({ viewport: { width: 400, height: 860 } });
  await page.goto(`${url}/app/care-circle`, { waitUntil: "networkidle" });
  const allow = page.getByRole("button", { name: "Allow & open" });
  if (await allow.count()) await allow.click();
  await step("the demo shows Grandma's check-in, dose and rota turn", async () => {
    await page.getByRole("button", { name: "Show me a demo" }).click();
    await page.getByText("Grandma").first().waitFor({ timeout: 15000 });
    for (const t of ["Morning call", "Blood pressure tablet", "Weekend visit and shopping"]) check(`${t} is listed`, (await page.getByText(t).count()) > 0);
  });
});
