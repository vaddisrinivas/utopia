// Interaction + load baseline of the production web build (lane PERF1). Serves dist/ with scripts/serve.mjs on a Slow-4G link (150 ms RTT, 1.6 Mbps),
// loads it in headless Chromium with a 4x CPU throttle, 3 runs, and records: JS gz KB loaded up front, time to Home, five interactions (ms, click -> result on screen),
// long tasks (>50 ms) and JS heap. Median and spread (min-max) per number. Not a unit test: wall time is noisy, so the budget test only reads the byte numbers.
//   npx tsx scripts/perf-baseline.mts [--dist dist] [--port 8197] [--runs 3] [--out review/perf/baseline.json] [--cpu 4]
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gzipSync } from "node:zlib";
import { chromium, type Page } from "@playwright/test";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const dist = arg("dist", "dist"), port = arg("port", "8197"), runs = +arg("runs", "3"), out = arg("out", "review/perf/baseline.json"), cpu = +arg("cpu", "4");
const base = `http://localhost:${port}`;
const STORAGE = `try{localStorage.setItem("utopia:intro","1");localStorage.setItem("utopia:keepNoteSeen","1");}catch{}`;
const WATCH = `window.__lt={n:0,ms:0};try{new PerformanceObserver((l)=>{for(const e of l.getEntries()){window.__lt.n++;window.__lt.ms+=e.duration;}}).observe({type:"longtask",buffered:true});}catch{}`;

const idx = readFileSync(`${dist}/index.html`, "utf8");
const upfront = [...idx.matchAll(/<script(?![^>]*type="text\/lazy")[^>]*\ssrc="(\/[^"]+\.js)"/g)].map((m) => readFileSync(`${dist}${m[1]}`));
const kb = (n: number) => Math.round(n / 1024);
const bytes = { rawKB: kb(upfront.reduce((a, b) => a + b.length, 0)), gzKB: kb(upfront.reduce((a, b) => a + gzipSync(b, { level: 9 }).length, 0)), scripts: upfront.length };

type Run = Record<string, number>;
const body = (s: string) => `document.body.innerText.includes(${JSON.stringify(s)})`;
const path = (s: string) => `location.pathname.includes(${JSON.stringify(s)})`;
async function step(page: Page, run: Run, name: string, act: () => Promise<unknown>, cond: string) {
  await page.evaluate(() => { (window as unknown as { __c: number }).__c = performance.now(); });
  await act();
  try {
    await page.waitForFunction(cond, null, { timeout: 30_000, polling: "raf" });
    run[name] = Math.round(await page.evaluate(() => performance.now() - (window as unknown as { __c: number }).__c));
  } catch { run[name] = NaN; }
}
const allow = async (page: Page) => { const b = page.getByRole("button", { name: "Allow & open" }); if (await b.isVisible().catch(() => false)) await b.click(); };

const srv = spawn(process.execPath, ["scripts/serve.mjs", dist, port], { stdio: "ignore", env: { ...process.env, SERVE_RTT: "150", SERVE_KBPS: "1600" } });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const all: Run[] = [];
try {
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block", bypassCSP: true });
    await ctx.addInitScript(`${STORAGE}${WATCH}`);
    const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), run: Run = {};
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    await cdp.send("Performance.enable");
    const t0 = Date.now();
    await page.goto(base, { waitUntil: "commit", timeout: 300_000 });
    await page.waitForFunction(body("Edit Home"), null, { timeout: 300_000, polling: 50 });
    run.homeMs = Date.now() - t0;
    // a person taps a few seconds after Home draws: let the background fetches (shared chunk, sync) go quiet first, 2 s without a new request, 30 s at most
    let seen = -1, calm = 0;
    for (let w = 0; w < 60 && calm < 4; w++) { await page.waitForTimeout(500); const n = await page.evaluate(() => performance.getEntriesByType("resource").length); calm = n === seen ? calm + 1 : 0; seen = n; }
    await step(page, run, "openAppMs", () => { void page.getByRole("button", { name: "Allow & open" }).click({ timeout: 15_000 }).catch(() => undefined); return page.getByLabel("Habits", { exact: true }).first().click(); }, `${path("/app/habits")}&&${body("tick a habit")}`);
    await allow(page);
    await step(page, run, "switchSidebarMs", () => page.getByLabel("Food", { exact: true }).first().click(), path("/app/food"));
    await allow(page);
    await step(page, run, "openNotesMs", () => page.getByLabel("Notes", { exact: true }).first().click(), path("/app/notes"));
    await allow(page);
    await step(page, run, "newNotePageMs", () => page.getByRole("button", { name: "New note" }).first().click(), `!!document.querySelector('[aria-label="Title"]')`);
    await step(page, run, "openSettingsMs", () => page.getByRole("button", { name: "Settings" }).first().click(), path("settings"));
    const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    run.heapMB = Math.round(m.JSHeapUsedSize / 1048576);
    const lt = await page.evaluate(() => (window as unknown as { __lt: { n: number; ms: number } }).__lt);
    run.longTasks = lt.n; run.longTaskMs = Math.round(lt.ms);
    all.push(run);
    await ctx.close();
  }
} finally { await browser.close(); srv.kill(); }

const med = (xs: number[]) => { const s = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const stat: Record<string, { median: number; min: number; max: number }> = {};
for (const k of Object.keys(all[0] ?? {})) { const xs = all.map((r) => r[k]).filter((x) => !Number.isNaN(x)); stat[k] = { median: med(xs), min: Math.min(...xs), max: Math.max(...xs) }; }
const result = { date: new Date().toISOString(), profile: { rttMs: 150, kbps: 1600, cpuThrottle: cpu, runs }, upfront: bytes, stat, runs: all };
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(result, null, 1));
console.log(`up front: ${bytes.rawKB} KB raw / ${bytes.gzKB} KB gz (${bytes.scripts} scripts)`);
for (const [k, v] of Object.entries(stat)) console.log(`${k.padEnd(18)} median ${v.median}  (${v.min}-${v.max})`);
