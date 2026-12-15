// The app-maker benchmark: ~30 prompts in 5 tiers (eval/apps/tier*.json), each with a checklist, run through the real maker (ai.ts: generate = freehand
// with the guided fallback, guided = the spec way) and scored: check(), lint, runs, scripted actions, checklist coverage (structural first, an LLM judge only
// for the rest, with its reasons kept), repairs, tokens, time, cost. Pure and browser-safe: scripts/eval-apps.mts (Node, via test/eval-apps.test.tsx) and
// the web page /eval (src/app/eval.tsx) both use it. Prompts carry no personal data and results no keys.
import { SPEC_PROMPT } from "../../packages/forge/forge";
import tier1 from "../../eval/apps/tier1.json";
import tier2 from "../../eval/apps/tier2.json";
import tier3 from "../../eval/apps/tier3.json";
import tier4 from "../../eval/apps/tier4.json";
import tier5 from "../../eval/apps/tier5.json";
import tier6 from "../../eval/apps/tier6.json";
import type { JsonObject } from "../../src/a2ui/types";
import { generate, guided, type AI } from "./ai";
import { check, lint, surfaces, type UtopiaPackage } from "../runtime/package";
import { extractJson } from "./prompt";
import { AppRuntime, type RuntimeHost } from "../runtime/runtime";

/** `kind` says how to check it structurally (see `structural`); `judge` or none: left to the judge. */
type Feature = { id: string; what: string; kind?: string; arg?: string | number };
export type Prompt = { id: string; prompt: string; features: Feature[]; tier: number };
export const TIERS = [tier1, tier2, tier3, tier4, tier5, tier6].map((t) => ({ tier: t.tier, name: t.name, prompts: t.prompts.map((p) => ({ ...p, tier: t.tier }) as Prompt) }));
export const PROMPTS: Prompt[] = TIERS.flatMap((t) => t.prompts);
export type Mode = "guided" | "freehand";

type Obj = Record<string, any>;
const metaOf = (p: UtopiaPackage) => p.utopia as unknown as Obj;
const lists = (p: UtopiaPackage) => Object.keys(metaOf(p).lists ?? {});
const models = (p: UtopiaPackage): Obj[] => Object.values(metaOf(p).model ?? {}) as Obj[];
const rx = (arg: unknown) => new RegExp(String(arg), "i");
const components = (p: UtopiaPackage) => new Set<string>(JSON.parse(JSON.stringify(p.messages ?? [])).flatMap((m: Obj) => (m.createSurface?.components ?? []).map((c: Obj) => String(c.component))));

/** true/false when the structure answers, undefined when only the judge can. */
export function structural(p: UtopiaPackage, f: Feature): boolean | undefined {
  const u = metaOf(p), text = JSON.stringify(p), perms: string[] = u.permissions ?? [];
  switch (f.kind) {
    case "lists": return lists(p).length >= Number(f.arg);
    case "screens": return surfaces(p).length >= Number(f.arg);
    case "field": return lists(p).some((l) => Object.keys(u.lists[l]).some((k) => rx(f.arg).test(k)));
    case "id_field": return lists(p).some((l) => Object.values(u.lists[l]).includes("id") && l !== "sessions" && l !== "moves");
    case "action": return Object.keys(u.actions ?? {}).some((k) => rx(f.arg).test(k));
    case "computed": return Object.keys(u.computed ?? {}).length > 0;
    case "relation": return models(p).some((m) => Object.keys(m.relations ?? {}).length > 0);
    case "relation_rule": return models(p).some((m) => Object.values(m.relations ?? {}).some((r) => rx(f.arg ?? ".").test((r as Obj).onDelete ?? "block")));
    case "rule": return models(p).some((m) => m.unique?.length || m.required?.length || m.checks?.length);
    case "state": return models(p).some((m) => m.states);
    case "state_need": return models(p).some((m) => Object.values(m.states?.moves ?? {}).some((to) => Object.values(to as Obj).some((need) => (need as string[]).length > 0)));
    case "notify": return perms.includes("notify") && /"native":"notify"|"schedule"/.test(text.replace(/\s/g, ""));
    case "schedule": return (u.schedule ?? []).length > 0;
    case "money": return /"@call":"money(Add|Sub|Mul|Sum|Round|Format)"/.test(text.replace(/\s/g, ""));
    case "session": return !!u.session;
    case "shares": return (u.shares ?? []).length > 0;
    case "perm": return perms.includes(String(f.arg));
    case "perm_any": return String(f.arg).split(",").some((x) => perms.includes(x));
    case "component": return [...components(p)].some((c) => rx(f.arg).test(c));
    case "text": return rx(f.arg).test(text);
    default: return undefined;
  }
}

