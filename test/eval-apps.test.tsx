// @vitest-environment jsdom
// The app-maker benchmark's Node side (packages/ai/appEval.ts has the logic). With no EVAL_ARGS it is the dry run CI does: one prompt per tier, both modes,
// mocked models, no network. `npm run eval:apps -- --model <id> --tier <n>` (scripts/eval-apps.mts) sets EVAL_ARGS and runs it for real.
import { loadTypes } from "../packages/runtime/typefns";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { v2to1 } from "../packages/spec/src/v1to2";
import { appToIntent, nearest } from "../packages/ai/intentbase";
import { compile } from "../scripts/lib/catalog";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { client, deviceAI, type AI } from "../packages/ai/ai";
import { azureAI, azureFromEnv, type Provider } from "../eval/provider";
import { JUDGE_SCHEMA, PROMPTS, TIERS, leaderboard, markdown, mock, runOne, structural, type Meter, type Mode, type Run, type Scorecard } from "../packages/ai/appEval";
import { surfaces, type UtopiaPackage } from "../packages/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";
import { fakeDevice } from "./fakeDevice";
import { dom } from "./support/evalDom";

afterEach(cleanup);
type Args = { provider?: Provider; model: string; tier: string; mode: string; attempts: number; judge: string; out: string; limit?: number; prompt?: string; price?: [number, number]; dry: boolean };
const args: Args = process.env.EVAL_ARGS ? JSON.parse(process.env.EVAL_ARGS) : { model: "mock", tier: "all", mode: "both", attempts: 3, judge: "claude-haiku-4-5", out: "", limit: 1, dry: true };
if (process.env.EVAL_OUT) args.out = process.env.EVAL_OUT; // a durable path (e.g. the main checkout): a lane worktree is removed at merge

/** Dollars per million tokens [in, out]. Unknown models use a high placeholder and say so in the scorecard. */
const PRICES: Record<string, [number, number]> = { "claude-haiku-4-5": [1, 5], "claude-sonnet-5-5": [2, 10], "gpt-5.5": [5, 30] };
const keyFor = (model: string) => { const k = /^claude/.test(model) ? "ANTHROPIC_API_KEY" : /^gemini/.test(model) ? "GEMINI_API_KEY" : "OPENAI_API_KEY"; return process.env[k] ?? ""; };
/** Error text without anything that looks like a key. */
const scrub = (t: string) => t.replace(/(sk-|AIza)[\w*-]{4,}/g, "[key]");

// Tokens: counted from each response's usage, on the generator's meter or the judge's.
const gen: Meter = { inTok: 0, outTok: 0 }, jdg: Meter = { inTok: 0, outTok: 0 };
let into = gen;
const realFetch = globalThis.fetch;
if (!args.dry) globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const res = await realFetch(url, init), u = (await res.clone().json().catch(() => ({})))?.usage ?? {};
  into.inTok += (u.prompt_tokens ?? u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  into.outTok += u.completion_tokens ?? u.output_tokens ?? 0;
  return res;
}) as typeof fetch;
const metered = (ai: AI, m: Meter): AI => ({ ...ai, reply: async (...a) => { into = m; try { return await ai.reply(...a); } finally { into = gen; } } });

/** GEN3 config B: the nearest catalog app (apps/*.utopia.json) by words, as the starting intent. */
const gen3Base = (request: string) => { const cat = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => v2to1(JSON.parse(readFileSync(`apps/${f}`, "utf8"))) as never); const app = nearest(request, cat); return (app && appToIntent(app)) || undefined; };
const slug = args.model.replace(/[^\w.-]+/g, "_");
const pick = PROMPTS.filter((p) => (args.tier === "all" || String(p.tier) === args.tier) && (!args.prompt || p.id === args.prompt));
const chosen = args.limit ? TIERS.flatMap((t) => pick.filter((p) => p.tier === t.tier).slice(0, args.limit)) : pick;
const modes = (args.mode === "both" ? ["guided", "freehand"] : [args.mode]) as Mode[];

