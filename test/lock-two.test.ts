// An app with its own lock, edited on two devices between syncs: what each saved stays in the app (LOCK-two-devices).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { store: Map<string, string>; keys: Map<string, string> };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
const dev = (): Dev => ({ store: new Map(), keys: new Map([["sync", SYNC]]) });
let cur: Dev = dev(), writes = 0, stopAt = 0;
/** The power goes at write number `stopAt`: nothing is written from there on. */
const hit = () => { if (++writes >= stopAt && stopAt) throw new Error("power lost"); };
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => (hit(), void (v ? cur.keys.set(n, v) : cur.keys.delete(n))) }));
/** The device keys' wrapping keys: the second one from a removal on. A device has them once it is told how many there are (`LK`). */
const LK = [1, 2].map((n) => new Uint8Array(32).fill(n));
vi.doMock("@utopia/sync/devicesync", async (orig) => { const real = await orig<typeof import("@utopia/sync/devicesync")>(); return { ...real, lockKeys: (c: string) => { const n = Number(cur.keys.get("LK") ?? 0); return n ? { now: LK[n - 1], all: LK.slice(0, n).reverse() } : real.lockKeys(c); } }; });
let down = false;
const files = new Map<string, string>();
const folder: Store = { name: "test", list: async () => [...files.keys()], read: async (n) => files.get(n) ?? null, write: async (n, t) => { if (down) throw new Error("offline"); files.set(n, t); }, readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => void files.delete(n), url: async (n) => n };
vi.doMock("@utopia/sync/nearbyHere", () => ({ startNearby: () => undefined, stopNearby: () => undefined })); // no radio here
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => (hit(), void cur.store.set(k, String(v))), removeItem: (k: string) => (hit(), void cur.store.delete(k)), clear: () => cur.store.clear() } });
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

const names = (l: Row[]) => l.map((r) => r.name).sort();
/** Adds a row on `d`, opening the app first when it is locked there. */
async function add(d: Dev, name: string) {
  const { library, lock } = await boot(d);
  if (lock.isLocked("habits")) expect(await lock.unlock("habits", "Habits")).toBe(true);
  const data = library.data("habits") as { habits: Row[] };
  library.save("habits", { ...data, habits: [...data.habits, { id: name, name }] });
  await tick();
}
const rounds = async (D: Dev[], order: number[], n = 3) => { for (let i = 0; i < n; i++) for (const j of order) await sync(D[j]); };
/** What a person sees and is told on each device. */
async function seen(what: string, D: Dev[]) {
  for (const [i, d] of D.entries()) {
    const { library, lock } = await boot(d), shut = lock.isLocked("habits"), clashes = library.conflicts().filter((c) => c.app === "habits");
    console.log(`SAID ${what} | device ${i} | ${shut ? "locked" : "open"} | ${(await rows(d)).sort().join(",")} | questions ${clashes.filter((c) => !c.done).map((c) => `${c.path}:${c.gone ? "gone" : typeof c.other}/${c.keepGone ? "gone" : typeof c.keep}`).join(";") || "none"} | edits ${"$edits" in JSON.parse(d.store.get("utopia:data:habits")!)}`);
  }
}
const both = [[0, 1], [1, 0]];

