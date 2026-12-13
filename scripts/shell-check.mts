// The shell in a real browser: tsx scripts/shell-check.mts [url=http://localhost:8094]
// Wide screen: sidebar. One app only: with and without an exit code. Narrow screen: no sidebar, a Home button on a linked app.
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

const url = process.argv[2] ?? "http://localhost:8094";
const out = "review/shell";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errors: string[] = [];
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
const open = async (width: number, height: number) => {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: "dark" });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:intro", "1")` }); // the first-run intro is covered elsewhere; here it would sit over the home screen
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
};
const body = (p: Page) => p.textContent("body").then((t) => t ?? "");
const labelled = (p: Page, name: string) => p.getByLabel(name, { exact: true }).count();
const settle = (p: Page) => p.waitForTimeout(800); // redirects land after the first render
const path = (p: Page) => new URL(p.url()).pathname;
const allow = async (p: Page) => { // the first open of an app asks for consent
  const b = p.getByRole("button", { name: "Allow & open" });
  if (await b.count()) await b.click();
};

// 1. Wide: the sidebar lists apps and opens one
const wide = await open(1440, 900);
await wide.goto(url, { waitUntil: "networkidle" });
expect("wide: sidebar has Home, Habits, Food, Get more apps and Settings", (await Promise.all(["Home", "Habits", "Food", "Get more apps", "Settings"].map((n) => labelled(wide, n)))).every(Boolean));
await wide.getByLabel("Habits", { exact: true }).first().click(); // the sidebar comes first (the home grid has Habits too)
await wide.waitForURL(/\/app\/habits/);
await allow(wide);
expect("wide: clicking an app in the sidebar opens it", path(wide) === "/app/habits" && (await labelled(wide, "Get more apps")) > 0);
await wide.screenshot({ path: `${out}/1-wide.png` });

// 1b. Accessibility (axe-core): no serious or critical violation on home, Settings, Storage and an app
for (const [name, route] of [["home", "/"], ["settings", "/settings"], ["storage", "/settings/storage"], ["an app", "/app/habits"], ["data", "/data"], ["sync", "/settings/sync"], ["modes", "/settings/modes"]] as const) {
  await wide.goto(`${url}${route}`, { waitUntil: "networkidle" });
  await allow(wide);
  await settle(wide);
  const { violations } = await new AxeBuilder({ page: wide }).analyze();
  const hard = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  hard.forEach((v) => console.log(`  axe ${name}: ${v.impact} ${v.id} (${v.nodes.length}) ${v.help}\n    ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`));
  expect(`a11y: ${name} has no serious or critical axe violation`, hard.length === 0);
}

// 2. One app only, no exit code
await wide.goto(`${url}/settings/lock`, { waitUntil: "networkidle" });
await wide.getByLabel("Find an app to show alone").fill("Habits");
await wide.getByRole("button", { name: /^\S+ Habits$/u }).first().click(); // the picker's "🔥 Habits", not the sidebar row
await wide.getByRole("button", { name: "Show only Habits" }).click();
await wide.waitForURL(/\/app\/habits/);
await allow(wide);
expect("only Habits: no sidebar", (await labelled(wide, "Get more apps")) === 0);
await wide.goto(url, { waitUntil: "networkidle" });
await settle(wide);
expect("only Habits: home redirects to the app", path(wide) === "/app/habits");
await wide.goto(`${url}/app/food`, { waitUntil: "networkidle" });
await settle(wide);
expect("only Habits: another app's URL redirects to it", path(wide) === "/app/habits");
await wide.screenshot({ path: `${out}/2-only.png` });
await wide.getByRole("button", { name: "Settings" }).click();
await wide.waitForURL(/\/settings/);
await settle(wide);
expect("only Habits: the gear opens Settings", /One app only/.test(await body(wide)));
await wide.getByRole("button", { name: /^One app only/ }).first().click(); // its row on the Settings list
await wide.waitForURL(/\/settings\/lock/); await settle(wide);
expect("only Habits: its Settings page says so", /Showing only/.test(await body(wide)));
await wide.getByRole("button", { name: "Show all apps" }).click();
await wide.waitForURL((u) => u.pathname === "/");
expect("Show all apps brings the sidebar back", (await labelled(wide, "Get more apps")) > 0);

