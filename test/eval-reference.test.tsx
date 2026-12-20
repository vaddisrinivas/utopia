// @vitest-environment jsdom
// Reference eval (`npm run eval:apps -- --mode reference ...`): the model re-makes real apps from their description alone. Arm A: skill only. Arm B: skill + one similar app.
// Scored with no judge: check() clean, every screen renders, add/edit/run play, and similarity() to the real app >= PASS_SCORE. Spend stops between apps at --cap dollars.
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "@testing-library/react";
import { client, generate, type AI } from "../packages/ai/ai";
import { azureAI, azureFromEnv } from "../eval/provider";
import { capped, staticScore, type Meter } from "../packages/ai/appEval";
import { upgrade, type UtopiaPackage } from "../packages/runtime/package";
import { loadTypes } from "../packages/runtime/typefns";
import { PASS_SCORE, similarity } from "../eval/reference/score";
import { loadApps, withFragments } from "../eval/reference/pick";
import { compactReference } from "../eval/reference/compact";
import { specFirst, type SpecResult } from "../eval/specfirst";
import { causeOf } from "../eval/reference/cause";
import { correction, passLine, type TwoTurn } from "../eval/twoturn";
import { fakeDevice } from "./fakeDevice";
import { dom } from "./support/evalDom";

afterEach(cleanup);
const args = process.env.EVAL_ARGS ? JSON.parse(process.env.EVAL_ARGS) : { model: "mock", attempts: 3, dry: true, limit: 1, cap: 30, out: "" };
const keyFor = (m: string) => process.env[/^claude/.test(m) ? "ANTHROPIC_API_KEY" : /^gemini/.test(m) ? "GEMINI_API_KEY" : "OPENAI_API_KEY"] ?? "";
const scrub = (t: string) => t.replace(/(sk-|AIza)[\w*-]{4,}/g, "[key]");
const ctx: unknown = JSON.parse(readFileSync("eval/reference/context.json", "utf8")) as { files: string[] };
const ctxFull = ctx as { files: string[]; examples: string[] };
const CONTEXT = args.context === "skill" ? ctxFull.files.map((f) => `# ${f}\n\n${readFileSync(f, "utf8")}`).join("\n\n") : compactReference(ctxFull.examples);

const gm: Meter & { cr: number; cw: number } = { inTok: 0, outTok: 0, cr: 0, cw: 0 };
const mk = () => ({ inTok: 0, outTok: 0, cr: 0, cw: 0 });
const m = gm; // inTok = uncached input; cr/cw = cache reads / writes (read 0.1x, write 1.25x the input price)
const realFetch = globalThis.fetch;
const meters = new AsyncLocalStorage<typeof m>(); // each run counts its own tokens, so runs can overlap (--concurrency)
if (!args.dry) globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const res = await realFetch(url, init), u = (await res.clone().json().catch(() => ({})))?.usage ?? {};
  const m = meters.getStore() ?? gm;
  m.inTok += u.prompt_tokens ?? u.input_tokens ?? 0;
  m.cr += u.cache_read_input_tokens ?? 0;
  m.cw += u.cache_creation_input_tokens ?? 0;
  m.outTok += u.completion_tokens ?? u.output_tokens ?? 0;
  return res;
}) as typeof fetch;
/** The model sees the skill after the app's own system prompt. */
const withSkill = (ai: AI): AI => ({ ...ai, reply: (msgs, e, system, schema, t) => ai.reply(msgs, e, `${system ?? ""}\n\n# Skill and reference\n\n${CONTEXT}`, schema, t) });

