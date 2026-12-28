// Help screenshots: tsx scripts/docs-shots.mts [url=http://localhost:8094]
// Shoots the web build (node scripts/serve.mjs) at phone size, light theme, into docs/guide/img/<name>.png, then run
// `npx tsx scripts/docs-ref.mts` to bundle them. Web only: a fresh profile each shot, en-US, UTC, reduced motion, no service worker.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { decode, encode } from "./pixeldiff.mts";

const url = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://localhost:8094";
const out = "docs/guide/img";
mkdirSync(out, { recursive: true });

/** name, route, and optionally the Settings heading to scroll to before the shot. */
const SHOTS: [name: string, path: string, scrollTo?: string][] = [
  ["home", "/"],
  ["chat", "/chat"],
  ["discover", "/discover"],
  ["create", "/create"],
  ["search", "/find"],
  ["settings", "/settings"],
  ["settings-home", "/settings/home"],
  ["settings-appearance", "/settings/appearance"],
  ["settings-ai", "/settings/ai"],
  ["settings-storage", "/settings/storage"],
  ["settings-connections", "/settings/connections"],
  ["settings-privacy", "/settings/privacy"],
  ["your-data", "/data"],
];

/** What a shot's profile has set before the page loads: chat shows its start (no message is sent) once an AI server is named. */
const PREP: Record<string, string> = { chat: `localStorage.setItem("utopia:ai-url", "http://localhost:11434/v1")` };

const browser = await chromium.launch();
const errors: string[] = [];
const shoot = async (path: string, scrollTo?: string, prep = "") => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light", locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", deviceScaleFactor: 1, serviceWorkers: "block" });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:theme", "light"); localStorage.setItem("utopia:intro", "1"); ${prep}` });
  const p: Page = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${path}: ${e.message}`));
  await p.goto(`${url}${path}`, { waitUntil: "networkidle" });
  await p.evaluate("document.fonts.ready.then(() => 0)");
  await p.waitForTimeout(1200);
  if (scrollTo) {
    const h = p.getByText(scrollTo, { exact: true }).first();
    await h.scrollIntoViewIfNeeded();
    await h.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await p.waitForTimeout(400);
  }
  const png = encode(decode(await p.screenshot({ animations: "disabled", caret: "hide" })));
  await ctx.close();
  return png;
};

for (const [name, path, scrollTo] of SHOTS) {
  writeFileSync(`${out}/${name}.png`, await shoot(path, scrollTo, PREP[name]));
  console.log(`${out}/${name}.png`);
}
await browser.close();
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
