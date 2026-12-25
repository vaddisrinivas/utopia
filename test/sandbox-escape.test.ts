// @no-shell
// What code in the sandbox must never do to the app around it (ADR 0114). Every loop here ends by itself, so a hole fails the test instead of hanging it.
import { describe, expect, it } from "vitest";
import { createEngine } from "@utopia/runtime/wasm/engine";
import { runProgram } from "@utopia/runtime/wasm/program";
import { runScript } from "@utopia/runtime/wasm/script";
import { LIMITS } from "@utopia/spec/src/format";

const SPIN = "for (var t = Date.now(); Date.now() - t < 6000;) {}";
const fast = { timeoutMs: 300, wallMs: 1500 };
const timed = async <T>(p: Promise<T>) => { const t = Date.now(); const r = await p.catch((e: Error) => e); return { r, ms: Date.now() - t }; };

describe("code that runs after the sandbox answered", () => {
  for (const [name, code] of [
    ["a thrown value's toJSON", `throw { toJSON() { ${SPIN} } }`],
    ["a thrown value's message", `throw { get message() { ${SPIN} } }`],
    ["a rejected value's toJSON", `await null; throw { toJSON() { ${SPIN} } }`],
    ["a replaced JSON.parse", `JSON.parse = () => { ${SPIN} }; await get()`],
    ["a then on every object", `Object.defineProperty(Object.prototype, "then", { get() { ${SPIN} }, configurable: true }); await get()`],
  ]) it(`is bounded: ${name}`, async () => {
    const { ms } = await timed(runProgram(code, { get: () => ({ a: 1 }) }, fast));
    expect(ms).toBeLessThan(4000);
  }, 20_000);
  for (const thrown of [`{ toJSON() { ${SPIN} } }`, `{ get message() { ${SPIN} } }`]) it(`is bounded in a script: throw ${thrown.slice(0, 16)}`, async () => {
    const { ms, r } = await timed(runScript(`throw ${thrown}`, {}, 300));
    expect(ms).toBeLessThan(4000);
    expect(r).toBeInstanceOf(Error);
  }, 20_000);
});

describe("host calls and time", () => {
  it("makes none after the total time, from a chain nobody awaits", async () => {
    let n = 0;
    const api = { tick: async () => { n++; await new Promise((r) => setTimeout(r, 10)); } }; // counted when made
    const { r } = await timed(runProgram("const end = Date.now() + 6000; const f = () => tick().then(() => Date.now() < end && f()); f(); 1", api, fast));
    expect((r as { error?: Error }).error?.message).toMatch(/limit/);
    const then = n;
    await new Promise((ok) => setTimeout(ok, 100));
    expect(n).toBe(then);
  }, 20_000);
  it("ends a chain of promise jobs that restarts itself", async () => {
    const chain = "const end = Date.now() + 6000; const f = () => { if (Date.now() < end) Promise.resolve().then(f, f); }; f();";
    expect((await timed(runProgram(`${chain} await new Promise(() => {})`, {}, fast))).ms).toBeLessThan(4000);
    expect((await timed(runScript(`${chain} return 1`, {}, 300))).ms).toBeLessThan(4000);
  }, 30_000);
  it("holds only so many calls at once", async () => {
    let n = 0;
    const r = await runProgram("for (let i = 0; i < 20000; i++) slow()", { slow: () => new Promise<void>((ok) => { n++; setTimeout(ok, 5); }) });
    expect(n).toBeLessThanOrEqual(1000);
    expect(r.error?.message).toMatch(/too many/);
  }, 30_000);
  it("counts an empty console line against the output limit", async () => {
    const { output } = await runProgram("console.log('x'.repeat(LIMIT - 1)); console.log('')\nconsole.log('over')".replace("LIMIT", String(LIMITS.runOutputKChars * 1000)), {});
    expect(output.length).toBe(1);
  });
});

describe("globals and prototypes", () => {
  it("has none of the host's", async () => {
    const sb = await createEngine([], async () => null);
    expect(await sb.eval("['process','require','fetch','window','document','XMLHttpRequest','WebSocket','setTimeout','importScripts','expo','__utopiaSandbox'].filter((n) => typeof globalThis[n] !== 'undefined')")).toEqual([]);
    sb.dispose();
  });
  it("a __proto__ key passed to the host or back changes no prototype", async () => {
    let got: object = {};
    await runProgram(`await take(JSON.parse('{"__proto__":{"polluted":1}}')); 1`, { take: (x: object) => { got = x; } });
    expect([({} as { polluted?: number }).polluted, Object.getPrototypeOf(got)]).toEqual([undefined, Object.prototype]);
  });
});

describe("the phones' host side", () => {
  it("ends a call at its total time and takes the sandbox with it", async () => {
    const { createNative } = await import("@utopia/runtime/wasm/native");
    let gone = false;
    const sb = createNative({ create: () => 1, eval: () => '{"ok":true,"pending":1}', call: () => "", settle: () => undefined, result: () => "", dispose: () => { gone = true; } }, [], async () => null, { wallMs: 50 });
    await expect(sb.eval("x")).rejects.toThrow("wall-clock limit");
    expect(gone).toBe(true);
  });
});
