// A device whose clock is set back, or was ahead and is right again: its next edits get earlier times than its last ones. Whoever has the last ones has not seen the next ones for that.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

type S = Record<string, any>;
const T0 = 1_700_000_000_000, H = 36e5, DAY = 24 * H, J = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const lib = (n: S): S => ({ data: { n } }), START = { title: "T", note: "N" };
let clock = T0, relay: unknown;
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: T0 }); clock = T0; relay = undefined; });
afterEach(() => void vi.useRealTimers());

/** A device as device.ts keeps one. `off`: how wrong its clock is. */
class Dev {
  off = 0; lib = lib(START); base = this.lib; state: unknown = J(crdt.seed(this.base).getMergeableContent()); kept: crdt.Kept = { made: new Set(), ws: {} }; unsent: crdt.Unsent[] = [];
  constructor(readonly id: string) {}
  wear() { vi.setSystemTime(clock + this.off); crdt.identify(this.id, this.id, this.kept); }
  /** Typed, and stored for a round that never got an answer: all that is left after a restart. */
  type(n: S) { this.put(lib(n)); }
  put(l: S) { this.wear(); this.lib = l; const s = crdt.load(J(this.state) as never, undefined, this.unsent); this.unsent = J(crdt.edit(s, this.base, this.lib).unsent); this.state = J(s.getMergeableContent()); this.base = this.lib; clock += 1000; }
  restart() { this.kept = J({ made: [...this.kept.made], ws: this.kept.ws }) as never; this.kept.made = new Set(this.kept.made); this.state = J(this.state); this.unsent = J(this.unsent); }
  sync() {
    this.wear();
    const s = crdt.load(J(this.state) as never, undefined, this.unsent);
    if (relay) crdt.take(s, J(relay));
    relay = J(crdt.wire(s));
    crdt.compact(s);
    this.state = J(s.getMergeableContent()); this.unsent = []; this.lib = this.base = crdt.snapshot(s) as S; clock += 1000;
  }
  open() { this.wear(); return crdt.open(crdt.load(J(this.state) as never)).map((c) => [c.other, c.keep]); }
}
const pair = () => { const d = [new Dev("a"), new Dev("b")] as const; for (const x of d) x.sync(); return d; };
const met = (...d: Dev[]) => { for (let i = 0; i < 3; i++) for (const x of d) x.sync(); };
const shut = (v: string) => ({ $sealed: v, $k: "k" });

for (const [name, back] of [["1 minute", H / 60], ["2 hours", 2 * H], ["a day", DAY], ["a year", 365 * DAY]] as const)
  for (const [kind, one, two, three, four] of [["a field", { title: "one", note: "N" }, { title: "one", note: "more" }, { title: "mine", note: "more" }, { title: "theirs", note: "more" }], ["a locked app", shut("one"), shut("two"), shut("mine"), shut("theirs")]] as [string, S, S, S, S][])
    it(`clock set back ${name}, ${kind}: an edit the other device never saw is a conflict with its own, also after a restart`, () => {
      for (const first of [0, 1]) for (const restart of [false, true]) {
        clock = T0; relay = undefined;
        const [a, b] = pair();
        a.type(one); a.type(two); met(a, b);
        clock += H; a.off = -back;
        a.type(three); if (restart) a.restart();
        b.type(four); a.off = 0;
        met(...(first ? [b, a] : [a, b]));
        expect(a.lib).toEqual(b.lib);
        for (const d of [a, b]) expect(JSON.stringify([d.open(), d.lib])).toMatch(/(?=.*mine)(?=.*theirs)/);
        expect(a.open()).toHaveLength(1);
      }
    });

it("a clock two hours ahead and put right: an edit made since is no less unseen once the earlier one has arrived", () => {
  const [a, b] = pair();
  a.off = 2 * H; a.type({ title: "T", note: "ahead" }); a.sync();
  a.off = 0; a.type({ title: "mine", note: "ahead" }); // not sent yet
  clock += 3 * H; b.sync();
  expect(b.lib.data.n.note).toBe("ahead");
  b.type({ title: "theirs", note: "ahead" });
  met(b, a);
  expect(a.open()).toEqual([["mine", "theirs"]]);
});

it("synced with the clock still a day behind, so that the other's later edit waits: what goes out in its place says nothing of one's own", () => {
  for (const order of [[0, 1], [1, 0]]) {
    clock = T0; relay = undefined;
    const d = pair(), [a, b] = d, ws = (x: S): S => ({ data: { n: START }, workspaces: { w: { id: "w", name: "W", people: { me: ["g"] }, ...x } } });
    a.type({ title: "T", note: "last" }); a.put(ws({})); met(a, b);
    a.off = -DAY; a.put(ws({ people: { me: ["g"], kid: ["g"] } }));
    b.put(ws({ name: "New" })); b.sync(); a.sync(); b.sync(); // `a` holds b's back and passes it on
    clock += H; a.off = 0; met(...order.map((i) => d[i]!));
    for (const x of d) expect(x.lib.workspaces.w).toMatchObject({ name: "New", people: { me: ["g"], kid: ["g"] } });
  }
});

