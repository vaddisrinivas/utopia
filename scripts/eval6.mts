// EVAL6 (eval gaps). No model call is made here.
//   npx tsx scripts/eval6.mts plan                       prints the paid commands the owner runs (heldout noise band, attempts-3 rerun, MT1 8+3, EV9) with the price estimates
//   npx tsx scripts/eval6.mts band <scorecard.json> ...  noise band over 2+ finished runs of the same set (passes per mode, spread, prompts that flipped)
import { readFileSync } from "node:fs";
import { noiseBand } from "../eval/noise";

const [cmd, ...files] = process.argv.slice(2);
if (cmd === "band" && files.length >= 2) {
  for (const b of noiseBand(files.map((f) => JSON.parse(readFileSync(f, "utf8"))))) console.log(`${b.mode}: passes ${b.passes.join(" / ")} (spread ${b.spread}, ${b.runs} runs); flipped: ${b.flaky.join(", ") || "none"}`);
} else if (cmd === "plan") {
  const M = "claude-haiku-5-5", wrap = "/Users/srinivasvaddi/.codex/skills/agent-env/scripts/run-with-agent-env.sh";
  console.log([
    `# EVAL6, owner runs these (about $37 in all, Haiku 5.5 at $5/$30; the harness itself is unchanged)`,
    `# 1. heldout noise band: t8 (heldout12) three identical runs (about $1), then: npx tsx scripts/eval6.mts band eval/results/ev6-heldout-N/claude-haiku-5-5/scorecard.json (three files)`,
    ...[1, 2, 3].map((i) => `${wrap} npm run eval:apps -- --model ${M} --tier 8 --mode intent --out $PWD/eval/results/ev6-heldout-${i} 2>/dev/null`),
    `# 2. attempts-3 rerun on t7 (about $22)`,
    `${wrap} npm run eval:apps -- --model ${M} --judge ${M} --tier 7 --mode both --attempts 3 --price 5,30 --out $PWD/eval/results/ev6-attempts3 2>/dev/null`,
    `# 3. MT1 multi-turn, 8 apps then 3 more`,
    `${wrap} npm run eval:multiturn -- --model ${M} --cap 8 --price 5,30 --out $PWD/eval/results/ev6-mt1 2>/dev/null`,
    `# 4. EV9 (about $15): the reference-mode set with the compact spec`,
    `${wrap} npm run eval:apps -- --model ${M} --mode reference --price 5,30 --out $PWD/eval/results/ev6-ev9 2>/dev/null`,
    `# dry run of the same harness, no network: npm run eval:apps -- --dry-run`,
  ].join("\n"));
} else { console.error("usage: eval6.mts plan | band <scorecard.json> <scorecard.json> ..."); process.exit(2); }
