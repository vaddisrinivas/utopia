// Native `agent` (WR6): Agents Studio reaches the runner here. A catalog app can't use /$sys (system apps only), so run history and runs are one native.
// {do:"history"} the ledger (runs.ts) newest last; {do:"run", agent, tool?} one run now; {do:"tick", agents} every agent that is on and due (the app's `background` schedule fires it).
import { defineNative, type Call } from "@utopia/native/registry";

defineNative("agent", { permission: "background", run: async ({ a }: Call) => {
  const { runAgent, runAgentAll, due } = await import("@utopia/runner/agents"), { tapped } = await import("@utopia/runtime/guard"), { makeLedger } = await import("@utopia/runner/runs"), { library } = await import("@utopia/device/device");
  const ledger = makeLedger(globalThis.localStorage), deps = { ledger, needsApproval: tapped, note: (n: { app: string; title: string; body: string }) => library.note(n) };
  if (a.do === "history") return ledger.list().filter((r) => r.source === "agent");
  if (a.do === "run") {
    if (a.tool) return runAgent(a.agent as never, (a.args ?? {}) as never, deps, a.tool as string);
    const rs = await runAgentAll(a.agent as never, (a.args ?? {}) as never, deps); return rs[rs.length - 1];
  }
  if (a.do === "tick") { const out = []; for (const g of due((a.agents as never[]) ?? [], ledger)) out.push(...(await runAgentAll(g, {}, deps))); return out; }
  throw new Error("agent: do is history, run or tick");
} });
