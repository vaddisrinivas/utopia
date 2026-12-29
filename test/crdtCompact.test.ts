// @no-shell
// Compaction, clock skew and the synced conflict history (packages/runtime/session/crdt.ts).
// The main property: devices that edit, delete, sync through one relay and compact in random order, over years, end up showing exactly what the
// same schedule shows with no compaction at all. So compaction never loses an edit and never brings a deleted item back.
import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getHlcFunctions } from "tinybase";
import * as crdt from "@utopia/runtime/session/crdt";

type S = Record<string, any>;
const DAY = 864e5, T0 = 1_700_000_000_000;
const BASE: S = { order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { title: "T", count: 0, items: [{ id: 1, t: "a" }, { id: 2, t: "b" }], extra: { x: 1 } } } };

/** One edit of a library snapshot. */
type Op = { kind: "title" | "count" | "item" | "drop" | "extra" | "unextra"; id: number; v: number };
const op = fc.record({ kind: fc.constantFrom("title", "count", "item", "drop", "extra", "unextra"), id: fc.integer({ min: 1, max: 4 }), v: fc.integer({ min: 0, max: 9 }) }) as fc.Arbitrary<Op>;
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

/** Devices as device.ts keeps them: a library, the base after the last round, the stored store; one relay holding content. */
type Dev = { lib: S; base: S; state?: crdt.Content; at: number; dirty?: number };
type Step = { kind: "op"; dev: number; op: Op; gap: number } | { kind: "sync"; dev: number; gap: number } | { kind: "away"; gap: number };
const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant("op"), dev: fc.nat(3), op, gap: fc.integer({ min: 1, max: 24 * 90 }) }),
  fc.record({ kind: fc.constant("sync"), dev: fc.nat(3), gap: fc.integer({ min: 1, max: 24 * 90 }) }),
  fc.record({ kind: fc.constant("away"), gap: fc.integer({ min: 24 * 30, max: 24 * 400 }) }),
) as fc.Arbitrary<Step>;

function run(steps: Step[], devices: number, compacting: boolean) {
  const devs: Dev[] = Array.from({ length: devices }, () => ({ lib: BASE, base: BASE, at: T0 }));
  let relay: { v?: number; crdt: crdt.Content } | undefined, now = T0;
  const out = (s: ReturnType<typeof crdt.load>) => (compacting ? crdt.wire(s, now) : { v: 3, crdt: s.getMergeableContent() });
  const round = (d: Dev) => {
    vi.setSystemTime(now);
    const s = d.state ? crdt.load(d.state) : crdt.seed(d.base);
    crdt.edit(s, d.base, d.lib, () => d.at);
    if (relay) crdt.take(s, JSON.parse(JSON.stringify(relay)), now);
    relay = JSON.parse(JSON.stringify(out(s)));
    const m = crdt.load(d.state);
    crdt.take(m, JSON.parse(JSON.stringify(out(s))), now);
    if (compacting) crdt.compact(m, now);
    d.state = JSON.parse(JSON.stringify(m.getMergeableContent()));
    d.lib = d.base = crdt.snapshot(m) as S;
    d.dirty = undefined;
  };
  // a device with edits not yet synced gets them out within 150 days (a person who edits syncs now and then; edits older than the horizon when they finally sync are in the test below)
  const advance = (to: number) => {
    for (;;) {
      const d = devs.filter((x) => x.dirty !== undefined).sort((a, b) => a.dirty! - b.dirty!)[0];
      if (!d || d.dirty! + 150 * DAY >= to) break;
      now = Math.max(now, d.dirty! + 150 * DAY);
      round(d);
    }
    now = to;
  };
  for (const st of steps) {
    advance(now + st.gap * 36e5);
    if (st.kind === "away") continue;
    const d = devs[st.dev % devices];
    if (st.kind === "op") (d.lib = apply(d.lib, st.op), (d.at = now), (d.dirty ??= now));
    else round(d);
  }
  now += 36e5;
  for (let r = 0; r < 2; r++) devs.forEach(round); // everyone catches up, twice
  return devs.map((d) => d.lib);
}

