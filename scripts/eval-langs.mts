// Creation quality per UI language: the same 3 prompts said in each of the 15 languages, built by the real maker (packages/ai/ai.ts), scored (appEval.ts), tabulated, gaps listed.
//   npx tsx scripts/eval-langs.mts --dry-run                       mocked models, no network (CI covers it in test/eval-langs.test.ts)
//   npx tsx scripts/eval-langs.mts --model gpt-6-luna --provider azure [--lang te,ta] [--mode guided|freehand|both] [--attempts 2] [--judge <model|self>] [--price in,out] [--out eval/results/langs]
// Keys as in eval/README.md. Writes <out>/<model>/langs.{md,json}. It runs test/eval-langs.test.ts under vitest because the maker imports the renderer.
import { spawnSync } from "node:child_process";

const a = process.argv.slice(2), get = (k: string) => { const i = a.indexOf(`--${k}`); return i < 0 ? undefined : a[i + 1]; };
const dry = a.includes("--dry-run"), model = get("model") ?? (dry ? "mock" : ""), provider = get("provider") ?? "auto";
if (!model) { console.error("usage: eval-langs.mts --model <id> [--provider azure] [--lang te,ta] [--mode both] [--attempts 2] [--dry-run]"); process.exit(2); }
const args = { model, provider, lang: get("lang")?.split(","), mode: get("mode") ?? "both", attempts: Number(get("attempts") ?? 2), judge: get("judge"), price: get("price")?.split(",").map(Number), out: get("out") ?? "eval/results/langs", dry };
process.exit(spawnSync("npx", ["vitest", "run", "test/eval-langs.test.ts", "--reporter=dot"], { stdio: "inherit", env: { ...process.env, EVAL_LANGS_ARGS: JSON.stringify(args) } }).status ?? 1);
