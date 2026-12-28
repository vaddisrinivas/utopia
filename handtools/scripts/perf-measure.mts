// Load-speed matrix on the production web build (docs/decisions/0063-fast-start.md). Serves dist/ with scripts/serve.mjs (gzip/brotli like a CDN), then loads it in headless Chromium
// with CDP network throttling: cold (empty profile), warm (second visit, service worker installed) and offline (after the first visit), at each network speed.
//   npx tsx scripts/perf-measure.mts [--out review/perf/after.md] [--only none,fast4g] [--dist dist] [--port 8196]
// Times are ms from navigation start: paint = first contentful paint; home = Home's "Edit Home" button is on screen; app = Habits' own screen (after "Allow & open" on a cold run) is on screen, from the click.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { chromium, type BrowserContext, type Page } from "@playwright/test";

const arg = (k: string, d = "") => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const dist = arg("dist", "dist"), port = arg("port", "8196"), out = arg("out", "review/perf/after.md"), only = arg("only", "none,fast4g,slow3g").split(",");
const NET = { none: { rtt: 0, kbps: 0 }, fast4g: { rtt: 40, kbps: 12_000 }, slow3g: { rtt: 400, kbps: 400 } } as const;
type Row = { net: string; mode: string; paint?: number; home?: number; app?: number; requests: number; kb: number; ok: boolean; note?: string };

const base = `http://localhost:${port}`;
const serve = async (rtt: number, kbps: number) => { // a slow link is the server's doing, so the service worker's own requests are slow too
  const srv = spawn(process.execPath, ["scripts/serve.mjs", dist, port], { stdio: "ignore", env: { ...process.env, SERVE_RTT: String(rtt), SERVE_KBPS: String(kbps) } });
  await new Promise((r) => setTimeout(r, 800));
  return srv;
};
const stats = async (reset = false) => (await (await fetch(`${base}/__stats${reset ? "?reset" : ""}`)).json()) as { reqs: number; sent: number };
const STORAGE = `try{localStorage.setItem("utopia:intro","1");localStorage.setItem("utopia:keepNoteSeen","1");}catch{}`;
const WATCH = `(()=>{const t={};try{new PerformanceObserver((l)=>{for(const e of l.getEntries())if(e.name==="first-contentful-paint")t.paint=e.startTime;}).observe({type:"paint",buffered:true});}catch{}window.__t=t;const seen=()=>{const b=document.body?.innerText??"";if(!t.home&&b.includes("Edit Home"))t.home=performance.now();if(window.__click!=null&&!t.app&&location.pathname.includes("/app/habits")&&b.includes("tick a habit"))t.app=performance.now()-window.__click;};new MutationObserver(seen).observe(document,{childList:true,subtree:true,characterData:true});})();`;

async function load(ctx: BrowserContext, net: keyof typeof NET, mode: string): Promise<Row> {
  const page = await ctx.newPage(), row: Row = { net, mode, requests: 0, kb: 0, ok: false };
  await stats(true);
  try {
    await page.goto(base, { waitUntil: "commit", timeout: 300_000 });
    await page.waitForFunction(() => (window as unknown as { __t: { home?: number } }).__t?.home, null, { timeout: 300_000, polling: 50 });
    Object.assign(row, await page.evaluate(() => ({ home: (window as unknown as { __t: { home: number } }).__t.home, paint: (window as unknown as { __t: { paint?: number } }).__t.paint ?? performance.getEntriesByType("paint").find((e) => e.name === "first-contentful-paint")?.startTime })));
    await page.evaluate(() => { (window as unknown as { __click: number }).__click = performance.now(); });
    await page.getByLabel("Habits", { exact: true }).first().click();
    const allow = page.getByRole("button", { name: "Allow & open" });
    await Promise.race([page.waitForFunction(() => (window as unknown as { __t: { app?: number } }).__t.app, null, { timeout: 300_000, polling: 50 }), allow.waitFor({ timeout: 300_000 }).then(() => allow.click())]);
    await page.waitForFunction(() => (window as unknown as { __t: { app?: number } }).__t.app, null, { timeout: 300_000, polling: 50 });
    row.app = await page.evaluate(() => (window as unknown as { __t: { app: number } }).__t.app);
    row.ok = true;
  } catch (e) { row.note = (e as Error).message.split("\n")[0].slice(0, 80); }
  const st = await stats(); // everything the server sent for this visit, the service worker's downloads included
  row.requests = st.reqs; row.kb = Math.round(st.sent / 1024);
  await page.close();
  return row;
}

