import { describe, expect, it } from "vitest";
import { AppRuntime } from "@utopia/runtime/runtime";
import { lint, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
import { registerTools } from "@utopia/runtime/toolhost";
import { answer, bridgedPage } from "@utopia/runtime/bridge";
import { runScript } from "@utopia/runtime/wasm/script";

const ev = (name: string, context = {}) => ({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } }) as never;
const make = (utopia: Record<string, unknown>, data: Record<string, unknown> = {}, host = {}) => {
  const toasts: string[] = [];
  const pkg = {
    name: "L", description: "",
    utopia: { v: 1, id: "l", permissions: [], ...utopia },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 0, ...data }, components: [{ id: "root", component: "Button", child: "t", action: { event: { name: "act" } } }, { id: "t", component: "Text", text: "x" }] } }],
  } as unknown as UtopiaPackage;
  return { pkg, rt: new AppRuntime(pkg, undefined, { toast: (m) => toasts.push(m), ...host }), toasts };
};

describe("utopia.functions", () => {
  const functions = { double: { params: ["x"], body: { "@call": "add", args: { a: { "@path": "/$arg/x" }, b: { "@path": "/$arg/x" } } } }, quad: { params: ["x"], body: { "@call": "double", args: { x: { "@call": "double", args: { x: { "@path": "/$arg/x" } } } } } }, loop: { params: [], body: { "@call": "loop", args: {} } } };
  it("are called like built-ins, in computed values and actions, and nest", async () => {
    const { rt } = make({ functions, computed: { "/d": { "@call": "double", args: { x: { "@path": "/n" } } } }, actions: { act: [{ set: "/q", to: { "@call": "quad", args: { x: 3 } } }, { set: "/n", to: 5 }] } }, { q: 0 });
    expect(rt.data.d).toBe(0);
    await rt.onAction(ev("act"));
    expect(rt.data.q).toBe(12);
    expect(rt.data.d).toBe(10);
  });
  it("can't shadow a built-in, and a runaway recursion stops", async () => {
    const { rt, toasts } = make({ functions: { ...functions, add: { params: [], body: 99 } }, actions: { act: [{ set: "/q", to: { "@call": "loop", args: {} } }] } }, { q: 0 });
    await rt.onAction(ev("act"));
    expect(toasts.join()).toMatch(/too deep/);
    expect(rt.data.q).toBe(0);
    expect(check({ ...rt.pkg, utopia: { ...rt.pkg.utopia, functions: { add: { body: 1 }, "a b": { body: 1 }, noBody: {} } } } as never).join("\n")).toMatch(/built-in/);
  });
});

