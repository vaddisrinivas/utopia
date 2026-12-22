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
  it("throws a clear error when the module is absent", async () => {
    await expect(createEngine([], async () => null)).rejects.toThrow(/not installed/);
  });
});
