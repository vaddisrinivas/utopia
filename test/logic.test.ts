// @no-shell
import { describe, expect, it } from "vitest";
import { checkLogic, start, withRetry, type ActionPort } from "@utopia/runtime/logic";
import { authoringLint } from "@utopia/runtime/authoring";

const store = () => {
  let data: Record<string, unknown> = {};
  const calls: string[] = [];
  const port: ActionPort = {
    run: (c, a) => { calls.push(c); if (c === "boom") throw new Error("no"); data = { ...data, ...(a as object) }; },
    snapshot: () => data, restore: (s) => { data = s as Record<string, unknown>; },
  };
  return { port, calls, get: () => data };
};
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("logic: state machines", () => {
  const def = { initial: "off", context: { n: 0 }, states: { off: { on: { GO: { target: "on", guard: "ok", actions: "count" } } }, on: { on: { STOP: "off" } } } };
  it("transitions by name with guards and actions", () => {
    let n = 0;
    const r = start(def, { guards: { ok: (_c, e) => e.type === "GO" }, actions: { count: () => void n++ } });
    r.send({ type: "GO" });
    expect(r.state()).toBe("on"); expect(n).toBe(1);
    r.send({ type: "STOP" }); expect(r.state()).toBe("off");
  });
  it("routes capability actions through the port", () => {
    const s = store();
    const r = start(def, { guards: { ok: () => true }, actions: { count: { capability: "data.set", args: (_c: unknown, e: { type: string }) => ({ at: e.type }) } } }, s.port, { caller: "t" });
    r.send({ type: "GO" });
    expect(s.calls).toEqual(["data.set"]); expect(s.get()).toEqual({ at: "GO" });
  });
});

describe("logic: async, retry, errors", () => {
  const def = { initial: "load", states: { load: { invoke: { src: "fetch", retry: { max: 2 }, onDone: "ok", onError: "failed" } }, ok: { type: "final" }, failed: { type: "final" } } };
  it("retries then succeeds", async () => {
    let t = 0;
    const r = start(def, { actors: { fetch: async () => { if (++t < 3) throw new Error("x"); return 1; } } });
    await r.done; expect(r.state()).toBe("ok"); expect(t).toBe(3);
  });
  it("lands in the error state when retries run out", async () => {
    let t = 0;
    const r = start(def, { actors: { fetch: async () => { t++; throw new Error("x"); } } });
    await r.done; expect(r.state()).toBe("failed"); expect(t).toBe(3);
  });
  it("runs every one of a list of invokes, each with its own retry", async () => {
    let a = 0, b = 0;
    const two = { initial: "load", states: { load: { invoke: [{ src: "a", retry: { max: 2 }, onDone: "ok", onError: "failed" }, { src: "b" }] }, ok: { type: "final" }, failed: { type: "final" } } };
    const r = start(two, { actors: { a: async () => { if (++a < 3) throw new Error("x"); return 1; }, b: async () => { b++; return new Promise(() => undefined); } } });
    await r.done; expect([r.state(), a, b]).toEqual(["ok", 3, 1]);
  });
  it("withRetry stops at max", async () => {
    let t = 0;
    await expect(withRetry(() => { t++; throw new Error("e"); }, { max: 1 })).rejects.toThrow("e");
    expect(t).toBe(2);
  });
});

describe("logic: transactions", () => {
  const def = { initial: "saving", states: { saving: { transaction: true, entry: "w1", invoke: { src: "step", onDone: "done", onError: "failed" } }, done: { type: "final" }, failed: { type: "final" } } };
  it("keeps writes on success", async () => {
    const s = store();
    const r = start(def, { actions: { w1: { capability: "data.set", args: { a: 1 } } }, actors: { step: async () => 1 } }, s.port);
    await r.done; expect(s.get()).toEqual({ a: 1 });
  });
  it("rolls every write back on error", async () => {
    const s = store();
    const r = start(def, { actions: { w1: { capability: "data.set", args: { a: 1 } } }, actors: { step: async () => { throw new Error("x"); } } }, s.port);
    await r.done; await tick(); expect(r.state()).toBe("failed"); expect(s.get()).toEqual({});
  });
});

describe("logic: check", () => {
  it("passes a good machine", () => {
    expect(checkLogic({ m: { initial: "a", states: { a: { on: { X: "b" } }, b: {} } } })).toEqual([]);
  });
  it("a state reached by \"#machine.state\" is reached", () => {
    expect(checkLogic({ m: { id: "m", initial: "a", states: { a: { on: { X: "#m.b" } }, b: {} } } })).toEqual([]);
  });
  it("reports shape, targets, names, inline code, missing onError", () => {
    const p = checkLogic({ m: { initial: "z", states: { a: { on: { X: { target: "nope", guard: () => 1 } }, invoke: { src: "s" } } } } } as never, { actors: [] });
    expect(p.join("\n")).toMatch(/initial "z"/);
    expect(p.join("\n")).toMatch(/target "nope"/);
    expect(p.join("\n")).toMatch(/not inline code/);
    expect(p.join("\n")).toMatch(/no onError/);
    expect(p.join("\n")).toMatch(/"s" isn't registered/);
  });
  it("spec 2 apps (no logic) are unchanged", () => {
    expect(checkLogic(undefined)).toEqual([]);
    expect(typeof authoringLint).toBe("function");
  });
});
