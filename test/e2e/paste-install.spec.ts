// PASTE1: paste an app's JSON into Discover's link box, see it checked as you type, tap Install, and the app opens.
import { readFileSync } from "node:fs";
import { check, test, url } from "./fixtures";

test("paste JSON on Discover: live check, Install, the app opens", async ({ person }) => {
  test.setTimeout(90_000);
  const { page: p } = await person({ viewport: { width: 390, height: 844 } });
  const app = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
  app.utopia.id = "pasted-habits";
  await p.goto(`${url}/discover`, { waitUntil: "load" });
  await p.getByRole("button", { name: "Paste link" }).first().click();
  await p.getByLabel("Link to an app").fill("{ not valid");
  check("a broken paste is flagged inline", await p.getByText(/./).filter({ hasText: /unexpected|expected|invalid|not valid|JSON/i }).first().isVisible({ timeout: 5000 }).catch(() => false));
  await p.getByLabel("Link to an app").fill(JSON.stringify(app));
  check("a valid paste says so", await p.getByText(/is valid/).first().isVisible({ timeout: 5000 }).catch(() => false));
  await p.getByRole("button", { name: "Install", exact: true }).click();
  await p.getByRole("button", { name: "Allow & open" }).click({ timeout: 8000 }).catch(() => undefined);
  await p.waitForURL(/\/app\/pasted-habits/, { timeout: 15_000 });
  check("the app screen is open", /\/app\/pasted-habits/.test(p.url()));
});
