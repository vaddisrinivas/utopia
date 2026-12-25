// @no-shell
// Sync deltas (deltas.ts, sync.ts syncLog): devices send only the cells they changed; a snapshot is sent when the log is long; a device that
// missed any pulls what it lacks. An in-memory relay with the real relay's rules (scripts/relay.mts) and faults: lost replies, failed uploads,
// a relay that reorders, repeats or drops what it holds, rolls back, or asks for a snapshot.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { DELTA_N, diff, openDelta, sealDelta, TAGD } from "@utopia/runtime/session/deltas";
import { openFor, seal, space, space2, syncCrdt, type Io, type Pulled } from "@utopia/runtime/session/sync";

type S = Record<string, any>;
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 }));
afterEach(() => void vi.useRealTimers());
const sp = space2("delta-test-code");
type Part = { rev: number; blob: string };
let n = 0;
/** The relay's rules in memory: a snapshot and the deltas after it, compare-and-swap on the revision, a cap on deltas. `fault` bends one thing for the next call. */
const relay = () => {
  const r = { rev: 0, snap: undefined as Part | undefined, deltas: [] as Part[], puts: [] as { delta: boolean; len: number }[], pulls: [] as number[], fault: {} as S, name: `mem${n++}` };
  const bytes = () => r.deltas.reduce((t, d) => t + d.blob.length, 0);
  const body = (since: number): Pulled => {
    const snap = r.snap!, deltas = r.deltas.filter((d) => d.rev > Math.max(since, snap.rev));
    return { rev: r.rev, ...(since < snap.rev && { snap }), deltas, size: snap.blob.length, limit: r.fault.limit ?? 8 << 20, n: r.deltas.length, bytes: bytes() };
  };
  const write = (rev: number, blob: string, delta: boolean) => {
    if (rev !== r.rev) return false;
    r.rev++;
    if (delta) r.deltas.push({ rev: r.rev, blob });
    else (r.snap = { rev: r.rev, blob }, (r.deltas = []));
    r.puts.push({ delta, len: blob.length });
    return true;
  };
  /** A device's connection. */
  const io = (who: string): Io => ({
    at: `${r.name}:${who}`,
    get: async () => (r.snap ? { rev: r.rev, blob: (r.deltas.at(-1) ?? r.snap).blob } : { rev: 0 }),
    pull: async (since) => {
      r.pulls.push(since);
      if (r.fault.down) throw new Error("offline");
      if (!r.snap) return { rev: 0 };
      const b = body(since);
      if (r.fault.reverse) b.deltas = [...b.deltas!].reverse();
      if (r.fault.repeat) b.deltas = [...b.deltas!, ...b.deltas!];
      if (r.fault.drop) b.deltas = b.deltas!.slice(1);
      if (r.fault.rollback) return { ...b, rev: r.rev - 1, deltas: [] };
      return b;
    },
    put: async (rev, blob) => {
      if (r.fault.failUpload) { delete r.fault.failUpload; throw new Error("connection lost mid-upload"); }
      const ok = write(rev, blob, false);
      if (r.fault.lostReply) { delete r.fault.lostReply; throw new Error("reply lost"); }
      return ok;
    },
    append: async (rev, blob) => {
      if (r.fault.failUpload) { delete r.fault.failUpload; throw new Error("connection lost mid-upload"); }
      if (r.fault.full || r.deltas.length >= 200) return "full";
      const ok = write(rev, blob, true);
      if (r.fault.lostReply) { delete r.fault.lostReply; throw new Error("reply lost"); }
      return ok;
    },
  });
  return Object.assign(r, { io });
};
const note = (id: number, t: string) => ({ id, t });
const lib = (items: S[]): S => ({ order: ["n"], apps: { n: { name: "Notes", utopia: { id: "n" } } }, grants: { n: true }, data: { n: { items } } });
/** A device that keeps its store between rounds, as the app does. */
const device = (who: string, r: ReturnType<typeof relay>, items: S[] = []) => {
  const d = {
    who, lib: lib(items), base: lib([]) as S, state: undefined as crdt.Content | undefined,
    items: () => (d.lib.data.n.items as S[]).map((x) => `${x.id}:${x.t}`).sort(),
    add(...x: S[]) { d.lib = lib([...(d.lib.data.n.items as S[]), ...x]); },
    set(id: number, t: string) { d.lib = lib((d.lib.data.n.items as S[]).map((x) => (x.id === id ? { ...x, t } : x))); },
    async sync(seen?: Parameters<typeof syncCrdt>[3]) {
      vi.setSystemTime(Date.now() + 1000);
      const store = d.state ? crdt.load(d.state) : crdt.seed(d.base);
      crdt.edit(store, d.base, d.lib);
      await syncCrdt(r.io(d.who), sp, store, seen);
      d.state = store.getMergeableContent();
      d.lib = d.base = crdt.snapshot(store) as S;
    },
  };
  return d;
};
const seenOf = () => { let rev = 0, tagged = false; return { get: () => rev, set: (x: number) => void (rev = Math.max(rev, x)), tagged: () => tagged, tag: () => void (tagged = true) }; };

