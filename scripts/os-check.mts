// The OS in a real browser, two "devices": tsx scripts/os-check.mts [app=http://localhost:8094] [relay=http://localhost:8787] [source=<app>/repo.json]
// Coming up, cross-app My Day, encrypted sync between devices, a signed source update, trends and better fields.
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";

const [url = "http://localhost:8094", relay = "http://localhost:8787", source = `${url}/repo.json`] = process.argv.slice(2);
const out = "review/os";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const device = async () => (await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark" })).newPage();
const phone = await device(), laptop = await device();
const errors: string[] = [];
[phone, laptop].forEach((p) => p.on("pageerror", (e) => errors.push(e.message)));
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
const body = (p: Page) => p.textContent("body").then((t) => t ?? "");
const code = `test-${Date.now().toString(36)}`;
const sync = async (p: Page) => {
  await p.goto(`${url}/settings`, { waitUntil: "networkidle" });
  await p.getByLabel("Relay URL").fill(relay);
  await p.getByLabel("Sync code").fill(code);
  await p.getByRole("button", { name: "Sync now" }).click();
  await p.getByText(/✓ Synced|✗/).waitFor({ timeout: 20000 });
  return body(p);
};

// 1. Home: what's coming up across apps
await phone.goto(url, { waitUntil: "networkidle" });
expect("home shows Coming up from Food's pantry", /Coming up[\s\S]*Eggs/.test(await body(phone)));
await phone.screenshot({ path: `${out}/1-home.png` });

// 2. My Day reads Habits + Food after consent
await phone.goto(`${url}/app/my-day`, { waitUntil: "networkidle" });
expect("consent names the other apps' data", /Read your Habits › habits[\s\S]*Read your Food › shopping/.test(await body(phone)));
await phone.getByRole("button", { name: "Allow & open" }).click();
expect("My Day shows live habits + shopping", /Habits done[\s\S]*\d\/\d[\s\S]*Shopping list[\s\S]*Lemons/.test(await body(phone)));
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
expect("laptop has the app installed on the phone", (await body(laptop)).includes("Reading List"));
await laptop.goto(`${url}/app/my-day`, { waitUntil: "networkidle" });
const phoneDone = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:habits")!).habits.filter((h: { done: boolean }) => h.done).length);
expect(`laptop's My Day sees the phone's habit check (${phoneDone} done)`, (await body(laptop)).includes(`${phoneDone}/`));
await laptop.screenshot({ path: `${out}/3-laptop-synced.png` });

// 4. A signed source: update arrives, and the consent shows the publisher
// (the source announces a newer My Day revision than the one installed)
await phone.route(source, async (r) => {
  const j = await (await r.fetch()).json();
  for (const p of Array.isArray(j) ? j : j.apps) if (p.utopia.id === "my-day") p.utopia.rev = "next";
  await r.fulfill({ json: j });
});
await phone.goto(`${url}/settings`, { waitUntil: "networkidle" });
await phone.getByLabel("App sources").fill(source);
await phone.getByRole("button", { name: "Save & refresh" }).click();
await phone.waitForTimeout(500);
await phone.goto(`${url}/discover`, { waitUntil: "networkidle" });
await phone.getByPlaceholder("Search apps").fill("My Day");
expect("Discover offers the source's update", (await body(phone)).includes("Update"));
await phone.getByText("Update").first().click();
await phone.waitForURL(/\/app\/my-day/, { timeout: 10000 }).catch(() => undefined);
expect("Update downloads the full app from the source and opens it", /\/app\/my-day/.test(phone.url()));
await phone.goto(`${url}/settings`, { waitUntil: "networkidle" });
expect("updated app is pinned to its publisher", await phone.evaluate(() => !!localStorage.getItem("utopia:signer:my-day")));

// 5. Trends, date picker chips, steppers
await phone.goto(`${url}/app/bird-sightings`, { waitUntil: "networkidle" });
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
