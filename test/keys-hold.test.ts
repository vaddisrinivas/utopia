// Changes in your storage that a removed device may have written are held and shown, never taken or dropped by themselves (ADR 0168, condition d).
import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = new Map<string, string>(), box = new Map<string, string>(), full = { on: false };
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => box.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? box.set(n, v) : box.delete(n)) }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { if (full.on) throw new Error("full"); mem.set(k, String(v)); }, removeItem: (k: string) => void mem.delete(k) } });
const crdt = await import("@utopia/runtime/session/crdt");
const { dropHeld, heldGroups, keepBack, lookInside, takeHeld } = await import("@utopia/sync/hold");
const { homeStore, sealedStore, setReadable, storeKeys } = await import("@utopia/sync/sealed");
const { keep } = await import("@utopia/sync/devicesync");
const { approve, confirm, enable, matchFor, requests, revoke, round } = await import("@utopia/sync/devicekeys");
type Store = import("@utopia/sync/folder").Store;
type Rooms = import("@utopia/sync/devicekeys").Rooms;
type Keep = import("@utopia/sync/devicekeys").Keep;

const snap = (notes: object) => ({ order: ["notes"], apps: {}, grants: {}, data: { notes } });
const as = (id: string, name: string) => crdt.identify(id.padEnd(16, "0"), name);
const content = (s: ReturnType<typeof crdt.load>) => (crdt.wire(s) as { crdt: unknown }).crdt;
const notes = (s: ReturnType<typeof crdt.load>) => (crdt.snapshot(s) as ReturnType<typeof snap>).data.notes;
/** Mine and a copy on a device that was mine until its removal; then it writes `now`. */
const pair = (now: object, was: object = { title: "mine" }) => {
  as("me", "Mac");
  const mine = crdt.load(); crdt.edit(mine, { order: [] }, snap(was)); const first = content(mine);
  as("lost", "Lost phone");
  const lost = crdt.load(); crdt.take(lost, { crdt: first }); crdt.edit(lost, snap(was), snap(now)); const theirs = content(lost);
  as("me", "Mac");
  return { mine, theirs };
};
beforeEach(() => { mem.clear(); box.clear(); full.on = false; });

