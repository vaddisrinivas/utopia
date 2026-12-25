// ADR 0172: orders between one's own devices, over a relay on this machine, a storage for each device. What an erase empties is test/device-erase.test.ts.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { daysPass } from "./support/days";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const erased = vi.hoisted(() => ({ anew: () => undefined as void, left: [] as string[], unlock: true, calls: 0, online: true }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", async (orig) => ({ ...(await orig<object>()), secret: (n: string) => globalThis.localStorage.getItem(`secret:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`secret:${n}`, v) : globalThis.localStorage.removeItem(`secret:${n}`)) }));
vi.mock("@utopia/sync/applock", async (orig) => ({ ...(await orig<object>()), canCheck: async () => erased.unlock, check: async () => true }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => erased.anew(), isRunningInExpoGo: () => false }));
vi.mock("@utopia/native/erase", () => ({ eraseAll: async () => { erased.calls++; if (!erased.left.length) for (const k of [...store.keys()]) if (k !== "utopia:packet") store.delete(k); if (!erased.left.length) store.set("utopia:erased", "1"); return erased.left; } }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
const on = (d: string) => { setHardware({ name: d }); return (store = disks.get(d) ?? disks.set(d, new Map()).get(d)!); };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.setConfig({ testTimeout: 90_000 });
const { library } = await import("@utopia/device/device");
const { setHardware } = await import("@utopia/runtime/descriptor");
const { approveDevice, answerMatch, answerRemoval, asks, info, joining, removeDevice, turnOn } = await import("@utopia/sync/devicesync");
const { eraseToo, giveOrder, keepMine, orderOn, removedWithOrder, sendPacket } = await import("@utopia/device/orderRounds");
const { heldGroups, lookInside } = await import("@utopia/sync/hold");
const { heldBy } = await import("@utopia/net/rules");
library.syncSoon = (() => undefined) as never;

const DAY = 864e5, real = globalThis.fetch;
let relay = "", server: { close(): void }, n = 0;
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-orders-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
beforeEach(() => { Object.assign(erased, { left: [], unlock: true, calls: 0 }); disks.clear(); vi.stubGlobal("fetch", (...a: Parameters<typeof fetch>) => (erased.online ? real(...a) : Promise.reject(new TypeError("fetch failed")))); erased.online = true; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const cfg = () => library.syncConfig()!;
/** What a round of the regular sync does on this device; "" when it went through, else what it said. */
const go = async (d: string) => { on(d); return Promise.race([library.sync().then(() => "", (e: Error) => e.message), new Promise<string>((ok) => (erased.anew = () => ok("anew")))]); }; // the regular sync itself: nothing here calls the orders by hand, so a lost connection in device.ts turns this file red
const app = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Column", children: [] }] } }] } as never);
const write = (d: string, ...text: string[]) => { on(d); if (!library.get("notes")) library.install(app("notes")); library.save("notes", { items: text.map((t) => ({ id: t, text: t })) }); };
const id = (d: string) => (on(d), info(cfg()).me);
/** `names`: devices that all know each other; the first turned device keys on. */
async function family(...names: string[]) {
  const code = `orders-test-code-${++n}`, [first, ...rest] = names as [string, ...string[]], ids: Record<string, string> = {};
  on(first); library.setSync({ relay, code }); write(first, "one");
  await turnOn(cfg(), first, () => library.syncRelay());
  for (const d of rest) {
    on(d); library.setSync({ relay, code }); await go(d);
    on(first); const ask = (await asks(cfg()))[0]!; await approveDevice(cfg(), ask.id);
    await go(d); on(d); await answerMatch(cfg(), "yes", async () => undefined);
    expect(await go(d)).toBe("");
  }
  for (const d of [...names, ...names]) expect(await go(d)).toBe("");
  for (const d of names) ids[d] = id(d);
  return ids;
}
const order = async (by: string, to: string, what: "lock" | "unlock" | "erase") => { on(by); return giveOrder(to, what); };
const sees = (d: string, to: string) => { on(d); return orderOn(to); };
const LOCKED = expect.stringContaining("This device is locked");

describe("lock and unlock", () => {
  it("a device removed without an erase isn't listed as waiting for one, whatever was ordered before", async () => {
    const f = await family("Mac", "Phone", "Tablet");
    await order("Mac", f.Phone!, "lock"); await go("Phone"); await order("Mac", f.Phone!, "unlock"); await go("Phone"); await go("Mac");
    on("Mac"); await removeDevice(cfg(), f.Phone!, undefined, Object.values(f)); await go("Mac");
    on("Mac"); expect(info(cfg()).devices.map((d) => d.name)).not.toContain("Phone"); expect(removedWithOrder()).toEqual([]);
  });
  it("the device locks before it sends or takes anything, says so, and opens again from any other device", async () => {
    const f = await family("Mac", "Phone", "Tablet");
    write("Phone", "one", "unsent");
    await order("Mac", f.Phone!, "lock");
    expect(sees("Mac", f.Phone!)).toMatchObject({ what: "lock", did: "" });
    expect(await go("Phone")).toEqual(LOCKED);
    expect(heldBy()).toMatchObject({ by: expect.any(String) });
    await go("Tablet"); on("Tablet"); expect(JSON.stringify(library.data("notes"))).not.toContain("unsent");
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ what: "lock", did: "locked" });
    await go("Tablet"); await order("Tablet", f.Phone!, "unlock");
    expect(await go("Phone")).toBe(""); expect(heldBy()).toBeNull();
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ what: "unlock", did: "opened" });
    on("Mac"); expect(JSON.stringify(library.data("notes"))).toContain("unsent"); // a lock drops nothing
  });
  it("two that lock each other without knowing it: both stay open and both are told, once", async () => {
    const f = await family("Mac", "Phone"); on("Phone"); const mine = store.get("utopia:orders"), list = store.get("utopia:deviceKeys");
    await order("Mac", f.Phone!, "lock"); on("Phone"); expect([store.get("utopia:orders"), store.get("utopia:deviceKeys")]).toEqual([mine, list]);
    const { nextOrder } = await import("@utopia/device/orders"), { giveOrders, keep } = await import("@utopia/sync/devicesync"), { tokSecret } = await import("@utopia/sync/keybox"), st = keep.get()!; await giveOrders(cfg(), () => [nextOrder([], { by: { id: st.id, name: "Phone" }, to: f.Mac!, what: "lock", at: Date.now() }, 0, tokSecret(st.secret)) as never]);
    for (const [d, other] of [["Phone", "Mac"], ["Mac", "Phone"], ["Phone", "Mac"], ["Mac", "Phone"]] as const) { expect(await go(d)).toBe(""); expect(heldBy()).toBeNull(); expect(library.inbox().filter((n) => n.title === `${other} and this device locked each other`)).toHaveLength(1); }
  });
  it("stays locked with no relay to ask, and a locked device gives no order", async () => {
    const f = await family("Mac", "Phone");
    await order("Mac", f.Phone!, "lock"); await go("Phone");
    erased.online = false; expect(await go("Phone")).toEqual(LOCKED); erased.online = true;
    await expect(order("Phone", f.Mac!, "lock")).rejects.toThrow("locked from another one");
  });
  it("the highest number seen outlives the list: the next order is above it", async () => {
    const f = await family("Mac", "Phone"), a = await order("Mac", f.Phone!, "lock"); await go("Phone");
    const kept = JSON.parse(store.get("utopia:orders")!) as { top: number }; expect(kept.top).toBe(a.n);
    expect((await order("Mac", f.Phone!, "unlock")).n).toBeGreaterThan(a.n);
  });
});

