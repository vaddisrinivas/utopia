// A deletion is a marker, thrown away when it is half a year old (crdt.ts `compact`). What was deleted stays deleted everywhere: with a clock that is wrong once, with a device that lay in
// a drawer for seven months, and in a shared app; and nothing that device's person typed is lost.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

type S = Record<string, any>;
const T0 = 1_700_000_000_000, DAY = 864e5, MONTH = 30 * DAY, J = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const lib = (...ids: string[]): S => ({ data: { n: { title: "T", items: ids.map((id) => ({ id, t: `text ${id}` })) } } });
let clock = T0, relay: unknown;
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: T0 }); clock = T0; relay = undefined; });
afterEach(() => void vi.useRealTimers());

class Dev {
  lib: S; base: S; state?: unknown; kept: crdt.Kept = { made: new Set(), ws: {} }; off = 0; at = T0;
  /** `shares`: a member of a shared app, whose store starts anew from what was last shared (shared.ts). */
  constructor(readonly id: string, start: S, readonly shares = false) { this.lib = this.base = start; }
  sync() {
    vi.setSystemTime(clock + this.off); crdt.identify(this.id, this.id, this.kept);
    const s = this.state && !this.shares ? crdt.load(J(this.state) as never) : crdt.seed(this.base);
    crdt.edit(s, this.base, this.lib, () => this.at);
    if (relay) crdt.take(s, J(relay));
    relay = J(crdt.wire(s)); crdt.compact(s);
    this.state = J(s.getMergeableContent()); this.lib = this.base = crdt.snapshot(s) as S; clock += 1000;
  }
  get ids() { return ((this.lib.data.n.items ?? []) as S[]).map((x) => x.id).sort(); }
  drop(id: string) { this.at = clock; this.lib = J(this.lib); this.lib.data.n.items = this.lib.data.n.items.filter((x: S) => x.id !== id); }
  open() { return crdt.open(crdt.load(J(this.state) as never)).map((c) => [c.path, c.other, c.keep ?? null]); }
}
const fleet = (n: number, start: S, shares = false) => { const d = ["a", "b", "c"].slice(0, n).map((id) => new Dev(id, lib("0"), shares)); d[0]!.at = clock; d[0]!.lib = start; /* typed on one of them */ for (let i = 0; i < 2; i++) for (const x of d) x.sync(); return d; };
const markers = () => JSON.stringify(relay).split('":[null,').length - 1;

it("a clock half a year or ten years ahead for one sync throws no marker away, also with the app restarted in between and on three devices", () => {
  for (const n of [2, 3]) for (const off of [170 * DAY, 181 * DAY, 3650 * DAY, -181 * DAY]) for (const again of [false, true]) {
    clock = T0; relay = undefined;
    const d = fleet(n, lib("1", "2")), [a] = d as [Dev];
    a.drop("1"); a.off = off; a.sync(); if (again) a.sync(); a.off = 0;
    for (let i = 0; i < 2; i++) for (const x of [...d].reverse()) x.sync();
    for (const x of d) expect([n, off, again, x.ids]).toEqual([n, off, again, ["2"]]);
  }
});

for (const shares of [false, true]) it(`${shares ? "a member of a shared app" : "a device"} away for seven months brings nothing back; what was typed there comes in, and an edit of something deleted is a conflict`, () => {
  const d = fleet(3, lib("1", "2", "3"), shares), [a, b, c] = d as [Dev, Dev, Dev];
  a.drop("1"); a.drop("3"); a.sync(); b.sync();
  clock += 10 * DAY;
  c.at = clock; c.lib = J(c.lib); c.lib.data.n.items[2].t = "typed in the drawer"; c.lib.data.n.items.push({ id: "new", t: "new" }); // not sent
  for (let i = 0; i < 7; i++) { clock += MONTH; a.sync(); b.sync(); }
  expect(markers()).toBe(0); // thrown away though one device is still missing
  for (let i = 0; i < 2; i++) for (const x of [c, a, b]) x.sync();
  for (const x of d) { expect(x.ids.filter((y: string) => y !== "3")).toEqual(["2", "new"]); expect(x.ids).toEqual(a.ids); }
  expect(JSON.stringify([a.open(), a.lib])).toContain("typed in the drawer");
  if (!a.ids.includes("3")) expect(a.open().some(([, x]) => x === "typed in the drawer")).toBe(true);
});

it("a backup older than the markers, brought back on purpose: what it holds comes back everywhere, nothing else does, and what is newer stays", () => {
  const d = fleet(3, lib("1", "2", "3")), [a, b] = d as [Dev, Dev, Dev], backup = J(a.lib);
  a.drop("1"); a.sync(); for (const x of d) x.sync();
  a.at = clock; a.lib = J(a.lib); a.lib.data.n.items.push({ id: "short", t: "made and deleted after the backup" }); a.sync(); b.sync(); a.drop("short"); a.sync();
  for (let i = 0; i < 7; i++) { clock += MONTH; for (const x of d) x.sync(); }
  b.at = clock; b.lib = J(b.lib); b.lib.data.n.items.push({ id: "newer", t: "newer" }); b.sync(); for (const x of d) x.sync();
  a.at = clock; a.lib = J(a.lib); a.lib.data.n.items.push(...backup.data.n.items.filter((x: S) => !a.ids.includes(x.id))); // Merge
  for (let i = 0; i < 2; i++) for (const x of d) x.sync();
  for (const x of d) expect([x.ids, x.open()]).toEqual([["1", "2", "3", "newer"], []]);
});

it("a thousand deletions: their markers are gone after half a year, whoever is away; only a device that hears of nobody keeps them", () => {
  const all = Array.from({ length: 1000 }, (_, i) => `r${i}`), d = fleet(3, lib(...all, "last")), [a, b] = d as [Dev, Dev, Dev];
  a.at = clock; a.lib = lib("last"); a.sync(); b.sync();
  const full = JSON.stringify(relay).length;
  for (let i = 0; i < 7; i++) { clock += MONTH; a.sync(); } // alone
  const alone = JSON.stringify(relay).length;
  b.sync(); a.sync();
  const after = JSON.stringify(relay).length;
  if (process.env.SIZES) process.stderr.write(`SIZES ${JSON.stringify({ full, alone, after })}\n`);
  expect(alone).toBeLessThan(full * 1.01);
  expect(after).toBeLessThan(3000);
});

it("agedAt: this clock never makes a marker older than another device's word does", () => {
  expect([crdt.agedAt(100, []), crdt.agedAt(100, [40, 60]), crdt.agedAt(100, [40, 400]), crdt.agedAt(100, [0])]).toEqual([100, 60, 100, 0]);
});