it("an edit someone replaced after seeing it is no conflict, whatever the clock said when it was made", () => {
  for (const off of [-2 * H, -365 * DAY]) {
    clock = T0; relay = undefined;
    const [a, b] = pair();
    a.type({ title: "T", note: "last" }); met(a, b);
    a.off = off; a.type({ title: "one", note: "last" }); a.type({ title: "two", note: "last" }); a.off = 0;
    met(a, b); b.type({ title: "seen", note: "last" }); met(b, a);
    expect([a.lib.data.n.title, a.open(), b.open()]).toEqual(["seen", [], []]);
  }
});

it("a clock a year ahead, put right, doesn't win from then on: its new edits arrive at once and a later one replaces them", () => {
  const [a, b] = pair();
  a.off = 365 * DAY; a.type({ title: "T", note: "far" }); a.sync();
  a.off = 0; for (let i = 0; i < 20; i++) { a.type({ title: `one${i}`, note: "far" }); a.sync(); }
  b.sync(); expect(b.lib.data.n.title).toBe("one19");
  b.type({ ...b.lib.data.n, title: "two" }); met(b, a);
  expect([a.lib.data.n.title, b.lib.data.n.title, a.open(), b.open()]).toEqual(["two", "two", [], []]);
  expect(JSON.stringify(relay).match(/"l\d+"/g)).toHaveLength(1); // one note for the whole run of edits, not one each
});

it("three devices, one with its clock a year or two hours ahead or back, then put right and restarted: whoever passes it on, both edits are kept", () => {
  for (const off of [365 * DAY, 2 * H, -2 * H, -365 * DAY]) for (const order of [[0, 1, 2], [1, 2, 0], [2, 1, 0], [1, 0, 2]]) {
    clock = T0; relay = undefined;
    const d = [new Dev("a"), new Dev("b"), new Dev("c")], [a, b, c] = d as [Dev, Dev, Dev]; met(...d);
    a.off = Math.max(off, 0); a.type({ title: "one", note: "N" }); a.type({ title: "one", note: "last" }); a.sync();
    a.off = Math.min(off, 0); clock += 60_000; b.sync(); c.sync();
    a.type({ ...a.lib.data.n, more: "mine" }); a.restart(); a.off = 0;
    c.type({ ...c.lib.data.n, more: "theirs" });
    clock += 3 * H; met(...order.map((i) => d[i]!));
    for (const x of d) expect([off, order, x.lib.data.n.more, x.open()]).toEqual([off, order, "theirs", [["mine", "theirs"]]]);
  }
});

it("a shared app, whose store starts from what was last shared: the same", () => {
  for (const back of [H / 60, 2 * H, DAY, 365 * DAY]) {
    const kept: Record<string, crdt.Kept> = { a: { made: new Set(), ws: {} }, b: { made: new Set(), ws: {} } }; let there: unknown;
    const share = (id: string, now: number, base: S, mine: S) => { vi.setSystemTime(now); crdt.identify(id, id, kept[id]); const s = crdt.seed(base); crdt.edit(s, base, mine); if (there) crdt.take(s, J(there)); there = J(crdt.wire(s)); return [crdt.snapshot(s), crdt.open(s).map((c) => [c.other, c.keep])]; };
    const one = lib({ title: "one", note: "N" }), two = lib({ title: "one", note: "two" });
    share("a", T0, lib(START), one); share("a", T0 + 1000, one, two); share("b", T0 + 2000, two, two);
    share("b", T0 + H, two, lib({ title: "theirs", note: "two" }));
    const [, open] = share("a", T0 + H + 1000 - back, two, lib({ title: "mine", note: "two" })) as [S, unknown[]];
    const later = share("b", T0 + 2 * H, lib({ title: "theirs", note: "two" }), lib({ title: "theirs", note: "two" }))[1] as unknown[];
    expect(JSON.stringify([open, later])).toMatch(/(?=.*mine)(?=.*theirs)/);
  }
});

it("what is held back is still noted after this device's own round is stored, though its clock is behind what it has seen", () => {
  const kept: crdt.Kept = { made: new Set(), ws: {} }, as = (id: string, now: number) => { vi.setSystemTime(now); crdt.identify(id, id, id === "a" ? kept : { made: new Set(), ws: {} }); };
  const one = lib({ title: "one", note: "N" });
  as("a", T0); const first = crdt.seed(lib(START)); crdt.edit(first, lib(START), one); const sent = J(crdt.wire(first));
  as("b", T0 + H); const b = crdt.load(); crdt.take(b, J(sent)); crdt.edit(b, one, lib({ title: "theirs", note: "N" })); const theirs = J(crdt.wire(b));
  as("a", T0 + H - 365 * DAY); const s = crdt.load(J(sent.crdt)); crdt.edit(s, one, lib({ title: "mine", note: "N" })); crdt.take(s, theirs);
  const notes = (x: typeof s) => Object.values(x.getTable("h")).flatMap((r) => Object.entries(r)).filter(([k]) => k.endsWith("\0title")), home = crdt.load(J(sent.crdt));
  crdt.take(home, J(crdt.own(s)), undefined, { own: true });
  expect([notes(s).length, notes(home)]).toEqual([1, notes(s)]);
});
