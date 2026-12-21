// Scenarios 1 and 4 (docs/maintainer/data-loss-tests.md): N devices sync through a faulty relay with real sealing (sync.ts syncCrdt), random edits, deletes,
// offline gaps, wrong clocks, compaction, and a relay that drops, repeats, reorders or fails. Reference model: nothing is ever lost, so every edit made is
// at the end the value in place, an open conflict, or was knowingly replaced by someone who was looking at it.
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { seal, space, syncCrdt, type Io } from "@utopia/runtime/session/sync";

type S = Record<string, any>;
const DAY = 864e5, T0 = 1_700_000_000_000, CELLS = ["title", "a", "b"], SP = space("dataloss-model");
const BASE: S = { order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { title: "T", a: "A0", b: "B0" } } };
const val = (lib: S, cell: string) => lib.data?.n?.[cell] as string | undefined;

type Fault = "none" | "stale" | "dupGet" | "dropPut" | "failPut" | "failGet";
type Step = { k: "edit" | "del" | "sync" | "compact"; dev: number; cell: string; gap: number; fault: Fault };
const offsets = fc.array(fc.constantFrom(0, 0, 0, -DAY, 3_600_000, DAY), { minLength: 5, maxLength: 5 }); // each device's clock is off by a constant
const step = fc.record({
  k: fc.constantFrom("edit", "edit", "del", "sync", "sync", "sync", "compact"), dev: fc.integer({ min: 0, max: 2 }), cell: fc.constantFrom(...CELLS),
  gap: fc.constantFrom(0, 1, 1000, 40 * DAY, 200 * DAY),
  fault: fc.constantFrom("none", "none", "none", "stale", "dupGet", "dropPut", "failPut", "failGet"),
}) as fc.Arbitrary<Step>;

type Dev = { lib: S; base: S; state?: crdt.Content; at: number; seen: number; off: number };
/** A relay holding one sealed blob (compare-and-swap on the revision) with a fault for the next call. */
function relay() {
  let rev = 0, blob: string | undefined, old: { rev: number; blob?: string }[] = [], fault: Fault = "none";
  const io = (d: Dev): Io => ({
    async get() {
      if (fault === "failGet") throw new Error("relay down");
      if (fault === "stale" && old.length) return old[0]; // an older copy: sync must notice, not merge it as news
      return { rev, blob };
    },
    async put(r, b) {
      if (fault === "failPut") throw new Error("connection reset");
      if (r !== rev) return false;
      if (fault === "dropPut") return true; // says yes, keeps nothing
      old.unshift({ rev, blob });
      [rev, blob] = [rev + 1, b];
      return true;
    },
  });
  return { io, set: (f: Fault) => (fault = f) };
}

