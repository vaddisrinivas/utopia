// A version of a locked app that this device has no key for yet: turning the lock off here must not leave its entries out of the app without a word.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string>; keys: Map<string, string> };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
const dev = (): Dev => ({ store: new Map(), keys: new Map([["sync", SYNC]]) });
let cur: Dev = dev();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => void cur.store.set(k, String(v)), removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear() } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

/** The app starting again on `d`: nothing left in memory. */
async function load() {
  const { library } = await import("@utopia/device/device");
  const lock = await import("@utopia/sync/applock");
  const { parsePackage } = await import("@utopia/runtime/package");
  library.syncSoon = (() => undefined) as never;
  return { library, lock, parsePackage };
}
let live: Awaited<ReturnType<typeof load>> | undefined;
live = await load(); // loaded while the file is collected: the shared setup hook has 10 s
/** Device `d` comes to the front: whatever was open is locked. */
async function boot(d: Dev) {
  cur = d;
  live ??= await load();
  live.lock.relock();
  return live;
}
const tick = () => new Promise((r) => setTimeout(r, 3));
const sync = async (d: Dev) => { await (await boot(d)).library.syncFolder(); await tick(); };
type Row = { id: string; name: string };
const turnOn = async (d: Dev) => { await (await boot(d)).library.setLock("habits", true); await tick(); };
/** Opens the app after a restart and reads its rows. */
async function rows(d: Dev) {
  const { library, lock } = await boot(d);
  if (lock.isLocked("habits")) expect(await lock.unlock("habits", "Habits")).toBe(true);
  return (library.data("habits")!.habits as Row[]).map((r) => r.name);
}

const rounds = async (D: Dev[], order: number[], n = 3) => { for (let i = 0; i < n; i++) for (const j of order) await sync(D[j]); };
describe("a locked app with another device's version that can't be opened here", () => {
  it("turning the lock off is refused until it can be, and then its entries are in the app on both", async () => {
    files.clear();
    const D = [dev(), dev()];
    const { library: first, parsePackage } = await boot(D[0]);
    first.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    first.save("habits", { habits: [] });
    await rounds(D, [0, 1], 2); // in step first: without a sync behind them neither version has a time, and a random id picks which stands
    for (const [i, d] of D.entries()) {
      await boot(d);
      live!.library.save("habits", { habits: [{ id: `first${i}`, name: `first${i}` }] });
      await tick();
    }
    await turnOn(D[1]); await turnOn(D[0]); // each with a key of its own
    await sync(D[1]); await sync(D[0]);
    const kid = (d: Dev) => (JSON.parse(d.store.get("utopia:data:habits")!) as { $k: string }).$k, theirs = kid(D[1]);
    expect(kid(D[0])).not.toBe(theirs);
    // the other device's key hasn't arrived here
    const all = new Map(D[0].store), keys = new Map(D[0].keys), locks = JSON.parse(D[0].store.get("utopia:locks")!) as Record<string, unknown>;
    locks.habits = locks[`habits#${kid(D[0])}`];
    delete locks[`habits#${theirs}`];
    D[0].store.set("utopia:locks", JSON.stringify(locks));
    D[0].keys.delete("lock.habits");
    const { library, lock } = await boot(D[0]);
    expect(await lock.unlock("habits", "Habits")).toBe(true);
    await expect(library.setLock("habits", false)).rejects.toThrow(/Habits/);
    expect(lock.isLocked("habits")).toBe(true);
    // it arrives: the next round brings it
    D[0].store.set("utopia:locks", all.get("utopia:locks")!);
    D[0].keys.clear(); for (const [k, v] of keys) D[0].keys.set(k, v);
    const again = await boot(D[0]);
    await again.lock.unlock("habits", "Habits");
    expect(await again.library.setLock("habits", false)).toBe(true);
    await rounds(D, [0, 1]);
    for (const d of D) expect((await rows(d)).sort()).toEqual(["first0", "first1"]);
  }, 60_000);
});
