// The click-everything crawler (npx playwright test --project=crawl, or scripts/crawl-bundle.mts, which also builds the review page).
// For each app x size x theme: open it fresh, list every control from the page, act on each once per distinct screen state (breadth first, bounded),
// and record per step: action, target, a11y-tree diff, app-data diff, screenshot, console errors, network egress, timing and flags.
// Script only, no model. Deterministic: fixed clock and locale, reduced motion, typed sample values, DOM order. Output: review/bundle/<run>/<app>/<size>-<theme>/.
// Settings (env, set by crawl-bundle): CRAWL_RUN, CRAWL_APPS=a,b, CRAWL_FAMILY=x, CRAWL_SIZES=phone,desktop, CRAWL_THEMES=light,dark, CRAWL_STEPS=40, CRAWL_DEPTH=3, CRAWL_AXE=0.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { familyOf } from "@utopia/device/families";
import { auditTree, dumpTree } from "../../scripts/lib/a11y-tree";
import { controlKey, flagsFor, jsonDiff, runId, sampleValue, skipControl, stateHash, treeDiff, type Control, type Flag } from "../../scripts/lib/crawl";
import { appJobs, BENIGN_CONSOLE, url } from "./fixtures";

const env = (k: string, d: string) => process.env[k] || d;
const RUN = env("CRAWL_RUN", runId()), STEPS = +env("CRAWL_STEPS", "40"), DEPTH = +env("CRAWL_DEPTH", "3"), PER_STATE = 30, AXE = env("CRAWL_AXE", "1") !== "0";
const SIZES = { phone: [390, 844], tablet: [820, 1180], desktop: [1440, 900], tv: [1920, 1080] } as const;
const sizes = env("CRAWL_SIZES", "phone,desktop").split(",") as (keyof typeof SIZES)[], themes = env("CRAWL_THEMES", "light").split(",") as ("light" | "dark")[];
const AT = Date.parse("2026-03-08T12:30:00Z") + 60e3; // the clock stands still here (the screenshot checks' instant)
const ERROR_SCREEN = /Something went wrong|This app couldn't open|App not found|App is damaged|file is missing or damaged|Unmatched Route|This screen doesn't exist/i;

