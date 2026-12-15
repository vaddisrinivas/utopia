// The app-maker benchmark (eval/apps/tier*.json): each prompt through the real maker, guided and freehand, scored (packages/ai/appEval.ts).
//   npm run eval:apps -- --model gpt-6-luna --tier 1      keys from OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY (the judge is claude-haiku-4-5)
//   flags: --tier <1-6|all>  --mode guided|freehand|both  --attempts 2 (model calls per prompt)  --limit <n> (prompts per tier)  --prompt <id>
//          --judge <model>  --price <in>,<out> ($ per million tokens)  --out eval/results  --dry-run (mocked models, no network: what CI runs)
// It runs test/eval-apps.test.tsx under vitest because the headless render uses the app's own renderer.
import { spawnSync } from "node:child_process";

const a = process.argv.slice(2), get = (k: string) => { const i = a.indexOf(`--${k}`); return i < 0 ? undefined : a[i + 1]; };
const dry = a.includes("--dry-run"), model = get("model") ?? (dry ? "mock" : "");
if (!model) { console.error("usage: npm run eval:apps -- --model <id> [--tier 1-6|all] [--mode guided|freehand|both] [--attempts 2] [--limit n] [--prompt id] [--dry-run]"); process.exit(2); }
const price = get("price")?.split(",").map(Number);
const env = { ...process.env, EVAL_ARGS: JSON.stringify({ model, tier: get("tier") ?? "all", mode: get("mode") ?? "both", attempts: Number(get("attempts") ?? 2), judge: get("judge") ?? "claude-haiku-4-5", out: get("out") ?? "eval/results", limit: get("limit") ? Number(get("limit")) : dry ? 1 : undefined, prompt: get("prompt"), price, dry }) };
process.exit(spawnSync("npx", ["vitest", "run", "test/eval-apps.test.tsx", "--reporter=dot"], { stdio: "inherit", env }).status ?? 1);
