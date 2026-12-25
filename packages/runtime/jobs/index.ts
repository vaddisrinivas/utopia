// Durable triggers + workflows, and optional server functions (ADR 0065, ADR 0069). A job = a trigger (time, webhook, location, email) + a workflow
// (steps, or an L14 logic machine). Pure of platform: the store, secrets, executor and clock are ports, so the same engine runs on a device or on the
// self-hosted relay (scripts/relay.mts) while every device is off. Rules: each firing is claimed in the store BEFORE it runs (restart never repeats it);
// every capability goes through the agent gate (L41: unattended list, daily/monthly limits, audit); secrets are referenced by name ("$secret:NAME"),
// resolved at the last moment, and scrubbed from everything that leaves (results, log, audit).
import { verifyHook } from "@utopia/net/guard";
import { agentGate } from "../safety";
import { start, type ActionPort, type Json, type Registry } from "../logic";
import { createSandbox, type Json as WJson } from "../wasm";
import { tryParse } from "@utopia/util/json";
import { djb2add } from "@utopia/util/hash";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("jobs");

export type Trigger =
  | { kind: "time"; everyMs: number; from?: number } // fires once per slot of `everyMs` since `from` (default 0); a missed slot fires once, never a backlog
  | { kind: "webhook"; secret: string } // `secret`: the NAME of the signing secret
  | { kind: "location"; place: string; on: "arrive" | "leave" }
  | { kind: "email"; from?: string; subject?: string };
export type Step = { capability: string; args?: unknown };
export type Job = { id: string; app: string; trigger: Trigger; steps?: Step[]; logic?: Json; registry?: Registry; code?: string; server?: boolean };
export type Event =
  | { kind: "time"; now: number }
  | { kind: "webhook"; text: string; now?: number }
  | { kind: "location"; id: string; type: "arrive" | "leave"; at: number }
  | { kind: "email"; id: string; from: string; subject: string; body?: string };
type Store = { get(k: string): string | null; set(k: string, v: string): void };
type Exec = (capability: string, args: unknown, caller: { kind: "job"; id: string }) => Promise<{ ok: boolean; text?: string; value?: unknown }>;
export type Deps = {
  store: Store;
  exec: Exec;
  /** Secret values by name. On a server these live only there. */
  secrets?: (name: string) => string | undefined;
  /** Where a run is recorded (already scrubbed). */
  log?: (line: string) => void;
  /** Set on a server: capabilities are gated here (the device path gates inside execute()). */
  gate?: (cap: string, who: string, unattended: boolean, now?: number) => string | null;
  fetch?: typeof fetch;
};
export type Outcome = { fired: boolean; why?: string; ok?: boolean; text?: string };

const REF = /\$secret:([A-Za-z0-9_.-]+)/g;
/** Every secret name an app JSON value refers to. */
export const secretNames = (v: unknown): string[] => [...new Set([...JSON.stringify(v ?? null).matchAll(REF)].map((m) => m[1]))];
const substitute = (v: unknown, get: (n: string) => string | undefined): unknown => {
  if (typeof v === "string") return v.replace(REF, (_, n) => { const s = get(n); if (s === undefined) throw new Error(`secret ${n} isn't set`); return s; });
  if (Array.isArray(v)) return v.map((x) => substitute(x, get));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, substitute(x, get)]));
  return v;
};
/** Text with every known secret value blanked: used on everything a run returns, logs or audits. */
const scrub = (text: string, d: Pick<Deps, "secrets">, names: string[]): string =>
  names.reduce((t, n) => { const s = d.secrets?.(n); return s ? t.split(s).join("[secret]") : t; }, text);

/** The key that makes this firing happen once, or null when the event doesn't match the trigger. */
function claimKey(job: Job, e: Event, d: Pick<Deps, "secrets">): { key: string } | { why: string } {
  const t = job.trigger;
  if (t.kind !== e.kind) return { why: "not this trigger" };
  if (t.kind === "time" && e.kind === "time") {
    const slot = Math.floor((e.now - (t.from ?? 0)) / t.everyMs);
    return { key: `time:${slot}` };
  }
  if (t.kind === "webhook" && e.kind === "webhook") {
    const s = d.secrets?.(t.secret);
    if (!s) return { why: `secret ${t.secret} isn't set` };
    const v = verifyHook(s, e.text, e.now);
    return v.ok ? { key: `webhook:${String(v.body.id ?? "")}:${String(v.body.ts ?? "")}:${e.text.length}:${hash(e.text)}` } : { why: `refused: ${v.why}` };
  }
  if (t.kind === "location" && e.kind === "location") return t.place === e.id && t.on === e.type ? { key: `loc:${e.id}:${e.type}:${e.at}` } : { why: "other place" };
  if (t.kind === "email" && e.kind === "email") {
    if (t.from && !e.from.toLowerCase().includes(t.from.toLowerCase())) return { why: "other sender" };
    if (t.subject && !e.subject.toLowerCase().includes(t.subject.toLowerCase())) return { why: "other subject" };
    return { key: `email:${e.id}` };
  }
  return { why: "not this trigger" };
}
const hash = djb2add;

