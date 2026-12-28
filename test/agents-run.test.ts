// @no-shell
// WR6: real agent runs: allow-list, daily budget, approvals to the Inbox, ledger history, and the tick that an `every` schedule fires.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { CATALOG_ID } from "@utopia/runtime/package";
import { compile } from "../scripts/lib/catalog";
import { allows, due, runAgent, runAgentAll } from "@utopia/runner/agents";
import { makeLedger } from "@utopia/runner/runs";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { ...mem(), removeItem: () => undefined, key: () => null, length: 0 } });
const { natives } = await import("@utopia/native/registry"), { auditLog, agentDeny } = await import("@utopia/runtime/safety");
const [{ library }, { run }] = await Promise.all([import("@utopia/device/device"), import("@utopia/runtime/capabilities"), import("@utopia/native/agentsNative"), import("@utopia/runner/headless")]); // slow to load: not in a test's own time
const { open } = await import("@utopia/sync/channel"), { agree, runFromLink, setLinks } = await import("@utopia/runtime/runlink");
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
  it("a run dated ahead (the clock was set back) doesn't use up the budget", async () => {
    const ledger = makeLedger(mem());
    for (const at of [9e12, 9e12 + 1]) await runAgent(agent, {}, { ledger, exec, now: () => at });
    expect((await runAgent(agent, {}, { ledger, exec, now: () => 1000 })).ok).toBe(true);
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

describe("the native Agents Studio calls", () => {
  const app = (id: string, more: object = {}) => ({ name: id, description: id, utopia: { v: 1, id, actions: {}, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: {}, components: [{ id: "root", component: "Column", children: [] }] } }] });
  const install = (x: object) => { library.install(x as never); library.grant((x as { utopia: { id: string } }).utopia.id); };
  const mine = { id: "1", name: "Mine", grants: "config.read", calls: 5, on: true, every: "Daily" }, made = { name: "Made up", grants: "loud.play", calls: 9, on: true, every: "Daily" };
  const ran = () => (library.data("loud") as { n?: number } | undefined)?.n ?? 0;
  const call = async (who: string, more: object = {}) => natives.get("agent")!.run!({ kind: "agent", args: {}, a: { do: "run", agent: { name: "Mine" }, ...more }, text: "", web: true, app: who });
  beforeAll(() => {
    install(compile(JSON.parse(readFileSync("apps/agents-studio.utopia.json", "utf8"))));
    library.save("agents-studio", { agents: [mine, { ...mine, id: "2", name: "Loud", grants: "loud.play" }], runs: [] } as never);
    install(app("loud", { actions: { play: [{ inc: "/n" }] } }));
    install(app("shady", { writes: ["agents-studio.run"] }));
  });
  it("no other app: it can't run an agent, nor read what agents did", async () => {
    await expect(call("shady")).rejects.toThrow("Agents Studio only");
    await expect(call("shady", { do: "history" })).rejects.toThrow("Agents Studio only");
  });
  it("a run goes through the gate every agent's step takes, and may only what May do says", async () => {
    expect(await call("agents-studio", { args: { app: "agents-studio", key: "agent" } })).toEqual(expect.objectContaining({ agent: "Mine", text: "Done", ok: true }));
    expect(auditLog()[0]).toMatchObject({ who: "job:agents-studio", cap: "config.read", ok: true });
    expect(agentDeny("notes.add", true, Date.now(), { who: "job:agents-studio" }), "nothing stays allowed after it").toContain("can't run unattended");
  });
  it("Studio's own Run, reached with an agent somebody made up, runs nothing: from another app, a workflow and a link", async () => {
    expect((await open("shady").call("agents-studio.run", made)).ok).toBe(false);
    const flow = (args: object) => run({ cap: "agents-studio.run", args, caller: { kind: "flow", id: "f" }, standing: true });
    expect((await flow(made)).ok).toBe(false);
    setLinks("agents-studio", true); agree("agents-studio", "run");
    expect((await runFromLink({ app: "agents-studio", action: "run", event: { ...made, calls: "9", on: "true" } })).ok).toBe(false);
    expect((await flow({ ...made, name: "Mine" })).ok, "a real one's name with other tools runs that one, as the person wrote it").toBe(true);
    expect(ran()).toBe(0);
    await flow({ name: "Loud" });
    expect(ran(), "the person's own still runs").toBe(1);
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