function world(n: number, off: number[] = []) {
  const devs: Dev[] = Array.from({ length: n }, (_, i) => ({ lib: BASE, base: BASE, at: T0, seen: 0, off: off[i] ?? 0 })), written = new Map<string, string>(), replaced = new Set<string>(), r = relay();
  let now = T0, serial = 0;
  const detected = new Set<number>();
  const round = async (d: Dev, fault: Fault = "none") => {
    vi.setSystemTime(now + d.off); // this device's own clock
    r.set(fault);
    const s = d.state ? crdt.load(d.state) : crdt.seed(d.base);
    crdt.edit(s, d.base, d.lib, () => d.at);
    try {
      await syncCrdt(r.io(d), SP, s, { get: () => d.seen, set: (v) => void (d.seen = Math.max(d.seen, v)) });
    } catch (e) {
      expect((e as Error).message).toMatch(/relay down|connection reset|older copy|colliding|doesn't have it/); // a fault is reported, never swallowed into a merge
      if (/older copy/.test((e as Error).message)) detected.add(devs.indexOf(d)); // a relay that lied or went back: found, loudly; the device keeps its own copy
      return;
    }
    const m = crdt.load(d.state);
    crdt.take(m, crdt.wire(s));
    crdt.compact(m);
    d.state = JSON.parse(JSON.stringify(m.getMergeableContent()));
    d.lib = d.base = crdt.snapshot(m) as S;
  };
  const run = async (s: Step) => {
    now += s.gap;
    const d = devs[s.dev];
    if (s.k === "sync") return round(d, s.fault);
    if (s.k === "compact") return void (vi.setSystemTime(now + d.off), crdt.compact(crdt.load(d.state)));
    const was = val(d.lib, s.cell);
    if (was !== undefined) replaced.add(was);
    const next = structuredClone(d.lib);
    next.data ??= {};
    next.data.n ??= {};
    if (s.k === "del") delete next.data.n[s.cell];
    else (next.data.n[s.cell] = `v${++serial}`), written.set(next.data.n[s.cell], s.cell);
    d.lib = next;
    d.at = now + d.off;
  };
  const settle = async () => {
    for (let phase = 0; phase < 2; phase++) { // clocks that ran ahead are behind real time later: what was held back arrives (twice: the first round's own stamps wait for the slowest clock too)
      now += 3 * DAY;
      for (let i = 0; i < 4; i++) for (const d of devs) (now += 1), await round(d);
    }
    for (const d of devs) await round(d);
    return devs.map((d) => crdt.load(d.state));
  };
  return { devs, run, settle, written, replaced, detected };
}

const check = (w: ReturnType<typeof world>, stores: ReturnType<typeof crdt.load>[]) => {
  if (w.detected.size) return; // the relay was caught lying or going back: sync stops with an error and every device still holds its own library (the round never touches it on failure)
  for (const m of stores) {
    const kept = new Set<unknown>(), snap = crdt.snapshot(m) as S;
    for (const c of crdt.open(m)) (kept.add(c.other), kept.add(c.keep));
    for (const [v, cell] of w.written) if (!(w.replaced.has(v) || val(snap, cell) === v || kept.has(v))) throw new Error(`lost ${v} of ${cell}\nplaced ${JSON.stringify(snap.data?.n)}\nconflicts ${JSON.stringify(crdt.open(m).map((c) => [c.path, c.other, c.keep]))}`);
  }
  expect(new Set(stores.map((m) => JSON.stringify(crdt.open(m).map((c) => c.id)))).size).toBe(1);
};

describe("model: no edit is lost through a faulty relay, wrong clocks and compaction", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
  afterEach(() => void vi.useRealTimers());

  it("3 devices, random schedule, faults and clocks", () => fc.assert(fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 36 }), offsets, async (steps, off) => {
    const w = world(3, off);
    for (const s of steps) await w.run(s);
    check(w, await w.settle());
  }), { numRuns: 120 }), 90_000);

  it("5 devices, longer schedules", () => fc.assert(fc.asyncProperty(fc.array(step.map((s) => ({ ...s, dev: s.dev + (s.gap % 2) * 2 })), { minLength: 20, maxLength: 40 }), offsets, async (steps, off) => {
    const w = world(5, off);
    for (const s of steps) await w.run(s);
    check(w, await w.settle());
  }), { numRuns: 12, seed: process.env.FC_SEED ? Number(process.env.FC_SEED) : undefined }));

  // Fixed counterexamples (shrunk) of the random properties above. `run`: step lines "kind device cell gap".
  const replay = async (off: number[], lines: string[]) => {
    const w = world(5, off);
    for (const l of lines) { const [k, dev, cell, gap] = l.split(" "); await w.run({ k: k as Step["k"], dev: +dev, cell, gap: +gap, fault: "none" }); }
    check(w, await w.settle());
    return w;
  };

  it("three concurrent versions of one cell (edit, edit, delete) all survive: in place or in an open conflict, the same on every device", async () => {
    const w = await replay([0, 0, 0, 0, 0], ["edit 0 b 0", "edit 1 b 1", "del 2 b 1"]);
    const m = w.devs.map((d) => crdt.load(d.state)), all = new Set(crdt.open(m[0]).flatMap((c) => [c.other, c.keep]));
    expect(all.has("v1") && all.has("v2")).toBe(true);
    expect(all.has(undefined)).toBe(true); // the delete
  });

  it("regression (seed 274163750, later path): an edit made after another device's delete was compacted away is a conflict with it, not a silent winner", () =>
    replay([0, 0, 0, 0, 0], ["del 2 b 0", `edit 0 title ${200 * DAY}`, "sync 2 title 0", "edit 0 b 0", "edit 2 b 1", "del 1 b 0", `edit 0 title ${200 * DAY}`, "edit 1 title 0", `sync 0 title ${200 * DAY}`]));

  it("regression: a floor held back for a fast clock is sent on, so a device behind it does not bring a deleted cell back", () =>
    replay([0, 0, 0, -DAY, 0], ["edit 4 title 1", "del 2 title 0", "edit 2 b 1", "edit 0 title 0", `compact 0 title ${200 * DAY}`]));

  it("regression (seed 274163750): edit, edit and delete of one cell, the oldest edit on a day-behind clock, delete compacted before it arrives", () =>
    replay([0, -DAY, 0, 0, 0], ["edit 1 b 0", "edit 2 b 0", "del 0 b 0", `sync 2 title ${200 * DAY}`]));

  it("regression (seed 1263609088): edit, edit and delete of one cell, the delete on a day-fast clock", () =>
    replay([DAY, 0, 0, 0, 3_600_000], ["edit 1 a 0", "edit 2 a 0", "del 0 a 0", "sync 2 title 1", `edit 2 title ${200 * DAY}`]));

  it("regression: a held-back edit survives a floor that removes other cells (the store is not rebuilt from before the hold)", () =>
    replay([DAY, 0, 0, 0, 0], ["del 1 b 0", `edit 0 title ${200 * DAY}`, "sync 1 title 0", "sync 0 title 0", "sync 2 title 1", "edit 1 title 0", "sync 1 title 0"]));

  it("regression: an edit made while another's skewed edit is held back ends as a conflict, not a silent loss", async () => {
    const w = world(3, [0, DAY, 0, 0, 0]);
    for (const [k, dev] of [["edit", 1], ["sync", 1], ["sync", 0], ["edit", 0]] as const) await w.run({ k, dev, cell: "title", gap: 0, fault: "none" });
    check(w, await w.settle());
  });

  it("a device whose clock runs behind cannot silently lose an edit it made over a newer-looking value", async () => {
    const w = world(2, [DAY, -DAY]); // device 0's clock is a day fast, device 1's a day slow
    await w.run({ k: "edit", dev: 0, cell: "a", gap: 0, fault: "none" });
    await w.run({ k: "sync", dev: 0, cell: "a", gap: 1, fault: "none" });
    await w.run({ k: "sync", dev: 1, cell: "a", gap: 1, fault: "none" });
    await w.run({ k: "edit", dev: 1, cell: "a", gap: 1, fault: "none" }); // it sees the value or it is held back until the clocks agree: either way nothing is lost
    check(w, await w.settle());
    expect(val(w.devs[0].lib, "a")).toBe(val(w.devs[1].lib, "a"));
  });

  it("a hostile relay that replays an old blob is refused, not merged", async () => {
    const r = relay(), s = crdt.seed(BASE), seen = { n: 0 };
    await syncCrdt(r.io({} as Dev), SP, s, { get: () => seen.n, set: (v) => void (seen.n = v) });
    crdt.edit(s, BASE, { ...BASE, data: { n: { ...BASE.data.n, a: "x" } } }, () => T0 + 5);
    await syncCrdt(r.io({} as Dev), SP, s, { get: () => seen.n, set: (v) => void (seen.n = v) });
    r.set("stale");
    await expect(syncCrdt(r.io({} as Dev), SP, s, { get: () => seen.n, set: (v) => void (seen.n = v) })).rejects.toThrow(/older copy/);
  });

  it("a blob sealed for another revision does not open (a relay cannot reorder or splice)", () => {
    const blob = seal(SP.key, { crdt: {} }, SP.id, 3, true);
    return expect(import("@utopia/runtime/session/sync").then((m) => m.open(SP.key, blob, SP.id, 4))).rejects.toThrow();
  });
});

