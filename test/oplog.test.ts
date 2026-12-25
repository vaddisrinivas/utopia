// @no-shell
// ADR 0119: the journal replays to the state, undo goes back exactly, and nothing of the person's travels with the app.
import { readdirSync, readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { initialData, type UtopiaPackage } from "@utopia/runtime/package";
import { canon } from "@utopia/util/json";
import * as log from "@utopia/util/oplog";

type J = any;
const opOf = (a: J, b: J, i: number): log.Op => ({ v: 1, id: log.opId(1000 + i, "x"), d: "dev", by: "screen", ...log.change(a, b) });
const snapOf = (data: J) => log.snapshot(data, log.opId(1, "s"));
const read = (ops: log.Op[]) => log.readJournal(ops.map(log.writeOp).join(""));
/** Replay through the written form equals each state, and undoing newest first gives back each earlier one, order included. */
const check = (states: J[]) => {
  const ops = states.slice(1).map((s, i) => opOf(states[i], s, i));
  const j = read(ops);
  expect(j.bad).toEqual([]);
  expect(canon(log.replay(snapOf(states[0]), j.ops))).toBe(canon(states.at(-1)));
  const all = [...j.ops];
  for (let i = ops.length - 1; i >= 0; i--) {
    all.push(log.inverse(j.ops[i]!, log.opId(9000 - i, "u")));
    expect(canon(log.replay(snapOf(states[0]), all))).toBe(canon(states[i]));
  }
};

const key = fc.constantFrom("a", "b", "items", "constructor", "__proto__", "toString", "é 🎉", "");
const id = fc.constantFrom<string | number>("1", "2", "3", "4", "5", "6", 7, "é", "__proto__", "constructor");
const json: fc.Arbitrary<J> = fc.letrec((tie) => ({
  v: fc.oneof({ depthSize: "small" }, fc.string({ unit: "grapheme", maxLength: 4 }), fc.integer(), fc.boolean(), fc.constant(null), tie("obj"), tie("rows"), fc.array(tie("v"), { maxLength: 3 })),
  obj: fc.array(fc.tuple(key, tie("v")), { maxLength: 4 }).map((e) => Object.fromEntries(e)),
  rows: fc.uniqueArray(fc.record({ id, n: tie("v"), t: fc.constantFrom("", "x") }), { selector: (r) => String(r.id), maxLength: 6 }),
})).v;
/** A state and the states after some edits: rows added, deleted, moved and changed, at any depth. */
const edit = (v: J): fc.Arbitrary<J> => {
  const any: fc.Arbitrary<J>[] = [fc.constant(v), json];
  if (Array.isArray(v)) {
    any.push(fc.shuffledSubarray(v, { minLength: 0 }), json.map((x) => [x, ...v]), fc.tuple(id, json).map(([i, n]) => [{ id: i, n }, ...v]));
    if (v.length) any.push(fc.nat(v.length - 1).chain((i) => edit(v[i]).map((x) => v.map((y: J, j: number) => (j === i ? x : y)))));
  } else if (v && typeof v === "object") {
    const keys = Object.keys(v);
    any.push(fc.tuple(key, json).map(([k, x]) => Object.fromEntries([...Object.entries(v), [k, x]])));
    if (keys.length) any.push(fc.constantFrom(...keys).map((k) => Object.fromEntries(Object.entries(v).filter(([x]) => x !== k))), fc.constantFrom(...keys).chain((k) => edit(v[k]).map((x) => Object.fromEntries(Object.entries(v).map(([y, z]) => [y, y === k ? x : z])))));
  }
  return fc.oneof(...any);
};
const history = fc.tuple(fc.record({ items: fc.uniqueArray(fc.record({ id, sub: fc.uniqueArray(fc.record({ id, n: fc.integer() }), { selector: (r) => String(r.id) }) }), { selector: (r) => String(r.id) }), x: json }), fc.integer({ min: 1, max: 5 }))
  .chain(([start, n]) => Array.from({ length: n }).reduce<fc.Arbitrary<J[]>>((h) => h.chain((s) => edit(s.at(-1)).map((x) => [...s, x])), fc.constant([start])));

describe("oplog", () => {
  it("replay equals the state and undo returns each earlier one", () => fc.assert(fc.property(history, check), { numRuns: 400 }), 60_000);

  it("keeps row order: insert at the top, delete and undo, move", () => {
    const a = { l: [{ id: "a" }, { id: "b" }, { id: "c" }] };
    check([a, { l: [{ id: "z" }, ...a.l] }, { l: [a.l[0], a.l[2]] }, { l: [a.l[2], a.l[0]] }]);
    expect(log.change(a, { l: [a.l[1], a.l[2], a.l[0]] }).o).toHaveLength(1);
  });

  it("keeps a list with duplicate or missing ids whole", () => {
    for (const list of [[{ id: 1, t: "a" }, { id: "1", t: "b" }], [{ id: 1 }, { t: "b" }]]) {
      expect(log.diff({ l: list }, { l: list.slice(1) })).toEqual([[["l"], list.slice(1)]]);
      check([{ l: list }, { l: [...list].reverse() }]);
    }
  });

  it("a patch from an older build into a list with repeated ids loses no row", () => {
    expect(log.patched({ l: [{ id: 1, t: "a" }, { id: 1, t: "b" }] }, [[["l", "1", "t"], "c"]])).toEqual({ l: [{ id: 1, t: "c" }, { id: 1, t: "b" }] });
  });

  it("$demo survives", () => {
    const a = { l: [{ id: "a", $demo: true }] };
    check([a, { l: [{ id: "b", $demo: true }, ...a.l] }, { l: [] }]);
  });

  const op = (i: number) => opOf({ n: i }, { n: i + 1 }, i);
  it("drops a torn last line, sets aside and reports a bad middle one", () => {
    const whole = log.writeOp(op(0)), torn = log.readJournal(whole + log.writeOp(op(1)).slice(0, 20));
    expect([torn.ops.length, torn.torn, torn.bad]).toEqual([1, true, []]);
    const bad = log.readJournal(`${whole}{"v":1,oops\n${log.writeOp(op(1))}`);
    expect([bad.ops.length, bad.torn, bad.bad]).toEqual([2, false, [{ line: 2, after: 1, text: '{"v":1,oops' }]]);
    expect(log.trim(snapOf({ n: 0 }), bad, 1e15).ops).toBe(bad.ops);
  });

  it("never replays or trims a newer version", () => {
    const j = log.readJournal(log.writeOp(op(0)) + '{"v":2,"id":"z","what":1}\n');
    expect([j.newer, j.ops, j.bad]).toEqual([true, [], []]);
    expect(log.trim(snapOf({}), j, 1e15).snapshot.data).toEqual({});
    expect(() => log.replay(snapOf({}), [{ ...op(0), v: 2 }])).toThrow();
    expect(log.readSnapshot('{"v":2}')).toBe("newer");
    const s = snapOf({ n: 1 });
    expect(log.readSnapshot(JSON.stringify(s))).toEqual(s);
    expect(log.readSnapshot(JSON.stringify({ ...s, data: { n: 2 } }))).toBeNull();
  });

  it("keeps a sealed line but does not replay it", () => {
    const sealed = { v: 1, id: "1-a", d: "dev", by: "screen", $sealed: "…", $k: "k" };
    expect(read([sealed]).ops).toEqual([sealed]);
    expect(() => log.replay(snapOf({}), [sealed])).toThrow();
  });

  it("trimming never changes the replayed state", () => {
    fc.assert(fc.property(history, fc.nat(6), fc.nat(600), fc.nat(10), (states, ops, bytes, age) => {
      const j = read(states.slice(1).map((s, i) => opOf(states[i], s, i)));
      const snap = snapOf(states[0]), now = 1006;
      const t = log.trim(snap, j, now, { ops, bytes, age });
      expect(t.ops.length).toBeLessThanOrEqual(ops);
      expect(t.ops.every((o) => now - log.opTime(o.id) <= age)).toBe(true);
      expect(t.ops.map(log.writeOp).join("").length).toBeLessThanOrEqual(bytes);
      expect(canon(log.replay(t.snapshot, t.ops))).toBe(canon(states.at(-1)));
      expect(canon(log.replay(t.snapshot, j.ops))).toBe(canon(states.at(-1))); // a crash between writing the snapshot and dropping the lines
    }), { numRuns: 200 });
  });

  it("every app's starting data replays, and nothing of its state is in the app part", () => {
    const apps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json"));
    expect(apps.length).toBeGreaterThan(900);
    const MARK = "zq-private-marker-7f3a";
    for (const f of apps) {
      const text = readFileSync(`apps/${f}`, "utf8"), data = initialData(JSON.parse(text) as UtopiaPackage) as J;
      // every list turned round with its first row gone, plus something the person typed
      const after = { ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? v.slice(1).reverse() : v])), note: MARK };
      check([{}, data, after]);
      const o = opOf(data, after, 1), s = log.snapshot(after, o.id);
      const dir = { [log.APP_FILE]: text, [log.DATA_FILE]: JSON.stringify(after), [log.snapFile(o.id)]: JSON.stringify(s), [log.opsFile("dev")]: log.writeOp(o), [log.logFile("dev")]: MARK };
      expect(Object.keys(log.appPart(dir))).toEqual([log.APP_FILE]);
      expect(JSON.stringify(log.appPart(dir))).not.toContain(MARK);
    }
  }, 120_000);
});