describe("what is held", () => {
  it("is grouped by the device the file claims, can be looked into, and is not in the library until taken", () => {
    const { mine, theirs } = pair({ title: "theirs", more: "new" });
    keepBack(mine, theirs);
    expect(notes(mine)).toEqual({ title: "mine" });
    const [g, ...none] = heldGroups();
    expect(none).toEqual([]);
    expect(g).toMatchObject({ name: "Lost phone", n: 2 });
    expect(lookInside(g!.id).map((x) => [x.path.join("/"), x.value]).sort()).toEqual([["notes/more", "new"], ["notes/title", "theirs"]]);
    takeHeld(g!.id, (x) => crdt.take(mine, x));
    expect(notes(mine)).toEqual({ title: "theirs", more: "new" });
    expect(heldGroups()).toEqual([]);
  });

  it("holds an old date and a deletion too, and nothing that was seen before", () => {
    const { mine, theirs } = pair({ stays: 1 }, { title: "mine", gone: "x", stays: 1 });
    keepBack(mine, content(mine));
    expect(heldGroups()).toEqual([]);
    crdt.edit(mine, snap({ title: "mine", gone: "x", stays: 1 }), snap({ title: "newer", gone: "x", stays: 1 })); // the time in the file is the writer's word: older than mine is held as well
    keepBack(mine, theirs);
    expect(lookInside(heldGroups()[0]!.id).map((x) => [x.path.join("/"), x.value]).sort()).toEqual([["notes/gone", null], ["notes/title", null]]);
  });

  it("many changes are looked into in one read of what is held", () => {
    const { mine, theirs } = pair({ title: "mine", ...Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`f${i}`, `v${i}`])) });
    keepBack(mine, theirs);
    const { id } = heldGroups()[0]!, get = vi.spyOn(localStorage, "getItem");
    const lines = lookInside(id), reads = get.mock.calls.filter(([k]) => k === "utopia:heldChanges").length;
    get.mockRestore();
    expect([lines.length, reads]).toEqual([300, 1]);
  });

  it("what came from under an earlier code stays until a person chooses, also when its author's next change arrives (starting over)", () => {
    const { mine, theirs } = pair({ title: "mine", late: "x" });
    keepBack(mine, theirs, undefined, undefined, "came");
    as("lost", "Lost phone");
    const next = crdt.load(); crdt.take(next, { crdt: content(mine) }); crdt.edit(next, snap({ title: "mine" }), snap({ title: "later" }));
    const sent = content(next);
    as("me", "Mac");
    crdt.take(mine, { crdt: sent });
    keepBack(mine, undefined);
    expect(heldGroups()).toMatchObject([{ came: expect.any(String), n: 1 }]);
    expect(lookInside(heldGroups()[0]!.id)).toEqual([{ path: ["notes", "late"], value: "x" }]);
  });

  it("all of a locked app from before a first sync is held like an edit, and can't be taken while its key isn't here", () => {
    as("me", "Mac");
    const mine = crdt.load(); crdt.edit(mine, { order: [] }, snap({ $sealed: "aa", $k: "k1" }));
    as("lost", "Lost phone");
    const lost = crdt.load(); crdt.take(lost, snap({ $sealed: "bb", $k: "k2" })); const theirs = content(lost);
    as("me", "Mac");
    keepBack(mine, theirs);
    expect(heldGroups()).toMatchObject([{ n: 1 }]);
    let taken = 0;
    expect(() => takeHeld(heldGroups()[0]!.id, () => void taken++)).toThrow(/doesn't have its key/);
    expect([taken, heldGroups().length, notes(mine)]).toEqual([0, 1, { $sealed: "aa", $k: "k1" }]);
    keepBack(mine, content(mine)); // its own piece is nothing new
    expect(heldGroups()).toHaveLength(1);
  });

  it("dropped is dropped for good; the same file isn't asked about again, a new change is", () => {
    const { mine, theirs } = pair({ title: "theirs" });
    keepBack(mine, theirs);
    const { id } = heldGroups()[0]!;
    dropHeld(id);
    keepBack(mine, theirs);
    expect(heldGroups()).toEqual([]);
    expect(notes(mine)).toEqual({ title: "mine" });
    keepBack(mine, pair({ title: "again" }).theirs);
    expect(heldGroups()).toHaveLength(1);
    expect(() => dropHeld(id)).toThrow("different now");
  });

  it("leaves by itself once the same change comes from a device that is still yours", () => {
    const { mine, theirs } = pair({ title: "theirs" });
    keepBack(mine, theirs);
    crdt.take(mine, { crdt: theirs });
    keepBack(mine, undefined);
    expect(heldGroups()).toEqual([]);
  });

  it("a readable file with no content beside it is a group without a name", () => {
    const { mine } = pair({});
    keepBack(mine, undefined, snap({ title: "mine" }), snap({ title: "by hand" }));
    expect(heldGroups()).toMatchObject([{ name: "", n: 1 }]);
    expect(notes(mine)).toEqual({ title: "mine" });
  });

  it("no room to keep it stops the round, and planted device rows, floors and rubbish change nothing", () => {
    const { mine, theirs } = pair({ title: "theirs" });
    const t = (theirs as [[Record<string, unknown>]])[0][0], who = Object.keys((t.d as [object])[0]).pop()!;
    t.f = [{ f: [{ [Date.now()]: [1, "zzzzzzzzzzzzzzzz"] }] }];
    t.x = 5; (t.j as [Record<string, unknown>])[0].broken = [{ a: ["{", "zz"] }];
    full.on = true;
    expect(() => keepBack(mine, theirs)).toThrow("keep a copy");
    full.on = false;
    keepBack(mine, theirs);
    expect(who).toBeTruthy();
    takeHeld(heldGroups()[0]!.id, (x) => { expect(Object.keys((x as { crdt: [[object]] }).crdt[0][0])).toEqual(["j"]); });
  });
});

