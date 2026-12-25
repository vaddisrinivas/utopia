// Every app that ships, opened in a real browser (npx playwright test --project=apps; --grep to pick apps, --shard n/m to split the run).
// apps/*.utopia.json and apps/system/*, each in a fresh context at 375 and at 1440, allowed on the permission screen. Checks: no error screen, no uncaught page error or console error,
// no raw route text ("app/[id]"), no horizontal overflow at 375, visible content on the first screen, layout invariants (overlap, sticking out of the card, ragged left edge; see layout()), and tapping each tab doesn't crash.
import { squeezed } from "./squeezed";
import { appendFileSync, mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { appJobs as jobs, BENIGN_CONSOLE as BENIGN, check, test, url } from "./fixtures";

const VIEWPORTS = [{ width: 360, height: 780 }, { width: 1440, height: 900 }];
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

/** Layout invariants on what shows: R1 a text or control of one box lies over one of the box beside it, R2 a text or control sticks out of its box and lies past the window's edge or over another text or control, R3 stacked siblings start at different x (unless centred/aligned by a token). R4, a word squeezed to a few letters a line, is ./squeezed.ts.
 * Each hit is "R# a <-> b". A line of text's own box (`inline`) and drawn parts with no words (a chart's rules, which its frame clips) are no faults and are left out. */
const layout = (p: Page, left: number) => p.evaluate((left) => {
  const out: string[] = [], vis = (e: Element) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width >= 4 && b.height >= 4 && b.right > left && b.bottom > 0 && b.top < innerHeight && s.visibility !== "hidden" && s.display !== "none" && +s.opacity > 0; };
  const d = (e: Element) => { const b = e.getBoundingClientRect(); return `${e.tagName.toLowerCase()}"${(e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 24)}"@${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.width)}x${Math.round(b.height)}`; };
  const abs = (e: Element) => /absolute|fixed|sticky/.test(getComputedStyle(e).position), inline = (e: Element) => getComputedStyle(e).display === "inline";
  // what a person reads or presses: the innermost texts, and the controls. One inside something that floats (the tab bar) lies over the page on purpose.
  const floats = (e: Element) => { for (let x: Element | null = e; x; x = x.parentElement) if (/fixed|sticky/.test(getComputedStyle(x).position)) return true; return false; };
  const things = [...document.querySelectorAll("body *")].filter((e) => vis(e) && !e.closest("svg,canvas,select") && (/^(BUTTON|INPUT|TEXTAREA)$/.test(e.tagName) || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) && !floats(e));
  type Box = { left: number; right: number; top: number; bottom: number };
  /** The part of it that shows: what has scrolled out of its scroller (under the header, along a row of chips) covers nothing. */
  const shown = (e: Element): Box => { const { left, right, top, bottom } = e.getBoundingClientRect(), b = { left, right, top, bottom }; for (let x = e.parentElement; x; x = x.parentElement) { const s = getComputedStyle(x), r = x.getBoundingClientRect(); if (/auto|scroll/.test(s.overflowY)) (b.top = Math.max(b.top, r.top)), (b.bottom = Math.min(b.bottom, r.bottom)); if (/auto|scroll/.test(s.overflowX)) (b.left = Math.max(b.left, r.left)), (b.right = Math.min(b.right, r.right)); } return b; };
  const boxes = new Map(things.map((x) => [x, shown(x)]));
  const meet = (r: Box, q: Box) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2;
  const hidden = (k: Element, r: Box) => things.some((x) => !x.contains(k) && !k.contains(x) && meet(r, boxes.get(x)!));
  const over = (a: Element, b: Element) => { const y = things.filter((x) => b.contains(x)); return things.some((x) => a.contains(x) && y.some((q) => meet(boxes.get(x)!, boxes.get(q)!))); };
  const lost = (k: Element) => things.some((x) => { if (!k.contains(x)) return false; const r = boxes.get(x)!; return r.bottom - r.top > 2 && (r.right > innerWidth + 2 || hidden(x, r)); });
  const has = (a: DOMRect, b: DOMRect) => a.left <= b.left + 1 && a.right >= b.right - 1 && a.top <= b.top + 1 && a.bottom >= b.bottom - 1;
  const n = { R1: 0, R2: 0, R3: 0 }, add = (r: "R1" | "R2" | "R3", x: string) => { if (n[r]++ < 4) out.push(`${r} ${x}`); };
  for (const par of document.querySelectorAll("body *")) {
    if (!vis(par) || par.closest("svg,canvas,select")) continue;
    const kids = [...par.children].filter((k) => vis(k) && !abs(k) && !inline(k) && getComputedStyle(k).display !== "contents" && k.tagName.toLowerCase() !== "svg").slice(0, 60);
    const pb = par.getBoundingClientRect(), ps = getComputedStyle(par);
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect();
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2 && !has(a, b) && !has(b, a) && over(kids[i], kids[j])) add("R1", `${d(kids[i])} <-> ${d(kids[j])}`);
    }
    if (!/auto|scroll/.test(ps.overflowX) && pb.width > 0) for (const k of kids) if (k.getBoundingClientRect().right > pb.right + 2 && !/ellipsis/.test(getComputedStyle(k).textOverflow) && lost(k)) add("R2", `${d(par)} <-> ${d(k)}`);
    if (ps.display === "flex" && ps.flexDirection === "column" && !/center|flex-end|end/.test(ps.alignItems)) {
      const t = kids.filter((k) => (k.textContent ?? "").trim() && !/center|flex-end|end/.test(getComputedStyle(k).alignSelf) && !/center|right|end/.test(getComputedStyle(k).textAlign) && getComputedStyle(k).marginLeft !== "auto" && !(getComputedStyle(k).marginLeft.endsWith("px") && getComputedStyle(k).marginLeft === getComputedStyle(k).marginRight && k.getBoundingClientRect().width < pb.width - 8)).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      for (let i = 1; i < t.length; i++) { const a = t[i - 1].getBoundingClientRect(), b = t[i].getBoundingClientRect(); if (b.top >= a.bottom - 2 && Math.abs(a.left - b.left) > 2) { add("R3", `${d(t[i - 1])} <-> ${d(t[i])}`); break; } }
    }
  }
  return out;
}, left);
/** Both passes: the first screen, then one viewport further down (the page, or the biggest scroller). */
async function layoutBoth(p: Page, width: number): Promise<string[]> {
  const left = width > 800 ? 240 : 0, seen = async () => [...await layout(p, left), ...await p.evaluate(squeezed, left)], out = (await seen()).map((x) => `layout ${x}`);
  await p.evaluate(() => { let best: Element | null = null, area = 0; for (const e of document.querySelectorAll("*")) { const s = getComputedStyle(e); if (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 10 && e.clientHeight * e.clientWidth > area) { best = e; area = e.clientHeight * e.clientWidth; } } if (best) best.scrollTop += best.clientHeight; else scrollBy(0, innerHeight); });
  await p.waitForTimeout(150);
  return [...out, ...(await seen()).map((x) => `layout ${x}`).filter((x) => !out.includes(x)).map((x) => x.replace("layout ", "layout(scrolled) "))];
}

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
          // open: the splash is gone and the loading line too (going on while it stands finds no consent button, and then the checks look at the consent screen instead of the app)
          await p.locator("#splash").waitFor({ state: "detached", timeout: 30000 });
          await p.waitForFunction(() => document.body.innerText.trim().length > 20 && !document.body.innerText.includes("Loading…"), undefined, { timeout: 30000 }).catch(() => undefined);
          // settled: the text stops changing (an app that loads is on its first screen within a few frames)
          const settle = async () => { let last = "", still = 0; for (let i = 0; i < 40 && still < 3; i++) { const now = await p.evaluate(() => document.body.innerText); still = now === last ? still + 1 : 0; last = now; await p.waitForTimeout(100); } };
          await settle();
          if (await allow.isVisible()) { await allow.click(); await allow.waitFor({ state: "hidden" }); await settle(); }
          if (await p.evaluate(() => /Allow & open|Loading…/.test(document.body.innerText))) bad.push("still on the consent or loading screen");
          bad.push(...(await inspect(p, width)));
          const lay = await layoutBoth(p, width); bad.push(...lay);
          if (lay.length && process.env.E2E_LAYOUT_OUT) { const dir = process.env.E2E_LAYOUT_OUT; mkdirSync(dir, { recursive: true }); const f = `${job.id.replace(/\W/g, "_")}-${width}`; appendFileSync(`${dir}/layout.jsonl`, JSON.stringify({ app: job.id, width, hits: lay }) + "\n"); await p.evaluate(() => scrollTo(0, 0)); await p.screenshot({ path: `${dir}/${f}.png` }).catch(() => undefined); }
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
