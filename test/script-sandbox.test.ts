// The `script` op runs only in the QuickJS sandbox (ADR 0114): pure data in, JSON out, nothing of the host, bounded, no state kept.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { runJs } from "@utopia/tools/chef-g-p-jsrun";
import "./sandbox";
import { keptFiles } from "../scripts/lib/catalog";

const run = async (script: string, args: unknown = {}) => {
  const toasts: string[] = [];
  const pkg = { name: "S", description: "", utopia: { v: 1, id: "s", permissions: [], actions: { act: [{ script, args, into: "/out" }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { out: null }, components: [{ id: "root", component: "Text", text: "x" }] } }] } as unknown as UtopiaPackage;
  const rt = new AppRuntime(pkg, undefined, { toast: (m: string) => toasts.push(m) });
  await rt.onAction({ action: { name: "act", surfaceId: "home", sourceComponentId: "x", timestamp: "", context: {} } } as never);
  return { out: rt.data.out, said: toasts.join() };
};

const reach = `var d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Math.max), 'constructor');
  for (const F of Object.values(d)) if (typeof F === 'function') return F('return typeof process + "," + typeof fetch')();
  return 'none';`;

describe("script op", () => {
  it("reaches none of the host's constructors", async () => {
    expect((await run(reach)).out).toBe("undefined,undefined");
  });
  it("cannot change the host's built-ins", async () => {
    try {
      expect((await run("Array.prototype.__probe = 'x'; Object.prototype.__probe = 'x'; return 1;")).out).toBe(1);
      expect([([] as never as { __probe?: string }).__probe, ({} as { __probe?: string }).__probe]).toEqual([undefined, undefined]);
    } finally { delete (Array.prototype as never as { __probe?: string }).__probe; delete (Object.prototype as never as { __probe?: string }).__probe; }
  });
  it("shares no state between two runs", async () => {
    await run("globalThis.kept = 1; Math.kept = 1; return 1;");
    expect((await run("return typeof globalThis.kept + typeof Math.kept;")).out).toBe("undefinedundefined");
  });
  it("stops a runaway loop", async () => {
    const r = await run("while (true) {}");
    expect(r.said).toMatch(/ran over 2s and was stopped/);
    expect(r.out).toBeNull();
  }, 30_000);
  it("stops a huge allocation", async () => {
    const r = await run("var a = []; while (true) a.push(new Array(100000).fill(1));");
    expect(r.said).toMatch(/too much memory/);
    expect(r.out).toBeNull();
  }, 30_000);
  it("refuses an answer that isn't JSON", async () => {
    for (const body of ["return function () {};", "return undefined;", "return Promise.resolve(1);", "return 1n;", "var o = {}; o.o = o; return o;"]) {
      const r = await run(body);
      expect(r.said, body).toMatch(/script:/);
      expect(r.out, body).toBeNull();
    }
  });
});

describe("shipped scripts", () => {
  const found: { app: string; body: string; args: string[] }[] = [];
  const walk = (app: string, v: unknown) => {
    if (!v || typeof v !== "object") return;
    const o = v as { op?: string; body?: string; args?: object };
    if (o.op === "script") found.push({ app, body: o.body!, args: Object.keys(o.args ?? {}) });
    Object.values(v).forEach((x) => walk(app, x));
  };
  for (const f of keptFiles()) walk(f, JSON.parse(readFileSync(`apps/${f}`, "utf8")).utopia?.actions);

  // The old interpreter is the reference (the tools pack still ships it as the person's own playground).
  it("give the same answers as the interpreter did", async () => {
    expect(found.length).toBeGreaterThan(0);
    const { runScript } = await import("@utopia/runtime/wasm/script");
    const sample: Record<string, unknown> = { said: "lunch with Sam tomorrow at 1pm for 30 mins #work", text: "lunch with Sam tomorrow at 1pm for 30 mins #work", today: "2026-03-10", day: "2026-03-10", mins: 45, cals: [{ id: "1", name: "Work" }], things: [{ id: "t1", name: "Lunch box", x: 1, z: 1, room: "Kitchen" }], used: ["0", "1"], when: "webhook", then: "notify and add", you: { x: 1, z: 2 }, sel: "t1", geo: {} };
    for (const { app, body, args } of found)
      for (const input of [{}, Object.fromEntries(args.map((n) => [n, sample[n]]))]) {
        let old: string | undefined;
        const was = await runJs(`__done((function(){\n${body}\n})())`, { globals: { args: structuredClone(input), __done: (x: unknown) => void (old = JSON.stringify(x)) } });
        const now = runScript(body, input, 2000);
        if (was.error) await expect(now, app).rejects.toThrow();
        else expect(await now, app).toBe(old);
      }
  }, 60_000);
});