describe("compaction", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
  afterEach(() => void vi.useRealTimers());
  it("regression: two devices that edited apart, one delete compacted on its first push, end the same", () => {
    const steps: Step[] = [{ kind: "op", dev: 1, op: { kind: "extra", id: 1, v: 0 }, gap: 1 }, { kind: "op", dev: 0, op: { kind: "drop", id: 1, v: 0 }, gap: 1 }, { kind: "away", gap: 3779 }, { kind: "sync", dev: 0, gap: 541 }];
    const got = run(steps, 2, true);
    expect(got[1]).toEqual(got[0]);
    expect(got[0]).toEqual(run(steps, 2, false)[0]);
  });
  it("regression: a delete made offline, pruned the moment it is pushed, still reaches the others", () => {
    const steps: Step[] = [{ kind: "op", dev: 0, op: { kind: "extra", id: 1, v: 0 }, gap: 1 }, { kind: "sync", dev: 0, gap: 1 }, { kind: "op", dev: 0, op: { kind: "unextra", id: 1, v: 0 }, gap: 1 }, { kind: "op", dev: 1, op: { kind: "title", id: 1, v: 0 }, gap: 1476 }, { kind: "away", gap: 2844 }];
    expect(run(steps, 2, true)[0]).toEqual(run(steps, 2, false)[0]);
  });
  it("shows exactly what no compaction shows: no edit lost, no deleted item back, whichever way devices sync and however long they are away", () => fc.assert(fc.property(
    fc.array(step, { minLength: 1, maxLength: Number(process.env.FC_LEN) || 40 }), fc.integer({ min: 2, max: 4 }),
    (steps, n) => {
      const plain = run(steps, n, false), compacted = run(steps, n, true);
      expect(compacted.every((l) => isDeepStrictEqual(l, compacted[0]))).toBe(true); // converged
      expect(compacted[0]).toEqual(plain[0]); // and the same as with nothing ever dropped
      return true;
    },
  ), { numRuns: Number(process.env.FC_RUNS) || 400 }), 600_000);

  const aged = () => {
    const s = crdt.seed(BASE);
    crdt.edit(s, BASE, apply(apply(BASE, { kind: "drop", id: 1, v: 0 }), { kind: "unextra", id: 1, v: 0 }), () => T0);
    return s;
  };

  it("drops deleted markers older than the horizon, keeps younger ones, and leaves the visible state alone", () => {
    const s = aged(), before = crdt.snapshot(s), marks = () => JSON.stringify(s.getMergeableContent()).split("[null,").length - 1;
    expect(marks()).toBeGreaterThan(1);
    crdt.compact(s, T0 + 100 * DAY);
    expect(marks()).toBeGreaterThan(1); // too young
    crdt.compact(s, T0 + 200 * DAY);
    expect(marks()).toBe(0);
    expect(crdt.snapshot(s)).toEqual(before);
  });

  it("is idempotent, and compacted stores merge the same either way round", () => {
    const a = aged(), b = crdt.seed(BASE);
    crdt.edit(b, BASE, apply(BASE, { kind: "count", id: 1, v: 7 }), () => T0 + 5 * DAY);
    const at = T0 + 300 * DAY;
    crdt.compact(a, at);
    const once = JSON.stringify(a.getMergeableContent());
    crdt.compact(a, at);
    expect(JSON.stringify(a.getMergeableContent())).toBe(once);
    const x = crdt.load(a.getMergeableContent()), y = crdt.load(b.getMergeableContent());
    crdt.take(y, crdt.wire(a, at), at); // b catches up with a's compaction before it sends anything, as a sync round does
    crdt.take(x, crdt.wire(y, at), at);
    crdt.take(y, crdt.wire(x, at), at);
    expect(crdt.snapshot(x)).toEqual(crdt.snapshot(y));
    expect((crdt.snapshot(x) as S).data.n.items.map((i: S) => i.id)).toEqual([2]); // item 1 stayed deleted
  });

  /** Two devices on one relay, a round as device.ts runs it. */
  const pair = () => {
    const a: Dev = { lib: BASE, base: BASE, at: T0 }, b: Dev = { lib: BASE, base: BASE, at: T0 };
    let relay: crdt.Content | undefined, now = T0;
    const round = (d: Dev) => {
      vi.setSystemTime(now);
      const s = d.state ? crdt.load(d.state) : crdt.seed(d.base);
      crdt.edit(s, d.base, d.lib, () => d.at);
      if (relay) crdt.take(s, { crdt: relay }, now);
      relay = JSON.parse(JSON.stringify(crdt.wire(s, now).crdt));
      const m = crdt.load(d.state);
      crdt.take(m, crdt.wire(s, now), now);
      crdt.compact(m, now);
      const merged = crdt.snapshot(m) as S, lost = crdt.conflicts(m);
      d.state = JSON.parse(JSON.stringify(m.getMergeableContent()));
      d.lib = d.base = merged;
      return lost;
    };
    return { a, b, round, at: (to: number) => (now = to), now: () => now };
  };

  it("a device away for years does not bring back what was deleted, and keeps what it added meanwhile", () => {
    const { a, b, round, at, now } = pair();
    round(a); round(b); // both hold item 1 and 2
    at(now() + DAY); a.lib = apply(a.lib, { kind: "drop", id: 1, v: 0 }); a.at = now(); round(a); // A deletes item 1
    at(now() + 400 * DAY); round(a); // a year on, A compacts: the marker is gone
    at(now() + DAY); b.lib = apply(b.lib, { kind: "item", id: 3, v: 5 }); b.at = now(); // B, away all that time, adds item 3
    round(b);
    expect((b.lib.data.n.items as S[]).map((i) => i.id)).toEqual([2, 3]); // 1 stays deleted, 3 stays
    round(a);
    expect(a.lib).toEqual(b.lib);
  });

  it("an edit of an item deleted elsewhere, made on a device away longer than the horizon, goes with it, and the conflict history has it", () => {
    const { a, b, round, at, now } = pair();
    round(a); round(b);
    at(now() + DAY); b.lib = apply(b.lib, { kind: "item", id: 1, v: 7 }); b.at = now(); // B edits item 1, then is away
    at(now() + DAY); a.lib = apply(a.lib, { kind: "drop", id: 1, v: 0 }); a.at = now(); round(a);
    at(now() + 400 * DAY); round(a); // compacted
    at(now() + DAY);
    const lost = round(b);
    expect((b.lib.data.n.items as S[]).map((i) => i.id)).toEqual([2]);
    expect(lost.map((c) => ({ path: c.path, other: c.other, gone: c.keepGone })).sort((x, y) => x.path.localeCompare(y.path))).toEqual([{ path: "n/items/1/id", other: 1, gone: true }, { path: "n/items/1/t", other: "v7", gone: true }]); // the edit that could not be kept is listed, not silent
  });
});

