// One stored value that no longer parses is unknown, not empty: no sync round sends a delete for it, the raw text is kept aside, the
// person is told, and the copy on another device puts it back. Three devices, every order, a restart between steps.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-local-authentication", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string> };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
let cur: Dev = { store: new Map() };
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => (n === "sync" ? SYNC : ""), setSecret: () => undefined }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => void cur.store.set(k, String(v)), removeItem: (k: string) => void cur.store.delete(k), clear: () => cur.store.clear(), key: (i: number) => [...cur.store.keys()][i] ?? null, get length() { return cur.store.size; } } });
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

async function load() {
  const { library, quarantined } = await import("@utopia/device/device");
  const { parsePackage } = await import("@utopia/runtime/package");
  library.syncSoon = (() => undefined) as never;
  return { library, quarantined, parsePackage };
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
const rowsOf = [{ id: "a", name: "Run" }, { id: "b", name: "Read" }];

async function setup() {
  files.clear();
  const D: Dev[] = [0, 1, 2].map(() => ({ store: new Map() }));
  const { library, parsePackage } = await boot(D[0]);
  for (const id of ["habits", "other"]) {
    library.install(parsePackage({ ...source, name: id, utopia: { ...source.utopia, id } }));
    library.save(id, { habits: rowsOf });
  }
  D[0].store.set("utopia:folders", JSON.stringify([{ id: "f", name: "Mine", apps: ["habits", "other"] }]));
  for (const i of [0, 1, 2, 0]) await sync(D[i]);
  return D;
}
const seen = async (d: Dev) => {
  const { library } = await boot(d);
  return { apps: library.ids().sort(), data: ["habits", "other"].map((id) => library.data(id)?.habits), names: library.all().map((p) => p.name).sort(), folders: (JSON.parse(d.store.get("utopia:folders") ?? "[]") as { name: string }[]).map((f) => f.name) };
};
const whole = { apps: ["habits", "other"], data: [rowsOf, rowsOf], names: ["habits", "other"], folders: ["Mine"] };
const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const damage = [["utopia:data:habits", '{"habits":[{"id"'], ["utopia:pkg:habits", '{"name":"Hab'], ["utopia:apps", '["habi'], ["utopia:folders", "[{"]] as const;

describe("a damaged stored value", () => {
  for (const [key, bad] of damage) {
    for (const order of orders) {
      it(`${key}: nothing is deleted and it comes back, synced ${order.join("")}`, async () => {
        const D = await setup();
        D[0].store.set(key, bad);
        await restart();
        for (const i of [...order, ...order]) await sync(D[i]);
        for (const i of order) expect(await seen(D[i])).toEqual(whole);
        const { library, quarantined } = await boot(D[0]);
        expect(quarantined()[key]).toBe(bad);
        expect(library.inbox().filter((n) => n.title === "Some saved data couldn't be read")).toHaveLength(1);
        expect(library.trash()).toEqual([]);
      }, 60_000);
    }
  }

  it("an app used while its data can't be read adds to the other copies instead of replacing them", async () => {
    const D = await setup();
    D[0].store.set("utopia:data:habits", "{");
    const { library } = await boot(D[0]);
    expect(library.data("habits")).toBeUndefined();
    library.save("habits", { habits: [{ id: "c", name: "New" }] });
    await tick();
    for (const i of [0, 1, 2, 0]) await sync(D[i]);
    for (const i of [0, 1, 2]) expect(((await seen(D[i])).data[0] as { id: string }[]).map((r) => r.id).sort()).toEqual(["a", "b", "c"]);
  }, 60_000);

  it("an app that never synced keeps its data when its file can't be read", async () => {
    const D = await setup();
    const { library, parsePackage } = await boot(D[0]);
    library.install(parsePackage({ ...source, name: "fresh", utopia: { ...source.utopia, id: "fresh" } }));
    library.save("fresh", { habits: rowsOf });
    D[0].store.set("utopia:pkg:fresh", "{");
    await sync(D[0]);
    expect(JSON.parse(D[0].store.get("utopia:data:fresh")!)).toEqual({ habits: rowsOf });
    expect((await boot(D[0])).library.ids()).toContain("fresh");
  }, 60_000);
});

// The rest of what a snapshot carries (packages/util/snapshot.ts). A device that joins later is the one that shows a loss: the others keep their own copy.
describe("a damaged setting that syncs", () => {
  const end = Date.now() + 5 * 864e5, W = { id: "w1", owner: "o", groups: { all: ["*"] }, people: { me: ["all"] }, devices: {} };
  const good: [string, string][] = [["utopia:revoked", JSON.stringify({ pass1: end })], ["utopia:push", JSON.stringify({ tok: { platform: "ios", at: Date.now() } })], ["utopia:ws:w1", JSON.stringify(W)], ["utopia:wsIds", '["w1"]']];
  for (const [key] of good) it(`${key}: a device that joins later still gets it`, async () => {
    const D = await setup();
    for (const [k, v] of good) D[0].store.set(k, v);
    for (const i of [0, 1, 2, 0]) await sync(D[i]);
    D[0].store.set(key, '{"cut');
    await restart();
    for (const i of [0, 1, 2, 0]) await sync(D[i]);
    const late: Dev = { store: new Map() };
    await sync(late);
    for (const [k, v] of good) expect(JSON.parse(late.store.get(k) ?? "null"), k).toEqual(JSON.parse(v));
  }, 60_000);
});

describe("a value that parses but is not what its key holds is damaged too", () => {
  const wrong = [["utopia:apps", "null"], ["utopia:apps", "{}"], ["utopia:apps", "[1]"], ["utopia:pkg:habits", "null"], ["utopia:data:habits", "[]"], ["utopia:folders", "{}"], ["utopia:syncBase", "null"], ["utopia:wat", "null"]];
  it.each(wrong)("%s = %s: nothing is deleted anywhere, and it comes back", async (key, bad) => {
    const D = await setup();
    D[1].store.set(key, bad);
    await restart();
    for (const i of [1, 0, 2, 1]) await sync(D[i]);
    for (const d of D) expect(await seen(d)).toEqual(whole);
  }, 60_000);
  it("nor is an app on the list whose file is gone", async () => {
    const D = await setup();
    D[1].store.delete("utopia:pkg:habits");
    await restart();
    for (const i of [1, 0, 2, 1]) await sync(D[i]);
    for (const d of D) expect(await seen(d)).toEqual(whole);
  }, 60_000);
});

it("what was switched off here stays off when another device removes the app and brings it back", async () => {
  const D = await setup(), off = { "utopia:deny:habits": '["camera"]', "utopia:nolink:habits": '["other/habits"]' };
  for (const [k, v] of Object.entries(off)) D[1].store.set(k, v);
  (await boot(D[0])).library.remove("habits");
  for (const i of [0, 1]) await sync(D[i]);
  const { library } = await boot(D[0]);
  library.untrash(library.trash()[0].at);
  for (const i of [0, 1]) await sync(D[i]);
  expect((await boot(D[1])).library.ids()).toContain("habits");
  for (const [k, v] of Object.entries(off)) expect(D[1].store.get(k)).toBe(v);
}, 60_000);
