// ADR 0071: the sandbox runs plugin code with only injected host functions; escapes fail safely.
import { describe, expect, it } from "vitest";
import { createSandbox, SandboxError, type HostEntry } from "@utopia/runtime/wasm";
import { connect, serve, type Endpoint } from "@utopia/runtime/wasm/worker";
import { grantedNames } from "@utopia/runtime/wasm/types";

const calls: unknown[][] = [];
const table: Record<string, HostEntry> = {
  echo: (...a) => (calls.push(a), a[0] ?? null),
  add: (a, b) => (a as number) + (b as number),
  readContacts: { permission: "contacts", fn: () => ["secret"] },
  slow: () => new Promise((r) => setTimeout(() => r("done"), 20)),
  boom: () => { throw new Error("host failed"); },
};
const make = (permissions: string[] = [], limits = {}) => createSandbox({ permissions, hostFunctions: table, limits, backend: "inline" });
const kind = (p: Promise<unknown>) => p.then(() => "ok", (e: SandboxError) => e.kind);

describe("sandbox", () => {
  it("evals and calls with JSON in and out", async () => {
    const sb = await make();
    expect(await sb.eval("1 + 2")).toBe(3);
    await sb.eval("function sq(x) { return { v: x * x }; }");
    expect(await sb.call("sq", 7)).toEqual({ v: 49 });
    expect(await sb.eval("Promise.resolve([1,{a:2}])")).toEqual([1, { a: 2 }]);
    sb.dispose();
  });

  it("host functions work and are async", async () => {
    const sb = await make();
    expect(await sb.eval("host.add(2, 3)")).toBe(5);
    expect(await sb.eval("(async () => (await host.echo({k:[1]})).k[0] + (await host.slow()).length)()")).toBe(5);
    expect(await sb.eval("host.boom().catch((e) => 'caught ' + e.message)")).toBe("caught host failed");
    sb.dispose();
  });

  it("an ungranted host function is not injected", async () => {
    const sb = await make();
    expect(await sb.eval("typeof host.readContacts")).toBe("undefined");
    expect(await kind(sb.eval("host.readContacts()"))).toBe("script");
    const ok = await make(["contacts"]);
    expect(await ok.eval("host.readContacts()")).toEqual(["secret"]);
    sb.dispose(); ok.dispose();
  });

  it("an undeclared host function does not exist", async () => {
    const sb = await make(["contacts"]);
    expect(await sb.eval("Object.keys(host).sort().join()")).toBe("add,boom,echo,readContacts,slow");
    expect(await kind(sb.eval("host.fetch('http://x')"))).toBe("script");
    sb.dispose();
  });

  it("the host dispatcher refuses a name outside the table or permission, even if the realm forged the call", async () => {
    const { makeDispatcher } = await import("@utopia/runtime/wasm/types");
    const d = makeDispatcher({ permissions: [], hostFunctions: table });
    await expect(d("readContacts", [])).rejects.toMatchObject({ kind: "permission" });
    await expect(d("constructor", [])).rejects.toMatchObject({ kind: "permission" });
    await expect(d("nope", [])).rejects.toMatchObject({ kind: "permission" });
    expect(grantedNames({ permissions: [], hostFunctions: table })).not.toContain("readContacts");
  });

  it("globalThis holds no host objects: no process, require, fetch, window, import", async () => {
    const sb = await make();
    expect(await sb.eval("['process','require','fetch','window','document','XMLHttpRequest','WebSocket','module','Buffer','setTimeout','importScripts'].filter((k) => typeof globalThis[k] !== 'undefined')")).toEqual([]);
    expect(await sb.eval("Object.getOwnPropertyNames(globalThis).includes('host')")).toBe(true);
    sb.dispose();
  });

  it("the Function constructor and prototype tricks reach only the realm", async () => {
    const sb = await make();
    expect(await sb.eval("typeof (function(){}).constructor('return typeof process')()")).toBe("string");
    expect(await sb.eval("(function(){}).constructor('return typeof process + typeof require + typeof fetch')()")).toBe("undefinedundefinedundefined");
    expect(await sb.eval("(0, eval)('typeof process')")).toBe("undefined");
    expect(await sb.eval("(function(){ return this })().process === undefined")).toBe(true);
    expect(await kind(sb.eval("import('node:fs')"))).not.toBe("ok");
    sb.dispose();
  });

  it("an infinite loop is interrupted by the CPU limit", async () => {
    const sb = await make([], { timeoutMs: 100 });
    const t = Date.now();
    expect(await kind(sb.eval("while (true) {}"))).toBe("timeout");
    expect(Date.now() - t).toBeLessThan(3000);
    sb.dispose();
    const sb2 = await make([], { timeoutMs: 100 });
    expect(await kind(sb2.eval("(async () => { await host.add(1,1); for(;;); })()"))).toBe("timeout");
    sb2.dispose();
  });

  it("a memory blowup fails safely", async () => {
    const sb = await make([], { memoryBytes: 2 << 20 });
    expect(await kind(sb.eval("const a = []; for(;;) a.push(new Array(10000).fill('x'.repeat(100)))"))).toBe("memory");
    expect(await kind(sb.eval("'x'.repeat(1e9)"))).not.toBe("ok");
    sb.dispose();
  });

  it("deep recursion hits the stack limit, not the host", async () => {
    const sb = await make();
    expect(await kind(sb.eval("(function f(){ return f() + 1 })()"))).toBe("script");
    sb.dispose();
  });

  it("a hung host call hits the wall-clock limit and the sandbox is disposed", async () => {
    const sb = await createSandbox({ permissions: [], hostFunctions: { hang: () => new Promise(() => {}) }, limits: { wallMs: 100 }, backend: "inline" });
    expect(await kind(sb.eval("host.hang()"))).toBe("timeout");
    expect(await kind(sb.eval("1"))).toBe("disposed");
  });

  it("a disposed sandbox refuses work", async () => {
    const sb = await make();
    sb.dispose(); sb.dispose();
    expect(await kind(sb.eval("1"))).toBe("disposed");
  });

  it("sandboxes are separate realms", async () => {
    const a = await make(); const b = await make();
    await a.eval("globalThis.leak = 42");
    expect(await b.eval("typeof leak")).toBe("undefined");
    a.dispose(); b.dispose();
  });
});

describe("worker protocol", () => {
  it("runs the same checks over a message channel (host permission checks stay on the main side)", async () => {
    const ch = new MessageChannel();
    const wrap = (p: MessagePort): Endpoint => { const ep: Endpoint = { postMessage: (m) => p.postMessage(m), onmessage: null }; p.onmessage = (e) => ep.onmessage?.({ data: e.data }); return ep; };
    const w = wrap(ch.port1); const m = wrap(ch.port2);
    serve(w);
    const o = { permissions: [], hostFunctions: table, limits: { timeoutMs: 100 } };
    const sb = await connect(m, o, grantedNames(o));
    expect(await sb.eval("host.add(4, 5)")).toBe(9);
    expect(await sb.eval("typeof host.readContacts")).toBe("undefined");
    expect(await kind(sb.eval("while(true){}"))).toBe("timeout");
    expect(await kind(sb.eval("1"))).toBe("ok");
    sb.dispose();
    expect(await kind(sb.eval("1"))).toBe("disposed");
    ch.port1.close(); ch.port2.close();
  });
});