describe("deltas", () => {
  it("send only what changed: a small edit to a big library is a small blob", async () => {
    const r = relay(), a = device("a", r, Array.from({ length: 300 }, (_, i) => note(i, `note number ${i} with some words`)));
    await a.sync();
    const snapshot = r.puts[0];
    expect(snapshot.delta).toBe(false);
    a.set(7, "edited");
    await a.sync();
    expect(r.puts[1].delta).toBe(true);
    expect(r.puts[1].len).toBeLessThan(snapshot.len / 20);
    expect(r.deltas[0].blob.startsWith(TAGD)).toBe(true);
    const b = device("b", r);
    await b.sync();
    expect(b.items()).toEqual(a.items());
    expect(b.items()).toContain("7:edited");
  });

  it("a round with nothing new writes nothing, and a second round in a session pulls only after the revision it holds", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]);
    await a.sync();
    a.set(1, "y");
    await a.sync();
    const rev = r.rev;
    await a.sync();
    await a.sync();
    expect(r.rev).toBe(rev);
    expect(r.pulls.slice(-2)).toEqual([rev, rev]);
  });

  it.each([["what waits for this clock", 3_600_000], ["what it could take in at once", 0]])("beside a device whose clock is ahead only the news is pulled, but everything once this store lacks %s", async (_, behind) => {
    const r = relay(), a = device("a", r, [note(1, "x")]), b = device("b", r); let now = Date.now(), off = 3_600_000;
    const round = async (d: typeof a) => { now += 60_000; vi.setSystemTime(d === a ? now : now - off); crdt.identify(d.who.repeat(8), d.who); await d.sync(); return r.pulls.at(-1); };
    await round(a); off = 0; await round(b); off = behind; const before = structuredClone(b.state);
    a.set(1, "y"); await round(a); await round(b); expect(b.items()).toEqual([behind ? "1:x" : "1:y"]);
    off = 3_600_000; a.set(1, "z"); await round(a); await round(b); expect(b.items()).toEqual([behind ? "1:x" : "1:y"]); const rev = r.rev; expect(await round(b)).toBe(rev); // it waits, and is not pulled again
    b.state = before; b.lib = b.base = crdt.snapshot(crdt.load(before!)) as S; // an older store put back: nothing says there what waits
    expect(await round(b)).toBe(0);
    off = 0; await round(b); expect(b.items()).toEqual(["1:z"]); await round(b); await round(a); expect(a.items()).toEqual(["1:z"]);
  });
  it("what a device ahead of this clock says of itself waits as well, and is all there once the clock has caught up", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]), b = device("b", r); let now = Date.now(), off = 0;
    const round = async (d: typeof a) => { now += 60_000; vi.setSystemTime(d === a ? now : now - off); crdt.identify(d.who.repeat(8), d.who); await d.sync(); return r.pulls.at(-1); };
    const row = (d: typeof a) => { const [id] = Object.entries(crdt.load(a.state).getTable("d")).find(([, x]) => x.n === "a")!; return crdt.load(d.state).getRow("d", id); };
    await round(a); await round(b); off = 3_600_000;
    vi.setSystemTime(now + 30_000); const s = crdt.load(a.state), [id] = s.getRowIds("d").filter((x) => s.getCell("d", x, "n") === "a"); s.setCell("d", id!, "l1799999000000", 1_799_999_500_000); a.state = s.getMergeableContent() as crdt.Content;
    a.set(1, "y"); await round(a); expect(row(a), "control: the run is told").toHaveProperty("l1799999000000");
    await round(b); expect(row(b)).not.toEqual(row(a)); expect(row(b)).not.toHaveProperty("l1799999000000");
    off = 0; await round(b); expect(b.items()).toEqual(["1:y"]); expect(row(b)).toEqual(row(a)); expect(await round(b)).toBeGreaterThan(0); // from there on only the news again
  });
  it("N devices with offline gaps, in any order, all end with everything", async () => {
    for (const seed of [1, 2, 3]) {
      const r = relay(), ds = ["a", "b", "c", "d"].map((w) => device(w, r, [note(1, "shared")]));
      await ds[0].sync();
      for (const d of ds.slice(1)) await d.sync();
      let k = seed * 7919, id = 100;
      const rnd = (m: number) => ((k = (k * 1103515245 + 12345) & 0x7fffffff), k % m);
      for (let step = 0; step < 60; step++) {
        const d = ds[rnd(ds.length)];
        if (rnd(3) === 0) d.add(note(++id, `n${id} by ${d.who}`));
        else if (rnd(4) === 0 && d.items().length > 1) d.set(1, `edit ${step} by ${d.who}`);
        if (rnd(2) === 0) await d.sync(); // else it stays offline a while longer
      }
      for (let pass = 0; pass < 2; pass++) for (const d of ds) await d.sync();
      const [first, ...rest] = ds;
      for (const d of rest) expect(d.items()).toEqual(first.items());
      expect(first.items().filter((x) => x.includes(" by ")).length).toBeGreaterThan(5);
    }
  });

  it("two devices that edit in the same moment both land; the loser of the race pulls and sends again", async () => {
    const r = relay(), a = device("a", r, [note(1, "one")]), b = device("b", r);
    await a.sync();
    await b.sync();
    a.add(note(2, "from a"));
    b.add(note(3, "from b"));
    await Promise.all([a.sync(), b.sync()]);
    await a.sync();
    await b.sync();
    expect(a.items()).toEqual(["1:one", "2:from a", "3:from b"]);
    expect(b.items()).toEqual(a.items());
  });

  it("a long log gets a snapshot (and the deltas go), and a device that missed it all pulls the snapshot and what came after", async () => {
    const r = relay(), a = device("a", r, [note(1, "start")]), late = device("late", r);
    await a.sync();
    await late.sync();
    for (let i = 0; i < DELTA_N + 3; i++) (a.add(note(10 + i, `n${i}`)), await a.sync());
    expect(r.puts.filter((p) => !p.delta).length).toBeGreaterThanOrEqual(2); // the first, and the compaction
    expect(r.deltas.length).toBeLessThan(DELTA_N);
    a.add(note(500, "after the snapshot"));
    await a.sync();
    r.pulls.length = 0;
    await late.sync(); // knew revision 1; the relay compacted past it
    expect(late.items()).toEqual(a.items());
    expect(r.pulls[0]).toBeLessThan(r.snap!.rev); // asked from where it was, got the snapshot
  });

  it("deltas across a compaction (M1's floor): a device that missed the delete drops what was deleted, keeps its own edit, and its delta reaches the others", async () => {
    const DAY = 864e5, r = relay(), many = Array.from({ length: 60 }, (_, i) => note(100 + i, `filler ${i} words to weigh`));
    const a = device("a", r, [note(1, "one"), note(2, "doomed"), note(4, "four"), ...many]), b = device("b", r);
    await a.sync();
    await b.sync();
    expect(b.items()).toContain("2:doomed");
    a.lib = lib((a.lib.data.n.items as S[]).filter((x) => x.id !== 2)); // a deletes 2 while b is away
    await a.sync();
    vi.setSystemTime(Date.now() + 200 * DAY); // the delete is older than the compaction horizon
    a.set(1, "one, edited");
    r.fault.full = true; // a sends a snapshot: the tombstone is compacted away and a floor is left
    await a.sync();
    delete r.fault.full;
    expect(r.snap!.rev).toBe(r.rev);
    b.set(4, "four, edited by b"); // b never saw the delete or the compaction
    await b.sync();
    expect(b.items()).not.toContain("2:doomed"); // the floor removed it, not resurrected
    expect(b.items()).toContain("1:one, edited");
    expect(r.puts.at(-1)!.delta).toBe(true); // b's edit went as a delta after the snapshot
    a.add(note(5, "a after"));
    await a.sync();
    const c = device("c", r);
    await c.sync();
    await b.sync();
    await a.sync();
    expect(a.items()).toEqual(b.items());
    expect(c.items()).toEqual(a.items());
    expect(a.items()).toContain("4:four, edited by b");
    expect(a.items()).toContain("5:a after");
    expect(a.items().some((x) => x.startsWith("2:"))).toBe(false);
  });

  it("a relay that asks for a snapshot (log full) gets one", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]);
    await a.sync();
    r.fault.full = true;
    a.set(1, "y");
    await a.sync();
    expect(r.puts.at(-1)!.delta).toBe(false);
    expect(r.deltas).toEqual([]);
    const b = device("b", r);
    await b.sync();
    expect(b.items()).toEqual(["1:y"]);
  });
});

