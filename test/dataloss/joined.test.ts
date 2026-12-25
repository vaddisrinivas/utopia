// Two devices change one workspace, and data with names the row form has other uses for (ADR 0146).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { canon } from "@utopia/util/json";

type Crdt = typeof crdt;
type Lib = Record<string, any>;
const T0 = 1_700_000_000_000;
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

/** Devices over one relay slot; `set` edits, `sync` is a whole round. */
function world(base: Lib, ...codes: Crdt[]) {
  let relay: crdt.Content | undefined, now = T0;
  return codes.map((code, i) => {
    const d = { lib: base, base, at: T0, state: undefined as crdt.Content | undefined, open: [] as crdt.Conflict[],
      set(f: (l: Lib) => void) { vi.setSystemTime(now += 1000); d.lib = structuredClone(d.lib); f(d.lib); d.at = now; },
      sync() {
        vi.setSystemTime(now += 1);
        code.identify(`d${i}`, `d${i}`);
        const s = d.state ? code.load(d.state) : code.seed(d.base);
        code.edit(s, d.base, d.lib, () => d.at);
        if (relay) code.take(s, { crdt: relay }, now);
        relay = structuredClone(code.wire(s, now).crdt);
        d.state = structuredClone(s.getMergeableContent());
        d.open = code.open(s);
        return (d.lib = d.base = code.snapshot(s) as Lib);
      } };
    return d;
  });
}
const WS = { workspaces: { w1: { id: "w1", owner: "me", name: "Home", apps: ["a", "b"], groups: { g: ["x.*"] }, people: {}, devices: {} } } };
const ws = (l: Lib) => l.workspaces.w1;
const settle = (d: ReturnType<typeof world>) => { for (let i = 0; i < 3; i++) d.forEach((x) => x.sync()); };

describe("one workspace changed on two devices", () => {
  it("one device renames it, the other adds an app, takes one out and adds a person: all of it stands on both", () => {
    const d = world(WS, crdt, crdt);
    settle(d);
    d[1].set((l) => { ws(l).apps = ["b", "c"]; ws(l).people = { ann: ["g"] }; });
    d[0].set((l) => { ws(l).name = "Family"; });
    settle(d);
    for (const x of d) expect(ws(x.lib)).toMatchObject({ name: "Family", apps: ["b", "c"], people: { ann: ["g"] } });
    expect(d[1].open).toEqual([]);
  });
  it("both rename it: the later name stands with everything else, the earlier one is an open conflict, and choosing it keeps the rest", () => {
    const d = world(WS, crdt, crdt);
    settle(d);
    d[0].set((l) => { ws(l).name = "Early"; ws(l).apps = ["a", "b", "z"]; });
    d[1].set((l) => { ws(l).name = "Late"; });
    settle(d);
    for (const x of d) { expect(ws(x.lib)).toMatchObject({ name: "Late", apps: ["a", "b", "z"] }); expect(x.open).toHaveLength(1); }
    expect(d[0].open[0]).toMatchObject({ app: "utopia", path: "utopia/workspaces/Late", other: { name: "Early", apps: ["a", "b", "z"] }, keep: { name: "Late" } });
    const s = crdt.load(d[0].state);
    crdt.resolve(s, d[0].open[0]!.id!, "other");
    expect(ws(crdt.snapshot(s) as Lib)).toMatchObject({ name: "Early", apps: ["a", "b", "z"] });
  });
  it("a denied permission on one device and a new one on the other: the deny stays", () => {
    const d = world(WS, crdt, crdt);
    settle(d);
    d[0].set((l) => { ws(l).groups.g = ["x.*", "!x.pay"]; });
    d[1].set((l) => { ws(l).groups.g = ["x.*", "y.*"]; });
    settle(d);
    for (const x of d) expect([...ws(x.lib).groups.g].sort()).toEqual(["!x.pay", "x.*", "y.*"]);
  });
  it("300 random histories over three devices end the same everywhere", () => {
    for (let seed = 1; seed <= 300; seed++) {
      let n = seed;
      const r = (k: number) => ((n = (n * 1103515245 + 12345) & 0x7fffffff) >> 8) % k, d = world(WS, crdt, crdt, crdt);
      settle(d);
      for (let i = 0; i < 12; i++) {
        const x = d[r(3)]!, what = r(4);
        if (!what) x.sync();
        else x.set((l) => { if (what === 1) ws(l).name = `n${i}`; else if (what === 2) ws(l).apps = [...ws(l).apps, `app${i}`]; else ws(l).people = { ...ws(l).people, [`p${i}`]: ["g"] }; });
      }
      settle(d);
      expect(d[1]!.lib, `seed ${seed}`).toEqual(d[0]!.lib);
      expect(d[2]!.lib, `seed ${seed}`).toEqual(d[0]!.lib);
    }
  });
});

describe("names the row form has other uses for", () => {
  const odd = () => JSON.parse('{"n":{"a":{"b":{"":true,"x":1}},"c":{"__proto__":{"q":1},"y":2},"d":{"\\u0000o":[],"z":3},"rows":[{"id":"1","$raw":{"":"v","t":"k"}},{"id":"2","t":"plain"}],"list":[{"id":"1","":"v"},{"id":"2"}]}}');
  it("come back as they were", () => {
    const d = world({ data: {} }, crdt, crdt);
    settle(d);
    d[0].set((l) => { l.data = odd(); });
    settle(d);
    for (const x of d) expect(canon(x.lib.data)).toBe(canon(odd()));
  });
  it("other rows of the same list still merge one by one", () => {
    const d = world({ data: odd() }, crdt, crdt);
    settle(d);
    d[0].set((l) => { l.data.n.rows[0].t = "one"; });
    d[1].set((l) => { l.data.n.rows[1].t = "two"; });
    settle(d);
    for (const x of d) expect(x.lib.data.n.rows).toEqual([{ id: "1", $raw: { "": "v", t: "k" }, t: "one" }, { id: "2", t: "two" }]);
  });
});
