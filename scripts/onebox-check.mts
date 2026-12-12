// The one box in real browsers: tsx scripts/onebox-check.mts [--browser chromium,webkit,firefox] [--url http://localhost:8094] [--relay http://localhost:8787]
// WebKit is not run on macOS (its Playwright build prompts for a keychain item): it is skipped with that reason printed, and CI runs it on Linux. Chromium and Firefox run locally.
// At 375 (phone) and 1440 (desktop): typing finds installed apps by name and by purpose and Enter opens the first; an app that isn't installed shows under Get, installs, then opens;
// text inside apps is found; Ask and Create rows appear; ⌘K / Ctrl+K opens the box; pasting an app link opens it and pasting a sync pairing pairs; Esc clears, then closes.
import type { Browser, Page } from "playwright";
import { allowIfAsked, body, eachBrowser, flags, person, summary, textHas, type T } from "./lib/browsers.mts";

const { url } = flags, t0 = Date.now();
const VIEWPORTS = [{ name: "phone 375", width: 375, height: 812 }, { name: "desktop 1440", width: 1440, height: 900 }];
const HEADS = ["Recent", "Apps", "Get", "In your apps", "Suggestions"];
const BOX = 'input[aria-label="Search, ask or create…"]'; // the newest one: a screen under it can still hold its own
const box = (p: Page) => p.locator(BOX).last();
const focused = (p: Page) => p.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Search, ask or create…");

/** ⌘K on a Mac, Ctrl+K elsewhere: what the browser itself says it is. */
const chord = (p: Page) => p.evaluate(() => `${/mac|iphone|ipad/i.test((navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform) ? "Meta" : "Control"}+k`);
const openBox = async (p: Page) => { await p.keyboard.press(await chord(p)); await p.waitForURL(/\/find/); await box(p).waitFor(); };
/** The box on a screen of its own (no screens under it whose rows would be read too): /find is what ⌘K opens. */
const openFresh = async (p: Page) => { await p.goto(`${url}/find`, { waitUntil: "networkidle" }); await box(p).waitFor(); };
const type = async (p: Page, q: string) => box(p).fill(q);
/** The box's rows by group, read from the page text: { Apps: ["Habits", ...], Get: [...] }; lines under a heading until the next one. */
const groups = async (p: Page) => {
  // a heading is bold (700); a row's own "Open" / "Get" is 600, so "Get" the heading and "Get" the button tell apart
  const lines = await p.evaluate(() => [...document.querySelectorAll("div")].filter((e) => !e.children.length && e.textContent?.trim()).map((e) => [e.textContent!.trim(), +getComputedStyle(e).fontWeight >= 700] as [string, boolean]));
  const out: Record<string, string[]> = {};
  let at = "";
  for (const [l, bold] of lines) { if (bold && HEADS.includes(l)) { at = l; out[at] = []; } else if (at && !/^[\p{Extended_Pictographic}\uFE0F\u200d]+$/u.test(l)) out[at].push(l); }
  return out;
};
/** Row names of a group of apps (name, what it is, Open or Get). */
const names = (g: string[]) => g.filter((_, i) => /^(Open|Get)$/.test(g[i + 2] ?? ""));
const rows = async (p: Page, group: string, until = 15000) => { const end = Date.now() + until; let g = await groups(p); while (!g[group]?.length && Date.now() < end) { await new Promise((r) => setTimeout(r, 200)); g = await groups(p); } return g[group] ?? []; };
const app = (p: Page, id: string) => p.evaluate((x) => !!localStorage.getItem(`utopia:pkg:${x}`), id);

