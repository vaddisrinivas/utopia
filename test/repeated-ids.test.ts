// @no-shell
// A list holding one id twice keeps every row: what is already stored goes by content.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

type R = Record<string, unknown>;
const J = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const lib = (...l: R[]) => ({ data: { x: { l } } }) as never;
const rows = (s: ReturnType<typeof crdt.load>) => (crdt.snapshot(s) as { data: { x: { l: R[] } } }).data.x.l;
const bodies = (l: R[]) => l.map(({ id: _, ...r }) => JSON.stringify(r)).sort();
const sync = (to: ReturnType<typeof crdt.load>, from: ReturnType<typeof crdt.load>) => crdt.take(to, J(crdt.wire(from)));
const one = { id: "a", n: "one" }, two = { id: "a", n: "two" };

describe("repeated ids already stored", () => {
  it("two devices with the same rows in any order get the same ids", () => {
    const k = { ...one, k: "K" };
    const a = crdt.seed(lib(k, two)), b = crdt.seed(lib(two, k));
    sync(a, b);
    expect(bodies(rows(a))).toEqual(bodies([k, two]));
  });
  it("a tick on one stays on it", () => {
    const a = crdt.seed(lib(one, two)), b = crdt.seed(lib(two, one)), was = J(crdt.snapshot(a)) as never, now = J(was) as { data: { x: { l: R[] } } };
    now.data.x.l.find((r) => r.n === "one")!.done = true;
    crdt.edit(a, was, now as never, () => 1000);
    sync(b, a);
    expect(rows(b).filter((r) => r.done).map((r) => r.n)).toEqual(["one"]);
    expect(rows(b)).toHaveLength(2);
  });
  it("a repeat added on one device while another adds a row keeps all", () => {
    const a = crdt.seed(lib(one)), b = crdt.seed(lib(one));
    crdt.edit(a, lib(one), lib(one, two), () => 1000);
    crdt.edit(b, lib(one), lib(one, { id: "c" }), () => 2000);
    sync(a, b);
    expect(bodies(rows(a))).toEqual(bodies([one, two, { id: "c" }]));
  });
  it("the row the store had dropped comes back from the library, and repairing again changes nothing", () => {
    const s = crdt.seed(lib(two));
    crdt.edit(s, lib(two), lib(one, two), () => 1000);
    expect(bodies(rows(s))).toEqual(bodies([one, two]));
    const before = JSON.stringify(s.getMergeableContent()), clean = J(crdt.snapshot(s)) as never;
    crdt.edit(s, clean, clean);
    expect(JSON.stringify(s.getMergeableContent())).toBe(before);
  });
  it("identical rows, numbers, union and a locked app's edits keep every row", () => {
    expect(rows(crdt.seed(lib(one, { ...one })))).toHaveLength(2);
    expect(rows(crdt.seed(lib({ id: 1, n: "x" }, { id: 1, n: "y" }, { id: "1", n: "z" })))).toHaveLength(3);
    expect((crdt.union(lib(one, two), { data: {} } as never) as { data: { x: { l: R[] } } }).data.x.l).toHaveLength(2);
    expect(bodies(crdt.overlay([one, two] as never, [] as never) as R[])).toEqual(bodies([one, two]));
  });
  it("any two lists, repeats allowed: no row is lost", () => {
    const row = fc.record({ id: fc.constantFrom("a", "b"), n: fc.constantFrom("x", "y", "z") }), list = fc.array(row, { minLength: 1, maxLength: 4 });
    fc.assert(fc.property(list, (l) => {
      const a = crdt.seed(lib(...l)), b = crdt.seed(lib(...[...l].reverse()));
      sync(a, b);
      expect(bodies(rows(a))).toEqual(bodies(l));
    }), { numRuns: 100 });
    fc.assert(fc.property(list, list, (base, mine) => {
      const s = crdt.seed(lib(...base));
      crdt.edit(s, lib(...base), lib(...mine), () => 1000);
      expect(bodies(rows(s))).toEqual(bodies(mine));
    }), { numRuns: 100 });
  });
});
