// `utopia:unsent` (device.ts): an edit is stored, with its time, before a round sends it. No second write at a save, a bounded list, and a power cut or a full disk at any write loses nothing.
import { readFileSync } from "node:fs";
import { getHash, getHlcFunctions } from "tinybase";
import { beforeEach, expect, it, vi } from "vitest";
import { disk, fresh, restart } from "./env";
import { parsePackage } from "@utopia/runtime/package";
import * as crdt from "@utopia/runtime/session/crdt";
import { byRecord, shown } from "@utopia/sync/conflicts";

const { library } = await import("@utopia/device/device");
library.syncSoon = (() => undefined) as never;
const KEY = "utopia:unsent", rows = (name: string) => ({ habits: [{ id: "a", name }], $version: 1 });
const sent = () => JSON.parse(disk.store.get(KEY) ?? '{"made":[],"cells":[],"ws":{}}') as { made: number[]; cells: crdt.Unsent[]; ws: object };
const name = () => (library.data("habits")!.habits as { name: string }[])[0]!.name, clashes = () => library.conflicts().map((c) => [c.other, c.keep]);
/** A device nearby that has nothing new answers what it was sent. */
const answer = () => library.nearTake({ v: 4, crdt: crdt.load().getMergeableContent() }), carried = () => { library.nearWire(); answer(); };
beforeEach(() => {
  fresh();
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", rows("Run"));
  carried(); carried();
});