describe("clock skew", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
  afterEach(() => void vi.useRealTimers());
  /** A device whose clock says `at` when its user makes the edit. */
  const edited = (at: number, v: number) => {
    const now = Date.now(), s = crdt.seed(BASE);
    vi.setSystemTime(at);
    crdt.edit(s, BASE, apply(BASE, { kind: "count", id: 1, v }), () => at);
    vi.setSystemTime(now);
    return s;
  };

  it("holds back an edit stamped far ahead, says so, and takes it in once this clock reaches it", () => {
    const told: number[] = [], off = crdt.onSkew((ms) => told.push(ms));
    const mine = crdt.seed(BASE), fast = edited(T0 + 3 * DAY, 4);
    crdt.take(mine, crdt.wire(fast));
    expect((crdt.snapshot(mine) as S).data.n.count).toBe(0); // not taken: a wrong clock cannot win every conflict for days
    expect(told).toHaveLength(1);
    expect(told[0]).toBeGreaterThan(2.9 * DAY);
    vi.setSystemTime(T0 + 3 * DAY);
    crdt.take(mine, crdt.wire(fast));
    expect((crdt.snapshot(mine) as S).data.n.count).toBe(4); // nothing was lost, only late
    expect(told).toHaveLength(1);
    off();
  });

  it("an edit made while a skewed one is held back is a conflict with it when it is let in", () => {
    const first = crdt.seed(BASE), fast = edited(T0 + 3 * DAY, 4);
    crdt.take(first, crdt.wire(fast)); // held
    crdt.edit(first, BASE, apply(BASE, { kind: "count", id: 1, v: 7 }));
    const mine = crdt.load(first.getMergeableContent()); // stored and reloaded: the edit is now part of the base
    vi.setSystemTime(T0 + 3 * DAY);
    crdt.take(mine, crdt.wire(fast));
    expect((crdt.snapshot(mine) as S).data.n.count).toBe(4);
    const c = crdt.open(mine);
    expect(c).toHaveLength(1);
    expect([c[0].other, c[0].keep].sort()).toEqual([4, 7]);
  });

  it("says nothing for a stamp within the allowed few minutes", () => {
    const told: number[] = [], off = crdt.onSkew((ms) => told.push(ms));
    const mine = crdt.seed(BASE);
    crdt.take(mine, crdt.wire(edited(T0 + 60_000, 3)));
    expect((crdt.snapshot(mine) as S).data.n.count).toBe(3);
    expect(told).toEqual([]);
    off();
  });

  it("two devices with wrong clocks (one a day fast, one a day slow) end up with the same state", () => {
    const fast = edited(T0 + DAY, 1), slow = edited(T0 - DAY, 2);
    const a = crdt.load(fast.getMergeableContent()), b = crdt.load(slow.getMergeableContent());
    crdt.take(a, crdt.wire(slow));
    crdt.take(b, crdt.wire(fast));
    vi.setSystemTime(T0 + DAY);
    crdt.take(a, crdt.wire(b)); crdt.take(b, crdt.wire(a));
    expect(crdt.snapshot(a)).toEqual(crdt.snapshot(b));
    expect((crdt.snapshot(a) as S).data.n.count).toBe(1); // the later edit once the clocks agree
  });
});

