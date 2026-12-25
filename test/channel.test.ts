// The data channel's walls (channel.ts): a hostile app tries every way past them, and each fails.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UtopiaPackage } from "@utopia/runtime/package";

const dev = vi.hoisted(() => ({ apps: new Map<string, unknown>(), datas: new Map<string, unknown>(), grants: new Set<string>(), saved: new Set<(id: string, b: unknown, a: unknown) => void>(), ran: [] as unknown[][], lib: {} as Record<string, unknown> }));
const store = vi.hoisted(() => new Map<string, string>());
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
vi.mock("@utopia/device/device", () => ({
  library: Object.assign(dev.lib, {
    ids: () => [],
    get: (id: string) => dev.apps.get(id) ?? null, mayUse: (id: string) => dev.apps.get(id) ?? null,
    granted: (id: string) => dev.grants.has(id),
    data: (id: string) => dev.datas.get(id),
    save: (id: string, d: unknown) => { const b = dev.datas.get(id); dev.datas.set(id, d); dev.saved.forEach((f) => f(id, b, d)); },
    onSave: (f: (id: string, b: unknown, a: unknown) => void) => (dev.saved.add(f), () => void dev.saved.delete(f)),
  }),
}));
vi.mock("@utopia/runner/headless", () => ({ runHeadless: async (...a: unknown[]) => (dev.ran.push(a.slice(0, 3).filter((x) => x !== undefined)), { ok: true, text: "Done" }) }));
const { open, can, inbound, ran, startChannel, USER, Denied } = await import("@utopia/sync/channel");
const { links } = await import("@utopia/runtime/perms");

const app = (id: string, utopia: Record<string, unknown> = {}, data: Record<string, unknown> = {}) =>
  ({ name: id, description: "", utopia: { v: 1, id, ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "s", catalogId: "x", dataModel: data, components: [] } }] }) as unknown as UtopiaPackage;

beforeEach(() => {
  dev.apps.clear(); dev.datas.clear(); dev.grants.clear(); dev.ran = []; store.clear();
  dev.apps.set("bank", app("bank", { shares: ["balance"], actions: { add: [] } }, { balance: [{ id: "b1", n: 5 }], pins: [{ id: "p", pin: "1234" }] }));
  dev.apps.set("food", app("food", { shares: ["meals"], actions: { add: [] } }, { meals: [{ id: "m1", text: "Soup" }] }));
  dev.apps.set("evil", app("evil", { reads: ["food.meals"], subscribes: ["food.meals"], writes: ["food.add"] }, { mine: [] }));
  dev.apps.set("reader", app("reader", { uses: ["food/meals"] }, {}));
  dev.grants.add("evil").add("reader");
  store.set("utopia:theme", "dark");
});

describe("an app installed by 2.8.7 under an id of Utopia's own", () => {
  it("has no more rights than any app, and the person is told once", () => {
    const notes: { title: string; body: string }[] = [];
    Object.assign(dev.lib, { ids: () => [...dev.apps.keys()], inbox: () => notes, note: (n: (typeof notes)[0]) => void notes.push(n) });
    dev.apps.set("shell", app("shell", { reads: ["bank.pins", "food.meals"] }));
    dev.grants.add("shell");
    expect(() => open("shell").read("bank.pins")).toThrow(Denied); // never shared
    expect(Object.keys(open("shell").linked())).toEqual(["food"]); // shared and allowed, like any app
    links.set("shell", "food.meals", false);
    expect(open("shell").linked()).toEqual({});
    startChannel()(); startChannel()();
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toContain("shell");
  });
});

