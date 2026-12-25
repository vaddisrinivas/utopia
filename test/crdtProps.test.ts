// @no-shell
// @isolate: a device identity left by a file run before in the same worker makes every merge note what this device has seen and whom to ask, which differ
// from one side to the other until both have synced. The properties here are the merge alone; the last one gives the devices identities of their own.
// Property tests for the CRDT merge (packages/runtime/session/crdt.ts): random edits on random devices, merged in random orders, must converge.
import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

type S = Record<string, any>;
const BASE: S = { order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { title: "T", count: 0, items: [{ id: 1, t: "a" }], extra: { x: 1 } } } };

/** One user edit on a snapshot, at a time. */
type Op = { at: number; kind: "title" | "count" | "item" | "drop" | "extra" | "unextra"; id: number; v: number };
const op = fc.record({
  at: fc.integer({ min: 1_000, max: 1_000_000 }),
  kind: fc.constantFrom("title", "count", "item", "drop", "extra", "unextra"),
  id: fc.integer({ min: 1, max: 4 }),
  v: fc.integer({ min: 0, max: 9 }),
}) as fc.Arbitrary<Op>;
const apply = (lib: S, o: Op): S => {
  const n = structuredClone(lib.data.n);
  if (o.kind === "title") n.title = `t${o.v}`;
  else if (o.kind === "count") n.count = o.v;
  else if (o.kind === "item") n.items = [...n.items.filter((i: S) => i.id !== o.id), { id: o.id, t: `v${o.v}` }].sort((a: S, b: S) => a.id - b.id);
  else if (o.kind === "drop") n.items = n.items.filter((i: S) => i.id !== o.id);
  else if (o.kind === "extra") n.extra = { ...n.extra, [`k${o.id}`]: o.v };
  else delete n.extra[`k${o.id}`];
  return { ...lib, data: { n } };
};
/** A device that started from BASE and made these edits (each stamped with when the user made it). */
const device = (ops: Op[]) => {
  const s = crdt.seed(BASE);
  let cur = BASE;
  for (const o of ops) {
    const next = apply(cur, o);
    crdt.edit(s, cur, next, () => o.at);
    cur = next;
  }
  return s;
};
const ops = fc.array(op, { maxLength: 8 });
const clone = (s: crdt.Content) => crdt.load(JSON.parse(JSON.stringify(s)));
/** a ⊕ b without touching either: what a device holds after taking in the other's wire content. */
const merge = (a: ReturnType<typeof crdt.load>, b: ReturnType<typeof crdt.load>) => {
  const m = clone(a.getMergeableContent());
  crdt.take(m, JSON.parse(JSON.stringify({ crdt: b.getMergeableContent() }))); // the raw content: wire() also compacts, which crdtCompact.test.ts covers
  return m;
};
const same = (a: ReturnType<typeof crdt.load>, b: ReturnType<typeof crdt.load>) => {
  if (!crdt.equal(a, b) || !isDeepStrictEqual(crdt.snapshot(a), crdt.snapshot(b))) throw new Error(`diverged:\n${JSON.stringify(crdt.snapshot(a))}\n${JSON.stringify(crdt.snapshot(b))}`);
  return true;
};
const runs = { numRuns: 200 };

