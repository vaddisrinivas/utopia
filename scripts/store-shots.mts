// Store screenshots (L39): tsx scripts/store-shots.mts [url=http://localhost:8094] [--lang=de,fr] [--sizes=phone,tablet]
// 5 flagship screens in every non-English language at store sizes, into ~/.cache/utopia-shots/store/<lang>/<size>-<screen>.png (untracked; nothing is uploaded).
// Phone is 1290x2796 (430x932 @3x), tablet 2048x2732 (1024x1366 @2). Web build only (node scripts/serve.mjs); videos are skipped: the demo player records per app, too slow for 14 languages.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { LANGUAGES } from "../src/shell/strings/tables";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3).split(",");
const url = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://localhost:8094";
const SCREENS: [string, string][] = [["home", "/"], ["chat", "/chat"], ["discover", "/discover"], ["create", "/create"], ["settings", "/settings"]];
const SIZES: Record<string, { width: number; height: number; deviceScaleFactor: number }> = {
  phone: { width: 430, height: 932, deviceScaleFactor: 3 }, tablet: { width: 1024, height: 1366, deviceScaleFactor: 2 },
};
const langs = arg("lang") ?? Object.keys(LANGUAGES).filter((c) => c !== "en");
const sizes = arg("sizes") ?? Object.keys(SIZES);
const root = join(homedir(), ".cache/utopia-shots/store");
const browser = await chromium.launch();
let n = 0;
for (const lang of langs) {
  mkdirSync(join(root, lang), { recursive: true });
  for (const size of sizes) {
    const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: SIZES[size].deviceScaleFactor, colorScheme: "light", locale: lang, timezoneId: "UTC", reducedMotion: "reduce", serviceWorkers: "block" });
    await ctx.addInitScript({ content: `localStorage.setItem("utopia:theme","light");localStorage.setItem("utopia:intro","1");localStorage.setItem("utopia:lang","${lang}");localStorage.setItem("utopia:ai-url","http://localhost:11434/v1")` });
    const p = await ctx.newPage();
    for (const [name, path] of SCREENS) {
      await p.goto(`${url}${path}`, { waitUntil: "load" });
      await p.waitForTimeout(2500); // common words for the language arrive a moment after start
      await p.screenshot({ path: join(root, lang, `${size}-${name}.png`), animations: "disabled", caret: "hide" });
      n++;
    }
    await ctx.close();
  }
}
await browser.close();
console.log(`${n} shots in ${root}`);
