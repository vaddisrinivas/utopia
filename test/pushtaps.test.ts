// Tapping a push (packages/native/pushTaps.ts): parsing a push's action link, opening an app, and — the point — running an action
// only when runlink's own consent (off by default) allows it. Mocks match runlink.test, plus a fake expo-notifications.
import { beforeEach, describe, expect, it, vi } from "vitest";

const plat = vi.hoisted(() => ({ OS: "ios" as string }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), runs: [] as unknown[][], lock: null as string | null, granted: true }));
const nt = vi.hoisted(() => ({ last: null as unknown, listener: null as ((r: unknown) => void) | null }));

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: plat })) }));
vi.mock("@utopia/device/device", () => ({ library: { get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()] } }));
vi.mock("@utopia/runner/headless", () => ({ allowed: () => mem.granted, runHeadless: async (...a: unknown[]) => (mem.runs.push(a.slice(0, 3).filter((x) => x !== undefined)), { ok: true, text: "Done" }) }));
vi.mock("@utopia/runtime/soloLock", () => ({ lockedApp: () => mem.lock }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {},
  getLastNotificationResponseAsync: vi.fn(async () => nt.last),
  addNotificationResponseReceivedListener: (f: (r: unknown) => void) => ((nt.listener = f), { remove: vi.fn() }),
}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) } });

const { linkToRun, startPushTaps } = await import("@utopia/native/pushTaps");
const { agree, setLinks } = await import("@utopia/runtime/runlink");
await import("@utopia/runtime/capabilities"); // runFromLink loads it on first use; a tap is flushed in one tick (ADR 0097: it no longer loads the mocked headless module with it)

const tasks = { name: "Tasks", utopia: { id: "tasks", actions: { clearDone: [{ each: { path: "/tasks" }, do: [{ remove: "/tasks", id: { path: "/$event/item/id" } }] }] } } };
const flush = () => new Promise((r) => setTimeout(r));
const resp = (data: unknown) => ({ notification: { request: { content: { data } } } });

beforeEach(() => {
  store.clear();
  plat.OS = "ios";
  mem.apps.clear();
  mem.apps.set("tasks", tasks);
  mem.runs.length = 0;
  mem.lock = null;
  mem.granted = true;
  nt.last = null;
  nt.listener = null;
});

describe("linkToRun", () => {
  it("parses a utopia:// and a web /run link, query as $event", () => {
    expect(linkToRun("utopia://run/tasks/clearDone?x=1")).toEqual({ app: "tasks", action: "clearDone", event: { x: "1" } });
    expect(linkToRun("https://apps.example.com/run/tasks/clearDone")).toEqual({ app: "tasks", action: "clearDone", event: {} });
  });
  it("returns null for anything that isn't a /run link", () => {
    for (const bad of [undefined, "", "utopia://open/tasks", "https://x.com/inbox", "notaurl", "utopia://run/tasks"]) expect(linkToRun(bad)).toBeNull();
  });
});

describe("startPushTaps", () => {
  it("opens the app a push names", async () => {
    const opened: string[] = [];
    startPushTaps((id) => opened.push(id));
    nt.listener!(resp({ open: "tasks" }));
    await Promise.resolve();
    expect(opened).toEqual(["tasks"]);
  });

  it("does NOT auto-run an action link until the app's links switch and the once-per-action yes are both given", async () => {
    const opened: string[] = [];
    const ran: { ok: boolean; text?: string }[] = [];
    startPushTaps((id) => opened.push(id), (r) => ran.push(r));

    nt.listener!(resp({ link: "utopia://run/tasks/clearDone" }));
    await flush();
    expect(mem.runs).toEqual([]); // consent off: nothing ran
    expect(opened).toEqual(["tasks"]); // opened the app instead, where the switch lives

    setLinks("tasks", true);
    agree("tasks", "clearDone");
    nt.listener!(resp({ link: "utopia://run/tasks/clearDone?id=7" }));
    await flush();
    expect(mem.runs).toEqual([["tasks", "clearDone", { id: "7" }]]);
    expect(ran).toEqual([{ ok: true, text: "Done" }]);
  });

  it("runs the push that cold-started the app (last response), consent given", async () => {
    setLinks("tasks", true);
    agree("tasks", "clearDone");
    nt.last = resp({ link: "utopia://run/tasks/clearDone" });
    startPushTaps(() => undefined);
    await flush(); await flush();
    expect(mem.runs).toEqual([["tasks", "clearDone", {}]]);
  });

  it("is a no-op on the web", () => {
    plat.OS = "web";
    const stop = startPushTaps(() => undefined);
    expect(nt.listener).toBeNull();
    stop();
  });
});
