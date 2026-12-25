// A record deleted on one device and edited on another merges whole or goes whole, never as a shell of the edited fields.
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { diff } from "@utopia/runtime/session/deltas";
import { space, syncCrdt, type Io } from "@utopia/runtime/session/sync";
import { mergeSnapshots } from "../folderRound";

type S = Record<string, any>;
const DAY = 864e5, T0 = 1_800_000_000_000;
let now = T0;
const tick = () => (vi.setSystemTime((now += 1000)), now);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: (now = T0) }));
afterEach(() => void vi.useRealTimers());

const R1 = { id: "r1", name: "Pay rent", note: "IBAN 42", amount: 900, done: false }, R2 = { id: "r2", name: "Read", done: false };
const BASE: S = { data: { n: { title: "T", items: [R1, R2], projects: [{ id: "p", name: "House", tasks: [{ id: "t1", text: "paint", done: false }] }] } } };
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v));
type Dev = { lib: S; base: S; state?: crdt.Content; at: number };
type Relay = { c?: unknown };
const device = (): Dev => ({ lib: BASE, base: BASE, at: T0 });
function round(d: Dev, relay: Relay, when = tick()) {
  vi.setSystemTime(when);
  const s = d.state ? crdt.load(d.state) : crdt.seed(d.base);
  crdt.edit(s, d.base, d.lib, () => d.at);
  if (relay.c) crdt.take(s, json(relay.c));
  relay.c = json(crdt.wire(s));
  d.state = json(s.getMergeableContent());
  d.lib = d.base = crdt.snapshot(s) as S;
}
const change = (d: Dev, f: (n: S) => void) => { const lib = structuredClone(d.lib); f(lib.data.n); d.lib = lib; d.at = tick(); };
const drop = (d: Dev, id = "r1") => change(d, (n) => (n.items = n.items.filter((x: S) => x.id !== id)));
const set = (d: Dev, p: S, id = "r1") => change(d, (n) => Object.assign(n.items.find((x: S) => x.id === id), p));
const item = (d: Dev, id = "r1") => d.lib.data.n.items?.find?.((x: S) => x.id === id);
const store = (d: Dev) => crdt.load(d.state);
const open = (d: Dev) => crdt.open(store(d));
function settle(d: Dev, id: string, pick: "keep" | "other" | "merge" | "undo", merged?: unknown) {
  const s = store(d);
  tick();
  if (pick === "undo") crdt.unresolve(s, id);
  else crdt.resolve(s, id, pick, merged);
  d.state = json(s.getMergeableContent());
  d.lib = d.base = crdt.snapshot(s) as S;
}
/** Both have synced the base; then each edits apart. */
function pair(n = 2) {
  const relay: Relay = {}, devs = Array.from({ length: n }, device);
  for (const d of [...devs, ...devs]) round(d, relay);
  return { relay, devs };
}
const all = (relay: Relay, devs: Dev[]) => { for (const d of [...devs, ...devs]) round(d, relay); };
const same = (devs: Dev[]) => devs.forEach((d) => expect(d.lib).toEqual(devs[0].lib));

