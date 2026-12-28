// Usage: tsx scripts/metrics-report.mts export1.json [export2.json ...]  -> retention table (TOON-ish lines), files only, no network.
import { readFileSync } from "node:fs";
import { retention } from "@utopia/device/metrics";
import { MetricsExport } from "@utopia/device/metrics/schema";

const files = process.argv.slice(2);
if (!files.length) { console.error("usage: metrics-report.mts <export.json>..."); process.exit(2); }
let d1 = 0, d7 = 0;
console.log("file,activeDays,span,d1,d7");
for (const f of files) {
  const r = retention(MetricsExport.parse(JSON.parse(readFileSync(f, "utf8"))));
  d1 += +r.d1; d7 += +r.d7;
  console.log([f, r.activeDays, r.span, r.d1, r.d7].join(","));
}
console.log(`total,${files.length},,${d1}/${files.length},${d7}/${files.length}`);