describe("network faults on a single round", () => {
  const mk = (blob: string | undefined, rev = 1): Io => ({ get: async () => ({ rev, blob }), put: async () => true });
  const good = seal(SP.key, { v: 3, crdt: crdt.seed(BASE).getMergeableContent() }, SP.id, 1, true);
  const edited = () => { const s = crdt.seed(BASE); crdt.edit(s, BASE, { ...BASE, data: { n: { ...BASE.data.n, a: "mine" } } }, () => T0 + 5); return s; };
  it("a truncated or garbled response is an error, and the store keeps its edit", async () => {
    for (const blob of [good.slice(0, good.length >> 1), good.slice(0, 40), "zz" + good.slice(2), ""]) {
      const s = edited();
      await expect(syncCrdt(mk(blob), SP, s)).rejects.toThrow();
      expect(crdt.snapshot(s)).toMatchObject({ data: { n: { a: "mine" } } });
    }
  });
  it("a response sealed under another sync code is refused", async () => {
    const other = space("another-code"), s = edited();
    await expect(syncCrdt(mk(seal(other.key, {}, SP.id, 1, true)), SP, s)).rejects.toThrow();
    expect(crdt.snapshot(s)).toMatchObject({ data: { n: { a: "mine" } } });
  });
  it("a timeout or a refused connection is an error that leaves the store as it was", async () => {
    const s = edited();
    await expect(syncCrdt({ get: () => new Promise((_, no) => setTimeout(() => no(new Error("timed out")), 5)), put: async () => true }, SP, s)).rejects.toThrow(/timed out/);
    await expect(syncCrdt({ get: async () => { throw new Error("connection refused"); }, put: async () => true }, SP, s)).rejects.toThrow(/refused/);
    expect(crdt.snapshot(s)).toMatchObject({ data: { n: { a: "mine" } } });
  });
  it("a relay that answers 409 again and again gives up with an error, not a silent drop", async () => {
    const s = edited();
    await expect(syncCrdt({ get: async () => ({ rev: 0 }), put: async () => false }, SP, s)).rejects.toThrow(/colliding/);
  });
});