describe("erase", () => {
  it("erased only once the device said so itself; what it had not sent waits on the others", async () => {
    const f = await family("Mac", "Phone");
    write("Phone", "one", "never sent");
    await order("Mac", f.Phone!, "erase");
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ what: "erase", did: "" });
    expect(await go("Phone")).toBe("anew"); expect(erased.calls).toBe(1);
    expect([...disks.get("Phone")!.keys()]).toEqual(["utopia:erased"]); // only the mark by which the next start says so
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ did: "erased", lost: 0 });
    expect(JSON.stringify(heldGroups().flatMap((g) => lookInside(g.id)))).toContain("never sent");
    expect(JSON.stringify(library.data("notes"))).not.toContain("never sent"); // it waits for a yes
  });
  it("what is left is told by name, and it is not called erased; it goes on later", async () => {
    const f = await family("Mac", "Phone");
    await order("Mac", f.Phone!, "erase"); erased.left = ["keys"];
    await go("Phone"); expect(disks.get("Phone")!.has("utopia:packet")).toBe(true);
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ did: "left", left: ["keys"] });
    on("Phone"); await sendPacket();
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ did: "erased" });
  });
  it("offline right after erasing: the packet stays, sealed, and goes at the next connection", async () => {
    const f = await family("Mac", "Phone");
    write("Phone", "one", "never sent"); await order("Mac", f.Phone!, "erase");
    const { eraseAll } = await import("@utopia/native/erase"); expect(eraseAll).toBeDefined();
    const was = globalThis.fetch; let puts = 0;
    vi.stubGlobal("fetch", (...a: Parameters<typeof fetch>) => (erased.calls && (puts++, true) ? Promise.reject(new TypeError("fetch failed")) : was(...a)));
    await go("Phone"); expect(puts).toBeGreaterThan(0);
    expect([...disks.get("Phone")!.keys()].sort()).toEqual(["utopia:erased", "utopia:packet"]);
    expect(disks.get("Phone")!.get("utopia:packet")).not.toContain("never sent");
    vi.stubGlobal("fetch", was);
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ did: "erasing" });
    on("Phone"); expect(await sendPacket()).toBe(true); expect([...store.keys()]).toEqual(["utopia:erased"]);
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ did: "erased" }); expect(heldGroups()).toHaveLength(1);
  });
  it("with an order of its own the giver hadn't seen it only locks; ordered again it erases", async () => {
    const f = await family("Mac", "Phone", "Tablet");
    on("Mac"); await go("Mac");
    await order("Phone", f.Tablet!, "lock");
    const seen = disks.get("Mac")!; expect(seen.get("utopia:orders") ?? "").not.toContain('"kind":"order"');
    // the relay shows the Mac an older list: it orders without knowing the phone's order
    const { nextOrder } = await import("@utopia/device/orders"), { giveOrders, keep } = await import("@utopia/sync/devicesync"), { tokSecret } = await import("@utopia/sync/keybox");
    on("Mac"); const st = keep.get()!; await giveOrders(cfg(), () => [nextOrder([], { by: { id: st.id, name: "Mac" }, to: f.Phone!, what: "erase", at: Date.now() }, 0, tokSecret(st.secret)) as never]);
    await go("Phone"); expect(erased.calls).toBe(0); expect(heldBy()).toMatchObject({ why: "confirm" });
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ did: "confirm" });
    await order("Mac", f.Phone!, "erase"); await go("Phone"); expect(erased.calls).toBe(1);
  });
});