describe("deleted here, edited there", () => {
  for (const first of [0, 1]) it(`delete then a later edit keeps the whole row (${first ? "editor" : "deleter"} syncs first)`, () => {
    const { relay, devs: [a, b] } = pair();
    drop(a);
    set(b, { done: true });
    all(relay, first ? [b, a] : [a, b]);
    same([a, b]);
    expect(item(a)).toEqual({ ...R1, done: true });
    const c = open(a);
    expect(c.map((x) => x.cell).sort()).toEqual(["amount", "done", "id", "name", "note"]);
    expect(c.every((x) => x.gone && !x.keepGone)).toBe(true);
    settle(a, c[0].id!, "other"); // choose the delete: the whole record goes
    expect(item(a)).toBeUndefined();
    expect(open(a)).toEqual([]);
    settle(a, c[0].id!, "undo");
    expect(item(a)).toEqual({ ...R1, done: true });
    expect(open(a)).toHaveLength(5);
    all(relay, [a, b]);
    same([a, b]);
  });
  it("works with no base", () => {
    const merged = (deleteFirst: boolean) => {
      const a = crdt.seed(BASE), b = crdt.seed(BASE), mine = structuredClone(BASE), theirs = structuredClone(BASE);
      mine.data.n.items = [R2];
      theirs.data.n.items[0].done = true;
      crdt.edit(a, BASE, mine, () => T0 + 1);
      crdt.edit(b, BASE, theirs, () => T0 + 2);
      const [x, y] = deleteFirst ? [a, b] : [b, a], into = crdt.load(json(x.getMergeableContent()));
      crdt.take(crdt.load(), crdt.wire(y));
      const fresh = crdt.load();
      crdt.take(fresh, crdt.wire(x));
      crdt.take(fresh, crdt.wire(y));
      crdt.take(into, crdt.wire(y));
      return [crdt.snapshot(fresh), crdt.snapshot(into)] as S[];
    };
    for (const first of [true, false]) for (const m of merged(first)) expect(m.data.n.items.find((x: S) => x.id === "r1")).toEqual({ ...R1, done: true });
  });
  it("one folder-style merge of two snapshots", () => {
    const mine = structuredClone(BASE), theirs = structuredClone(BASE);
    mine.data.n.items = [R2];
    theirs.data.n.items[0].done = true;
    vi.setSystemTime(T0);
    const out = mergeSnapshots(BASE, mine, theirs) as S;
    const r1 = out.data.n.items.find((x: S) => x.id === "r1");
    if (r1) expect(r1).toEqual({ ...R1, done: true });
  });
  for (const first of [0, 1]) it(`edit then a later delete removes it whole; choosing the edit restores every field (order ${first})`, () => {
    const { relay, devs: [a, b] } = pair();
    set(b, { done: true });
    drop(a);
    all(relay, first ? [b, a] : [a, b]);
    same([a, b]);
    expect(item(a)).toBeUndefined();
    const c = open(b);
    expect(c.length).toBe(5);
    expect(c.every((x) => x.keepGone && !x.gone)).toBe(true);
    settle(b, c.find((x) => x.cell === "done")!.id!, "other");
    expect(item(b)).toEqual({ ...R1, done: true });
    expect(open(b)).toEqual([]);
    settle(b, c[0].id!, "undo");
    expect(item(b)).toBeUndefined();
    expect(open(b)).toHaveLength(5);
  });
  it("a merged value goes to the picked cell, the rest of the record comes back", () => {
    const { relay, devs: [a, b] } = pair();
    set(b, { note: "new" });
    drop(a);
    all(relay, [a, b]);
    settle(a, open(a).find((x) => x.cell === "note")!.id!, "merge", "both");
    expect(item(a)).toEqual({ ...R1, note: "both" });
    expect(open(a)).toEqual([]);
  });
  it("arrives as a delta: the deletion's changed cells only", () => {
    const { relay, devs: [a, b] } = pair();
    const was = store(a).getMergeableContent();
    drop(a);
    round(a, relay);
    const delta = diff(store(a).getMergeableContent(), was);
    set(b, { done: true });
    const s = store(b);
    crdt.edit(s, b.base, b.lib, () => b.at);
    crdt.take(s, { crdt: json(delta) });
    expect((crdt.snapshot(s) as S).data.n.items.find((x: S) => x.id === "r1")).toEqual({ ...R1, done: true });
  });
  it("a removed field arriving as a delta stays removed", () => {
    const { relay, devs: [a, b] } = pair();
    const was = store(a).getMergeableContent();
    change(a, (n) => delete n.items[0].note);
    round(a, relay);
    const s = store(b);
    crdt.take(s, { crdt: json(diff(store(a).getMergeableContent(), was)) });
    expect((crdt.snapshot(s) as S).data.n.items[0]).not.toHaveProperty("note");
  });
  for (const what of ["tick", "add"]) for (const first of [0, 1]) it(`a deleted project returns whole when a task is ${what}ed (order ${first})`, () => {
    const { relay, devs: [a, b] } = pair();
    change(a, (n) => (n.projects = []));
    change(b, (n) => (what === "tick" ? (n.projects[0].tasks[0].done = true) : n.projects[0].tasks.push({ id: "t2", text: "sand", done: false })));
    all(relay, first ? [b, a] : [a, b]);
    same([a, b]);
    const p = a.lib.data.n.projects[0];
    expect(p.name).toBe("House");
    expect(p.tasks.find((t: S) => t.id === "t1")).toEqual({ id: "t1", text: "paint", done: what === "tick" });
    expect(p.tasks).toHaveLength(what === "add" ? 2 : 1);
  });
  it("clearing a list while one item is edited brings back that item only", () => {
    const { relay, devs: [a, b] } = pair();
    change(a, (n) => (n.items = []));
    set(b, { done: true });
    all(relay, [a, b]);
    same([a, b]);
    expect(a.lib.data.n.items).toEqual([{ ...R1, done: true }]);
  });
  for (const first of [0, 1]) it(`a removed field stays removed beside another field's edit (order ${first})`, () => {
    const { relay, devs: [a, b] } = pair();
    change(a, (n) => delete n.items[0].note);
    set(b, { done: true });
    all(relay, first ? [b, a] : [a, b]);
    const { note: _n, ...rest } = R1;
    expect(item(a)).toEqual({ ...rest, done: true });
    expect(open(a)).toEqual([]);
  });
  it("a re-add after seeing the delete brings no old fields back", () => {
    const { relay, devs: [a, b, c] } = pair(3);
    drop(a);
    round(a, relay);
    round(b, relay);
    change(b, (n) => n.items.push({ id: "r1", name: "Rent" }));
    all(relay, [b, a, c]);
    same([a, b, c]);
    expect(item(a)).toEqual({ id: "r1", name: "Rent" });
    expect(open(a)).toEqual([]);
  });
  it("a plain delete stays, with no conflict, on three devices in every order", () => {
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const { relay, devs } = pair(3);
      drop(devs[0]);
      all(relay, order.map((i) => devs[i]));
      same(devs);
      expect(item(devs[0])).toBeUndefined();
      expect(open(devs[0])).toEqual([]);
    }
  });
  it("delete against a later edit on three devices converges in every order and then stays put", () => {
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const { relay, devs } = pair(3);
      drop(devs[0]);
      set(devs[1], { done: true });
      all(relay, order.map((i) => devs[i]));
      all(relay, devs);
      same(devs);
      expect(item(devs[0])).toEqual({ ...R1, done: true });
      const before = json(devs.map((d) => [d.lib, open(d)]));
      all(relay, devs);
      expect(json(devs.map((d) => [d.lib, open(d)]))).toEqual(before);
    }
  });
  it("a compacted delete keeps a record with a newer edit whole", () => {
    const { relay, devs: [a, b] } = pair();
    drop(a);
    round(a, relay);
    now += 100 * DAY;
    set(b, { done: true });
    now += 100 * DAY;
    round(a, relay); // compacts the markers
    round(b, relay);
    all(relay, [a, b]);
    same([a, b]);
    expect(item(a)).toEqual({ ...R1, done: true });
  });
  it("property: every surviving row has every field nobody removed by itself", () => {
    const op = fc.record({ dev: fc.nat(2), kind: fc.constantFrom("drop", "edit", "unfield", "sync"), id: fc.constantFrom("r1", "r2"), field: fc.constantFrom("name", "note", "amount", "done"), v: fc.nat(9) });
    fc.assert(fc.property(fc.integer({ min: 2, max: 3 }), fc.array(op, { maxLength: 14 }), (n, ops) => {
      now = T0;
      const { relay, devs } = pair(n), removed = new Set<string>();
      for (const o of ops) {
        const d = devs[o.dev % n];
        if (o.kind === "sync") round(d, relay);
        else if (!item(d, o.id)) continue;
        else if (o.kind === "drop") drop(d, o.id);
        else if (o.kind === "edit") set(d, { [o.field]: o.v }, o.id);
        else change(d, (x) => { delete x.items.find((i: S) => i.id === o.id)[o.field]; removed.add(`${o.id}.${o.field}`); });
      }
      all(relay, devs);
      all(relay, devs);
      same(devs);
      for (const r of devs[0].lib.data.n.items ?? []) for (const k of Object.keys(r.id === "r1" ? R1 : R2)) if (!removed.has(`${r.id}.${k}`)) expect(r).toHaveProperty(k);
    }), { seed: 7, numRuns: 150 });
  });
  it("choosing the delete of a restored project leaves no shell, and undo brings it back", () => {
    const { relay, devs: [a, b] } = pair();
    change(a, (n) => (n.projects = []));
    change(b, (n) => (n.projects[0].tasks[0].done = true));
    all(relay, [a, b]);
    const id = open(a)[0].id!;
    settle(a, id, "other");
    expect(a.lib.data.n.projects ?? []).toEqual([]);
    settle(a, id, "undo");
    expect(a.lib.data.n.projects[0]).toEqual({ id: "p", name: "House", tasks: [{ id: "t1", text: "paint", done: true }] });
  });
  for (const delta of [false, true]) it(`one field removed from an object while another is edited stays removed (${delta ? "delta" : "whole content"})`, () => {
    const base = { data: { n: { settings: { a: 1, b: 2 } } } }, gone = { data: { n: { settings: { b: 2 } } } }, edited = { data: { n: { settings: { a: 1, b: 3 } } } };
    const a = crdt.seed(base), b = crdt.seed(base), was = a.getMergeableContent();
    crdt.edit(a, base, gone, () => T0 + 1);
    crdt.edit(b, base, edited, () => T0 + 2);
    crdt.take(b, delta ? { crdt: json(diff(a.getMergeableContent(), was)) } : crdt.wire(a));
    expect((crdt.snapshot(b) as S).data.n.settings).toEqual({ b: 3 });
  });
  it("a lock is not covered by the old fields of a later edit", () => {
    const a = crdt.seed(BASE), b = crdt.seed(BASE), mine = structuredClone(BASE), theirs = structuredClone(BASE);
    mine.data.n.items[0].name = "Pay the new rent";
    crdt.edit(a, BASE, mine, () => T0 + 1);
    crdt.edit(a, mine, { data: { n: { $sealed: "newer", iv: "1" } } }, () => T0 + 2);
    theirs.data.n.items[0].done = true;
    crdt.edit(b, BASE, theirs, () => T0 + 3000);
    for (const [x, y] of [[a, b], [b, a]]) {
      const s = crdt.load(json(x.getMergeableContent()));
      crdt.take(s, crdt.wire(y));
      expect(JSON.stringify((crdt.snapshot(s) as S).data.n.$edits ?? {})).not.toContain("Pay rent");
    }
  });
});

