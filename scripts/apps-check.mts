// Every app that ships, opened in a real browser: tsx scripts/apps-check.mts [--browser chromium,webkit,firefox] [--only id,id] [--shard 1/4] [--workers 4] [--url http://localhost:8094]
// WebKit is not run on macOS (its Playwright build prompts for a keychain item): it is skipped with that reason printed, and CI runs it on Linux. Chromium and Firefox run locally.
// apps/*.utopia.json and apps/system/*, each in a fresh context at 375 and at 1440, allowed on the permission screen. Checks: no error screen, no uncaught page error or console error,
// no raw route text ("app/[id]"), no horizontal overflow at 375, visible content on the first screen, and tapping each tab doesn't crash. Prints a table of failures.
import { existsSync, readdirSync, readFileSync, mkdirSync } from "node:fs";
import type { Browser, Page } from "playwright";
import { ENGINES, flags, flag, type Engine } from "./lib/browsers.mts";

const { url } = flags, t0 = Date.now();
const VIEWPORTS = [{ width: 375, height: 812 }, { width: 1440, height: 900 }];
const ERROR_SCREEN = /Something went wrong|This app couldn't open|App not found|App is damaged|file is missing or damaged|Unmatched Route|This screen doesn't exist/i;
const RAW_ROUTE = /app\/\[id\]|\[screen\]|\/app\/\[|\(tabs\)|undefined undefined/;
/** Console errors that are the test's own doing: the network is closed to every host but the local one, and the relay's 409 is the sync's normal retry. */
const BENIGN = /Failed to load resource|net::ERR_|status of 409|Service Worker registration blocked|expo-notifications|NetworkError|Load failed|fetch|AdwaitaLayoutTraits|blocked a JavaScript eval/i; // AdwaitaLayoutTraits: WebKit on Linux, its own media controls' icons; blocked eval: Firefox logs a library's probe for eval that the CSP refuses (the app runs on without it)

type Job = { id: string; route: string };
const jobs = (): Job[] => {
  const user = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => ({ id: (JSON.parse(readFileSync(`apps/${f}`, "utf8")).utopia?.id as string) ?? f.replace(".utopia.json", ""), route: "" }));
  const system = readdirSync("apps/system").filter((f) => f.endsWith(".utopia.json")).map((f) => f.replace(".utopia.json", "")).map((id) => ({ id: `system/${id}`, route: id === "home" ? "/" : existsSync(`src/app/${id}.tsx`) ? `/${id}` : `/settings/${id}` }));
  const all = [...user.map((j) => ({ ...j, route: `/app/${j.id}` })), ...system];
  const only = new Set(flags.only);
  const [i, n] = flags.shard;
  return all.filter((j) => !only.size || only.has(j.id) || only.has(j.id.replace("system/", ""))).filter((_, k) => k % n === i - 1);
};

type Fail = { browser: Engine; app: string; width: number; what: string };
const fails: Fail[] = [];
const count: Record<string, { apps: number; visits: number; tabs: number }> = {};

/** What is wrong on the page right now (empty: nothing). */
async function inspect(p: Page, width: number): Promise<string[]> {
  return p.evaluate(({ width, ERR, RAW }) => {
    const out: string[] = [], text = document.body.innerText;
    const e = text.match(new RegExp(ERR, "i")); if (e) out.push(`error screen: "${e[0]}"`);
    const r = text.match(new RegExp(RAW)); if (r) out.push(`raw route text: "${r[0]}"`);
    if (width < 500) {
      const vw = document.documentElement.clientWidth, bad: string[] = [];
      for (const el of document.querySelectorAll("body *")) {
        const b = el.getBoundingClientRect();
        if (b.width === 0 || b.right <= vw + 1) continue;
        let a: Element | null = el.parentElement, clipped = false;
        while (a && a !== document.body) { const o = getComputedStyle(a); if (o.overflowX !== "visible" || o.position === "fixed") { clipped = true; break; } a = a.parentElement; }
        if (!clipped && getComputedStyle(el).position !== "fixed" && getComputedStyle(el).visibility !== "hidden") bad.push(`${el.tagName.toLowerCase()}(${Math.round(b.right)}px)${(el.textContent ?? "").trim().slice(0, 20)}`);
      }
      if (document.documentElement.scrollWidth > vw + 1) out.push(`horizontal overflow: page ${document.documentElement.scrollWidth}px in ${vw}px ${bad.slice(0, 2).join(" ")}`);
      else if (bad.length) out.push(`horizontal overflow: ${bad.slice(0, 2).join(" ")}`);
    }
    return out;
  }, { width, ERR: ERROR_SCREEN.source, RAW: RAW_ROUTE.source });
}

/** Visible text on the page's own area (not the sidebar), other than the heading: the first screen has something on it. */
const content = (p: Page, width: number) => p.evaluate((w) => {
  const left = w > 800 ? 240 : 0, seen = new Set<string>();
  for (const el of document.querySelectorAll("div,span,p,button,input,textarea,h1,h2,h3,img,svg,canvas")) {
    const b = el.getBoundingClientRect();
    if (b.width < 4 || b.height < 4 || b.left < left || b.bottom < 0 || b.top > innerHeight || getComputedStyle(el).visibility === "hidden") continue;
    const own = ![...el.childNodes].some((n) => n.nodeType === 1 && (n as Element).getBoundingClientRect().width > 0) ? (el.textContent ?? "").trim() : "";
    if (own || /^(IMG|SVG|CANVAS|INPUT|TEXTAREA)$/i.test(el.tagName)) seen.add(own || el.tagName);
  }
  return seen.size;
}, width);

