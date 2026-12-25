// PASTE1: paste an app's JSON into Discover's link box, see it checked as you type, tap Install, and the app opens.
import { readFileSync } from "node:fs";
import { step, test, url, words } from "./fixtures";

test("paste JSON on Discover: live check, Install, the app opens", async ({ person }) => {
  test.setTimeout(90_000);
  const { page: p } = await person({ viewport: { width: 390, height: 844 } });
  const app = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
  app.utopia.id = "pasted-habits";
  await p.goto(`${url}/discover`, { waitUntil: "load" });
  await p.getByRole("button", { name: "Paste link" }).first().click();
  await p.getByLabel("Link to an app").fill("{ not valid");
  await step("a broken paste is flagged inline", () => p.getByText(/^Not JSON or YAML/).first().waitFor()); // waitFor, not isVisible: that one never waits
  await p.getByLabel("Link to an app").fill(JSON.stringify(app));
  await step("a valid paste says so", () => p.getByText("Habits is valid.").first().waitFor());
  await p.getByRole("button", { name: "Install", exact: true }).click();
  await p.waitForURL(/\/app\/pasted-habits/, { timeout: 15_000 });
  await step("an app that isn't signed says so before it opens", () => p.getByText("Not signed: only open apps you trust.").waitFor());
  await p.getByRole("button", { name: "Allow & open" }).click();
  await step("the app is open", () => p.getByRole("button", { name: words("habits", "New habit")[0] }).first().waitFor());
});
