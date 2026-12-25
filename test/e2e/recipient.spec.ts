// A recipient with no AI knowledge: one tap on Settings → Accessibility → "Large text and big buttons" makes text and touch targets big, and it stays after the reload.
import { check, expect, test, url } from "./fixtures";

test("one-tap large controls", async ({ person }) => {
  const { page } = await person({ viewport: { width: 390, height: 844 } });
  await page.goto(`${url}/settings/accessibility`, { waitUntil: "networkidle" });
  const tall = async (name: string) => (await page.getByRole("button", { name, exact: true }).first().boundingBox())?.height ?? 0;
  const before = await tall("Largest");
  await page.getByRole("button", { name: "Large text and big buttons (one tap)" }).click();
  await page.waitForFunction(() => localStorage.getItem("utopia:targetSize") === "56"); // then the page reloads itself
  await expect.poll(() => tall("Largest").catch(() => 0), { message: "a button is drawn at least 56 px tall" }).toBeGreaterThanOrEqual(56);
  check("it was smaller before the tap", before > 0 && before < 56, String(before));
  const got = await page.evaluate(() => [localStorage.getItem("utopia:textScale"), localStorage.getItem("utopia:targetSize")]);
  check("text larger and targets 56", got[0] === "larger" && got[1] === "56", JSON.stringify(got));
});
