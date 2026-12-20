// Device-class shots of family apps (FAM1): tsx scripts/device-shots.mts [url=http://localhost:8111] [--out=dir] [--apps=a,b] [--sizes=phone,desktop] [--local=DIR]
// phone 390, tablet 820, desktop 1440, TV 1920x1080 (?tv=1), watch 360x360, car 1280x720. Serve the web export first: node scripts/serve.mjs dist 8111
import { mkdirSync, readFileSync } from "node:fs";
import { compile } from "./lib/catalog";
import { chromium } from "playwright";
const args = process.argv.slice(2), opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const url = args.find((a) => !a.startsWith("--")) ?? "http://localhost:8111", out = opt("out") ?? `${process.env.HOME}/.cache/utopia-shots/fam1`;
const APPS = (opt("apps") ?? "todo-daily-focus,budget-buckets,fitness,planner-event-calendar,flashcards").split(",");
const ALL = [["phone", 390, 844], ["tablet", 820, 1180], ["desktop", 1440, 900], ["tv", 1920, 1080], ["watch", 360, 360], ["car", 1280, 720]] as const;
const local = opt("local"); // --local=DIR: install DIR/<id>.utopia.json straight into the page's storage (unsigned, no catalog), to see a file the catalog does not serve yet
const only = opt("sizes")?.split(","), SIZES = only ? ALL.filter(([n]) => only.includes(n)) : ALL; // --sizes=phone,desktop
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
for (const [size, width, height] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:intro","1"); ${size === "tv" ? 'localStorage.setItem("utopia:tv","1");' : ""}` });
  for (const id of APPS) {
    const page = await ctx.newPage();
    if (local) await page.addInitScript(`localStorage.setItem("utopia:pkg:${id}", ${JSON.stringify(JSON.stringify(compile(JSON.parse(readFileSync(`${local}/${id}.utopia.json`, "utf8")))))}); localStorage.setItem("utopia:apps", ${JSON.stringify(JSON.stringify([id]))}); localStorage.setItem("utopia:grant:${id}", "true");`);
    await page.goto(`${url}/app/${id}${size === "tv" ? "?tv=1" : ""}`, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.getByText("Allow & open").first().click({ timeout: 2000 }).catch(() => {}); // the install consent screen comes first
    await page.waitForTimeout(1500);
    if (size === "tv") { await page.keyboard.press("ArrowDown"); await page.waitForTimeout(300); }
    await page.screenshot({ path: `${out}/${id}-${size}.png` });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(`${APPS.length * SIZES.length} shots in ${out}`);