describe("a lost device: removed and erased in one step", () => {
  const lose = async (f: Record<string, string>) => { on("Mac"); const got = await removeDevice(cfg(), f.Phone!, eraseToo([f.Phone!]), Object.values(f)); expect(got.sent).toBe(true); };
  beforeEach(daysPass);
  it("the removal counts at once; the phone locks, waits three seen days, erases, and its answer still counts", async () => {
    const f = await family("Mac", "Phone", "Tablet");
    write("Phone", "one", "never sent"); await lose(f);
    on("Mac"); expect(info(cfg()).devices.map((d) => d.name)).not.toContain("Phone"); expect(removedWithOrder()).toEqual([{ id: f.Phone, name: "Phone" }]);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 40 * DAY });
    const days: unknown[] = [];
    for (let i = 0; i < 4 && !erased.calls; i++) { const said = await go("Phone"); expect(said).toEqual(erased.calls ? "anew" : LOCKED); days.push(heldBy()?.days); vi.setSystemTime(Date.now() + DAY); }
    expect(days).toEqual([3, 2, 1, undefined]); expect(erased.calls).toBe(1);
    await go("Mac"); expect(sees("Mac", f.Phone!)).toMatchObject({ what: "erase", did: "erased" });
  });
  it("a clock moved by weeks counts as one day; a restart loses no day; No on the second day keeps everything", async () => {
    const f = await family("Mac", "Phone", "Tablet"); await lose(f);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    await go("Phone"); expect(heldBy()).toMatchObject({ why: "waits", days: 3 });
    vi.setSystemTime(Date.now() + 60 * DAY); await go("Phone"); expect(heldBy()).toMatchObject({ days: 2 }); expect(erased.calls).toBe(0);
    vi.setSystemTime(Date.now() - 60 * DAY); await go("Phone"); expect(heldBy()).toMatchObject({ days: 2 });
    on("Phone"); keepMine(); expect(await go("Phone")).not.toEqual(LOCKED); expect(heldBy()).toBeNull();
    vi.setSystemTime(Date.now() + 200 * DAY); await go("Phone"); expect(erased.calls).toBe(0);
  });
  it("the clock moved on by a day again and again within a minute erases nothing", async () => {
    const f = await family("Mac", "Phone", "Tablet"); await lose(f); vi.restoreAllMocks(); daysPass("unread"); vi.spyOn(performance, "now").mockReturnValue(5000);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    for (let i = 0; i < 6; i++) { await go("Phone"); vi.setSystemTime(Date.now() + DAY); }
    expect(erased.calls).toBe(0); expect(heldBy()).toMatchObject({ days: 3 });
  });
  it("with a restart after every move of the clock it is still no day: the relay's own date counts", async () => {
    vi.restoreAllMocks(); daysPass("stays"); // every run is long enough, as if each were the first; the relay's date stays today
    const f = await family("Mac", "Phone", "Tablet"); await lose(f);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    for (let i = 0; i < 6; i++) { await go("Phone"); vi.setSystemTime(Date.now() + DAY); }
    expect(erased.calls).toBe(0); expect(heldBy()).toMatchObject({ days: 3 });
  });
  it("a device without an unlock of its own, and one that may hold the only full copy, stay locked and say why", async () => {
    const f = await family("Mac", "Phone", "Tablet"); await lose(f); erased.unlock = false;
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    for (let i = 0; i < 6; i++) { await go("Phone"); vi.setSystemTime(Date.now() + DAY); }
    expect(erased.calls).toBe(0); expect(heldBy()).toMatchObject({ why: "unlock" });
    erased.unlock = true; on("Phone"); store.delete("utopia:syncAt"); await go("Phone"); expect(erased.calls).toBe(0); expect(heldBy()).toMatchObject({ why: "only" });
  });
  it("another device of one's own sees the waiting erase", async () => {
    const f = await family("Mac", "Phone", "Tablet"); await lose(f); await go("Phone");
    await go("Tablet"); on("Tablet"); for (const q of joining(cfg()).held) await answerRemoval(cfg(), q.id, true, q.outs, async () => undefined);
    await go("Tablet"); await go("Mac"); await go("Tablet");
    for (const d of ["Mac", "Tablet"]) expect(sees(d, f.Phone!)).toMatchObject({ what: "erase", did: "waits", days: 3 });
  });
});
