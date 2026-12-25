// @no-shell
// A job that takes the runner down every time, a clock that was once ahead, and rules that changed on the way through YAML.
import { beforeEach, describe, expect, it } from "vitest";
import { makeQueue } from "@utopia/runner/queue";
import { applyYaml, cond, flowsYaml, fromAutomation } from "@utopia/runner/automation";
import { connect, serve, type Endpoint } from "@utopia/runtime/wasm/worker";

const store = new Map<string, string>();
const kv = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
beforeEach(() => store.clear());

describe("a job that crashes the runner", () => {
  it("is given up after its tries, not run at every start for ever", async () => {
    let ran = 0;
    const exec = () => (ran++, new Promise<never>(() => undefined)); // the process dies here: the run never comes back
    const q = () => makeQueue({ store: kv, exec, resumes: true, roots: () => [], warn: () => undefined });
    q().accept({ idempotencykey: "k1", source: "phone", type: "utopia.job.run", data: { cap: "a.b", args: {} } } as never);
    for (let start = 0; start < 12; start++) { void q().drain(); await new Promise((r) => setTimeout(r, 0)); }
    expect(ran).toBeGreaterThan(1); // a single crash still resumes
    expect(ran).toBeLessThanOrEqual(5);
    expect(q().diag().dead).toMatchObject([{ key: "k1", error: expect.stringMatching(/stopped the runner/i) }]);
  });
});

describe("automations", () => {
  const rule = (trigger: object) => ({ id: "r", alias: "R", triggers: [trigger], actions: [{ action: "notify", data: { message: "x" } }] }) as never;
  it("every 5 minutes stays every 5 minutes after a YAML round trip of the older form", () => {
    const [back] = applyYaml(flowsYaml([{ id: "r", when: "time_pattern", every_minutes: 5, then: "notify" }]), []);
    expect(fromAutomation(back)[0]).toMatchObject({ when: "time_pattern", every_minutes: 5 });
  });
  it("a list of times runs at each of them, and 8:00 means 08:00", () => {
    expect(fromAutomation(rule({ trigger: "time", at: ["8:00", "20:00"] })).map((r) => [r.id, r.at])).toEqual([["r#1", "08:00"], ["r#2", "20:00"]]);
    expect(fromAutomation(rule({ trigger: "time", at: "07:30:00" })).map((r) => [r.id, r.at])).toEqual([["r", "07:30"]]);
    expect(cond({ condition: "time", after: "8:00", before: "17:00" })).toEqual({ and: [{ ">=": [{ var: "now.time" }, "08:00"] }, { "<": [{ var: "now.time" }, "17:00"] }] });
  });
});

describe("the sandbox in a worker", () => {
  const pipe = () => { const main: Endpoint = { onmessage: null, postMessage: (m) => queueMicrotask(() => worker.onmessage?.({ data: m })) }, worker: Endpoint = { onmessage: null, postMessage: (m) => queueMicrotask(() => main.onmessage?.({ data: m })) }; return { main, worker }; };
  it("says so when it can't start, instead of waiting for ever", async () => {
    const { main, worker } = pipe();
    serve(worker);
    await expect(connect(main, { permissions: [], hostFunctions: {} } as never, null as never)).rejects.toThrow();
  });
  it("says so when the worker itself fails", async () => {
    const main: Endpoint = { onmessage: null, postMessage: () => undefined };
    const got = connect(main, { permissions: [], hostFunctions: {} } as never, []);
    main.onerror?.({ message: "could not load" });
    await expect(got).rejects.toThrow(/could not load/);
  });
});
