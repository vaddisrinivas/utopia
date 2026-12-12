// usage: tsx shoot.mts <port> <outdir> <label> [clicks...]  ; screenshots the calendar app
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const [port, out, ...rest] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const steps = rest; // each "name=Tab title|Button name"
const browser = await chromium.launch();
for (const [w, h] of [[375, 812], [1440, 900]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", serviceWorkers: "block" });
    await ctx.addInitScript({ content: `localStorage.setItem("utopia:theme", "${scheme}"); localStorage.setItem("utopia:intro", "1");` });
    const p = await ctx.newPage();
    const errs: string[] = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(`http://localhost:${port}/app/planner-event-calendar`, { waitUntil: "networkidle" });
    const allow = p.getByRole("button", { name: /^Allow & open$/ }).first();
    if (await allow.isVisible().catch(() => false)) await allow.click();
    await p.waitForTimeout(1500);
    const shot = async (name: string) => { await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${name}-${w}-${scheme}.png`, fullPage: true }); };
    await shot("home");
    for (const s of steps) {
      const [name, label] = s.split("=");
      const el = p.getByRole(label.startsWith("tab:") ? "tab" : "button", { name: new RegExp(label.replace("tab:", "")) }).first();
      if (await el.isVisible().catch(() => false)) { await el.click(); await shot(name); } else console.log("missing", s);
    }
    if (errs.length) console.log(w, scheme, errs.slice(0, 3));
    await ctx.close();
  }
}
await browser.close();
