// Flicker guard: Home, an app and Settings, phone and desktop, must stop repainting once loaded. A screen that keeps redrawing with nothing changing shows as DOM mutations in a quiet window.
import type { Page } from "@playwright/test";
import { check, test, url } from "./fixtures";

const SIZES = [["phone", 390, 844], ["desktop", 1440, 900]] as const;
const ROUTES = [["Home", "/"], ["an app", "/app/habits"], ["Settings", "/settings"]] as const;
const QUIET_MS = 4000, MAX_MUTATIONS = 25; // a clock or caret may tick; a repaint loop makes hundreds

async function mutations(p: Page) {
  return p.evaluate((ms) => new Promise<number>((done) => {
    let n = 0;
    const o = new MutationObserver((l) => void (n += l.length));
    o.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    setTimeout(() => (o.disconnect(), done(n)), ms);
  }), QUIET_MS);
}

for (const [size, width, height] of SIZES) {
  test(`${size}: Home, an app and Settings settle`, async ({ person }) => {
    const { page } = await person({ viewport: { width, height } });
    for (const [name, route] of ROUTES) {
      await page.goto(`${url}${route}`, { waitUntil: "networkidle" });
      const allow = page.getByRole("button", { name: "Allow & open" });
      if (await allow.count()) await allow.click();
      await page.waitForTimeout(1500); // lazy loads (system apps, tools, language words) swap their content in once
      const n = await mutations(page);
      check(`${size}: ${name} is quiet after loading`, n <= MAX_MUTATIONS, `${n} DOM mutations in ${QUIET_MS} ms`);
    }
  });
}

// AUDIT285-18: a row added is there after a reload at once (the web keeps app data in IndexedDB, written after the click).
test("a habit added is kept through an immediate reload", async ({ person }) => {
  const { page: p } = await person({ viewport: { width: 390, height: 844 }, init: process.env.E2E_LOSE_SAVE ? `const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { return k === "utopia:data:habits" ? this.count() : put.call(this, v, k); };` : "" }); // E2E_LOSE_SAVE: the save never reaches the disk, to see this test fail
  await p.goto(`${url}/app/habits`);
  const allow = p.getByRole("button", { name: "Allow & open" }), add = p.getByRole("button", { name: "New habit" });
  await allow.or(add).first().waitFor();
  if (await allow.isVisible()) await allow.click();
  await add.click();
  await p.getByRole("textbox").first().fill("Zyxwv stretch");
  await p.getByRole("button", { name: "Add habit" }).click();
  await p.getByText("Zyxwv stretch").first().waitFor();
  await p.reload();
  await add.waitFor();
  const saved = await p.evaluate(() => ((JSON.parse(localStorage.getItem("utopia:data:habits") ?? "{}") as { habits?: { name?: string }[] }).habits ?? []).map((h) => h.name)); // the saved list: the words alone may be the form's draft
  check("the habit is still there", saved.includes("Zyxwv stretch"), saved.join(", "));
});

// AUDIT285-26: a link to an app that is not installed yet shows its consent page or the app, never an empty screen.
test("a cold link to an app is not a blank screen", async ({ person }) => {
  const { page: p } = await person({ viewport: { width: 390, height: 844 } });
  await p.goto(`${url}/app/daily-journal`);
  check("something to read or press", await p.getByRole("button", { name: "Allow & open" }).or(p.getByText("Daily Journal").first()).first().waitFor({ timeout: 20000 }).then(() => true, () => false));
});
