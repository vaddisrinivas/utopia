// A refused install leaves nothing behind that a later step can use: only what a step's own card showed is installed.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const habits = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
const { describeApp } = vi.hoisted(() => ({ describeApp: vi.fn() }));
vi.mock("@utopia/ai/describe", () => ({ describeApp }));
vi.mock("@utopia/ai/brain", () => ({ brain: () => ({ ai: { name: "fake" } }) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
await import("@utopia/runner/headless");
const { library } = await import("@utopia/device/device");
const { tools, asking, refused } = await import("@utopia/ai/agent");
const { leanTools } = await import("@utopia/ai/freehand");
const { registerTools } = await import("@utopia/runtime/toolhost");
const { runProgram } = await import("@utopia/runtime/wasm/program");
registerTools({ apps: () => [], group: () => undefined, run: () => null, js: runProgram });
const opts = { toolCallId: "t", messages: [] } as never;
let n = 0;
describeApp.mockImplementation(async () => ({ pkg: parsePackage({ ...habits, name: `Plant Log ${++n}`, utopia: { ...habits.utopia, id: "plant-log" } }), route: "/app/plant-log" }));

it("the one tool installs only what this run's own card showed", async () => {
  const t = leanTools().run, ask = t.needsApproval as (a: object, o: never) => PromiseLike<boolean>;
  await ask({ code: 'await make("a plant log")' }, opts); // shown, then refused: never run
  const code = "const d = 'a plant log'; await make(d)";
  await ask({ code: code + "; await edit('x','y',{remove:'z'})" }, opts);
  const r = (await t.execute!({ code }, opts)) as { text: string };
  expect(r.text).toMatch(/shown/);
  expect(library.get("plant-log")).toBeFalsy();
});

it("asking again builds and shows again", async () => {
  for (const name of ["make_app", "create_app"]) {
    const input = { description: name }, t = tools()[name], ask = t.needsApproval as (a: object, o: never) => PromiseLike<boolean>;
    await ask(input, opts);
    const first = asking(name, input);
    refused(name, input);
    expect(asking(name, input)).not.toBe(first);
    await ask(input, opts);
    expect(asking(name, input)).not.toBe(first);
  }
});
