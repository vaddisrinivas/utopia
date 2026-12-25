// A number is one value (sync-format.md): what two devices do to it apart, and what test builds of 2.8.8 that counted taps left behind.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { hasCounts, readText } from "@utopia/runtime/session/counted";
import { mergeData, strip } from "@utopia/runtime/watchSync";

type S = Record<string, any>;
const J = <T,>(x: T): T => JSON.parse(JSON.stringify(x)), T0 = 1_770_000_000_000, lib = (n: number): S => ({ data: { x: { cups: [{ id: "tea", n }] } } });
let now = T0;
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: (now = T0) }));
afterEach(() => void vi.useRealTimers());
const as = (id: string) => { vi.setSystemTime(now += 1000); crdt.identify(id, id); };
type Dev = { id: string; s: ReturnType<typeof crdt.load> };
const wake = (d: Dev) => { as(d.id); d.s = crdt.load(J(d.s.getMergeableContent()) as never); return d; };
const meet = (a: Dev, b: Dev) => { for (let i = 0; i < 3; i++) for (const [x, y] of [[a, b], [b, a]] as const) { wake(x); const sent = J(crdt.wire(x.s)); wake(y); crdt.take(y.s, sent); } };
const two = (n = 5) => { as("a"); const a = { id: "a", s: crdt.load() }, b = { id: "b", s: crdt.load() }; crdt.edit(a.s, {}, lib(n)); meet(a, b); return [a, b] as const; };
const n = (d: Dev) => (crdt.snapshot(d.s) as S).data.x.cups[0].n, set = (d: Dev, to: number) => { wake(d); crdt.edit(d.s, crdt.snapshot(d.s), lib(to)); };
const asked = (d: Dev) => crdt.open(d.s).map((c) => [c.other, c.keep]);

for (const pick of ["keep", "other"] as const) it(`two devices tap apart, one once and one twice: a question with both numbers, and "${pick}" is what both then have`, () => {
  const [a, b] = two();
  set(a, 6); set(b, 6); set(b, 7); meet(a, b);
  expect([n(a), n(b), asked(a), asked(b)]).toEqual([7, 7, [[6, 7]], [[6, 7]]]);
  wake(a); const c = crdt.open(a.s)[0]!; crdt.resolve(a.s, c.id!, pick, undefined, now); meet(a, b);
  expect([n(a), n(b), asked(a), asked(b)]).toEqual([c[pick], c[pick], [], []]);
});

it("KNOWN LIMIT, as in 2.8.7: two devices each tap once apart, 5 becomes 6 on both: that counts once, and nobody is asked", () => {
  const [a, b] = two();
  set(a, 6); set(b, 6); meet(a, b);
  expect([n(a), n(b), asked(a), asked(b)]).toEqual([6, 6, [], []]);
});

const old = JSON.parse(readFileSync("test/fixtures/counting-build.json", "utf8")) as { cases: { synced: boolean; dev: { store: never; data: S; says: S; asks: unknown[] }[] }[]; watch: S };
const says = (x: S) => ({ total: x.total, left: x.goal.left, n: x.cups.map((r: S) => r.n), size: x.cups[0].size }), clean = (v: unknown) => expect(hasCounts(JSON.stringify(v))).toBe(false);

it("a store and an app's data of a test build that counted taps: the numbers it showed, once, and nothing else of it is left", () => {
  for (const [i, { dev }] of old.cases.entries()) for (const d of dev) {
    as("a"); const s = crdt.load(d.store), x = (crdt.snapshot(s) as S).data.x;
    expect([i, says(x)]).toEqual([i, d.says]);
    expect(says(readText<S>(JSON.stringify(d.data)))).toEqual(d.says); clean(readText(JSON.stringify(d.data)));
    const again = crdt.load(J(s.getMergeableContent()) as never); expect((crdt.snapshot(again) as S).data.x).toEqual(x); expect(J(again.getMergeableContent())).toEqual(J(s.getMergeableContent()));
    clean(x); clean(crdt.conflicts(s)); clean(Object.values((s.getMergeableContent() as S)[0][0].j[0] as S).map((r) => Object.entries(r[0] as S).filter(([, cell]) => cell[0] != null).map(([k, cell]) => ({ [k]: cell[0] })))); // delete markers are all that is left
    expect(crdt.open(s).map((c) => [c.path, c.other, c.keep])).toEqual(d.asks);
  }
});

it("both devices had such a build and were in step: updated, in any order, they have the same numbers and no new question", () => {
  for (const [i, c] of old.cases.entries()) if (c.synced) for (const first of [0, 1]) {
    const [a, b] = c.dev.map((d, k): Dev => ({ id: "ab"[k]!, s: crdt.load(d.store) })) as [Dev, Dev], had = c.dev[0]!.asks.length;
    if (first) meet(a, b); else meet(b, a);
    for (const d of [a, b]) expect([i, says((crdt.snapshot(d.s) as S).data.x), crdt.open(d.s).length]).toEqual([i, c.dev[0]!.says, had]);
  }
});

it("one device is updated and hears a store of a test build, twice: the numbers are right and are not added up again", () => {
  for (const [i, c] of old.cases.entries()) if (c.synced) {
    as("a"); const s = crdt.load(c.dev[0]!.store), raw = { v: 4, crdt: J(c.dev[1]!.store) };
    crdt.take(s, raw); crdt.take(s, J(raw));
    expect([i, says((crdt.snapshot(s) as S).data.x)]).toEqual([i, c.dev[0]!.says]);
  }
});

it("a watch's data and letters of a test build: the numbers it showed", () => {
  const { base, data, phone, typed, joined } = old.watch as Record<string, S>;
  expect([strip(data).total, (strip(data).cups as S[])[0]!.n, strip(typed).total, strip(joined).total]).toEqual([4, 3, 20, 9]);
  for (const x of [data, phone, typed, joined]) clean(strip(x));
  const m = mergeData(base, phone, data, "mine"); clean(m); expect([m.data.total, m.clashes]).toEqual([8, [{ path: ["total"], mine: 8, theirs: 4 }]]);
});
