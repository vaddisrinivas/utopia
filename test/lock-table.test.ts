// What one device does to a row in the clear, before or after another turns the app's lock on (or on and off again) without it hearing of that: nothing is lost, nothing comes back, and only what both changed is asked.
import { appendFileSync, readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { hexToBytes } from "@noble/ciphers/utils.js";
import type { Store } from "@utopia/sync/folder";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-local-authentication", () => ({ getEnrolledLevelAsync: async () => 2, authenticateAsync: async () => ({ success: true }) }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => (x === "expo-notifications" ? { setNotificationHandler() {}, addNotificationResponseReceivedListener: () => ({ remove() {} }) } : {}));

type Dev = { n: number; store: Map<string, string>; keys: Map<string, string> };
const SYNC = JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
let devices = 0;
const dev = (): Dev => ({ n: devices++, store: new Map(), keys: new Map([["sync", SYNC]]) });
// LOCK_KEEP (scripts/lock-large.sh): every write of every device also goes to disk, so what is stored can be read after the process dies.
let journal: string | undefined;
const kept = (where: "store" | "keys" | "file", key: string, value: string | null, map: Map<string, string>) => {
  if (value === null) map.delete(key); else map.set(key, value);
  if (journal) appendFileSync(journal, `${JSON.stringify([where, cur.n, key, value])}\n`);
};
let cur: Dev = dev();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => cur.keys.get(n) ?? "", setSecret: (n: string, v: string) => kept("keys", n, v || null, cur.keys) }));
const files = new Map<string, string>();
let meanwhile: (() => void) | undefined; // once, while the next round is out
const folder: Store = { name: "test", list: async () => { const f = meanwhile; meanwhile = undefined; f?.(); return [...files.keys()]; }, read: async (n) => files.get(n) ?? null, write: async (n, t) => kept("file", n, t, files), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n) => kept("file", n, null, files), url: async (n) => n };
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => cur.store.get(k) ?? null, setItem: (k: string, v: string) => kept("store", k, String(v), cur.store), removeItem: (k: string) => kept("store", k, null, cur.store), clear: () => cur.store.clear() } });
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
afterEach(() => void vi.useRealTimers());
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
const start = [{ id: "a", name: "Run" }, { id: "b", name: "Read" }];

async function setup() {
  files.clear();
  const D = [dev(), dev(), dev()];
  const { library, parsePackage } = await boot(D[0]);
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: start });
  for (const i of [0, 1, 2, 0]) await sync(D[i]);
  return D;
}
/** Opens the app after a restart and reads its rows. */
async function rows(d: Dev) {
  const { library, lock } = await boot(d);
  if (lock.isLocked("habits")) expect(await lock.unlock("habits", "Habits")).toBe(true);
  return (library.data("habits")!.habits as Row[]).map((r) => r.name);
}

const rounds = async (D: Dev[], order: number[], n = 3) => { for (let i = 0; i < n; i++) for (const j of order) await sync(D[j]); };
const both = [[0, 1], [1, 0]];

type Change = (l: Row[]) => Row[];
const theirs: Record<string, Change | undefined> = {
  nothing: undefined,
  edits: (l) => l.map((r) => (r.id === "b" ? { ...r, name: "Read1" } : r)),
  deletes: (l) => l.filter((r) => r.id !== "b"),
  adds: (l) => [...l, { id: "n", name: "New" }],
};
/** Changes the rows on `d`, opening the app first where it is locked. */
async function change(d: Dev, f?: Change) {
  if (!f) return;
  await rows(d);
  const data = live!.library.data("habits") as { habits: Row[] };
  live!.library.save("habits", { ...data, habits: f(data.habits) });
  await tick();
}
const turn = async (d: Dev, on: boolean) => { if (!on) await rows(d); expect(await (on ? await boot(d) : live!).library.setLock("habits", on)).toBe(true); await tick(); };

