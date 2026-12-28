// Native `agent` (WR6): Agents Studio reaches the runner here. A catalog app can't use /$sys (system apps only), so run history and runs are one native.
// {do:"history"} the ledger (runs.ts) newest last; {do:"run", agent, tool?} one run now of the agent kept there under that name; {do:"tick"} every agent that is on and due (the app's `background` schedule fires it).
import { defineNative, type Call } from "@utopia/native/registry";
import { UserError } from "@utopia/util/say";
import type { Agent } from "@utopia/runner/agents";
import { appMistake } from "./appMistake";

const STUDIO = "agents-studio";

defineNative("agent", { permission: "background", run: async ({ a, app }: Call) => {
  if (app !== STUDIO) throw appMistake("agent is for Agents Studio only"); // what an agent may do is what the person wrote there, never what another app hands over
  const { runAgent, runAgentAll, due } = await import("@utopia/runner/agents"), { tapped } = await import("@utopia/runtime/guard"), { makeLedger } = await import("@utopia/runner/runs"), { library } = await import("@utopia/device/device");
  const { execute } = await import("@utopia/runtime/capabilities"), { unattendedFor } = await import("@utopia/runtime/safety"), who = `job:${STUDIO}`;
  const exec = async (j: { cap: string; args: unknown }) => { // through the gate every agent's step takes (limits, workspaces, the audit trail); May do is its unattended list
    unattendedFor(who, [j.cap]); // runAgent has checked it against May do
    try { const r = await execute(j.cap, j.args, { kind: "job", id: STUDIO }); return { ok: r.ok, text: r.text ?? "" }; } finally { unattendedFor(who, null); }
  };
  const ledger = makeLedger(globalThis.localStorage), deps = { ledger, exec, needsApproval: tapped, note: (n: { app: string; title: string; body: string }) => library.note(n) };
  if (a.do === "history") return ledger.list().filter((r) => r.source === "agent");
  const mine = (library.data(STUDIO)?.agents ?? []) as Agent[]; // as the person wrote them: another app, a flow and a link reach this too through Studio's own action, with any agent they like
  if (a.do === "run") {
    const asked = a.agent as Agent | undefined, same = mine.filter((x) => x.name === asked?.name), agent = same.find((x) => x.grants === asked?.grants) ?? same[0];
    if (!agent) throw new UserError("Not found");
    if (a.tool) return runAgent(agent, (a.args ?? {}) as never, deps, a.tool as string);
    const rs = await runAgentAll(agent, (a.args ?? {}) as never, deps); return rs[rs.length - 1];
  }
  if (a.do === "tick") { const out = []; for (const g of due(mine, ledger)) out.push(...(await runAgentAll(g, {}, deps))); return out; }
  throw new Error("agent: do is history, run or tick");
} });
