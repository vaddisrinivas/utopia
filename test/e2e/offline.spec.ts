// Offline after the first visit (ADR 0063): the service worker has the whole build, so a reload with no network shows Home and opens an app; a change made offline
// is kept, shows the Offline chip, and reaches another device once the network is back.
import type { Page } from "@playwright/test";
import { allowIfAsked, check, poll, relay, sample, test, url } from "./fixtures";

const code = `offline-${Date.now().toString(36)}`;
const sync = async (p: Page) => {
  await p.goto(`${url}/settings/storage`, { waitUntil: "networkidle" });
  await p.getByText("All your devices", { exact: true }).click();
  await p.getByLabel("More", { exact: true }).click();
  await p.getByLabel("Relay URL").fill(relay);
  await p.getByLabel("Sync code").fill(code);
  await p.getByRole("button", { name: "Sync now" }).click();
  await p.getByText(/✓ Synced|✗/).waitFor({ timeout: 20000 });
};
const left = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:habits") ?? "{\"habits\":[]}").habits.filter((h: { done: boolean }) => !h.done).length);

test("offline after the first visit: Home, an app, a change that syncs later", async ({ person }) => {
  const { ctx, page } = await person({ serviceWorkers: "allow", viewport: { width: 1200, height: 900 } }), other = (await person({ viewport: { width: 1200, height: 900 } })).page;
  await page.goto(url, { waitUntil: "networkidle" });
  await page.getByText("Edit Home").first().waitFor({ timeout: 30000 });
  await sync(page);
  await allowIfAsked(page);
  // the service worker installs after Home is up: wait for the build to be in its cache
  check("the service worker has installed the build", await poll(() => page.evaluate(async () => { const k = (await caches.keys()).find((n) => n.startsWith("utopia-")); return !!k && (await (await caches.open(k)).keys()).length > 60; }), 90000));

  await ctx.setOffline(true);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  check("offline: Home comes up from the device", await page.getByText("Edit Home").first().waitFor({ timeout: 15000 }).then(() => true, () => false));
  check("offline: a small Offline chip says so", (await page.getByLabel(/^Offline: /).count()) > 0);
  await page.goto(`${url}/app/habits`, { waitUntil: "domcontentloaded" });
  await allowIfAsked(page);
  await sample(page);
  check("offline: an app opens", await page.getByText("tick a habit").first().waitFor({ timeout: 15000 }).then(() => true, () => false));
  const before = await left(page);
  await page.getByText("⬜️").first().click();
  check("offline: a change is saved here", await poll(async () => (await left(page)) === before - 1, 8000));

  await ctx.setOffline(false);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const want = await left(page);
  check("online again: the other device gets the change", await poll(async () => { await sync(other); return (await left(other)) === want; }, 60000));
});
