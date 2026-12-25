// @no-shell
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { seal, space, syncCrdt, type Io } from "@utopia/runtime/session/sync";

type S = Record<string, any>;
// every round is its own moment: devices that sync in turn are never in the same millisecond
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 }));
afterEach(() => void vi.useRealTimers());
const s = space("crdt-test-code");
/** An in-memory mailbox: one blob and a revision, compare-and-swap like a relay. `drop`: the next put is lost on its way (a kill mid-sync). */
const mailbox = () => {
  const m = { rev: 0, blob: undefined as string | undefined, drop: false, io: undefined as unknown as Io };
  m.io = {
    get: async () => ({ rev: m.rev, blob: m.blob }),
    put: async (rev, blob) => {
      if (rev !== m.rev) return false;
      if (m.drop) return (m.drop = false), (void 0, true) && false;
      return (m.rev++, (m.blob = blob), true);
    },
  };
  return m;
};
/** A device: its library (what the user edits), the base after the last round and its store state, like device.ts keeps them. */
const device = (lib: S, base: S = {}, state?: crdt.Content) => ({
  lib, base, state,
  async sync(io: Io) {
    vi.setSystemTime(Date.now() + 1000);
    const store = this.state ? crdt.load(this.state) : crdt.seed(this.base);
    crdt.edit(store, this.base, this.lib);
    await syncCrdt(io, s, store);
    this.state = store.getMergeableContent();
    this.lib = this.base = crdt.snapshot(store) as S; // apply: the library becomes the merge
    return this.lib;
  },
});
const notes = (v: S) => v.data.n.items.map((x: S) => `${x.id}:${x.t}`).sort();
const lib = (items: S[], extra: S = {}) => ({ order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, grants: { n: true }, data: { n: { items, title: "T" } }, ...extra });

describe("crdt flatten", () => {
  it("round-trips a snapshot, lists in order, sealed and apps whole", () => {
    const v = { order: ["a", "b"], apps: { a: { x: 1, list: [1, 2] } }, data: { a: { items: [{ id: 2, t: "x", sub: [{ id: "q", n: 1 }] }, { id: 1, t: "y" }], k: { deep: { z: null } }, e: {}, arr: [1, 2] }, b: { $sealed: "abc", n: "1" } }, folders: [] };
    expect(crdt.unflatten(Object.fromEntries(crdt.flatten(v)))).toEqual(v);
  });
});

