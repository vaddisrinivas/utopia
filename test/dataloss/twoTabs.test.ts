// B13: two browser tabs of one site that finish a sync round at the same moment. Each has its own memory copy and its own module state; they share IndexedDB,
// localStorage and Web Locks. A commit is several key writes, and the browser orders two tabs' writes as they arrive, so any interleaving can happen.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import "./env";
import type { Store } from "@utopia/sync/folder";

const db = vi.hoisted(() => ({ m: new Map<string, string>(), full: "" })); // full: a save of this key fails, as on a full disk
const later = <T,>(f: () => T) => new Promise<void>((r) => setImmediate(r)).then(f);
vi.mock("idb-keyval", () => ({
  createStore: () => () => undefined,
  entries: () => later(() => [...db.m]), get: (k: string) => later(() => db.m.get(k)),
  set: (k: string, v: string) => later(() => { if (k === db.full) throw new Error("QuotaExceededError"); db.m.set(k, v); }), del: (k: string) => later(() => void db.m.delete(k)),
  setMany: (kv: [string, string][]) => later(() => kv.forEach(([k, v]) => db.m.set(k, v))), clear: () => later(() => db.m.clear()),
}));

/** Web Locks for several tabs: one holder per name; a tab's own requests in order, whose turn it is between tabs by `pick`. */
type Ask = { tab: number; name: string; run: () => Promise<void> };
let asks: Ask[] = [], held = new Set<string>(), pick = () => 0, pumping: ReturnType<typeof setImmediate> | undefined;
const pump = () => {
  clearImmediate(pumping);
  pumping = setImmediate(() => {
    const heads = asks.filter((a, i) => !held.has(a.name) && asks.findIndex((b) => b.tab === a.tab && b.name === a.name) === i), a = heads[Math.floor(pick() * heads.length)];
    if (!a) return;
    asks.splice(asks.indexOf(a), 1);
    held.add(a.name);
    void a.run().finally(() => (held.delete(a.name), pump()));
    pump();
  });
};
const locksOf = (tab: number) => ({ request: (name: string, o: unknown, g?: () => unknown) => new Promise((ok, no) => {
  const ask: Ask = { tab, name, run: async () => { try { ok(await (g ?? (o as () => unknown))()); } catch (e) { no(e); } } };
  if (g) (o as { signal?: AbortSignal }).signal?.addEventListener("abort", () => { const i = asks.indexOf(ask); if (i >= 0) (asks.splice(i, 1), no(new Error("AbortError")), pump()); }); // as in a browser: only a request still waiting
  asks.push(ask);
  pump();
}) });
let channels: { on: ((e: { data: unknown }) => void) | null }[] = [];
class Channel {
  me = { on: null as ((e: { data: unknown }) => void) | null };
  constructor() { channels.push(this.me); }
  set onmessage(f: (e: { data: unknown }) => void) { this.me.on = f; }
  postMessage(data: unknown) { for (const c of channels) if (c !== this.me) setTimeout(() => c.on?.({ data }), 5); }
}
const storage = (m = new Map<string, string>()) => ({ m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } }) as unknown as Storage & { m: Map<string, string> };

type Files = Map<string, string>;
/** One tab (or a device): its own copy of every module, its own storage copy, and the synced folder as it sees it now. */
async function tab(n: number) {
  const at: { s: Storage; files: Files } = { s: storage(), files: new Map() as Files };
  vi.resetModules();
  vi.doMock("@utopia/util/store", async (orig) => ({ ...(await orig<object>()), ls: () => at.s }));
  const folder: Store = { name: "test", list: async () => [...at.files.keys()], read: async (k) => at.files.get(k) ?? null, write: async (k, t) => void at.files.set(k, t), readBytes: async () => null, writeBytes: async () => undefined, remove: async (k) => void at.files.delete(k), url: async () => "" };
  vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => folder }));
  const { mirror } = await import("@utopia/sync/storage"), { library } = await import("@utopia/device/device"), backup = await import("@utopia/device/backup");
  library.syncSoon = (() => undefined) as never;
  return { at, library, backup, open: async (real: Storage, locks = true) => { vi.stubGlobal("navigator", locks ? { locks: locksOf(n) } : {}); at.s = await mirror(real); } };
}
const A = await tab(0), B = await tab(1), other = await tab(2);
const { parsePackage } = await import("@utopia/runtime/package");
const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const row = (id: string) => ({ id, name: `Habit ${id}` });
const ids = (t: typeof A) => ((t.library.data("habits")?.habits ?? []) as { id: string }[]).map((h) => h.id).sort();
const quiet = async () => { do await new Promise((r) => setTimeout(r, 1)); while (asks.length || held.size); };
/** Repeatable "random" turns. */
const turns = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

