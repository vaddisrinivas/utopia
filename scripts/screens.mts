// Screenshot checks (docs/design/parity.md, step 4): tsx scripts/screens.mts [url=http://localhost:8094] [--update]
// Shell screens and the Showcase app at 390 and 1440 px, dark and light, compared with test/baselines/<os>/ by scripts/pixeldiff.mts.
// A changed screen fails and leaves <name>.actual.png, .baseline.png and .diff.png in review/screens. --update rewrites the baselines.
// Baselines are per OS: macOS and Linux draw text differently. A missing one is written (and copied to review/screens/new) and reported, not failed.
// Deterministic: a fresh profile per shot (no service worker), a fixed list in Discover, en-US in UTC, reduced motion, CSS animations off,
// fonts loaded, the clock stopped at one instant, and two identical shots in a row.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { decode, diff, encode } from "./pixeldiff.mts";

const args = process.argv.slice(2), update = args.includes("--update");
const url = args.find((a) => !a.startsWith("--")) ?? "http://localhost:8094";
const base = `test/baselines/${process.platform}`, out = "review/screens";
mkdirSync(base, { recursive: true });
mkdirSync(`${out}/new/${process.platform}`, { recursive: true });
const SCREENS = [["home", "/"], ["discover", "/discover"], ["create", "/create"], ["settings", "/settings"], ["inbox", "/inbox"], ["showcase", "/app/showcase"]] as const;
const SIZES = [[390, 844], [1440, 900]] as const;
const AT = Date.parse("2026-03-08T12:30:00Z"); // the parity recordings' instant
const LISTED = ["book-notes", "fuel-log", "gradebook", "kid-bank", "split-bills", "tip-and-split", "trip-pot", "trip-split"]; // none is a starter: each shows Get, whatever revision the catalog has

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined }); // PW_CHANNEL=msedge: Edge (the Windows job in .github/workflows/devices.yml)
const errors: string[] = [];
const ok: string[] = [], bad: string[] = [], fresh: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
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
const shoot = async (mode: "dark" | "light", width: number, height: number, path: string) => {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: mode, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", deviceScaleFactor: 1, serviceWorkers: "block" });
  await ctx.route("**/catalog/index.json", async (r) => { // Discover lists a fixed few apps, so a new catalog app doesn't change the picture
    const res = await r.fetch(), j = (await res.json()) as { apps: { utopia: { id: string } }[] };
    await r.fulfill({ response: res, json: { ...j, apps: j.apps.filter((a) => LISTED.includes(a.utopia.id)) } });
  });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:theme", ${JSON.stringify(mode)}); localStorage.setItem("utopia:intro", "1")` }); // Settings › Appearance, read as the app loads; the first-run intro is seen already
  await ctx.clock.setSystemTime(AT); // time runs from AT while the page loads, so entrance animations (timed by Date) finish…
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${url}${path}`, { waitUntil: "networkidle" });
  const allow = p.getByRole("button", { name: "Allow & open" }); // the first open of an app asks for consent
  if (await allow.count()) await allow.click(), await allow.waitFor({ state: "detached" }), await p.waitForLoadState("networkidle").catch(() => {}); // the app is open once its consent screen is gone; a slow request mustn't fail the shot (steady() waits for the pixels)
  await p.evaluate("document.fonts.ready.then(() => 0)"); // a string: tsx would inject helpers into a function
  await p.waitForTimeout(1500);
  await ctx.clock.setFixedTime(AT + 60e3); // …then stops, so every countdown and clock shows the same instant
  await p.waitForTimeout(1100); // one tick of any per-second timer
  const shot = encode(decode(await steady(p))); // re-encoded at full compression: smaller baselines
  await ctx.close();
  return shot;
};

for (const mode of ["dark", "light"] as const)
  for (const [width, height] of SIZES)
    for (const [name, path] of SCREENS) {
      const file = `${name}-${width}-${mode}.png`, shot = await shoot(mode, width, height, path);
      if (update || !existsSync(`${base}/${file}`)) {
        if (!update) fresh.push(file), writeFileSync(`${out}/new/${process.platform}/${file}`, shot);
        writeFileSync(`${base}/${file}`, shot);
        continue;
      }
      const d = diff(readFileSync(`${base}/${file}`), shot), at = (s: string) => `${out}/${file.replace(".png", s)}`;
      if (!d.ok) writeFileSync(at(".actual.png"), shot), copyFileSync(`${base}/${file}`, at(".baseline.png")), d.image && writeFileSync(at(".diff.png"), d.image);
      expect(`${file}: ${d.changed} pixels changed (${(d.ratio * 100).toFixed(3)}%)`, d.ok);
    }

expect("no page errors", !errors.length);
await browser.close();
console.log(ok.map((n) => `✓ ${n}`).join("\n"));
console.log(bad.map((n) => `✗ ${n}`).join("\n"));
if (update) console.log(`wrote ${SCREENS.length * SIZES.length * 2} baselines to ${base}`);
// ::warning:: shows on the GitHub run; commit review/screens/new/<os> as test/baselines/<os> to start checking that OS
if (fresh.length) console.log(`${process.env.CI ? "::warning::" : ""}no ${process.platform} baseline for ${fresh.length} screens: wrote them to ${base} and ${out}/new; commit them to check this OS`);
if (errors.length) console.log(errors.slice(0, 3).join("\n"));
process.exit(bad.length ? 1 : 0);