describe("three devices that edited apart", () => {
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) it(`end with one value, the other still offered everywhere (${order.join("")})`, () => {
    const { relay, devs } = pair(3), [a, b, c] = devs;
    set(c, { name: "C's name" });
    drop(a);
    set(b, { done: true });
    all(relay, order.map((i) => devs[i]));
    all(relay, devs);
    same(devs);
    const shown = item(a).name;
    expect(item(a)).toEqual({ ...R1, name: shown, done: true });
    for (const d of devs) expect(d.lib.data.n.items.map((x: S) => x.id).sort(), "no row twice, none lost").toEqual(["r1", "r2"]);
    // C's rename is the only edit of the name: where the merge shows the old one, every device still offers C's
    expect(["Pay rent", "C's name"]).toContain(shown);
    if (shown !== "C's name") for (const d of devs) expect(open(d).filter((x) => x.cell === "name").flatMap((x) => [x.keep, x.other])).toContain("C's name");
  });
});

describe("cost", () => {
  it("devices that already agree on old deletes do the work of devices with no delete", () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `x${i}`, name: "n" })), base = { data: { n: { items } } };
    const parses = (left: typeof items) => {
      const a = crdt.seed(base);
      crdt.edit(a, base, { data: { n: { items: left } } }, () => T0);
      const s = crdt.load(json(a.getMergeableContent())), wire = json(crdt.wire(a, T0)), parse = vi.spyOn(JSON, "parse");
      crdt.take(s, wire, T0);
      const n = parse.mock.calls.filter(([t]) => String(t).startsWith('["data","n","items"')).length;
      parse.mockRestore();
      return n;
    };
    expect(parses(items.slice(25))).toBe(parses(items));
  });
});

