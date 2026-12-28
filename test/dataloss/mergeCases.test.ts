// The smallest inputs of what the random histories (mergeModel.test.ts) found: each lost, hid or invented something without a conflict to show for it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

type S = Record<string, any>;
const T0 = 1_700_000_000_000, H = 36e5, J = <T,>(x: T): T => JSON.parse(JSON.stringify(x)); // as it is stored and sent
const lib = (n: S, ws?: S): S => ({ data: { n }, ...(ws && { workspaces: { w: { id: "w", owner: "me", people: { me: ["g"] }, ...ws } } }) });
const BASE = lib({ title: "T", map: { x: 1 }, items: [{ id: "a", t: "A" }, { id: "b", t: "B" }] }, { name: "W" });
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

/** A device as device.ts keeps one: the library, what was last synced, the store. `off`: its clock. */
class Dev {
  lib = BASE; base = BASE; state?: unknown; kept: crdt.Kept = { made: new Set(), ws: {} }; unsent: crdt.Unsent[] = [];
  constructor(readonly n: number, readonly off = 0) {}
  wear() { vi.setSystemTime(clock + this.off); crdt.identify(`device${this.n}`, `D${this.n}`, this.kept); }
  /** `send`: a round is about to carry it, so it is stored first (device.ts). */
  open(send = false) { this.wear(); const s = this.state ? crdt.load(J(this.state) as never, undefined, this.unsent) : crdt.seed(this.base), e = crdt.edit(s, this.base, this.lib); e.times.forEach((t) => this.kept.made.add(t)); if (send) { this.unsent = J(e.unsent); this.state = J(s.getMergeableContent()); } return s; }
  keep(s: ReturnType<typeof crdt.load>, shown = true) { const m = crdt.load(this.state && (J(this.state) as never), undefined, this.unsent); crdt.take(m, J(crdt.own(s)), undefined, { own: true }); this.state = J(m.getMergeableContent()); if (shown) { this.unsent = []; this.lib = this.base = crdt.snapshot(m) as S; } }
  round(shown = true) { const s = this.open(true); if (relay) crdt.take(s, J(relay)); relay = J(crdt.wire(s)); this.keep(s, shown); clock += 1000; }
  /** `this` answers, `o` called. */
  near(o: Dev) { const w = J(crdt.wire(this.open(true))), s = o.open(true); crdt.take(s, w); const back = J(crdt.wire(s)); o.keep(s); const mine = this.open(); crdt.take(mine, back); this.keep(mine); clock += 1000; }
  /** The new entries' texts in each version that waits for the unlock. */
  waits() { this.wear(); return crdt.waiting(crdt.load(J(this.state) as never), "n").map((c) => ((c.other as S).rows as [string, S][]).flatMap(([, x]) => (x.t ? [JSON.parse(x.t)] : []))); }
  clashes() { this.wear(); return crdt.open(crdt.load(J(this.state) as never)).map((c) => [c.path, c.other, c.keep]); }
}
let clock = T0, relay: unknown;
beforeEach(() => { clock = T0 + H; relay = undefined; });
const rest = (...d: Dev[]) => { for (let i = 0; i < 3; i++) d.forEach((x) => x.round()); d.forEach((x) => expect(x.lib).toEqual(d[0]!.lib)); };

describe("an edit made over a value this device never showed", () => {
  it("is a conflict with it, when the app closed before a merge was shown", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib({ ...BASE.data.n, title: "one" }); a.round();
    b.round(false);
    b.lib = lib({ ...BASE.data.n, title: "two" });
    rest(b, a);
    expect(a.clashes()).toEqual([["n/title", "one", "two"]]);
  });
  it("is joined with it, in a workspace; the same field is a conflict", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib(BASE.data.n, { name: "one" }); a.round();
    b.round(false);
    b.lib = lib(BASE.data.n, { name: "W", people: { me: ["g"], kid: ["g"] } });
    rest(b, a);
    expect(a.lib.workspaces.w).toMatchObject({ name: "one", people: { kid: ["g"] } });
    b.round(false); a.lib = lib(BASE.data.n, { name: "three", people: { me: ["g"], kid: ["g"] } }); a.round(); b.round(false); b.lib = lib(BASE.data.n, { name: "four", people: { me: ["g"], kid: ["g"] } });
    rest(b, a);
    expect(a.clashes().map(([, x, y]) => [(x as S).name, (y as S).name])).toEqual([["three", "four"]]);
  });
});

