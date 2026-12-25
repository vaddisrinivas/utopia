// A lock is turned on or off, and the folder round that says so is cut short after any of its writes: until it is finished the other device may still have it the old
// way, but no device ends with a lock and the data readable beside it, and a lock that was turned on never opens again by itself.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 }); // in-memory, but slow on a busy Mac: every restart loads the app again

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string>; keys: Map<string, string> };
const dev = (): Dev => ({ store: new Map(), keys: new Map([["sync", JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" })]]) });
let cur: Dev = dev(), left = Infinity;
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => { if (left-- <= 0) throw new Error("killed"); files.set(n, t); }, readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => void cur.store.set(k, String(v)), removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear() } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

const { library } = await import("@utopia/device/device"), lock = await import("@utopia/sync/applock"), { parsePackage } = await import("@utopia/runtime/package");
library.syncSoon = (() => undefined) as never;
const at = (d: Dev) => { cur = d; lock.relock(); }, tick = () => new Promise((r) => setTimeout(r, 3));
const sync = async (d: Dev) => { at(d); await library.syncFolder(); await tick(); };
const turn = async (d: Dev, on: boolean) => { at(d); expect(await library.setLock("habits", on)).toBe(true); await tick(); };
const locked = (d: Dev) => (at(d), lock.isLocked("habits"));
/** Where the row's text lies readable on this device. */
const bare = (d: Dev) => [...d.store].filter(([, v]) => v.includes("Zebrafinch")).map(([k]) => k);

it.each([true, false])("turned on: %s", async (on) => {
  for (let k = 0; ; k++) {
    files.clear(); left = Infinity;
    const a = dev(), b = dev();
    at(a);
    library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
    library.save("habits", { habits: [{ id: "a", name: "Zebrafinch" }] });
    if (!on) await turn(a, true);
    for (const d of [a, b, a, b]) await sync(d);
    expect([locked(a), locked(b)]).toEqual([!on, !on]);
    await turn(a, on);
    left = k;
    const cut = await sync(a).then(() => false, () => true);
    left = Infinity;
    await sync(b).catch(() => undefined); // it may wait for the rest
    expect(locked(a), `write ${k}`).toBe(on); // what the other device sent changes nothing here
    if (on) expect(bare(a), `write ${k}`).toEqual([]);
    for (const d of [a, b, a, b]) await sync(d);
    expect([locked(a), locked(b)], `write ${k}`).toEqual([on, on]);
    for (const d of [a, b]) {
      if (on) expect(bare(d), `write ${k}`).toEqual([]);
      at(d);
      if (on) expect(await lock.unlock("habits", "Habits")).toBe(true);
      expect((library.data("habits")!.habits as { name: string }[]).map((r) => r.name)).toEqual(["Zebrafinch"]);
    }
    if (!cut) { expect(k).toBeGreaterThan(1); return; } // every write had its turn
  }
});
