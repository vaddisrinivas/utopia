// @no-shell
// K10: native engine stand-in (Metro swaps engine.ts for engine.native.ts) must run on the JSI binding, not throw.
import { afterEach, describe, expect, it } from "vitest";
import { createEngine } from "@utopia/runtime/wasm/engine.native";
import type { NativeBinding } from "@utopia/runtime/wasm/native";

const g = globalThis as { __utopiaSandbox?: NativeBinding };
const fake = (): NativeBinding => {
  let hostCall: (cid: number, n: string, a: string) => void = () => {};
  return {
    create: (_n, _l, hc) => { hostCall = hc; return 7; },
    eval: (_h, code) => JSON.stringify({ ok: true, v: code }),
    call: (_h, fn, args) => { hostCall(1, fn, args); return JSON.stringify({ ok: true, v: fn }); },
    settle: () => {},
    result: () => "",
    dispose: () => {},
  };
};
afterEach(() => { delete g.__utopiaSandbox; });

describe("engine.native", () => {
  it("runs on the JSI binding", async () => {
    g.__utopiaSandbox = fake();
    const sb = await createEngine(["echo"], async (_n, a) => a[0] ?? null);
    expect(await sb.eval("1+1")).toBe("1+1");
    expect(await sb.call("f", 1)).toBe("f");
    sb.dispose();
    await expect(sb.eval("1")).rejects.toMatchObject({ kind: "disposed" });
  });
  it("an action that awaits a host function gets its answer once the host replies", async () => {
    // As modules/utopia-sandbox does it: the result is {pending: id} until settle() has let the job run; result() then gives it.
    let done = "";
    let hostCall: (cid: number, n: string, a: string) => void = () => {};
    g.__utopiaSandbox = {
      ...fake(),
      create: (_n, _l, hc) => ((hostCall = hc), 7),
      call: (_h, fn, args) => (hostCall(1, "echo", args), JSON.stringify({ ok: true, pending: fn === "bad" ? 2 : 1 })),
      settle: (_h, _cid, ok, json) => void (done = JSON.stringify(ok ? { ok: true, v: JSON.parse(json) } : { ok: false, kind: "script", e: json })),
      result: () => done,
    };
    const sb = await createEngine(["echo"], async (_n, a) => { if (a[0] === "no") throw new Error("refused"); return a[0] ?? null; });
    expect(await sb.call("f", 41)).toBe(41);
    done = "";
    await expect(sb.call("f", "no")).rejects.toMatchObject({ kind: "script", message: expect.stringContaining("refused") });
  });
  it("closing a sandbox ends an action still waiting on the host", async () => {
    g.__utopiaSandbox = { ...fake(), call: () => JSON.stringify({ ok: true, pending: 1 }), result: () => "" };
    const sb = await createEngine([], async () => null);
    const waiting = expect(sb.call("f")).rejects.toMatchObject({ kind: "disposed" });
    await Promise.resolve();
    sb.dispose();
    await waiting;
  });
  it("throws a clear error when the module is absent", async () => {
    await expect(createEngine([], async () => null)).rejects.toThrow(/not installed/);
  });
});