it.each(["constructor", "toString", "__proto__"])("a field called %s syncs, and is asked about when two devices set it", (name) => {
  const [a, b] = [new Dev(0), new Dev(1)], set = (d: Dev, v: string) => { d.lib = lib({ ...BASE.data.n, map: Object.fromEntries([["x", 1], [name, v]]) }); };
  a.round(); b.round(); set(a, "one"); rest(a, b); expect(Object.entries(b.lib.data.n.map)).toContainEqual([name, "one"]); expect(a.clashes()).toEqual([]);
  set(a, "two"); set(b, "three"); rest(a, b); const asked = a.clashes(); expect(asked).toHaveLength(1); expect(JSON.stringify(asked)).toMatch(/two.*three/);
});

it("an edit already on the relay is a conflict with one made nearby without it, whichever device calls", () => {
  for (const turn of [0, 1]) {
    clock = T0 + H; relay = undefined;
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib({ ...BASE.data.n, title: "one" }, { name: "one" }); a.round();
    b.lib = lib({ ...BASE.data.n, title: "two" }, { name: "two" });
    if (turn) a.near(b); else b.near(a);
    rest(a, b);
    expect(a.clashes().map(([p, x, y]) => [p, (x as S).name ?? x, (y as S).name ?? y]).sort()).toEqual([["n/title", "one", "two"], ["utopia/workspaces/two", "one", "two"]]);
  }
});
it("an edit made by someone who saw the other one is no conflict", () => {
  const [a, b, c] = [new Dev(0), new Dev(1), new Dev(2)];
  a.lib = lib({ ...BASE.data.n, title: "one" }, { name: "one" }); a.round(); b.near(a);
  b.lib = lib({ ...BASE.data.n, title: "two" }, { name: "two" }); c.near(b); a.round(); c.round();
  rest(a, b, c);
  expect([a.lib.data.n.title, a.clashes()]).toEqual(["two", []]);
});

describe("while a value from a clock two days ahead is held back", () => {
  it("what is here stays, and what is typed here isn't dropped", () => {
    const [a, b] = [new Dev(0, 48 * H), new Dev(1)];
    a.lib = lib({ ...BASE.data.n, title: "ahead" }, { name: "ahead" }); a.round();
    b.round();
    expect([b.lib.data.n.title, b.lib.workspaces?.w.name]).toEqual(["T", "W"]);
    b.lib = lib({ ...BASE.data.n, title: "here" }, { name: "W", people: { me: ["g"], kid: ["g"] } }); b.round();
    expect(b.lib.data.n.title).toBe("here");
    expect(b.clashes()).toEqual([["n/title", "here", "ahead"]]);
    clock += 60 * H;
    rest(b, a);
    expect(a.lib.workspaces.w).toMatchObject({ name: "ahead", people: { kid: ["g"] } });
    expect(a.clashes()).toEqual([["n/title", "here", "ahead"]]);
  });
  it("a list's order doesn't turn into a value of its own", () => {
    const [a, b] = [new Dev(0, 48 * H), new Dev(1)];
    a.lib = lib({ ...BASE.data.n, items: [BASE.data.n.items[1]] }); a.round(); b.round();
    b.lib = { data: { n: {} } }; b.round(); b.round();
    expect(b.lib.data?.n?.items ?? []).toEqual([]);
    expect(JSON.stringify(relay)).not.toContain('"":["[');
  });
});

