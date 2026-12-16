// The template gallery and playground (RELEASE-2.7 §20) on the built dist: index search -> a template page -> Open loads the app -> the playground previews and names errors. Screenshots: ~/.cache/utopia-shots/WEB/.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { allowIfAsked, check, test, textHas, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/WEB");
mkdirSync(shots, { recursive: true });

test("index -> template -> Open loads the app; playground previews", async ({ person }) => {
  const { page } = await person({ console: false });
  await page.goto(`${url}/gallery/`);
  await page.getByLabel("Search").fill("habits");
  check("search narrows the cards", (await page.locator(".card:not([hidden])").count()) > 0 && (await page.locator(".card:not([hidden])").count()) < 20);
  await page.screenshot({ path: join(shots, "01-index-search.png") });
  await page.locator(".cat", { hasText: "Workspace templates" }).click();
  check("a category narrows too", (await page.locator(".card:not([hidden])").count()) === 0 || (await page.locator(".card:not([hidden]) small", { hasText: "Workspace templates" }).count()) > 0);

  await page.goto(`${url}/gallery/t/short-habits`);
  await textHas(page, "Walk 30 minutes");
  check("template page shows the preview and YAML", (await page.locator("pre", { hasText: "name: Habits" }).count()) === 1);
  await page.screenshot({ path: join(shots, "02-template-page.png"), fullPage: true });
  await page.getByRole("link", { name: "Open / Remix" }).click();
  await page.waitForURL(/\/open|\/app\//);
  await textHas(page, /Keep both|Allow & open|Walk 30/, 30000);
  await page.screenshot({ path: join(shots, "03-open-flow.png") });
  await page.getByRole("button", { name: "Keep both" }).click({ timeout: 3000 }).catch(() => undefined); // Habits is already here: a remix sits beside it
  await allowIfAsked(page, 20000);
  await page.waitForURL(/\/app\//, { timeout: 30000 });
  check("Open loads the app", await textHas(page, "Walk 30 minutes", 30000).then(() => true, () => false));
  await page.screenshot({ path: join(shots, "04-opened-in-app.png") });

  await page.goto(`${url}/gallery/playground`);
  await textHas(page, "Walk 30 minutes");
  check("playground previews the starter", (await page.locator("#out table").count()) === 1);
  await page.locator("#src").fill((await page.locator("#src").inputValue()).replace("streak: number", "streak: numbr"));
  await page.waitForFunction(() => !document.getElementById("err")!.hidden);
  check("an error names line:col", /^\d+:\d+ .*numbr/.test((await page.locator("#err").textContent()) ?? ""));
  await page.screenshot({ path: join(shots, "05-playground-error.png") });
  await page.locator("#src").fill((await page.locator("#src").inputValue()).replace("numbr", "number"));
  await page.waitForFunction(() => document.getElementById("err")!.hidden);
  check("fixing it brings the preview back", (await page.locator("#out table").count()) === 1);
  await page.screenshot({ path: join(shots, "06-playground-ok.png") });
});
