// Multi-turn fix eval: `npm run eval:multiturn -- --model claude-haiku-5-5 [--only id,id] [--cap 8] [--rows rows.json] [--price 5,30] [--out <abs dir>] [--start-log <agentic log>]`
// Start apps live in <out>/start/<id>.utopia.json. With --start-log (the log of `eval:agentic --tier 7 --keep`) they are copied from the kept sandboxes first.
// Keys: run through the agent-env wrapper (ANTHROPIC_API_KEY); never printed. Results: <out>/rows.json.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const a = process.argv.slice(2), get = (k: string) => { const i = a.indexOf(`--${k}`); return i < 0 ? undefined : a[i + 1]; };
const model = get("model") ?? "claude-haiku-5-5", out = resolve(get("out") ?? "eval/results/multiturn-haiku-5-5");
const log = get("start-log");
if (log) {
  mkdirSync(`${out}/start`, { recursive: true });
  const lines = readFileSync(log, "utf8").split("\n");
  lines.forEach((l, i) => { const id = /^[✓✗] (\S+) score/.exec(l)?.[1], dir = /^\s+kept (\S+)/.exec(lines[i + 1] ?? "")?.[1]; if (id && dir && existsSync(`${dir}/app.utopia.json`)) copyFileSync(`${dir}/app.utopia.json`, `${out}/start/${id}.utopia.json`); });
}
const price = (get("price") ?? "5,30").split(",").map(Number);
const env = { ...process.env, MT_ARGS: JSON.stringify({ model, out, only: get("only")?.split(","), rows: get("rows"), cap: Number(get("cap") ?? 8), price }) };
process.exit(spawnSync("npx", ["vitest", "run", "test/eval-multiturn.test.tsx", "--reporter=dot"], { stdio: "inherit", env }).status ?? 1);
