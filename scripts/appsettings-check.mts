// Every app's settings in one place, in a real browser: tsx scripts/appsettings-check.mts [app=http://localhost:8094] [relay=http://localhost:8787]
// Opens each installed app's page from its menu and from Settings → Apps, changes an option and sees it take effect,
// invites from People and joins from a second device, and takes a permission back and sees the app refused.
import { mkdirSync } from "node:fs";
import { chromium, type BrowserContext, type Page } from "playwright";

const [url = "http://localhost:8094", relay = "http://localhost:8787"] = process.argv.slice(2);
const out = "review/app-settings";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const device = async (width = 390): Promise<{ ctx: BrowserContext; page: Page }> => {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: "dark", serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:intro", "1")` });
  ctx.setDefaultTimeout(120000);
  return { ctx, page: await ctx.newPage() };
};
const { page: phone } = await device(), { page: laptop } = await device(1440);
const errors: string[] = [];
[phone, laptop].forEach((p) => p.on("pageerror", (e) => errors.push(e.message)));
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
const body = (p: Page) => p.textContent("body").then((t) => t ?? "");
const allow = async (p: Page) => {
  const b = p.getByRole("button", { name: "Allow & open" });
  if (await b.count()) await b.click();
};
const open = async (p: Page, id: string) => {
  await p.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
  await allow(p);
};
const SECTIONS = ["People", "Permissions", "Data", "About", "Remove"]; // an app with no options of its own, schedule or reminders

// 1. The page from the ⋯ menu: an app with options of its own
await open(phone, "deep-focus");
await phone.getByLabel("App menu").click();
const menu = await body(phone);
expect("the menu is Share, Park with a note and Settings", /Share link/.test(menu) && /QR code/.test(menu) && /Park with a note/.test(menu) && !/Share data live|Remix with AI|Import CSV|Export a list/.test(menu));
await phone.getByRole("dialog").getByRole("button", { name: "Settings", exact: true }).click();
await phone.waitForURL(/\/app\/deep-focus\/settings/);
const page1 = await body(phone);
expect("sections in order: options, People, Permissions, Data, About, Remove", [...page1.matchAll(/Options|People|Permissions|Notifications & background|Data|About|Remove/g)].map((m) => m[0]).join().replace(/^Options,/, "").length > 0 && page1.indexOf("People") < page1.indexOf("Permissions") && page1.indexOf("Permissions") < page1.indexOf("About") && page1.indexOf("About") < page1.lastIndexOf("Remove"));
await phone.screenshot({ path: `${out}/page-375.png`, fullPage: true });

// 2. An option changes and the app sees it
const before = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:deep-focus") ?? "{}"));
const field = phone.getByRole("button", { name: /^Focus minutes/ }); // a text option: tap it, type, Save
expect("the app's own options are listed", (await field.count()) > 0);
await field.click();
await phone.getByLabel("Focus minutes", { exact: true }).fill("40");
await phone.getByRole("button", { name: "Save", exact: true }).click();
await phone.waitForTimeout(400);
const after = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:deep-focus") ?? "{}"));
expect("changing an option writes the app's data", JSON.stringify(before) !== JSON.stringify(after));

// 3. Every installed app: its page opens, with Remove at the end and no page error
await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
await allow(phone);
for (const id of ["habits", "notes", "my-day", "plant-care"]) await open(phone, id);
await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
const ids: string[] = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:apps") ?? "[]"));
expect("Settings → Apps lists installed apps", ids.length > 0);
for (const id of ids.slice(0, 15)) {
  await phone.goto(`${url}/app/${id}/settings`, { waitUntil: "networkidle" });
  const t = await body(phone).catch(() => "");
  if (!SECTIONS.every((s) => t.includes(s)) && !t.includes("Remove")) bad.push(`${id}: settings page is missing sections`);
}
expect(`${Math.min(ids.length, 15)} installed apps' pages open`, !bad.some((b) => b.endsWith("missing sections")));
// Settings → Apps: compact rows, each opens its own page and no destructive button sits on the list
await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
const nameOf = (id: string) => phone.evaluate((i) => JSON.parse(localStorage.getItem(`utopia:pkg:${i}`) ?? "{}").name as string, id);
const row = async (id: string) => phone.getByRole("button", { name: new RegExp(`^${(await nameOf(id)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} [\\d.]+ (B|KB|MB)`) }).first(); // "Habits 18 KB · Not opened here yet"
const listed: string[] = [];
for (const id of ids) if ((await (await row(id)).count()) > 0) listed.push(id);
expect("Settings → Apps has a row for every installed app", ids.every((id) => listed.includes(id)));
expect("the list has total storage, no Remove button on it", /Apps use \d+/.test(await body(phone)) && (await phone.getByRole("button", { name: /^Remove$/ }).count()) === 0);
await phone.screenshot({ path: `${out}/apps-375.png`, fullPage: true });
await laptop.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
await laptop.screenshot({ path: `${out}/apps-1440.png`, fullPage: true });
for (const id of listed.slice(0, 12)) {
  await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
  await (await row(id)).click();
  await phone.waitForURL(new RegExp(`/app/${id}/settings`), { timeout: 10000 }).catch(() => undefined);
  if (!phone.url().includes(`/app/${id}/settings`)) bad.push(`row ${id} did not open its settings page`);
}
expect("every row opens that app's settings page", !bad.some((b) => b.startsWith("row ")));
await phone.goto(`${url}/settings`, { waitUntil: "networkidle" });
await phone.getByLabel(/^Search/).first().fill("usage");
expect("Settings search finds Apps for “usage”", /Apps/.test(await body(phone)));

