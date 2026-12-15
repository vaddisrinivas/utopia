// How well each model builds apps, both ways (full format, guided spec), with each provider's own key.
// tsx scripts/ai-eval.mts [provider:model…]  (provider: claude, openai, gemini, openrouter; keys from ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY)
//   → review/ai-eval/<model>/<mode>-<n>.json + review/ai-eval/results.json + a table. N=<ideas> runs fewer ideas.
// Per run: valid?, model calls, lint warnings, quality score (score.mts), seconds, dollars (from token counts and PRICE, or OpenRouter's usage.cost).
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync, writeFileSync } from "node:fs";
import { client, generate, guided, type AI } from "../packages/ai/ai";
import { lint, type UtopiaPackage } from "../packages/runtime/package";
import { score } from "./score.mts";

const MODELS = process.argv.slice(2).length ? process.argv.slice(2) : [
  "claude:claude-sonnet-5-5", "claude:claude-haiku-5-5", "openai:gpt-5.5", "openai:gpt-5.4-mini",
  "gemini:gemini-3.8-flash", "gemini:gemini-3.1-flash-lite", "gemini:gemma-4-26b-a4b-it",
];
/** $ per million tokens [in, out], December 2026. Cached reads cost a tenth of input; 1-hour cache writes twice. */
const PRICE: Record<string, [number, number]> = {
  "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5], "gpt-5.5": [5, 30], "gpt-5.4-mini": [0.75, 4.5],
  "gemini-3.8-flash": [0.83, 4.12], "gemini-3.1-flash-lite": [0.25, 1.5], "gemma-4-26b-a4b-it": [0.045, 0.16],
};
const ai = (spec: string): AI => {
  const [provider, model] = spec.split(/:(.*)/s);
  const env = (k: string) => process.env[k] || (() => { throw new Error(`Set ${k}`); })();
  return provider === "claude" ? client(env("ANTHROPIC_API_KEY"), model)! : provider === "openai" ? client(env("OPENAI_API_KEY"), model)!
    : provider === "gemini" ? client(env("GEMINI_API_KEY"), model)! : client(env("OPENROUTER_API_KEY"), model, "https://openrouter.ai/api/v1")!;
};
const ALL = [
  "track my houseplants and when I last watered each",
  "a reading list with books I want to read and ones I finished, with ratings",
  "log my runs: distance, time and how it felt",
  "split shared house chores between roommates and tick them off",
  "remember birthdays of friends and family",
];
const IDEAS = ALL.slice(0, Number(process.env.N ?? ALL.length));
const OUT = "review/ai-eval";

// Count rounds and dollars by watching each run's requests (runs overlap, so each has its own tally).
const tally = new AsyncLocalStorage<{ cost: number; calls: number; model: string }>();
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const t = tally.getStore()!;
  t.calls++;
  const res = await realFetch(url, init);
  const json = await res.clone().json().catch(() => ({}));
  const u = json?.usage ?? {}, [pin, pout] = PRICE[t.model] ?? [0, 0];
  t.cost += u.cost ?? ((u.prompt_tokens ?? u.input_tokens ?? 0) * pin + (u.cache_read_input_tokens ?? 0) * pin * 0.1 + (u.cache_creation_input_tokens ?? 0) * pin * 2
    + (u.completion_tokens ?? u.output_tokens ?? 0) * pout) / 1e6;
  return res;
}) as typeof fetch;

type Row = { model: string; mode: "full" | "guided"; idea: number; ok: boolean; calls: number; warnings: number; score: number; secs: number; usd: number; error?: string };
const rows: Row[] = [];
const run = (model: string, mode: Row["mode"], idea: number) => tally.run({ cost: 0, calls: 0, model: model.split(":")[1] }, () => once(model, mode, idea));
const once = async (model: string, mode: Row["mode"], idea: number) => {
  const t = Date.now();
  let pkg: UtopiaPackage | undefined, error: string | undefined;
  const said: string[] = [];
  try {
    pkg = mode === "full" ? await generate(ai(model), IDEAS[idea], undefined, (s) => said.push(s)) : await guided(ai(model), IDEAS[idea]);
  } catch (e) {
    error = (e as Error).message.split("\n").slice(0, 2).join(" | ");
  }
  if (pkg && said.includes("Sketching…")) error = "full format failed 3 times; the guided fallback built it";
  const { calls, cost } = tally.getStore()!;
  const row: Row = { model, mode, idea, ok: !!pkg && !error, calls, warnings: pkg ? lint(pkg).length : 0, score: pkg ? score(pkg).score : 0, secs: Math.round((Date.now() - t) / 1000), usd: +cost.toFixed(4), ...(error ? { error } : {}) };
  rows.push(row);
  mkdirSync(`${OUT}/${model.replace(/[/:]/g, "_")}`, { recursive: true });
  writeFileSync(`${OUT}/${model.replace(/[/:]/g, "_")}/${mode}-${idea}.json`, JSON.stringify(pkg ?? { error }, null, 1));
  console.error(`${row.ok ? "✓" : "✗"} ${model} ${mode} #${idea} ${row.secs}s $${row.usd} calls ${calls} score ${row.score}${error ? ` — ${error.slice(0, 120)}` : ""}`);
};

// Models in parallel, each model's runs one at a time (gentle on rate limits).
await Promise.all(MODELS.map(async (m) => { for (const mode of ["guided", "full"] as const) for (let i = 0; i < IDEAS.length; i++) await run(m, mode, i); }));
writeFileSync(`${OUT}/results.json`, JSON.stringify(rows, null, 1));

const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((a, r) => a + f(r), 0);
console.log("\n| model | mode | valid | avg calls | avg score (valid) | avg secs | total $ |\n|---|---|---|---|---|---|---|");
for (const m of MODELS) for (const mode of ["full", "guided"] as const) {
  const rs = rows.filter((r) => r.model === m && r.mode === mode), ok = rs.filter((r) => r.ok);
  console.log(`| ${m} | ${mode} | ${ok.length}/${rs.length} | ${(sum(rs, (r) => r.calls) / rs.length).toFixed(1)} | ${ok.length ? (sum(ok, (r) => r.score) / ok.length).toFixed(0) : "–"} | ${(sum(rs, (r) => r.secs) / rs.length).toFixed(0)} | ${sum(rs, (r) => r.usd).toFixed(3)} |`);
}
console.log(`\nTotal $${sum(rows, (r) => r.usd).toFixed(2)}`);
