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
