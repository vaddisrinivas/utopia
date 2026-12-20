// The app-maker benchmark (eval/apps/tier*.json): each prompt through the real maker, guided and freehand, scored (packages/ai/appEval.ts).
//   npm run eval:apps -- --model gpt-6-luna --tier 1      keys from OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY (the judge is claude-haiku-4-5)
//   npm run eval:apps -- --provider azure --model gpt-6-luna --tier 1   Azure OpenAI deployment <model>: EVAL_AZURE_BASE, EVAL_AZURE_API_KEY, EVAL_AZURE_API_VERSION (the judge defaults to the same deployment)
//   flags: --tier <1-6|all>  --mode guided|freehand|both|reference (reference: eval/reference/set.json, see eval/README.md)  --attempts 3 (model calls per prompt, default 3; below 2 needs --no-repair)  --limit <n> (prompts per tier)  --prompt <id>
//          reference only: --context compact|skill (default compact)  --no-spec (skip spec-first)  --best-of N (spec candidates in parallel, the best kept; default 3)  --shortlist (the model picks among the 3 best-matching families + none)  --turns 2 (a failed app gets one simulated correction "also needs X, Y" built from the target; reports pass@1 and pass@2)  --keep (save generated apps)  --arms A|B|AB  --concurrency N (parallel runs, default 1)  --base-url <openai-compatible /v1 url, e.g. http://localhost:11434/v1>  --only id,id  --cap <dollars>
//          --judge <model|self>  --provider auto|azure  --price <in>,<out> ($ per million tokens)  --out <abs dir> (default eval/results; EVAL_OUT env; resolved absolute so a worktree removal cannot lose it)  --dry-run (mocked models, no network: what CI runs)
// It runs test/eval-apps.test.tsx under vitest because the headless render uses the app's own renderer.
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { resolveJudge } from "../eval/provider";
import { resolveAttempts } from "../eval/attempts";

const a = process.argv.slice(2), get = (k: string) => { const i = a.indexOf(`--${k}`); return i < 0 ? undefined : a[i + 1]; };
const dry = a.includes("--dry-run"), model = get("model") ?? (dry ? "mock" : "");
if (!model) { console.error("usage: npm run eval:apps -- --model <id> [--tier 1-6|all] [--mode guided|freehand|both] [--attempts 3] [--no-repair] [--limit n] [--prompt id] [--dry-run]"); process.exit(2); }
const provider = get("provider") ?? "auto";
if (provider !== "auto" && provider !== "azure") { console.error(`unknown --provider ${provider} (auto|azure)`); process.exit(2); }
let attempts: number;
try { attempts = resolveAttempts(get("attempts") === undefined ? undefined : Number(get("attempts")), a.includes("--no-repair")); } catch (e) { console.error((e as Error).message); process.exit(2); }
const price = get("price")?.split(",").map(Number);
const env = { ...process.env, EVAL_ARGS: JSON.stringify({ model, tier: get("tier") ?? "all", mode: get("mode") ?? "both", attempts: attempts, judge: resolveJudge(get("judge"), model, provider), provider, out: resolve(get("out") ?? process.env.EVAL_OUT ?? "eval/results"), limit: get("limit") ? Number(get("limit")) : dry ? 1 : undefined, prompt: get("prompt"), price, dry, cap: get("cap") ? Number(get("cap")) : 30, only: get("only")?.split(","), context: get("context") ?? "compact", spec: !a.includes("--no-spec"), bestOf: Number(get("best-of") ?? 3), shortlist: a.includes("--shortlist"), keep: a.includes("--keep"), turns: Number(get("turns") ?? 1), arms: get("arms") ?? "AB", concurrency: Number(get("concurrency") ?? 1), baseUrl: get("base-url") }) };
process.exit(spawnSync("npx", ["vitest", "run", get("mode") === "reference" ? "test/eval-reference.test.tsx" : "test/eval-apps.test.tsx", "--reporter=dot"], { stdio: "inherit", env }).status ?? 1);
