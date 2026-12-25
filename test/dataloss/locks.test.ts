// Two devices lock the same app before they sync: every device that shares the sync code must go on opening it, in any order, across
// restarts, and writes settle on one key. Keys are never stored or synced unwrapped.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";
import { alive } from "../setup/caseStop";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 }); // in-memory, but slow on a busy Mac: every restart loads the app again

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string>; keys: Map<string, string> };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
const dev = (): Dev => ({ store: new Map(), keys: new Map([["sync", SYNC]]) });
let cur: Dev = dev();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? cur.keys.set(n, v) : cur.keys.delete(n)) }));
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => (alive(), [...files.keys()]), read: async (n) => files.get(n) ?? null, write: async (n, t) => { alive(); files.set(n, t); }, readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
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
/** The app starting again on every device: nothing left in memory (loading it afresh each time is slow, so only between steps). */
const restart = async () => { vi.resetModules(); live = await load(); };
live = await load(); // loaded while the file is collected: the shared setup hook has 10 s
/** Device `d` comes to the front: whatever was open is locked. */
async function boot(d: Dev) {
  alive();
  cur = d;
  live ??= await load();
  live.lock.relock();
  return live;
}
const tick = () => (alive(), new Promise((r) => setTimeout(r, 3)));
const sync = async (d: Dev) => { await (await boot(d)).library.syncFolder(); await tick(); };
type Row = { id: string; name: string };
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
/** Opens the app after a restart and reads its rows. */
async function rows(d: Dev) {
  const { library, lock } = await boot(d);
  if (lock.isLocked("habits")) expect(await lock.unlock("habits", "Habits")).toBe(true);
  return (library.data("habits")!.habits as Row[]).map((r) => r.name);
}
const keyOf = (d: Dev) => (JSON.parse(d.store.get("utopia:data:habits")!) as { $k: string }).$k;
/** No key of any device appears in any storage or in the folder. */
function nothingBare(D: Dev[]) {
  const keys = D.flatMap((d) => [...d.keys].filter(([n]) => n.startsWith("lock.")).map(([, v]) => v));
  const seen = [...D.flatMap((d) => [...d.store.values()]), ...files.values()].join("\n");
  for (const k of keys) expect(seen.includes(k)).toBe(false);
}
/** Each device adds a row in turn: all of them open what the others wrote, under one key. */
async function converged(D: Dev[], order: number[]) {
  await restart();
  const want = [...(await rows(D[order[0]]))];
  for (const i of order) {
    const { library, lock } = await boot(D[i]);
    await lock.unlock("habits", "Habits");
    const data = library.data("habits") as { habits: Row[] };
    library.save("habits", { habits: [...data.habits, { id: `n${i}`, name: `new ${i}` }] });
    await tick();
    want.push(`new ${i}`);
    for (const j of [...order, ...order]) await sync(D[j]);
    for (const j of order) expect((await rows(D[j])).sort()).toEqual([...want].sort());
    expect(new Set(D.map(keyOf)).size).toBe(1);
  }
}
const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

describe("two devices lock the same app before syncing", () => {
  for (const order of orders) {
    for (const first of [[0, 1], [1, 0]]) {
      it(`locked ${first.join(" then ")}, synced ${order.join("")}`, async () => {
        const D = await setup();
        for (const i of first) { await restart(); await turnOn(D[i]); }
        await restart();
        for (const i of [...order, ...order]) await sync(D[i]);
        for (const i of order) expect(await rows(D[i])).toEqual(["Run"]);
        await converged(D, order);
        nothingBare(D);
      }, 60_000);
    }
  }

  for (const [label, order] of [["the stuck device first", [0, 1, 2]], ["the other first", [1, 0, 2]], ["a third device first", [2, 0, 1]]] as const) {
    it(`a device already shut out recovers once the other syncs, ${label}`, async () => {
      const D = await setup(), before = new Map(D[0].store);
      await turnOn(D[0]);
      // what an earlier build left on device 0: its own key and lock record kept, the data sealed under device 1's key
      const own = D[0].keys.get("lock.habits")!, record = JSON.parse(D[0].store.get("utopia:locks")!).habits;
      D[0].store = before;
      D[0].keys.delete("lock.habits");
      await turnOn(D[1]);
      await sync(D[1]);
      await sync(D[0]);
      D[0].keys.set("lock.habits", own);
      D[0].store.set("utopia:locks", JSON.stringify({ habits: record }));
      D[0].store.set("utopia:syncBase", JSON.stringify({ ...JSON.parse(D[0].store.get("utopia:syncBase")!), locks: { habits: record } }));
      await restart();
      for (const i of [...order, ...order]) await sync(D[i]);
      await restart();
      for (const i of order) expect(await rows(D[i])).toEqual(["Run"]);
      await converged(D, [...order]);
      nothingBare(D);
    }, 60_000);
  }
});