describe(args.dry ? "reference eval (dry)" : `reference eval: ${args.model}`, () => {
  it("re-makes real apps, both arms", async () => {
    await loadTypes(); // the shell does this when an app opens; without it every money app fails to open
    const apps = new Map(loadApps().map((a) => [a.id, a]));
    const set = (JSON.parse(readFileSync("eval/reference/set.json", "utf8")) as { items: { id: string; example: string; prompt: string }[] }).items;
    const only = new Set<string>(args.only ?? []);
    const items = set.filter((i) => !only.size || only.has(i.id)).slice(0, args.limit ?? set.length);
    const az = args.provider === "azure" ? azureFromEnv(process.env) : null;
    const base: AI | null = args.dry ? { name: "mock", reply: async () => JSON.stringify(apps.get(items[0].id)!.json) }   : args.baseUrl ? client(process.env.EVAL_BASE_KEY ?? "", args.model, args.baseUrl) // any OpenAI-compatible server (LiteLLM, Ollama); key optional
      : az ? azureAI(az, args.model) : client(keyFor(args.model), args.model);
    if (!base) throw new Error(`No API key for ${args.model}`);
    const ai = withSkill(base), [pi, po] = args.price ?? [5, 30], rows: object[] = [];
    let spent = 0;
    const two: TwoTurn[] = [];
    const specs = new Map<string, Promise<SpecResult>>(); // one spec call per app, shared by both arms (its cost is booked to the first arm)
    const jobs = items.flatMap((it) => (["A", "B"] as const).filter((x) => (args.arms ?? "AB").includes(x)).map((arm) => ({ it, arm })));
    let next = 0, inflight = 0, stopped = false;
    const one = async ({ it, arm }: (typeof jobs)[number]) => {
      const target = apps.get(it.id)!, prompt = arm === "A" ? it.prompt : withFragments(it.prompt, apps.get(it.example)!);
      const c = capped(ai, args.attempts), t0 = Date.now(), run = mk();
      let pkg: unknown, error: string | undefined, viaSpec = false;
      const fixes: string[] = [], probe = async (p: UtopiaPackage) => { const st = await staticScore(p, fakeDevice([], [], {}, [])); return [st.add, st.edit, st.run].includes("fail") ? st.notes : []; };
      await meters.run(run, async () => { try {
        if (args.spec && !args.dry) { // spec-first: the family generator expands a small spec; no family fits (or the spec fails) = full JSON below
          if (!specs.has(it.id)) specs.set(it.id, specFirst(base, it.prompt, undefined, { n: args.bestOf ?? 1, shortlist: !!args.shortlist, probe, render: async (p) => !(await dom(p as never)) }));
          const sr = await specs.get(it.id)!;
          if ("pkg" in sr) { pkg = sr.pkg; viaSpec = true; fixes.push(...sr.fixes); }
        }
        if (!pkg) pkg = await generate(c.ai, prompt, undefined, undefined, { fixes, probe });
      } catch (e) { error = scrub((e as Error).message.split("\n").slice(0, 2).join(" | ")); } });
      if (error && /credit|quota|billing|invalid api key|unauthor|access denied/i.test(error)) throw new Error(`Stopped: provider refused (${error.slice(0, 120)})`);
      const st = pkg ? await staticScore(pkg, fakeDevice([], [], {}, [])) : undefined;
      let renders = false;
      if (pkg && st?.valid && st.runs === "pass") { const bad = await dom(pkg as never); renders = !bad; if (bad) st.notes.push(`render: ${bad}`); }
      const sim = pkg && st?.valid ? similarity(upgrade(target.json), pkg) : { score: 0, parts: undefined };
      const played = !!st && st.add !== "fail" && st.edit !== "fail" && st.run !== "fail";
      const inTok = run.inTok, outTok = run.outTok, cacheRead = run.cr, cacheWrite = run.cw, usd = +((inTok * pi + cacheRead * pi * 0.1 + cacheWrite * pi * 1.25 + outTok * po) / 1e6).toFixed(4);
      spent += usd;
      const valid = !!st?.valid, pass1 = valid && renders && played && sim.score >= PASS_SCORE;
      let pass = pass1, turn2: string | undefined; // --turns 2: the correction comes from the target, not a model; the app is changed with it and scored again
      if (args.turns >= 2 && !pass1 && pkg && valid && !args.dry) {
        turn2 = correction(upgrade(target.json), pkg);
        if (turn2) try {
          const p2 = await meters.run(run, () => generate(c.ai, turn2!, pkg as UtopiaPackage, undefined, { fixes, probe }));
          const s2 = await staticScore(p2, fakeDevice([], [], {}, []));
          pass = s2.valid && s2.runs === "pass" && !(await dom(p2 as never)) && similarity(upgrade(target.json), p2).score >= PASS_SCORE;
        } catch { pass = false; }
      }
      two.push({ id: `${it.id}/${arm}`, pass1, pass2: pass }); const cause = pass ? "ok" : causeOf({ error, valid, renders, played, parts: sim.parts });
      if (args.keep && pkg && !args.dry) { mkdirSync(`${args.out}/reference-${args.model}/apps`, { recursive: true }); writeFileSync(`${args.out}/reference-${args.model}/apps/${it.id}-${arm}.json`, JSON.stringify(pkg, null, 1)); }
      rows.push({ id: it.id, arm, pass, pass1, turn2, viaSpec, fixes: fixes.slice(0, 6), score: sim.score, parts: sim.parts, valid, renders, calls: c.st.calls, ms: Date.now() - t0, inTok, cacheRead, cacheWrite, outTok, usd, cause, reasons: [...(error ? [error] : []), ...(st?.problems ?? []), ...(st?.notes ?? [])].slice(0, 4) });
      console.error(`${pass ? "✓" : "✗"} ${it.id} ${arm} score ${sim.score} calls ${c.st.calls} ${Math.round((Date.now() - t0) / 1000)}s $${usd} ${cause}`);
      if (args.out && !args.dry) { mkdirSync(`${args.out}/reference-${args.model}`, { recursive: true }); writeFileSync(`${args.out}/reference-${args.model}/rows.json`, JSON.stringify({ spent, rows }, null, 1)); }
    };
    // a small promise pool: the cap is checked before a run starts, counting the runs in flight at the mean cost so far (a 429 retries inside the provider client)
    const worker = async () => {
      while (!stopped && next < jobs.length) {
        const est = rows.length ? spent / rows.length : 0.3;
        if (spent + inflight * est >= args.cap) { stopped = true; console.error(`cap $${args.cap} reached after ${rows.length} runs`); break; }
        const job = jobs[next++]; inflight++;
        try { await one(job); } finally { inflight--; }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, args.concurrency ?? 1) }, worker));
    const order = new Map(jobs.map((j, i) => [`${j.it.id}/${j.arm}`, i]));
    rows.sort((a, b) => order.get(`${(a as { id: string }).id}/${(a as { arm: string }).arm}`)! - order.get(`${(b as { id: string }).id}/${(b as { arm: string }).arm}`)!);
    expect(rows.length).toBeGreaterThan(0);
    if (args.turns >= 2) console.error(`two turns: ${passLine(two)}`);
    if (args.dry) { expect(globalThis.fetch).toBe(realFetch); expect((rows[0] as { score: number }).score).toBe(100); }
  }, 7_200_000);
});