describe("LOCK-two-devices: a locked app edited on two devices", () => {
  for (const order of both) {
    it(`in step, each adds one, ${order.join("")}`, async () => {
      const D = (await setup()).slice(0, 2);
      await turnOn(D[0]); await rounds(D, [0, 1]);
      await add(D[0], "phone"); await add(D[1], "tablet");
      await rounds(D, order); await seen(`in step ${order.join("")}`, D);
      for (const d of D) expect(names(await rows(d).then((l) => l.map((name) => ({ id: name, name }))))).toEqual(["Run", "phone", "tablet"]);
    }, 60_000);

    it(`both hold it locked before their first sync, ${order.join("")}`, async () => {
      files.clear();
      const D = [dev(), dev()];
      for (const [i, d] of D.entries()) {
        const { library, parsePackage } = await boot(d);
        library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
        library.save("habits", { habits: [{ id: `first${i}`, name: `first${i}` }] });
        await tick(); await turnOn(d);
      }
      await rounds(D, order); await seen(`first sync ${order.join("")}`, D);
      for (const d of D) expect((await rows(d)).sort()).toEqual(["first0", "first1"]);
    }, 60_000);

    it(`the lock turned off on one, an entry on each, ${order.join("")}`, async () => {
      const D = (await setup()).slice(0, 2);
      await turnOn(D[0]); await rounds(D, [0, 1]);
      { const { library, lock } = await boot(D[0]); await lock.unlock("habits", "Habits"); await library.setLock("habits", false); await tick(); }
      await add(D[0], "phone"); await add(D[1], "tablet");
      await rounds(D, order); await seen(`lock off, tablet later ${order.join("")}`, D);
      for (const d of D) expect((await rows(d)).sort()).toEqual(["Run", "phone", "tablet"]);
      await rounds(D, order);
      for (const d of D) { await rows(d); expect(live!.library.conflicts().filter((c) => c.app === "habits" && !c.done)).toEqual([]); } // nothing left to ask, and no choice that would empty the app
    }, 60_000);

    it(`an entry under the lock, then the lock turned off on the other, ${order.join("")}`, async () => {
      const D = (await setup()).slice(0, 2);
      await turnOn(D[0]); await rounds(D, [0, 1]);
      await add(D[1], "tablet");
      { const { library, lock } = await boot(D[0]); await lock.unlock("habits", "Habits"); await library.setLock("habits", false); await tick(); }
      await add(D[0], "phone");
      await rounds(D, order); await seen(`lock off, phone later ${order.join("")}`, D);
      for (const d of D) expect((await rows(d)).sort()).toEqual(["Run", "phone", "tablet"]);
      await rounds(D, order);
      for (const d of D) { await rows(d); expect(live!.library.conflicts().filter((c) => c.app === "habits" && !c.done)).toEqual([]); } // nothing left to ask, and no choice that would empty the app
    }, 60_000);
  }

  /** What somebody does with the app on the other device without changing anything in it. */
  const idle: Record<string, (d: Dev) => Promise<unknown>> = {
    "left alone": async () => undefined,
    "opened and read": rows,
    "opened and saved as it was": async (d) => { await rows(d); live!.library.save("habits", live!.library.data("habits")!); await tick(); },
    "opened, another tab of it shown and something half typed": async (d) => { await rows(d); live!.library.save("habits", { ...live!.library.data("habits")!, ui: { tab: "stats" }, draft: { name: "ha" } }); await tick(); },
    "changed before the last sync, opened since": rows,
  };
  for (const [what, use] of Object.entries(idle)) for (const order of both) for (const off of [0, 1]) it(`the lock turned off on ${off}, the app on the other ${what}, ${order.join("")}: off on both, no question`, async () => {
    const D = (await setup()).slice(0, 2), had = what.startsWith("changed") ? ["Run", "tablet"] : ["Run"];
    await turnOn(D[0]); await rounds(D, [0, 1]);
    if (had.length > 1) { await add(D[1 - off], "tablet"); await rounds(D, [0, 1]); }
    await use(D[1 - off]);
    await rows(D[off]); expect(await live!.library.setLock("habits", false)).toBe(true); await tick();
    await use(D[1 - off]); // and again before it hears of it
    await rounds(D, order);
    for (const d of D) {
      const { library, lock } = await boot(d);
      expect([lock.isLocked("habits"), library.conflicts().filter((c) => c.app === "habits" && !c.done), (await rows(d)).sort()]).toEqual([false, [], had]);
    }
  }, 60_000);

  it("something half typed stays on the screen when another device's entry comes in, is asked nowhere, and goes along with the next real edit", async () => {
    const D = (await setup()).slice(0, 2);
    await turnOn(D[0]); await rounds(D, [0, 1]);
    await rows(D[1]); live!.library.save("habits", { ...live!.library.data("habits")!, draft: { name: "ha" } }); await tick();
    await add(D[0], "phone"); await sync(D[0]);
    await rows(D[1]); await live!.library.syncFolder(); await tick(); // open on the tablet as it comes in
    expect([live!.library.data("habits")!.draft, (live!.library.data("habits")!.habits as Row[]).map((r) => r.name).sort()]).toEqual([{ name: "ha" }, ["Run", "phone"]]);
    await add(D[1], "tablet"); await rounds(D, [1, 0]);
    for (const d of D) { expect((await rows(d)).sort()).toEqual(["Run", "phone", "tablet"]); expect(live!.library.conflicts().filter((c) => c.app === "habits" && !c.done)).toEqual([]); }
    expect(live!.lock.isLocked("habits")).toBe(true);
  }, 60_000);

  /** In step, then one field renamed on both and an entry on each; device 1 synced last and is shut. */
  async function apart() {
    const D = (await setup()).slice(0, 2);
    await turnOn(D[0]); await rounds(D, [0, 1]);
    for (const [i, d] of D.entries()) {
      const { library, lock } = await boot(d);
      await lock.unlock("habits", "Habits");
      const data = library.data("habits") as { habits: Row[] };
      library.save("habits", { ...data, habits: [...data.habits.map((r) => ({ ...r, name: `secret${i}` })), { id: `entry${i}`, name: `entry${i}` }] });
      await tick();
    }
    await rounds(D, [0, 1]);
    return D;
  }
  it("while it is locked nothing shows a name, a field or how many", async () => {
    const D = await apart();
    for (const d of D) {
      const { library } = await boot(d), list = library.conflicts().filter((c) => c.app === "habits"), told = library.inbox().filter((n) => n.app === "habits");
      expect(list).toHaveLength(1);
      expect([list[0].path, list[0].row, list[0].cell]).toEqual(["habits", undefined, undefined]);
      expect(told.length).toBeGreaterThan(0);
      expect(JSON.stringify([list, told])).not.toMatch(/secret|entry|\/name|"a"/);
    }
    for (const [i, d] of [...D.entries(), ...D.entries()]) { await rows(d); await sync(D[1 - i]); }
    for (const d of D) { // the question about the field is there now: shut again, it says nothing either
      const { library } = await boot(d), kept = JSON.parse(d.store.get("utopia:crdt")!)[0][0].k[0];
      expect(library.conflicts().filter((c) => c.app === "habits" && !c.done).map((c) => c.path)).toEqual(["habits"]);
      expect(JSON.stringify([library.conflicts(), library.inbox(), kept])).not.toMatch(/secret|entry|\/name/);
      expect(Object.values<any>(kept).filter(([r]) => r.a[0] === "habits")).toHaveLength(1); // the store's file shows neither what they are about nor how many
    }
  }, 60_000);

  it("both unlock before they sync again: the same on both, one question, and not one more write", async () => {
    const D = await apart();
    for (const d of D) await rows(d);
    await rounds(D, [0, 1], 4);
    for (const d of D) await rows(d);
    await rounds(D, [1, 0], 4);
    const at = () => D.map((d) => d.store.get("utopia:data:habits")), before = at();
    for (const d of D) {
      expect((await rows(d)).sort()).toEqual(["entry0", "entry1", "secret1"]);
      expect(live!.library.conflicts().filter((c) => c.app === "habits" && !c.done).map((c) => [c.other, c.keep])).toEqual([["secret0", "secret1"]]);
    }
    await rounds(D, [0, 1], 3);
    for (const d of D) await rows(d);
    expect(at()).toEqual(before);
  }, 60_000);

  it("a choice made on one device arrives on the other, and can be taken back", async () => {
    const D = await apart();
    await rows(D[0]);
    const mine = () => live!.library.conflicts().find((c) => c.app === "habits" && c.other === "secret0")!;
    live!.library.settle(mine().id!, "other");
    await tick();
    await rounds(D, [0, 1]);
    for (const d of D) expect((await rows(d)).sort()).toEqual(["entry0", "entry1", "secret0"]);
    await rows(D[0]);
    live!.library.settle(mine().id!, "undo");
    await tick();
    await rounds(D, [0, 1]);
    for (const d of D) expect((await rows(d)).sort()).toEqual(["entry0", "entry1", "secret1"]);
    await boot(D[0]);
    expect(() => live!.library.settle(live!.library.conflicts().find((c) => c.app === "habits")!.id!, "other")).toThrow(/locked/);
  }, 60_000);

  it("a version put back from History stands on both devices", async () => {
    const D = (await setup()).slice(0, 2);
    await turnOn(D[0]); await rounds(D, [0, 1]);
    { const { library, lock } = await boot(D[0]); await lock.unlock("habits", "Habits"); library.keep("habits", "test"); }
    await add(D[0], "later"); await rounds(D, [0, 1]);
    await add(D[1], "tablet");
    { const { library, lock } = await boot(D[0]); await lock.unlock("habits", "Habits"); library.restore("habits", library.history("habits").find((h) => h.why === "test")!.at); await tick(); }
    await rounds(D, [0, 1]);
    for (const d of D) expect((await rows(d)).sort()).toEqual(["Run", "tablet"]);
    await rounds(D, [0, 1]);
    for (const d of D) expect((await rows(d)).sort()).toEqual(["Run", "tablet"]);
  }, 60_000);

  it("the lock turned off on one while the other still uses it: locked again on both, and it says why", async () => {
    const D = (await setup()).slice(0, 2);
    await turnOn(D[0]); await rounds(D, [0, 1]);
    { const { library, lock } = await boot(D[0]); await lock.unlock("habits", "Habits"); await library.setLock("habits", false); await tick(); }
    await add(D[1], "tablet");
    await rounds(D, [0, 1]);
    for (const d of D) expect((await boot(d)).lock.isLocked("habits")).toBe(true);
    const { library } = await boot(D[0]);
    expect(library.inbox().map((n) => n.title)).toContain("Habits is locked again");
    for (const d of D) await rows(d);
    await rounds(D, [0, 1]);
    { const { library, lock } = await boot(D[0]); await lock.unlock("habits", "Habits"); await library.setLock("habits", false); await tick(); }
    await rounds(D, [0, 1]);
    for (const d of D) { expect((await boot(d)).lock.isLocked("habits")).toBe(false); expect((await rows(d)).sort()).toEqual(["Run", "tablet"]); }
  }, 60_000);

  /** The app is locked on 0 and 2, each with an entry of its own; 1 never heard of the lock and changed things in the clear. 0 has the app open as all of it comes in. */
  it("an edit in the clear comes in with another device's sealed version, while the app is open: both stay, wherever the round is cut off", async () => {
    const D = await setup(), all = ["Run", "clear", "one", "two"];
    await turnOn(D[0]); await sync(D[0]); await sync(D[2]);
    await add(D[1], "clear"); await add(D[2], "two"); await add(D[0], "one");
    await sync(D[2]); await sync(D[1]);
    const at: { d: Dev; files: Map<string, string> }[] = [];
    expect((await rows(D[0])).sort()).toEqual(["Run", "one"]);
    const put = D[0].store.set.bind(D[0].store);
    D[0].store.set = (k, v) => { const r = put(k, v); at.push({ d: { store: new Map(D[0].store), keys: new Map(D[0].keys) }, files: new Map(files) }); return r; };
    await live!.library.syncFolder(); await tick(); // open: no unlock comes first
    expect((live!.library.data("habits")!.habits as Row[]).map((r) => r.name).sort()).toEqual(all);
    D[0].store.set = put;
    const others = D.slice(1).map((d) => ({ store: new Map(d.store), keys: new Map(d.keys) }));
    expect(at.length).toBeGreaterThan(2);
    const steps = at.filter((x, i) => !i || ["utopia:data:habits", "utopia:crdt", "utopia:syncBase"].some((k) => x.d.store.get(k) !== at[i - 1].d.store.get(k)));
    for (const [step, x] of steps.entries()) {
      files.clear(); for (const [k, v] of x.files) files.set(k, v);
      const E = [x.d, ...others.map((d) => ({ store: new Map(d.store), keys: new Map(d.keys) }))];
      await rounds(E, [0, 1, 2], 2);
      for (const d of E) await rows(d);
      await rounds(E, [0, 1, 2], 2);
      for (const [i, d] of E.entries()) expect([step, i, (await rows(d)).sort()]).toEqual([step, i, all]);
    }
  }, 240_000);

  for (const how of ["keep", "other"] as const) for (const order of both) for (const locked of [true, false]) it(`an entry deleted on one, edited on the other, ${locked ? "both under the lock" : "both in the clear, then the lock turned on where it was deleted"}, ${order.join("")}: asked, and "${how}" does what it says`, async () => {
    const D = (await setup()).slice(0, 2);
    await add(D[0], "stays"); if (locked) await turnOn(D[0]);
    await rounds(D, [0, 1]);
    const change = async (d: Dev, f: (l: Row[]) => Row[]) => { await rows(d); const data = live!.library.data("habits") as { habits: Row[] }; live!.library.save("habits", { ...data, habits: f(data.habits) }); await tick(); };
    await change(D[0], (l) => l.filter((r) => r.id !== "a"));
    await change(D[1], (l) => l.map((r) => (r.id === "a" ? { ...r, name: "Run far" } : r)));
    if (!locked) await turnOn(D[0]);
    await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
    await rows(D[0]);
    const open = live!.library.conflicts().filter((c) => c.app === "habits" && !c.done), c = open.find((x) => x.cell === "name")!;
    expect(open.map((x) => [x.cell, x.gone, x.other, x.keepGone, x.keep])).not.toEqual([]);
    expect([c.gone ? "deleted" : c.other, c.keepGone ? "deleted" : c.keep].sort()).toEqual(["Run far", "deleted"]);
    live!.library.settle(c.id!, how); await tick();
    await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
    const stands = how === "keep" ? !c.keepGone : !c.gone;
    for (const d of D) {
      expect((await rows(d)).sort()).toEqual(stands ? ["Run far", "stays"] : ["stays"]);
      expect((live!.library.data("habits")!.habits as Row[]).map((r) => r.id).sort()).toEqual(stands ? ["a", "stays"] : ["stays"]);
      expect(live!.library.conflicts().filter((x) => x.app === "habits" && !x.done)).toEqual([]);
    }
  }, 60_000);

  it("killed at any step of turning the lock off: every entry is there, and it is either still locked or off", async () => {
    const D = (await setup()).slice(0, 1);
    await turnOn(D[0]); await add(D[0], "later");
    const { library, lock } = await boot(D[0]), at: Dev[] = [], put = D[0].store.set.bind(D[0].store), key = D[0].keys.set.bind(D[0].keys), cut = D[0].keys.delete.bind(D[0].keys);
    const snap = () => void at.push({ store: new Map(D[0].store), keys: new Map(D[0].keys) });
    await lock.unlock("habits", "Habits");
    D[0].store.set = (k, v) => { const r = put(k, v); snap(); return r; };
    D[0].keys.set = (k, v) => { const r = key(k, v); snap(); return r; };
    D[0].keys.delete = (k) => { const r = cut(k); snap(); return r; };
    await library.setLock("habits", false);
    expect(at.length).toBeGreaterThan(2);
    for (const [step, d] of at.entries()) {
      const { lock: l } = await boot(d), record = "habits" in JSON.parse(d.store.get("utopia:locks") ?? "{}"), sealed = d.store.get("utopia:data:habits")!.startsWith('{"$sealed":');
      expect([step, sealed && !record]).toEqual([step, false]); // the mark of a real switch-off: no record, plain data. Never the other way round
      expect([step, l.isLocked("habits")]).toEqual([step, record]);
      expect([step, (await rows(d)).sort()]).toEqual([step, ["Run", "later"]]);
      await sync(d);
      expect([step, (await rows(d)).sort()]).toEqual([step, ["Run", "later"]]);
    }
  }, 60_000);

  it("killed at any step of turning the lock on: it never looks like a lock that was turned off", async () => {
    const D = (await setup()).slice(0, 1), at: Dev[] = [];
    await boot(D[0]);
    const put = D[0].store.set.bind(D[0].store);
    D[0].store.set = (k, v) => { const r = put(k, v); at.push({ store: new Map(D[0].store), keys: new Map(D[0].keys) }); return r; };
    await turnOn(D[0]);
    const has = (d: Dev) => "habits" in JSON.parse(d.store.get("utopia:locks") ?? "{}"), from = at.findIndex(has);
    expect(from).toBeGreaterThanOrEqual(0);
    for (const [step, d] of at.entries()) {
      expect([step, has(d)]).toEqual([step, step >= from]); // before it only a round of its own (setLock): from the lock's first write on the record is there
      expect([step, d.store.get("utopia:data:habits")!.startsWith('{"$sealed":') && !has(d)]).toEqual([step, false]);
      expect([step, await rows(d)]).toEqual([step, ["Run"]]);
    }
  }, 60_000);

  for (const [label, before] of [["before there was a sync code", undefined], ["under another sync code each", "old"]] as const) it(`locked on both ${label}: once they share one, each opens the other's entries`, async () => {
    files.clear();
    const D = [dev(), dev()];
    for (const [i, d] of D.entries()) {
      if (before) d.keys.set("sync", JSON.stringify({ relay: "https://relay.example.test", code: `${before}${i}-efgh-ijkl` })); else d.keys.delete("sync");
      const { library, parsePackage } = await boot(d);
      library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
      library.save("habits", { habits: [{ id: `first${i}`, name: `first${i}` }] });
      await tick(); await turnOn(d);
    }
    for (const d of D) d.keys.set("sync", SYNC);
    await rounds(D, [0, 1], 4);
    for (const d of D) await rows(d);
    await rounds(D, [0, 1], 2);
    for (const d of D) expect((await rows(d)).sort()).toEqual(["first0", "first1"]);
  }, 60_000);
});