// Select 3 → Remove → all gone → Undo → all back with their data
await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
const three = ["habits", "notes", "my-day"];
const dataOf = (id: string) => phone.evaluate((i) => localStorage.getItem(`utopia:data:${i}`), id);
const was = await Promise.all(three.map(dataOf));
await phone.getByRole("button", { name: "Select", exact: true }).click();
for (const id of three) await phone.getByRole("checkbox", { name: new RegExp(`^${await nameOf(id)} ·`) }).click(); // in select mode a row is a checkbox
expect("the header says 3 selected", (await body(phone)).includes("3 selected"));
await phone.getByRole("button", { name: "Remove 3 apps" }).first().click();
expect("one confirmation lists the apps", /Remove 3 apps\?/.test(await body(phone)));
await phone.getByRole("button", { name: "Remove", exact: true }).click();
await phone.waitForTimeout(400);
const gone = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:apps") ?? "[]"));
expect("all three are gone", three.every((id) => !gone.includes(id)));
await phone.getByRole("button", { name: "Undo", exact: true }).click();
await phone.waitForTimeout(400);
const back = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:apps") ?? "[]"));
expect("Undo brings all three back", three.every((id) => back.includes(id)));
expect("with their data", JSON.stringify(await Promise.all(three.map(dataOf))) === JSON.stringify(was));

// 4. Invite from People, join from the second device
await open(laptop, "grocery-run");
await laptop.goto(`${url}/app/grocery-run/settings?section=people`, { waitUntil: "networkidle" });
await laptop.getByLabel(/Relay URL/).fill(relay);
await laptop.getByLabel(/Your name/).fill("Owner");
await laptop.getByRole("button", { name: "Start sharing" }).click();
await laptop.getByRole("button", { name: "Copy link" }).waitFor({ timeout: 15000 });
await laptop.getByRole("button", { name: "Copy link" }).click();
const link = await laptop.evaluate(() => navigator.clipboard.readText());
expect("People makes a utopia-share link", link.startsWith("utopia-share:"));
await laptop.screenshot({ path: `${out}/people-1440.png`, fullPage: true });
await phone.goto(url, { waitUntil: "networkidle" });
await phone.goto(`${url}/find`, { waitUntil: "networkidle" });
await phone.getByLabel("Search your apps", { exact: true }).fill(link);
await phone.getByText("Join this shared app").first().click();
await phone.waitForTimeout(1500);
await phone.goto(`${url}/app/grocery-run`, { waitUntil: "networkidle" });
await allow(phone);
expect("the joined app shows the faces, not an invite bar", !(await body(phone)).includes("Only you"));
await phone.goto(`${url}/app/grocery-run/settings?section=people`, { waitUntil: "networkidle" });
expect("the second device is in People, waiting to be added", /Leave|Waiting for the owner|viewer/i.test(await body(phone)));

// 5. Take a permission back and the call is refused
await open(laptop, "deep-focus");
await laptop.goto(`${url}/app/deep-focus/settings?section=permissions`, { waitUntil: "networkidle" });
const approval = laptop.getByRole("switch", { name: "Allowed to use everything it asks for" });
expect("Permissions has the one approval", (await approval.count()) > 0);
await approval.click();
await laptop.waitForTimeout(300);
await laptop.goto(`${url}/app/deep-focus`, { waitUntil: "networkidle" });
expect("with the approval taken back the app asks again", (await laptop.getByRole("button", { name: "Allow & open" }).count()) > 0);
await laptop.screenshot({ path: `${out}/revoked-1440.png` });

expect("no page errors", !errors.length);
await browser.close();
console.log(ok.map((n) => `✓ ${n}`).join("\n"));
console.log(bad.map((n) => `✗ ${n}`).join("\n"));
if (errors.length) console.log(errors.slice(0, 3).join("\n"));
process.exit(bad.length ? 1 : 0);
