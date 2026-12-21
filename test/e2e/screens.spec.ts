// Compared perceptually (8x8 block brightness, scripts/pixeldiff.mts): a font or edge shift passes, a moved or changed element fails.
// Screenshot checks (docs/design/parity.md, step 4). Shell screens and the Showcase app at 390 and 1440 px, dark and light, compared with test/baselines/<os>/ by scripts/pixeldiff.mts.
// A changed screen fails and leaves <name>.actual.png, .baseline.png and .diff.png in review/screens. E2E_UPDATE=1 rewrites the baselines.
// Baselines are per OS: macOS and Linux draw text differently. A missing one is written (and copied to review/screens/new) and reported, not failed.
// Deterministic: a fresh profile per shot (no service worker), a fixed list in Discover, en-US in UTC, reduced motion, CSS animations off,
// fonts loaded, the clock stopped at one instant, and two identical shots in a row.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
// @ts-expect-error tsx-only script path
import { decode, diff, encode, perceptual } from "../../scripts/pixeldiff.mts";
import { check, expect, test, url } from "./fixtures";

const update = !!process.env.E2E_UPDATE, base = `test/baselines/${process.platform}`, out = "review/screens";
mkdirSync(base, { recursive: true });
mkdirSync(`${out}/new/${process.platform}`, { recursive: true });
const SCREENS = [["home", "/"], ["discover", "/discover"], ["create", "/create"], ["settings", "/settings"], ["inbox", "/inbox"], ["showcase", "/app/showcase"]] as const;
const SIZES = [[390, 844], [1440, 900], [844, 390]] as const; // 844x390 only for Discover (DISC2)
const AT = Date.parse("2026-03-08T12:30:00Z"); // the parity recordings' instant
const LISTED = ["book-notes", "fuel-log", "gradebook", "kid-bank", "split-bills", "tip-and-split", "trip-pot", "trip-split"]; // none is a starter: each shows Get, whatever revision the catalog has

/** Shoot until two shots in a row match, so a late font, image or redirect can't make a flaky baseline. */
const steady = async (p: Page) => {
  let last = await p.screenshot({ animations: "disabled", caret: "hide" });
  for (let i = 0; i < 10; i++) {
    await p.waitForTimeout(250);
    const next = await p.screenshot({ animations: "disabled", caret: "hide" });
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error("the screen never settled");
};

for (const mode of ["dark", "light"] as const)
  for (const [width, height] of SIZES)
    for (const [name, path] of SCREENS.filter(([n]) => height > 800 || n === "discover"))
      test(`${name} at ${width}, ${mode}`, async ({ person }) => {
        const { ctx, page: p } = await person({
          viewport: { width, height }, colorScheme: mode, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", deviceScaleFactor: 1,
          init: `try { localStorage.setItem("utopia:theme", ${JSON.stringify(mode)}); } catch {}`, // Settings › Appearance, read as the app loads
        });
        await ctx.route("**/catalog/index.json", async (r) => { // Discover lists a fixed few apps, so a new catalog app doesn't change the picture
          const res = await r.fetch(), j = (await res.json()) as { apps: { utopia: { id: string } }[] };
          await r.fulfill({ response: res, json: { ...j, apps: j.apps.filter((a) => LISTED.includes(a.utopia.id)) } });
        });
        await ctx.clock.setSystemTime(AT); // time runs from AT while the page loads, so entrance animations (timed by Date) finish…
        await p.goto(`${url}${path}`, { waitUntil: "networkidle" });
        const allow = p.getByRole("button", { name: "Allow & open" }); // the first open of an app asks for consent
        // the app loads after networkidle (catalog fetch, then install): wait until its consent card or its header is there, so a slow machine can't skip the click
        if (path.startsWith("/app/")) await expect(allow.or(p.getByRole("heading", { name: "Showcase" })).first()).toBeVisible();
        if (await allow.count()) await allow.click(), await allow.waitFor({ state: "detached" }), await p.waitForLoadState("networkidle").catch(() => {}); // the app is open once its consent screen is gone; steady() waits for the pixels
        await p.evaluate("document.fonts.ready.then(() => 0)"); // a string: no helper a function would pull in
        await p.waitForTimeout(1500);
        await ctx.clock.setFixedTime(AT + 60e3); // …then stops, so every countdown and clock shows the same instant
        await p.waitForTimeout(1100); // one tick of any per-second timer
        const shot = encode(decode(await steady(p))); // re-encoded at full compression: smaller baselines
        const file = `${name}-${width}-${mode}.png`;
        if (update || !existsSync(`${base}/${file}`)) {
          if (!update) {
            writeFileSync(`${out}/new/${process.platform}/${file}`, shot);
            // ::warning:: shows on the GitHub run; commit review/screens/new/<os> as test/baselines/<os> to start checking that OS
            console.log(`${process.env.CI ? "::warning::" : ""}no ${process.platform} baseline for ${file}: wrote it to ${base} and ${out}/new; commit it to check this OS`);
          }
          return void writeFileSync(`${base}/${file}`, shot);
        }
        const old = readFileSync(`${base}/${file}`), d = { ...diff(old, shot), ...perceptual(old, shot) }, at = (s: string) => `${out}/${file.replace(".png", s)}`;
        if (!d.ok) writeFileSync(at(".actual.png"), shot), copyFileSync(`${base}/${file}`, at(".baseline.png")), d.image && writeFileSync(at(".diff.png"), d.image);
        check(`${file}: ${d.changed} blocks changed (${(d.ratio * 100).toFixed(3)}%)`, d.ok);
      });
