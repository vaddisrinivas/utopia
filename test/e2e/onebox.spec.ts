// The one box in real browsers (Chromium and WebKit; WebKit is not run on macOS: its Playwright build prompts for a keychain item, CI runs it on Linux).
// At 375 (phone) and 1440 (desktop): typing finds installed apps by name and by purpose and Enter opens the first; an app that isn't installed shows under More apps, installs, then opens;
// text inside apps is found; Ask and Create rows appear; ⌘K / Ctrl+K opens the box; pasting an app link opens it and pasting a sync pairing pairs; Esc goes back.
import type { BrowserContext, Page } from "@playwright/test";
import { allowIfAsked, body, check, confirmSync, relay, step, test, textHas, url } from "./fixtures";

const VIEWPORTS = [{ name: "phone 375", width: 375, height: 812 }, { name: "desktop 1440", width: 1440, height: 900 }];
const HEADS = ["Recent", "Apps", "More apps", "In your apps", "Suggestions"];
const BOX = 'input[aria-label="Search your apps"]'; // the newest one: a screen under it can still hold its own
const box = (p: Page) => p.locator(BOX).last();
const focused = (p: Page) => p.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Search your apps");

/** ⌘K on a Mac, Ctrl+K elsewhere: what the browser itself says it is. */
const chord = (p: Page) => p.evaluate(() => `${/mac|iphone|ipad/i.test((navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform) ? "Meta" : "Control"}+k`);
/** One press, once the app is drawn: "networkidle" can come before the app listens to keys, and a press before that is lost. The wait has an end, so a lost press fails here and says so, not after the whole test's time. */
const openBox = async (p: Page) => {
  await p.getByRole("button", { name: /^(Search, ask or make|Search)$/ }).last().waitFor({ timeout: 20_000 });
  await p.keyboard.press(await chord(p)); await p.waitForURL(/\/find/, { timeout: 20_000 }); await box(p).waitFor();
};
/** The box on a screen of its own (no screens under it whose rows would be read too): /find is what ⌘K opens. */
const openFresh = async (p: Page) => { await p.goto(`${url}/find`, { waitUntil: "networkidle" }); await box(p).waitFor(); };
/** Waits until the browser itself holds the saved list: a page's own read can see a write that a navigation right after it still loses (Chromium hands a page's localStorage writes to its storage process asynchronously), so a second page of the same origin, which reads from that process, must see the habit before the test leaves. */
const heldByBrowser = async (ctx: BrowserContext, name: string) => {
  const q = await ctx.newPage();
  try {
    await q.goto(`${url}/robots.txt`);
    await q.waitForFunction((n) => (((JSON.parse(localStorage.getItem("utopia:data:habits") ?? "{}") as { habits?: { name?: string }[] }).habits) ?? []).some((h) => h.name === n), name, { polling: 20 });
  } finally { await q.close(); }
};
const type = async (p: Page, q: string) => box(p).fill(q);
/** Types and waits until the list answers this line: the box searches a moment after the last letter, and until then it shows the rows of the line before. */
const search = async (p: Page, q: string) => { await type(p, q); await step(`the list answers "${q}"`, () => p.getByText(`Ask Utopia: “${q}”`, { exact: true }).last().waitFor({ timeout: 15_000 })); };
/** The box's rows by group, read from the page text: { Apps: ["Habits", ...], "More apps": [...] }; lines under a heading until the next one. */
const groups = async (p: Page) => {
  // a heading is outside every button; a row (a button) has its own words, so a heading and a row with the same text tell apart
  const lines = await p.evaluate(() => [...document.querySelectorAll("div")].filter((e) => !e.children.length && e.textContent?.trim()).map((e) => [e.textContent!.trim(), !e.closest("[role=button]")] as [string, boolean]));
  const out: Record<string, string[]> = {};
  let at = "";
  for (const [l, bold] of lines) { if (bold && HEADS.includes(l)) { at = l; out[at] = []; } else if (at && !/^[\p{Extended_Pictographic}\uFE0F\u200d]+$/u.test(l)) out[at].push(l); }
  return out;
};
/** Row names of a group of apps (name, what it is, Open or Get). */
const names = (g: string[]) => g.filter((_, i) => /^(Open|Get)$/.test(g[i + 2] ?? ""));
const rows = async (p: Page, group: string, until = 15000) => { const end = Date.now() + until; let g = await groups(p); while (!g[group]?.length && Date.now() < end) { await new Promise((r) => setTimeout(r, 200)); g = await groups(p); } return g[group] ?? []; };
const app = (p: Page, id: string) => p.evaluate((x) => !!localStorage.getItem(`utopia:pkg:${x}`), id);

