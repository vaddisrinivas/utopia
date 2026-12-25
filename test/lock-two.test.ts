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
