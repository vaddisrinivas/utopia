// Design review shots (lane D4): tsx scripts/design-shots.mts [url=http://localhost:8094] [--all-system] [--only=name,name] [--sizes=phone,tv] [--modes=dark] [--look=glass|bento|spatial|classic|all]
// --look puts the look in localStorage before load and writes review/looks/<look>/ (and review/looks/index.html: screens x looks, light/dark); "all" runs the four.
// 12 fixed screens x phone 390x844 / tablet 1024x1366 / desktop 1440x900 / TV 1920x1080 x light/dark into review/design-d4/ (gitignored),
// then review/design-d4/index.html, a contact sheet (one row per screen, one column per size, light over dark).
// Serve the web export first: npx expo export -p web && node scripts/serve.mjs dist 8094
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { SETUP, SYSTEM } from "./lib/system-screens.ts";

const args = process.argv.slice(2), opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1]?.split(",");
const url = args.find((a) => !a.startsWith("--")) ?? "http://localhost:8094", all = args.includes("--all-system");
const LOOKS = ["classic", "glass", "bento", "spatial"], pickLook = opt("look")?.[0], looks = pickLook === "all" ? LOOKS : pickLook ? [pickLook] : [""];
const outFor = (look: string) => (look ? `review/looks/${look}` : all ? "review/design-d6" : "review/design-d4"), out = outFor(looks[0]);
export const SCREENS: readonly (readonly [string, string])[] = all ? SYSTEM : [
  ["home", "/"], ["list", "/app/todo-daily-focus"], ["form", "/app/budget-buckets"], ["dashboard", "/app/fitness"], ["calendar", "/app/planner-event-calendar"], ["chat", "/chat"],
  ["settings", "/settings"], ["money", "/app/money"], ["notes", "/app/notes"], ["games", "/games"], ["discover", "/discover"], ["empty", "/inbox"],
  ["habits", "/app/habits"], ["food", "/app/food"], ["flashcards", "/app/flashcards"], ["journal", "/app/journal-one-line"], // four more apps across families, so ten apps in all (the looks lane)
];
export const SIZES = [["phone", 390, 844], ["tablet", 1024, 1366], ["desktop", 1440, 900], ["tv", 1920, 1080], ["xl", 1920, 1080]] as const; // xl: a 1920 desktop window (no TV mode), for the wide Home
const MODES = ["light", "dark"] as const;
const AT = Date.parse("2026-03-08T12:30:00Z");
const only = opt("only"), sizes = SIZES.filter(([n]) => (opt("sizes") ? opt("sizes")!.includes(n) : n !== "xl" && (!all || n !== "tv"))), modes = MODES.filter((m) => !opt("modes") || opt("modes")!.includes(m));
for (const l of looks) mkdirSync(outFor(l), { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const errors: string[] = [];
for (const look of looks) for (const mode of modes) for (const [size, width, height] of sizes) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: mode, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:theme", ${JSON.stringify(mode)}); localStorage.setItem("utopia:intro", "1"); ${look ? `localStorage.setItem("utopia:look", ${JSON.stringify(look)});` : ""} ${size === "tv" ? 'localStorage.setItem("utopia:tv", "1");' : 'localStorage.setItem("utopia:tv", "0");'}` });
  await ctx.clock.setSystemTime(AT);
  for (const [name, path] of SCREENS) {
    if (only && !only.includes(name)) continue;
    const p = await ctx.newPage();
    await p.addInitScript(`for (const k of ["utopia:lock", "utopia:locks", "utopia:solo", "utopia:children"]) localStorage.removeItem(k); ${SETUP[name] ?? ""}`); // a device state belongs to its own screen: the context's storage carries to the next page
    if (path.includes("intro=1")) await p.addInitScript('localStorage.removeItem("utopia:intro")');
    p.on("pageerror", (e) => errors.push(`${name}/${size}/${mode}: ${e.message}`));
    await p.goto(`${url}${path}`, { waitUntil: "networkidle" }).catch(() => {});
    const allow = p.getByRole("button", { name: "Allow & open" });
    if (path.startsWith("/app/") && (await allow.first().waitFor({ timeout: 4000 }).then(() => true, () => false))) await allow.first().click().catch(() => {}), await p.waitForLoadState("networkidle").catch(() => {}); // the first open of an app asks, a moment after the page
    await p.evaluate("document.fonts.ready.then(() => 0)");
    await p.waitForTimeout(1200);
    await p.screenshot({ path: `${outFor(look)}/${name}-${size}-${mode}.png`, animations: "disabled", caret: "hide" });
    await p.close();
  }
  await ctx.close();
}
await browser.close();
if (pickLook) writeFileSync("review/looks/index.html", `<!doctype html><meta charset=utf-8><title>Utopia looks: screens x looks</title><style>body{font:13px system-ui;background:#111;color:#eee;margin:16px}h2{margin:28px 0 6px}td{padding:4px;vertical-align:top}img{display:block;height:300px;width:auto;border:1px solid #444}th{text-align:left;color:#9ab}</style><h1>Utopia looks: ${SCREENS.length} screens x ${LOOKS.length} looks</h1>${SIZES.filter(([n]) => sizes.some(([m]) => m === n)).flatMap(([s]) => MODES.filter((m) => modes.includes(m)).map((m) => [s, m] as const)).map(([s, m]) => `<h2>${s} ${m}</h2><table><tr><th></th>${LOOKS.map((l) => `<th>${l}</th>`).join("")}</tr>${SCREENS.filter(([n]) => !only || only.includes(n)).map(([n]) => `<tr><th>${n}</th>${LOOKS.map((l) => `<td><a href="${l}/${n}-${s}-${m}.png"><img loading="lazy" src="${l}/${n}-${s}-${m}.png" alt="${n} ${l}"></a></td>`).join("")}</tr>`).join("")}</table>`).join("")}`);
const cell = (n: string, s: string, m: string) => `<a href="${n}-${s}-${m}.png"><img loading="lazy" src="${n}-${s}-${m}.png" alt="${n} ${s} ${m}"></a>`;
if (!pickLook) writeFileSync(`${out}/index.html`, `<!doctype html><meta charset=utf-8><title>Design ${all ? "D6 (every system screen)" : "D4"} contact sheet</title><style>body{font:13px system-ui;background:#111;color:#eee;margin:16px}h2{margin:28px 0 6px}table{border-collapse:collapse}td{padding:4px;vertical-align:top}img{display:block;height:340px;width:auto;border:1px solid #444}</style><h1>Design ${all ? "D6 (every system screen)" : "D4"} contact sheet</h1>${SCREENS.map(([n, path]) => `<h2>${n} <small>${path}</small></h2><table>${MODES.map((m) => `<tr>${(all ? SIZES.filter(([n]) => n !== "tv" && n !== "xl") : SIZES).map(([s]) => `<td>${cell(n, s, m)}</td>`).join("")}</tr>`).join("")}</table>`).join("")}`);
console.log(`wrote ${pickLook ? "review/looks/index.html" : `${out}/index.html`}`);
if (errors.length) console.log(errors.slice(0, 5).join("\n"));
