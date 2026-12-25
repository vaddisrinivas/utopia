// Browser storage: removed apps go to the large store, not the 5 MB one; and a removal that can't keep its recovery copy is said
// out loud and tried again, while everything else keeps syncing.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-local-authentication", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string>; full?: boolean };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
let cur: Dev = { store: new Map() };
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => (n === "sync" ? SYNC : ""), setSecret: () => undefined }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => { if (cur.full && k === "utopia:trash") throw new Error("QuotaExceededError"); cur.store.set(k, String(v)); }, removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear(), key: (i: number) => [...cur.store.keys()][i] ?? null, get length() { return cur.store.size; } } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

async function load() {
  const { library } = await import("@utopia/device/device");
  const { parsePackage } = await import("@utopia/runtime/package");
  const { big } = await import("@utopia/sync/storage/kv");
  library.syncSoon = (() => undefined) as never;
  return { library, parsePackage, big };
}
let live: Awaited<ReturnType<typeof load>> | undefined;
/** The app starting again on every device: nothing left in memory (loading it afresh each time is slow, so only between steps). */
const restart = async () => { vi.resetModules(); live = await load(); };
live = await load(); // loaded while the file is collected: the shared setup hook has 10 s
/** Device `d` comes to the front: whatever was open is locked. */
async function boot(d: Dev) {
  cur = d;
  live ??= await load();
  return live;
}
const tick = () => new Promise((r) => setTimeout(r, 3));
const sync = async (d: Dev) => { await (await boot(d)).library.syncFolder(); await tick(); };
const source = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
const ids = ["habits", "f1", "f2"];
const names = (l: { data: (id: string) => unknown }) => (l.data("habits") as { habits: { name: string }[] }).habits.map((h) => h.name);

describe("a full browser store", () => {
  it("keeps removed apps in the large store", async () => {
    const { big } = await boot({ store: new Map() });
    expect(big("utopia:trash")).toBe(true);
  });

  for (const order of [[1, 2], [2, 1]]) {
    it(`an app that can't be moved to Recently removed stays and says so, the rest syncs, order ${order.join("")}`, async () => {
      files.clear();
      const D: Dev[] = [0, 1, 2].map(() => ({ store: new Map() }));
      const { library, parsePackage } = await boot(D[0]);
      for (const id of ids) {
        library.install(parsePackage({ ...source, name: id, utopia: { ...source.utopia, id } }));
        library.save(id, { habits: [{ id: "a", name: "Run" }] });
      }
      for (const i of [0, 1, 2, 0]) await sync(D[i]);
      const a = (await boot(D[0])).library;
      a.remove("f1");
      a.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "z", name: "new" }] });
      await tick();
      await sync(D[0]);
      D[order[0]].full = true;
      for (const i of [...order, ...order]) await sync(D[i]);
      const stuck = (await boot(D[order[0]])).library;
      expect(names(stuck)).toEqual(["Run", "new"]);
      expect(stuck.ids()).toContain("f1");
      expect(stuck.data("f1")).toBeDefined();
      expect(stuck.inbox().filter((n) => n.title === "f1 wasn't removed here")).toHaveLength(1);
      expect((await boot(D[order[1]])).library.ids()).not.toContain("f1");
      // its own change still goes out
      (await boot(D[order[0]])).library.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "z", name: "new" }, { id: "y", name: "from the full one" }] });
      await tick();
      for (const i of [order[0], 0]) await sync(D[i]);
      expect(names((await boot(D[0])).library)).toContain("from the full one");
      expect((await boot(D[0])).library.ids()).not.toContain("f1");
      // room again: the removal goes through, into Recently removed
      D[order[0]].full = false;
      await sync(D[order[0]]);
      const after = (await boot(D[order[0]])).library;
      expect(after.ids()).not.toContain("f1");
      expect(after.trash().map((t) => t.id)).toEqual(["f1"]);
    }, 60_000);
  }
});
