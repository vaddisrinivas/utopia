// An Agents Studio agent run (WR6): the same job path the runner takes (queue.ts Exec, caller `job`), gated by the agent's own tools allow-list and
// daily call budget, listed in the runner ledger (runs.ts) so the app reads real history. Needs-approval steps become an Inbox note, never a silent run.
import type { Json } from "@utopia/a2ui/types";
import type { Job } from "@utopia/sync/jobs";
import type { Exec } from "./queue";
import { makeLedger, type Ledger, type RunRecord } from "./runs";
import { DAY, HOUR, passed, type Unit } from "@utopia/util/recur";

export type Agent = { name: string; grants?: string; calls?: number; on?: boolean; every?: string };
export type AgentDeps = {
  ledger?: Ledger; exec?: Exec; now?: () => number;
  /** True for a tool that changes things outside the app (it waits in the Inbox instead of running). */
  needsApproval?: (cap: string) => boolean;
  note?: (n: { app: string; title: string; body: string }) => void;
};
const EVERY: Record<string, Unit | "hour"> = { hourly: "hour", daily: "day", weekly: "week", monthly: "month" };

/** Run transport: an Exec that sends each tool call to the runner as a job (sync/jobs.ts `send`) with a capability token for that tool (QTOK1), so the runner's queue accepts it. */
export const sendExec = (send: (job: Job) => Promise<string>, tokenFor: (cap: string) => string): Exec =>
  async (j) => ({ ok: true, text: `Sent to the runner (${await send({ cap: j.cap, args: j.args, token: tokenFor(j.cap) })})` });

/** "notes.*" allows notes.add; "mail.read tasks.add" (spaces or commas) lists several; "*" allows all. */
export const allows = (grants: string | undefined, cap: string) =>
  (grants ?? "").split(/[\s,]+/).filter(Boolean).some((g) => g === "*" || g === cap || (g.endsWith(".*") && cap.startsWith(g.slice(0, -1))));
/** The one tool a run calls: the first grant that names a tool exactly (no wildcard). */
export const toolOf = (a: Agent) => (a.grants ?? "").split(/[\s,]+/).find((g) => g && !g.includes("*")) ?? "";

/** Every exact tool the agent may run, in the order written in May do. */
export const toolsOf = (a: Agent) => (a.grants ?? "").split(/[\s,]+/).filter((g) => g && !g.includes("*"));

/** One run. `tool` defaults to the agent's own exact grant. Always writes one ledger record, ok or refused. */
export async function runAgent(a: Agent, args: Json = {}, d: AgentDeps = {}, tool = toolOf(a)): Promise<RunRecord> {
  const now = d.now ?? Date.now, at = now(), ledger = d.ledger ?? makeLedger(globalThis.localStorage);
  const done = (ok: boolean, text: string) => ledger.add({ source: "agent", agent: a.name, at, ok, text, ...(ok ? {} : { error: text }) });
  if (!a.on) return done(false, "Agent is off");
  if (!tool) return done(false, "No tool to run: put one exact tool in May do");
  if (!allows(a.grants, tool)) return done(false, `${tool} is not in this agent's tools`);
  const today = ledger.list().filter((r) => r.source === "agent" && r.agent === a.name && at - r.at < DAY && r.text !== "Over its daily call budget").length;
  if (today >= (a.calls ?? 0)) return done(false, "Over its daily call budget");
  if (d.needsApproval?.(tool)) {
    d.note?.({ app: "agents-studio", title: `${a.name} needs your approval`, body: `Wants to run ${tool}` });
    return done(false, "Waiting for approval in the Inbox");
  }
  const exec: Exec = d.exec ?? (async (j) => (await import("@utopia/runtime/capabilities")).run({ cap: j.cap, args: j.args, caller: { kind: "job", id: j.from } }));
  try {
    const r = await exec({ cap: tool, args, from: "agents-studio" }, { runId: `agent-${a.name}-${at}`, resume: false });
    return done(r.ok, r.text || (r.ok ? "Done" : "Failed"));
  } catch (e) {
    return done(false, e instanceof Error ? e.message : String(e));
  }
}

/** A full run: each exact tool in order, one ledger record each (each counts against the daily budget); stops at the first refusal or failure. */
export async function runAgentAll(a: Agent, args: Json = {}, d: AgentDeps = {}): Promise<RunRecord[]> {
  const out: RunRecord[] = [], base = (d.now ?? Date.now)(); // ledger keys are time+agent: each step gets its own millisecond so none is dropped as a repeat
  for (const t of toolsOf(a).length ? toolsOf(a) : [""]) { const r = await runAgent(a, args, { ...d, now: () => base + out.length }, t); out.push(r); if (!r.ok) break; }
  return out;
}

/** Agents that are on and due: never run, or last run (ok or not) one `every` ago on the calendar, give or take a tick (half an hour for hourly, else an hour). This is the trigger tick the app's schedule fires. */
export function due(agents: Agent[], ledger: Ledger, now = Date.now()): Agent[] {
  const runs = ledger.list().filter((r) => r.source === "agent" && r.at <= now); // one dated ahead (the clock was wrong) is no last run
  return agents.filter((a) => {
    const every = EVERY[(a.every ?? "daily").toLowerCase()] ?? "day";
    return a.on && passed(Math.max(0, ...runs.filter((r) => r.agent === a.name).map((r) => r.at)), every, now, every === "hour" ? HOUR / 2 : HOUR);
  });
}