/** The saved state both tests start from, made once: the site with row a synced, and a device that then added y, then x. */
const start = await (async () => {
  vi.stubGlobal("BroadcastChannel", Channel);
  const real = storage(), its = storage();
  other.at.s = its; other.at.files = new Map();
  other.library.install(habits); other.library.save("habits", { habits: [row("a")] });
  await other.library.syncFolder();
  await A.open(real);
  A.at.files = new Map(other.at.files);
  await A.library.syncFolder();
  await quiet();
  other.library.save("habits", { habits: [row("a"), row("y")] });
  await other.library.syncFolder();
  const y = new Map(other.at.files);
  other.library.save("habits", { habits: [row("a"), row("y"), row("x")] });
  await other.library.syncFolder();
  return { db: new Map(db.m), real: new Map(real.m), other: new Map(its.m), y, yx: new Map(other.at.files) };
})();
/** Both tabs open on the saved state, `both` runs, the tabs close, one opens again and syncs, then the other device does. What is missing anywhere. */
async function play(seed: number, want: string, both: (turn: () => number) => Promise<unknown>) {
  db.m = new Map(start.db); asks = []; held = new Set(); channels = []; pick = () => 0;
  const real = storage(new Map(start.real)), turn = turns(seed), lost: string[] = [];
  other.at.s = storage(new Map(start.other));
  await A.open(real); await B.open(real);
  A.at.files = new Map(start.yx); B.at.files = new Map(start.y); // B's round read the folder a moment earlier
  pick = turn;
  await both(turn);
  await quiet();
  channels = [];
  await A.open(real);
  await A.library.syncFolder();
  await quiet();
  if (ids(A).join() !== want) lost.push(`seed ${seed}: here ${ids(A).join()}`);
  other.at.files = A.at.files;
  await other.library.syncFolder();
  if (ids(other).join() !== want) lost.push(`seed ${seed}: the other device ${ids(other).join()}`);
  return lost;
}
const SEEDS = 200;
it("both finish a round: what each took in is there after a restart, and no device is told it was deleted", async () => {
  const lost: string[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) lost.push(...await play(seed, "a,x,y", () => Promise.all([A.library.syncFolder(), B.library.syncFolder()])));
  expect(lost).toEqual([]);
}, 300_000);
it("a row typed in one tab while the other finishes a round is kept, and so is what the round took in", async () => {
  const lost: string[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) lost.push(...await play(seed, "a,t,x,y", async (turn) => {
    const round = A.library.syncFolder();
    await new Promise((r) => setTimeout(r, turn() * 12));
    B.library.save("habits", { habits: [...(B.library.data("habits")!.habits as object[]), row("t")] } as never);
    await round;
  }));
  expect(lost).toEqual([]);
}, 300_000);
/** One tab alone on the saved state (its folder holds y and x), then a restart. */
const alone = async (locks = true) => {
  db.m = new Map(start.db); db.full = ""; asks = []; held = new Set(); channels = []; pick = () => 0;
  const real = storage(new Map(start.real));
  await A.open(real, locks);
  A.at.files = new Map(start.yx);
  return async () => { await quiet(); await new Promise((r) => setTimeout(r, 20)); channels = []; await A.open(real, locks); };
};
it("a browser without Web Locks finishes its round and keeps what it took in", async () => {
  const restart = await alone(false);
  await A.library.syncFolder();
  await restart();
  expect(ids(A)).toEqual(["a", "x", "y"]);
});
it("a tab that hangs with the turn holds up another tab's round for a while, not for good", async () => {
  const restart = await alone();
  held.add("utopia:commit"); // never given back
  await A.library.syncFolder();
  held.delete("utopia:commit");
  await restart();
  expect(ids(A)).toEqual(["a", "x", "y"]);
}, 60_000);
it("rows that could not be stored are taken in again after a restart, and no device is told they were deleted", async () => {
  const restart = await alone();
  other.at.s = storage(new Map(start.other));
  db.full = "utopia:data:habits";
  await A.library.syncFolder();
  await quiet();
  expect(db.m.get("utopia:syncBase"), "the base didn't move").toBe(start.db.get("utopia:syncBase"));
  db.full = "";
  await restart();
  await A.library.syncFolder();
  await quiet();
  expect(ids(A)).toEqual(["a", "x", "y"]);
  other.at.files = A.at.files;
  await other.library.syncFolder();
  expect(ids(other)).toEqual(["a", "x", "y"]);
});
/** What a person does to conflicts, and an import, while the other tab ends a round (settle, keepBoth and restoreBackup write the synced store themselves). */
const cells = Object.entries((JSON.parse(start.db.get("utopia:crdt")!) as [[{ j: [Record<string, [Record<string, [string]>]>] }]])[0][0].j[0]);
const clash = { app: "habits", path: "habits/habits/a/name", row: cells.find(([, [c]]) => c.name?.[0] === '"Habit a"')![0], cell: "name", ids: "two versions", keep: "Habit a", keepAt: 6, other: "Habit z", at: 5 } as never;
it.each([["keep"], ["other"]] as const)("a conflict settled (%s) in one tab while the other finishes a round: nothing is lost, the choice stands", async (how) => {
  const lost: string[] = [];
  for (let seed = 1; seed <= SEEDS / 2; seed++) {
    let left: unknown[] = [];
    lost.push(...await play(seed, "a,x,y", async (turn) => {
      B.library.keepBoth([clash]);
      await quiet();
      const round = A.library.syncFolder();
      await new Promise((r) => setTimeout(r, turn() * 12));
      const c = B.library.conflicts()[0];
      if (c?.id) B.library.settle(c.id, how); else left.push("none listed");
      await round;
    }));
    left = [...left, ...A.library.conflicts().filter((c) => !c.done)];
    const name = (A.library.data("habits")!.habits as { id: string; name: string }[]).find((h) => h.id === "a")?.name;
    if (left.length || name !== (how === "keep" ? "Habit a" : "Habit z")) lost.push(`seed ${seed}: ${name} ${JSON.stringify(left).slice(0, 200)}`);
  }
  expect(lost).toEqual([]);
}, 300_000);
it("versions kept beside yours in one tab while the other finishes a round stay listed", async () => {
  const lost: string[] = [];
  for (let seed = 1; seed <= SEEDS / 2; seed++) {
    lost.push(...await play(seed, "a,x,y", async (turn) => {
      const round = A.library.syncFolder();
      await new Promise((r) => setTimeout(r, turn() * 12));
      B.library.keepBoth([clash]);
      await round;
    }));
    if (A.library.conflicts().length !== 1) lost.push(`seed ${seed}: ${A.library.conflicts().length} listed`);
  }
  expect(lost).toEqual([]);
}, 300_000);
it("a backup merged in one tab while the other finishes a round: both arrive", async () => {
  const lost: string[] = [];
  for (let seed = 1; seed <= SEEDS / 2; seed++) lost.push(...await play(seed, "a,t,x,y", async (turn) => {
    const round = A.library.syncFolder();
    await new Promise((r) => setTimeout(r, turn() * 12));
    const b = B.backup.makeBackup(), rows = (b.data.habits as { habits: object[] }).habits;
    B.backup.restoreBackup({ ...b, data: { ...b.data, habits: { habits: [...rows, row("t")] } } } as never, "merge");
    await round;
  }));
  expect(lost).toEqual([]);
}, 300_000);