/** One device turns the lock on or off while another, that hasn't heard of it, adds an item: the item is there on both, or in an open conflict on both that puts it there. */
describe("a lock turned on or off while another device adds an item", () => {
  const turn = async (d: Dev, on: boolean) => { expect(await (await boot(d)).library.setLock("habits", on)).toBe(true); await tick(); };
  const add = async (d: Dev, open: boolean) => {
    const { library, lock } = await boot(d);
    if (open) await lock.unlock("habits", "Habits");
    library.save("habits", { habits: [...(library.data("habits")!.habits as Row[]), { id: "n", name: "New" }] });
    await tick();
  };
  const settled = async (D: Dev[], order: readonly number[]) => { for (let i = 0; i < 3; i++) for (const j of order) await sync(D[j]); };
  /** What each device has, opened after a restart; a question, if one is open, is settled for the version shown. */
  const both = async (D: Dev[], order: readonly number[]) => {
    await rows(D[0]); // opened: what waits for the unlock is put together, and only then can a question be settled
    const { library } = live!, open = library.conflicts().filter((c) => !c.done);
    for (const c of open) if (library.conflicts().some((x) => x.id === c.id && !x.done)) library.settle(c.id!, "keep");
    await settled(D, order);
    await restart();
    const out = [];
    for (const d of D.slice(0, 2)) out.push({ rows: (await rows(d)).sort(), locked: (await boot(d)).lock.isLocked("habits") });
    nothingBare(D);
    return { out, asked: open.length };
  };
  for (const order of [[0, 1], [1, 0]]) for (const first of ["lock", "item"] as const) {
    it(`off, the other still locked; ${first} first, synced ${order.join("")}: locked again with every item, no question, and off once the person turns it off again`, async () => {
      const D = await setup();
      await turn(D[0], true);
      await settled(D, order);
      for (const what of first === "lock" ? ["lock", "item"] : ["item", "lock"]) await (what === "lock" ? turn(D[0], false) : add(D[1], true));
      await settled(D, order);
      for (const d of D.slice(0, 2)) await rows(d); // opened once on each
      await settled(D, order);
      await rows(D[0]);
      expect(live!.library.conflicts().filter((c) => !c.done)).toEqual([]); // nor a choice that would drop the item with the lock
      expect((await both(D, order)).out).toEqual([0, 1].map(() => ({ rows: ["New", "Run"], locked: true })));
      await turn(D[0], false);
      await settled(D, order);
      expect((await both(D, order)).out).toEqual([0, 1].map(() => ({ rows: ["New", "Run"], locked: false })));
    }, 60_000);
    it(`on, the other in the clear; ${first} first, synced ${order.join("")}`, async () => {
      const D = await setup();
      for (const what of first === "lock" ? ["lock", "item"] : ["item", "lock"]) await (what === "lock" ? turn(D[0], true) : add(D[1], false));
      await settled(D, order);
      expect(await both(D, order)).toEqual({ out: [0, 1].map(() => ({ rows: ["New", "Run"], locked: true })), asked: 0 });
    }, 60_000);
  }
  for (const order of [[0, 1], [1, 0]]) for (const synced of [false, true]) it(`on, synced, then off again, the item added in the clear${synced ? " and already merged into the lock" : ""}, synced ${order.join("")}`, async () => {
    const D = await setup();
    await turn(D[1], true);
    await sync(D[1]);
    await add(D[0], false);
    if (synced) await sync(D[0]);
    await turn(D[1], false);
    await settled(D, order);
    expect(await both(D, order)).toEqual({ out: [0, 1].map(() => ({ rows: ["New", "Run"], locked: false })), asked: 0 });
  }, 60_000);

  for (const order of [[0, 1], [1, 0]]) for (const first of ["lock", "edit"]) it(`on, the other changes the entry in the clear; ${first} first, synced ${order.join("")}: it is there on both, and no choice drops it`, async () => {
    const D = await setup(), edit = async () => { const { library } = await boot(D[1]); library.save("habits", { habits: [{ id: "a", name: "Run far" }] }); await tick(); };
    for (const what of first === "lock" ? ["lock", "edit"] : ["edit", "lock"]) await (what === "lock" ? turn(D[0], true) : edit());
    await settled(D, order);
    const names: string[][] = [], open: unknown[] = [];
    for (const d of D.slice(0, 2)) { names.push(await rows(d)); open.push(...live!.library.conflicts().filter((c) => !c.done).map((c) => [c.other, c.keep])); expect(live!.library.conflicts().filter((c) => !c.done && (c.gone || c.keepGone))).toEqual([]); await settled(D, order); }
    for (const l of names) expect([["Run"], ["Run far"]]).toContainEqual(l);
    expect(JSON.stringify([names, open])).toContain("Run far"); // stands, or is asked with what stands
    const { out } = await both(D, order);
    expect([out[0].rows.length, out[0]]).toEqual([1, out[1]]);
  }, 60_000);

  for (const order of [[0, 1], [1, 0]]) for (const told of [false, true]) it(`on and off at one device${told ? ", both synced" : ""}, on at the other: every device opens it, synced ${order.join("")}`, async () => {
    const D = await setup();
    await turn(D[1], true);
    await sync(D[1]);
    await turn(D[1], false);
    if (told) await sync(D[1]);
    await add(D[0], false);
    await turn(D[0], true);
    await settled(D, order);
    const { out, asked } = await both(D, order);
    expect(asked).toBe(0); // the lock takes the rows out of the store: that is nobody's delete, and no choice may drop them
    expect(out).toEqual([0, 1].map(() => ({ rows: ["New", "Run"], locked: true })));
    await sync(D[2]);
    expect((await rows(D[2])).sort()).toEqual(["New", "Run"]);
  }, 60_000);

  it("a name changed under the lock at one device and in the clear at the other: the one replaced is in History, where the lock was opened", async () => {
    const D = await setup(), name = async (d: Dev, to: string) => { const { library, lock } = await boot(d); if (lock.isLocked("habits")) await lock.unlock("habits", "Habits"); library.save("habits", { habits: [{ id: "a", name: to }] }); await tick(); };
    await turn(D[0], true);
    await name(D[0], "Under the lock");
    await name(D[1], "In the clear");
    await settled(D, [1, 0]);
    await restart();
    expect(await rows(D[0])).toEqual(["In the clear"]);
    const { library } = live!, kept = library.history("habits").find((h) => h.why === "Before a sync")!;
    expect(JSON.stringify(library.history("habits"))).not.toContain("Under the lock"); // sealed there too
    library.restore("habits", kept.at);
    expect((library.data("habits")!.habits as Row[]).map((r) => r.name)).toEqual(["Under the lock"]);
  }, 60_000);

  for (const order of [[0, 1], [1, 0]]) it(`off at one device: what the other kept in History under the lock still opens there, synced ${order.join("")}`, async () => {
    const D = await setup();
    await turn(D[1], true);
    await settled(D, order);
    (await boot(D[0])).library.keep("habits", "Before a test");
    await turn(D[1], false);
    await settled(D, order);
    await restart();
    const { library, lock } = await boot(D[0]);
    expect(lock.isLocked("habits")).toBe(false);
    const kept = library.history("habits").find((h) => h.why === "Before a test")!;
    expect(kept.data).toHaveProperty("$sealed");
    library.save("habits", { habits: [] });
    library.restore("habits", kept.at);
    expect((library.data("habits")!.habits as Row[]).map((r) => r.name)).toEqual(["Run"]);
  }, 60_000);
});

