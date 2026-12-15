// Every app that ships, opened in a real browser (npx playwright test --project=apps; --grep to pick apps, --shard n/m to split the run).
// apps/*.utopia.json and apps/system/*, each in a fresh context at 375 and at 1440, allowed on the permission screen. Checks: no error screen, no uncaught page error or console error,
// no raw route text ("app/[id]"), no horizontal overflow at 375, visible content on the first screen, and tapping each tab doesn't crash.
import type { Page } from "@playwright/test";
import { appJobs as jobs, BENIGN_CONSOLE as BENIGN, check, test, url } from "./fixtures";

const VIEWPORTS = [{ width: 375, height: 812 }, { width: 1440, height: 900 }];
const ERROR_SCREEN = /Something went wrong|This app couldn't open|App not found|App is damaged|file is missing or damaged|Unmatched Route|This screen doesn't exist/i;
const RAW_ROUTE = /app\/\[id\]|\[screen\]|\/app\/\[|\(tabs\)|undefined undefined/;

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


test.describe.configure({ mode: "parallel", timeout: 120_000 });
for (const viewport of VIEWPORTS)
  test.describe(`at ${viewport.width}`, () => {
    test.use({ viewport, serviceWorkers: "block", colorScheme: "dark" });
    for (const job of jobs())
      test(job.id, async ({ page: p, context: ctx }) => {
        const { width } = viewport, bad: string[] = [], errors: string[] = [];
        await ctx.addInitScript({ content: `try { localStorage.setItem("utopia:intro", "1"); localStorage.setItem("utopia:keepNoteSeen", "1"); } catch {}` });
        await ctx.route((u) => !["localhost", "127.0.0.1"].includes(u.hostname), (r) => (r.request().resourceType() === "document" ? r.fulfill({ status: 200, contentType: "text/html", body: "" }) : r.abort())); // no network but the local one: an app's own fetches fail the same way on every run (an embedded page is blank, not a browser error page with its own errors)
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
        check(`${job.id} at ${width} is clean`, !bad.length, [...new Set(bad)].join(" | "));
      });
  });
