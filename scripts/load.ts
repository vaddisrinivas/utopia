// Local load test, no hosting: `npx tsx scripts/load.ts <url> [requests=200] [concurrency=10] [METHOD=GET]`. Prints ok/failed counts, req/s and p50/p95/p99 ms; exits 1 if any request failed.
// Point it at a relay you started yourself (`RELAY_RATE=100000 npx tsx scripts/relay.mts 8787 /tmp/relay-load`, then `.../health`): the per-IP limit (RELAY_RATE, default 600/min) is part of what it measures otherwise.
import { fileURLToPath } from "node:url";

/** Nearest-rank percentile of an unsorted list (0 for an empty one). */
export const percentile = (xs: number[], p: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };

/** Run `n` calls of `one` (resolves ok or not) with at most `c` in flight; each call is timed. */
export async function load(one: () => Promise<boolean>, n: number, c: number) {
  const ms: number[] = []; let ok = 0, failed = 0, next = 0;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: Math.min(c, n) }, async () => {
    while (next++ < n) { const t = performance.now(); let good = false; try { good = await one(); } catch { /* counted as failed */ } ms.push(performance.now() - t); good ? ok++ : failed++; }
  }));
  const secs = (performance.now() - t0) / 1000;
  return { ok, failed, rps: Math.round(n / (secs || 1)), p50: Math.round(percentile(ms, 50)), p95: Math.round(percentile(ms, 95)), p99: Math.round(percentile(ms, 99)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [url, n = "200", c = "10", method = "GET"] = process.argv.slice(2);
  if (!url) { console.error("usage: npx tsx scripts/load.ts <url> [requests] [concurrency] [method]"); process.exit(2); }
  const r = await load(async () => (await fetch(url, { method, signal: AbortSignal.timeout(15_000) })).ok, Number(n), Number(c));
  console.log(JSON.stringify(r));
  process.exit(r.failed ? 1 : 0);
}