for (const vp of VIEWPORTS) test(`the one box at ${vp.name}`, async ({ person }) => {
  test.setTimeout(300_000);
  {
    const at = (n: string) => `${n} (${vp.name})`;
    const make = async (label: string) => { const x = await person({ viewport: vp, label, clip: true, console: true }); await x.page.goto(url, { waitUntil: "networkidle" }); return x; };

    // the one box: Home's on a phone, the sidebar's on a desktop; both open the same screen
    { const { ctx, page: p } = await make("home");
      const homeBox = p.getByRole("button", { name: /^(Search, ask or make|Search)$/ }).last(); // a phone has Home's box; with a sidebar its box is the one (one input box)
      await step(at("tapping the home box opens it"), async () => { await homeBox.click(); await p.waitForURL(/\/find/); await box(p).waitFor(); check(at("tapping the home box opens it"), await focused(p)); });
      await p.keyboard.press("Escape"); // Esc is "go back" everywhere: the box is a screen of its own now, with no Cancel
      check(at("Esc leaves the box"), await p.waitForURL((u) => !/\/find/.test(u.pathname), { timeout: 5000 }).then(() => true, () => false), p.url());
      await ctx.close(); }

    // names, purposes, Enter, Get, text inside apps, Ask and Create, ⌘K
    const a = await make("a"), p = a.page;
    await step(at("⌘K / Ctrl+K opens the box with the cursor in it"), async () => { await openBox(p); check(at("⌘K / Ctrl+K opens the box with the cursor in it"), await focused(p)); });

    await search(p, "habit");
    const byName = await rows(p, "Apps");
    check(at("an installed app is found by name, first"), names(byName)[0] === "Habits", JSON.stringify(byName.slice(0, 4)));
    check(at("a catalog app that isn't installed shows under More apps"), names(await rows(p, "More apps")).includes("Habit Streaks"));
    await search(p, "streaks");
    check(at("an installed app is found by what it is for (its description)"), names(await rows(p, "Apps")).includes("Habits"));
    await search(p, "habit");
    await rows(p, "Apps");
    await p.keyboard.press("Enter");
    await step(at("Enter opens the first app"), async () => { await p.waitForURL(/\/app\/habits/); await allowIfAsked(p); await p.getByRole("button", { name: "New habit" }).waitFor(); check(at("Enter opens the first app"), true); });

    // text inside an app
    await step(at("text inside an app is found"), async () => {
      await p.getByRole("button", { name: "New habit" }).click();
      await p.getByLabel("Habit", { exact: true }).fill("Zyxwv stretch");
      await p.getByRole("button", { name: "Add habit" }).click();
      await p.waitForFunction(() => ((JSON.parse(localStorage.getItem("utopia:data:habits") ?? "{}") as { habits?: { name?: string }[] }).habits ?? []).some((h) => h.name === "Zyxwv stretch")); // the saved list, not the draft: the draft already holds the text before Add is handled
      await heldByBrowser(a.ctx, "Zyxwv stretch");
      await openFresh(p); await search(p, "Zyxwv");
      const g = await rows(p, "In your apps");
      check(at("text inside an app is found"), g.some((l) => l.includes("Zyxwv stretch")) && g.includes("Habits"), JSON.stringify(g));
    });

    // Ask and Create rows
    await search(p, "plan my week");
    const g = await groups(p), all = Object.values(g).flat().join("\n");
    check(at("an Ask row appears with the text"), /Ask Utopia: “plan my week”/.test(all), all.slice(-200));
    check(at("a Create row appears with the text"), /Create an app: “plan my week”/.test(all), all.slice(-200));
    await p.getByText("Ask Utopia: “plan my week”").click();
    check(at("Ask hands the text to the assistant"), await p.waitForURL(/\/chat\?.*q=plan/, { timeout: 8000 }).then(() => true, () => false), p.url());
    await openFresh(p); await type(p, "plan my week");
    await p.getByText("Create an app: “plan my week”").click();
    check(at("Create hands the text to Create"), await p.waitForURL(/\/create\?.*d=plan/, { timeout: 8000 }).then(() => true, () => false), p.url());

    // Esc on the box: goes back, as everywhere (it no longer clears the text first)
    await p.goto(url, { waitUntil: "networkidle" });
    await openBox(p); await type(p, "habit");
    await p.keyboard.press("Escape");
    check(at("⌘K box: Esc leaves it"), await p.waitForURL((u) => !/\/find/.test(u.pathname), { timeout: 5000 }).then(() => true, () => false), p.url());

    // Get: a catalog app installs, then opens
    await openFresh(p); await search(p, "Reward Chart");
    const get = await rows(p, "More apps");
    check(at("a not-installed app shows under More apps"), names(get).includes("Reward Chart"), JSON.stringify(get));
    await p.getByText("Reward Chart", { exact: true }).first().click();
    await step(at("Get installs the app, then opens it"), async () => {
      await p.waitForURL(/\/app\/reward-chart/, { timeout: 20000 });
      await allowIfAsked(p);
      await p.waitForFunction(() => !!localStorage.getItem("utopia:pkg:reward-chart"), undefined, { timeout: 15000 });
      check(at("Get installs the app, then opens it"), await app(p, "reward-chart"));
    });

    // an app link pasted in the box
    await step(at("pasting an app link opens that app"), async () => {
      await p.getByRole("button", { name: "App menu" }).click();
      await p.getByText("Share link", { exact: true }).click();
      const link = await p.evaluate(() => (window as unknown as { __clip?: string }).__clip ?? "");
      check(at("Share link gives an /open# link"), /^https?:\/\/\S+\/open#\S+$/.test(link), link.slice(0, 60));
      const b = await make("b");
      await openFresh(b.page); await type(b.page, link);
      const g = await rows(b.page, "Recent").then(() => groups(b.page));
      check(at("a pasted app link is offered as 'Open this app', and only that"), JSON.stringify(g) === "{}" ? (await body(b.page)).includes("Open this app") : false, JSON.stringify(g).slice(0, 200));
      await b.page.keyboard.press("Enter");
      await b.page.waitForURL(/\/(app\/reward-chart|open)/, { timeout: 15000 });
      await allowIfAsked(b.page);
      check(at("the pasted link opens the app"), await b.page.waitForFunction(() => /reward-chart/.test(location.pathname), undefined, { timeout: 15000 }).then(() => true, () => false), b.page.url());
      await b.ctx.close();
    });

    // a sync pairing pasted in the box
    await step(at("pasting a sync pairing pairs the device"), async () => {
      const c = await make("c"), code = `e2e-${Date.now().toString(36)}`;
      await openFresh(c.page); await type(c.page, `utopia-sync:${JSON.stringify({ relay: relay, code })}`);
      check(at("a pasted sync pairing is offered as 'Pair this device for sync'"), await textHas(c.page, "Pair this device for sync"));
      await c.page.keyboard.press("Enter");
      await confirmSync(c.page);
      const taken = c.page.getByLabel("Sync code");
      await c.page.getByText("All your devices", { exact: true }).click();
      await c.page.getByLabel("More", { exact: true }).click();
      check(at("the pairing is taken: Storage opens with that sync code"), (await taken.inputValue()) === code);
      await c.page.getByRole("button", { name: "Sync now" }).click();
      check(at("the paired device syncs with the relay"), await textHas(c.page, /✓ Synced/, 20000), (await body(c.page)).slice(-200));
      await c.ctx.close();
    });
    await a.ctx.close();
  }
});
