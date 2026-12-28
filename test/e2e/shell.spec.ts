// The shell in a real browser. Wide screen: sidebar. One app only: with and without an exit code. Narrow screen: no sidebar, a Home button on a linked app.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { body, check, expect, test, url } from "./fixtures";

const labelled = (p: Page, name: string) => p.getByLabel(name, { exact: true }).count();
const settle = (p: Page) => p.waitForTimeout(800); // redirects land after the first render
const path = (p: Page) => new URL(p.url()).pathname;
const allow = async (p: Page) => { // the first open of an app asks for consent
  const b = p.getByRole("button", { name: "Allow & open" });
  if (await b.count()) await b.click();
};

test("wide: the sidebar, accessibility, one app only", async ({ person }) => {
  const wide = (await person({ viewport: { width: 1440, height: 900 }, serviceWorkers: "allow" })).page;
  // 1. Wide: the sidebar lists apps and opens one
  await wide.goto(url, { waitUntil: "networkidle" });
  // wait for each entry: the network can be idle while the app is still starting, and the starter apps arrive after the shell
  await Promise.all(["Home", "My Day", "Habits", "Notes", "Discover", "Settings"].map((n) => expect.soft(wide.getByLabel(n, { exact: true }).first(), `wide: sidebar has ${n}`).toBeAttached()));
  await wide.getByLabel("Habits", { exact: true }).first().click(); // the sidebar comes first (the home grid has Habits too)
  await wide.waitForURL(/\/app\/habits/);
  await allow(wide);
  check("wide: clicking an app in the sidebar opens it", path(wide) === "/app/habits" && (await labelled(wide, "Discover")) > 0);

  // 1b. Accessibility (axe-core): no serious or critical violation on home, Settings, Storage and an app
  for (const [name, route] of [["home", "/"], ["settings", "/settings"], ["storage", "/settings/storage"], ["an app", "/app/habits"], ["data", "/data"], ["sync", "/settings/sync"], ["modes", "/settings/modes"]] as const) {
    await wide.goto(`${url}${route}`, { waitUntil: "networkidle" });
    await allow(wide);
    await settle(wide);
    const { violations } = await new AxeBuilder({ page: wide }).analyze();
    const hard = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    check(`a11y: ${name} has no serious or critical axe violation`, hard.length === 0, hard.map((v) => `${v.impact} ${v.id} (${v.nodes.length}) ${v.help}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`).join("; "));
  }

  // 2. One app only, no exit code
  await wide.goto(`${url}/settings/lock`, { waitUntil: "networkidle" });
  await wide.getByLabel("Find an app to show alone").fill("Habits");
  await wide.getByRole("button", { name: "Habits", exact: true }).last().click(); // the picker's row (an icon, then "Habits"), after the sidebar's
  await wide.getByRole("button", { name: "Show only Habits" }).click();
  await wide.waitForURL(/\/app\/habits/);
  await allow(wide);
  check("only Habits: no sidebar", (await labelled(wide, "Discover")) === 0);
  await wide.goto(url, { waitUntil: "networkidle" });
  await settle(wide);
  check("only Habits: home redirects to the app", path(wide) === "/app/habits");
  await wide.goto(`${url}/app/food`, { waitUntil: "networkidle" });
  await settle(wide);
  check("only Habits: another app's URL redirects to it", path(wide) === "/app/habits");
  await wide.getByRole("button", { name: "Settings" }).click();
  await wide.waitForURL(/\/settings/);
  await settle(wide);
  check("only Habits: the gear opens Settings", /Privacy & security/.test(await body(wide)));
  await wide.getByRole("button", { name: /^Privacy & security/ }).first().click(); // One app only is a row of that group
  await settle(wide);
  await wide.getByRole("button", { name: /^One app only/ }).first().click();
  await wide.waitForURL(/\/settings\/lock/); await settle(wide);
  check("only Habits: its Settings page says so", /Showing only/.test(await body(wide)));
  await wide.getByRole("button", { name: "Show all apps" }).click();
  await wide.waitForURL((u) => u.pathname === "/");
  check("Show all apps brings the sidebar back", (await labelled(wide, "Discover")) > 0);

  // 3. One app only with an exit code: Settings stays shut until it is entered
  await wide.goto(`${url}/settings/lock`, { waitUntil: "networkidle" });
  await wide.getByLabel("Find an app to show alone").fill("Habits");
  await wide.getByRole("button", { name: "Habits", exact: true }).last().click(); // the picker's row (an icon, then "Habits"), after the sidebar's
  await wide.getByLabel("Exit code").fill("2468");
  await wide.getByRole("button", { name: "Show only Habits" }).click();
  await wide.waitForURL(/\/app\/habits/);
  await wide.goto(`${url}/settings`, { waitUntil: "networkidle" });
  await settle(wide);
  check("exit code: /settings redirects back to the app", path(wide) === "/app/habits");
  await wide.getByRole("button", { name: "Unlock" }).click();
  await wide.getByLabel("Exit code").fill("1357"); // only the right code opens by itself
  await wide.getByLabel("Exit code").press("Enter");
  await settle(wide);
  check("exit code: a wrong code does not open Settings", path(wide) === "/app/habits" && /doesn't match/.test(await body(wide)));
  await wide.getByLabel("Exit code").fill("2468");
  await wide.getByRole("button", { name: "Open Settings" }).click(); // the sheet no longer opens by itself on the right code
  await wide.waitForURL(/\/settings/);
  check("exit code: the right code opens Settings", /Privacy & security/.test(await body(wide)));
});

test("narrow: no sidebar, shared in", async ({ person }) => {
  const narrow = (await person({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" })).page;
  // 4. Narrow: no sidebar; an app opened by link has a Home button
  await narrow.goto(url, { waitUntil: "networkidle" });
  await narrow.getByRole("tablist").waitFor().catch(() => undefined);
  check("narrow: no sidebar (the tab bar is there instead)", (await narrow.locator("[role=navigation]").count()) === 0 && (await narrow.getByRole("tablist").count()) > 0);
  await narrow.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  await allow(narrow);
  check("narrow: an app opened by link has a Home button", (await narrow.getByRole("button", { name: /home/i }).count()) > 0);

  // 5. Shared in (the GET form of the manifest's share target): text and a link go to Save to…; an app file goes to install
  await narrow.goto(`${url}/share?text=${encodeURIComponent("Buy oat milk")}&url=${encodeURIComponent("https://example.com/oat")}`, { waitUntil: "networkidle" });
  check("share: /share shows what came and asks which app", /Buy oat milk/.test(await body(narrow)) && (await narrow.getByLabel(/^Save to /).count()) > 0);
  await narrow.getByLabel(/^Save to /).first().click();
  await narrow.waitForURL(/\/app\//);
  check("share: picking an app saves it there and opens it", path(narrow).startsWith("/app/"));
  await narrow.goto(`${url}/share?file=${encodeURIComponent(`${url}/catalog/apps/pomodoro-count.utopia.json`)}&name=pomodoro-count.utopia.json`, { waitUntil: "networkidle" });
  await narrow.waitForURL((u) => /^\/(app\/pomodoro-count|open)/.test(u.pathname), { timeout: 10000 }).catch(() => undefined);
  check("share: an app file goes to install, not Save to…", /^\/(app\/pomodoro-count|open)/.test(path(narrow)));
  const posted = await narrow.evaluate(async () => { // the POST form an installed app gets: the service worker keeps the file and sends /share its address
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }));
    const form = new FormData();
    form.set("file", new File(["a shared note"], "note.txt", { type: "text/plain" }));
    const to = new URL((await fetch("/share", { method: "POST", body: form })).url);
    return `${to.pathname} ${to.searchParams.get("name")} ${await (await fetch(to.searchParams.get("file") ?? "")).text()}`;
  }).catch((e) => String(e));
  check("share: the service worker takes a posted file and opens /share with it", posted === "/share note.txt a shared note");
});

test("a built-in tool's code is fetched only when it first runs", async ({ person, request }) => {
  const pack = await request.get(`${url}/toolpack/index.json`).then((r) => r.headers()["content-type"]?.includes("json"), () => false);
  test.skip(!pack, "the tools pack is laid over the build from the tools branch (npm run tools:dev); this build has none");
  const narrow = (await person({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" })).page;
  await narrow.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  await allow(narrow);
  // the list loads with the app, a tool's code only when it first runs (its own download on the web)
  await narrow.goto(`${url}/app/tool-wc`, { waitUntil: "networkidle" });
  await narrow.getByRole("textbox").first().fill("one two three");
  const before = await narrow.evaluate(() => performance.getEntriesByType("resource").length);
  await narrow.getByRole("button", { name: "Run", exact: true }).click();
  await narrow.waitForFunction(() => /Words\D*3/i.test(document.body.textContent ?? ""), null, { timeout: 15000 }).catch(() => undefined);
  check("a tool runs, its code fetched only then", /Words\D*3/i.test(await body(narrow)) && (await narrow.evaluate(() => performance.getEntriesByType("resource").length)) > before);
});

test("wide: a fresh profile's sidebar lists the starter apps without a reload", async ({ person }) => {
  const p = (await person({ viewport: { width: 1440, height: 900 } })).page;
  await p.goto(`${url}/settings`, { waitUntil: "networkidle" });
  await p.getByLabel("Habits", { exact: true }).first().waitFor({ timeout: 8000 }).catch(() => {});
  check("wide fresh: sidebar lists the three starters: My Day, Habits and Notes", (await Promise.all(["My Day", "Habits", "Notes"].map((n) => labelled(p, n)))).every(Boolean));
});

test("home journey: search and Add on top, find an app by typing its name, open it", async ({ person }) => {
  const p = (await person({ viewport: { width: 390, height: 844 } })).page;
  await p.goto(url, { waitUntil: "networkidle" });
  const add = p.getByRole("button", { name: "Get more apps" }), search = p.getByRole("button", { name: /^Search, ask or make$/ });
  await add.first().waitFor({ timeout: 15000 });
  check("home: one Add entry and one search entry on a phone", (await add.count()) === 1 && (await search.count()) === 1);
  check("home: the old 'Get more' tile and 'New workspace' button are gone", (await p.getByRole("button", { name: /^(Get more|New workspace)$/ }).count()) === 0);
  await search.click();
  await p.waitForURL(/\/find/);
  await p.locator('input[aria-label="Search your apps"]').last().fill("Habits");
  await p.keyboard.press("Enter"); // the first row opens
  await p.waitForURL(/\/app\/habits/);
  await allow(p);
  check("home journey: typing Habits and Enter opens the app", path(p).startsWith("/app/habits"));
});