describe("faults", () => {
  it("a reply lost after the relay stored the delta: the next round finds its change there; nothing is lost or doubled", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]);
    await a.sync();
    a.add(note(2, "kept"));
    r.fault.lostReply = true;
    await expect(a.sync()).rejects.toThrow("reply lost");
    const rev = r.rev;
    await a.sync();
    expect(r.rev).toBeLessThanOrEqual(rev + 1); // at most the edit again, stamped later (the library still holds it): same cells, no change
    const b = device("b", r);
    await b.sync();
    expect(b.items()).toEqual(["1:x", "2:kept"]);
  });

  it("a snapshot reply lost: same", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]);
    r.fault.lostReply = true;
    await expect(a.sync()).rejects.toThrow("reply lost");
    await a.sync();
    const b = device("b", r);
    await b.sync();
    expect(b.items()).toEqual(["1:x"]);
  });

  it("an upload that dies half way stores nothing; the edit goes out next round and nothing is lost on either side", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]), b = device("b", r);
    await a.sync();
    await b.sync();
    a.add(note(2, "offline edit"));
    r.fault.failUpload = true;
    const rev = r.rev;
    await expect(a.sync()).rejects.toThrow("mid-upload");
    expect(r.rev).toBe(rev);
    b.add(note(3, "b meanwhile"));
    await b.sync();
    await a.sync();
    await b.sync();
    expect(a.items()).toEqual(["1:x", "2:offline edit", "3:b meanwhile"]);
    expect(b.items()).toEqual(a.items());
  });

  it("offline fails the round and keeps the edits", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]);
    await a.sync();
    a.add(note(2, "later"));
    r.fault.down = true;
    await expect(a.sync()).rejects.toThrow("offline");
    delete r.fault.down;
    await a.sync();
    expect(device("b", r).items()).toEqual([]);
    const b = device("b", r);
    await b.sync();
    expect(b.items()).toEqual(["1:x", "2:later"]);
  });

  it("a relay that reorders, repeats or drops deltas is refused, and the device's data is untouched", async () => {
    const r = relay(), a = device("a", r, [note(1, "x"), ...Array.from({ length: 80 }, (_, i) => note(200 + i, `filler ${i} words to weigh`))]), b = device("b", r);
    await a.sync();
    await b.sync();
    for (let i = 0; i < 3; i++) (a.add(note(10 + i, `n${i}`)), await a.sync());
    expect(r.deltas.length).toBeGreaterThanOrEqual(3);
    for (const fault of ["reverse", "repeat", "drop"]) {
      r.fault = { [fault]: true };
      const before = JSON.stringify(b.state);
      await expect(b.sync(), fault).rejects.toThrow("lost part of your sync history");
      expect(JSON.stringify(b.state)).toBe(before);
    }
    r.fault = {};
    await b.sync();
    expect(b.items()).toEqual(a.items());
  });

  it("a delta moved to another revision (or space) doesn't open", () => {
    const blob = sealDelta(sp.key, [[{}], [{}], 1], sp.id, 5);
    expect(openDelta(sp.key, blob, sp.id, 5)).toEqual([[{}], [{}], 1]);
    expect(() => openDelta(sp.key, blob, sp.id, 6)).toThrow();
    expect(() => openDelta(sp.key, blob, "f".repeat(32), 5)).toThrow();
    expect(() => openDelta(space2("other").key, blob, sp.id, 5)).toThrow();
    expect(() => openFor(sp, blob, 5)).toThrow(); // an older build asked to open it as a snapshot says "update this device"
    expect(() => openDelta(sp.key, seal(sp.key, {}, sp.id, 5, "v2"), sp.id, 5)).toThrow(); // and a snapshot isn't taken as a delta
  });

  it("a relay that rolls back is refused by the revision the device remembers", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]), seen = seenOf();
    await a.sync(seen);
    a.add(note(2, "y"));
    await a.sync(seen);
    r.fault.rollback = true;
    await expect(a.sync(seen)).rejects.toThrow("older copy");
  });
});

