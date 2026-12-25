// Fails when the web build grows past scripts/bundle-budgets.json. Run after `npm run build:web`:   npx tsx scripts/bundle-check.mts [dist]   (--print: just show the numbers)
// startup = the scripts index.html loads before anything runs (gzip, as a browser downloads them); total = every script in the build; largest = the biggest single chunk.
// A budget is the size today plus a little room. To raise one, say why in the commit; to lower it after a win, do it in the same commit so the win stays.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

export type Sizes = { startupKB: number; totalKB: number; largestKB: number };
const gz = (file: string) => gzipSync(readFileSync(file)).length / 1024;
export const startupScripts = (html: string) => [...html.matchAll(/<script(?![^>]*type="text\/lazy")[^>]*\ssrc="\/_expo\/static\/js\/web\/([^"]+)"/g)].map((m) => m[1]); // run at start-up: not type="text/lazy" (the shared chunk, scripts/pwa.mjs), which the first import() loads

export function measure(dir: string): Sizes {
  const js = `${dir}/_expo/static/js/web`, files = readdirSync(js).filter((f) => f.endsWith(".js")), size = new Map(files.map((f) => [f, gz(`${js}/${f}`)]));
  const startup = startupScripts(readFileSync(`${dir}/index.html`, "utf8"));
  if (!startup.length) throw new Error(`${dir}/index.html loads no scripts: is this a web build?`);
  const missing = startup.filter((f) => !size.has(f));
  if (missing.length) throw new Error(`index.html names scripts that are not in the build: ${missing.join(", ")}`);
  const sum = (xs: Iterable<number>) => [...xs].reduce((a, b) => a + b, 0);
  return { startupKB: sum(startup.map((f) => size.get(f)!)), totalKB: sum(size.values()), largestKB: Math.max(...size.values()) };
}

/** What is over budget, as readable lines. */
export const over = (m: Sizes, budget: Sizes) => (Object.keys(budget) as (keyof Sizes)[]).filter((k) => !(m[k] <= budget[k])).map((k) => `${k}: ${m[k].toFixed(0)} KB gzipped, budget ${budget[k]} KB`);

if (process.argv[1]?.endsWith("bundle-check.mts")) {
  // Budgets raised 2026-12-15 (owner): only the start-up download is gated; the rest is lazy and cached on device + Cloudflare.
  const dir = process.argv.find((a, i) => i > 1 && !a.startsWith("--")) ?? "dist", m = measure(dir), budget = JSON.parse(readFileSync("scripts/bundle-budgets.json", "utf8")) as Sizes;
  console.log(Object.entries(m).map(([k, v]) => `${k} ${v.toFixed(0)} KB (budget ${budget[k as keyof Sizes]})`).join(" · "));
  const bad = process.argv.includes("--print") ? [] : over(m, budget);
  bad.forEach((l) => console.error(`::error::bundle over budget: ${l}`));
  process.exit(bad.length ? 1 : 0);
}