describe("crdt merge properties", () => {
  it("is commutative", () => fc.assert(fc.property(ops, ops, (x, y) => { const a = device(x), b = device(y); return same(merge(a, b), merge(b, a)); }), runs));
  it("is associative", () => fc.assert(fc.property(ops, ops, ops, (x, y, z) => {
    const a = device(x), b = device(y), c = device(z);
    return same(merge(merge(a, b), c), merge(a, merge(b, c)));
  }), runs));
  it("is idempotent", () => fc.assert(fc.property(ops, ops, (x, y) => {
    const a = device(x), b = device(y), ab = merge(a, b);
    return same(merge(a, a), a) && same(merge(ab, b), ab) && same(merge(ab, ab), ab) && same(merge(ab, a), ab);
  }), runs));
  it("never loses what a device holds: merging only moves to a state at least as new for every cell", () => fc.assert(fc.property(ops, ops, (x, y) => {
    const a = device(x), b = device(y), ab = merge(a, b);
    return same(merge(ab, a), ab); // taking a again changes nothing: ab already includes everything in a
  }), runs));
  it("converges across random devices and random sync orders", () => fc.assert(fc.property(
    fc.array(ops, { minLength: 2, maxLength: 5 }),
    fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 12 }),
    fc.array(ops, { maxLength: 5 }),
    (all, pairs, late) => {
      const devs = all.map(device);
      // random gossip: device i takes in device j's content (also while more edits arrive on others)
      pairs.forEach(([i, j], k) => {
        const a = i % devs.length, b = j % devs.length;
        if (a !== b) devs[a] = merge(devs[a], devs[b]);
        if (late[k]) devs[k % devs.length] = merge(devs[k % devs.length], device(late[k]));
      });
      // then everyone syncs with everyone, in any order, twice: all hold the same
      for (let r = 0; r < 2; r++) devs.forEach((_, a) => devs.forEach((__, b) => { if (a !== b) devs[a] = merge(devs[a], devs[b]); }));
      return devs.every((d) => same(d, devs[0]));
    },
  ), runs));
  it("a later edit wins on either device order, and a newer delete beats an older edit", () => fc.assert(fc.property(
    fc.integer({ min: 1_000, max: 500_000 }), fc.integer({ min: 1, max: 400_000 }), fc.integer({ min: 1, max: 9 }), fc.integer({ min: 10, max: 19 }), // w differs from the base value: setting a cell back to what the base held is no change
    (t, gap, v, w) => {
      const early = device([{ at: t, kind: "count", id: 1, v }]), later = device([{ at: t + gap, kind: "count", id: 1, v: w }]);
      const got = (crdt.snapshot(merge(early, later)) as S).data.n.count;
      const gone = device([{ at: t + gap, kind: "drop", id: 1, v: 0 }]), edited = device([{ at: t, kind: "item", id: 1, v: 5 }]);
      const items = (crdt.snapshot(merge(edited, gone)) as S).data.n.items as S[];
      return got === w && same(merge(early, later), merge(later, early)) && !items.some((i) => i.id === 1);
    },
  ), runs));
  // Last: identities stay set once given.
  it("devices with identities of their own go quiet holding the same, with the same devices and seen-marks", () => fc.assert(fc.property(
    fc.tuple(ops, ops, ops), fc.array(fc.tuple(fc.nat(2), fc.nat(2)), { maxLength: 8 }),
    (all, pairs) => {
      const id = (i: number) => crdt.identify(`dev-${i}`, `Device ${i}`);
      const devs = all.map((o, i) => (id(i), device(o)));
      const pull = (a: number, b: number) => { if (a !== b) { id(a); devs[a] = merge(devs[a]!, devs[b]!); } };
      for (const [a, b] of pairs) pull(a, b);
      for (let r = 0; r < 2; r++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) pull(a, b);
      // table "d" (what each device has seen; deletions rest on it) without the time each row was written, as it travels
      const seen = (s: (typeof devs)[number]) => Object.entries((JSON.parse(JSON.stringify(s.getMergeableContent())) as [[{ d?: [Record<string, [Record<string, [unknown]>]>] }]])[0][0].d?.[0] ?? {})
        .map(([d, [row]]) => [d, Object.entries(row).map(([k, [v]]) => [k, v]).sort()]).sort();
      const quiet = devs.map((d) => JSON.stringify(d.getMergeableContentHashes()));
      for (let a = 0; a < 3; a++) pull(a, (a + 1) % 3);
      expect(devs.map((d) => JSON.stringify(d.getMergeableContentHashes()))).toEqual(quiet); // one more round writes nothing, not even a time
      for (const d of devs) expect(seen(d)).toEqual(seen(devs[0]!));
      // an edit that changes nothing (shrunk case: seed -70652625, one device only deletes extra.k1, which never was) leaves no mark, so ask only when some edit changed something
      if (all.some((o) => o.reduce((w, x) => { const n = apply(w.cur, x); return { cur: n, changed: w.changed || !isDeepStrictEqual(n, w.cur) }; }, { cur: BASE, changed: false }).changed)) expect(JSON.stringify(seen(devs[0]!))).toMatch(/\["t","[^"]+"\]/); // and marks are really there
      return devs.every((d) => same(d, devs[0]!));
    },
  ), { numRuns: 50 }), 120_000);
});
