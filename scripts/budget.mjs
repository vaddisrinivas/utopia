// Size and start-up budgets (CI, after the web build): node scripts/budget.mjs [dist=dist] [toolpack=public/toolpack]  ·  --update rewrites scripts/budget.json
// Fails when a measure grows more than `growth` % over its committed baseline (sizes) or `slowdown` times (the timing, which varies with the machine).
// Measures: the scripts loaded at start-up, gzipped; the web app's JavaScript, gzipped (total, and its biggest file = the start-up bundle); the biggest tool family, gzipped; and the time to
// hash and compile that family, which is what a first tool run waits for (packages/runtime/toolload.ts).
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { Script } from "node:vm";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--")), update = process.argv.includes("--update");
const [dist = "dist", pack = "public/toolpack"] = args, baseFile = join(fileURLToPath(new URL(".", import.meta.url)), "budget.json");
const js = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => join(dir, f)) : []);
const gz = (f) => gzipSync(readFileSync(f)).length;
const web = js(join(dist, "_expo/static/js/web")).map((f) => [f, gz(f)]), fam = js(pack).map((f) => [f, gz(f)]);
if (!web.length || !fam.length) throw new Error(`budget: no web build in ${dist} or no tool pack in ${pack}`);
const biggest = (l) => l.reduce((a, b) => (b[1] > a[1] ? b : a));
const src = readFileSync(biggest(fam)[0], "utf8");
const t0 = performance.now(); createHash("sha256").update(src).digest("hex"); new Script(src); const ms = Math.round(performance.now() - t0);
const startup = [...readFileSync(join(dist, "index.html"), "utf8").matchAll(/<script src="([^"]+\.js)"[^>]*defer>/g)].reduce((n, m) => n + gz(join(dist, m[1])), 0); // the scripts the page loads before it can draw (the shared chunk is loaded on first use: scripts/async-require.js)
const now = { startupGzipKB: Math.round(startup / 1024), webGzipKB: Math.round(web.reduce((s, x) => s + x[1], 0) / 1024), webEntryGzipKB: Math.round(biggest(web)[1] / 1024), toolFamilyGzipKB: Math.round(biggest(fam)[1] / 1024), toolFamilyLoadMs: ms };
if (update) { writeFileSync(baseFile, JSON.stringify({ growth: 10, slowdown: 5, ...now }, null, 2) + "\n"); console.log("budget: baseline written", now); process.exit(0); }
const base = JSON.parse(readFileSync(baseFile, "utf8")); let bad = 0;
for (const [k, v] of Object.entries(now)) {
  const limit = k.endsWith("Ms") ? Math.max(base[k] * base.slowdown, 250) : Math.ceil(base[k] * (1 + base.growth / 100)), over = v > limit;
  console.log(`${over ? "FAIL" : "ok  "} ${k}: ${v} (baseline ${base[k]}, limit ${limit})`); bad += +over;
}
if (bad) { console.error("::error::over budget: shrink it, or raise the baseline on purpose (node scripts/budget.mjs --update) and say why in the commit"); process.exit(1); }