describe("LOCK-two-devices: what a removal left behind (ADR 0093)", () => {
  const next = (parse: (x: unknown) => unknown) => { const p = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")); return parse({ ...p, utopia: { ...p.utopia, id: "better", replaces: ["habits"] } }) as never; };
  it("a late entry of a replaced app waits while the new one is locked, and is never beside it in the clear", async () => {
    const D = (await setup()).slice(0, 2);
    await add(D[1], "tablet");
    { const { library, parsePackage } = await boot(D[0]); library.install(next(parsePackage as never), undefined, true); await library.setLock("better", true); await tick(); }
    await rounds(D, [0, 1], 4);
    for (const d of D) expect(d.store.get("utopia:crdt")).not.toMatch(/\\"better\\",[^}]*(tablet|Run)/);
    { const { library, lock } = await boot(D[0]); await lock.unlock("better", "Better"); await library.setLock("better", false); await tick(); }
    await rounds(D, [0, 1], 4);
    for (const d of D) { const { library } = await boot(d); expect((library.data("better")!.habits as Row[]).map((r) => r.name).sort()).toEqual(["Run", "tablet"]); }
  }, 60_000);
  it("a locked app removed on one device and updated on the other is back on both, locked, with its entries", async () => {
    const D = (await setup()).slice(0, 2);
    await turnOn(D[0]); await rounds(D, [0, 1]);
    { const { library } = await boot(D[0]); library.remove("habits"); await tick(); } await sync(D[0]);
    { const { library } = await boot(D[1]); library.install({ ...library.get("habits")!, description: "newer" } as never, undefined, true); await tick(); }
    await rounds(D, [1, 0], 4);
    for (const d of D) { const { lock } = await boot(d); expect(lock.isLocked("habits")).toBe(true); expect(JSON.stringify([...d.store].filter(([k]) => !k.startsWith("utopia:trash"))) + [...files.values()]).not.toContain('"Run"'); expect(await rows(d)).toEqual(["Run"]); }
  }, 60_000);
});