describe("no engine", () => {
  it("fails closed with a plain sentence", async () => {
    vi.resetModules();
    vi.doMock("@utopia/runtime/wasm/engine", () => ({ createEngine: async () => { throw new Error("gone"); } }));
    const { runScript } = await import("@utopia/runtime/wasm/script");
    await expect(runScript("return 1;", {}, 100)).rejects.toThrow("scripts can't run on this device: its sandbox is missing");
    vi.doUnmock("@utopia/runtime/wasm/engine");
  });
});

describe("run tool", async () => {
  const { runProgram } = await import("@utopia/runtime/wasm/program");

  it("reaches none of the host's constructors and cannot change its built-ins", async () => {
    const api = { apps: () => [{ id: "a" }] };
    try {
      const r = await runProgram(`var d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(apps), 'constructor');
        Array.prototype.__probe = 'x';
        const out = []; for (const F of Object.values(d)) if (typeof F === 'function') out.push(F('return typeof process + "," + typeof fetch')()); out.join()`, api);
      expect(r.value).toBe("undefined,undefined");
      expect((await runProgram("(await apps()).constructor.constructor('return typeof process')()", api)).value).toBe("undefined");
      expect(([] as never as { __probe?: string }).__probe).toBeUndefined();
      expect((await runProgram("typeof [].__probe", api)).value).toBe("undefined");
    } finally { delete (Array.prototype as never as { __probe?: string }).__probe; }
  });
  it("awaits the host, keeps console lines and the last value, and finishes calls left un-awaited", async () => {
    let added = 0;
    const api = { add: async (n: number) => { await new Promise((r) => setTimeout(r, 20)); return (added += n); }, no: () => { throw new Error("needs a tap"); } };
    expect(await runProgram("console.log('a', {b:1}); const x = await add(2); x + 1", api)).toEqual({ output: ['a {"b":1}'], value: "3" });
    await runProgram("add(5); 1", api);
    expect(added).toBe(7);
    const failed = await runProgram("console.log('before'); await no()", api);
    expect([failed.output, failed.error?.message]).toEqual([["before"], "needs a tap"]);
  });
  it("stops a runaway loop, before and after an await, and a huge allocation", async () => {
    const api = { one: () => 1 }, fast = { timeoutMs: 300, wallMs: 20_000 };
    for (const code of ["while (true) {}", "await one(); while (true) {}"]) expect((await runProgram(code, api, fast)).error?.message, code).toMatch(/CPU limit|interrupted/);
    expect((await runProgram("const a = []; while (true) a.push(new Array(100000).fill(1))", api)).error?.message).toMatch(/memory/i);
  }, 30_000);
});

describe("the code tool", () => {
  it("runs for the person, never for an app that lists it", async () => {
    const { mayCall } = await import("@utopia/native/toolUses");
    const app = { name: "A", utopia: { id: "a", uses: ["javascript-playground"] } } as never;
    expect(mayCall("a", "javascript-playground", app)).toMatch(/script step/);
  });
});

it("on a phone code is refused the first time too, before the native sandbox is loaded", async () => {
  const { runProgram } = await import("@utopia/runtime/wasm/program");
  vi.stubGlobal("navigator", { product: "ReactNative" });
  try { expect(JSON.stringify(await runProgram("1 + 1", {}))).toContain("on phones yet"); } finally { vi.unstubAllGlobals(); }
});