const want = new Set(env("CRAWL_APPS", "").split(",").filter(Boolean)), family = env("CRAWL_FAMILY", "");
const manifest = (id: string) => { try { const j = JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")); return { name: j.name as string, utopia: { id, category: j.utopia?.category as string | undefined } }; } catch { return undefined; } };
const jobs = appJobs(want.size > 0).filter((j) => {
  if (want.size && !want.has(j.id) && !want.has(j.id.replace("system/", ""))) return false;
  if (!family) return true;
  const m = manifest(j.id); return !!m && familyOf(m).id === family;
});

type Action = { kind: "open" | "click" | "fill" | "key" | "longpress" | "swipe"; role?: string; name?: string; nth?: number; value?: string };
type Seen = { hash: string; path: Action[]; depth: number };
type Obs = { tree: string; data: Record<string, unknown>; url: string };

/** Everything on the page a person could act on, tagged data-crawl=i so it can be found again. Chrome (nav, sidebar) is left out of apps (it is the shell's, and the shell has its own checks). */
const LIST = `(() => {
  const SEL = 'button,a[href],input,textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=radio],[role=slider],[role=textbox],[role=combobox],[role=option],[role=listitem][tabindex],[role=row][tabindex],[tabindex="0"]';
  document.querySelectorAll('[data-crawl]').forEach((e) => e.removeAttribute('data-crawl'));
  const out = [], seen = new Set();
  const role = (e) => { const r = e.getAttribute('role'); if (r) return r; const t = e.tagName.toLowerCase(), ty = (e.getAttribute('type') || '').toLowerCase();
    if (t === 'a') return 'link'; if (t === 'select') return 'combobox'; if (t === 'textarea') return 'textbox';
    if (t === 'input') return ty === 'checkbox' ? 'checkbox' : ty === 'radio' ? 'radio' : ty === 'range' ? 'slider' : ['button', 'submit', 'reset'].includes(ty) ? 'button' : 'textbox'; return 'button'; };
  const name = (e) => { const l = e.getAttribute('aria-label'); if (l) return l.trim(); const by = e.getAttribute('aria-labelledby'); if (by) { const t = by.split(' ').map((i) => document.getElementById(i)?.textContent || '').join(' ').trim(); if (t) return t; }
    const lab = e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]'); if (lab && lab.textContent.trim()) return lab.textContent.trim();
    const t = (e.innerText || e.textContent || '').trim().replace(/\\s+/g, ' '); return (t || e.getAttribute('placeholder') || e.getAttribute('title') || e.querySelector('img')?.getAttribute('alt') || '').trim().slice(0, 60); };
  for (const e of document.querySelectorAll(SEL)) {
    const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (b.width < 2 || b.height < 2 || cs.visibility === 'hidden' || cs.display === 'none' || e.closest('[aria-hidden=true],[inert]')) continue;
    if (CHROME && e.closest('nav,[role=navigation],aside')) continue;
    const key = [b.x, b.y, b.width, b.height].map(Math.round).join(','); if (seen.has(key)) continue; seen.add(key);
    const i = out.length, href = e.getAttribute('href') || '';
    e.setAttribute('data-crawl', String(i));
    out.push({ i, role: role(e), name: name(e), type: e.getAttribute('type') || '', tag: e.tagName.toLowerCase(), external: /^(https?:)?\\/\\//.test(href) && !href.includes(location.host) || e.getAttribute('target') === '_blank', disabled: e.hasAttribute('disabled') || e.getAttribute('aria-disabled') === 'true', row: b.width > innerWidth * 0.6 && b.height < 140 && b.height > 28, y: Math.round(b.y), x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height) });
  }
  return out;
})()`;

/** Page-side checks on the screen as it is: horizontal overflow and text cut off with no ellipsis. */
const LAYOUT = `(() => {
  const vw = document.documentElement.clientWidth, overflow = [], clipped = [];
  if (document.documentElement.scrollWidth > vw + 1) overflow.push('page ' + document.documentElement.scrollWidth + 'px in ' + vw + 'px');
  for (const e of document.querySelectorAll('body *')) {
    if (clipped.length >= 3) break;
    const cs = getComputedStyle(e); if (!/hidden|clip/.test(cs.overflowX) || cs.textOverflow === 'ellipsis' || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) continue;
    if (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && (e.textContent || '').trim() && !e.children.length) clipped.push(e.tagName.toLowerCase() + ':' + (e.textContent || '').trim().slice(0, 30));
  }
  return { overflow, clipped, cls: window.__cls || 0, text: document.body.innerText, path: location.pathname + location.search };
})()`;

/** The app's data as the page holds it (localStorage is the IndexedDB mirror's in-memory copy): parsed JSON per key. */
const DATA = `(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!/^utopia:(data:|theme|lang|mode)/.test(k)) continue; const v = localStorage.getItem(k); try { o[k] = JSON.parse(v); } catch { o[k] = String(v).length + ' chars'; } } return o; })()`;
const CLS = `window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}`;

const NOT_FOUND = "control not found";
const settle = async (p: Page) => {
  let last = "", same = 0;
  for (let i = 0; i < 20 && same < 2; i++) { const now = await p.evaluate(() => document.body?.innerText ?? "").catch(() => ""); same = now === last ? same + 1 : 0; last = now; await p.waitForTimeout(80); }
};
const norm = (s?: string) => (s ?? "").replace(/\d+/g, "#"); // a counter in a name is the same control tomorrow
const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");

test.describe.configure({ mode: "parallel", timeout: 300_000 });
for (const size of sizes) for (const theme of themes) test.describe(`${size} ${theme}`, () => {
  const [width, height] = SIZES[size];
  test.use({ viewport: { width, height }, serviceWorkers: "block", colorScheme: theme, locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", deviceScaleFactor: 1, hasTouch: size === "phone" || size === "tablet" });
  for (const job of jobs) test(job.id, async ({ page: p, context: ctx }) => {
    const dir = `review/bundle/${RUN}/${slug(job.id)}/${size}-${theme}`;
    mkdirSync(`${dir}/shots`, { recursive: true });
    const log = `${dir}/steps.jsonl`; writeFileSync(log, "");
    const errors: string[] = [], egress: string[] = [], isSystem = job.id.startsWith("system/"), base = job.route || "/";
    await ctx.addInitScript({ content: `try { localStorage.setItem("utopia:intro", "1"); localStorage.setItem("utopia:keepNoteSeen", "1"); localStorage.setItem("utopia:theme", ${JSON.stringify(theme)}); } catch {}\n${CLS}` });
    await ctx.clock.setFixedTime(AT);
    await ctx.route((u) => !["localhost", "127.0.0.1"].includes(u.hostname), (r) => {
      egress.push(`${r.request().method()} ${new URL(r.request().url()).host}`);
      return r.request().resourceType() === "document" ? r.fulfill({ status: 200, contentType: "text/html", body: "" }) : r.abort();
    });
    p.on("pageerror", (e) => errors.push(`uncaught: ${e.message.slice(0, 160)}`));
    p.on("console", (m) => m.type() === "error" && !BENIGN_CONSOLE.test(m.text()) && errors.push(`console: ${m.text().slice(0, 160)}`));

    const controls = async () => (await p.evaluate(LIST.replace("CHROME", String(!isSystem)))) as (Control & { i: number; row: boolean })[];
    const observe = async (): Promise<Obs> => ({
      tree: await p.locator("body").ariaSnapshot({ timeout: 8000 }).catch(() => ""),
      data: (await p.evaluate(DATA).catch(() => ({}))) as Record<string, unknown>,
      url: await p.evaluate("location.pathname").catch(() => "") as string,
    });
    const hashOf = (o: Obs) => stateHash(o.url, o.tree, o.data);
    let asked = false; // after the first open, consent is on record and a reopen need not wait for it
    const open = async () => {
      await p.goto(`${url}${base}`, { waitUntil: "load", timeout: 45000 });
      await p.waitForFunction(() => document.body.innerText.trim().length > 20, undefined, { timeout: 20000 }).catch(() => undefined);
      const allow = p.getByRole("button", { name: "Allow & open" }); // the first open of an app asks for consent; it can come a moment after the text
      if (await allow.waitFor({ timeout: asked ? 400 : 3000 }).then(() => true, () => false)) await allow.click();
      asked = true;
      await settle(p);
    };
    /** Does one action on the control it names (found again by role, name and which twin). Returns why it could not, or "". */
    const perform = async (a: Action): Promise<string> => {
      const all = await controls(), same = all.filter((c) => c.role === a.role && norm(c.name) === norm(a.name)), c = same[a.nth ?? 0];
      if (!c) return NOT_FOUND;
      const el = p.locator(`[data-crawl="${c.i}"]`);
      try {
        if (a.kind === "fill") await el.fill(a.value ?? "", { timeout: 3000 }).then(() => el.press("Enter", { timeout: 1500 })).catch((e) => { if (!/press|Enter/.test(String(e))) throw e; });
        else if (a.kind === "key") { await el.focus({ timeout: 3000 }); await p.keyboard.press("ArrowRight"); await p.keyboard.press("ArrowRight"); }
        else if (a.kind === "longpress") { await el.scrollIntoViewIfNeeded({ timeout: 3000 }); const b = (await el.boundingBox())!; await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up(); }
        else if (a.kind === "swipe") { await el.scrollIntoViewIfNeeded({ timeout: 3000 }); const b = (await el.boundingBox())!, y = b.y + b.height / 2; await p.mouse.move(b.x + b.width * 0.8, y); await p.mouse.down(); await p.mouse.move(b.x + b.width * 0.2, y, { steps: 8 }); await p.mouse.up(); }
        else if (c.tag === "select") await el.selectOption({ index: 1 }, { timeout: 3000 }).catch(() => el.selectOption({ index: 0 }, { timeout: 3000 }));
        else await el.click({ timeout: 3000 });
      } catch (e) { return (e as Error).message.split("\n")[0].slice(0, 100); }
      await settle(p);
      return "";
    };
    const replay = async (path: Action[]) => { await open(); for (const a of path) if (a.kind !== "open" && (await perform(a))) return false; return true; };

    const t0 = Date.now(), counts: Record<string, number> = {}, axeSeen = new Map<string, string[]>();
    let n = 0, drift = 0, left = 0, skipped = 0;
    const record = async (a: Action, before: Obs, c: (Control & { row?: boolean }) | undefined, failed: string, ms: number, isNew: boolean) => {
      const after = await observe(), lay = (await p.evaluate(LAYOUT).catch(() => ({ overflow: [], clipped: [], cls: 0, text: "", path: "" }))) as { overflow: string[]; clipped: string[]; cls: number; text: string; path: string };
      const hash = hashOf(after), crashed = p.isClosed() || ERROR_SCREEN.test(lay.text);
      let axe: string[] = axeSeen.get(hash) ?? [];
      if (AXE && isNew && !axeSeen.has(hash)) {
        axe = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa"]).analyze().then((r) => r.violations.map((v) => `${v.id}x${v.nodes.length}`), () => ["axe-failed"]);
        axeSeen.set(hash, axe);
      } else if (!isNew) axe = [];
      const ui = treeDiff(before.tree, after.tree), data = jsonDiff(before.data, after.data), shot = `shots/${String(n).padStart(3, "0")}.png`;
      await p.screenshot({ path: `${dir}/${shot}`, animations: "disabled", caret: "hide" }).catch(() => undefined);
      const tree = await dumpTree(p).catch(() => undefined); // the element tree next to the screenshot; its findings are flagged once per new screen
      if (tree) writeFileSync(`${dir}/${shot.replace(".png", ".tree.json")}`, JSON.stringify(tree, null, 1));
      const a11y = tree && isNew ? auditTree(tree, size === "tv" ? 48 : 44).map((x) => `${x.type}: ${x.note}`) : [];
      const flags = flagsFor({ kind: a.kind === "open" ? "open" : a.kind, errors: [...errors], egress: [...new Set(egress)], crashed, ui, data, urlChanged: before.url !== after.url, failed, unlabeled: !!c && !c.name && a.kind !== "open", axe, overflow: size === "phone" ? lay.overflow : [], clipped: lay.clipped, shift: lay.cls, a11y });
      for (const f of flags) counts[f.flag] = (counts[f.flag] ?? 0) + 1;
      appendFileSync(log, JSON.stringify({ n, action: a, target: c ? { role: c.role, name: c.name, type: c.type } : null, hash, route: after.url, ms, shot, ui, data: data.slice(0, 40), dataChanges: data.length, errors: [...errors], egress: [...new Set(egress)], shift: +lay.cls.toFixed(3), flags }) + "\n");
      errors.length = 0; egress.length = 0; await p.evaluate("window.__cls = 0").catch(() => undefined);
      n++;
      return { after, hash, crashed };
    };

    let cur: Obs, openFailed = "";
    try { await open(); } catch (e) { openFailed = (e as Error).message.split("\n")[0].slice(0, 160); }
    if (!openFailed) {
      cur = await observe();
      const first = await record({ kind: "open" }, { tree: "", data: {}, url: "" }, undefined, "", Date.now() - t0, true);
      const queue: Seen[] = [{ hash: first.hash, path: [], depth: 0 }], known = new Set([first.hash]);
      cur = first.after;
      explore: while (queue.length && n < STEPS + 1) {
        const st = queue.shift()!;
        if (hashOf(cur) !== st.hash && !(await replay(st.path))) continue; // (a state that can no longer be reached is dropped)
        cur = await observe();
        if (hashOf(cur) !== st.hash) drift++; // data shape moved since the state was first seen; carry on from here
        const list = (await controls()).filter((c) => !skipControl(c)).slice(0, PER_STATE), twin = new Map<string, number>(), tried = new Set<string>();
        let rows = 0;
        for (const c of list) {
          const k = controlKey({ ...c, name: norm(c.name) }, twin.get(`${c.role}|${norm(c.name)}`) ?? 0); twin.set(`${c.role}|${norm(c.name)}`, (twin.get(`${c.role}|${norm(c.name)}`) ?? 0) + 1);
          if (tried.has(k) || n >= STEPS + 1) continue; tried.add(k);
          const nth = +k.split("|").pop()!, t = (c.type ?? "").toLowerCase();
          if (t === "password" || t === "file") continue;
          const textual = c.role === "textbox" || c.role === "searchbox" || (c.role === "combobox" && c.tag === "input");
          const todo: Action[] = [{ kind: textual ? "fill" : c.role === "slider" ? "key" : "click", role: c.role, name: c.name, nth, value: textual ? sampleValue(t, c.name) : undefined }];
          if (c.row && rows++ < 2 && !textual) todo.push({ ...todo[0], kind: "longpress" }, { ...todo[0], kind: "swipe" });
          for (const a of todo) {
            if (n >= STEPS + 1) break explore;
            if (hashOf(cur) !== st.hash && !(await replay(st.path))) continue explore;
            const before = await observe(), t1 = Date.now(), failed = await perform(a);
            if (failed === NOT_FOUND) { skipped++; continue; } // the screen moved on (a typed search hides its rows): not a finding
            const isNew = !failed && !known.has(hashOf(await observe()));
            const r = await record(a, before, c, failed, Date.now() - t1, isNew);
            cur = r.after;
            if (r.crashed) { if (!(await replay(st.path).catch(() => false))) break explore; continue; }
            if (!new URL(`http://x${r.after.url || "/"}`).pathname.startsWith(base) && base !== "/") { left++; await replay(st.path); cur = await observe(); continue; }
            if (isNew && st.depth < DEPTH) { known.add(r.hash); queue.push({ hash: r.hash, path: [...st.path, a], depth: st.depth + 1 }); }
            if (a.kind === "fill") await perform({ ...a, value: "" }); // empty the field again
            if (r.hash !== st.hash || a.kind === "fill") { // back out: Escape, then a Back/Close button, else open it again
              await p.keyboard.press("Escape").catch(() => undefined); await settle(p);
              cur = await observe();
              if (hashOf(cur) !== st.hash) {
                const back = p.getByRole("button", { name: /^(back|close|cancel|done|dismiss)$/i }).first();
                if (await back.isVisible().catch(() => false)) { await back.click({ timeout: 2000 }).catch(() => undefined); await settle(p); cur = await observe(); }
              }
            }
          }
        }
      }
    }
    const steps = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { hash: string; flags: { flag: Flag }[]; ui: { added: string[]; removed: string[] }; dataChanges: number });
    const summary = { app: job.id, size, theme, route: base, run: RUN, steps: steps.length, states: new Set(steps.map((s) => s.hash)).size, flags: counts, flaggedSteps: steps.filter((s) => s.flags.length).length, openFailed, drift, leftApp: left, skipped, ms: Date.now() - t0, budget: { steps: STEPS, depth: DEPTH }, axe: AXE ? "on" : "off" };
    writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 1));
    console.log(`crawl ${job.id} ${size}-${theme}: ${summary.steps} steps, ${summary.states} states, ${steps.filter((s) => s.flags.length).length} flagged in ${(summary.ms / 1000).toFixed(1)}s`);
  });
});
