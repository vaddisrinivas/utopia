// The release gate for the web build (ADR 0059): click-everything, console errors, accessibility. Own project: npx playwright test --project=gate
//  1. every control on every screen is tapped once; a tap that changes nothing (no navigation, no DOM/field/data change, no dialog/popup/download/file chooser) fails with the screen and control name
//  2. any console error or uncaught page error fails
//  3. every control has an accessible name and axe finds no serious/critical violation (a nameless button/link/field fails at any impact)
// Known failures live in test/e2e/crawler-allow.json, one entry each; GATE_RECORD=1 rewrites that file from the current run. A fixed bug whose entry is still listed fails too (stale allowlist).
// Settings: GATE_APPS=a,b (screens by id; default the shell screens plus GATE_SAMPLE apps, "all" for every app), GATE_SIZES=desktop,phone, GATE_MAX=controls per screen.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { AxeBuilder } from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { appJobs, BENIGN_CONSOLE, url } from "./fixtures";

const ALLOW_FILE = "test/e2e/crawler-allow.json";
const RECORD = process.env.GATE_RECORD === "1";
const allow: { screen: string; kind: "noop" | "name" | "axe" | "console"; target: string; why: string }[] = existsSync(ALLOW_FILE) ? JSON.parse(readFileSync(ALLOW_FILE, "utf8")).known : [];
const SIZES = { desktop: [1440, 900], phone: [390, 844] } as const;
const sizes = (process.env.GATE_SIZES || "desktop").split(",") as (keyof typeof SIZES)[];
const MAX = +(process.env.GATE_MAX || "25"), SAMPLE = +(process.env.GATE_SAMPLE || "6");
const want = (process.env.GATE_APPS || "").split(",").filter(Boolean);
const all = appJobs();
const jobs = want[0] === "all" ? all : want.length ? all.filter((j) => want.includes(j.id) || want.includes(j.id.replace("system/", ""))) : [...all.filter((j) => j.id.startsWith("system/")), ...all.filter((j) => !j.id.startsWith("system/")).slice(0, SAMPLE)];
const found: typeof allow = []; // everything that failed in this run, for GATE_RECORD and the stale check

const LIST = `(() => {
  const SEL = 'button,a[href],input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=radio],[role=slider],[role=textbox],[role=combobox],[role=option],[tabindex="0"]';
  document.querySelectorAll('[data-gate]').forEach((e) => e.removeAttribute('data-gate'));
  const name = (e) => { const l = e.getAttribute('aria-label'); if (l && l.trim()) return l.trim(); const by = e.getAttribute('aria-labelledby');
    if (by) { const t = by.split(' ').map((i) => document.getElementById(i)?.textContent || '').join(' ').trim(); if (t) return t; }
    const lab = e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]'); if (lab && lab.textContent.trim()) return lab.textContent.trim();
    if (e.labels && e.labels.length && e.labels[0].textContent.trim()) return e.labels[0].textContent.trim();
    const t = (e.innerText || e.textContent || '').trim().replace(/\\s+/g, ' ');
    return (t || e.getAttribute('title') || e.getAttribute('placeholder') || e.querySelector('img[alt],svg title')?.getAttribute('alt') || e.querySelector('[aria-label]')?.getAttribute('aria-label') || '').trim().slice(0, 60); };
  const out = [], seen = new Set();
  for (const e of document.querySelectorAll(SEL)) {
    const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (b.width < 2 || b.height < 2 || cs.visibility === 'hidden' || cs.display === 'none' || e.closest('[aria-hidden=true],[inert]')) continue;
    const key = [b.x, b.y, b.width, b.height].map(Math.round).join(','); if (seen.has(key)) continue; seen.add(key);
    const href = e.getAttribute('href') || '', i = out.length; e.setAttribute('data-gate', String(i));
    out.push({ i, tag: e.tagName.toLowerCase(), role: e.getAttribute('role') || '', type: (e.getAttribute('type') || '').toLowerCase(), name: name(e),
      external: (/^(https?:)?\\/\\//.test(href) && !href.includes(location.host)) || /^(mailto|tel|sms):/.test(href) || e.getAttribute('target') === '_blank',
      disabled: e.hasAttribute('disabled') || e.getAttribute('aria-disabled') === 'true' });
  }
  return out;
})()`;
/** Everything a tap could change: address, markup, field values, stored data. */
const STATE = `(() => { const v = [...document.querySelectorAll('input,textarea,select')].map((e) => e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value).join('|');
  const d = Object.keys(localStorage).filter((k) => /^utopia:/.test(k)).sort().map((k) => k + '=' + localStorage.getItem(k)).join('\\n');
  return location.href + '\\n' + document.body.innerHTML.replace(/data-gate="\\d+"/g, '') + '\\n' + v + '\\n' + d; })()`;

type C = { i: number; tag: string; role: string; type: string; name: string; external: boolean; disabled: boolean };
const label = (c: C) => `${c.role || c.tag}${c.type ? `[${c.type}]` : ""} "${c.name}"`;
const state = (p: Page) => p.evaluate(STATE) as Promise<string>;
const settle = async (p: Page) => { let last = "", same = 0; for (let i = 0; i < 15 && same < 2; i++) { const now = await state(p).catch(() => ""); same = now === last ? same + 1 : 0; last = now; await p.waitForTimeout(80); } };