describe("through a log relay", () => {
  const s = space("torn-test-code");
  const logRelay = () => {
    const m = { rev: 0, snap: undefined as { rev: number; blob: string } | undefined, deltas: [] as { rev: number; blob: string }[] };
    const io: Io = {
      at: "torn" + Math.floor(Math.random() * 1e9),
      get: async () => ({ rev: m.rev, blob: m.snap?.blob }),
      put: async (rev, blob) => (rev === m.rev ? (m.rev++, (m.snap = { rev: m.rev, blob }), (m.deltas = []), true) : false),
      pull: async (since) => ({ rev: m.rev, snap: m.snap && m.snap.rev > since ? m.snap : undefined, deltas: m.deltas.filter((d) => d.rev > Math.max(since, m.snap?.rev ?? 0)), n: 0, bytes: 0, size: 1e9 }),
      append: async (rev, blob) => (rev === m.rev ? (m.rev++, m.deltas.push({ rev: m.rev, blob }), true) : false),
    };
    return { m, io };
  };
  for (const who of ["same", "unnamed"]) it(`the restored cells are really sent, and the deleter gets the whole row (${who} device id)`, async () => {
    const { m, io } = logRelay();
    if (who === "same") crdt.identify("torn-device", "Phone");
    const devs = [device(), device()], [a, b] = devs;
    const sync = async (d: Dev) => {
      vi.setSystemTime(tick());
      const st = d.state ? crdt.load(d.state) : crdt.seed(d.base);
      crdt.edit(st, d.base, d.lib, () => d.at);
      await syncCrdt(io, s, st);
      d.state = json(st.getMergeableContent());
      d.lib = d.base = crdt.snapshot(st) as S;
    };
    for (const d of [a, b, a, b]) await sync(d);
    drop(a);
    set(b, { done: true });
    await sync(b); // only the edited cell goes up
    await sync(a); // the deleter lacks the values: the row shows as the edit until the editor's next round
    await sync(b);
    expect(item(b)).toEqual({ ...R1, done: true });
    await sync(a);
    expect(item(a)).toEqual({ ...R1, done: true });
    expect(m.deltas.length).toBeGreaterThan(0);
  });
});