const FIRED = (id: string) => `jobs:fired:${id}`, MAX_KEYS = 200;
const fired = (d: Deps, id: string): string[] => { return tryParse(d.store.get(FIRED(id)), []); };

/** What the job does, once claimed: its code, its logic or its steps. */
async function perform(job: Job, e: Event, d: Deps, exec: ActionPort["run"], who: string, now: number): Promise<string> {
  let text = "ok";
  if (job.code) text = await runCode(job, e, d, exec, now);
  else if (job.logic) {
    const pending: Promise<unknown>[] = [];
    const run = start(job.logic, job.registry, { run: (c, a) => { const p = Promise.resolve(exec(c, a, who)); pending.push(p); return p; } }, { caller: who, input: e });
    const broke = await run.done.then(() => undefined, (e: unknown) => e);
    await Promise.all(pending);
    run.stop();
    if (broke) throw broke; // never "ran" for logic that stopped half way
  } else for (const s of job.steps ?? []) await exec(s.capability, s.args, who);
  return text;
}

/** Offers one event to one job. Fires the workflow at most once per key, across restarts; refuses what doesn't verify. */
export async function fire(job: Job, e: Event, d: Deps, now = Date.now()): Promise<Outcome> {
  const names = secretNames(job);
  if (job.trigger.kind === "webhook") names.push(job.trigger.secret);
  const k = claimKey(job, e, d);
  if ("why" in k) { d.log?.(scrub(`${job.id}: ${k.why}`, d, names)); return { fired: false, why: k.why }; }
  const seen = fired(d, job.id);
  if (seen.includes(k.key)) return { fired: false, why: "already ran" };
  d.store.set(FIRED(job.id), JSON.stringify([...seen, k.key].slice(-MAX_KEYS))); // claimed before running
  const who = d.gate ? `server:${job.id}` : `job:${job.app}`;
  const get = (n: string) => d.secrets?.(n);
  const exec: ActionPort["run"] = async (cap, args) => {
    const no = d.gate?.(cap, who, true, now);
    if (no) throw new Error(no);
    const r = await d.exec(cap, substitute(args, get), { kind: "job", id: job.app });
    if (!r.ok) throw new Error(r.text ?? `${cap} failed`);
    return r.value;
  };
  try {
    const text = await perform(job, e, d, exec, who, now);
    d.log?.(scrub(`${job.id}: ran`, d, names));
    return { fired: true, ok: true, text: scrub(text, d, names) };
  } catch (err) {
    const text = scrub(err instanceof Error ? err.message : String(err), d, names);
    d.log?.(`${job.id}: failed: ${text}`);
    return { fired: true, ok: false, text };
  }
}

/** Offers an event to every job; returns each outcome by job id. */
export async function dispatch(jobs: Job[], e: Event, d: Deps, now = Date.now()): Promise<Record<string, Outcome>> {
  const out: Record<string, Outcome> = {};
  for (const j of jobs) if (j.trigger.kind === e.kind) out[j.id] = await fire(j, e, d, now);
  return out;
}

/** Server function code (L16 sandbox): `main(event)` may call host.call(cap,args) (gated) and host.fetchWith(secretName,url): the secret is added by the server; the code never sees the value. */
async function runCode(job: Job, e: Event, d: Deps, exec: ActionPort["run"], now: number): Promise<string> {
  void now;
  const sb = await createSandbox({
    permissions: ["call", "fetch"], backend: "inline", limits: { wallMs: 10_000 },
    hostFunctions: {
      call: { permission: "call", fn: async (cap, args) => (await exec(String(cap), args as unknown, `server:${job.id}`)) as WJson ?? null },
      fetchWith: { permission: "fetch", fn: async (name, url, init) => {
        const s = d.secrets?.(String(name));
        if (!s) throw new Error(`secret ${String(name)} isn't set`);
        const r = await (d.fetch ?? fetch)(String(url), { ...(init as RequestInit), headers: { ...((init as { headers?: Record<string, string> })?.headers ?? {}), authorization: `Bearer ${s}` } });
        return { status: r.status, text: await r.text() };
      } },
    },
  });
  try { return JSON.stringify(await sb.eval(`${job.code}\n;main(${JSON.stringify(e)})`)) ?? "ok"; } finally { sb.dispose(); }
}

export { agentGate };
