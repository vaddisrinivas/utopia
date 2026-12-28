// A live status (liveStart, liveUpdate, liveEnd) after Utopia was restarted on an iPhone, and in a browser that refuses `new Notification`.
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ OS: "ios", on: new Map<string, string>(), ids: 0 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { get OS() { return h.OS; }, select: () => undefined } }));
vi.mock("@utopia/native/liveLayout", () => {
  const act = (id: string) => ({ getId: () => id, update: async (p: { title: string }) => void h.on.set(id, p.title), end: async () => void h.on.delete(id) });
  return { liveFactory: () => ({ start: (p: { title: string }) => { const id = `a${++h.ids}`; h.on.set(id, p.title); return act(id); }, getInstances: () => [...h.on.keys()].map(act) }) };
});
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
/** The module as a start of Utopia has it: nothing in memory. */
const fresh = async () => { vi.resetModules(); return import("@utopia/native/live"); };
const call = (a: object) => ({ kind: "", args: a, a, text: "", web: h.OS === "web", app: "t" }) as never;
beforeEach(() => { store.clear(); h.on.clear(); h.OS = "ios"; });

it("iPhone, after a restart: an update changes the one on the lock screen, and an end takes it away", async () => {
  await (await fresh()).ops.liveStart(call({ id: "tea", title: "Tea" }));
  await (await fresh()).ops.liveUpdate(call({ id: "tea", title: "Tea is ready" }));
  expect([...h.on.values()]).toEqual(["Tea is ready"]);
  expect(await (await fresh()).ops.liveEnd(call({ id: "tea" }))).toBe(true);
  expect([...h.on.values()]).toEqual([]);
});
it("iPhone, after a restart: starting the same id again leaves one, and one swiped away isn't brought back", async () => {
  await (await fresh()).ops.liveStart(call({ title: "One" })); await (await fresh()).ops.liveStart(call({ title: "Two" }));
  expect([...h.on.values()]).toEqual(["Two"]);
  h.on.clear(); await (await fresh()).again("t");
  expect(h.on.size).toBe(0);
});
it("a browser with a service worker shows it there, and closes it by its tag", async () => {
  h.OS = "web"; const shown: string[] = [], close = vi.fn();
  vi.stubGlobal("Notification", class { static permission = "granted"; constructor() { throw new TypeError("Illegal constructor"); } });
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ showNotification: async (t: string) => void shown.push(t), getNotifications: async (o: object) => (expect(o).toEqual({ tag: "t:live" }), [{ close }]) }) } });
  const live = await fresh();
  await live.ops.liveStart(call({ title: "Tea" })); await live.ops.liveEnd(call({}));
  expect(shown).toEqual(["Tea"]); expect(close).toHaveBeenCalledOnce();
  await live.ops.liveStart(call({ title: "Tea" })); await (await fresh()).ops.liveEnd(call({})); // the page was loaded again in between
  expect(close).toHaveBeenCalledTimes(2); vi.unstubAllGlobals();
});
