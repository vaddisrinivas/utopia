// Table for a reference-eval scorecard from rows.json files: `npx tsx scripts/eval-ref-summary.mts <label>=<rows.json> ...`
// Per label and arm: runs, pass %, mean score, calls/run, $, via-spec count, failure classes. Numbers come from the rows, never typed by hand.
import { readFileSync } from "node:fs";
type Row = { arm: string; pass: boolean; score: number; calls: number; usd: number; cause: string; viaSpec?: boolean; fixes?: string[]; ms: number };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const out = ["| run | arm | runs | passed | mean score | calls/run | via spec | autofixed | $ | failure classes |", "|---|---|---|---|---|---|---|---|---|---|"];
for (const arg of process.argv.slice(2)) {
  const [label, file] = arg.split("="), rows = (JSON.parse(readFileSync(file, "utf8")) as { rows: Row[] }).rows;
  for (const arm of ["A", "B", "A+B"]) {
    const r = rows.filter((x) => arm === "A+B" || x.arm === arm);
    if (!r.length) continue;
    const causes: Record<string, number> = {};
    for (const x of r) if (!x.pass) causes[x.cause] = (causes[x.cause] ?? 0) + 1;
    const p = r.filter((x) => x.pass).length;
    out.push(`| ${label} | ${arm} | ${r.length} | ${p} (${Math.round((100 * p) / r.length)}%) | ${Math.round(sum(r.map((x) => x.score)) / r.length)} | ${(sum(r.map((x) => x.calls)) / r.length).toFixed(2)} | ${r.filter((x) => x.viaSpec).length} | ${r.filter((x) => x.fixes?.length).length} | ${sum(r.map((x) => x.usd)).toFixed(2)} | ${Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ") || "-"} |`);
  }
}
console.log(out.join("\n"));