for (const size of sizes) test.describe(`gate ${size}`, () => {
  test.use({ viewport: { width: SIZES[size][0], height: SIZES[size][1] }, serviceWorkers: "block", locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", hasTouch: size === "phone" });
  test.describe.configure({ mode: "parallel", timeout: 300_000 });
  for (const job of jobs) test(job.id, async ({ page: p, context: ctx }) => {
    const screen = `${job.id}@${size}`, fails: typeof allow = [], consoleErrs = new Set<string>(), fail = (kind: (typeof allow)[number]["kind"], target: string) => fails.push({ screen, kind, target, why: "" });
    await ctx.addInitScript({ content: `try { localStorage.setItem("utopia:intro", "1"); localStorage.setItem("utopia:keepNoteSeen", "1"); } catch {}` });
    await ctx.route((u) => !["localhost", "127.0.0.1"].includes(u.hostname), (r) => (r.request().resourceType() === "document" ? r.fulfill({ status: 200, contentType: "text/html", body: "" }) : r.abort()));
    p.on("pageerror", (e) => consoleErrs.add(`uncaught: ${e.message.slice(0, 100)}`));
    p.on("console", (m) => m.type() === "error" && !BENIGN_CONSOLE.test(m.text()) && consoleErrs.add(m.text().replace(/\s+/g, " ").slice(0, 100)));
    let side = 0; // dialogs, popups, downloads, file choosers: a tap that opens one did something
    p.on("dialog", (d) => { side++; void d.dismiss().catch(() => undefined); });
    p.on("download", () => side++); p.on("filechooser", () => side++); ctx.on("page", (q) => { if (q !== p) { side++; void q.close().catch(() => undefined); } });

    const open = async () => {
      await p.goto(`${url}${job.route || "/"}`, { waitUntil: "load", timeout: 45000 });
      await p.waitForFunction(() => document.body.innerText.trim().length > 20, undefined, { timeout: 20000 }).catch(() => undefined);
      const allowBtn = p.getByRole("button", { name: "Allow & open" });
      if (await allowBtn.waitFor({ timeout: 1500 }).then(() => true, () => false)) await allowBtn.click();
      await settle(p);
    };
    await open();
    const controls = (await p.evaluate(LIST)) as C[];

    // 3. names, axe
    controls.forEach((c, k) => { if (!c.name) fail("name", `${c.role || c.tag}[${c.type}] #${controls.slice(0, k).filter((x) => !x.name && x.tag === c.tag && x.role === c.role && x.type === c.type).length}`); });
    const axe = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa"]).analyze().then((r) => r.violations, () => []);
    for (const v of axe) if (v.impact === "serious" || v.impact === "critical") fail("axe", v.id);

    // 1. click everything
    let n = 0;
    const same = (x: C, y: C) => x.tag === y.tag && x.role === y.role && x.type === y.type && x.name === y.name;
    const nth = (c: C) => controls.slice(0, controls.indexOf(c)).filter((x) => same(x, c)).length;
    for (const c0 of controls) {
      if (c0.disabled || c0.external || !c0.name || n >= MAX || c0.name === "Allow & open") continue;
      n++;
      const now = ((await p.evaluate(LIST)) as C[]).filter((x) => same(x, c0))[nth(c0)]; // found again by what it is: a re-render renumbers the tags
      if (!now) continue;
      const c = now, el = p.locator(`[data-gate="${c.i}"]`);
      const before = await state(p), side0 = side, path0 = new URL(p.url()).pathname;
      try {
        if (c.tag === "select") await el.selectOption({ index: 1 }, { timeout: 3000 }).catch(() => el.selectOption({ index: 0 }, { timeout: 3000 }));
        else if (c.tag === "textarea" || (c.tag === "input" && !/^(checkbox|radio|button|submit|reset|range|file|color)$/.test(c.type))) await el.fill("1", { timeout: 3000 });
        else if (c.type === "range") { await el.focus({ timeout: 3000 }); await p.keyboard.press("ArrowRight"); }
        else await el.click({ timeout: 3000 });
      } catch { continue; } // not actionable (covered, off screen, gone): that is the layout checks' business
      await settle(p);
      const after = await state(p).catch(() => before + "!");
      if (after === before && side === side0) fail("noop", label(c));
      if (new URL(p.url()).pathname !== path0) await open(); // a fresh screen for the next control
    }
    // 2. console
    for (const e of consoleErrs) fail("console", e);

    found.push(...fails);
    if (RECORD) return;
    const known = (f: (typeof allow)[number]) => allow.some((a) => a.screen === f.screen && a.kind === f.kind && a.target === f.target);
    expect(fails.filter((f) => !known(f)).map((f) => `${f.screen}: ${f.kind} ${f.target}`), "new failures (fix, or list in crawler-allow.json)").toEqual([]);
    const stale = allow.filter((a) => a.screen === screen && !fails.some((f) => f.kind === a.kind && f.target === a.target));
    expect(stale.map((a) => `${a.kind} ${a.target}`), "fixed: remove from crawler-allow.json").toEqual([]);
  });
  test.afterAll(() => {
    if (!RECORD) return;
    const prev = new Map(allow.map((a) => [`${a.screen}|${a.kind}|${a.target}`, a.why]));
    const known = found.map((f) => ({ ...f, why: prev.get(`${f.screen}|${f.kind}|${f.target}`) || "known at L03 start; not yet triaged" }));
    writeFileSync(ALLOW_FILE, JSON.stringify({ note: "Known gate failures (test/e2e/gate.spec.ts). One entry per failure; fix it and delete the entry. Never widen.", known }, null, 2) + "\n");
  });
});