const SAMPLE = (name: string) => (/id$|^id$/.test(name) ? "x1" : /date|due|day|when/.test(name) ? "2027-01-15" : /count|qty|amount|cost|price|num|km|score|value|points|total/.test(name) ? 3 : /done|checked|taken|paid|bool|ok/.test(name) ? true : "Test");
const hasOp = (ops: unknown, key: string): boolean => JSON.stringify(ops).includes(`"${key}":`);
const eventNames = (ops: unknown) => [...new Set([...JSON.stringify(ops).matchAll(/\/\$event\/([A-Za-z0-9_]+)/g)].map((m) => m[1]))];

type Played = "pass" | "fail" | "n/a";
type Static = { valid: boolean; problems: string[]; warnings: number; runs: Played; add: Played; edit: Played; run: Played; notes: string[] };

/** Opens the app headless (every screen, no errors) and plays three scripts: add a row, edit one, run another action. `host` is the device stand-in. */
async function play(pkg: UtopiaPackage, host: RuntimeHost = {}): Promise<Pick<Static, "runs" | "add" | "edit" | "run" | "notes">> {
  const notes: string[] = [];
  let rt: AppRuntime;
  const open = () => (rt = new AppRuntime(pkg, undefined, { toast: () => undefined, ask: async () => "ok", ...host }));
  const show = (r: AppRuntime) => { for (const id of surfaces(pkg)) { r.stack = [id]; r.processor.process({ version: "1.0", updateDataModel: { surfaceId: id, path: "/", value: r.data } }); } };
  let runs: Played = "pass";
  try { open(); show(rt!); if (rt!.errors.length || rt!.failures.length) { runs = "fail"; notes.push(`open: ${[...rt!.errors.map(String), ...rt!.failures].slice(0, 2).join("; ")}`); } } catch (e) { runs = "fail"; notes.push(`open: ${(e as Error).message}`); }
  if (runs === "fail") return { runs, add: "n/a", edit: "n/a", run: "n/a", notes };
  const actions = pkg.utopia.actions ?? {};
  const names = Object.keys(actions).filter((n) => !/^(go|back)$/.test(n));
  /** Plays one action on a fresh runtime with drafts filled and event fields made up; true when it ran clean and changed data. */
  const tryAction = async (name: string, arg?: Obj): Promise<boolean> => {
    const r = open();
    const fill = (o: unknown): unknown => (typeof o === "string" ? (o === "" ? "Test" : o) : Array.isArray(o) ? o : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fill(v)])) : o);
    for (const [k, v] of Object.entries(r.data)) if (v && typeof v === "object" && !Array.isArray(v)) r.data[k] = fill(v) as JsonObject;
    for (const k of ["draft", "new", "form"]) if (typeof r.data[k] === "string") r.data[k] = "Test";
    const event: Obj = { ...arg };
    for (const n of eventNames(actions[name])) if (!(n in event)) event[n] = n === "id" ? (Object.values(r.data).flatMap((v) => (Array.isArray(v) ? v : [])) as Obj[]).find((x) => x?.id)?.id ?? "x1" : SAMPLE(n);
    const before = JSON.stringify(r.data), failed = r.failures.length;
    try { await r.onAction({ action: { name, context: event } } as never); } catch (e) { notes.push(`${name}: ${(e as Error).message}`); return false; }
    if (r.failures.length > failed) { notes.push(`${name}: ${r.failures.at(-1)}`); return false; }
    return JSON.stringify(r.data) !== before;
  };
  const first = async (pick: (n: string) => boolean): Promise<Played> => {
    const cands = names.filter(pick);
    if (!cands.length) return "n/a";
    for (const n of cands.slice(0, 4)) if (await tryAction(n)) return "pass";
    return "fail";
  };
  const add = await first((n) => hasOp(actions[n], "add") && !/session|move|start|branch/i.test(n));
  const edit = await first((n) => hasOp(actions[n], "patch") && !/advance|next|state|move/i.test(n));
  const run = await first((n) => !hasOp(actions[n], "add") && !hasOp(actions[n], "remove") && !/^(edit|cancel|save)/i.test(n) && !hasOp(actions[n], "native"));
  return { runs, add, edit, run, notes };
}

