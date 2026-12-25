// @no-shell
// ADR 0065 durable triggers + server functions: acceptance. A person can (1) have a time trigger fire a workflow once, even across a restart,
// (2) have a webhook with a bad signature refused, (3) have a server job run with every device off under the agent limits, (4) never see a secret in output or audit.
import { beforeEach, describe, expect, it } from "vitest";
import { dispatch, fire, secretNames, type Deps, type Job } from "@utopia/runtime/jobs";
import { agentGate, auditLog } from "@utopia/runtime/safety";
import { writeConfig } from "@utopia/runtime/appsettingsConfig";
import { signHook } from "@utopia/net/guard";

const SECRET = "s3cr3t-value-123";
let disk: Map<string, string>, calls: { cap: string; args: unknown }[], logs: string[];
beforeEach(() => {
  disk = new Map(); calls = []; logs = [];
  const m = new Map<string, string>(); (globalThis as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
});
const deps = (over: Partial<Deps> = {}): Deps => ({
  store: { get: (k) => disk.get(k) ?? null, set: (k, v) => void disk.set(k, v) }, // `disk` outlives a "restart": a fresh deps object over the same disk
  exec: async (cap, args) => (calls.push({ cap, args }), { ok: true }),
  secrets: (n) => (n === "HOOK" ? SECRET : n === "API" ? "api-key-999" : undefined),
  log: (l) => logs.push(l), ...over,
});
const tick: Job = { id: "tick", app: "notes", trigger: { kind: "time", everyMs: 3_600_000 }, steps: [{ capability: "data.read", args: { app: "notes" } }] };

describe("durable triggers", () => {
  it("a time trigger fires once per slot, and not again after a restart", async () => {
    const t = 10 * 3_600_000 + 5;
    expect(await fire(tick, { kind: "time", now: t }, deps())).toMatchObject({ fired: true, ok: true });
    expect(await fire(tick, { kind: "time", now: t + 60_000 }, deps())).toMatchObject({ fired: false, why: "already ran" });
    expect(await fire(tick, { kind: "time", now: t + 3_600_000 }, deps())).toMatchObject({ fired: true }); // next slot
    expect(calls).toHaveLength(2);
  });
  it("a webhook with a bad or missing signature is refused; a good one runs once", async () => {
    const hook: Job = { id: "h", app: "notes", trigger: { kind: "webhook", secret: "HOOK" }, steps: [{ capability: "data.read", args: {} }] };
    const now = Date.now(), good = JSON.stringify(signHook(SECRET, { id: "e1" }, now));
    expect(await fire(hook, { kind: "webhook", text: JSON.stringify(signHook("wrong", { id: "e1" }, now)), now }, deps())).toMatchObject({ fired: false, why: expect.stringMatching(/bad signature/) });
    expect(await fire(hook, { kind: "webhook", text: '{"id":"e1"}', now }, deps())).toMatchObject({ fired: false, why: expect.stringMatching(/not signed/) });
    expect(calls).toHaveLength(0);
    expect(await fire(hook, { kind: "webhook", text: good, now }, deps())).toMatchObject({ fired: true, ok: true });
    expect(await fire(hook, { kind: "webhook", text: good, now }, deps())).toMatchObject({ fired: false });
    expect(calls).toHaveLength(1);
  });
  it("location and email triggers match their place, sender and subject", async () => {
    const jobs: Job[] = [
      { id: "home", app: "a", trigger: { kind: "location", place: "home", on: "arrive" }, steps: [{ capability: "data.read" }] },
      { id: "bill", app: "a", trigger: { kind: "email", from: "billing@", subject: "invoice" }, steps: [{ capability: "data.list" }] },
    ];
    expect((await dispatch(jobs, { kind: "location", id: "home", type: "leave", at: 1 }, deps())).home).toMatchObject({ fired: false });
    expect((await dispatch(jobs, { kind: "location", id: "home", type: "arrive", at: 2 }, deps())).home).toMatchObject({ fired: true });
    expect((await dispatch(jobs, { kind: "email", id: "m1", from: "Billing@example.com", subject: "Your Invoice" }, deps())).bill).toMatchObject({ fired: true });
    expect((await dispatch(jobs, { kind: "email", id: "m2", from: "friend@example.com", subject: "Your Invoice" }, deps())).bill).toMatchObject({ fired: false });
  });
  it("runs an L14 logic machine as the workflow", async () => {
    const job: Job = { id: "m", app: "a", trigger: { kind: "time", everyMs: 1000 }, logic: { initial: "go", states: { go: { entry: ["note"], always: "done" }, done: { type: "final" } } }, registry: { actions: { note: { capability: "data.read", args: { x: 1 } } } } };
    expect(await fire(job, { kind: "time", now: 5000 }, deps())).toMatchObject({ fired: true, ok: true });
    expect(calls.map((c) => c.cap)).toEqual(["data.read"]);
  });
  it("logic that stops on an error is reported as failed, never as run", async () => {
    const job: Job = { id: "half", app: "a", trigger: { kind: "time", everyMs: 1000 }, logic: { initial: "go", states: { go: { entry: ["boom"], type: "final" } } }, registry: { actions: { boom: () => { throw new Error("broke"); } } } };
    const r = await fire(job, { kind: "time", now: 1000 }, deps());
    expect(r.ok).toBe(false);
    expect(logs.join(" ")).not.toContain("half: ran");
  });
});

describe("server jobs (every device off)", () => {
  const server = (): Deps => deps({ gate: agentGate }); // no device: the gate runs on the server
  it("runs under the agent gate: unattended limits, daily cap, audit", async () => {
    const job: Job = { id: "nightly", app: "notes", server: true, trigger: { kind: "time", everyMs: 1000 }, steps: [{ capability: "data.read" }, { capability: "data.write" }] };
    expect(await fire(job, { kind: "time", now: 1000 }, server())).toMatchObject({ fired: true, ok: false, text: expect.stringMatching(/unattended/) });
    expect(calls.map((c) => c.cap)).toEqual(["data.read"]);
    expect(auditLog().map((e) => [e.who, e.cap, e.ok])).toEqual([["server:nightly", "data.write", false], ["server:nightly", "data.read", true]]);
    writeConfig("agent.unattended", ["data.write"]); writeConfig("agent.callsPerDay", 3);
    expect(await fire(job, { kind: "time", now: 2000 }, server())).toMatchObject({ ok: true });
    expect(await fire(job, { kind: "time", now: 3000 }, server())).toMatchObject({ ok: false, text: expect.stringMatching(/today's limit/) });
  });
  it("server function code runs in the sandbox and calls through the gate", async () => {
    const job: Job = { id: "fn", app: "notes", server: true, trigger: { kind: "time", everyMs: 1000 }, code: "async function main(e){ await host.call('data.read', {a:1}); return 'done'; }" };
    expect(await fire(job, { kind: "time", now: 1000 }, server())).toMatchObject({ fired: true, ok: true, text: '"done"' });
    expect(calls).toHaveLength(1);
  });
});

describe("secrets stay secret", () => {
  it("are referenced by name, resolved only at the call, and never in output, log or audit", async () => {
    const job: Job = { id: "s", app: "notes", server: true, trigger: { kind: "time", everyMs: 1000 }, steps: [{ capability: "data.read", args: { token: "$secret:API" } }] };
    expect(secretNames(job)).toEqual(["API"]);
    expect(JSON.stringify(job)).not.toContain("api-key-999");
    const d = deps({ gate: agentGate, exec: async (cap, args) => (calls.push({ cap, args }), { ok: false, text: `denied for ${(args as { token: string }).token}` }) });
    const r = await fire(job, { kind: "time", now: 1000 }, d);
    expect(calls[0].args).toEqual({ token: "api-key-999" }); // resolved at the call
    expect(r.text).toBe("denied for [secret]");
    const everything = JSON.stringify([r, logs, auditLog()]);
    expect(everything).not.toContain("api-key-999");
  });
  it("server code can use a secret without seeing it", async () => {
    let sent = "";
    const job: Job = { id: "f", app: "notes", server: true, trigger: { kind: "time", everyMs: 1000 }, code: "async function main(){ const r = await host.fetchWith('API','https://x.test/y'); return r.status; }" };
    const r = await fire(job, { kind: "time", now: 1000 }, deps({ gate: agentGate, fetch: (async (_u: string, i: RequestInit) => (sent = JSON.stringify(i.headers), new Response("hi", { status: 201 }))) as never }));
    expect(r).toMatchObject({ ok: true, text: "201" });
    expect(sent).toContain("api-key-999"); // the server added it
    expect(JSON.stringify([r, logs, auditLog()])).not.toContain("api-key-999");
  });
});