describe("a lock-off the power cut, while the other device's lock-off was on its way (history 381)", () => {
  /** `f`, cut at its write `k`, and the app started anew; false when it has fewer writes. */
  const cutAt = async (k: number, f: () => unknown) => { writes = 0; stopAt = k; try { await f(); } catch { /* the cut */ } const was = writes >= k; stopAt = 0; live = undefined; vi.resetModules(); return was; };
  const sealed = (d: Dev) => JSON.parse(d.store.get("utopia:data:habits") ?? "{}").$k as string | undefined;
  /** Typed as a person does: opened with the check first, where it is locked. */
  const type = async (d: Dev, t: string) => { await rows(d); const { library } = await boot(d); if (live!.lock.isLocked("habits")) await live!.lock.unlock("habits", "Habits"); library.save("habits", { ...library.data("habits"), habits: [...(library.data("habits")!.habits as Row[]), { id: t, name: t }] }); await tick(); };
  const off = async (d: Dev) => { const { library, lock } = await boot(d); await lock.unlock("habits", "Habits"); return () => library.setLock("habits", false); };
  it("whatever its write was, both open the app and have all that was typed, and so has a device that joins then", async () => {
    const red: string[] = []; let some = 0;
    for (let k = 1; ; k++) {
      const [a, b] = await setup() as [Dev, Dev];
      await turnOn(a); await sync(a); await turnOn(b); // two keys: b hadn't heard of a's lock
      await (await off(a))(); await tick(); await type(a, "from a");
      if (!(await cutAt(k, await off(b)))) break;
      some++; await sync(b); await type(b, "from b"); for (const d of [a, b, a, b]) await sync(d);
      const c = dev(); for (const d of [c, a, b, c]) await sync(d);
      for (const [n, d] of [["a", a], ["b", b], ["new", c]] as const) { const got = await rows(d).catch((e: Error) => [e.message]); if (!["Run", "from a", "from b"].every((t) => got.includes(t))) red.push(`cut at ${k}, ${n}: ${got}`); }
      if (new Set([a, b, c].map(sealed)).size > 1) red.push(`cut at ${k}: keys ${[a, b, c].map(sealed)}`);
    }
    expect(red).toEqual([]); expect(some).toBeGreaterThan(3);
  }, 240_000);
  const saved = async (D: Dev[]) => { const out: string[] = []; for (const [i, d] of D.entries()) { await type(d, `new ${i}`); out.push(sealed(d) ?? "plain"); for (const x of D) await sync(x); } return out; };
  it.each([true, false])("after a device was removed, a lock put back leads to the new key: what was sealed before that, and a round that failed (the others heard of the removal first: %s)", async (first) => {
    const [a, b, lost] = await setup() as [Dev, Dev, Dev]; for (const d of [a, b, lost]) d.keys.set("LK", "1");
    await turnOn(a); for (const d of [a, b, lost, a]) await sync(d); const old = sealed(lost);
    await type(a, "offline"); a.keys.set("LK", "2"); b.keys.set("LK", "2"); if (first) await sync(b);
    down = true; await sync(a).catch(() => undefined); down = false; expect(sealed(a)).toBe(old);
    if (!first) await sync(b);
    await (await off(b))(); await tick(); await sync(b); for (let i = 0; i < 3; i++) for (const d of [a, b]) await sync(d);
    const c = dev(); c.keys.set("LK", "2"); await sync(c);
    for (const d of [a, b, c]) expect((await rows(d)).sort()).toEqual(["Run", "offline"]);
    for (const k of await saved([a, b, c])) expect(k).not.toBe(old);
  }, 60_000);
  it("the same with the lock's record gone on both sides: the lock-off cut anywhere, after a removal", async () => {
    const red: string[] = [];
    for (let k = 1; ; k++) {
      const [a, b] = await setup() as [Dev, Dev]; for (const d of [a, b]) d.keys.set("LK", "1");
      await turnOn(a); await sync(a); await turnOn(b); const old = [sealed(a), sealed(b)];
      for (const d of [a, b]) d.keys.set("LK", "2");
      await (await off(a))(); await tick(); await type(a, "from a");
      if (!(await cutAt(k, await off(b)))) break;
      for (const d of [b, a, b, a, b]) await sync(d);
      const c = dev(); c.keys.set("LK", "2"); for (const d of [c, a, b, c]) await sync(d);
      for (const [n, d] of [["a", a], ["b", b], ["new", c]] as const) { const got = await rows(d).catch((e: Error) => [e.message]); if (!["Run", "from a"].every((t) => got.includes(t))) red.push(`cut at ${k}, ${n}: ${got}`); }
      const now = await saved([a, b, c]).catch((e: Error) => [e.message]); if (now.some((x) => old.includes(x) || / /.test(x)) || new Set(now).size > 1) red.push(`cut at ${k}: sealed with ${now}, before the removal ${old}`);
    }
    expect(red).toEqual([]);
  }, 240_000);
  describe("a record that names no key yet", () => {
    /** The app locked on two devices in step, before a removal that `heard` know of; then the record is empty in what comes in. */
    const empty = async (heard: number) => { const D = (await setup()).slice(0, 2); for (const d of D) d.keys.set("LK", "1"); await turnOn(D[0]); for (const i of [0, 1, 0]) await sync(D[i]); await type(D[1], "typed"); for (const i of [1, 0, 1]) await sync(D[i]); for (const d of D.slice(0, heard)) d.keys.set("LK", "2"); return { D, old: sealed(D[0])!, all: { ...JSON.parse(D[0].store.get("utopia:locks")!), habits: {} } }; };
    const rec = (d: Dev) => JSON.parse(d.store.get("utopia:locks")!).habits as { s?: string; w?: string };
    it("a device whose own record is good keeps its entries readable, with the app shut, its key in the Keychain or not", async () => {
      for (const key of [true, false]) {
        const { D: [a], old, all } = await empty(2), was = a.store.get("utopia:data:habits")!; if (!key) a.keys.delete("lock.habits");
        const { lock, library } = await boot(a); lock.takeLocks(all, () => JSON.parse(was), ["habits"]); library.snapshot(); // in the background: nobody has opened it
        expect(rec(a).w).toBeTruthy(); expect(a.store.get("utopia:data:habits")).toBe(was); expect((await rows(a)).sort()).toEqual(["Run", "typed"]);
        await type(a, "new"); expect(sealed(a)).not.toBe(old);
      }
    });
    it("filled on two devices at once, one of which hasn't heard of the removal: one key in the end, and not the removed device's", async () => {
      const { D: [a, b], old, all } = await empty(1);
      for (const d of [a, b]) { const { lock, library } = await boot(d); d.store.set("utopia:locks", JSON.stringify(all)); d.keys.delete("lock.habits"); lock.takeLocks(all, () => JSON.parse(d.store.get("utopia:data:habits")!), ["habits"]); library.snapshot(); live = undefined; vi.resetModules(); }
      await sync(b); b.keys.set("LK", "2"); for (const d of [a, b, a, b]) await sync(d);
      const c = dev(); c.keys.set("LK", "2"); await sync(c); for (const d of [a, b, c]) expect((await rows(d)).sort()).toEqual(["Run", "typed"]);
      const now = await saved([a, b, c]); expect(new Set(now).size).toBe(1); expect(now[0]).not.toBe(old);
    }, 60_000);
    it("a newer lock's own record stays when an older sealed version comes with none", async () => {
      const crdt = await import("@utopia/runtime/session/crdt"), s = crdt.load(undefined), row = '["locks"]', seal = (k: string) => JSON.stringify({ $sealed: "00", $k: k });
      s.setCell("j", '["data"]', "habits", seal("k1")); s.setCell("j", row, "habits#k1", '{"s":"1","w":"e1"}'); s.setCell("j", row, "habits", '{"s":"1","w":"r1"}');
      const older = JSON.parse(JSON.stringify(s.getMergeableContent())); await tick();
      s.setCell("j", '["data"]', "habits", seal("k2")); s.setCell("j", row, "habits#k2", '{"s":"1","w":"e2"}'); s.setCell("j", row, "habits", '{"s":"1","w":"r2"}'); s.delCell("j", row, "habits#k1", true);
      crdt.take(s, { crdt: older }); expect(s.getRow("j", row)).toEqual({ "habits#k2": '{"s":"1","w":"e2"}', habits: '{"s":"1","w":"r2"}' });
    });
  });
  it("data sealed with a key that isn't here stays as it came: not opened, not sealed anew, and no lock record names another key for it", async () => {
    const [a, b] = await setup() as [Dev, Dev]; await turnOn(a); await turnOn(b); // each its own key
    const came = a.store.get("utopia:data:habits")!, { lock } = await boot(b), all = JSON.parse(b.store.get("utopia:locks")!);
    delete all.habits; b.store.set("utopia:data:habits", came); b.store.set("utopia:locks", JSON.stringify(all)); lock.takeLocks(undefined, () => JSON.parse(came), ["habits"]);
    for (let i = 0; i < 2; i++) { const now = await boot(b); now.library.snapshot(); await expect(now.lock.unlock("habits", "Habits")).rejects.toThrow(/another key/); expect(b.store.get("utopia:data:habits")).toBe(came); expect(JSON.parse(b.store.get("utopia:locks")!).habits.w).toBeUndefined(); live = undefined; vi.resetModules(); }
  });
  describe("two devices that come from 2.8.9 with the app sealed, and the lock's record and keys gone from what they sync", () => {
    /** The app locked on both and in step; then the lock's cells are deleted in every store, as a lock-off that lost did, and the first device has `left` for its lock. */
    const broken = async (left: "nothing" | "another key") => {
      const crdt = await import("@utopia/runtime/session/crdt"), D = await setup(); await turnOn(D[0]); for (const i of [0, 1, 0, 1]) await sync(D[i]); await type(D[1], "typed"); await sync(D[1]); await sync(D[0]);
      const cutOut = (text: string) => { const x = JSON.parse(text), s = crdt.load(x.crdt ?? x), row = '["locks"]'; for (const k of Object.keys(s.getRow("j", row))) s.delCell("j", row, k, true); const c = s.getMergeableContent(); return JSON.stringify(x.crdt ? { ...x, crdt: c } : c); };
      for (const d of [D[0], D[1]]) d.store.set("utopia:crdt", cutOut(d.store.get("utopia:crdt")!));
      files.clear(); // (sealed there: the first round writes it anew from the first device)
      D[0].store.set("utopia:locks", JSON.stringify({ habits: {} })); for (const k of [...D[0].keys.keys()]) if (k.startsWith("lock.habits")) D[0].keys.delete(k);
      if (left === "another key") D[0].keys.set("lock.habits", "11".repeat(32));
      live = undefined; vi.resetModules();
      return D;
    };
    it.each(["nothing", "another key"] as const)("the one that still has them gives them back, to the other (%s left there) and to a new device", async (left) => {
      const [a, b] = await broken(left), c = dev(); await type(b, "after"); for (const d of [a, b, a, b, a, c]) await sync(d); // the second round of the one that has them sends them
      for (const d of [a, b, c]) expect((await rows(d)).sort()).toEqual(["Run", "after", "typed"]);
      expect(new Set([a, b, c].map(sealed)).size).toBe(1);
    }, 60_000);
    it("they are sent once: not again in the rounds after, whether the other device has answered by then or not", async () => {
      const crdt = await import("@utopia/runtime/session/crdt"), [a, b] = await broken("nothing"), cells = (d: Dev) => JSON.stringify((crdt.load(JSON.parse(d.store.get("utopia:crdt")!)).getMergeableContent() as never as [[{ j: [Record<string, unknown>] }]])[0][0].j[0]['["locks"]']);
      const run = async (d: Dev, n: number) => { const was: string[] = [cells(d)]; for (let i = 0; i < n; i++) { await sync(d); was.push(cells(d)); } return was.filter((x, i) => i && x !== was[i - 1]).length; };
      await sync(a);
      await sync(b); // hears that they are gone there
      expect(await run(b, 5)).toBe(1); // sends them, while the other says nothing
      expect(JSON.parse(cells(b))[0].habits[0]).toContain('"w"'); // the record too, over the other's empty one
      await sync(a); expect(await rows(a)).toEqual(await rows(b));
      expect([await run(b, 3), await run(a, 3), await run(b, 3)]).toEqual([0, 0, 0]);
      const rest = JSON.stringify([...files]); await sync(b); expect(JSON.stringify([...files])).toBe(rest); // as with any app: a second round in a row writes nothing
    }, 60_000);
    it("where none has them the sealed data stays as it is, and the app says that the key isn't here", async () => {
      const [a, b] = await broken("another key"), was = a.store.get("utopia:data:habits"); b.store.set("utopia:locks", JSON.stringify({ habits: {} })); for (const k of [...b.keys.keys()]) if (k.startsWith("lock.habits")) b.keys.delete(k);
      for (const d of [a, b, a, b]) await sync(d);
      for (const d of [a, b]) { expect(d.store.get("utopia:data:habits")).toBe(was); await expect(rows(d)).rejects.toThrow(/key/); expect(JSON.parse(d.store.get("utopia:locks")!).habits.w).toBeUndefined(); }
    }, 60_000);
  });
});

