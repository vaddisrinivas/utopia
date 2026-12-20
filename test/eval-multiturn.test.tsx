// @vitest-environment jsdom
// Multi-turn fix eval runner (eval/multiturn.ts has the logic). Runs only with MT_ARGS (scripts/eval-multiturn.mts sets it): never in CI, never offline.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "@testing-library/react";
import { loadTypes } from "../packages/runtime/typefns";
import { generate, client, type AI } from "../packages/ai/ai";
import { capped, PROMPTS, staticScore, structural } from "../packages/ai/appEval";
import { probeNotes } from "../packages/ai/selfcheck";
import { passes, regressions, summary, type Check, type Row } from "../eval/multiturn";
import turns from "../eval/multiturn/turns.json";
import { upgrade, type UtopiaPackage } from "../packages/runtime/package";
import { fakeDevice } from "./fakeDevice";
import { dom } from "./support/evalDom";

afterEach(cleanup);
type Args = { model: string; out: string; only?: string[]; rows?: string; cap: number; price: [number, number] };
const args: Args | null = process.env.MT_ARGS ? JSON.parse(process.env.MT_ARGS) : null;
const tok = { inTok: 0, outTok: 0 };
if (args) { const real = globalThis.fetch; globalThis.fetch = (async (url: string, init?: RequestInit) => { const res = await real(url, init), u = (await res.clone().json().catch(() => ({})))?.usage ?? {}; tok.inTok += (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); tok.outTok += u.output_tokens ?? 0; return res; }) as typeof fetch; }
const usd = () => args ? (tok.inTok * args.price[0] + tok.outTok * args.price[1]) / 1e6 : 0;

describe.runIf(!!args)("multi-turn fix eval", () => {
  it("fixes flawed apps and edits good ones, turn by turn", async () => {
    const a = args!;
    await loadTypes();
    const key = process.env.ANTHROPIC_API_KEY ?? "", ai = client(key, a.model) as AI;
    if (!ai) throw new Error("No API key");
    const host = fakeDevice([], [], {}, []);
    const load = (id: string) => { const f = `${a.out}/start/${id}.utopia.json`; return existsSync(f) ? upgrade(JSON.parse(readFileSync(f, "utf8"))) as UtopiaPackage : null; };
    /** The same checks as the one-shot eval: check(), opens, scripted add / edit / run, then the prompt's structural checklist (+ an edit's own `verify`). */
    const checkApp = async (pkg: UtopiaPackage, id: string, extra?: { kind: string; arg?: string }): Promise<Check & { notes: string[] }> => {
      const st = await staticScore(pkg, host), notes = [...st.notes];
      let renders = st.valid && st.runs === "pass";
      if (renders) { const bad = await dom(pkg); if (bad) { renders = false; notes.push(`render: ${bad}`); } }
      const feats = [...(PROMPTS.find((p) => p.id === id)?.features ?? []).map((f) => ({ id: f.id, f })), ...(extra ? [{ id: `verify:${extra.kind}`, f: { id: "verify", what: "", ...extra } }] : [])];
      const met: string[] = [], unmet: string[] = [];
      if (!st.valid) unmet.push(...feats.map((x) => x.id));
      else for (const x of feats) { const r = structural(pkg, x.f as never); if (r === true) met.push(x.id); else if (r === false) unmet.push(x.id); }
      return { valid: st.valid, renders, add: st.add as never, edit: st.edit as never, run: st.run as never, met, unmet, notes: [...st.problems, ...notes] };
    };
    const rows: Row[] = [], dir = a.out; mkdirSync(`${dir}/apps`, { recursive: true });
    const jobs = [...Object.entries(turns.fix).map(([id, msgs]) => ({ id, kind: "fix" as const, msgs, verify: undefined as undefined | { kind: string; arg?: string } })),
      ...Object.entries(turns.edit).map(([id, e]) => ({ id, kind: "edit" as const, msgs: [e.ask], verify: e.verify }))].filter((j) => !a.only || a.only.includes(j.id));
    for (const j of jobs) {
      if (usd() >= a.cap) { console.error(`cap $${a.cap} reached: stopping before ${j.id}`); break; }
      let cur = load(j.id);
      if (!cur) { console.error(`no start app for ${j.id}`); continue; }
      const u0 = usd(), t0 = Date.now();
      // An edit is judged on its own request (`verify`) and on not breaking what worked; the rest of the app's old checklist is not held against it.
      const scope = (c: Check & { notes: string[] }, was?: string[]) => (j.kind === "edit" ? { ...c, unmet: c.unmet.filter((x) => x.startsWith("verify:") || was?.includes(x)) } : c);
      let prev = scope(await checkApp(cur, j.id)); const was0 = prev.met;
      const row: Row = { id: j.id, kind: j.kind, start: j.kind === "fix" && passes(prev), fixedAt: null, regressions: 0, usd: 0, ms: 0, log: [] };
      for (let t = 0; t < (row.start ? 0 : j.msgs.length); t++) {
        if (usd() >= a.cap) break;
        const { ai: turnAI } = capped(ai, 4), fixes: string[] = [];
        let next: UtopiaPackage | undefined, err = "";
        try { next = await generate(turnAI, j.msgs[t], cur, undefined, { probe: (p) => probeNotes(p), fixes }); } catch (e) { err = (e as Error).message.replace(/\n/g, " | ").slice(0, 400); }
        if (!next) { row.log!.push({ turn: t + 1, msg: j.msgs[t], pass: false, unmet: prev.unmet, regressed: [], notes: [`edit failed: ${err}`] }); continue; }
        const now = scope(await checkApp(next, j.id, j.verify), was0), reg = regressions(prev, now);
        row.regressions += reg.length;
        row.log!.push({ turn: t + 1, msg: j.msgs[t], pass: passes(now), unmet: now.unmet, regressed: reg, notes: [...now.notes, ...fixes].slice(0, 4) });
        writeFileSync(`${dir}/apps/${j.id}-turn${t + 1}.utopia.json`, JSON.stringify(next, null, 1));
        cur = next; prev = now;
        if (passes(now)) { row.fixedAt = t + 1; break; }
      }
      row.usd = +(usd() - u0).toFixed(4); row.ms = Date.now() - t0;
      rows.push(row);
      console.error(`${row.fixedAt ? "fixed@" + row.fixedAt : row.start ? "already ok" : "NOT fixed"} ${j.kind} ${j.id} regress ${row.regressions} $${row.usd}`);
      writeFileSync(`${dir}/${a.rows ?? "rows.json"}`, JSON.stringify({ model: a.model, price: a.price, summary: summary(rows.filter((r) => !r.start)), rows }, null, 1));
    }
    expect(rows.length).toBeGreaterThan(0);
  }, 3_600_000);
});