const rows: Row[] = [];
const browser = await chromium.launch();
for (const net of only as (keyof typeof NET)[]) {
  let srv = await serve(NET[net].rtt, NET[net].kbps);
  try {
    const cold = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "allow" });
    await cold.addInitScript(`${STORAGE}${WATCH}`);
    rows.push(await load(cold, net, "cold"));
    await cold.close();
    // the second visit and the offline one: the first visit (and the service worker's install) happened on a fast link, as it would have on the day it was made
    srv.kill(); srv = await serve(0, 0);
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "allow" });
    await ctx.addInitScript(`${STORAGE}${WATCH}`);
    const first = await ctx.newPage(); await first.goto(base, { waitUntil: "load" });
    await first.getByLabel("Habits", { exact: true }).first().click();
    const allow = first.getByRole("button", { name: "Allow & open" }); await allow.waitFor({ timeout: 60_000 }); await allow.click();
    for (let i = 0; i < 90; i++) { const n = await first.evaluate(async () => { let t = 0; for (const k of await caches.keys()) t += (await (await caches.open(k)).keys()).length; return t; }).catch(() => 0); if (n >= 90) break; await first.waitForTimeout(1000); }
    await first.close();
    srv.kill(); srv = await serve(NET[net].rtt, NET[net].kbps);
    rows.push(await load(ctx, net, "warm"));
    await ctx.setOffline(true);
    rows.push(await load(ctx, net, "offline"));
    await ctx.close();
  } finally { srv.kill(); }
}
await browser.close();

const files = (d: string) => readdirSync(d).filter((f) => f.endsWith(".js")).map((f) => readFileSync(`${d}/${f}`));
const js = files(`${dist}/_expo/static/js/web`), idx = readFileSync(`${dist}/index.html`, "utf8");
const start = [...idx.matchAll(/<script[^>]*\ssrc="\/_expo\/static\/js\/web\/([^"]+)"/g)].map((m) => readFileSync(`${dist}/_expo/static/js/web/${m[1]}`));
const sz = (bs: Buffer[]) => [bs.reduce((a, b) => a + b.length, 0), bs.reduce((a, b) => a + gzipSync(b, { level: 9 }).length, 0), bs.reduce((a, b) => a + brotliCompressSync(b).length, 0)].map((n) => Math.round(n / 1024));
const [s, a] = [sz(start), sz(js)];
const fmt = (n?: number) => (n == null ? "-" : `${Math.round(n)}`);
const md = [`# Load speed (${new Date().toISOString().slice(0, 10)})`, "", `Production web build, headless Chromium, a throttled server (Fast 4G = 12 Mbps / 40 ms RTT; Slow 3G = 400 kbps / 400 ms RTT; both done by the server, so a service worker's own requests are slow too), no CPU throttle. Times in ms.`, "",
  `JS loaded at start (raw / gzip / brotli KB): ${s.join(" / ")}. All JS in the build: ${a.join(" / ")}. ${start.length} startup scripts, ${js.length} JS files.`, "",
  "| network | visit | first paint | Home interactive | first app screen | requests | KB sent by the server | ok |", "|---|---|---:|---:|---:|---:|---:|---|",
  ...rows.map((r) => `| ${r.net} | ${r.mode} | ${fmt(r.paint)} | ${fmt(r.home)} | ${fmt(r.app)} | ${r.requests} | ${r.kb} | ${r.ok ? "yes" : `NO ${r.note ?? ""}`} |`), ""].join("\n");
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, md); console.log(md);