async function suite(browser: Browser, t: T) {
  for (const vp of VIEWPORTS) {
    const at = (n: string) => `${n} (${vp.name})`;
    const make = async (label: string) => { const x = await person(browser, t, { viewport: vp, label }); await x.page.goto(url, { waitUntil: "networkidle" }); return x; };

    // the home's box: on a phone it is one tap away; both open the same box
    { const { ctx, page: p } = await make("home");
      const homeBox = p.getByRole("button", { name: "Search, ask or create…" }).last();
      await t.step(at("tapping the home box opens it"), async () => { await homeBox.click(); await box(p).waitFor(); t.check(at("tapping the home box opens it"), await focused(p)); });
      if (vp.width < 800) {
        await t.step(at("phone: Cancel closes the box"), async () => { await p.getByText("Cancel", { exact: true }).click(); await p.locator(BOX).first().waitFor({ state: "hidden" }); t.check(at("phone: Cancel closes the box"), true); });
        await homeBox.click(); await type(p, "habit");
        await p.keyboard.press("Escape");
        t.check(at("Esc clears the text first"), (await box(p).inputValue()) === "");
        await p.keyboard.press("Escape");
        await p.locator(BOX).first().waitFor({ state: "hidden" }).then(() => t.check(at("Esc again closes the box"), true), () => t.check(at("Esc again closes the box"), false, "the box is still open"));
      }
      await ctx.close(); }

    // names, purposes, Enter, Get, text inside apps, Ask and Create, ⌘K
    const a = await make("a"), p = a.page;
    await t.step(at("⌘K / Ctrl+K opens the box with the cursor in it"), async () => { await openBox(p); t.check(at("⌘K / Ctrl+K opens the box with the cursor in it"), await focused(p)); });

    await type(p, "habit");
    const byName = await rows(p, "Apps");
    t.check(at("an installed app is found by name, first"), names(byName)[0] === "Habits", JSON.stringify(byName.slice(0, 4)));
    t.check(at("a catalog app that isn't installed shows under Get"), names(await rows(p, "Get")).includes("Habit Streaks"));
    await p.screenshot({ path: `review/onebox/${t.browser}-${vp.width}-habit.png` });
    await type(p, "streaks");
    t.check(at("an installed app is found by what it is for (its description)"), names(await rows(p, "Apps")).includes("Habits"));
    await type(p, "habit");
    await rows(p, "Apps");
    await p.keyboard.press("Enter");
    await t.step(at("Enter opens the first app"), async () => { await p.waitForURL(/\/app\/habits/); await allowIfAsked(p); await p.getByRole("button", { name: "New habit" }).waitFor(); t.check(at("Enter opens the first app"), true); });

    // text inside an app
    await t.step(at("text inside an app is found"), async () => {
      await p.getByRole("button", { name: "New habit" }).click();
      await p.getByLabel("Habit", { exact: true }).fill("Zyxwv stretch");
      await p.getByRole("button", { name: "Add habit" }).click();
      await p.waitForFunction(() => /Zyxwv/.test(localStorage.getItem("utopia:data:habits") ?? ""));
      await openFresh(p); await type(p, "Zyxwv");
      const g = await rows(p, "In your apps");
      t.check(at("text inside an app is found"), g.some((l) => l.includes("Zyxwv stretch")) && g.includes("Habits"), JSON.stringify(g));
    });

    // Ask and Create rows
    await type(p, "plan my week");
    const g = await groups(p), all = Object.values(g).flat().join("\n");
    t.check(at("an Ask row appears with the text"), /Ask Utopia: “plan my week”/.test(all), all.slice(-200));
    t.check(at("a Create row appears with the text"), /Create an app: “plan my week”/.test(all), all.slice(-200));
    await p.getByText("Ask Utopia: “plan my week”").click();
    t.check(at("Ask hands the text to the assistant"), await p.waitForURL(/\/chat\?.*q=plan/, { timeout: 8000 }).then(() => true, () => false), p.url());
    await openFresh(p); await type(p, "plan my week");
    await p.getByText("Create an app: “plan my week”").click();
    t.check(at("Create hands the text to Create"), await p.waitForURL(/\/create\?.*d=plan/, { timeout: 8000 }).then(() => true, () => false), p.url());

    // Esc on the full-screen box: clears, then leaves
    await p.goto(url, { waitUntil: "networkidle" });
    await openBox(p); await type(p, "habit");
    await p.keyboard.press("Escape");
    t.check(at("⌘K box: Esc clears the text"), (await box(p).inputValue()) === "" && /\/find/.test(p.url()));
    await p.keyboard.press("Escape");
    t.check(at("⌘K box: Esc again leaves it"), await p.waitForURL((u) => !/\/find/.test(u.pathname), { timeout: 5000 }).then(() => true, () => false), p.url());

    // Get: a catalog app installs, then opens
    await openFresh(p); await type(p, "Reward Chart");
    const get = await rows(p, "Get");
    t.check(at("a not-installed app shows under Get"), names(get).includes("Reward Chart"), JSON.stringify(get));
    await p.getByText("Reward Chart", { exact: true }).first().click();
    await t.step(at("Get installs the app, then opens it"), async () => {
      await p.waitForURL(/\/app\/reward-chart/, { timeout: 20000 });
      await allowIfAsked(p);
      await p.waitForFunction(() => !!localStorage.getItem("utopia:pkg:reward-chart"), undefined, { timeout: 15000 });
      t.check(at("Get installs the app, then opens it"), await app(p, "reward-chart"));
    });

    // an app link pasted in the box
    await t.step(at("pasting an app link opens that app"), async () => {
      await p.getByRole("button", { name: "App menu" }).click();
      await p.getByText("Share link", { exact: true }).click();
      const link = await p.evaluate(() => (window as unknown as { __clip?: string }).__clip ?? "");
      t.check(at("Share link gives an /open# link"), /^https?:\/\/\S+\/open#\S+$/.test(link), link.slice(0, 60));
      const b = await make("b");
      await openFresh(b.page); await type(b.page, link);
      const g = await rows(b.page, "Recent").then(() => groups(b.page));
      t.check(at("a pasted app link is offered as 'Open this app', and only that"), JSON.stringify(g) === "{}" ? (await body(b.page)).includes("Open this app") : false, JSON.stringify(g).slice(0, 200));
      await b.page.keyboard.press("Enter");
      await b.page.waitForURL(/\/(app\/reward-chart|open)/, { timeout: 15000 });
      await allowIfAsked(b.page);
      t.check(at("the pasted link opens the app"), await b.page.waitForFunction(() => /reward-chart/.test(location.pathname), undefined, { timeout: 15000 }).then(() => true, () => false), b.page.url());
      await b.ctx.close();
    });

    // a sync pairing pasted in the box
    await t.step(at("pasting a sync pairing pairs the device"), async () => {
      const c = await make("c"), code = `e2e-${Date.now().toString(36)}`;
      await openFresh(c.page); await type(c.page, `utopia-sync:${JSON.stringify({ relay: flags.relay, code })}`);
      t.check(at("a pasted sync pairing is offered as 'Pair this device for sync'"), await textHas(c.page, "Pair this device for sync"));
      await c.page.keyboard.press("Enter");
      await c.page.waitForURL(/\/settings\/storage/, { timeout: 15000 });
      const taken = c.page.getByLabel("Sync code");
      await c.page.getByText("All your devices", { exact: true }).click();
      await c.page.getByLabel("More", { exact: true }).click();
      t.check(at("the pairing is taken: Storage opens with that sync code"), (await taken.inputValue()) === code);
      await c.page.getByRole("button", { name: "Sync now" }).click();
      t.check(at("the paired device syncs with the relay"), await textHas(c.page, /✓ Synced/, 20000), (await body(c.page)).slice(-200));
      await c.ctx.close();
    });
    t.check(at("no page errors"), !t.errors.length, t.errors.slice(0, 3).join(" | "));
    t.errors.length = 0;
    await a.ctx.close();
  }
}

import { mkdirSync } from "node:fs";
mkdirSync("review/onebox", { recursive: true });
await eachBrowser(suite);
const code = summary("onebox-check");
console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(code);