describe("call", () => {
  it("runs another action with arguments, and refuses a loop that is too deep", async () => {
    const { rt, toasts } = make({ actions: { act: [{ call: "bump", args: { by: 4 } }, { call: "bump", args: { by: 1 } }], bump: [{ inc: "/n", by: { "@path": "/$event/by" } }], spin: [{ call: "spin" }] } });
    await rt.onAction(ev("act"));
    expect(rt.data.n).toBe(5);
    await rt.onAction(ev("spin"));
    expect(toasts.at(-1)).toMatch(/deep/);
  });
  it("lint flags an unknown action, and counts a called one as triggered", () => {
    const { pkg } = make({ actions: { act: [{ call: "bump" }, { call: "nope" }], bump: [{ inc: "/n" }] } });
    expect(check(pkg)).toEqual([]);
    const l = lint(pkg).join("\n");
    expect(l).toMatch(/isn't one of its actions/);
    expect(l).not.toMatch(/bump: no button/);
  });
});

describe("script", () => {
  registerTools({ apps: () => [], group: () => undefined, run: () => null, script: runScript });
  const act = (code: string, extra = {}) => make({ actions: { act: [{ script: code, args: { list: [3, 1, 2] }, into: "/out", ...extra }] } }, { out: null });
  it("runs sandboxed JS on its args and writes the JSON result", async () => {
    const { rt } = act("return { sorted: args.list.slice().sort(), n: args.list.length };");
    await rt.onAction(ev("act"));
    expect(rt.data.out).toEqual({ sorted: [1, 2, 3], n: 3 });
  });
  it("has no network, no device, and can't escape", async () => {
    for (const code of ["return typeof fetch + typeof process + typeof require + typeof window;", "return (() => {}).constructor('return typeof process')();", "return globalThis.fetch;"]) {
      const { rt, toasts } = act(code);
      await rt.onAction(ev("act"));
      if (code.startsWith("return typeof")) expect(rt.data.out).toBe("undefinedundefinedundefinedundefined");
      else if (code.includes("constructor")) expect(rt.data.out).toBe("undefined"); // the realm's own Function: it sees only the realm
      else { expect(rt.data.out ?? null).toBeNull(); expect(toasts.length).toBe(1); }
    }
  });
  it("is bounded in time and in size, and fails without changing data", async () => {
    const slow = act("while (true) {}");
    await slow.rt.onAction(ev("act"));
    expect(slow.toasts.join()).toMatch(/script/);
    const big = act("return 'x'.repeat(70000);");
    await big.rt.onAction(ev("act"));
    expect(big.toasts.join()).toMatch(/over 64 KB/);
    expect(big.rt.data.out ?? null).toBeNull();
    const none = act("var a = 1;");
    await none.rt.onAction(ev("act"));
    expect(none.toasts.join()).toMatch(/must return a value/);
  }, 30_000);
  it("check wants JavaScript and a place to put the answer", () => {
    expect(check(act("return 1;", { into: undefined }).pkg).join()).toMatch(/into/);
    expect(check(act("return 1;").pkg)).toEqual([]);
  });
});

describe("embed bridge", () => {
  const { rt } = make({ permissions: ["web"], hosts: ["example.com"], actions: { add: [{ inc: "/n", by: { "@path": "/$event/by" } }] } }, { doc: { a: [1, { b: "é" }] } }, { native: async (k: string, a: unknown) => ({ k, a }) });
  const ask = async (m: object) => JSON.parse((await answer(rt, JSON.stringify({ utopia: 1, ...m })))!);
  it("round-trips a JSON value through set and get", async () => {
    const v = { blocks: [{ type: "text", n: 1.5, deep: { ok: true, none: null } }], s: "a\"b\n" };
    expect(await ask({ id: 1, op: "set", path: "/saved", value: v })).toMatchObject({ id: 1, ok: true });
    expect(await ask({ id: 2, op: "get", path: "/saved" })).toEqual({ utopia: 1, id: 2, ok: true, value: v });
  });
  it("runs the app's actions with arguments and natives through the app's host", async () => {
    await ask({ id: 3, op: "run", name: "add", args: { by: 7 } });
    expect(rt.data.n).toBe(7);
    expect((await ask({ id: 4, op: "run", name: "nope" })).ok).toBe(false);
    expect((await ask({ id: 5, op: "native", kind: "haptic", args: { a: 1 } })).value).toEqual({ k: "haptic", a: { a: 1 } });
  });
  it("refuses read-only mounts, bad paths and unknown requests; ignores what isn't a bridge message", async () => {
    expect((await ask({ id: 6, op: "set", path: "/$apps/x", value: 1 })).ok).toBe(false);
    expect((await ask({ id: 7, op: "get", path: "nope" })).ok).toBe(false);
    expect((await ask({ id: 8, op: "eval" })).ok).toBe(false);
    expect(await answer(rt, "hello")).toBeNull();
    expect(await answer(rt, { utopia: 2 })).toBeNull();
    expect(JSON.parse((await answer(null, JSON.stringify({ utopia: 1, id: 9, op: "get", path: "/n" })))!).ok).toBe(false);
  });
  it("wraps the page in a lockdown policy and the client", () => {
    const doc = bridgedPage("<p>hi</p>");
    expect(doc).toContain("default-src 'none'");
    expect(doc).not.toMatch(/connect-src/);
    expect(doc).toContain("window.utopia=");
    expect(doc.endsWith("<p>hi</p>")).toBe(true);
  });
});
