// The ten minutes after which a round that didn't finish counts as given up, attacked: a device that is only slow, and clocks that are wrong. Nothing old or half may win over
// something complete, and what the slow device sends must arrive in the end.
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import type { Snapshot, Store } from "@utopia/sync/folder";

let ls = new Map<string, string>(); // of the device whose turn it is
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, String(v)), removeItem: (k: string) => void ls.delete(k) } });
const crdt = await import("@utopia/runtime/session/crdt");
const { syncFolder } = await import("@utopia/sync/folder");
const { sealedStore } = await import("@utopia/sync/sealed");
const { waited } = await import("@utopia/sync/hold");

const MIN = 60_000, T0 = Date.UTC(2026, 11, 23, 9), KEY = new Uint8Array(32).fill(7);
let now = T0;
const clock = vi.spyOn(Date, "now");
const files = new Map<string, string>();
beforeEach(() => { files.clear(); now = T0; clock.mockImplementation(() => now++); });
afterAll(() => vi.restoreAllMocks());

type Dev = { store: ReturnType<typeof crdt.load>; base: unknown; ls: Map<string, string> };
const dev = (): Dev => ({ store: crdt.load(), base: null, ls: new Map() });
const app = (id: string) => ({ name: id, description: "", messages: [], utopia: { v: 1, id } });
const lib = (data: Record<string, unknown>) => ({ order: Object.keys(data), apps: Object.fromEntries(Object.keys(data).map((id) => [id, app(id)])), data, grants: {} }) as unknown as Snapshot;
const data = (d: Dev) => (crdt.snapshot(d.store) as Snapshot).data as Record<string, Record<string, unknown>>;
const set = (d: Dev, id: string, k: string, v: unknown) => { const was = data(d); crdt.edit(d.store, crdt.snapshot(d.store) as never, lib({ ...was, [id]: { ...was[id], [k]: v } })); };
/** The folder. `slow` runs in the middle of its `at`-th write: before the file is there, or with half of it there. */
const folder = (at = 0, half = false, slow = async () => {}): Store => {
  let n = 0;
  return {
    name: "t", list: async () => [...files.keys()], read: async (f: string) => files.get(f) ?? null, remove: async (f: string) => void files.delete(f),
    write: async (f: string, t: string) => { if (++n === at) { if (half) files.set(f, t.slice(0, t.length >> 1)); await slow(); } files.set(f, t); },
  } as unknown as Store;
};
const sync = async (d: Dev, s: Store) => {
  const mine = ls;
  ls = d.ls;
  try { await syncFolder(s, d.store, d.base); d.base = crdt.snapshot(d.store); return true; } catch (e) { expect(String(e)).toMatch(/still uploading|is damaged|kept changing/); return false; } finally { ls = mine; }
};

const cuts = [1, 2, 3, 4].flatMap((at) => ["that knew the folder", "that is new"].flatMap((who) => [false, true].flatMap((half) => [false, true].flatMap((sealed) => ["nothing", "another app", "the same app"].map((edits) => [at, half ? "half a file there" : "no file yet", sealed ? "sealed" : "readable", who, edits, half, sealed] as const)))));
it.each(cuts)("a device stuck for half an hour in write %i (%s, %s) goes on, while a device %s synced and changed %s: both keep everything", async (at, _h, _s, who, edits, half, sealed) => {
  const via = (s: Store) => (sealed ? sealedStore(s, KEY) : s), slow = dev(), other = dev();
  crdt.edit(slow.store, crdt.snapshot(slow.store) as never, lib({ notes: { title: "old", body: "b" }, money: { sum: 1 } }));
  await sync(slow, via(folder())); now += MIN;
  if (who !== "that is new") expect(await sync(other, via(folder()))).toBe(true);
  now += MIN;
  set(slow, "notes", "title", "new"); set(slow, "money", "sum", 2);
  let got = false;
  await sync(slow, via(folder(at, half, async () => {
    for (let i = 0; i < 6; i++) {
      const first = !got;
      got = (await sync(other, via(folder()))) || got;
      if (got && first && edits !== "nothing") set(other, ...(edits === "the same app" ? ["notes", "body", "mine"] : ["own", "x", 1]) as [string, string, unknown]);
      now += 6 * MIN;
    }
  })));
  expect(got).toBe(true); // it was let in meanwhile
  const want = { notes: { title: "new", body: edits === "the same app" ? "mine" : "b" }, money: { sum: 2 }, ...(edits === "another app" && { own: { x: 1 } }) };
  for (let i = 0; i < 6; i++) for (const d of [slow, other]) { now += 4 * MIN; await sync(d, via(folder())); }
  expect(data(slow)).toEqual(want);
  expect(data(other)).toEqual(want);
  const fresh = dev();
  expect(await sync(fresh, via(folder()))).toBe(true);
  expect(data(fresh)).toEqual(want);
});

