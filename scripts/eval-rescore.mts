// Re-score kept reference-eval apps with the current scorer: `npx tsx scripts/eval-rescore.mts <apps dir> [arm=A]` -> pass count and mean (similarity only; valid/render/play come from the run's rows).
import { readdirSync, readFileSync } from "node:fs";
import { upgrade } from "../packages/runtime/package";
import { PASS_SCORE, similarity } from "../eval/reference/score";
const [dir, arm = "A"] = process.argv.slice(2), rows = JSON.parse(readFileSync(`${dir}/../rows.json`, "utf8")).rows as { id: string; arm: string; valid: boolean; renders: boolean }[];
let n = 0, pass = 0, sum = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(`-${arm}.json`))) {
  const id = f.replace(`-${arm}.json`, ""), r = rows.find((x) => x.id === id && x.arm === arm);
  const s = r?.valid ? similarity(upgrade(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))), JSON.parse(readFileSync(`${dir}/${f}`, "utf8"))).score : 0;
  n++; sum += s; if (r?.valid && r.renders && s >= PASS_SCORE) pass++; // play status is not kept per row: a pass here ignores it, so it is an upper bound
}
console.log(JSON.stringify({ arm, n, pass, passPct: Math.round((100 * pass) / n), mean: Math.round(sum / n) }));
