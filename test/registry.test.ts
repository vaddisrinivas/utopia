// The action registry (packages/runtime/registry.ts): the typed list of callable actions every outside caller shares.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>() }));
vi.mock("../packages/device/device", () => ({ library: { get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()] } }));
vi.mock("../packages/runner/headless", () => ({ allowed: () => true, runHeadless: async () => ({ ok: true, text: "" }) }));
vi.mock("../packages/device/lock", () => ({ lockedApp: () => null }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });
const { actions, findAction, validate } = await import("../packages/runtime/registry");

// one surface with starting data, so shapeOf/typeOf can type the args
const surface = (dataModel: Record<string, unknown>) => ({ createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel, components: { root: { id: "root", component: "Column" } } } });
const tasks = {
  name: "Tasks", description: "", messages: [surface({ tasks: [], count: 0 })],
  utopia: {
    v: 1, id: "tasks", icon: "✅", lists: { tasks: { title: "text", due: "date", done: "bool" } },
    actions: {
      addTask: [{ add: "/tasks", value: { title: "${/$event/title}", due: { path: "/$event/due" } } }],
      clearDone: [{ each: { path: "/tasks" }, do: [{ remove: "/tasks", id: { path: "/$event/item/id" } }] }],
      snap: [{ native: "pickImage" }], // screen-only: never listed
    },
  },
};
const notes = { name: "Notes", description: "", messages: [surface({ notes: [] })], utopia: { v: 1, id: "notes", actions: { add: [{ add: "/notes", value: { text: "${/$event/body}" } }] } } };

beforeEach(() => {
  store.clear();
  mem.apps.clear();
  mem.apps.set("tasks", tasks);
  mem.apps.set("notes", notes);
});

describe("action registry", () => {
  it("lists every app's screen-free actions with typed args", () => {
    expect(actions()).toEqual([
      { app: "tasks", appName: "Tasks", icon: "✅", action: "addTask", name: "Add task", args: [{ name: "title", type: "text" }, { name: "due", type: "date" }] },
      { app: "tasks", appName: "Tasks", icon: "✅", action: "clearDone", name: "Clear done", args: [] },
      { app: "notes", appName: "Notes", icon: undefined, action: "add", name: "Add", args: [{ name: "body", type: "text" }] },
    ]);
  });

  it("filters to one app", () => {
    expect(actions("notes").map((a) => a.app)).toEqual(["notes"]);
    expect(actions("nope")).toEqual([]);
  });

  it("finds one action", () => {
    expect(findAction("tasks", "addTask")?.args).toEqual([{ name: "title", type: "text" }, { name: "due", type: "date" }]);
    expect(findAction("tasks", "snap")).toBeUndefined(); // screen-only
    expect(findAction("tasks", "nope")).toBeUndefined();
  });

  it("validates a caller's input: known args, coerced to type, empties dropped", () => {
    expect(validate("tasks", "addTask", { title: "Milk", due: "2026-12-09", junk: "x" })).toEqual({ title: "Milk", due: "2026-12-09" });
    expect(validate("tasks", "addTask", { title: "", due: null })).toEqual({});
    expect(validate("notes", "nope", {})).toBeNull();
  });

  it("coerces a text arg that lands in a number or bool field", () => {
    mem.apps.set("count", { name: "Count", description: "", messages: [surface({ tally: [] })], utopia: { v: 1, id: "count", lists: { tally: { n: "number", ok: "bool" } }, actions: { add: [{ add: "/tally", value: { n: { path: "/$event/n" }, ok: { path: "/$event/ok" } } }] } } });
    expect(findAction("count", "add")?.args).toEqual([{ name: "n", type: "number" }, { name: "ok", type: "bool" }]);
    expect(validate("count", "add", { n: "1,200", ok: "yes" })).toEqual({ n: 1200, ok: true });
  });
});