// 3. One app only with an exit code: Settings stays shut until it is entered
await wide.goto(`${url}/settings/lock`, { waitUntil: "networkidle" });
await wide.getByLabel("Find an app to show alone").fill("Habits");
await wide.getByRole("button", { name: /^\S+ Habits$/u }).first().click(); // the picker's "🔥 Habits", not the sidebar row
await wide.getByLabel("Exit code").fill("2468");
await wide.getByRole("button", { name: "Show only Habits" }).click();
await wide.waitForURL(/\/app\/habits/);
await wide.goto(`${url}/settings`, { waitUntil: "networkidle" });
await settle(wide);
expect("exit code: /settings redirects back to the app", path(wide) === "/app/habits");
await wide.getByRole("button", { name: "Unlock" }).click();
await wide.getByLabel("Exit code").fill("1357"); // only the right code opens by itself
await wide.getByLabel("Exit code").press("Enter");
await settle(wide);
expect("exit code: a wrong code does not open Settings", path(wide) === "/app/habits" && /doesn't match/.test(await body(wide)));
await wide.getByLabel("Exit code").fill("2468");
await wide.getByRole("button", { name: "Open Settings" }).click(); // the sheet no longer opens by itself on the right code
await wide.waitForURL(/\/settings/);
expect("exit code: the right code opens Settings", /One app only/.test(await body(wide)));
await wide.screenshot({ path: `${out}/3-code.png` });

// 4. Narrow: no sidebar; an app opened by link has a Home button
const narrow = await open(390, 844);
await narrow.goto(url, { waitUntil: "networkidle" });
expect("narrow: no sidebar", (await labelled(narrow, "Home")) === 0);
await narrow.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
await allow(narrow);
expect("narrow: an app opened by link has a Home button", (await narrow.getByRole("button", { name: /home/i }).count()) > 0);
await narrow.screenshot({ path: `${out}/4-narrow.png` });

// Built-in tools: the list loads with the app, a tool's code only when it first runs (its own download on the web).
await narrow.goto(`${url}/app/tool-wc`, { waitUntil: "networkidle" });
await narrow.getByRole("textbox").first().fill("one two three");
const before = await narrow.evaluate(() => performance.getEntriesByType("resource").length);
await narrow.getByRole("button", { name: "Run", exact: true }).click();
await narrow.waitForFunction(() => /Words\D*3/i.test(document.body.textContent ?? ""), null, { timeout: 15000 }).catch(() => undefined);
expect("a tool runs, its code fetched only then", /Words\D*3/i.test(await body(narrow)) && (await narrow.evaluate(() => performance.getEntriesByType("resource").length)) > before);
// 5. Shared in (the GET form of the manifest's share target): text and a link go to Save to…; an app file goes to install
await narrow.goto(`${url}/share?text=${encodeURIComponent("Buy oat milk")}&url=${encodeURIComponent("https://example.com/oat")}`, { waitUntil: "networkidle" });
expect("share: /share shows what came and asks which app", /Buy oat milk/.test(await body(narrow)) && (await narrow.getByLabel(/^Save to /).count()) > 0);
await narrow.screenshot({ path: `${out}/5-share.png` });
await narrow.getByLabel(/^Save to /).first().click();
await narrow.waitForURL(/\/app\//);
expect("share: picking an app saves it there and opens it", path(narrow).startsWith("/app/"));
await narrow.goto(`${url}/share?file=${encodeURIComponent(`${url}/catalog/apps/pomodoro-count.utopia.json`)}&name=pomodoro-count.utopia.json`, { waitUntil: "networkidle" });
await narrow.waitForURL((u) => /^\/(app\/pomodoro-count|open)/.test(u.pathname), { timeout: 10000 }).catch(() => undefined);
expect("share: an app file goes to install, not Save to…", /^\/(app\/pomodoro-count|open)/.test(path(narrow)));
const posted = await narrow.evaluate(async () => { // the POST form an installed app gets: the service worker keeps the file and sends /share its address
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }));
  const form = new FormData();
  form.set("file", new File(["a shared note"], "note.txt", { type: "text/plain" }));
  const to = new URL((await fetch("/share", { method: "POST", body: form })).url);
  return `${to.pathname} ${to.searchParams.get("name")} ${await (await fetch(to.searchParams.get("file") ?? "")).text()}`;
}).catch((e) => String(e));
expect("share: the service worker takes a posted file and opens /share with it", posted === "/share note.txt a shared note");
expect("no page errors", !errors.length);
await browser.close();
console.log(ok.map((n) => `✓ ${n}`).join("\n"));
console.log(bad.map((n) => `✗ ${n}`).join("\n"));
if (errors.length) console.log(errors.slice(0, 3).join("\n"));
process.exit(bad.length ? 1 : 0);