describe("no edit is lost", () => {
  // Every device only ever edits its own items (so no two edits compete for one cell: which of two edits to the SAME cell wins is the merge's rule, and
  // the conflict list's job, crdt.ts). Whatever the transport does (lost replies, dead uploads, offline, snapshots forced, a compaction horizon passing,
  // the relay's limit refusing a snapshot), after everything is reachable again every device holds every device's last edit of every item it made.
  it("across deltas, snapshots, lost replies, failed uploads, offline gaps and a refused write", async () => {
    for (const seed of [11, 12, 13, 14]) {
      const r = relay(), ds = ["a", "b", "c"].map((w) => device(w, r, [note(1, "shared")])), last = new Map<string, string>(); // item id → the text its owner last set
      let k = seed * 104729, id = 1000;
      const rnd = (m: number) => ((k = (k * 1103515245 + 12345) & 0x7fffffff), k % m);
      await ds[0].sync();
      for (let step = 0; step < 90; step++) {
        const d = ds[rnd(ds.length)], mine = [...last.keys()].filter((x) => x.startsWith(d.who));
        if (rnd(3) === 0 || !mine.length) { const key = `${d.who}${++id}`; d.add(note(id, `${key} v0`)); last.set(key, `${id}:${key} v0`); }
        else { const key = mine[rnd(mine.length)], n = Number(key.slice(1)); d.set(n, `${key} v${step}`); last.set(key, `${n}:${key} v${step}`); }
        const roll = rnd(10);
        if (roll === 0) r.fault.lostReply = true;
        else if (roll === 1) r.fault.failUpload = true;
        else if (roll === 2) r.fault.full = true; // a snapshot now
        else if (roll === 3) r.fault.limit = 50; // the relay refuses a snapshot this size: the edit stays on the device
        else if (roll === 4) vi.setSystemTime(Date.now() + 100 * 864e5); // compaction horizon passes
        if (roll !== 5) await d.sync().catch(() => undefined); // roll 5: offline for now
        r.fault = {};
      }
      for (let pass = 0; pass < 3; pass++) for (const d of ds) await d.sync();
      for (const d of ds) for (const text of last.values()) expect(d.items(), `${d.who} seed ${seed}`).toContain(text);
      expect(ds[1].items()).toEqual(ds[0].items());
      expect(ds[2].items()).toEqual(ds[0].items());
    }
  }, 90_000);

  it("a snapshot the relay refuses (too big) is an error on the device, never a silent drop: the edit stays and goes out when it fits", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]);
    await a.sync();
    a.add(note(2, "big edit"));
    r.fault.limit = 10;
    r.fault.full = true;
    await expect(a.sync()).rejects.toThrow("over this relay's");
    expect(a.items()).toContain("2:big edit");
    r.fault = {};
    await a.sync();
    const b = device("b", r);
    await b.sync();
    expect(b.items()).toEqual(["1:x", "2:big edit"]);
  });
});