describe("when it is held", () => {
  const CODE = "keys-hold-code-1", files = new Map<string, string>();
  const disk = { name: "t", list: async () => [...files.keys()], read: async (n: string) => files.get(n) ?? null, write: async (n: string, t: string) => void files.set(n, t), remove: async (n: string) => void files.delete(n) } as unknown as Store;
  const relay = (boxes = new Map<string, { rev: number; blob?: string }>()): Rooms => (s) => {
    const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
    return { get: async () => ({ ...b }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
  };
  let io: Rooms, old: Uint8Array[];
  const remove = async () => {
    let v: ReturnType<Keep["get"]> = null;
    const lost: Keep = { get: () => v, set: (s) => { v = s; } };
    await enable(keep, CODE, io, "Mac");
    await round(lost, CODE, io, "Lost");
    const { id } = (await requests(keep.get()!, io))[0]!;
    await approve(keep, io, id); await round(lost, CODE, io, "Lost"); confirm(lost, matchFor(keep.get()!, id));
    old = storeKeys(CODE);
    await revoke(keep, io, id);
  };
  const look = async (n = "utopia.json") => { const s = (await homeStore(disk, CODE))!; await s.read(n); return { s, held: s.ended!(n) }; };
  beforeEach(() => { io = relay(); files.clear(); });

  it("the first round after an update from 2.8.7 takes what your own devices wrote, sealed or not; from the next on it is held", async () => {
    await remove();
    mem.set("utopia:storeMode:t", "sealed"); mem.set("utopia:folderAt", "1"); // what 2.8.7 left behind here
    files.set("utopia.json", "{}");
    await sealedStore(disk, old).write("a.data.json", "{}");
    for (const n of ["utopia.json", "a.data.json"]) expect((await look(n)).held).toBe(false);
    expect((await look()).held).toBe(false); // the round before was cut short: still not
    (await look()).s.settled!();
    for (const n of ["utopia.json", "a.data.json"]) expect((await look(n)).held).toBe(true);
    await sealedStore(disk, storeKeys(CODE)).write("utopia.json", "{}");
    expect((await look()).held).toBe(false);
  });

  it("before any removal nothing is held, and right after one everything unsealed or under the ended key is", async () => {
    files.set("utopia.json", "{}");
    const { s, held } = await look();
    expect(held).toBe(false);
    s.settled!();
    files.set("utopia.json", "{}");
    expect((await look()).held).toBe(false);
    await remove();
    expect((await look()).held).toBe(true);
  });

  it("while a removal made elsewhere waits for its answer no round begins in storage, and a photo still opens", async () => {
    await remove();
    files.set("photo", "x");
    const ask = [{ by: "x", name: "Phone", gone: [{ id: "y", name: "Tablet" }], at: 1, me: false, outs: ["z"] }];
    keep.set({ ...keep.get()!, ask });
    const s = (await homeStore(disk, CODE))!;
    for (const go of [s.list(), s.write("utopia.json", "{}"), s.remove("photo")]) await expect(go).rejects.toThrow("Sync has stopped");
    expect(await s.read("photo")).toBe("x");
    keep.set({ ...keep.get()!, ask: undefined });
    expect(await (await homeStore(disk, CODE))!.list()).toEqual(["photo"]);
  });

  it("a store new to this device is watched from the start, and moving its files to sealed vouches for none", async () => {
    await remove();
    files.set("utopia.json", "{}");
    expect((await look()).held).toBe(true);
    expect(files.get("utopia.json")).toBe("{}");
    expect((await look()).held).toBe(true);
  });

  it("with Keep files readable on nothing is held", async () => {
    await remove();
    setReadable(true);
    mem.set("utopia:folderAt", "1"); // it synced there
    files.set("utopia.json", "{}");
    const { s, held } = await look();
    s.settled!();
    expect(held).toBe(false);
    setReadable(false);
    expect((await look()).held).toBe(false);
  });
});
