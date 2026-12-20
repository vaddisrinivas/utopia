// Writes eval/reference/set.json (deterministic: seed 28, 60 apps). Run after apps/ changes: npx tsx scripts/eval-reference-set.mts
import { writeFileSync } from "node:fs";
import { buildSet } from "../eval/reference/pick";
const set = buildSet(60, 28);
writeFileSync("eval/reference/set.json", JSON.stringify({ version: 1, seed: 28, items: set }, null, 1) + "\n");
console.log(`${set.length} apps`);