describe("what a device reports and refuses", () => {
  it("tells the relay's size and limit, and refuses to send what the limit would refuse", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]), sizes: number[][] = [], seen = { ...seenOf(), size: (u: number, l: number) => void sizes.push([u, l]) };
    await a.sync(seen);
    a.set(1, "y");
    await a.sync(seen);
    expect(sizes.at(-1)![0]).toBe(r.snap!.blob.length);
    expect(sizes.at(-1)![1]).toBe(8 << 20);
    r.fault.limit = 100;
    a.set(1, "z");
    await a.sync(seen).catch(() => undefined); // delta is small enough; the snapshot would not be
    r.fault.full = true;
    a.set(1, "zz");
    await expect(a.sync(seen)).rejects.toThrow("over this relay's");
  });

  it("an old relay (no log in its answers) still works as one blob", async () => {
    const r = relay(), a = device("a", r, [note(1, "x")]);
    const old = (who: string): Io => { const { get, put } = r.io(who); return { get, put, pull: async () => ({ rev: r.rev, blob: "" } as Pulled), append: async () => false }; };
    const store = crdt.seed({});
    crdt.edit(store, {}, lib([note(1, "x")]));
    await syncCrdt(old("a"), sp, store);
    await syncCrdt(old("a"), sp, store);
    expect(r.snap).toBeDefined();
    expect(r.deltas).toEqual([]);
    void a;
  });
});