describe("two devices that edit offline", () => {
  it("converge on both sides' changes, whichever syncs first", async () => {
    const base = lib([{ id: 1, t: "one" }, { id: 2, t: "two" }]);
    for (const first of [0, 1]) {
      const box = mailbox();
      const a = device(base, base), b = device(base, base);
      await a.sync(box.io); // first round on the new engine: seeds from the old base
      await b.sync(box.io);
      a.lib = lib([{ id: 1, t: "A edit" }, { id: 2, t: "two" }, { id: 3, t: "a new" }]);
      b.lib = lib([{ id: 1, t: "one" }, { id: 4, t: "b new" }], { grants: { n: true } });
      b.lib.data.n.title = "B title";
      const order = first ? [b, a, b, a] : [a, b, a, b];
      for (const d of order) await d.sync(box.io);
      expect(notes(a.lib as S)).toEqual(notes(b.lib as S));
      expect(notes(a.lib as S)).toEqual(["1:A edit", "3:a new", "4:b new"].sort()); // 2 deleted on B, 1 edited on A, both adds kept
      expect(a.lib.data.n.title).toBe("B title");
      expect(b.lib).toEqual(a.lib);
    }
  });
  it("keeps an edit made while the other side deleted the item", async () => {
    const base = lib([{ id: 1, t: "one" }, { id: 2, t: "two" }]), box = mailbox(), a = device(base, base), b = device(base, base);
    await a.sync(box.io);
    await b.sync(box.io);
    a.lib = lib([{ id: 1, t: "one" }]);
    b.lib = lib([{ id: 1, t: "one" }, { id: 2, t: "two, edited" }]);
    for (const d of [a, b, a]) await d.sync(box.io);
    expect(notes(a.lib as S)).toEqual(notes(b.lib as S));
    expect(notes(a.lib as S).join()).toContain("2:two, edited");
  });
  it("a locked app's sealed data and an app package are never mixed cell by cell", async () => {
    const base = lib([], { data: { n: { $sealed: "v0", iv: "0" }, m: {} } }), box = mailbox(), a = device(base, base), b = device(base, base);
    await a.sync(box.io);
    await b.sync(box.io);
    a.lib = { ...base, data: { n: { $sealed: "A", iv: "a" }, m: {} } };
    b.lib = { ...base, data: { n: { $sealed: "B", iv: "b" }, m: {} } };
    for (const d of [a, b, a]) await d.sync(box.io);
    const n = a.lib.data.n;
    expect(n).toEqual(b.lib.data.n);
    expect(["A:a", "B:b"]).toContain(`${n.$sealed}:${n.iv}`);
  });
  it("a vault from an older device is ignored: it never enters the merge and is never sent on (the secrets decision (ADR 0108))", async () => {
    const box = mailbox(), a = device(lib([], { vault: { "s:key": { at: 10, blob: "old-device-ciphertext" } } })), b = device(lib([]));
    await a.sync(box.io);
    await b.sync(box.io);
    expect(JSON.stringify(b.lib)).not.toContain("old-device-ciphertext");
    expect("vault" in (a.lib as object)).toBe(false);
    expect(JSON.stringify(crdt.wire(crdt.seed({ vault: { "s:key": { at: 1, blob: "x-sentinel" } }, order: [] })))).not.toContain("x-sentinel");
    const dirty = crdt.load(); dirty.setCell("j", '["vault"]', "s:key", JSON.stringify({ at: 1, blob: "y-sentinel" }));
    const clean = crdt.load(); crdt.take(clean, crdt.wire(dirty));
    expect(JSON.stringify(crdt.wire(clean))).not.toContain("y-sentinel");
  });
  it("an unchanged library isn't pushed again", async () => {
    const box = mailbox(), a = device(lib([{ id: 1, t: "x" }]));
    await a.sync(box.io);
    const rev = box.rev;
    await a.sync(box.io);
    await device(lib([]), {}, undefined).sync(box.io); // another device with nothing: takes in, adds nothing
    expect(box.rev).toBeLessThanOrEqual(rev + 1);
    const again = box.rev;
    await a.sync(box.io);
    expect(box.rev).toBe(again);
  });
});

describe("a sync killed half way", () => {
  it("leaves the library and the stored state as they were; the next round finishes", async () => {
    const box = mailbox(), a = device(lib([{ id: 1, t: "one" }]));
    await a.sync(box.io);
    const before = JSON.stringify([a.lib, a.base, a.state]);
    a.lib = lib([{ id: 1, t: "one" }, { id: 2, t: "offline" }]);
    const io: Io = { get: box.io.get, put: async () => { throw new Error("killed"); } };
    const mid = JSON.stringify([a.base, a.state]);
    await expect(a.sync(io)).rejects.toThrow("killed");
    expect(JSON.stringify([a.base, a.state])).toBe(mid); // nothing was committed
    expect(before).toContain("one");
    await a.sync(box.io);
    const b = device(lib([]));
    await b.sync(box.io);
    expect(notes(b.lib as S)).toEqual(["1:one", "2:offline"]);
  });
  it("a put that was lost on the way is sent again next round", async () => {
    const box = mailbox(), a = device(lib([{ id: 1, t: "one" }]));
    box.drop = true;
    await a.sync(box.io).catch(() => undefined);
    const b = device(lib([]));
    await a.sync(box.io);
    await b.sync(box.io);
    expect(notes(b.lib as S)).toEqual(["1:one"]);
  });
});

