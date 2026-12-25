// A row deleted in a shared app: it stays deleted whatever a member's clock says, and a member back after months is asked, never obeyed in silence.
import { expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

type Row = Record<string, unknown>;
const lib = (cups: Row[]) => ({ order: ["x"], apps: { x: { name: "Cups" } }, data: { x: { cups } } }), MIN = 6e4, DAY = 864e5, T0 = Date.now() - 211 * DAY; // compaction stamps its floor with the real clock
const rows = (s: ReturnType<typeof crdt.load>) => (crdt.snapshot(s) as ReturnType<typeof lib>).data.x.cups, sent = (s: ReturnType<typeof crdt.load>) => JSON.parse(JSON.stringify({ crdt: s.getMergeableContent() }));
/** A round of a shared app: a store made from what this device saw last, its edits, then what the space holds (shared.ts `roundOn`). */
const round = (saw: Row[], now: Row[], at: number, space?: unknown) => { const s = crdt.seed(lib(saw)); crdt.edit(s, lib(saw), lib(now), () => at); if (space) crdt.take(s, space, at); return s; };

for (const [what, theirs] of [["renamed", { id: "tea", name: "Green", n: 5 }], ["tapped", { id: "tea", name: "Tea", n: 6 }]] as const) it(`a row the member ${what}, deleted by the owner whose clock is five minutes behind: it stays gone`, () => {
  const old = { id: "tea", name: "Tea", n: 5 }, space = sent(round([old], [theirs], T0 + 5 * MIN)), s = round([theirs], [], T0, space);
  expect(rows(s)).toEqual([]);
  const back = round([theirs], [theirs], T0 + 6 * MIN, sent(s)); // the member's next round
  expect(rows(back)).toEqual([]);
});

it("deleted by the owner, and changed again by the member since: asked", () => {
  const saw = { id: "tea", name: "Green", n: 5 }, space = sent(round([{ ...saw, name: "Tea" }], [{ ...saw, name: "Black" }], T0 + 5 * MIN)), s = round([saw], [], T0, space);
  expect(crdt.open(s).length).toBeGreaterThan(0);
});

for (const pick of ["keep", "other"] as const) it(`deleted, its marker gone after seven months, and changed by a member who was away: the row is kept and asked about, and "${pick}" happens`, () => {
  const old = { id: "tea", name: "Tea", n: 5 }, s = round([old], [], T0);
  crdt.compact(s, T0 + 210 * DAY); 
  const back = round([old], [{ ...old, name: "Green" }], T0 + 211 * DAY, sent(s)), asked = crdt.open(back);
  expect(asked.map((c) => [c.path, c.keep, c.gone]).sort()).toEqual([["x/cups/tea/id", "tea", true], ["x/cups/tea/n", 5, true], ["x/cups/tea/name", "Green", true]]);
  expect(rows(back)).toEqual([{ ...old, name: "Green" }]);
  crdt.resolve(back, asked[0]!.id!, pick, undefined, T0 + 212 * DAY);
  expect([rows(back), crdt.open(back)]).toEqual([pick === "keep" ? [{ ...old, name: "Green" }] : [], []]);
});

it("a field called \"constructor\", new on two devices at once: the sync goes on and asks", () => {
  const old = { id: "tea", name: "Tea", n: 5 }, space = sent(round([old], [{ ...old, constructor: "Ann" }], T0));
  const s = crdt.load(JSON.parse(JSON.stringify(crdt.seed(lib([old])).getMergeableContent()))); // as a device reads its store: plain objects, which all have a "constructor"
  crdt.edit(s, lib([old]), lib([{ ...old, constructor: "Ben" }]), () => T0 + MIN); crdt.take(s, space, T0 + MIN);
  expect([rows(s), crdt.open(s).map((c) => [c.path, c.other, c.keep])]).toEqual([[{ ...old, constructor: "Ben" }], [["x/cups/tea/constructor", "Ann", "Ben"]]]);
});

it("a store 2.8.7 left with a list's order under the name \"\" too: the list, once emptied and its markers gone, is empty, not a list of ids", () => {
  const old = { id: "tea", name: "Tea", n: 5 }, s = round([old], [old], T0), c = JSON.parse(JSON.stringify(s.getMergeableContent())), list = c[0][0].j[0]['["data","x","cups"]'][0];
  list[""] = [JSON.stringify(["tea"]), list["\0o"][1], 1];
  const now = crdt.load(c); crdt.edit(now, lib([old]), lib([]), () => T0 + MIN); crdt.compact(now, T0 + 210 * DAY);
  expect(rows(now) ?? []).toEqual([]);
});