describe("diff", () => {
  it("is what applyMergeableChanges needs to make the other store equal, and null when there is nothing", () => {
    const a = crdt.load(), b = crdt.load();
    crdt.edit(a, {}, { x: 1, data: { n: { t: "a" } } });
    b.applyMergeableChanges(crdt.wire(a).crdt as never);
    expect(diff(a.getMergeableContent(), b.getMergeableContent())).toBeNull();
    vi.setSystemTime(Date.now() + 5000);
    crdt.edit(a, { x: 1, data: { n: { t: "a" } } }, { x: 2, data: { n: { t: "a" }, m: { q: 1 } } });
    const d = diff(a.getMergeableContent(), b.getMergeableContent());
    expect(d).not.toBeNull();
    expect(diff(b.getMergeableContent(), a.getMergeableContent())).toBeNull(); // b has nothing a lacks
    b.applyMergeableChanges(d as never);
    expect(crdt.equal(a, b)).toBe(true);
    b.applyMergeableChanges(d as never); // twice: no change
    expect(crdt.equal(a, b)).toBe(true);
  });
  it("carries deletions", () => {
    const a = crdt.load(), b = crdt.load();
    crdt.edit(a, {}, { x: 1, y: 2 });
    b.applyMergeableChanges(crdt.wire(a).crdt as never);
    vi.setSystemTime(Date.now() + 5000);
    crdt.edit(a, { x: 1, y: 2 }, { x: 1 });
    b.applyMergeableChanges(diff(a.getMergeableContent(), b.getMergeableContent()) as never);
    expect(crdt.snapshot(b)).toEqual({ x: 1 });
  });
});

void space;

/** An edit from an hour ahead waits at `b`, which writes the space out whole meanwhile; `early` is done there while it waits. Then its clock is right again. */
const waited = async (early?: (b: ReturnType<typeof device>) => void) => {
  const r = relay(), a = device("a", r, [note(1, "x")]), b = device("b", r); let now = Date.now(), off = 0;
  const round = async (d: typeof a) => { now += 60_000; vi.setSystemTime(d === a ? now : now - off); crdt.identify(d.who.repeat(8), d.who); await d.sync(); };
  await round(a); await round(b); off = 3_600_000; a.set(1, "y"); await round(a); await round(b); await round(b);
  expect(b.items()).toEqual(["1:x"]); expect(r.puts.at(-1)!.delta, "control: written whole").toBe(false);
  if (early) { early(b); await round(b); }
  off = 0;
  /** Every text that is there or asked about, on each device. */
  const texts = () => [a, b].map((d) => new Set([...d.items().map((x) => x.slice(2)), ...crdt.conflicts(crdt.load(d.state)).flatMap((c) => [c.keep, c.other].map((x) => (x && typeof x === "object" ? String((x as S).t) : String(x))))]));
  return { r, a, b, round, texts };
};
describe("an edit that waited for the clock, after the space was written out whole", () => {
  it("is let in with the next round", async () => { const { b, round } = await waited(); await round(b); expect(b.items()).toEqual(["1:y"]); });
  it("is there after the app is started anew", async () => { const { r, b, round } = await waited(); r.name += " anew"; await round(b); expect(b.items()).toEqual(["1:y"]); }); // another name: nothing is kept in memory for it
  const orders = [["b first", "bab"], ["a first", "aba"], ["b twice before", "bbab"], ["started anew between", "b!bab"]], same = (when: string, early: boolean) => it.each(orders)(`is kept or asked about when the same entry was edited here ${when}: %s`, async (_, order) => {
    const edit = (d: ReturnType<typeof device>) => d.set(1, "z"), { r, a, b, round, texts } = await waited(early ? edit : undefined); if (!early) edit(b);
    for (const c of order!) if (c === "!") r.name += " anew"; else await round(c === "a" ? a : b);
    for (const t of texts()) expect([...t]).toEqual(expect.arrayContaining(["y", "z"]));
    expect(a.items()).toEqual(b.items());
  });
  same("once the clock was right", false);
  same("while it waited", true);
  it.each(orders)("is kept or asked about when the entry was deleted here before it came in: %s", async (_, order) => {
    const { r, a, b, round, texts } = await waited(); b.lib = lib([]);
    for (const c of order!) if (c === "!") r.name += " anew"; else await round(c === "a" ? a : b);
    for (const t of texts()) expect([...t]).toContain("y");
    expect(a.items()).toEqual(b.items());
  });
});
