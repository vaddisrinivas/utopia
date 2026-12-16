// Lane D6: axe contrast + tap-target sweep over every system screen (the design-shots list): tsx scripts/a11y-system.mts [url=http://localhost:8094] [--sizes=phone,desktop] [--modes=light,dark] [--look=glass|bento|spatial|classic]
// Prints failures grouped by rule and by what they are (the pattern, not the page), so a fix is made once; exits 1 when any remain.
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { SYSTEM as SCREENS } from "./lib/system-screens.ts";

const SIZES = [["phone", 390, 844], ["tablet", 1024, 1366], ["desktop", 1440, 900]] as const;

const args = process.argv.slice(2), opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1]?.split(",");
const url = args.find((a) => !a.startsWith("--")) ?? "http://localhost:8094", MIN = 44;
const look = opt("look")?.[0] ?? "", sizes = SIZES.filter(([n]) => (opt("sizes") ?? ["phone", "desktop"]).includes(n)), modes = (opt("modes") ?? ["light", "dark"]) as ("light" | "dark")[];
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const found = new Map<string, Set<string>>();
const add = (k: string, where: string) => (found.get(k) ?? found.set(k, new Set()).get(k)!).add(where);
for (const mode of modes) for (const [size, width, height] of sizes) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: mode, locale: "en-US", reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript(`localStorage.setItem("utopia:theme", ${JSON.stringify(mode)}); localStorage.setItem("utopia:intro", "1"); localStorage.setItem("utopia:tv", "0"); ${look ? `localStorage.setItem("utopia:look", ${JSON.stringify(look)})` : ""}`);
  for (const [name, path] of SCREENS) {
    if (path.includes("intro=1") || /^(lock|app-locked|child)/.test(name)) continue;
    const p = await ctx.newPage();
    await p.goto(`${url}${path}`, { waitUntil: "networkidle" }).catch(() => {});
    const allow = p.getByRole("button", { name: "Allow & open" });
    if (path.startsWith("/app/") && (await allow.first().waitFor({ timeout: 4000 }).then(() => true, () => false))) await allow.first().click().catch(() => {}), await p.waitForLoadState("networkidle").catch(() => {}); // the first open of an app asks, a moment after the page
    await p.waitForTimeout(800);
    const at = `${name}/${size}/${mode}`;
    const r = await new AxeBuilder({ page: p }).withRules(["color-contrast"]).analyze();
    for (const v of r.violations) for (const n of v.nodes) add(`contrast: ${n.html.replace(/\s+/g, " ").slice(0, 90)} | ${(n.any[0]?.message ?? "").replace(/.*?(contrast of [\d.]+).*/, "$1")}`, at);
    const small = await p.evaluate((min) => [...document.querySelectorAll<HTMLElement>('button,a,[role="button"],[role="switch"],[role="checkbox"],[role="radio"],[role="tab"],[role="link"],input,select')].flatMap((e) => {
      const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (!b.width || !b.height || cs.visibility === "hidden" || cs.display === "none" || e.closest('[aria-hidden="true"]')) return [];
      const inline = e.tagName === "A" && cs.display === "inline"; // a link inside a sentence is exempt (WCAG 2.5.8)
      const row = e.getAttribute("role") === "switch" ? e.closest("label,[role=checkbox],[role=button]") ?? e.parentElement : null; // a switch is switched by its whole row: that is its target
      if (row && row.getBoundingClientRect().height >= min) return [];
      const need = e.getAttribute("role") === "switch" ? 24 : min; // a switch needs WCAG 2.5.8's 24 CSS px at least (its row is the 44 target)
      return !inline && (b.width < need || b.height < need) ? [`${e.getAttribute("role") ?? e.tagName.toLowerCase()} "${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 30)}" ${Math.round(b.width)}x${Math.round(b.height)}`] : [];
    }), MIN);
    for (const s of small) add(`target: ${s}`, at);
    await p.close();
  }
  await ctx.close();
}
await browser.close();
const rows = [...found].sort((a, b) => b[1].size - a[1].size);
for (const [k, where] of rows) console.log(`${where.size}x ${k}\n    e.g. ${[...where].slice(0, 3).join(", ")}`);
console.log(`${rows.length} distinct failures`);
process.exit(rows.length ? 1 : 0);
