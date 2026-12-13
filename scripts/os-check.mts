// The OS in a real browser, two "devices": tsx scripts/os-check.mts [app=http://localhost:8094] [relay=http://localhost:8787] [source=<app>/catalog/index.json]
// Coming up, cross-app My Day, encrypted sync between devices, a signed source update, trends and better fields.
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";

const [url = "http://localhost:8094", relay = "http://localhost:8787", source = `${url}/catalog/index.json`] = process.argv.slice(2);
const out = "review/os";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const device = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", serviceWorkers: "block" });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:intro", "1")` }); // the first-run intro is covered elsewhere; here it would sit over the home screen
  return ctx.newPage();
}; // the offline worker would answer fetches before page.route sees them
const phone = await device(), laptop = await device();
const errors: string[] = [];
[phone, laptop].forEach((p) => p.on("pageerror", (e) => errors.push(e.message)));
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
const body = (p: Page) => p.textContent("body").then((t) => t ?? "");
const code = `test-${Date.now().toString(36)}`;
const sync = async (p: Page) => {
  await p.goto(`${url}/settings/storage`, { waitUntil: "networkidle" });
  await p.getByText("All your devices", { exact: true }).click();
  await p.getByLabel("More", { exact: true }).click();
  await p.getByLabel("Relay URL").fill(relay);
  await p.getByLabel("Sync code").fill(code);
  await p.getByRole("button", { name: "Sync now" }).click();
  await p.getByText(/✓ Synced|✗/).waitFor({ timeout: 20000 });
  return body(p);
};

// 1. Home: what's coming up across apps
await phone.clock.install({ time: new Date("2026-12-07T09:00:00") }); // the pantry's expiry dates are fixed: look at it the week they are due
await phone.goto(url, { waitUntil: "networkidle" });
expect("home shows what's next across apps", /Coming up[\s\S]*Today · (Food|My Day)/.test(await body(phone))); // the soonest dated item of any app: My Day's sample tasks are due today // the springboard home's "Next" tile (the index home says "Coming up")
await phone.screenshot({ path: `${out}/1-home.png` });
await phone.clock.resume(); // the date stays, but time runs again: waitForFunction and the app's own timers need it

// 2. My Day reads Habits + Food after consent
await phone.goto(`${url}/app/my-day`, { waitUntil: "networkidle" });
expect("consent names the other apps' data", /Read your Habits › habits[\s\S]*Read your Food › shopping/.test(await body(phone)));
await phone.getByRole("button", { name: "Allow & open" }).click();
expect("My Day shows live habits + shopping", /Habits left[\s\S]*⬜️[\s\S]*To buy[\s\S]*🛒 Lemon/.test(await body(phone)));
await phone.screenshot({ path: `${out}/2-my-day.png`, fullPage: true });

// 3. Encrypted sync: phone installs an app and checks a habit; the laptop gets both
await phone.goto(`${url}/app/reading-list`, { waitUntil: "networkidle" });
await phone.getByRole("button", { name: "Allow & open" }).click();
await phone.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
const allow = phone.getByRole("button", { name: "Allow & open" });
if (await allow.count()) await allow.click();
await phone.getByText("⬜️").first().click();
await phone.waitForTimeout(300);
expect("phone syncs", (await sync(phone)).includes("✓ Synced"));
expect("laptop syncs with the same code", (await sync(laptop)).includes("✓ Synced"));
await laptop.goto(url, { waitUntil: "networkidle" });
expect("laptop has the app installed on the phone", await laptop.getByText("Reading List").first().waitFor({ timeout: 15000 }).then(() => true, () => false)); // the home lists it once the synced library loads
await laptop.goto(`${url}/app/my-day`, { waitUntil: "networkidle" });
const laptopAllow = laptop.getByRole("button", { name: "Allow & open" });
expect("consent doesn't sync: My Day asks again on the laptop", (await laptopAllow.count()) > 0);
if (await laptopAllow.count()) await laptopAllow.click();
const phoneLeft = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:habits")!).habits.filter((h: { done: boolean }) => !h.done).length);
const laptopLeft = ((await body(laptop)).match(/Habits left([\s\S]*?)To buy/)?.[1].match(/⬜️/g) ?? []).length; // My Day lists the habits still owed today
expect(`laptop's My Day sees the phone's habit check (${phoneLeft} left)`, laptopLeft === phoneLeft);
await laptop.screenshot({ path: `${out}/3-laptop-synced.png` });

// 4. A signed source: an update arrives, downloads in full, and pins the app to its publisher.
// Staged on a catalog app (not a starter: those refresh from the build): its stored copy is marked older and unpinned.
// (A listing can't just claim a newer rev any more: the download must hash to the listed rev.)
const upd = "reward-chart";
await phone.goto(`${url}/app/${upd}`, { waitUntil: "networkidle" });
await phone.getByRole("button", { name: "Allow & open" }).click(); // opening an app asks first; the app is stored once it is allowed
await phone.waitForFunction((id) => !!localStorage.getItem(`utopia:pkg:${id}`), upd);
await phone.evaluate(async (id) => {
  const k = `utopia:pkg:${id}`, p = JSON.parse(localStorage.getItem(k) ?? "{}");
  localStorage.setItem(k, JSON.stringify({ ...p, utopia: { ...p.utopia, rev: "older" } }));
  localStorage.removeItem(`utopia:signer:${id}`);
  await new Promise((r) => setTimeout(r, 300)); // the web mirror writes to IndexedDB a moment later
}, upd);
await phone.goto(`${url}/settings/sources`, { waitUntil: "networkidle" });
await phone.getByLabel("App sources", { exact: true }).fill(source);
await phone.getByRole("button", { name: "Save & refresh" }).click();
await phone.waitForTimeout(500);
await phone.goto(`${url}/discover`, { waitUntil: "networkidle" });
await phone.getByPlaceholder("Search apps").fill("Reward Chart");
expect("Discover offers the source's update", (await body(phone)).includes("Update"));
await phone.getByText("Update").first().click();
await phone.waitForURL(new RegExp(`/app/${upd}`), { timeout: 10000 }).catch(() => undefined);
expect("Update downloads the full app from the source and opens it", new RegExp(`/app/${upd}`).test(phone.url()));
await phone.goto(`${url}/settings`, { waitUntil: "networkidle" });
expect("updated app is pinned to its publisher", await phone.evaluate((id) => !!localStorage.getItem(`utopia:signer:${id}`), upd));

// 5. Trends, date picker chips, steppers
await phone.goto(`${url}/app/bird-sightings`, { waitUntil: "networkidle" });
await phone.getByRole("button", { name: /Allow & open|^\+ / }).first().waitFor(); // the app installs from the catalog as the page opens: the consent or the app, whichever comes first
if (await allow.count()) await allow.click();
expect("log apps show a two-week trend + this week", /Last 2 weeks|last 2 weeks/.test(await body(phone)) && (await body(phone)).includes("This week"));
await phone.getByRole("button", { name: /^\+ / }).click();
expect("dates have Today/Tomorrow chips; numbers have −/+", (await phone.getByRole("button", { name: "Tomorrow" }).count()) > 0 && (await phone.getByRole("button", { name: /Increase/ }).count()) > 0);
await phone.screenshot({ path: `${out}/5-form.png` });

expect("no page errors", !errors.length);
await browser.close();
console.log(ok.map((n) => `✓ ${n}`).join("\n"));
console.log(bad.map((n) => `✗ ${n}`).join("\n"));
if (errors.length) console.log(errors.slice(0, 3).join("\n"));
process.exit(bad.length ? 1 : 0);