describe("conflict history", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 + 2000 }));
  afterEach(() => void vi.useRealTimers());
  const at = (n: number) => ({ app: "n", path: "n/title", other: `v${n}`, at: T0 + n });

  it("is kept in the store, once each, and every device that takes the store lists the same", () => {
    const a = crdt.load(), b = crdt.load();
    expect(crdt.record(a, [at(1), at(2)], T0 + 2000)).toHaveLength(2);
    expect(crdt.record(a, [at(2), at(3)], T0 + 2000).map((c) => c.at)).toEqual([T0 + 3]); // 2 is already there
    crdt.take(b, crdt.wire(a, T0 + 2000), T0 + 2000);
    expect(crdt.conflicts(b)).toEqual(crdt.conflicts(a));
    expect(crdt.conflicts(b).map((c) => c.other)).toEqual(["v3", "v2", "v1"]);
    expect(crdt.snapshot(b)).toEqual({}); // never part of the library
  });

  it("an open conflict is never dropped; a settled one is kept a year, past the newest 200 for 90 days", () => {
    const s = crdt.load();
    const found = crdt.record(s, Array.from({ length: 250 }, (_, i) => ({ ...at(i), at: T0 + i * DAY / 10 })), T0 + 20 * DAY);
    expect(found).toHaveLength(250);
    crdt.compact(s, T0 + 800 * DAY);
    expect(crdt.conflicts(s)).toHaveLength(250); // years on, nobody settled them: all still here
    for (const c of crdt.conflicts(s)) crdt.resolve(s, c.id!, "keep", undefined, T0 + 800 * DAY - c.at / 1e6); // settled, newest first
    crdt.compact(s, T0 + 800 * DAY);
    expect(crdt.conflicts(s)).toHaveLength(250); // settled just now: all of them, or they would be asked again and the texts not chosen be gone
    crdt.compact(s, T0 + 889 * DAY);
    expect(crdt.conflicts(s)).toHaveLength(250);
    crdt.compact(s, T0 + 891 * DAY);
    expect(crdt.conflicts(s)).toHaveLength(200); // after 90 days the newest 200 settled
    crdt.compact(s, T0 + 1300 * DAY);
    expect(crdt.conflicts(s)).toHaveLength(0); // a year after settling
  });

  it("a stale device's open conflict comes back too, and a locked app's value stays sealed", () => {
    const a = crdt.load(), old = crdt.load();
    crdt.record(old, [at(1)], T0);
    crdt.record(a, [{ app: "n", path: "n/x", other: { $sealed: "abc" }, at: T0 + 400 * DAY }], T0 + 400 * DAY);
    crdt.take(a, crdt.wire(old, T0), T0 + 400 * DAY);
    expect(crdt.conflicts(a).map((c) => c.path).sort()).toEqual(["n/title", "n/x"]); // nothing open is pruned
    expect(crdt.conflicts(a).find((c) => c.path === "n/x")!.other).toEqual({ $sealed: "abc" });
  });

  it("also lists an edit that a newer delete took away", () => {
    const base = { data: { n: { items: [{ id: 1, t: "x" }] } } };
    const A = crdt.seed(base), B = crdt.seed(base), mineA = { data: { n: { items: [{ id: 1, t: "A edit" }] } } };
    crdt.edit(A, base, mineA, () => T0);
    crdt.edit(B, base, { data: { n: { items: [] } } }, () => T0 + 1000);
    crdt.take(A, crdt.wire(B));
    expect(crdt.open(A).map((c) => ({ path: c.path, other: c.other, gone: c.keepGone })).sort((x, y) => x.path.localeCompare(y.path))).toEqual([{ path: "n/items/1/id", other: 1, gone: true }, { path: "n/items/1/t", other: "A edit", gone: true }]);
  });
});