/**
 * Why a replaced key is never thrown away: a backup is a file Utopia can't find again, and one made before the sync code changed holds its key only in a wrap of
 * the old code. The kept key is then all that opens it. (Every device that holds a replaced key holds the current one too, so keeping it shows nobody more.)
 */
describe("a key that was replaced", () => {
  for (const purged of [false, true]) it(purged ? "thrown away: a backup from before the sync code changed can't be opened any more" : "kept: that backup opens", async () => {
    const [d] = await setup();
    await turnOn(d);
    const { makeBackup } = await import("@utopia/device/backup"), text = JSON.stringify(makeBackup()), old = keyOf(d);
    await (await boot(d)).lock.unlock("habits", "Habits");
    await live!.library.setLock("habits", false);
    await turnOn(d);
    expect(keyOf(d)).not.toBe(old);
    d.keys.set("sync", JSON.stringify({ relay: "https://relay.example.test", code: "mnop-qrst-uvwx" }));
    files.clear();
    await sync(d); // every key kept is wrapped again under the new code
    if (purged) {
      const { [`habits#${old}`]: gone, ...rest } = JSON.parse(d.store.get("utopia:locks")!) as Record<string, unknown>;
      expect(gone).toBeTruthy();
      d.store.set("utopia:locks", JSON.stringify(rest));
      d.keys.delete(`lock.habits.${old}`);
    }
    await restart();
    const { lock, library } = await boot(d), b = await import("@utopia/device/backup");
    await lock.unlock("habits", "Habits");
    b.restoreBackup(b.parseBackup(text), "replace");
    expect(keyOf(d)).toBe(old);
    lock.relock();
    const opened = await lock.unlock("habits", "Habits").then((ok) => ok && Array.isArray(library.data("habits")?.habits), () => false);
    expect(opened).toBe(!purged);
  }, 60_000);
});