it("typing writes nothing more; a round about to send writes the note, then the store, and a finished one empties it", () => {
  disk.log = [];
  for (const x of ["R", "Re", "Rea", "Read"]) library.save("habits", rows(x));
  expect(disk.log.filter((l) => /utopia:(unsent|crdt)/.test(l))).toEqual([]);
  disk.log = [];
  library.nearWire();
  expect(disk.log.filter((l) => /utopia:(unsent|crdt)/.test(l))).toEqual([`set ${KEY}`, "set utopia:crdt"]);
  expect(sent().cells.map((c) => c[1])).toContain("name");
  disk.log = [];
  library.nearWire(); // the same edits again: nothing to write
  expect(disk.log.filter((l) => /utopia:(unsent|crdt)/.test(l))).toEqual([]);
  carried();
  expect(sent().cells).toEqual([]);
});
it("what was typed while a round was out is still to be sent: another device that typed over it unseen makes a conflict", () => {
  library.nearWire();
  const id = disk.store.get("utopia:deviceId")!, other = crdt.load(JSON.parse(disk.store.get("utopia:crdt")!) as never), had = library.data("habits")!;
  library.save("habits", rows("One"));
  answer();
  crdt.identify("another-device", "B");
  crdt.edit(other, { data: { habits: had } }, { data: { habits: { ...had, habits: [{ ...(had.habits as object[])[0], name: "Two" }] } } }, () => Date.now() + 1000);
  const theirs = JSON.parse(JSON.stringify(crdt.wire(other)));
  crdt.identify(id, "A");
  library.nearTake(theirs);
  expect([name(), clashes()]).toEqual(["Two", [["One", "Two"]]]);
});
it("the same edit keeps its time over rounds that get no answer", () => {
  library.save("habits", rows("Read"));
  const times = () => { library.nearWire(); return JSON.stringify(sent().cells); };
  const first = times();
  expect([times(), times()]).toEqual([first, first]);
});
it("holds the last 1,000 times however many edits there were", () => {
  const real = Date.now, t = real();
  try { for (let i = 0; i < 1100; i++) { Date.now = () => t + i * 10; library.save("habits", rows(`n${i}`)); library.nearWire(); if (i % 100 === 0) carried(); } } finally { Date.now = real; }
  expect(sent().made).toHaveLength(1000);
  expect(sent().cells.length).toBeLessThan(5);
}, 120_000);
it.each(["{cut", "null", "[]", '{"made":5,"cells":[null,[1]],"ws":[]}'])("damaged (%s), a round still runs and keeps the edit", (bad) => {
  library.save("habits", rows("Read"));
  library.nearWire();
  disk.store.set(KEY, bad);
  carried();
  expect([name(), clashes()]).toEqual(["Read", []]);
});
/** Whose edit is the later one, by a fixed clock; in one millisecond the ids decide, so both ways round. */
const ORDERS = [["the other's edit later", 5, "289e3e02dec3bdb9ea55ff7c", false], ["the other's edit earlier", -5, "289e3e02dec3bdb9ea55ff7c", true], ["one millisecond, the other's id the higher", 0, "289e3e02dec3bdb9ea55ff7c", false], ["one millisecond, this id the higher", 0, "b12150fe584176ef6c0561e5", true]] as const;
for (const mode of ["dead", "quota"] as const) it.each(ORDERS)(`${mode === "dead" ? "power cut" : "disk full"} at every write of sending and taking back, %s: both edits are there after, as one question, and its answer stands on both devices`, (_, gap, id, wins) => {
  const real = Date.now;
  let ran = 0, fired = true, twice = 0, t = 1_798_000_000_000;
  Date.now = () => t;
  try {
    for (const pick of ["keep", "other"] as const) { for (let at = 1; at < 60; at++) {
      fresh();
      disk.store.set("utopia:deviceId", id);
      t += 60_000;
      library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
      library.save("habits", rows("Run")); carried(); carried();
      const other = crdt.load(JSON.parse(disk.store.get("utopia:crdt")!) as never), copy = <X,>(x: X): X => JSON.parse(JSON.stringify(x));
      const there = <X,>(f: () => X) => { crdt.identify("another-device", "B"); try { return f(); } finally { crdt.identify(id, "A"); } };
      const mine = (t += 1000);
      t = mine + gap;
      const theirs = there(() => { crdt.edit(other, { data: { habits: library.data("habits") } }, { data: { habits: { ...library.data("habits"), habits: [{ ...(library.data("habits")!.habits as object[])[0], name: "Theirs" }] } } }); return copy(crdt.wire(other)); });
      t = mine;
      library.save("habits", rows("Mine"));
      Object.assign(disk, { writes: 0, failAt: at, mode });
      try { library.nearWire(); library.nearTake(theirs); } catch { /* the cut */ }
      fired = disk.writes >= at;
      restart();
      if (!fired) break;
      ran++;
      t += 1000;
      library.nearTake(theirs);
      expect([name(), ...clashes().flat()].sort().filter((x, i, l) => x !== l[i - 1]), `write ${at}`).toEqual(["Mine", "Theirs"]);
      // Cut off between the store and the app, the store has this pair once more the other way round, where the other's edit is the later one. A person sees one question, and both texts in it.
      const kept = library.conflicts();
      expect(kept.filter((x) => x.done), `write ${at}`).toEqual([]);
      expect(wins ? [1] : [1, 2], `write ${at}`).toContain(kept.length);
      if (kept.length === 2) twice++;
      const asked = shown(library.conflicts()), c = asked[0]!;
      expect([asked.length, byRecord(library.conflicts()).length, ...[c.keep, c.other].sort()], `write ${at}`).toEqual([1, 1, "Mine", "Theirs"]);
      const want = pick === "keep" ? c.keep : c.other;
      t += 1000;
      library.settle(c.id!, pick);
      for (let i = 0; i < 2; i++) { const sent = copy(library.nearWire()); t += 1000; library.nearTake(there(() => { crdt.take(other, sent); return copy(crdt.wire(other)); })); }
      const b = there(() => [(crdt.snapshot(other) as { data: { habits: ReturnType<typeof rows> } }).data.habits.habits[0]!.name, crdt.open(other).length]);
      expect([name(), library.conflicts().filter((x) => !x.done).length, ...b], `write ${at}, ${pick}`).toEqual([want, 0, want, 0]);
    }
    expect(fired, "every write was tried").toBe(false); }
  } finally { Date.now = real; }
  expect(ran).toBeGreaterThan(8);
  if (mode === "dead") expect(twice > 0, "a cut that leaves the pair twice").toBe(!wins);
}, 120_000);
it("what was typed while the device was taking an answer in is still to be sent, and noting a conflict carries nothing", () => {
  library.save("habits", rows("One"));
  library.nearWire();
  library.save("habits", rows("Two")); // after the other device was given "One"
  answer();
  expect([name(), sent().cells.map((c) => c[1])]).toEqual(["Two", ["name"]]);
  library.keepBoth([{ app: "habits", path: "habits/x", other: "o", at: 5 }]);
  expect(sent().cells).toHaveLength(1);
  carried();
  expect(sent().cells).toEqual([]);
});
it("the times this device used are kept with their cells: the list stays bounded, and one from before cells opens", () => {
  const T = 1_700_000_000_000, cells = new Map<number, Set<string> | "any">(), made = new Set<number>();
  for (let i = 0; i < 5000; i++) { made.add(T + i); cells.set(T + i, new Set(Array.from({ length: 40 }, (_, k) => `c${k}`))); }
  const text = crdt.madeText({ made, cells, ws: {} }), back = crdt.madeFrom(JSON.parse(JSON.stringify(text)));
  expect([text.length, back.made.has(T + 4999), back.made.has(T)]).toEqual([1000, true, false]);
  expect(JSON.stringify(text).length).toBeLessThan(30_000);
  expect([back.cells.get(T + 4999), back.cells.get(T + 4000)]).toEqual([cells.get(T + 4999), "any"]);
  const old = crdt.madeFrom([T, T + 1]);
  expect([[...old.made], old.cells.size, crdt.madeText({ ...old, ws: {} })]).toEqual([[T, T + 1], 0, [T, T + 1]]);
  expect(crdt.madeFrom("torn").made.size).toBe(0);
});
it("a phone put back from an image, its clock behind, whose next edit even gets the millisecond of a forgotten one: another device wrote over that, and the text is still asked about", () => {
  const T = 1_700_000_000_000, H = 3600e3, lib = (items: object[]) => ({ data: { n: { items } } }), copy = <X,>(x: X): X => JSON.parse(JSON.stringify(x)), at = (t: number) => void vi.setSystemTime(t);
  vi.useFakeTimers({ toFake: ["Date"], now: T });
  const start = lib([{ id: "s1", t: "seed" }]), made = (list: unknown = []) => ({ ...crdt.madeFrom(list), ws: {} });
  let mine = made();
  const b = () => crdt.identify("phone-b", "B", mine), a = crdt.seed(start), s = crdt.seed(start), v2 = lib([{ id: "s1", t: "v2" }]);
  b(); at(T + 5000); crdt.edit(s, start, v2);
  const image = copy([s.getMergeableContent(), crdt.madeText(mine)]) as [never, unknown];
  at(T - 2 * H); const gone = crdt.edit(s, v2, lib([])).times.find((x) => x > T)!, sent = copy(crdt.wire(s)); // the text's time, moved past what it replaced
  crdt.identify("phone-a", "A", made()); at(T + 9000); crdt.edit(a, start, lib([{ id: "s1", t: "v3" }])); crdt.take(a, sent); const relay = copy(crdt.wire(a));
  at(T - 2 * H);
  let hit = false;
  for (let i = 0; !hit && i < 20_000; i++) { // one text in about a thousand lands on that millisecond
    mine = made(image[1]); b();
    const back = crdt.load(copy(image[0])), text = `v5 ${i}`;
    if (!crdt.edit(back, v2, lib([{ id: "s1", t: text }])).times.includes(gone)) continue;
    crdt.take(back, relay);
    expect(JSON.stringify([crdt.snapshot(back), crdt.conflicts(back)])).toContain(text);
    hit = true;
  }
  expect(hit, "a text landed on the forgotten time").toBe(true);
  vi.useRealTimers();
});
it("an edit of 100,000 cells, begun as high as a counter begins, never reaches the counter that says a lock took a row out (424)", () => {
  expect([crdt.counterAt(crdt.SEQ, 0), crdt.counterAt(crdt.SEQ, crdt.LOT - 1), crdt.counterAt(crdt.SEQ, 100_000) < 2 ** 20]).toEqual([983_040, 2 ** 20 - 1, true]);
  const T = 1_700_000_000_000, [, , , decode] = getHlcFunctions(), row = (i: number) => Object.fromEntries(["id", "a", "b", "c", "d", "e", "f"].map((k) => [k, `${k}${i}`]));
  const rows = Array.from({ length: 14_290 }, (_, i) => row(i)), lib = (items: object[], title: string) => ({ data: { n: { title, items } } });
  vi.useFakeTimers({ toFake: ["Date"], now: T });
  crdt.identify("phone-b", "B", { ...crdt.madeFrom([]), ws: {} });
  let title = "", from = 0;
  for (let i = 0; from < crdt.SEQ - 50_000; i++) from = Math.floor(getHash(JSON.stringify(lib(rows, (title = `t${i}`)))) / 1000) % crdt.SEQ;
  for (const [hours, begins] of [[0, 0], [-2, from]] as const) {
    const s = crdt.seed(lib([], "old")); vi.setSystemTime(T); crdt.edit(s, lib([], "old"), lib([], "now")); vi.setSystemTime(T + hours * 3600e3 + 1000);
    crdt.edit(s, lib([], "now"), lib(rows, title));
    const at = Object.values((s.getMergeableContent() as never as [[Record<string, [Record<string, [Record<string, [unknown, string]>]>]>]])[0][0].j![0]).flatMap(([cells]) => Object.values(cells).map((x) => decode(x[1])[1]));
    expect(at.length).toBeGreaterThan(100_000);
    expect([at.reduce((x, y) => Math.max(x, y)) < 2 ** 20, at.reduce((x, y) => Math.max(x, y)) >= begins]).toEqual([true, true]);
    expect((crdt.snapshot(s) as ReturnType<typeof lib>).data.n.items).toHaveLength(rows.length);
  }
  vi.useRealTimers();
}, 120_000);