async function staticScore(pkg: unknown, host?: RuntimeHost): Promise<Static> {
  let problems: string[] = [];
  try { problems = check(pkg, false, true); } catch (e) { problems = [(e as Error).message]; }
  if (problems.length) return { valid: false, problems: problems.slice(0, 5), warnings: 0, runs: "n/a", add: "n/a", edit: "n/a", run: "n/a", notes: [] };
  const p = pkg as UtopiaPackage;
  return { valid: true, problems: [], warnings: lint(p).length, ...(await play(p, host)) };
}

/** The judge: one call per app for the checklist items only it can answer. Replies `{results: [{id, met, reason}]}`; a compact view of the app, not the file. */
const JUDGE_SYSTEM = "You judge whether a generated app meets a list of required features. Be strict and literal: a feature is met only if the app really has it. Reply with JSON only.";
export const JUDGE_SCHEMA = { type: "object", additionalProperties: false, required: ["results"], properties: { results: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "met", "reason"], properties: { id: { type: "string" }, met: { type: "boolean" }, reason: { type: "string" } } } } } };
const summary = (p: UtopiaPackage) => {
  const u = metaOf(p), comps = JSON.parse(JSON.stringify(p.messages ?? [])).flatMap((m: Obj) => m.createSurface ? [{ screen: m.createSurface.surfaceId, parts: (m.createSurface.components ?? []).map((c: Obj) => `${c.component}${typeof c.text === "string" ? `:${c.text.slice(0, 40)}` : c.label ? `:${c.label}` : ""}`).slice(0, 60) }] : []);
  return JSON.stringify({ name: p.name, description: p.description, lists: u.lists, model: u.model, session: u.session, shares: u.shares, permissions: u.permissions, schedule: u.schedule, computed: Object.keys(u.computed ?? {}), actions: Object.keys(u.actions ?? {}), screens: comps }).slice(0, 7000);
};
type Verdict = { id: string; met: boolean; reason: string; by: "structure" | "judge" };

async function verdicts(pkg: UtopiaPackage, prompt: Prompt, judge: AI | undefined, jr: { calls: number }): Promise<Verdict[]> {
  const out: Verdict[] = [], rest: Feature[] = [];
  for (const f of prompt.features) {
    const s = structural(pkg, f);
    if (s === undefined) rest.push(f); else out.push({ id: f.id, met: s, reason: s ? "found in the app's structure" : "not found in the app's structure", by: "structure" });
  }
  if (rest.length) {
    let got: { id: string; met: boolean; reason: string }[] = [];
    if (judge) {
      jr.calls++;
      const text = await judge.reply([{ role: "user", content: `Request: ${prompt.prompt}\n\nApp (compact):\n${summary(pkg)}\n\nFeatures to judge:\n${rest.map((f) => `- ${f.id}: ${f.what}`).join("\n")}` }], "low", JUDGE_SYSTEM, JUDGE_SCHEMA).catch((e) => `{"error":"${(e as Error).message.replace(/"/g, "'")}"}`);
      try { got = (extractJson(text) as { results?: typeof got }).results ?? []; } catch { /* unparsable: the features count as unmet below */ }
    }
    for (const f of rest) { const g = got.find((x) => x.id === f.id); out.push({ id: f.id, met: !!g?.met, reason: g?.reason ?? (judge ? "the judge gave no answer" : "no judge ran"), by: "judge" }); }
  }
  return out;
}

export type Run = {
  prompt: string; tier: number; mode: Mode; ok: boolean; error?: string; path?: string; calls: number; repairs: number; ms: number; inTok: number; outTok: number; usd: number;
  stat?: Static; verdicts: Verdict[]; coverage: number; pass: boolean;
};
export type Meter = { inTok: number; outTok: number };