it.each([false, true].flatMap((sealed) => [1, 2, 3].map((at) => [sealed ? "sealed" : "readable", at, sealed] as const)))("a new device that adds an app meanwhile and is never seen again (%s, write %i): its app stays, and so does the slow device's change", async (_s, at, sealed) => {
  const via = (s: Store) => (sealed ? sealedStore(s, KEY) : s), slow = dev(), gone = dev();
  crdt.edit(slow.store, crdt.snapshot(slow.store) as never, lib({ notes: { title: "old" }, money: { sum: 1 } }));
  await sync(slow, via(folder())); now += MIN;
  set(slow, "notes", "title", "new"); set(slow, "money", "sum", 2);
  await sync(slow, via(folder(at, false, async () => {
    for (let i = 0; i < 4; i++) { await sync(gone, via(folder())); now += 6 * MIN; }
    set(gone, "own", "x", 1);
    expect(await sync(gone, via(folder()))).toBe(true);
  })));
  for (let i = 0; i < 4; i++) { now += 4 * MIN; await sync(slow, via(folder())); }
  const want = { notes: { title: "new" }, money: { sum: 2 }, own: { x: 1 } }, fresh = dev();
  expect(data(slow)).toEqual(want);
  expect(await sync(fresh, via(folder()))).toBe(true);
  expect(data(fresh)).toEqual(want);
});

it.each([false, true])("a device that never finishes shuts nobody out: a new one is in within a quarter of an hour (sealed: %s)", async (sealed) => {
  const via = (s: Store) => (sealed ? sealedStore(s, KEY) : s), gone = dev(), next = dev();
  crdt.edit(gone.store, crdt.snapshot(gone.store) as never, lib({ notes: { title: "old" }, money: { sum: 1 } }));
  await sync(gone, via(folder())); now += MIN;
  set(gone, "notes", "title", "new");
  await syncFolder(via(folder(1, true, async () => { throw new Error("switched off"); })), gone.store, gone.base).catch(() => undefined);
  const seen: boolean[] = [];
  for (let i = 0; i < 4; i++) { seen.push(await sync(next, via(folder()))); now += 5 * MIN; }
  expect([seen[0], seen.at(-1)]).toEqual([false, true]); // it waits first, then it is in
  expect(data(next)).toEqual({ notes: { title: "old" }, money: { sum: 1 } });
});

it("the wait is counted on this device: a clock that is wrong all the time changes nothing, one that jumps can't skip it", () => {
  ls = new Map();
  for (const off of [0, 60 * MIN, -60 * MIN]) {
    const n = `off${off}`, seen = [0, 5, 9].map((m) => waited(n, "a", T0 + off + m * MIN));
    expect(seen, n).toEqual([false, false, false]);
    expect(waited(n, "a", T0 + off + 11 * MIN), n).toBe(true);
    expect(waited(n, "b", T0 + off + 12 * MIN), n).toBe(false); // it grew: someone is still writing
  }
  waited("on", "a", T0);
  expect(waited("on", "a", T0 + 60 * MIN + 1000)).toBe(false); // a second later, the clock put an hour on
  expect(waited("on", "a", T0 + 64 * MIN)).toBe(false);
  expect(waited("on", "a", T0 + 69 * MIN)).toBe(true);
  waited("back", "a", T0);
  waited("back", "a", T0 - 60 * MIN); // put back an hour: it doesn't wait that hour on top
  expect([5, 11].map((m) => waited("back", "a", T0 - 60 * MIN + m * MIN))).toEqual([false, true]);
});
