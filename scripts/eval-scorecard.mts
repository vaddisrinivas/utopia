// Prints the success / latency / cost table of a finished eval run: npx tsx scripts/eval-scorecard.mts <model> [--out eval/results]  (reads <out>/<model>/scorecard.json; model other characters become "_").
import { readFileSync } from "node:fs";
import { summarize, summaryMarkdown, type Scorecard } from "../packages/ai/appEval";

const a = process.argv.slice(2), oi = a.indexOf("--out"), out = oi < 0 ? "eval/results" : a[oi + 1], model = a.find((x, i) => !x.startsWith("--") && a[i - 1] !== "--out");
if (!model) { console.error("usage: eval-scorecard.mts <model> [--out eval/results]"); process.exit(2); }
const card: Scorecard = JSON.parse(readFileSync(`${out}/${model.replace(/[^\w.-]+/g, "_")}/scorecard.json`, "utf8"));
console.log(`# ${card.model} (${card.date}, judge ${card.judge})\n\n${card.priceNote}\n\n${summaryMarkdown(summarize(card.runs))}`);
