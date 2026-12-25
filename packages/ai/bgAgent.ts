// Background agents (RELEASE-2.7 §16, ADR 0065): an agent member of a workspace that runs on a schedule or a trigger, on the same job engine the relay and
// devices use (packages/runtime/jobs). Each step is checked against the agent's grants and its daily budget; a step that sends, deletes, pays, shares or
// publishes is not run, it waits in the approval inbox for a tap; every change keeps a version, so "undo" works (safety.ts `undoLast`).
import { agents, grantAllows } from "@utopia/runtime/perms";
import { fire, type Deps, type Event, type Job, type Outcome, type Step, type Trigger } from "@utopia/runtime/jobs";
import { tapped } from "@utopia/runtime/guard";
import { inbox, type Held } from "./inbox";
import { audit, pointOf, unattendedFor, usedToday, type Entry, type Points } from "@utopia/runtime/safety";

export type BgAgent = { ws: string; agent: string; id: string; trigger: Trigger; steps: Step[] };
/** The job the engine runs for a background agent: its caller is the agent (`job:agent:<id>` in the audit trail). */
export const bgJob = (a: BgAgent): Job => ({ id: `${a.agent}:${a.id}`, app: `agent:${a.agent}`, trigger: a.trigger, steps: a.steps });

/** `keep` saves a version of an app before a change and returns its undo point (the assistant's `before`). */
export type BgPorts = { keep?: (app: string) => Entry["undo"] };
const appOf = (cap: string) => (cap.includes(".") ? cap.slice(0, cap.indexOf(".")) : "");

/** For one firing: wraps job deps so each step obeys the agent's grants, budget and inbox. */
export function bgDeps(a: BgAgent, base: Deps, ports: BgPorts = {}): Deps {
  const who = `job:agent:${a.agent}`, points: Points = new Map();
  return {
    ...base,
    exec: async (cap, args, caller) => {
      const member = agents.of(a.ws).find((m) => m.id === a.agent);
      if (!member) return { ok: false, text: `${a.agent} isn't in workspace ${a.ws} any more.` };
      if (member.paused) return { ok: false, text: `${member.name} is paused.` };
      if (!grantAllows(member.grants, cap)) { audit({ who, cap, ok: false, why: "not granted" }); return { ok: false, text: `${member.name} isn't granted ${cap}.` }; }
      if (tapped(cap)) { inbox.hold(who, cap, args); return { ok: true, text: `${cap} is waiting for your tap.`, value: { held: true } }; }
      const per = member.budget?.callsPerDay;
      if (per !== undefined && usedToday((x) => x === who) >= per) return { ok: false, text: `${member.name} has reached its limit for today.` };
      unattendedFor(who, member.grants);
      try {
        const undo = appOf(cap) && ports.keep ? pointOf(appOf(cap), points, ports.keep) : undefined, r = await base.exec(cap, args, caller);
        if (undo && r.ok) audit({ who, cap, ok: true, undo });
        return r;
      } finally { unattendedFor(who, null); }
    },
  };
}

/** One event offered to a background agent: runs its steps once per firing (jobs.fire claims the firing first). */
export const runBg = (a: BgAgent, e: Event, base: Deps, ports?: BgPorts, now = Date.now()): Promise<Outcome> => fire(bgJob(a), e, bgDeps(a, base, ports), now);

/** The owner tapped yes on a held step: run it now through the job's exec (granted, audited, a version kept). */
export const approveBg = (id: string, base: Deps, ports?: BgPorts) => inbox.approve(id, async (h: Held) => {
  const app = h.cap.includes(".") ? h.cap.slice(0, h.cap.indexOf(".")) : "", undo = app ? ports?.keep?.(app) : undefined;
  const r = await base.exec(h.cap, h.args, { kind: "job", id: h.who.replace(/^job:/, "") });
  return { ok: r.ok, text: r.text ?? "", undo };
});
