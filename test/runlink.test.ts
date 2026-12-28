// Action links (packages/runtime/runlink.ts): parsing, the per-app switch, the first-run question, refusals, and the list of callable actions.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" } })) }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), runs: [] as unknown[][], lock: null as string | null, granted: true }));
vi.mock("@utopia/device/device", () => ({ library: { get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()] } }));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => mem.granted, runHeadless: async (...a: unknown[]) => (mem.runs.push(a.slice(0, 3).filter((x) => x !== undefined)), { ok: true, text: "Done" }) }));
vi.mock("@utopia/runtime/soloLock", () => ({ lockedApp: () => mem.lock }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });
const { agree, asked, callable, linksOn, refuse, runFromLink, runLink, setLinks } = await import("@utopia/runtime/runlink");

const tasks = {
  name: "Tasks", utopia: { id: "tasks", actions: {
    addTask: [{ add: "/tasks", value: { title: "${/$event/title}", due: { path: "/$event/due" } } }],
    clearDone: [{ each: { path: "/tasks" }, do: [{ remove: "/tasks", id: { path: "/$event/item/id" } }] }],
    snap: [{ native: "pickImage" }],
  } },
};
const link = (action: string, event = {}) => ({ app: "tasks", action, event });

beforeEach(() => {
  store.clear();
  mem.apps.clear();
  mem.apps.set("tasks", tasks);
  mem.runs.length = 0;
  mem.lock = null;
  mem.granted = true;
});

describe("action links", () => {
  it("parses the route's app and action, the query as $event", () => {
    expect(runLink(["tasks", "addTask"], { title: "Milk", due: ["2026-12-09", "x"] })).toEqual({ app: "tasks", action: "addTask", event: { title: "Milk", due: "2026-12-09" } });
    expect(runLink("tasks/addTask", {})).toEqual({ app: "tasks", action: "addTask", event: {} });
    for (const bad of [undefined, [], ["tasks"], ["tasks", "addTask", "more"], ["Tasks!", "addTask"], ["tasks", "add task"]]) expect(runLink(bad, {})).toBeNull();
  });

  it("doesn't list an action that calls one that needs the screen", () => {
    mem.apps.set("tasks", { ...tasks, utopia: { ...tasks.utopia, actions: { ...tasks.utopia.actions, both: [{ call: "both" }, { if: true, then: [{ call: "snap" }] }], fine: [{ call: "addTask" }] } } });
    expect(callable().map((c) => c.action)).toEqual(["addTask", "clearDone", "fine"]);
  });
  it("lists each app's actions that need no screen, with the $event fields they read", () => {
    expect(callable()).toEqual([
      { app: "tasks", appName: "Tasks", action: "addTask", name: "Add task", args: ["title", "due"] },
      { app: "tasks", appName: "Tasks", action: "clearDone", name: "Clear done", args: [] },
    ]);
  });

  it("refuses until the app's switch is on, then asks once per action", async () => {
    expect(linksOn("tasks")).toBe(false);
    expect(refuse(link("addTask"))).toMatch(/doesn't let links run its actions/);
    setLinks("tasks", true);
    expect(refuse(link("addTask"))).toBe("ask");
    expect(await runFromLink(link("addTask"))).toEqual({ ok: false, text: "Not run: say yes first." });
    expect(mem.runs).toEqual([]);
    agree("tasks", "addTask");
    expect(asked("tasks", "addTask")).toBe(true);
    expect(refuse(link("clearDone"))).toBe("ask"); // each action asks for itself
    expect(await runFromLink(link("addTask", { title: "Milk" }))).toEqual({ ok: true, text: "Done" });
    expect(mem.runs).toEqual([["tasks", "addTask", { title: "Milk" }]]);
    setLinks("tasks", false);
    expect(refuse(link("addTask"))).toMatch(/doesn't let links/);
  });

  it("refuses an unknown app or action, one that needs the screen, a framed page, another app while locked, and an app not allowed yet", () => {
    setLinks("tasks", true);
    agree("tasks", "addTask");
    expect(refuse({ app: "nope", action: "x", event: {} })).toBe("No app nope here.");
    expect(refuse(link("deleteAll"))).toBe("Tasks has no action deleteAll a link can run.");
    expect(refuse(link("snap"))).toBe("Tasks has no action snap a link can run.");
    expect(refuse(link("addTask"), true)).toMatch(/inside another page/);
    mem.lock = "notes";
    expect(refuse(link("addTask"))).toMatch(/one app only/);
    mem.lock = "tasks";
    expect(refuse(link("addTask"))).toBe("");
    mem.granted = false;
    expect(refuse(link("addTask"))).toMatch(/isn't allowed yet/);
  });
});