for (const lock of ["on", "on and off"]) for (const mine of ["leaves it", "edits it too"]) for (const [what, f] of Object.entries(theirs)) for (const when of f ? ["before", "after"] : ["after"]) for (const order of both) {
  it(`lock ${lock}, its device ${mine}; the other ${what} ${when} it, synced ${order.join("")}`, async () => {
    const D = (await setup()).slice(0, 2), edited = mine === "edits it too";
    if (when === "before") await change(D[1], f);
    await turn(D[0], true);
    if (edited) await change(D[0], (l) => l.map((r) => (r.id === "b" ? { ...r, name: "Read0" } : r)));
    if (lock === "on and off") await turn(D[0], false);
    if (when === "after") await change(D[1], f);
    await rounds(D, order);
    for (const d of D) await rows(d);
    await rounds(D, order);
    const got = [];
    for (const d of D) { const l = (await rows(d)).map(String).sort(); got.push({ rows: l.join(), locked: live!.lock.isLocked("habits"), asked: live!.library.conflicts().filter((c) => c.app === "habits" && !c.done).map((c) => `${c.cell}:${c.gone ? "deleted" : String(c.other)}/${c.keepGone ? "deleted" : String(c.keep)}`).sort().join() }); }
    if (process.env.LOCK_TABLE) appendFileSync(process.env.LOCK_TABLE, [lock, mine, what, when, order.join(""), ...got.flatMap((g) => [g.rows, g.locked, g.asked.slice(0, 200) || "-"])].join(" | ") + "\n");
    // after on and off every row is a new edit: a change it didn't know is asked where the device that had the lock hears of it first
    const known = lock === "on and off" && !edited && order[0] === 1, clash = (edited || known) && (what === "edits" || what === "deletes"), b = edited ? "Read0" : "Read";
    const may = clash ? [[b, "Run"], what === "edits" ? ["Read1", "Run"] : ["Run"]] : [what === "edits" ? ["Read1", "Run"] : what === "deletes" ? ["Run"] : what === "adds" ? ["New", b, "Run"] : [b, "Run"]];
    expect(may.map((l) => l.join())).toContain(got[0].rows);
    expect(got[1]).toEqual(got[0]);
    expect([got[0].locked, got[0].asked !== ""]).toEqual([lock === "on", clash]);
    if (clash) expect(got[0].asked + got[0].rows).toMatch(what === "edits" ? /(?=.*Read[0,])(?=.*Read1)/ : /(?=.*Read)(?=.*deleted)/);
    if (!clash) return;
    await rows(D[0]); // an answer does what it says, on both: the whole entry, or none of it
    const c = live!.library.conflicts().find((x) => x.app === "habits" && !x.done && x.cell === "name")!, how = when === "before" ? "keep" : "other", chosen = how === "keep" ? (c.keepGone ? undefined : c.keep) : c.gone ? undefined : c.other;
    live!.library.settle(c.id!, how); await tick();
    await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
    for (const d of D) {
      await rows(d);
      expect((live!.library.data("habits")!.habits as Row[]).map((r) => `${r.id} ${r.name}`).sort()).toEqual(["a Run", ...(chosen === undefined ? [] : [`b ${String(chosen)}`])]);
      expect(live!.library.conflicts().filter((x) => x.app === "habits" && !x.done)).toEqual([]);
    }
  }, 60_000);
}
for (const order of both) it(`a clear edit that met the lock, and the lock is off before it was put together: the newer one from under the lock stands, and it is asked, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2);
  await change(D[1], theirs.edits);
  await turn(D[0], true);
  await sync(D[0]); await sync(D[1]); // the other one hears of the lock and isn't opened
  await change(D[0], (l) => l.map((r) => (r.id === "b" ? { ...r, name: "Read0" } : r)));
  await turn(D[0], false);
  await rounds(D, order);
  for (const d of D) {
    expect([(await rows(d)).sort(), live!.lock.isLocked("habits")]).toEqual([["Read0", "Run"], false]);
    expect(live!.library.conflicts().filter((x) => x.app === "habits" && !x.done).map((x) => [x.other, x.keep])).toEqual([["Read1", "Read0"]]);
  }
}, 60_000);
// What the lock took out is marked "in the sealed data", not "deleted": once the lock is off, what isn't in the data any more must be a real delete, or an older row of a device that was away brings it back.
for (const when of ["under the lock", "just before it"]) for (const away of [true, false]) for (const order of both) it(`an entry deleted ${when} stays deleted once the lock is off, the other device ${away ? "away all that time" : "there in between"}, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2);
  if (when === "just before it") await change(D[0], theirs.deletes);
  await turn(D[0], true);
  if (when === "under the lock") await change(D[0], theirs.deletes);
  if (!away) await rounds(D, order, 1);
  await turn(D[0], false);
  await rounds(D, order);
  for (const d of D) expect([await rows(d), live!.lock.isLocked("habits"), live!.library.conflicts().filter((x) => x.app === "habits" && !x.done)]).toEqual([["Run"], false, []]);
}, 60_000);
for (const what of ["edits", "deletes", "adds"]) for (const order of both) it(`the other ${what} while the round is out that brings it the lock: that is there once the app is open, on both, and nothing is asked, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2), after = theirs[what]!(start);
  await turn(D[0], true); await sync(D[0]);
  const { library, lock } = await boot(D[1]); let typed = false;
  meanwhile = () => { expect(lock.isLocked("habits")).toBe(false); library.save("habits", { habits: after }); typed = true; };
  await sync(D[1]);
  expect([typed, lock.isLocked("habits")]).toEqual([true, true]);
  await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
  for (const d of D) expect([(await rows(d)).sort(), live!.library.conflicts().filter((x) => x.app === "habits" && !x.done)]).toEqual([after.map((r) => r.name).sort(), []]);
}, 60_000);
for (const order of both) it(`the same entry edited on both while the round is out that brings the lock, and no room for the question at the unlock: the next one asks it, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2), name = (n: string) => (l: Row[]) => l.map((r) => (r.id === "b" ? { ...r, name: n } : r));
  await turn(D[0]!, true); await change(D[0]!, name("Read0")); await sync(D[0]!);
  const { library } = await boot(D[1]!), set = localStorage.setItem;
  meanwhile = () => void library.save("habits", { habits: name("Read1")(start) });
  await sync(D[1]!);
  localStorage.setItem = (k, v) => { if (k === "utopia:crdt") throw new Error("full"); set(k, v); };
  try { await rows(D[1]!); await tick(); } finally { localStorage.setItem = set; }
  await rows(D[1]!); await rounds(D, order);
  for (const d of D) { await rows(d); expect(live!.library.conflicts().filter((x) => x.app === "habits" && !x.done).map((x) => [x.other, x.keep].sort())).toEqual([["Read0", "Read1"]]); }
}, 60_000);
/** What each device shows, and what it asks, the two sides of each question in order. */
const state = async (D: Dev[]) => {
  const out = [];
  for (const d of D) out.push({ rows: (await rows(d)).sort(), asked: live!.library.conflicts().filter((x) => x.app === "habits" && !x.done).map((x) => [x.gone ? "deleted" : String(x.other), x.keepGone ? "deleted" : String(x.keep)].sort().join("/")) });
  return out;
};
for (const order of both) {
  for (const met of [false, true]) it(`an entry edited on one while the other locked, deleted it and turned the lock off${met ? ", the edit having met the lock but not put together" : ""}: it is asked, synced ${order.join("")}`, async () => {
    const D = (await setup()).slice(0, 2);
    await change(D[1], theirs.edits);
    await turn(D[0], true);
    if (met) { await sync(D[0]); await sync(D[1]); } // the other one hears of the lock and isn't opened
    await change(D[0], theirs.deletes);
    await turn(D[0], false);
    await rounds(D, order);
    const [a, b] = await state(D);
    expect(a).toEqual(b);
    expect(a!.asked).toContain("Read1/deleted");
  }, 60_000);
  it(`an entry added on one while the other locked, deleted another and turned the lock off: it is there, synced ${order.join("")}`, async () => {
    const D = (await setup()).slice(0, 2);
    await turn(D[0], true);
    await change(D[1], theirs.adds);
    await change(D[0], theirs.deletes);
    await turn(D[0], false);
    await rounds(D, order);
    expect(await state(D)).toEqual([0, 1].map(() => ({ rows: ["New", "Run"], asked: [] })));
  }, 60_000);
  it(`the lock's own removals come late, to a device that never heard of the lock: they are no question, synced ${order.join("")}`, async () => {
    const D = (await setup()).slice(0, 2);
    await turn(D[0], true);
    await sync(D[0]);
    await turn(D[0], false);
    await change(D[1], theirs.edits);
    await rounds(D, order);
    const [a, b] = await state(D);
    expect(a).toEqual(b);
    expect(a!.asked.join()).not.toContain("deleted");
  }, 60_000);
}
for (const how of ["keep", "other"] as const) for (const order of both) it(`a lock from before the times were sealed: one question for the app, nothing dropped until it is answered with "${how}", synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0], true);
  D[0].store.set("utopia:data:habits", JSON.stringify(live!.lock.sealWith("habits", hexToBytes(D[0].keys.get("lock.habits")!), { habits: start }))); // as the update finds it: the data alone
  await change(D[1], (l) => [...theirs.edits!(l), { id: "n", name: "New" }]);
  await rounds(D, order);
  for (const d of D) {
    expect((await rows(d)).sort()).toEqual(["Read", "Run"]);
    const open = live!.library.conflicts().filter((x) => x.app === "habits" && !x.done), named = (v: unknown) => (v as { habits: Row[] }).habits.map((r) => r.name).sort();
    expect(open.map((x) => [named(x.keep), named(x.other)])).toEqual([[["Read", "Run"], ["New", "Read1", "Run"]]]);
    expect(open[0]!.path).toContain("Entries deleted before the update may be back in it.");
    await rows(d); // unlocked once more: told once all the same
    expect(live!.library.inbox().filter((n) => n.app === "habits").map((n) => n.body)).toEqual(["Both versions are kept. Open Conflicts to choose."]);
  }
  await rows(D[0]);
  live!.library.settle(live!.library.conflicts().find((x) => x.app === "habits" && !x.done)!.id!, how); await tick();
  await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
  expect(await state(D)).toEqual([0, 1].map(() => ({ rows: how === "keep" ? ["Read", "Run"] : ["New", "Read1", "Run"], asked: [] })));
}, 60_000);
for (const how of ["keep", "other"] as const) it(`a lock from before the times were sealed can't be turned off while its question is open; answered with "${how}" it can, and both versions are there, one in the app and one in History`, async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0], true);
  D[0].store.set("utopia:data:habits", JSON.stringify(live!.lock.sealWith("habits", hexToBytes(D[0].keys.get("lock.habits")!), { habits: start })));
  await change(D[1], (l) => [...theirs.edits!(l), { id: "n", name: "New" }]);
  await rounds(D, both[0]);
  const [d] = D as [Dev];
  await rows(d);
  const { library, lock } = live!, was = d.store.get("utopia:data:habits");
  await expect(library.setLock("habits", false)).rejects.toThrow("Open Conflicts to choose");
  const { restoreBackup } = await import("@utopia/device/backup"), plain = { utopia: "backup", v: 1, at: Date.now(), apps: { habits: library.get("habits") }, order: ["habits"], data: { habits: { habits: start } }, grants: {}, folders: [], pinned: [] };
  expect(() => restoreBackup(plain as never, "replace")).toThrow("Open Conflicts to choose"); // a plain backup takes the lock off too
  expect([lock.isLocked("habits"), d.store.get("utopia:data:habits")]).toEqual([true, was]);
  library.settle(library.conflicts().find((x) => x.app === "habits" && !x.done)!.id!, how); await tick();
  expect(await library.setLock("habits", false)).toBe(true);
  const all = [library.data("habits"), ...library.history("habits").map((h) => h.data)].map((x) => ((x as { habits?: Row[] } | undefined)?.habits ?? []).map((r) => r.name).sort().join()), mine = "Read,Run", other = "New,Read1,Run";
  expect([lock.isLocked("habits"), all[0], all.slice(1).includes(how === "keep" ? other : mine)]).toEqual([false, how === "keep" ? mine : other, true]);
}, 60_000);
for (const old of [true, false]) for (const order of both) it(`the lock${old ? ", from before the times were sealed," : ""} is turned off on a device that hasn't heard what waits on the other: that is there or asked, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0], true);
  if (old) D[0].store.set("utopia:data:habits", JSON.stringify(live!.lock.sealWith("habits", hexToBytes(D[0].keys.get("lock.habits")!), { habits: start })));
  await sync(D[0]);
  await change(D[1], (l) => [...theirs.edits!(l), { id: "n", name: "New" }]);
  await sync(D[1]); // it hears of the lock: what it typed waits there
  await turn(D[0], false);
  await rounds(D, order);
  const [a, b] = await state(D);
  expect(a).toEqual(b);
  expect(a!.rows).toContain("New");
  expect([...a!.rows, ...a!.asked.flatMap((x) => x.split("/"))]).toContain("Read1");
}, 60_000);
for (const order of both) it(`the lock turned off on a device that hasn't heard what the other changed under it: it stays locked on both with what each did, "deleted" is no answer, and off again it is off, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0], true);
  for (const d of [D[0], D[1], D[0]]) await sync(d);
  await change(D[1], (l) => [...theirs.edits!(l), { id: "n", name: "New" }]);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 }); // turned off well after that edit, not in the same moment
  await turn(D[0], false);
  await change(D[0], (l) => [...l, { id: "m", name: "Mine" }]);
  await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
  for (const d of D) {
    const got = await rows(d), asked = live!.library.conflicts().filter((x) => x.app === "habits" && !x.done);
    expect([live!.lock.isLocked("habits"), ["Run", "New", "Mine"].filter((n) => !got.includes(n)), asked.filter((x) => x.gone || x.keepGone)]).toEqual([true, [], []]);
    expect([...got, ...asked.flatMap((x) => [x.other, x.keep])]).toContain("Read1");
  }
  for (const c of live!.library.conflicts().filter((x) => x.app === "habits" && !x.done)) live!.library.settle(c.id!, "keep");
  await tick(); await rounds(D, order);
  await turn(D[0], false); await rounds(D, order);
  for (const d of D) { const got = await rows(d); expect([live!.lock.isLocked("habits"), ["Run", "New", "Mine"].filter((n) => !got.includes(n))]).toEqual([false, []]); }
}, 60_000);
// The one that edited under the lock stays away, or is lost: whoever opened the app and turned the lock off again has decided about what it left.
for (const last of [0, 2]) for (const back of [false, true]) it(`edits under the lock by a device that ${back ? "comes back late with more" : "never comes back"}: turned off once more, by ${last ? "another" : "the same"} device, the lock is off for good`, async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  try {
    const D = await setup(), here = [D[0], D[2]], off = () => here.map((d) => { cur = d; return live!.lock.isLocked("habits"); }), later = () => vi.setSystemTime(Date.now() + 60_000);
    await turn(D[0], true);
    for (const i of [0, 1, 2, 0]) await sync(D[i]);
    await change(D[1], (l) => [...l, { id: "n", name: "New" }]);
    await sync(D[1]);
    if (back) await change(D[1], (l) => [...l, { id: "m", name: "Later" }]);
    later();
    await turn(D[0], false);
    await rounds(here, [0, 1], 2);
    expect(off()).toEqual([true, true]);
    expect(await rows(D[last])).toContain("New");
    later();
    await turn(D[last], false);
    await rounds(here, [0, 1]);
    expect(off()).toEqual([false, false]);
    await change(D[0], (l) => [...l, { id: "p", name: "Plain" }]);
    await rounds(here, [1, 0]);
    expect(off()).toEqual([false, false]);
    for (const d of here) expect((await rows(d)).sort()).toEqual(["New", "Plain", "Read", "Run"]);
    if (!back) return;
    later();
    await rounds(D, [1, 0, 2]); for (const d of D) await rows(d); await rounds(D, [1, 0, 2]);
    const again = off();
    expect(again[0]).toBe(again[1]);
    if (again[0]) { await turn(D[0], false); await rounds(D, [0, 1, 2]); }
    for (const d of D) { expect((await rows(d)).sort()).toEqual(["Later", "New", "Plain", "Read", "Run"]); expect(live!.lock.isLocked("habits")).toBe(false); }
  } finally { vi.useRealTimers(); }
}, 120_000);
for (const inUse of [false, true]) it(`the mark of a version the lock came back with ${inUse ? "stays while that version is in use, so that the lock can still be turned off" : "goes with the clean-up, and the lock stays off"}`, async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  try {
    const D = await setup(), here = [D[0], D[2]], marks = () => here.map((d) => /"u\d+":\["\d/.test(d.store.get("utopia:crdt")!));
    await turn(D[0], true);
    for (const i of [0, 1, 2, 0]) await sync(D[i]);
    await change(D[1], (l) => [...l, { id: "n", name: "New" }]); await sync(D[1]);
    vi.setSystemTime(Date.now() + 60_000);
    await turn(D[0], false); await rounds(here, [0, 1], 2);
    expect(marks()).toEqual([true, true]);
    if (!inUse) { vi.setSystemTime(Date.now() + 60_000); await turn(D[0], false); await rounds(here, [0, 1], 2); }
    for (let month = 0; month < 9; month++) { vi.setSystemTime(Date.now() + 30 * 864e5); await rounds(here, [0, 1], 1); }
    await rounds(here, [0, 1], 2);
    expect(marks()).toEqual([inUse, inUse]);
    if (inUse) { await turn(D[0], false); await rounds(here, [0, 1], 2); }
    for (const d of here) { expect([(await rows(d)).sort(), live!.lock.isLocked("habits")]).toEqual([["New", "Read", "Run"], false]); }
  } finally { vi.useRealTimers(); }
}, 60_000);
// What was sealed under the lock and the lock-off hadn't seen arrives as the folder or the relay has it: any order, twice, from one writer or two.
for (const [who, order] of [["one", [0, 1, 2]], ["one", [2, 0, 1]], ["one", [1, 1, 2, 0, 2]], ["one, its clock put back in between,", [0, 1, 2]], ["one, its clock put back in between,", [2, 1, 0]], ["two", [1, 3, 0, 2]], ["two", [4, 0, 3, 1, 3, 2, 5]]] as const) it(`several versions sealed by ${who} that the lock-off hadn't seen, taken in as ${order.join("")}: the lock stays, and everything is there on every device`, async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  try {
    const all = await setup(), D = who === "two" ? all : all.slice(0, 2), ids = D.map((_, i) => i), seen: Map<string, string>[] = [], names: string[] = [];
    await turn(D[0], true);
    for (const i of [...ids, ...ids]) await sync(D[i]);
    const began = new Map(files);
    for (const d of D.slice(1)) {
      files.clear(); for (const [n, x] of began) files.set(n, x);
      for (const k of [0, 1, 2]) {
        vi.setSystemTime(Date.now() + (who.includes("clock") && k === 2 ? -3_600_000 : 200));
        names.push(`New${names.length}`); await change(d, (l) => [...l, { id: names.at(-1)!, name: names.at(-1)! }]);
        await sync(d); seen.push(new Map(files));
      }
    }
    if (who.includes("clock")) vi.setSystemTime(Date.now() + 3_600_000);
    vi.setSystemTime(Date.now() + 60_000);
    await turn(D[0], false); await change(D[0], (l) => [...l, { id: "m", name: "Mine" }]);
    for (const i of order) { files.clear(); for (const [n, x] of seen[i]) files.set(n, x); await sync(D[0]); }
    await rounds(D, ids); for (const d of D) await rows(d); await rounds(D, ids);
    for (const d of D) expect([(await rows(d)).sort(), live!.lock.isLocked("habits"), live!.library.conflicts().filter((x) => x.app === "habits" && !x.done)]).toEqual([["Mine", "Read", "Run", ...names].sort(), true, []]);
  } finally { vi.useRealTimers(); }
}, 120_000);
for (const locker of [0, 1]) it(`the clock of one was an hour ahead once, later device ${locker} turns the lock on and the other edits without hearing of it: every round goes through and both have everything`, async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  try {
    const D = (await setup()).slice(0, 2);
    vi.setSystemTime(Date.now() + 3_600_000);
    await change(D[1], (l) => [...l, { id: "n", name: "New" }]); await sync(D[1]);
    vi.setSystemTime(Date.now() - 3_600_000); await sync(D[0]);
    vi.setSystemTime(Date.now() + 3_700_000); await sync(D[0]); await sync(D[0]); await sync(D[1]);
    await turn(D[locker], true);
    await change(D[1 - locker], (l) => l.map((r) => (r.id === "b" ? { ...r, name: "Read1" } : r)));
    await rounds(D, [1, 0]); for (const d of D) await rows(d); await rounds(D, [0, 1]);
    for (const d of D) expect([(await rows(d)).sort(), live!.lock.isLocked("habits")]).toEqual([["New", "Read1", "Run"], true]);
  } finally { vi.useRealTimers(); }
}, 60_000);
for (const again of [false, true]) for (const how of ["keep", "other", "merge", ...(again ? [] : ["no key" as const])] as const) it(`a stored question with a sealed version against "deleted", the app ${again ? "locked again" : "not locked any more"}: it is asked opened, and answered with "${how}" no text is lost or readable under the lock`, async () => {
  const D = (await setup()).slice(0, 2), { library, lock } = live!;
  await turn(D[0], true);
  await change(D[0], (l) => [...theirs.edits!(l), { id: "n", name: "New" }]);
  const other = JSON.parse(D[0].store.get("utopia:data:habits")!);
  await change(D[0], () => start); await turn(D[0], false); await change(D[0], (l) => [...l, { id: "m", name: "Mine" }]);
  if (again) await turn(D[0], true);
  await rounds(D, both[0], 1); await rows(D[0]);
  library.keepBoth([{ app: "habits", path: "habits", row: '["data"]', cell: "habits", other, at: Date.now(), by: "", keep: undefined, keepGone: true, keepAt: Date.now(), keepBy: "" }]); await tick();
  const open = () => library.conflicts().filter((x) => x.app === "habits" && !x.done), names = (x: unknown) => ((x as { habits?: Row[] } | undefined)?.habits ?? []).map((r) => r.name).sort().join();
  if (how === "no key") {
    const ring = D[0].store.get("utopia:locks")!, was = new Map(D[0].keys);
    for (const k of was.keys()) if (k.startsWith("lock.")) D[0].keys.delete(k);
    D[0].store.set("utopia:locks", "{}");
    expect(open()).toEqual([]);
    D[0].store.set("utopia:locks", ring); for (const [k, v] of was) D[0].keys.set(k, v);
  }
  expect(open().map((c) => [names(c.other), names(c.keep), !!c.gone, !!c.keepGone])).toEqual([["New,Read1,Run", "Mine,Read,Run", false, false]]);
  if (how === "no key") return;
  library.settle(open()[0]!.id!, how, how === "merge" ? { habits: [...start, { id: "z", name: "Both" }] } : undefined); await tick();
  const [mine, that] = ["Mine,Read,Run", "New,Read1,Run"], kept = library.history("habits").map((h) => names(lock.unseal("habits", h.data)));
  expect(kept).toEqual(expect.arrayContaining(how === "keep" ? [that] : how === "other" ? [mine] : [that, mine]));
  if (again) expect(D[0].store.get("utopia:history:habits")).not.toMatch(/Read1|Mine/);
  await rounds(D, both[0]); for (const d of D) await rows(d); await rounds(D, both[0]);
  for (const d of D) { expect((await rows(d)).sort().join()).toBe({ keep: mine, other: that, merge: "Both,Read,Run" }[how]); expect([lock.isLocked("habits"), open()]).toEqual([again, []]); }
}, 60_000);
for (const off of [true, false]) for (const how of ["keep", "other"] as const) for (const order of both) it(`an entry deleted under the lock, another field of it edited where the lock wasn't heard of${off ? ", the lock off again" : ""}: answered with "${how}" it is whole or gone, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0], true);
  await sync(D[0]);
  await change(D[1], (l) => l.map((r) => (r.id === "b" ? { ...r, note: "Later" } : r)));
  await sync(D[1]);
  await change(D[0], theirs.deletes);
  if (off) await turn(D[0], false);
  await rounds(D, order);
  const list = async (d: Dev) => { await rows(d); return [...(live!.library.data("habits")!.habits as (Row & { note?: string })[])].map((r) => [r.id, r.name, r.note]).sort(); }, open = () => live!.library.conflicts().filter((x) => x.app === "habits" && !x.done);
  await list(D[0]);
  const asked = open();
  expect(asked.length).toBeGreaterThan(0);
  live!.library.settle(asked[0]!.id!, how); await tick();
  await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
  const [run, whole] = [["a", "Run", undefined], ["b", "Read", "Later"]], back = (asked[0]!.gone ? "keep" : "other") === how;
  for (const d of D) expect(await list(d)).toEqual(back ? [run, whole] : [run]);
}, 60_000);
for (const off of [true, false]) for (const order of both) it(`an entry with sub-items deleted under the lock, its name edited where the lock wasn't heard of${off ? ", the lock off again" : ""}: it comes back with them, synced ${order.join("")}`, async () => {
  type Tasks = Row & { steps?: Row[] };
  const D = (await setup()).slice(0, 2), steps: Row[] = [{ id: "s1", name: "s1" }, { id: "s2", name: "s2" }];
  await change(D[0], (l) => l.map((r) => (r.id === "b" ? { ...r, steps } : r)));
  await rounds(D, both[0], 1); await sync(D[0]);
  await turn(D[0], true);
  await sync(D[0]);
  await change(D[1], theirs.edits);
  await sync(D[1]);
  await change(D[0], theirs.deletes);
  if (off) await turn(D[0], false);
  await rounds(D, order);
  await rows(D[0]);
  const open = () => live!.library.conflicts().filter((x) => x.app === "habits" && !x.done), c = open()[0]!;
  live!.library.settle(c.id!, c.gone ? "keep" : "other"); await tick();
  await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
  for (const d of D) {
    await rows(d);
    const b = (live!.library.data("habits")!.habits as Tasks[]).find((r) => r.id === "b");
    expect([b?.name, (b?.steps ?? []).map((x) => x.name).sort()]).toEqual(["Read1", ["s1", "s2"]]);
  }
}, 60_000);
for (const order of both) it(`three tasks in one entry, one deleted under a lock from before the times were sealed, another edited elsewhere: only the edited one comes with the answer, synced ${order.join("")}`, async () => {
  type Tasks = Row & { steps?: Row[] };
  const D = (await setup()).slice(0, 2), step = (id: string, name = id): Row => ({ id, name }), first = [step("s1"), step("s2"), step("s3")], list = (steps: Row[]): Tasks[] => start.map((r) => (r.id === "b" ? { ...r, steps } : r));
  await change(D[0], () => list(first));
  await rounds(D, both[0], 1); await sync(D[0]);
  await turn(D[0], true);
  D[0].store.set("utopia:data:habits", JSON.stringify(live!.lock.sealWith("habits", hexToBytes(D[0].keys.get("lock.habits")!), { habits: list(first.slice(1)) }))); // "s1" is gone, with no time
  await change(D[1], () => list([step("s1"), step("s2", "edited"), step("s3")]));
  await rounds(D, order);
  await rows(D[0]);
  live!.library.settle(live!.library.conflicts().find((x) => x.app === "habits" && !x.done)!.id!, "other"); await tick();
  await rounds(D, order); for (const d of D) await rows(d); await rounds(D, order);
  for (const d of D) {
    await rows(d);
    const b = (live!.library.data("habits")!.habits as Tasks[]).find((r) => r.id === "b")!;
    expect([b.name, (b.steps ?? []).map((x) => [x.id, x.name]).sort()]).toEqual(["Read", [["s2", "edited"], ["s3", "s3"]]]);
  }
}, 60_000);
it("an app removed while something typed in it waits, then deleted for good: a fresh install has none of it, on either device", async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0], true);
  await sync(D[0]);
  await change(D[1], (l) => [...theirs.edits!(l), { id: "n", name: "New" }]);
  await sync(D[1]);
  const { library, parsePackage } = await boot(D[1]);
  expect(library.allConflicts().filter((c) => c.app === "habits" && !c.done)).toHaveLength(1);
  library.remove("habits"); await tick(); await sync(D[1]);
  await boot(D[1]); library.emptyTrash(); await tick();
  await rounds(D, both[0]);
  await boot(D[1]);
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "f", name: "Fresh" }] }); await tick();
  await rounds(D, both[1]);
  for (const d of D) {
    expect(await rows(d)).toEqual(["Fresh"]);
    expect(library.allConflicts().filter((c) => c.app === "habits" && !c.done)).toEqual([]);
  }
}, 60_000);
for (const [what, first, then] of [["back 400 days", 0, -400], ["back 200 days", 0, -200], ["ahead 400 days, then right again", 400, 0]] as const) for (const order of both) for (const locks of [[1, 0], [0, 1], [1]]) it(`a clock set ${what}: an entry added after that and before the lock is there or asked, locked by ${locks.join(" and ")}, synced ${order.join("")}`, async () => {
  const D = (await setup()).slice(0, 2), now = Date.now(), at = (days: number) => vi.setSystemTime(now + days * 864e5);
  vi.useFakeTimers({ toFake: ["Date"], now });
  at(first); await change(D[1]!, theirs.edits); await sync(D[1]!); at(0); await sync(D[0]!);
  at(then); await change(D[1]!, (l) => [...l, { id: "n", name: "New" }]);
  for (const i of locks) { at(i ? then : 0); await turn(D[i]!, true); }
  for (let n = 0; n < 3; n++) for (const i of order) { at(i ? then : 0); await sync(D[i]!); await rows(D[i]!); }
  for (const i of [0, 1]) { at(i ? then : 0); expect(JSON.stringify([await rows(D[i]!), live!.library.conflicts().filter((c) => c.app === "habits" && !c.done)])).toContain("New"); }
}, 60_000);
it("an app removed while something typed in it waits, and installed anew: the new copy has none of it, and it is there, never readable before, once the removed one is put back", async () => {
  const D = (await setup()).slice(0, 2), app = () => live!.parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))), readable = () => [...D[1].store].filter(([, v]) => v.includes("Secret swim")).map(([k]) => k);
  await turn(D[0], true);
  await sync(D[0]);
  await change(D[1], (l) => [...l, { id: "n", name: "Secret swim" }]);
  await sync(D[1]);
  const { library } = await boot(D[1]);
  library.remove("habits"); await tick(); await sync(D[1]);
  expect(readable()).toEqual([]);
  await boot(D[1]);
  library.install(app());
  library.save("habits", { habits: [{ id: "f", name: "Fresh" }] }); await tick();
  await rounds(D, both[1]);
  expect(await rows(D[1])).toEqual(["Fresh"]);
  expect([readable(), library.allConflicts().filter((c) => c.app === "habits" && !c.done)]).toEqual([[], []]);
  library.remove("habits"); await tick(); await sync(D[1]);
  await boot(D[1]);
  library.untrash(library.trash().find((t) => t.id === "habits" && t.lock)!.at); await tick();
  expect((await rows(D[1])).sort()).toEqual([...start.map((r) => r.name), "Secret swim"].sort());
  await rounds(D, both[1]);
  for (const d of D) expect(await rows(d)).toContain("Secret swim");
}, 60_000);
it("installed anew over a removed copy that things wait for: with no room nothing is installed, what comes later joins what is kept already, and the person is told", async () => {
  const D = await setup(), app = () => live!.parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))), file = "utopia:pkg:habits";
  await turn(D[0]!, true); await sync(D[0]!);
  await change(D[1]!, (l) => [...l, { id: "n", name: "Swim" }]); await sync(D[1]!);
  const { library } = await boot(D[1]!), set = localStorage.setItem, waits = () => library.trash().find((t) => t.id === "habits" && t.lock)?.waits, full = (key: string) => { localStorage.setItem = (k, v) => { if (k === key) throw new Error("full"); set(k, v); }; };
  library.remove("habits"); await tick();
  full("utopia:trash"); try { expect(() => library.install(app())).toThrow("nothing was changed"); } finally { localStorage.setItem = set; }
  expect([D[1]!.store.has(file), library.ids().includes("habits"), waits()]).toEqual([false, false, undefined]);
  full(file); try { expect(() => library.install(app())).toThrow(); } finally { localStorage.setItem = set; }
  expect([library.ids().includes("habits"), !!waits()]).toEqual([false, true]);
  await change(D[2]!, (l) => [...l, { id: "m", name: "Climb" }]); await sync(D[2]!); await sync(D[1]!);
  await boot(D[1]!); library.install(app()); await tick();
  expect(library.inbox().filter((n) => n.app === "habits" && n.body?.includes("still waiting for its lock")).length).toBeGreaterThan(0);
  library.save("habits", { habits: [{ id: "f", name: "Fresh" }] }); await tick();
  expect(await rows(D[1]!)).toEqual(["Fresh"]);
  library.remove("habits"); await tick();
  library.untrash(library.trash().find((t) => t.id === "habits" && t.lock)!.at); await tick();
  const back = await rows(D[1]!); expect(back).toEqual(expect.arrayContaining(["Run", "Read", "Swim"]));
  await rounds(D, [1, 0, 2]); for (const d of D) expect(await rows(d)).toEqual(expect.arrayContaining(["Run", "Read", "Swim", "Climb"]));
}, 60_000);
for (const key of ["utopia:crdt", "utopia:locks"]) it(`put back with no room for ${key}: it stays in Recently removed with what waits for its lock, and the next try brings all of it`, async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0]!, true); await sync(D[0]!);
  await change(D[1]!, (l) => [...l, { id: "n", name: "Swim" }]); await sync(D[1]!);
  const { library } = await boot(D[1]!), set = localStorage.setItem, kept = () => library.trash().find((t) => t.id === "habits" && t.lock)!;
  library.remove("habits"); await tick();
  library.install(live!.parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")))); await tick(); // what waited is in the entry now, and nowhere else
  library.remove("habits"); await tick();
  localStorage.setItem = (k, v) => { if (k === key) throw new Error("full"); set(k, v); };
  try { expect(() => library.untrash(kept().at)).toThrow(); } finally { localStorage.setItem = set; }
  expect([library.ids().includes("habits"), library.get("habits"), !!kept().waits]).toEqual([false, null, true]);
  library.untrash(kept().at); await tick();
  expect((await rows(D[1]!)).sort()).toEqual(["Read", "Run", "Swim"]);
}, 60_000);
it("two sealed versions that wait in an app that isn't locked any more are no question, and never an answer", async () => {
  const [d] = await setup() as [Dev], { library } = await boot(d), at = Date.now(), v = (x: string) => ({ $sealed: x, $k: "ab" });
  library.keepBoth([{ app: "habits", path: "habits", row: '["data"]', cell: "habits", at, by: "a", keepAt: at + 1, keepBy: "b", keep: v("x"), other: v("y") }] as never);
  const [c] = library.allConflicts().filter((x) => x.app === "habits" && !x.done), was = d.store.get("utopia:data:habits");
  expect([c!.other, library.conflicts().filter((x) => x.app === "habits")]).toEqual([v("y"), []]);
  for (const how of ["keep", "other"] as const) expect(() => library.settle(c!.id!, how)).toThrow("That conflict is gone");
  expect([d.store.get("utopia:data:habits"), library.allConflicts().filter((x) => x.app === "habits" && !x.done).length]).toEqual([was, 1]);
}, 60_000);
for (const [what, f, says] of [["adds", theirs.adds, /New/], ["edits", theirs.edits, /Read1/]] as const) for (const order of [[2, 0, 1], [0, 2, 1], [1, 0, 2]]) it(`one ${what} under the lock and is away; another edits later, a third has that and turns the lock off: what the first did is there or asked, synced ${order.join("")}`, async () => {
  const D = await setup();
  await turn(D[0]!, true);
  await rounds(D, [0, 1, 2], 2);
  await change(D[2]!, f);
  await change(D[1]!, (l) => l.map((r) => (r.id === "a" ? { ...r, name: "Run1" } : r)));
  await sync(D[1]!); await sync(D[0]!);
  await turn(D[0]!, false);
  await sync(D[2]!); // the later version stands there and the earlier one waits; the lock is off by the next round
  await rounds(D, order);
  for (const d of D) { const got = JSON.stringify([await rows(d), live!.library.conflicts().filter((c) => c.app === "habits" && !c.done)]); expect(got).toMatch(says); expect(got).toMatch(/Run1/); }
}, 60_000);
it("an app removed while something typed in it waits for its lock: put back, it has that", async () => {
  const D = (await setup()).slice(0, 2);
  await turn(D[0], true);
  await sync(D[0]);
  await change(D[1], theirs.edits);
  await sync(D[1]);
  const { library } = await boot(D[1]), { at } = library.remove("habits")!;
  await tick(); await sync(D[1]);
  (await boot(D[1])).library.untrash(at); await tick();
  await sync(D[1]);
  const names = await rows(D[1]), asked = live!.library.conflicts().filter((x) => x.app === "habits" && !x.done).flatMap((x) => [x.other, x.keep]);
  expect([...names, ...asked]).toContain("Read1");
  expect(names).toContain("Run");
}, 60_000);
for (const locked of [true, false]) for (const [by, back, first] of [["nobody", "there"], ["one before", "there"], ...(locked ? [["one under the lock", "there"]] : []), ["the editing one", "there"], ["one before", "where it was removed"], ["one before", "nowhere"], ["one before", "there", "removed first"]] as const) it(`an app ${locked ? "with its own lock" : "that never had a lock"}, removed on one device, the edit of the other (made ${first ? "after the removal, not knowing of it" : "before it, but after the last write to the data here"}) the newer of the two for its data, is put back ${back}: its entries are there on both, and what was deleted by hand (by ${by}) is not`, async () => {
  const D = (await setup()).slice(0, 2), byHand = (l: Row[]) => l.filter((r) => r.name !== "Mine"), here = back === "there" ? D[1]! : D[0]!;
  await change(D[0], (l) => [...l, { id: "m", name: "Mine" }]); await rounds(D, both[0], 2);
  if (by === "one before") { await change(D[0], byHand); await rounds(D, both[0], 1); }
  if (locked) { await turn(D[0], true); for (const d of [D[0], D[1], D[0]]) await sync(d); }
  if (by === "one under the lock") { await change(D[0], byHand); for (const d of [D[0], D[1], D[0]]) await sync(d); }
  const edit = () => change(D[1], (l) => [...theirs.edits!(by === "the editing one" ? byHand(l) : l), { id: "n", name: "New" }]);
  if (!first) await edit();
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 });
  try {
    await rows(D[0]); live!.library.remove("habits"); await tick();
    if (first) { await sync(D[0]); vi.setSystemTime(Date.now() + 60_000); await edit(); }
    await rounds(D, both[0]);
    if (back === "nowhere") {
      for (const d of D) { (await boot(d)).library.emptyTrash(); await tick(); }
      await rounds(D, both[0], 2);
      for (const d of D) { const { library } = await boot(d); expect([library.get("habits"), library.trash()]).toEqual([null, []]); }
      return;
    }
    const { library } = await boot(here); library.untrash(library.trash()[0]!.at); await tick();
    expect(await rows(here)).toContain("Run"); // at once, before another round
    await rounds(D, both[0], 2);
    for (const d of D) {
      const names = await rows(d), asked = JSON.stringify(live!.library.conflicts().filter((c) => !c.done));
      if (back === "there") expect(names.sort()).toEqual([...(by === "nobody" ? ["Mine"] : []), "New", "Read1", "Run"]);
      else { expect(names).toContain("Run"); expect(names).not.toContain("Mine"); for (const x of ["New", "Read1"]) expect(names.join() + asked).toContain(x); }
    }
  } finally { vi.useRealTimers(); }
}, 60_000);
for (const locked of [true, false]) for (const again of [true, false]) it(`an app ${locked ? "with its own lock" : "that never had a lock"}, ${again ? "removed, put back and an entry then deleted by hand, all before the other device hears of it: that entry is gone on both" : "an entry deleted by hand and the app removed before any of it was synced, then put back by the other device: nobody can tell that deletion from the removal's (known limit), so the entry comes back too"}`, async () => {
  const D = (await setup()).slice(0, 2), byHand = (l: Row[]) => l.filter((r) => r.name !== "Mine"), minute = () => vi.setSystemTime(Date.now() + 60_000);
  await change(D[0], (l) => [...l, { id: "m", name: "Mine" }]); await rounds(D, both[0], 2);
  if (locked) { await turn(D[0], true); for (const d of [D[0], D[1], D[0]]) await sync(d); }
  await change(D[1], (l) => [...theirs.edits!(l), { id: "n", name: "New" }]);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 });
  try {
    if (!again) { await change(D[0], byHand); minute(); }
    await rows(D[0]); live!.library.remove("habits"); await tick(); minute();
    if (again) { live!.library.untrash(live!.library.trash()[0]!.at); await tick(); minute(); await change(D[0], byHand); minute(); }
    await rounds(D, both[0]);
    if (!again) { const { library } = await boot(D[1]); library.untrash(library.trash()[0]!.at); await tick(); }
    await rounds(D, both[0], 2);
    for (const d of D) expect((await rows(d)).sort()).toEqual([...(again ? [] : ["Mine"]), "New", "Read1", "Run"]);
  } finally { vi.useRealTimers(); }
}, 60_000);
it("what was typed while the lock's key was missing here is sealed as an edit once the key is there: it can't lose to the text it replaced", async () => {
  const [d] = await setup();
  await turn(d!, true);
  const base = JSON.parse(d!.store.get("utopia:syncBase")!) as { data: Record<string, unknown> };
  d!.store.set("utopia:syncBase", JSON.stringify({ ...base, data: { ...base.data, habits: { habits: start } } })); // as a held app leaves it: last synced in the clear, typed in since
  d!.store.set("utopia:data:habits", JSON.stringify({ habits: theirs.edits!(start) }));
  expect((await rows(d!)).sort()).toEqual(["Read1", "Run"]);
  const v = live!.lock.openVersion("habits", JSON.parse(d!.store.get("utopia:data:habits")!) as never)!;
  expect([v.old, Object.values(v.t).map((c) => Object.keys(c))]).toEqual([undefined, [["name"]]]);
}, 60_000);
// The gate runs 50,000 entries. 100,000 runs out of memory in a merge round (known limit): scripts/lock-large.sh runs that size outside the gate and reads what is stored afterwards, so a cure can be checked.
const LARGE = Number(process.env.LOCK_N ?? 50_000);
/** Both devices open with every kept row changed, every deleted row gone, and no question. */
async function intact(D: Dev[]) {
  for (const d of D) {
    const got = await rows(d), stay = LARGE * 0.8;
    expect([got.length, got.filter((n) => /^Row \d*[05]!?$/.test(n)).length, got.filter((n) => n.endsWith("!")).length, live!.lock.isLocked("habits")]).toEqual([2 + stay, 0, stay, true]);
    expect(live!.library.conflicts().filter((x) => x.app === "habits" && !x.done)).toEqual([]);
  }
}
/** The devices as the journal left them: what was on disk when the process died. */
async function stored(from: string) {
  const D = [dev(), dev()]; // the numbers 0 and 1 of the run that wrote them
  for (const [k, d] of D.entries()) d.n = k;
  for (const line of readFileSync(from, "utf8").split("\n").filter(Boolean)) {
    const [where, n, key, value] = JSON.parse(line) as ["store" | "keys" | "file", number, string, string | null];
    if (n > 1 && where !== "file") continue;
    const map = where === "file" ? files : D[n]![where];
    if (value === null) map.delete(key); else map.set(key, value);
  }
  return D;
}
it("a very large edit with deletes on one, then a lock on the other: every delete stays a delete, and nothing else goes", async () => {
  if (process.env.LOCK_OPEN) return intact(await stored(process.env.LOCK_OPEN));
  devices = 0; journal = process.env.LOCK_KEEP;
  const D = (await setup()).slice(0, 2);
  await change(D[1], (l) => [...l, ...Array.from({ length: LARGE }, (_, i) => ({ id: `r${i}`, name: `Row ${i}` }))]);
  await rounds(D, both[1], 1);
  await change(D[1], (l) => l.filter((r) => !/^r\d*[05]$/.test(r.id)).map((r) => (r.id.startsWith("r") ? { ...r, name: `${r.name}!` } : r))); // one edit: a fifth of the rows go, the rest change
  await turn(D[0], true);
  await rounds(D, both[0]);
  for (const d of D) await rows(d);
  await rounds(D, both[0], 1);
  await intact(D);
}, 900_000);