it("a text on one device and an object on another at one place: the later stands, the other is a conflict, and either can be chosen", () => {
  for (const later of [0, 1]) for (const pick of ["keep", "other"] as const) {
    clock = T0 + H; relay = undefined;
    const d = [new Dev(0), new Dev(1)], v = ["text", { y: 2, z: { q: 3 } }];
    for (const i of later ? [0, 1] : [1, 0]) { d[i]!.lib = lib({ ...BASE.data.n, spot: v[i] }); d[i]!.open(); clock += 1000; const s = d[i]!.open(); d[i]!.keep(s); }
    rest(d[0]!, d[1]!);
    expect(d[0]!.lib.data.n.spot).toEqual(v[later]);
    expect(d[0]!.clashes()).toEqual([["n/spot", v[1 - later], v[later]]]);
    const s = d[0]!.open(); crdt.resolve(s, crdt.open(s)[0]!.id!, pick); d[0]!.keep(s);
    rest(d[0]!, d[1]!);
    const undo = d[0]!.open(); crdt.unresolve(undo, crdt.conflicts(undo).find((c) => c.done)!.id!); expect((crdt.snapshot(undo) as S).data.n.spot).toEqual(v[later]);
    const want = pick === "keep" ? v[later] : v[1 - later];
    expect([d[1]!.lib.data.n.spot, d[1]!.clashes()]).toEqual([want, []]);
    if (typeof want === "object") { d[1]!.lib = lib({ ...d[1]!.lib.data.n, spot: { ...(want as object), y: 9 } }); rest(d[1]!, d[0]!); expect([d[0]!.lib.data.n.spot, d[0]!.clashes()]).toEqual([{ y: 9, z: { q: 3 } }, []]); }
  }
});

it("someone taken out of a workspace after a round whose answer was lost stays out", () => {
  const [a, b] = [new Dev(0), new Dev(1)], w = (people: S) => lib(BASE.data.n, { name: "W", people });
  a.lib = w({ me: ["g"], guest: ["g"] }); relay = J(crdt.wire(a.open(true))); clock += 1000; // sent, but the app never heard
  a.lib = w({ me: ["g"], helper: ["g"] });
  rest(a, b);
  expect(Object.keys(b.lib.workspaces.w.people)).toEqual(["me", "helper"]);
  expect(b.clashes()).toEqual([]);
});
it("two phones with one id (one restored from the other's backup) are two devices: nothing goes without a conflict", () => {
  const [a, b, c] = [new Dev(0), new Dev(0), new Dev(1)];
  a.lib = lib({ ...BASE.data.n, title: "one" }, { name: "one" }); a.round();
  b.lib = lib({ ...BASE.data.n, title: "two" }, { name: "two" });
  rest(c, b, a);
  expect(a.clashes().map(([p, x, y]) => [p, (x as S).name ?? x, (y as S).name ?? y]).sort()).toEqual([["n/title", "one", "two"], ["utopia/workspaces/two", "one", "two"]]);
});

it("an object's own field under the name a list's order has, as 2.8.7 stored it, doesn't stop the rounds", () => {
  const s = crdt.load({ ...J(new Dev(0).open().getMergeableContent()) } as never), d = new Dev(1);
  s.setCell("j", '["data","n","odd"]', "\0o", '"x"');
  d.state = J(s.getMergeableContent()); d.lib = d.base = crdt.snapshot(s) as S;
  d.round(); expect(d.lib.data.n.odd).toEqual({ "\0o": "x" });
});
it("one device's two edits, met late by one whose clock is three days behind, are no conflict", () => {
  const [a, b] = [new Dev(0), new Dev(1, -72 * H)];
  a.lib = lib({ ...BASE.data.n, title: "one" }); a.round(); b.round();
  a.lib = lib({ ...BASE.data.n, title: "two" }); a.round(); b.round();
  clock += 100 * H; rest(b, a);
  expect([b.lib.data.n.title, a.clashes(), b.clashes()]).toEqual(["two", [], []]);
});