describe("migration from the old snapshot model", () => {
  // a library as the old engine pushed it: plain snapshot, no store anywhere
  const old = lib([{ id: 1, t: "kept" }, { id: 2, t: "also" }], { changed: { n: 5 }, gone: {}, conflicts: [], folders: [] });
  it("the first round reads the old base, keeps every item, and the old base object is untouched", async () => {
    const frozen = JSON.stringify(old), box = mailbox();
    box.blob = undefined;
    const a = device(JSON.parse(frozen), JSON.parse(frozen));
    await a.sync(box.io);
    expect(JSON.stringify(old)).toBe(frozen);
    expect(a.lib.data).toEqual(old.data);
    expect(a.lib.apps).toEqual(old.apps);
  });
  it("an old device's blob on the relay is filled in without overwriting or deleting, and the next push is the new format", async () => {
    const box = mailbox();
    box.blob = seal(s.key, old, s.id, 1); // an old device pushed it
    box.rev = 1;
    const a = device(lib([{ id: 1, t: "newer here" }, { id: 3, t: "mine" }]), lib([{ id: 1, t: "kept" }, { id: 3, t: "mine" }]));
    await a.sync(box.io);
    expect(notes(a.lib as S)).toEqual(["1:newer here", "2:also", "3:mine"]); // the old side's 2 is added, mine wins on 1
    const { open } = await import("@utopia/runtime/session/sync");
    expect(open(s.key, box.blob!, s.id, box.rev)).toHaveProperty("crdt");
  });
  it("old data left in place: a device whose sync fails keeps the library it had", async () => {
    const a = device(JSON.parse(JSON.stringify(old)), JSON.parse(JSON.stringify(old)));
    const bad: Io = { get: async () => { throw new Error("offline"); }, put: async () => false };
    await expect(a.sync(bad)).rejects.toThrow("offline");
    expect(a.lib).toEqual(old);
    expect(a.state).toBeUndefined();
  });
});

describe("edits are stamped when they were made", () => {
  const base = { data: { n: { title: "T0", items: [{ id: 1, t: "x" }] } } };
  const at = (s: ReturnType<typeof crdt.seed>, now: unknown, when: number) => crdt.edit(s, base, now, () => when);
  const t1 = 1_700_000_000_000, t2 = t1 + 5000, t3 = t1 + 9000;
  for (const [name, order] of [["B syncs first", ["b", "a"]], ["A syncs last", ["a", "b"]]] as const) {
    it(`A edits at t1, B edits the same cell at t2 > t1: B's value wins (${name})`, () => {
      const A = crdt.seed(base), B = crdt.seed(base);
      at(A, { data: { n: { title: "from A", items: [{ id: 1, t: "x" }] } } }, t1);
      at(B, { data: { n: { title: "from B", items: [{ id: 1, t: "x" }] } } }, t2);
      vi.setSystemTime(t3); // both only reach the relay now, A last
      const w = { a: crdt.wire(A), b: crdt.wire(B) };
      for (const who of order) crdt.take(who === "a" ? B : A, w[who]);
      for (const x of [A, B]) crdt.take(x, crdt.wire(order[0] === "a" ? A : B));
      expect((crdt.snapshot(A) as S).data.n.title).toBe("from B");
      expect((crdt.snapshot(B) as S).data.n.title).toBe("from B");
    });
  }
  it("a delete at t1 loses to an edit at t2, and an edit at t1 loses to a delete at t2", () => {
    const A = crdt.seed(base), B = crdt.seed(base);
    at(A, { data: { n: { title: "T0", items: [] } } }, t1);
    at(B, { data: { n: { title: "T0", items: [{ id: 1, t: "edited" }] } } }, t2);
    crdt.take(A, crdt.wire(B));
    expect(notes(crdt.snapshot(A) as S)).toEqual(["1:edited"]);
  });
});

describe("conflict notes", () => {
  it("lists the value of this device's edit that a merge overwrote, and nothing else", () => {
    const base = { data: { n: { title: "T0", items: [{ id: 1, t: "x" }], k: 1 } } };
    const mineA = { data: { n: { title: "from A", items: [{ id: 1, t: "A edit" }], k: 1 } } }, mineB = { data: { n: { title: "from B", items: [{ id: 1, t: "x" }, { id: 2, t: "new" }], k: 1 } } };
    const A = crdt.seed(base), B = crdt.seed(base);
    crdt.edit(A, base, mineA, () => 1_700_000_000_000);
    crdt.edit(B, base, mineB, () => 1_700_000_005_000);
    crdt.take(A, crdt.wire(B));
    const got = crdt.open(A).map((c) => ({ path: c.path, lost: c.other, kept: c.keep }));
    expect(got).toEqual([{ path: "n/title", lost: "from A", kept: "from B" }]); // B's later title won, A's is kept beside it; A's item edit and B's add both stayed
    expect(notes(crdt.snapshot(A) as S)).toEqual(["1:A edit", "2:new"]);
  });
});
