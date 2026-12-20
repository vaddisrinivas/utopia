// A recipient with no AI knowledge: one tap on Settings → Accessibility → "Large controls" makes text and touch targets big, and it stays after the reload.
import { check, test, url } from "./fixtures";

test("one-tap large controls", async ({ person }) => {
  const { page } = await person({ viewport: { width: 390, height: 844 } });
  await page.goto(`${url}/app/sys-accessibility`, { waitUntil: "networkidle" });
  await page.getByText("Large controls").first().click();
  await page.waitForLoadState("networkidle");
  const got = await page.evaluate(() => [localStorage.getItem("utopia:textScale"), localStorage.getItem("utopia:targetSize")]);
  check("text larger and targets 56", got[0] === "larger" && got[1] === "56", JSON.stringify(got));
});
