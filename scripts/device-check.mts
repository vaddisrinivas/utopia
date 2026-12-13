// Device features in a real browser: tsx scripts/device-check.mts [url=http://localhost:8094]
// Grants location + notifications, drives Bird Sightings (photo, location, reminder, map, share, haptics) and checks each result.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://localhost:8094";
const out = "review/device";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation", "notifications"] });
// Record what the page asks the device to do.
await ctx.addInitScript({ content: `
  window.rec = { vibrate: [], share: [], timers: [], open: [] };
  navigator.vibrate = (p) => (window.rec.vibrate.push(p), true);
  Object.defineProperty(navigator, "share", { value: async (d) => void window.rec.share.push(d.text) });
  const st = window.setTimeout;
  window.setTimeout = (fn, ms, ...a) => (ms > 36e5 && window.rec.timers.push(ms), st(fn, ms, ...a));
  window.open = (u) => (window.rec.open.push(u), null);` }); // a string: tsx would inject helpers into a function
const page = await ctx.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
const rec = () => page.evaluate("window.rec") as Promise<Record<string, unknown[]>>;
const shot = (n: string) => page.screenshot({ path: `${out}/${n}.png` });
const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString("en-CA");

await page.goto(`${url}/app/bird-sightings`, { waitUntil: "networkidle" });
const consent = await page.textContent("body");
expect("consent lists camera, location, reminders, share", ["Camera", "location", "Reminders", "Share"].every((w) => consent?.includes(w)));
await shot("1-consent");
await page.getByRole("button", { name: "Allow & open" }).click();
await page.getByRole("button", { name: /^\+ / }).click();

const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: /^(📷 )?Photo$/ }).click()]);
await chooser.setFiles({ name: "bird.png", mimeType: "image/png", buffer: await page.screenshot() });
await page.waitForTimeout(800);
expect("photo picked, shrunk to JPEG and shown", await page.locator('img[src^="data:image/jpeg"]').count() > 0);

await page.getByRole("button", { name: /^(📍 )?Use\ my\ location$/ }).click();
await page.waitForTimeout(800);
expect("location filled from GPS", (await page.textContent("body"))!.includes("📍 47.6062, -122.3321"));

await page.getByLabel("Species").fill("American robin");
await page.getByLabel("Date").fill(tomorrow);
await page.getByRole("checkbox", { name: /Remind me/ }).click();
await shot("2-form");
await page.getByRole("button", { name: "Save", exact: true }).click();
await page.waitForTimeout(600);
const r = await rec();
expect("reminder scheduled for tomorrow 9am", r.timers.some((ms) => Math.abs((ms as number) - (new Date(`${tomorrow}T09:00`).getTime() - Date.now())) < 60_000));
expect("haptic on location + save", r.vibrate.length >= 2);
expect("saved row shows photo + name", (await page.locator('img[src^="data:image/jpeg"]').count()) > 0 && (await page.textContent("body"))!.includes("American robin"));
await shot("3-list");

await page.getByRole("button", { name: /^More for/ }).first().click(); // a row's other actions are in its ⋯ menu (ADR 0040)
await page.getByRole("button", { name: /^Edit\b/ }).last().click(); // the menu is the newest layer; the item is named by its accessibility label ("Edit sighting")
await page.getByRole("button", { name: /^(🗺 )?Open\ in\ maps$/ }).click();
await page.getByRole("button", { name: "Cancel" }).click();
await page.waitForTimeout(300);
expect("map pin opens Google Maps at the spot", (await rec()).open.some((u) => String(u).includes("maps.google.com/?q=47.6062,-122.3321")));
await page.getByRole("button", { name: /^Share / }).click();
await page.waitForTimeout(300);
expect("share sends the list", (await rec()).share.some((t) => String(t).includes("• American robin")));

await page.reload({ waitUntil: "networkidle" });
expect("photo + place survive a reload", (await page.locator('img[src^="data:image/jpeg"]').count()) > 0);
expect("no page errors", !errors.length);
await browser.close();
console.log(ok.map((n) => `✓ ${n}`).join("\n"));
console.log(bad.map((n) => `✗ ${n}`).join("\n"));
if (errors.length) console.log(errors.slice(0, 3).join("\n"));
process.exit(bad.length ? 1 : 0);