describe("another sync code taken, with the program stopped at any of its writes", () => {
  const to = { relay: "", code: "mnop-qrst-uvwx" };
  const put = (m: Map<string, string>) => { files.clear(); for (const [k, v] of m) files.set(k, v); };
  /** a and b share a locked app under the old code, a has a text it hasn't sent; the new place has a device of its own. a's coming over stops at write `k`. */
  const cut = async (k: number, over: (d: Dev) => Promise<unknown>) => {
    const [a, b] = await setup() as [Dev, Dev]; await turnOn(a); for (const d of [a, b, a]) await sync(d); await add(a, "unsent"); const old = new Map(files);
    files.clear(); const there = dev(); there.keys.clear(); (await boot(there)).library.setSync(to); await sync(there); await sync(there);
    await boot(a); writes = 0; stopAt = k; await over(a).catch(() => undefined); const hits = writes >= k; stopAt = 0; live = undefined; vi.resetModules();
    return { a, b, there, old, hits };
  };
  const comeOver = async () => (await import("@utopia/device/startOver")).comeOver(to), code = async (d: Dev) => (await boot(d)).library.vaultCode();
  const settle = async (d: Dev) => { const held = await import("@utopia/sync/hold"), { library } = await boot(d); for (const g of held.heldGroups()) held.takeHeld(g.id, (x) => library.nearTake(x)); await tick(); };
  const want = async (k: number, who: string, d: Dev, red: string[]) => { const got = await rows(d).catch((e: Error) => [e.message]); if (!["Run", "unsent"].every((t) => got.includes(t))) red.push(`write ${k}, ${who}: ${got}`); };
  /** "Sync now", as Settings does it: also where the coming over isn't finished. */
  const syncNow = async (d: Dev) => { await boot(d); await (await import("@utopia/device/startOver")).bringOver().catch(() => undefined); await sync(d).catch(() => undefined); };
  it.each(["then what was kept aside is taken", "and before that the person tried to take what was kept aside"])("gone on with by Sync now, %s: the lock opens here and on the device of the new place, with what was typed", async (when) => {
    const red: string[] = [], said1 = new Set<string>();
    for (let k = 1; ; k++) {
      const { a, there, hits } = await cut(k, comeOver); if (await code(a) !== to.code) { await boot(a); await comeOver().catch(() => undefined); }
      if (when.startsWith("and")) { const midway = ["utopia:startOverOwn", "utopia:overSort"].every((x) => a.store.get(x)), said = await settle(a).then(() => "", (e: Error) => e.message); if (midway && said) said1.add(said); }
      for (let i = 0; i < 2; i++) { await syncNow(a); await settle(a); } for (const d of [a, there, a, there]) await sync(d).catch(() => undefined);
      await want(k, "here", a, red); await want(k, "there", there, red);
      if (!hits) break;
    }
    expect(red).toEqual([]);
    if (when.startsWith("and")) { expect(said1.size).toBe(1); expect([...said1][0]).toMatch(/Tap Sync now/); }
  }, 600_000);
  it("left at the old code by the stop, and the person stays there: nothing typed is taken for sent", async () => {
    const red: string[] = []; let some = 0;
    for (let k = 1; ; k++) {
      const { a, b, old, hits } = await cut(k, comeOver); if (!hits) break; if (await code(a) === to.code) continue;
      some++; put(old); for (const d of [a, b, a, b]) await sync(d); await want(k, "here", a, red); await want(k, "the old other one", b, red);
    }
    expect(some).toBeGreaterThan(0); expect(red).toEqual([]);
  }, 300_000);
});