describe("an edit whose round got no answer is the same edit at the next round", () => {
  it("a join another device made of it meanwhile stays", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib(BASE.data.n, { name: "one" }); relay = J(crdt.wire(a.open(true))); clock += 1000;
    b.lib = lib(BASE.data.n, { name: "W", people: { me: ["g"], kid: ["g"] } }); b.round(); clock += H;
    rest(a, b);
    expect(a.lib.workspaces.w).toMatchObject({ name: "one", people: { kid: ["g"] } });
    expect(a.clashes()).toEqual([]);
  });
  it("taken back since, it is taken back everywhere", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib({ ...BASE.data.n, title: "one", extra: 1 }, { name: "one" }); relay = J(crdt.wire(a.open(true))); clock += 1000;
    b.round(); a.lib = BASE;
    rest(a, b);
    expect([b.lib, b.clashes()]).toEqual([BASE, []]);
  });
  it("another edit made elsewhere meanwhile is a conflict with it", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.round(); b.round();
    a.lib = lib({ ...BASE.data.n, title: "one" }); a.open(true); clock += 1000; // stored; nothing went out
    b.lib = lib({ ...BASE.data.n, title: "two" }); b.round();
    rest(a, b);
    expect(a.clashes()).toEqual([["n/title", "one", "two"]]);
  });
  it("a cut between noting it and storing it changes nothing", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.round(); const before = a.state;
    a.lib = lib({ ...BASE.data.n, title: "one" }); a.open(true); a.state = before; // the note is there, the store isn't
    b.lib = lib({ ...BASE.data.n, title: "two" }); clock += 1000; b.round();
    rest(a, b);
    expect(a.clashes().map(([p, x, y]) => [p, [x, y].sort()])).toEqual([["n/title", ["one", "two"]]]);
  });
});

describe("what a device says others have seen of it", () => {
  it("is not an edit made in the same millisecond as the last one sent", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib({ ...BASE.data.n, extra: 1 }); a.round(); clock -= 1000;
    a.lib = lib({ ...a.lib.data.n, title: "one" }); a.open(true); clock += H; // nothing went out
    b.lib = lib({ ...BASE.data.n, title: "two" }); b.round();
    rest(a, b);
    expect(a.clashes()).toEqual([["n/title", "one", "two"]]);
  });
  it("a workspace edited here twice while another's waits: all three are joined when it is let in", () => {
    const [a, b] = [new Dev(0), new Dev(1, 4 * H)];
    b.lib = lib(BASE.data.n, { name: "W", people: { me: ["g"], far: ["g"] } }); b.round();
    a.lib = lib(BASE.data.n, { name: "W", people: { me: ["g"], kid: ["g"] } }); a.round(); clock += 6 * H;
    a.lib = J(a.lib); a.lib.workspaces.w.name = "one";
    rest(a, b);
    expect(a.lib.workspaces.w).toMatchObject({ name: "one", people: { kid: ["g"], far: ["g"] } });
  });
  it("is not an edit it held back for a later one from a fast clock", () => {
    const [a, b] = [new Dev(0), new Dev(1, 4 * H)];
    b.lib = lib(BASE.data.n, { name: "W", people: { me: ["g"], kid: ["g"] } }); b.round();
    a.lib = lib(BASE.data.n, { name: "one" }); const s = a.open(true); crdt.take(s, J(relay)); relay = J(crdt.wire(s)); clock += 6 * H; // no answer
    rest(a, b);
    expect(a.lib.workspaces.w).toMatchObject({ name: "one", people: { kid: ["g"] } });
  });
});