/** An AI held to `cap` model calls: after that it repeats its last reply (free), so a valid file already made still stands. `calls` counts real ones. */
function capped(ai: AI, cap: number) {
  const st = { calls: 0, last: "" };
  const wrapped: AI = { ...ai, reply: async (m, e, s, sc) => (st.calls >= cap ? st.last : (st.calls++, (st.last = await ai.reply(m, e, s, sc)))) };
  return { ai: wrapped, st };
}

const PASS_COVERAGE = 0.8;
/** One prompt, one mode: build, then score. `meter` is read for tokens (the caller counts them); `price` is [in, out] dollars per million. */
export async function runOne(ai: AI, prompt: Prompt, mode: Mode, o: { attempts: number; judge?: AI; host?: RuntimeHost; meter?: Meter; price?: [number, number]; dom?: (pkg: UtopiaPackage) => Promise<string | undefined>; keep?: (pkg: UtopiaPackage) => string | undefined; now?: () => number }): Promise<Run> {
  const now = o.now ?? Date.now, t0 = now(), m0 = { ...(o.meter ?? { inTok: 0, outTok: 0 }) };
  const { ai: capAI, st } = capped(ai, o.attempts);
  let pkg: UtopiaPackage | undefined, error: string | undefined;
  try { pkg = mode === "guided" ? await guided(capAI, prompt.prompt) : await generate(capAI, prompt.prompt); } catch (e) { error = (e as Error).message.split("\n").slice(0, 2).join(" | "); }
  const ms = now() - t0;
  const inTok = (o.meter?.inTok ?? 0) - m0.inTok, outTok = (o.meter?.outTok ?? 0) - m0.outTok, [pi, po] = o.price ?? [0, 0];
  const stat = pkg ? await staticScore(pkg, o.host) : undefined;
  if (pkg && stat?.valid && stat.runs === "pass" && o.dom) { const bad = await o.dom(pkg); if (bad) { stat.runs = "fail"; stat.notes.push(`render: ${bad}`); } }
  const jr = { calls: 0 };
  const v = pkg && stat?.valid ? await verdicts(pkg, prompt, o.judge, jr) : prompt.features.map((f) => ({ id: f.id, met: false, reason: "no valid app", by: "structure" as const }));
  const coverage = v.filter((x) => x.met).length / v.length;
  const works = !!stat?.valid && stat.runs === "pass" && stat.add !== "fail" && stat.edit !== "fail" && stat.run !== "fail";
  return { prompt: prompt.id, tier: prompt.tier, mode, ok: !!pkg && !error, ...(error ? { error } : {}), ...(pkg ? { path: o.keep?.(pkg) } : {}), calls: st.calls, repairs: Math.max(0, st.calls - 1), ms, inTok, outTok, usd: +((inTok * pi + outTok * po) / 1e6).toFixed(4), ...(stat ? { stat } : {}), verdicts: v, coverage: +coverage.toFixed(2), pass: works && coverage >= PASS_COVERAGE };
}

/** For each mode: the highest tier where at least two thirds of its prompts pass (every tier below counts only if it passes too), and the most complex app that passed. */
export function leaderboard(runs: Run[]) {
  const out: Record<string, { tier: number; app?: string; features?: number }> = {};
  for (const mode of ["guided", "freehand", "best"] as const) {
    const rs = mode === "best" ? runs : runs.filter((r) => r.mode === mode);
    let tier = 0;
    for (const t of TIERS) {
      const ids = t.prompts.map((p) => p.id), got = ids.filter((id) => rs.some((r) => r.prompt === id && r.pass));
      if (rs.some((r) => ids.includes(r.prompt)) && got.length >= Math.ceil((ids.length * 2) / 3)) tier = t.tier; else break;
    }
    const best = rs.filter((r) => r.pass).sort((a, b) => b.tier - a.tier || b.verdicts.length - a.verdicts.length || b.coverage - a.coverage)[0];
    out[mode] = { tier, ...(best ? { app: best.prompt, features: best.verdicts.length } : {}) };
  }
  return out;
}