async function visit(browser: Browser, engine: Engine, job: Job, width: number, height: number) {
  const bad: string[] = [], errors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block", colorScheme: "dark" });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:intro", "1"); localStorage.setItem("utopia:keepNoteSeen", "1");` });
  await ctx.route((u) => !["localhost", "127.0.0.1"].includes(u.hostname), (r) => (r.request().resourceType() === "document" ? r.fulfill({ status: 200, contentType: "text/html", body: "" }) : r.abort())); // no network but the local one: an app's own fetches fail the same way on every run (an embedded page is blank, not a browser error page with its own errors)
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`uncaught: ${e.message.slice(0, 160)}`));
  p.on("console", (m) => m.type() === "error" && !BENIGN.test(m.text()) && errors.push(`console: ${m.text().slice(0, 160)}`));
  try {
    await p.goto(`${url}${job.route}`, { waitUntil: "load", timeout: 45000 });
    const allow = p.getByRole("button", { name: "Allow & open" });
    await allow.or(p.locator("body")).first().waitFor({ timeout: 20000 });
    await p.waitForFunction(() => document.body.innerText.trim().length > 20, undefined, { timeout: 20000 }).catch(() => undefined);
    if (await allow.isVisible().catch(() => false)) await allow.click();
    // settled: the text stops changing (an app that loads is on its first screen within a few frames)
    let last = "", still = 0;
    for (let i = 0; i < 40 && still < 3; i++) { const now = await p.evaluate(() => document.body.innerText); still = now === last ? still + 1 : 0; last = now; await p.waitForTimeout(100); }
    bad.push(...(await inspect(p, width)));
    if ((await content(p, width)) < 2) bad.push("nothing visible on the first screen");
    // each tab: a tap doesn't crash
    const tabs = p.getByRole("tab");
    const n = Math.min(await tabs.count(), 12);
    count[engine].tabs += n;
    for (let i = 0; i < n; i++) {
      const tab = tabs.nth(i);
      if (!(await tab.count())) continue; // tapping a tab can swap the tab set of a nested tab bar
      const name = ((await tab.textContent({ timeout: 3000 }).catch(() => null)) ?? `#${i}`).trim().slice(0, 20);
      await tab.click({ timeout: 15000 }).catch((e) => bad.push(`tab "${name}" can't be tapped: ${(e as Error).message.split("\n")[0].slice(0, 80)}`));
      await p.waitForTimeout(150);
      bad.push(...(await inspect(p, width)).map((x) => `after tab "${name}": ${x}`));
    }
  } catch (e) {
    bad.push(`didn't load: ${(e as Error).message.split("\n")[0].slice(0, 120)}`);
  }
  bad.push(...errors);
  for (const what of [...new Set(bad)]) fails.push({ browser: engine, app: job.id, width, what });
  await ctx.close();
}

async function run(engine: Engine, list: Job[]) {
  const browser = await ENGINES[engine].launch(), queue = [...list.entries()];
  count[engine] = { apps: list.length, visits: 0, tabs: 0 };
  let done = 0;
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      for (const vp of VIEWPORTS) { await visit(browser, engine, next[1], vp.width, vp.height); count[engine].visits++; }
      if (++done % 50 === 0) console.log(`   ${engine}: ${done}/${list.length}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, flags.workers) }, worker));
  await browser.close();
}

mkdirSync("review/apps", { recursive: true });
const list = jobs();
console.log(`apps-check: ${list.length} apps x ${VIEWPORTS.length} sizes, shard ${flags.shard.join("/")}, ${flags.workers} workers${flag("only") ? `, only ${flags.only.join(",")}` : ""}`);
for (const engine of flags.browsers) {
  const t1 = Date.now();
  console.log(`\n== ${engine} ==`);
  try { await run(engine, list); } catch (e) { fails.push({ browser: engine, app: "(browser)", width: 0, what: `didn't run: ${(e as Error).message.split("\n")[0].slice(0, 160)}` }); }
  const mine = fails.filter((f) => f.browser === engine);
  console.log(`   ${engine}: ${count[engine]?.visits ?? 0} visits, ${count[engine]?.tabs ?? 0} tabs tapped, ${new Set(mine.map((f) => f.app)).size} apps with problems, ${((Date.now() - t1) / 1000).toFixed(0)}s`);
  mine.forEach((f) => console.log(`   ✗ ${f.app} at ${f.width}: ${f.what}`)); // as soon as the browser is done: a run cut off later still shows them
}
console.log(`\napps-check: ${fails.length ? "FAILURES" : "all clean"}`);
if (fails.length) {
  console.log("| browser | app | width | problem |\n| --- | --- | --- | --- |");
  fails.forEach((f) => console.log(`| ${f.browser} | ${f.app} | ${f.width} | ${f.what.replace(/\|/g, "/")} |`));
}
console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exit(fails.length ? 1 : 0);