describe(args.dry ? "app-maker eval (dry run, mocked models)" : `app-maker eval: ${args.model}`, () => {
  it("builds, scores and ranks", async () => {
    await loadTypes(); // the shell does this when an app opens; without it money/date apps fail to open ("is still loading: call loadTypes()")
    let ai: AI, judge: AI | undefined;
    if (args.dry) {
      const m = mock({ app: JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8")), spec: {} });
      ai = m.gen;
      judge = m.judge;
    } else {
      const az = args.provider === "azure" ? azureFromEnv(process.env) : null;
      if (args.provider === "azure" && !az) throw new Error("--provider azure needs EVAL_AZURE_BASE and EVAL_AZURE_API_KEY");
      const make = (m: string) => (az ? azureAI(az, m) : client(keyFor(m), m)); // Azure: the model id is the deployment name
      const g = args.model === "builtin" ? deviceAI() : make(args.model), j = make(args.judge);
      if (!g) throw new Error(`No API key for ${args.model}`);
      if (!j) throw new Error(`No API key for the judge ${args.judge} (set --judge to a model you have a key for)`); // was a null crash on the first judged prompt
      ai = g;
      judge = metered(j, jdg);
      ai = metered(ai, gen);
    }
    const dir = args.out && !args.dry ? `${args.out}/${slug}/apps` : "", runs: Run[] = [];
    if (dir) mkdirSync(dir, { recursive: true });
    const price = args.price ?? PRICES[args.model] ?? [5, 30], jr = { calls: 0 };
    for (const p of chosen) for (const mode of modes) {
      const r = await runOne(ai, p, mode, { attempts: args.attempts, judge, host: fakeDevice([], [], {}, []), base: process.env.GEN3_B ? gen3Base : undefined, meter: gen, price, dom,
        keep: (pkg) => { if (!dir) return undefined; const f = `${dir}/${p.id}-${mode}.utopia.json`; writeFileSync(f, JSON.stringify(pkg, null, 1)); return f; } });
      if (r.error) r.error = scrub(r.error);
      if (r.error && /credit|quota|billing|incorrect api key|invalid api key|unauthor|deploymentnotfound|access denied/i.test(r.error)) throw new Error(`Stopped: the provider refused every request (${r.error.split(" | ").pop()!.slice(0, 120)})`); // not a score: no scorecard is written
      runs.push(r);
      jr.calls += r.verdicts.some((v) => v.by === "judge") ? 1 : 0;
      console.error(`${r.pass ? "✓" : "✗"} ${p.id} ${mode} calls ${r.calls} cov ${Math.round(r.coverage * 100)}% ${Math.round(r.ms / 1000)}s $${r.usd}${r.error ? ` — ${r.error.slice(0, 100)}` : ""}`);
    }
    const card: Scorecard = { model: args.dry ? "mock" : args.model, date: new Date().toISOString().slice(0, 10), attempts: args.attempts, judge: args.dry ? "mock" : args.judge, judgeCalls: jr.calls,
      priceNote: PRICES[args.model] || args.dry ? `price $${price[0]}/$${price[1]} per million tokens in/out` : `price unknown for ${args.model}: assumed $${price[0]}/$${price[1]} per million tokens in/out; judge tokens ${jdg.inTok}/${jdg.outTok} not included`, runs };
    if (args.out && !args.dry) {
      writeFileSync(`${args.out}/${slug}/scorecard.json`, JSON.stringify(card, null, 1));
      writeFileSync(`${args.out}/${slug}/scorecard.md`, markdown(card));
      const all = readdirSync(args.out, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => { try { return [JSON.parse(readFileSync(`${args.out}/${d.name}/scorecard.json`, "utf8")) as Scorecard]; } catch { return []; } });
      writeFileSync(`${args.out}/LEADERBOARD.md`, `# App maker leaderboard\n\n| model | guided | freehand | best of both | most complex app passed |\n|---|---|---|---|---|\n${all.map((c) => { const l = leaderboard(c.runs); return `| ${c.model} (${c.date}) | tier ${l.guided.tier} | tier ${l.freehand.tier} | tier ${l.best.tier} | ${l.best.app ?? "none"} |`; }).join("\n")}\n\nA tier passes when two thirds of its prompts pass. See each model's scorecard.md for the runs.\n`);
    }
    expect(runs.length).toBe(chosen.length * modes.length);
    expect(markdown(card)).toContain("Highest tier passed");
    if (args.dry) {
      expect(globalThis.fetch).toBe(realFetch);
      expect(runs.every((r) => r.ok && r.stat?.valid && r.stat.runs === "pass")).toBe(true);
      expect(runs.filter((r) => r.mode === "freehand").every((r) => r.calls <= 3)).toBe(true);
      expect(leaderboard(runs).best.tier).toBeGreaterThanOrEqual(0);
      expect(JUDGE_SCHEMA.required).toEqual(["results"]);
    }
  }, 3_600_000);
});

describe("checklist, checked by structure", () => {
  const jobs = compile(JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8")));
  const is = (kind: string, arg?: string | number) => structural(jobs, { id: "x", what: "", kind, arg });
  it("finds relations, states, rules and money in a real app, and not a session", () => {
    expect([is("lists", 2), is("relation"), is("relation_rule", "block"), is("state"), is("state_need"), is("rule"), is("id_field"), is("screens", 3)]).toEqual(Array(8).fill(true));
    expect([is("session"), is("lists", 9), is("perm", "camera"), is("schedule")]).toEqual(Array(4).fill(false));
    expect(is("judge")).toBeUndefined();
  });
  it("holds a model to its attempts: a model that never makes a valid app is asked twice, not five times", async () => {
    let asked = 0;
    const ai: AI = { name: "bad", reply: async () => (asked++, "not json") };
    const r = await runOne(ai, PROMPTS[0], "freehand", { attempts: 2 });
    expect([asked, r.calls, r.ok, r.pass]).toEqual([2, 2, false, false]);
    expect(r.error).toBeTruthy();
  });
});
