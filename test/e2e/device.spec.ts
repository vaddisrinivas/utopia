// Device features in a real browser: grants location + notifications, drives Bird Sightings (photo, location, reminder, map, share, haptics) and checks each result.
import { body, check, test, url } from "./fixtures";

test("Bird Sightings uses the device", async ({ person }) => {
  const { page } = await person({
    viewport: { width: 390, height: 844 }, serviceWorkers: "allow", geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation", "notifications"],
    // Record what the page asks the device to do.
    init: `window.rec = { vibrate: [], share: [], timers: [], open: [] };
      navigator.vibrate = (p) => (window.rec.vibrate.push(p), true);
      Object.defineProperty(navigator, "share", { value: async (d) => void window.rec.share.push(d.text) });
      const st = window.setTimeout;
      window.setTimeout = (fn, ms, ...a) => (ms > 36e5 && window.rec.timers.push(ms), st(fn, ms, ...a));
      window.open = (u) => (window.rec.open.push(u), null);`,
  });
  const rec = () => page.evaluate("window.rec") as Promise<Record<string, unknown[]>>;
  const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString("en-CA");

  await page.goto(`${url}/app/bird-sightings`, { waitUntil: "networkidle" });
  await page.getByText("Details", { exact: true }).click(); // the consent is three short lines; the full list is behind Details
  const consent = await body(page);
  check("consent lists camera, location, reminders, share", ["Camera", "location", "Reminders", "Share"].every((w) => consent.includes(w)));
  await page.getByRole("button", { name: "Allow & open" }).click();
  await page.getByRole("button", { name: /^\+ / }).click();

  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: /^(📷 )?Photo$/ }).click()]);
  await chooser.setFiles({ name: "bird.png", mimeType: "image/png", buffer: await page.screenshot() });
  await page.waitForTimeout(800);
  check("photo picked, shrunk to JPEG and shown", await page.locator('img[src^="data:image/jpeg"]').count() > 0);

  await page.getByRole("button", { name: /^(📍 )?Use\ my\ location$/ }).click();
  await page.waitForTimeout(800);
  check("location filled from GPS", (await body(page)).includes("47.6062, -122.3321"));

  await page.getByLabel("Species").fill("American robin");
  await page.getByLabel("Date").fill(tomorrow);
  await page.getByRole("checkbox", { name: /Remind me/ }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForTimeout(600);
  const r = await rec();
  check("reminder scheduled for tomorrow 9am", r.timers.some((ms) => Math.abs((ms as number) - (new Date(`${tomorrow}T09:00`).getTime() - Date.now())) < 60_000));
  check("haptic on location + save", r.vibrate.length >= 2);
  check("saved row shows photo + name", (await page.locator('img[src^="data:image/jpeg"]').count()) > 0 && (await body(page)).includes("American robin"));

  await page.getByRole("button", { name: /American robin/ }).first().click({ button: "right" }); // a row's other actions are in its menu: a right click or a long press (the ⋯ shows only with a mouse pointer)
  await page.getByRole("button", { name: /^Edit\b/ }).last().click(); // the menu is the newest layer; the item is named by its accessibility label ("Edit sighting")
  await page.getByRole("button", { name: /^(🗺 )?Open\ in\ maps$/ }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.waitForTimeout(300);
  check("map pin opens Google Maps at the spot", (await rec()).open.some((u) => String(u).includes("maps.google.com/?q=47.6062,-122.3321")));
  await page.getByRole("button", { name: "App menu" }).click(); // sharing the list is in the app's menu now
  await page.getByRole("button", { name: "Share sightings" }).click();
  await page.waitForTimeout(300);
  check("share sends the list", (await rec()).share.some((t) => String(t).includes("• American robin")));

  await page.reload({ waitUntil: "networkidle" });
  check("photo + place survive a reload", (await page.locator('img[src^="data:image/jpeg"]').count()) > 0);
});
