// @no-shell
// WR6: real agent runs: allow-list, daily budget, approvals to the Inbox, ledger history, and the tick that an `every` schedule fires.
import { describe, expect, it } from "vitest";
import { allows, due, runAgent, runAgentAll } from "@utopia/runner/agents";
import { makeLedger } from "@utopia/runner/runs";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const agent = { name: "Mail triage", grants: "mail.read tasks.*", calls: 2, on: true, every: "Hourly" };
const exec = async (j: { cap: string }) => ({ ok: true, text: `ran ${j.cap}` });

describe("runAgent", () => {
  it("runs an allowed tool through the job exec and lists it in the ledger", async () => {
    const ledger = makeLedger(mem());
    const r = await runAgent(agent, {}, { ledger, exec, now: () => 1000 });
    expect(r).toMatchObject({ source: "agent", agent: "Mail triage", ok: true, text: "ran mail.read" });
    expect(ledger.list()).toHaveLength(1);
  });
  it("refuses a tool outside the allow-list", async () => {
    const r = await runAgent(agent, {}, { ledger: makeLedger(mem()), exec }, "money.send");
    expect(r).toMatchObject({ ok: false, text: "money.send is not in this agent's tools" });
    expect(allows("tasks.*", "tasks.add")).toBe(true);
    expect(allows("tasks.*", "mail.read")).toBe(false);
  });
  it("stops at the daily call budget and counts it again the next day", async () => {
    const ledger = makeLedger(mem());
    for (const at of [1, 2]) expect((await runAgent(agent, {}, { ledger, exec, now: () => at })).ok).toBe(true);
    expect(await runAgent(agent, {}, { ledger, exec, now: () => 3 })).toMatchObject({ ok: false, text: "Over its daily call budget" });
    expect((await runAgent(agent, {}, { ledger, exec, now: () => 3 + 86_400_000 })).ok).toBe(true);
  });
  it("puts a step needing approval in the Inbox instead of running it", async () => {
    const notes: { title: string }[] = [], ran: string[] = [];
    const r = await runAgent(agent, {}, { ledger: makeLedger(mem()), needsApproval: () => true, note: (n) => notes.push(n), exec: async (j) => (ran.push(j.cap), { ok: true, text: "" }) });
    expect(notes).toEqual([expect.objectContaining({ title: "Mail triage needs your approval" })]);
    expect(ran).toEqual([]);
    expect(r.ok).toBe(false);
  });
  it("an off agent and a failing tool are listed as failures", async () => {
    const ledger = makeLedger(mem());
    expect((await runAgent({ ...agent, on: false }, {}, { ledger })).text).toBe("Agent is off");
    expect(await runAgent(agent, {}, { ledger, exec: async () => { throw new Error("boom"); } })).toMatchObject({ ok: false, error: "boom" });
  });
});

describe("due (the schedule's tick)", () => {
  it("picks agents that are on and whose `every` has passed since their last run", async () => {
    const ledger = makeLedger(mem()), hour = 3_600_000;
    expect(due([agent, { ...agent, name: "Off", on: false }], ledger, 5 * hour).map((a) => a.name)).toEqual(["Mail triage"]);
    await runAgent(agent, {}, { ledger, exec, now: () => 5 * hour });
    expect(due([agent], ledger, 5 * hour + 1000)).toEqual([]);
    expect(due([agent], ledger, 6 * hour + 1)).toHaveLength(1);
  });
});

describe("A1: many tools, approvals on native, schedule tick", () => {
  it("runs every exact tool in order and stops at the first refusal", async () => {
    const ledger = makeLedger(mem()), ran: string[] = [];
    const ex = async (j: { cap: string }) => (ran.push(j.cap), { ok: j.cap !== "b.two", text: j.cap });
    const rs = await runAgentAll({ name: "Multi", grants: "a.one b.two c.three", calls: 9, on: true }, {}, { ledger, exec: ex });
    expect(ran).toEqual(["a.one", "b.two"]);
    expect(rs.map((r) => r.ok)).toEqual([true, false]);
    expect(ledger.list()).toHaveLength(2);
  });
  it("native agent run holds a tapped tool for approval (needsApproval is wired)", async () => {
    const { tapped } = await import("@utopia/runtime/guard");
    expect(tapped("money.send")).toBe(true);
    const r = await runAgent({ name: "Pay", grants: "money.send", calls: 3, on: true }, {}, { ledger: makeLedger(mem()), needsApproval: tapped, exec });
    expect(r.text).toBe("Waiting for approval in the Inbox");
  });
  it("a due tick runs the agent and writes the ledger", async () => {
    const ledger = makeLedger(mem());
    for (const g of due([agent], ledger, 9e6)) await runAgentAll(g, {}, { ledger, exec, now: () => 9e6 });
    expect(ledger.list().filter((r) => r.source === "agent")).toHaveLength(1);
  });
});
