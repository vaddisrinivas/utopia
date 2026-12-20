// @vitest-environment jsdom
// EVAL5: first-pass app generation through the Message Batches API. Two phases, driven by scripts/eval-batch.sh (EVAL_BATCH = JSON, absent: skipped):
//   build: for each prompt+mode, run the app's own generate()/guided() against a recording AI that keeps the FIRST model call (system, messages, effort, schema)
//          and writes it as a batch request body (claudeBody, the same one ai.ts sends) to <out>/requests.json.
//   score: replays each stored reply through the same generate()/guided() with attempts 1 and scores it with runOne (check, play, checklist, Haiku judge).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import heldout from "../eval/apps/heldout12.json";
import { PROMPTS, runOne, type Mode, type Prompt, type Run } from "../packages/ai/appEval";
import { claudeBody, client, generate, guided, type AI } from "../packages/ai/ai";
import { loadTypes } from "../packages/runtime/typefns";
import { fakeDevice } from "./fakeDevice";
import { dom } from "./support/evalDom";

type Cfg = { phase: "build" | "score"; out: string; model: string; judge: string; modes: Mode[]; ids?: string[] };
const cfg: Cfg | null = process.env.EVAL_BATCH ? JSON.parse(process.env.EVAL_BATCH) : null;
const all: Prompt[] = [...PROMPTS.filter((p) => p.tier === 7), ...heldout.prompts.map((p) => ({ ...p, tier: 8 }) as Prompt)];
const chosen = all.filter((p) => !cfg?.ids || cfg.ids.includes(p.id));
const cid = (p: Prompt, m: Mode) => `${p.id}__${m}`;
class Stop extends Error {}

/** Group by id (farm/gen = new families, game = games, rest everyday); difficulty by checklist length, set in the scorer. */
export const groupOf = (id: string) => (/^t7-(farm|gen)-/.test(id) ? "new families" : /game|mole/.test(id) ? "games" : "everyday");

describe.skipIf(!cfg)("EVAL5 batch first pass", () => {
  it("build: records the first request per prompt and mode", async () => {
    const reqs: { custom_id: string; params: unknown; sha: string }[] = [];
    const sha = execSync("git rev-parse --short HEAD").toString().trim();
    for (const p of chosen) for (const mode of cfg!.modes) {
      let got: Parameters<AI["reply"]> | undefined;
      const rec: AI = { name: "rec", reply: async (...a) => { got ??= a; throw new Stop("recorded"); } };
      await (mode === "guided" ? guided(rec, p.prompt) : generate(rec, p.prompt)).catch(() => undefined);
      if (!got) throw new Error(`no request for ${p.id}`);
      const { fallbacks: _f, ...b } = claudeBody(cfg!.model, got[0], got[1], got[2], got[3]); // the fallback beta header is not sent in batches
      const params = b.tool_choice ? { ...b, tool_choice: { type: "auto" } } : b; // Sonnet 5.5 rejects a forced tool_choice (checked on the live API); auto still picks the one tool
      reqs.push({ custom_id: cid(p, mode), params, sha });
    }
    mkdirSync(cfg!.out, { recursive: true });
    writeFileSync(`${cfg!.out}/requests.json`, JSON.stringify(reqs));
    console.error(`built ${reqs.length} requests at ${sha}`);
    expect(reqs.length).toBe(chosen.length * cfg!.modes.length);
  }, 600_000);

  it("score: replays the batch replies through the same scorer", async () => {
    if (cfg!.phase !== "score") return;
    await loadTypes();
    const key = process.env.ANTHROPIC_API_KEY ?? "", judge = client(key, cfg!.judge);
    if (!judge) throw new Error("no ANTHROPIC_API_KEY for the judge");
    const res = new Map<string, { text: string; usage: Record<string, number>; err?: string }>();
    for (const l of readFileSync(`${cfg!.out}/results.jsonl`, "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(l), m = r.result;
      const text = (m.message?.content ?? []).map((b: { type: string; text?: string; input?: unknown }) => (b.type === "tool_use" ? JSON.stringify(b.input) : b.text ?? "")).join("");
      res.set(r.custom_id, { text, usage: m.message?.usage ?? {}, err: m.type !== "succeeded" ? `${m.type}${m.error?.error?.message ? `: ${m.error.error.message}` : ""}` : m.message?.stop_reason === "max_tokens" ? "Reply was cut off" : m.message?.stop_reason === "refusal" ? "declined" : undefined });
    }
    const rows: (Run & { group: string; feats: number; usage: Record<string, number> })[] = [];
    for (const p of chosen) for (const mode of cfg!.modes) {
      const r = res.get(cid(p, mode));
      const ai: AI = { name: "replay", reply: async () => { if (!r || r.err) throw new Error(r?.err ?? "no result"); return r.text; } };
      const run = await runOne(ai, p, mode, { attempts: 1, judge, host: fakeDevice([], [], {}, []), dom });
      rows.push({ ...run, group: groupOf(p.id), feats: p.features.length, usage: r?.usage ?? {} });
      console.error(`${run.pass ? "pass" : "FAIL"} ${p.id} ${mode} valid=${run.stat?.valid} cov=${Math.round(run.coverage * 100)}%${run.error ? ` ${run.error.slice(0, 90)}` : ""}${run.stat && !run.stat.valid ? ` ${run.stat.problems[0]?.slice(0, 90)}` : ""}`);
    }
    writeFileSync(`${cfg!.out}/runs.json`, JSON.stringify(rows, null, 1));
    expect(rows.length).toBe(chosen.length * cfg!.modes.length);
  }, 3_600_000);
});
