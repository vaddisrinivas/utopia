// @no-shell
// No data loss (packages/runtime/session/crdt.ts, Lane C1): devices edit and delete the same cells offline, sync through one relay in any order, and compact over years.
// A version is lost only if the person who replaced it had never seen it (concurrent) and the store holds it nowhere: that must never happen. Every
// version that was not replaced by someone who had seen it is, at the end, the value in place or an open conflict.
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

type S = Record<string, any>;
const DAY = 864e5, T0 = 1_700_000_000_000, CELLS = ["title", "a", "b"];
const BASE: S = { order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { title: "T", a: "A0", b: "B0" } } };
const val = (lib: S, cell: string) => lib.data?.n?.[cell] as string | undefined;

type Dev = { lib: S; base: S; state?: crdt.Content; at: number };
type Step = { k: "edit" | "del" | "sync" | "compact"; dev: number; cell: string; gap: number };
const step = fc.record({ k: fc.constantFrom("edit", "edit", "del", "sync", "sync", "compact"), dev: fc.integer({ min: 0, max: 2 }), cell: fc.constantFrom(...CELLS), gap: fc.constantFrom(0, 1, 1000, 40 * DAY, 200 * DAY) }) as fc.Arbitrary<Step>;

/** N devices on one relay. `seen`: versions someone replaced while they were the value they were looking at (so they were not lost: they were chosen over). */
function world(n: number) {
  const devs: Dev[] = Array.from({ length: n }, () => ({ lib: BASE, base: BASE, at: T0 })), written = new Map<string, string>(), replaced = new Set<string>();
  let relay: crdt.Content | undefined, now = T0, serial = 0;
  const round = (d: Dev) => {
    vi.setSystemTime(now);
    const s = d.state ? crdt.load(d.state) : crdt.seed(d.base);
    crdt.edit(s, d.base, d.lib, () => d.at);
    if (relay) crdt.take(s, { crdt: relay }, now);
    relay = JSON.parse(JSON.stringify(crdt.wire(s, now).crdt));
    const m = crdt.load(d.state);
    crdt.take(m, crdt.wire(s, now), now);
    crdt.compact(m, now);
    d.state = JSON.parse(JSON.stringify(m.getMergeableContent()));
    d.lib = d.base = crdt.snapshot(m) as S;
    return m;
  };
  const run = (s: Step) => {
    now += s.gap;
    const d = devs[s.dev];
    if (s.k === "sync") return void round(d);
    if (s.k === "compact") return void crdt.compact(crdt.load(d.state), now); // (compaction happens inside every round too)
    const was = val(d.lib, s.cell);
    if (was !== undefined) replaced.add(was); // this device was looking at it
    const next = structuredClone(d.lib);
    next.data ??= {};
    next.data.n ??= {};
    if (s.k === "del") delete next.data.n[s.cell];
    else (next.data.n[s.cell] = `v${++serial}`), written.set(next.data.n[s.cell], s.cell);
    d.lib = next;
    d.at = now;
  };
  /** Everything syncs, until nothing moves. */
  const settle = () => {
    for (let i = 0; i < 4; i++) devs.forEach((d) => (now += 1, round(d)));
    return devs.map((d) => round(d));
  };
  return { devs, run, settle, written, replaced };
}

describe("no version is lost until it is settled", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
  afterEach(() => void vi.useRealTimers());

  it("every version that no one replaced knowingly is the value in place or an open conflict, on every device", () => fc.assert(fc.property(fc.array(step, { minLength: 1, maxLength: 30 }), (steps) => {
    const w = world(3);
    steps.forEach(w.run);
    const stores = w.settle();
    for (const m of stores) {
      const kept = new Set<unknown>(), snap = crdt.snapshot(m) as S;
      for (const c of crdt.open(m)) (kept.add(c.other), kept.add(c.keep));
      for (const [v, cell] of w.written) {
        if (w.replaced.has(v) || val(snap, cell) === v || kept.has(v)) continue;
        throw new Error(`lost ${v} of ${cell}\nplaced: ${JSON.stringify(snap.data?.n)}\nconflicts: ${JSON.stringify(crdt.open(m).map((c) => [c.path, c.other, c.keep]))}`);
      }
    }
    expect(new Set(stores.map((m) => JSON.stringify(crdt.open(m).map((c) => c.id)))).size).toBe(1); // every device lists the same conflicts
  }), { numRuns: 150 }));

  it("an open conflict outlives years of compaction; settling it is synced and the other version stays in the row", () => {
    const w = world(2);
    w.run({ k: "sync", dev: 0, cell: "title", gap: 0 }); w.run({ k: "sync", dev: 1, cell: "title", gap: 1 });
    w.run({ k: "edit", dev: 0, cell: "title", gap: 10 }); w.run({ k: "edit", dev: 1, cell: "title", gap: 10 });
    w.run({ k: "sync", dev: 0, cell: "title", gap: 10 }); w.run({ k: "sync", dev: 1, cell: "title", gap: 10 });
    w.run({ k: "sync", dev: 0, cell: "title", gap: 900 * DAY }); w.run({ k: "sync", dev: 1, cell: "title", gap: 1 });
    const [a, b] = w.settle(), c = crdt.open(a);
    expect(c.map((x) => [x.other, x.keep])).toEqual([["v1", "v2"]]);
    expect(crdt.open(b).map((x) => x.id)).toEqual(c.map((x) => x.id));
    crdt.resolve(a, c[0].id!, "other");
    expect(crdt.snapshot(a)).toMatchObject({ data: { n: { title: "v1" } } });
    expect(crdt.open(a)).toEqual([]);
    crdt.unresolve(a, c[0].id!);
    expect(crdt.snapshot(a)).toMatchObject({ data: { n: { title: "v2" } } });
    expect(crdt.open(a)).toHaveLength(1);
  });
});

describe("what else is kept", () => {
  const meet = (base: S, a: S, b: S) => {
    const A = crdt.seed(base), B = crdt.seed(base);
    crdt.edit(A, base, a, () => 1_700_000_000_000);
    crdt.edit(B, base, b, () => 1_700_000_001_000);
    crdt.take(A, crdt.wire(B));
    return A;
  };
  it("a locked app's two sealed versions are kept whole, however large", () => {
    const big = (x: string) => ({ $sealed: x.repeat(60_000), $k: "k" });
    const A = meet({ data: { n: big("a") } }, { data: { n: big("b") } }, { data: { n: big("c") } });
    const [c] = crdt.open(A);
    expect(c.other).toEqual(big("b"));
    expect(c.keep).toEqual(big("c"));
  });
  it("a home folder renamed on two devices keeps both names", () => {
    const f = (name: string) => ({ folders: [{ id: "f1", name, apps: ["n"] }] });
    const A = meet(f("Work"), f("Office"), f("Job"));
    expect(crdt.open(A).map((c) => [c.path, c.other, c.keep])).toEqual([["utopia/folders/f1/name", "Office", "Job"]]);
  });
  it("an app file edited on two devices keeps both", () => {
    const A = meet({ apps: { n: { name: "Notes" } } }, { apps: { n: { name: "Notes A" } } }, { apps: { n: { name: "Notes B" } } });
    expect(crdt.open(A).map((c) => [c.app, c.other, c.keep])).toEqual([["n", { name: "Notes A" }, { name: "Notes B" }]]);
  });
  it("old content (a v2 device's snapshot, no device ids) never makes a conflict of its own", () => {
    const s = crdt.seed(BASE);
    crdt.take(s, JSON.parse(JSON.stringify({ title: "from an old build" })));
    expect(crdt.open(s)).toEqual([]);
  });
});