export type Scorecard = { model: string; date: string; attempts: number; judge: string; priceNote: string; runs: Run[]; judgeCalls: number };
const pct = (n: number) => `${Math.round(n * 100)}%`;
const sum = (rs: Run[], f: (r: Run) => number) => rs.reduce((a, r) => a + f(r), 0);

export function markdown(card: Scorecard): string {
  const lb = leaderboard(card.runs), by = (mode: Mode, tier: number) => card.runs.filter((r) => r.mode === mode && r.tier === tier);
  const L = [`# App maker scorecard: ${card.model}`, "", `${card.date} · max ${card.attempts} model calls per prompt · judge ${card.judge} (${card.judgeCalls} calls) · ${card.priceNote}`, "",
    `**Highest tier passed:** guided ${lb.guided.tier}, freehand ${lb.freehand.tier}, best of both ${lb.best.tier}${lb.best.app ? ` (most complex app passed: ${lb.best.app}, ${lb.best.features} checklist items)` : ""}. A prompt passes when check() is clean, it opens and its add / edit / run scripts do not fail, and at least ${pct(PASS_COVERAGE)} of its checklist is met. A tier passes at two thirds.`, "",
    "| tier | mode | passed | valid | avg coverage | avg lint | avg repairs | avg s | tokens in/out | $ |", "|---|---|---|---|---|---|---|---|---|---|"];
  for (const t of TIERS) for (const mode of ["guided", "freehand"] as const) {
    const rs = by(mode, t.tier);
    if (!rs.length) continue;
    L.push(`| ${t.tier} ${t.name} | ${mode} | ${rs.filter((r) => r.pass).length}/${rs.length} | ${rs.filter((r) => r.stat?.valid).length}/${rs.length} | ${pct(sum(rs, (r) => r.coverage) / rs.length)} | ${(sum(rs, (r) => r.stat?.warnings ?? 0) / rs.length).toFixed(1)} | ${(sum(rs, (r) => r.repairs) / rs.length).toFixed(1)} | ${(sum(rs, (r) => r.ms) / rs.length / 1000).toFixed(0)} | ${Math.round(sum(rs, (r) => r.inTok))}/${Math.round(sum(rs, (r) => r.outTok))} | ${sum(rs, (r) => r.usd).toFixed(3)} |`);
  }
  L.push("", `Total: ${sum(card.runs, (r) => r.inTok)} tokens in, ${sum(card.runs, (r) => r.outTok)} out, about $${sum(card.runs, (r) => r.usd).toFixed(2)}.`, "", "## Runs", "", "| prompt | mode | pass | valid | lint | opens | add | edit | run | coverage | calls | unmet |", "|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of card.runs) L.push(`| ${r.prompt} | ${r.mode} | ${r.pass ? "✓" : "✗"} | ${r.stat?.valid ? "✓" : "✗"} | ${r.stat?.warnings ?? "–"} | ${r.stat?.runs ?? "–"} | ${r.stat?.add ?? "–"} | ${r.stat?.edit ?? "–"} | ${r.stat?.run ?? "–"} | ${pct(r.coverage)} | ${r.calls} | ${r.verdicts.filter((v) => !v.met).map((v) => v.id).join(", ") || (r.error ? `error: ${r.error.slice(0, 60)}` : "")} |`);
  return `${L.join("\n")}\n`;
}

/** What a model does with no network: replies that exercise every code path. Freehand gets a catalog app; guided gets the spec prompt's own example. */
export function mock(files: { app: unknown; spec: unknown }): { gen: AI; judge: AI } {
  const example = /Example: (\{.*\})\nReply with the JSON only\./s.exec(SPEC_PROMPT)?.[1] ?? "{}";
  return {
    gen: { name: "mock", reply: async (_m, _e, system) => (system === SPEC_PROMPT ? (JSON.stringify(files.spec) === "{}" ? example : JSON.stringify(files.spec)) : JSON.stringify(files.app)) },
    judge: { name: "mock judge", reply: async (m) => JSON.stringify({ results: [...m[0].content.matchAll(/^- (\w+): /gm)].map((x) => ({ id: x[1], met: true, reason: "mock judge" })) }) },
  };
}