describe("stored data from before compaction", () => {
  it("loads as it was: same library, no floor, nothing dropped, and the next compaction works on it", () => {
    // content written by the previous build (no floors, no conflict table, no `v`)
    const old = crdt.seed(BASE);
    crdt.edit(old, BASE, apply(BASE, { kind: "drop", id: 1, v: 0 }), () => T0);
    const stored = JSON.parse(JSON.stringify(old.getMergeableContent()));
    expect(Object.keys((stored as any)[0][0])).toEqual(["j"]);
    const s = crdt.load(stored);
    expect(crdt.snapshot(s)).toEqual(crdt.snapshot(old));
    expect(crdt.conflicts(s)).toEqual([]);
    expect(crdt.equal(s, old)).toBe(true);
    crdt.take(s, { crdt: stored }); // an old device's content (no `v`) is taken as before
    crdt.compact(s, T0 + 365 * DAY);
    expect(crdt.snapshot(s)).toEqual(crdt.snapshot(old));
  });

  it("content in the new format is refused by a build that does not know it", () => {
    const s = crdt.seed(BASE), was = JSON.stringify(s.getMergeableContent()), ours = crdt.wire(crdt.seed(apply(BASE, { kind: "drop", id: 1, v: 0 }))) as { v: number; crdt: unknown };
    expect(() => crdt.take(s, { ...ours, v: ours.v + 1 })).toThrow(crdt.Newer); // one above what this build writes, whatever that is
    expect(JSON.stringify(s.getMergeableContent())).toBe(was); // and nothing of it is in the store
    expect(() => crdt.take(s, ours)).not.toThrow();
  });
});

describe("conflict times are real (ADR 0064)", () => {
  it("an edit whose app has a recorded edit time of 0 is stamped now, never 1969", () => {
    const now = Date.now(), a = crdt.seed(BASE);
    crdt.edit(a, BASE, apply(BASE, { kind: "count", id: 1, v: 5 }), () => 0);
    const stamps = [...JSON.stringify(a.getMergeableContent()).matchAll(/"([0-9A-Za-z_-]{16}[^"]*)"/g)].map((m) => m[1]).filter((x) => /^[0-9A-Za-z_-]+$/.test(x) && x.length >= 16);
    const [, , , decode] = getHlcFunctions();
    const fresh = stamps.map((x) => { try { return decode(x)[0]; } catch { return NaN; } }).filter((t) => Number.isFinite(t));
    expect(fresh.length).toBeGreaterThan(0);
    expect(Math.min(...fresh.filter((t) => t > 1))).toBeGreaterThan(1e12);
    expect(crdt.snapshot(a)).toMatchObject({ data: { n: { count: 5 } } });
    const s = crdt.load(); crdt.record(s, [{ app: "n", path: "n/count", other: 1, at: 0, keep: 2, keepAt: NaN, row: "r", cell: "c", ids: "x" }], now);
    const [c] = crdt.conflicts(s);
    expect(c.at).toBe(now);
    expect(c.keepAt).toBe(now);
  });
});
