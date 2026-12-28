// A device with no key for an app another device locked (a browser): what is typed there never leaves it readable, and is never lost.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string>; keys: Map<string, string> };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
const dev = (): Dev => ({ store: new Map([["utopia:storePlain", "1"]]), keys: new Map([["sync", SYNC]]) }); // the files in the folder are readable, so what is found in them is what goes out
let keyless: Dev[] = []; // devices the others have not given the key the locks are wrapped with
const K = new Uint8Array(32).fill(7);
vi.doMock("@utopia/sync/devicesync", async (orig) => ({ ...(await orig<object>()), lockKeys: () => (keyless.includes(cur) ? { now: null, all: [] } : { now: K, all: [K] }) }));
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
const start = [{ id: "a", name: "Run" }];

async function setup() {
  files.clear();
  const D = [dev(), dev(), dev()];
  const { library, parsePackage } = await boot(D[0]);
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: start });
  for (const i of [0, 1, 2, 0]) await sync(D[i]);
  return D;
}
const turnOn = async (d: Dev) => { await (await boot(d)).library.setLock("habits", true); await tick(); };
const where = (m: Map<string, string>, t: string) => [...m].filter(([, v]) => v.includes(t)).map(([k]) => k);
const typed = "Secret swim";
/** The phone turns the lock on; the browser adds an entry before it hears of that. */
async function race(keys: boolean) {
  const D = await setup();
  keyless = keys ? [] : D.slice(1);
  await turnOn(D[0]);
  const { library } = await boot(D[1]);
  library.save("habits", { habits: [...start, { id: "s1", name: typed }] });
  await tick();
  await sync(D[0]);
  return D;
}
/** What this device sends another nearby, and what the relay's log or the folder gets: made by one function (crdt.ts `outgoing`). */
const sends = (l: NonNullable<typeof live>) => JSON.stringify(l.library.nearWire()).includes(typed);
it("typed before the lock was known, without its key: it leaves the device on no road, the person is told, and it is in the app everywhere once the key is there", async () => {
  const D = await race(false);
  for (let n = 0; n < 2; n++) for (const i of [1, 0, 2]) { await sync(D[i]!); expect([where(files, typed), where(D[0]!.store, typed), where(D[2]!.store, typed)]).toEqual([[], [], []]); }
  const l = await boot(D[1]!);
  expect([sends(l), l.library.inbox().filter((x) => x.key === "held:habits" && x.body?.includes("this device has no key for")).length]).toEqual([false, 1]);
  expect(JSON.stringify(l.library.allConflicts())).toContain(typed); // it waits here
  keyless = [];
  await sync(D[1]!); expect(where(files, typed)).toEqual([]); // the key came, and nobody has opened the app yet
  await boot(D[1]!); expect(await l.lock.unlock("habits", "Habits")).toBe(true);
  expect(JSON.stringify(l.library.data("habits"))).toContain(typed);
  for (const i of [1, 0, 2, 1, 0]) { await sync(D[i]!); expect(where(files, typed)).toEqual([]); }
  for (const d of D) { const { library, lock } = await boot(d); expect(await lock.unlock("habits", "Habits")).toBe(true); expect([JSON.stringify(library.data("habits")).includes(typed), library.conflicts().filter((c) => !c.done)]).toEqual([true, []]); }
});
it("it isn't in the difference a relay's log gets either", async () => {
  const D = await race(false); await sync(D[1]!); await boot(D[1]!);
  const { space, syncCrdt } = await import("@utopia/runtime/session/sync"), crdt = await import("@utopia/runtime/session/crdt"), sp = space("abcd-efgh-ijkl"), log: { rev: number; blob: string }[] = [];
  let snap: { rev: number; blob: string } | undefined, rev = 0;
  const io = { at: "nokey", get: async () => ({ rev, blob: snap?.blob }), put: async (_: number, blob: string) => ((snap = { rev: ++rev, blob }), true), pull: async (since: number) => ({ rev, ...(snap && since < snap.rev && { snap }), deltas: log.filter((d) => d.rev > Math.max(since, snap?.rev ?? 0)), size: 8 << 20, n: 0, bytes: 0 }), append: async (_: number, blob: string) => (log.push({ rev: ++rev, blob }), true) };
  await syncCrdt(io, sp, crdt.seed({ apps: {} })); // somebody else's round came first
  const s = crdt.load(JSON.parse(D[1]!.store.get("utopia:crdt")!)), got = crdt.load();
  expect(JSON.stringify(s.getMergeableContent())).toContain(typed);
  await syncCrdt(io, sp, s); await syncCrdt(io, sp, got);
  expect([log.length, JSON.stringify(got.getMergeableContent()).includes(typed), JSON.stringify(got.getMergeableContent()).includes("habits")]).toEqual([1, false, true]);
});
it("the app removed on the device without the key: what was typed stays there, and still goes nowhere", async () => {
  const D = await race(false);
  await sync(D[1]!);
  const l = await boot(D[1]!); l.library.remove("habits"); await tick();
  expect(sends(l)).toBe(false);
  for (const i of [1, 0, 2, 1]) { await sync(D[i]!); expect([where(files, typed), where(D[0]!.store, typed), where(D[2]!.store, typed)]).toEqual([[], [], []]); }
  await boot(D[1]!); expect(JSON.stringify(l.library.allConflicts())).toContain(typed);
});
it("typed before the lock was known, with its key: it goes along as before, and is in the app once it is opened", async () => {
  const D = await race(true);
  for (const i of [1, 0]) await sync(D[i]!);
  const { library, lock } = await boot(D[0]!);
  expect(await lock.unlock("habits", "Habits")).toBe(true);
  expect(JSON.stringify(library.data("habits"))).toContain(typed);
});
it("a question about a locked app reaches the device without its key from nearby: it stays there, out of a readable folder, and goes on sealed where another device has written it (ADR 0206)", async () => {
  const D = await setup(), put = async (d: Dev, name: string) => { const l = await boot(d); await l.lock.unlock("habits", "Habits"); l.library.save("habits", { habits: [{ id: "a", name }] }); await tick(); };
  keyless = [];
  await turnOn(D[0]!); for (const i of [0, 1]) await sync(D[i]!);
  await put(D[0]!, "Secret swim A"); await put(D[1]!, "Secret swim B");
  for (const i of [0, 1, 0]) await sync(D[i]!);
  const a = await boot(D[0]!); await a.lock.unlock("habits", "Habits"); await sync(D[0]!);
  const open = async (d: Dev) => { const l = await boot(d); await l.lock.unlock("habits", "Habits"); return l.library.allConflicts().filter((c) => !c.done).map((c) => [JSON.stringify(c.keep), JSON.stringify(c.other)].sort()); };
  expect(await open(D[0]!)).toEqual([['"Secret swim A"', '"Secret swim B"']]);
  const near = JSON.parse(JSON.stringify(live!.library.nearWire())) as never, was = new Map(files);
  keyless = [D[2]!];
  const c = await boot(D[2]!); c.library.nearTake(near); await tick(); await tick();
  expect(JSON.stringify(c.library.allConflicts())).toContain(typed);
  files.clear(); await sync(D[2]!); // a new folder, and this device is the first in it
  expect([where(files, typed), (await boot(D[2]!)).library.inbox().filter((x) => x.key === "held:habits").length]).toEqual([[], 1]);
  files.clear(); was.forEach((t, f) => files.set(f, t));
  for (const i of [2, 0, 1, 2, 0, 1]) await sync(D[i]!);
  const now = new Map(files);
  for (const i of [2, 0, 1, 2, 0]) await sync(D[i]!);
  expect([where(files, typed), [...files].filter(([f, t]) => now.get(f) !== t).map(([f]) => f)]).toEqual([[], []]);
  expect(await open(D[0]!)).toEqual([['"Secret swim A"', '"Secret swim B"']]);
});
