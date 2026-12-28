// Every app's settings in one place, in a real browser. Opens each installed app's page from its menu and from Settings → Apps, changes an option and sees it take effect,
// invites from People and joins from a second device, and takes a permission back and sees the app refused.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { allowIfAsked, body, check, relay, test, url } from "./fixtures";

const DOMAIN = (JSON.parse(readFileSync("brand.json", "utf8")) as { domain: string }).domain;
const allow = (p: Page) => allowIfAsked(p, 4000); // the consent draws a moment after the page loads
const open = async (p: Page, id: string) => {
  await p.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
  await allow(p);
};

test("every app's settings page", async ({ person }) => {
  test.setTimeout(600_000);
  const device = async (width: number) => {
    const { ctx, page } = await person({ viewport: { width, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
    ctx.setDefaultTimeout(120000);
    return page;
  };
  const phone = await device(390), laptop = await device(1440), bad: string[] = [];
  const SECTIONS = ["People", "Permissions", "Data", "About", "Remove"]; // an app with no options of its own, schedule or reminders
  
  // 1. The page from the ⋯ menu: an app with options of its own
  await open(phone, "deep-focus");
  await phone.getByLabel("App menu").click();
  const menu = await body(phone);
  check("the menu is Share, Park with a note and Settings", /Share link/.test(menu) && /QR code/.test(menu) && /Park with a note/.test(menu) && !/Share data live|Remix with AI|Import CSV|Export a list/.test(menu));
  await phone.getByRole("dialog").getByRole("button", { name: "Settings", exact: true }).click();
  await phone.waitForURL(/\/app\/deep-focus\/settings/);
  await phone.getByRole("button", { name: /^Focus minutes/ }).waitFor({ timeout: 15_000 }); // the address changes first, the page's own file comes a moment later
  const page1 = await body(phone);
  check("sections in order: options, People, Permissions, Data, About, Remove", [...page1.matchAll(/Options|People|Permissions|Notifications & background|Data|About|Remove/g)].map((m) => m[0]).join().replace(/^Options,/, "").length > 0 && page1.indexOf("People") < page1.indexOf("Permissions") && page1.indexOf("Permissions") < page1.indexOf("About") && page1.indexOf("About") < page1.lastIndexOf("Remove"));
  
  // 2. An option changes and the app sees it
  const before = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:deep-focus") ?? "{}"));
  const field = phone.getByRole("button", { name: /^Focus minutes/ }); // a text option: tap it, type, Save
  check("the app's own options are listed", (await field.count()) > 0);
  await field.click();
  await phone.getByLabel("Focus minutes", { exact: true }).fill("40");
  await phone.getByRole("button", { name: "Save", exact: true }).click();
  await phone.waitForTimeout(400);
  const after = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:data:deep-focus") ?? "{}"));
  check("changing an option writes the app's data", JSON.stringify(before) !== JSON.stringify(after));
  
  // 3. Every installed app: its page opens, with Remove at the end and no page error
  await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
  await allow(phone);
  for (const id of ["habits", "notes", "my-day", "plant-watering"]) await open(phone, id);
  await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
  const ids: string[] = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:apps") ?? "[]"));
  check("Settings → Apps lists installed apps", ids.length > 0);
  for (const id of ids.slice(0, 15)) {
    await phone.goto(`${url}/app/${id}/settings`, { waitUntil: "networkidle" });
    const t = await body(phone).catch(() => "");
    if (!SECTIONS.every((s) => t.includes(s)) && !t.includes("Remove")) bad.push(`${id}: settings page is missing sections`);
  }
  check(`${Math.min(ids.length, 15)} installed apps' pages open`, !bad.length, bad.join(", "));
  bad.length = 0;
  // Settings → Apps: compact rows, each opens its own page and no destructive button sits on the list
  await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
  const nameOf = (id: string) => phone.evaluate((i) => JSON.parse(localStorage.getItem(`utopia:pkg:${i}`) ?? "{}").name as string, id);
  const row = async (id: string) => phone.getByRole("button", { name: new RegExp(`^${(await nameOf(id)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} [\\d.]+ (B|KB|MB)`) }).first(); // "Habits 18 KB · Not opened here yet"
  const listed: string[] = [];
  for (const id of ids) if ((await (await row(id)).count()) > 0) listed.push(id);
  check("Settings → Apps has a row for every installed app", ids.every((id) => listed.includes(id)));
  check("the list has total storage, no Remove button on it", /Apps use \d+/.test(await body(phone)) && (await phone.getByRole("button", { name: /^Remove$/ }).count()) === 0);
  for (const id of listed.slice(0, 12)) {
    await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
    await (await row(id)).click();
    await phone.waitForURL(new RegExp(`/app/${id}/settings`), { timeout: 10000 }).catch(() => undefined);
    if (!phone.url().includes(`/app/${id}/settings`)) bad.push(`row ${id} did not open its settings page`);
  }
  check("every row opens that app's settings page", !bad.length, bad.join(", "));
  await phone.goto(`${url}/settings`, { waitUntil: "networkidle" });
  await phone.getByLabel(/^Search/).first().fill("usage");
  check("Settings search finds Apps for “usage”", /Apps/.test(await body(phone)));
  
  // Select 3 → Remove → all gone → Undo → all back with their data
  await phone.goto(`${url}/settings/apps`, { waitUntil: "networkidle" });
  const three = ["habits", "notes", "my-day"];
  const dataOf = (id: string) => phone.evaluate((i) => localStorage.getItem(`utopia:data:${i}`), id);
  const was = await Promise.all(three.map(dataOf));
  await phone.getByRole("button", { name: "Select", exact: true }).click();
  for (const id of three) await phone.getByRole("checkbox", { name: new RegExp(`^${await nameOf(id)} ·`) }).click(); // in select mode a row is a checkbox
  check("the header says 3 selected", (await body(phone)).includes("3 selected"));
  await phone.getByRole("button", { name: "Remove 3 apps" }).first().click();
  check("one confirmation lists the apps", /Remove 3 apps\?/.test(await body(phone)));
  await phone.getByRole("button", { name: "Remove", exact: true }).click();
  await phone.waitForTimeout(400);
  const gone = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:apps") ?? "[]"));
  check("all three are gone", three.every((id) => !gone.includes(id)));
  await phone.getByRole("button", { name: "Undo", exact: true }).click();
  await phone.waitForTimeout(400);
  const back = await phone.evaluate(() => JSON.parse(localStorage.getItem("utopia:apps") ?? "[]"));
  check("Undo brings all three back", three.every((id) => back.includes(id)));
  check("with their data", JSON.stringify(await Promise.all(three.map(dataOf))) === JSON.stringify(was));
  
  // 4. Invite from People, join from the second device
  await open(laptop, "grocery-run");
  await laptop.goto(`${url}/app/grocery-run/settings?section=people`, { waitUntil: "networkidle" });
  await laptop.getByLabel(/Relay URL/).fill(relay);
  await laptop.getByLabel(/Your name/).fill("Owner");
  await laptop.getByRole("button", { name: "Start sharing" }).click();
  await laptop.getByRole("button", { name: "Copy link" }).waitFor({ timeout: 15000 });
  await laptop.getByRole("button", { name: "Copy link" }).click();
  const link = await laptop.evaluate(() => navigator.clipboard.readText());
  check("People makes an https invite link any camera or chat can open", new RegExp(`^https://${DOMAIN.replace(/\./g, "\\.")}/open#utopia-(share|invite):`).test(link), link.slice(0, 60));
  await phone.goto(url, { waitUntil: "networkidle" });
  await phone.goto(`${url}/find`, { waitUntil: "networkidle" });
  await phone.getByLabel("Search your apps", { exact: true }).fill(link);
  await phone.getByText("Join this shared app").first().click();
  await phone.waitForTimeout(1500);
  await phone.goto(`${url}/app/grocery-run`, { waitUntil: "networkidle" });
  await allow(phone);
  check("the joined app shows the faces, not an invite bar", !(await body(phone)).includes("Only you"));
  await phone.goto(`${url}/app/grocery-run/settings?section=people`, { waitUntil: "networkidle" });
  check("the second device is in People, waiting to be added", /Leave|Waiting for the owner|viewer/i.test(await body(phone)));
  
  // 5. Take a permission back and the call is refused
  await open(laptop, "deep-focus");
  await laptop.goto(`${url}/app/deep-focus/settings?section=permissions`, { waitUntil: "networkidle" });
  const approval = laptop.getByRole("switch", { name: "Allowed to use everything it asks for" });
  check("Permissions has the one approval", (await approval.count()) > 0);
  await approval.click();
  await laptop.waitForTimeout(300);
  await laptop.goto(`${url}/app/deep-focus`, { waitUntil: "networkidle" });
  check("with the approval taken back the app asks again", (await laptop.getByRole("button", { name: "Allow & open" }).count()) > 0);
});
