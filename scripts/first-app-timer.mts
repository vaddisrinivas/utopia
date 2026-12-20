/** First useful app under 60 s: marks (ms since install) in, per-step durations and pass/fail out. */
export type Mark = "installed" | "askOrCreate" | "firstRow";
export type Marks = Record<Mark, number>;
export type Timing = { steps: { step: string; ms: number }[]; totalMs: number; budgetMs: number; ok: boolean; slowest: string };

export const BUDGET_MS = 60_000;
const ORDER: [Mark, string][] = [["installed", "install to first screen"], ["askOrCreate", "first screen to Ask/Create"], ["firstRow", "Ask/Create to first saved row"]];

/** Marks must be non-decreasing; throws on a missing or backwards mark so a broken run never reads as a pass. */
export function measure(marks: Marks, budgetMs = BUDGET_MS): Timing {
  let prev = 0;
  const steps = ORDER.map(([k, step]) => {
    const t = marks[k];
    if (!Number.isFinite(t) || t < prev) throw new Error(`mark "${k}" is missing or earlier than the one before it`);
    const ms = t - prev;
    prev = t;
    return { step, ms };
  });
  const slowest = steps.reduce((a, b) => (b.ms > a.ms ? b : a)).step;
  return { steps, totalMs: prev, budgetMs, ok: prev <= budgetMs, slowest };
}

// CLI: npx tsx scripts/first-app-timer.mts '{"installed":4000,"askOrCreate":9000,"firstRow":30000}'
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2]) {
  const t = measure(JSON.parse(process.argv[2]));
  for (const s of t.steps) console.log(`${(s.ms / 1000).toFixed(1)}s  ${s.step}`);
  console.log(`${t.ok ? "PASS" : "FAIL"} ${(t.totalMs / 1000).toFixed(1)}s of ${t.budgetMs / 1000}s; slowest: ${t.slowest}`);
  process.exit(t.ok ? 0 : 1);
}
