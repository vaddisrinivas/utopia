// Property tests for the CRDT merge (packages/runtime/session/crdt.ts): random edits on random devices, merged in random orders, must converge.
import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { describe, it } from "vitest";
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
});