it("the time a device's row carries is that of an edit it sends or sent, so it tells nobody more than the edits do", () => {
  const [a, b] = [new Dev(0), new Dev(1)], seen = new Set<string>(), t = () => Object.fromEntries(Object.entries((relay as S).crdt[0][0].d[0]).map(([k, r]: any) => [k, r[0].t[0]]));
  const look = (d: Dev) => { d.round(); for (const x of JSON.stringify((relay as S).crdt[0][0].j).match(/"[\w-]{16}"/g) ?? []) seen.add(x.slice(1, -1)); for (const x of Object.values(t())) if (x) expect(seen).toContain(x); };
  for (let i = 0; i < 6; i++) { const d = i % 2 ? a : b; d.lib = lib({ ...d.lib.data.n, title: `t${i}`, ...(i % 3 ? {} : { extra: i }) }, { name: `w${i}` }); look(a); look(b); }
  expect(Object.keys(t())).toHaveLength(2);
});

describe("a workspace joined in the store, the app closed before it was shown", () => {
  const people = (...k: string[]) => ({ me: ["g"], ...Object.fromEntries(k.map((x) => [x, ["g"]])) });
  it("and the other device's next edit comes in: nobody is dropped without a word", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib(BASE.data.n, { name: "W", people: people("one") }); a.round();
    b.lib = lib(BASE.data.n, { name: "W", people: people("two") }); clock += 1000; b.round(false); clock += 1000;
    a.lib = lib(BASE.data.n, { name: "three", people: people("one") });
    a.near(b);
    rest(a, b);
    expect([Object.keys(a.lib.workspaces.w.people), JSON.stringify(a.clashes())].join()).toContain("two");
  });
  it("nor when the device that called never got the answer with the join, and edits on", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib(BASE.data.n, { name: "one" });
    b.lib = lib(BASE.data.n, { name: "W", people: people("two") });
    const w = J(crdt.wire(a.open(true))), s = b.open(true); crdt.take(s, w); b.keep(s); clock += 1000; // the answer is lost
    b.lib = J(b.lib); b.lib.data.n.title = "later"; b.open(true); // so b's own newest edit is after the join
    a.lib = lib(BASE.data.n, { name: "one", people: people("three") }); clock += 1000; a.round();
    rest(b, a);
    expect([Object.keys(a.lib.workspaces.w.people), JSON.stringify(a.clashes())].join()).toContain("two");
  });
  it("one's own later edit is no conflict", () => {
    const [a, b] = [new Dev(0), new Dev(1)];
    a.lib = lib(BASE.data.n, { name: "one" }); a.round(false); clock += 1000;
    const two = a.lib = lib(BASE.data.n, { name: "two" }), s = a.open(true); clock += 1000;
    crdt.edit(s, two, a.lib = lib(BASE.data.n, { name: "three" })); // typed while the round is out
    expect(crdt.open(s)).toEqual([]);
    a.keep(s); rest(a, b);
    expect([a.lib.workspaces.w.name, a.clashes()]).toEqual(["three", []]);
  });
});
it("an older copy of a cell doesn't take the place of the later one that waits for a clock", () => {
  const [a, b] = [new Dev(0), new Dev(1, -3 * 24 * H)];
  a.lib = lib({ ...BASE.data.n, title: "one" }); a.round(); clock += 1000;
  a.lib = lib({ ...BASE.data.n, title: "two" }); b.near(a); b.round();
  const c = new Dev(2); c.round();
  expect(c.lib.data.n.title).toBe("two");
  clock += 4 * 24 * H;
  rest(a, b);
  expect([a.lib.data.n.title, a.clashes()]).toEqual(["two", []]);
});
it("a device that has only seeded values has said nothing of its own", () => {
  const [a, b] = [new Dev(0), new Dev(1)];
  relay = J(crdt.wire(a.open())); clock += H; // nothing stored
  a.lib = lib({ ...BASE.data.n, title: "one" }); a.open(true); a.unsent = []; clock += H; // carried elsewhere
  b.lib = lib({ ...BASE.data.n, title: "two" }); b.round();
  rest(a, b);
  expect(a.clashes()).toEqual([["n/title", "one", "two"]]);
});
it.each([0, 1])("a text from the last sync and another one from before a device's first sync: asked about, neither just wins; a third device gets both (%s first)", (first) => {
  const [a, b, c] = [new Dev(0), new Dev(1), new Dev(2)];
  a.lib = a.base = lib({ ...BASE.data.n, title: "newer" }); b.base = c.base = c.lib = {} as S; b.lib = lib({ ...BASE.data.n, title: "older" });
  for (const d of first ? [b, a] : [a, b]) d.round();
  rest(a, b, c);
  for (const d of [a, b, c]) { expect(d.clashes().map(([p, x, y]) => [p, ...[x, y].map(String).sort()])).toEqual([["n/title", "newer", "older"]]); expect(["newer", "older"]).toContain(d.lib.data.n.title); }
});
it("a row typed in the clear while a lock came in still rides along after the next start", () => {
  const [a, b] = [new Dev(0), new Dev(1)], seal = { $sealed: "x", $k: "k" };
  b.lib = lib(seal); b.round(false); clock += 1000;
  const s = a.open(true); crdt.take(s, J(relay)); clock += 1000;
  const typed = crdt.edit(s, BASE, lib({ ...BASE.data.n, items: [...BASE.data.n.items, { id: "c", t: "C" }] })); // typed while the round is out: still to be sent
  a.keep(s); a.unsent = J(typed.unsent); rest(a, b);
  for (const d of [a, b]) expect([d.lib.data.n, d.waits()]).toEqual([seal, [["C"]]]); // set aside for the unlock (424), no longer beside the sealed data
  clock += 1000;
  b.lib = lib({ $sealed: "y", $k: "k" }); // opened: sealed in
  rest(a, b);
  expect([a.lib.data.n, a.waits()]).toEqual([{ $sealed: "y", $k: "k" }, [["C"]]]); // still there: only the app, once open, puts them together (lock-table.test.ts)
});
it("an edit is asked about when somebody changed the line and put its first text back after it, with a sync before and in between", () => {
  const [a, b] = [new Dev(0), new Dev(1)], title = (x: string) => lib({ ...BASE.data.n, title: x });
  a.lib = title("first"); rest(a, b); // the line has a time of its own on both devices
  a.lib = title("mine"); a.open(true); clock += 1000; // typed offline, over "first"
  b.lib = title("theirs"); b.round(); b.lib = title("first"); b.round();
  rest(a, b);
  expect(a.lib.data.n.title).toBe("first"); // the later one stands
  for (const d of [a, b]) expect(d.clashes()).toEqual([["n/title", "mine", "first"]]);
});
it("before a device's first sync, its edit stands over the first text put back meanwhile", () => {
  const [a, b] = [new Dev(0, -4 * 60_000), new Dev(1)]; // this one's clock is behind, so its edit is the older; by more than five minutes, the other text would wait for the clock
  a.lib = lib({ ...BASE.data.n, title: "mine" }, { name: "W" });
  b.lib = lib({ ...BASE.data.n, title: "theirs" }, { name: "W" }); b.round(); b.lib = BASE; b.round();
  rest(a, b); expect(JSON.stringify([a.lib, a.clashes()])).toContain("mine"); expect(JSON.stringify([b.lib, b.clashes()])).toContain("mine");
});
it("before a device's first sync with its clock 10 minutes behind, the other text waits for the clock; then both agree and ask the same", () => {
  const [a, b] = [new Dev(0, -10 * 60_000), new Dev(1)];
  a.lib = lib({ ...BASE.data.n, title: "mine" }, { name: "W" });
  b.lib = lib({ ...BASE.data.n, title: "theirs" }, { name: "W" }); b.round(); b.lib = BASE; b.round();
  for (const d of [a, b, a, b]) d.round();
  for (const d of [a, b]) expect(JSON.stringify([d.lib, d.clashes()])).toContain("mine"); // meanwhile already
  clock += 11 * 60_000; rest(a, b);
  expect([a.lib, a.clashes()]).toEqual([b.lib, b.clashes()]);
  expect(JSON.stringify([a.lib, a.clashes()])).toContain("mine");
});
it("settling a conflict over a value it didn't show is a conflict with that value", () => {
  const [a, b] = [new Dev(0), new Dev(1)];
  a.lib = lib({ ...BASE.data.n, title: "one" }); a.round(); clock += 1000;
  b.lib = lib({ ...BASE.data.n, title: "two" }); b.round(); a.round(); clock += 1000;
  b.lib = lib({ ...BASE.data.n, title: "three" }); b.round(); clock += 1000;
  const s = a.open(); crdt.take(s, J(relay)); // in the store, not shown yet
  const c = crdt.open(s)[0]!;
  crdt.resolve(s, c.id!, c.other === "one" ? "other" : "keep");
  expect(crdt.open(s).map((x) => [x.other, x.keep])).toEqual([["three", "one"]]);
});
it("an edit stored for a round that never finished is not left in the clear beside the lock", () => {
  const [a, b] = [new Dev(0), new Dev(1)], seal = { $sealed: "x", $k: "k" };
  a.lib = lib({ ...BASE.data.n, items: [...BASE.data.n.items, { id: "c", t: "C" }] }); a.round(false); clock += 1000;
  a.lib = lib(seal); // the row is in it
  rest(a, b);
  expect([b.lib.data.n, b.clashes()]).toEqual([seal, []]);
});
it("a merge with rows beside a lock, shown by another tab while a round is out, is no edit of this one", () => {
  const [a, b] = [new Dev(0), new Dev(1)], seal = { $sealed: "x", $k: "k" }, more = lib({ ...BASE.data.n, items: [...BASE.data.n.items, { id: "c", t: "C" }] });
  a.lib = more; a.round(false); // sent, not shown yet
  b.lib = lib(seal); b.round();
  const s = a.open(true); crdt.take(s, J(relay));
  const shown = crdt.snapshot(s), e = crdt.edit(s, more, shown); // the other tab showed it
  expect(shown).toMatchObject({ data: { n: seal } });
  expect(e.times).toEqual([]);
  a.keep(s); rest(a, b);
  for (const d of [a, b]) expect([d.lib.data.n, d.waits()]).toEqual([seal, [["C"]]]); // set aside for the unlock (424)
});
it("a person added to a workspace after a join stays, though the relay still has the join as it was", () => {
  const [a, b] = [new Dev(0), new Dev(1)], w = (name: string, ...who: string[]) => lib(BASE.data.n, { name, people: Object.fromEntries(["me", ...who].map((p) => [p, ["g"]])) });
  b.lib = w("one"); b.round(); clock += 1000;
  a.lib = w("W", "kim"); a.round(); clock += 1000; // joined: the relay has it
  a.lib = { ...a.lib, workspaces: w("one", "kim", "lee").workspaces }; a.near(b); clock += 1000; // goes to b directly
  a.lib = { ...a.lib, workspaces: w("two", "kim", "lee").workspaces };
  rest(a, b);
  expect([Object.keys(b.lib.workspaces.w.people).sort(), b.lib.workspaces.w.name]).toEqual([["kim", "lee", "me"], "two"]);
});
it("a first row added to an empty list on both devices: both rows, and nothing to settle; a value one of them put there instead still is", () => {
  const start = lib({ db: { name: "D", rows: [] } }), both = (x: unknown, y: unknown) => {
    clock = T0 + H; relay = undefined;
    const [a, b] = [new Dev(0), new Dev(1)];
    for (const d of [a, b]) d.lib = d.base = start;
    a.lib = lib({ db: { name: "D", rows: x } }); b.lib = lib({ db: { name: "D", rows: y } });
    rest(a, b);
    return [a.lib.data.n.db.rows, a.clashes()];
  };
  expect(both([{ id: "a" }], [{ id: "b" }])).toEqual([[{ id: "a" }, { id: "b" }], []]);
  expect(JSON.stringify(both([{ id: "a" }], "text"))).toMatch(/(?=.*"a")(?=.*text)/);
});