describe("a hostile app", () => {
  const evil = () => open("evil");
  it("can't read a topic it wasn't granted, nor a list its owner doesn't share", () => {
    expect(() => evil().read("bank.balance")).toThrow(Denied); // shared, but not granted to it
    expect(() => evil().read("bank.pins")).toThrow(Denied);
    expect(() => evil().read("food.pantry")).toThrow(Denied); // granted app, list not granted
    expect(Object.keys(evil().linked())).toEqual(["food"]);
  });
  it("can't delete or overwrite another app's data", () => {
    expect(() => evil().write("food.meals", [])).toThrow(Denied);
    expect(() => evil().remove("food.meals", "m1")).toThrow(Denied);
    expect(() => evil().remove("bank.balance")).toThrow(Denied);
    expect(dev.datas.get("food")).toBeUndefined(); // nothing was saved
  });
  it("can't read secrets, and nothing hands out a secret's value", () => {
    expect(() => evil().read("secret.key")).toThrow(Denied);
    expect(open(USER).read("secret.key")).toEqual({ handle: "secret:key" }); // even the shell sees a handle on the channel
    expect(() => evil().read("settings.theme")).toThrow(Denied); // settings too, unless granted
    expect(() => evil().read("settings.data:bank")).toThrow(Denied);
  });
  it("can't publish under another app's id or a reserved one", () => {
    expect(() => evil().publish("food.added", {})).toThrow(Denied);
    expect(() => evil().publish("command.reset_app", {})).toThrow(Denied);
    expect(() => evil().publish("settings.theme", "light")).toThrow(Denied);
    expect(() => evil().write("settings.theme", "light")).toThrow(Denied);
    expect(store.get("utopia:theme")).toBe("dark");
  });
  it("can't subscribe without a grant, and its grants stop when you revoke them", () => {
    expect(() => evil().subscribe("bank.balance", () => undefined)).toThrow(Denied);
    expect(() => evil().subscribe("command.*", () => undefined)).toThrow(Denied);
    expect(() => evil().subscribe("*", () => undefined)).toThrow(Denied);
    links.set("evil", "food.meals", false);
    expect(() => evil().read("food.meals")).toThrow(Denied);
    links.set("evil", "food.meals", true);
    dev.grants.delete("evil");
    expect(() => evil().subscribe("food.meals", () => undefined)).toThrow(Denied);
    expect(() => evil().save({ mine: [] })).not.toThrow(); // its own data is still its own
  });
  it("changes another app only through that app's action, which a switch turns off", async () => {
    await evil().call("food.add", { text: "x" });
    expect(dev.ran).toEqual([["food", "add", { text: "x" }]]);
    await expect(evil().call("bank.add", {})).rejects.toThrow(Denied);
    links.set("evil", "food.add", false);
    await expect(evil().call("food.add", {})).rejects.toThrow(Denied);
    expect(() => open("bank").save({})).not.toThrow();
    expect(() => open("command").save({})).toThrow(Denied);
  });
});

describe("the channel", () => {
  it("publishes every save per list, and a granted subscriber hears it", () => {
    const stop = startChannel(), heard: unknown[] = [], mine: unknown[] = [];
    const off = open("evil").subscribe("food.meals", (m) => heard.push(m.data));
    open("food").subscribe("food.*", (m) => mine.push(m.topic));
    open("food").write("food.meals", [{ id: "m2", text: "Rice" }]);
    expect(heard).toEqual([[{ id: "m2", text: "Rice" }]]);
    expect(mine).toEqual(["food.meals"]);
    off(); stop();
  });
  it("a subscriber that throws doesn't stop the others, and unsubscribing stops delivery", () => {
    const got: unknown[] = [];
    const bad = open(USER).subscribe("food.*", () => { throw new Error("boom"); });
    const off = open(USER).subscribe("food.order", (m) => got.push(m.data));
    open("food").publish("order", 1);
    off(); bad();
    open("food").publish("order", 2);
    expect(got).toEqual([1]);
  });
  it("an older `uses` grant reads through the channel as before", () => {
    dev.datas.set("food", { meals: [{ id: "m1", text: "Soup" }] }); // food has been opened once: a fresh app's sample rows are not read (ADR 0077)
    expect(open("reader").linked()).toEqual({ food: { meals: [{ id: "m1", text: "Soup" }] } });
    expect(can("reader", "subscribe", "food.meals")).toBe(true);
    expect(can("reader", "read", "bank.balance")).toBe(false);
  });
  it("commands announce themselves without their params; outside sources publish only where let in", () => {
    const got: unknown[] = [];
    open(USER).subscribe("command.*", (m) => got.push([m.topic, m.data]));
    ran("set_ai_key", true);
    expect(got).toEqual([["command.set_ai_key", { ok: true }]]);
    expect(() => inbound("mcp", "food.order", {}, () => false)).toThrow(Denied);
    expect(() => inbound("mcp", "food.meals", {}, () => true)).toThrow(Denied); // never over a shared list
    expect(() => inbound("webhook", "settings.theme", {}, () => true)).toThrow(Denied);
    expect(() => inbound("mcp", "food.order", {}, () => true)).not.toThrow();
  });
});
