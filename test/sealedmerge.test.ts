// Two versions of a locked app's data, opened: put together field by field, the same on every device and in any order (LOCK-two-devices).
import { describe, expect, it } from "vitest";
import { bare, equal, merged, noted, screenOnly, type Version } from "@utopia/runtime/session/sealedmerge";

type Row = { id: string; name: string; note?: string };
const NOW = 1_700_000_000_000, app = "habits";
const start: Version = bare({ habits: [{ id: "a", name: "Run", note: "x" }, { id: "b", name: "Read", note: "y" }] });
const list = (v: Version) => (v.data as { habits: Row[] }).habits;
const edit = (v: Version, who: string, at: number, f: (l: Row[]) => Row[]) => noted(app, v, { habits: f(structuredClone(list(v))) }, { at: NOW + at, writer: who, device: `D${who}` });
const set = (id: string, name: string) => (l: Row[]) => l.map((r) => (r.id === id ? { ...r, name } : r));
const add = (id: string, name = id) => (l: Row[]) => [...l, { id, name }];
const cut = (id: string) => (l: Row[]) => l.filter((r) => r.id !== id);
const join = (a: Version, b: Version) => {
  const x = merged(app, a, b, NOW + 1e6), y = merged(app, b, a, NOW + 1e6);
  expect(equal(app, x.version, y.version)).toBe(true); // whichever way round
  expect(x.asks.map((c) => c.ids).sort()).toEqual(y.asks.map((c) => c.ids).sort());
  return x;
};
const ids = (v: Version) => list(v).map((r) => r.id).sort();
const name = (v: Version, id: string) => list(v).find((r) => r.id === id)?.name;

describe("two versions of a locked app", () => {
  it("each adds one: both stay, nothing is asked", () => {
    const { version, asks } = join(edit(start, "phone01", 1, add("p")), edit(start, "tablet1", 2, add("t")));
    expect(ids(version)).toEqual(["a", "b", "p", "t"]);
    expect(asks).toEqual([]);
  });
  it("different fields of one entry both stay; the same field is asked, with the device of each", () => {
    const p = edit(start, "phone01", 1, (l) => l.map((r) => (r.id === "a" ? { ...r, note: "mine" } : r)));
    const { version, asks } = join(p, edit(start, "tablet1", 2, set("a", "Swim")));
    expect(list(version).find((r) => r.id === "a")).toEqual({ id: "a", name: "Swim", note: "mine" });
    expect(asks).toEqual([]);
    const two = join(edit(start, "phone01", 1, set("a", "Walk")), edit(start, "tablet1", 2, set("a", "Swim")));
    expect(name(two.version, "a")).toBe("Swim");
    expect(two.asks.map((c) => [c.other, c.keep, c.by, c.keepBy])).toEqual([["Walk", "Swim", "Dphone01", "Dtablet1"]]);
  });
  it("a few fields typed in the clear bring what was seen of those fields only: an edit their device knew, which isn't in them, is still asked", () => {
    const theirs = edit(start, "tablet1", 1, set("a", "Swim")), seen = edit(theirs, "watch01", 2, set("b", "Write"));
    const part: Version = { data: undefined, rows: [['["data","habits","habits",["b"]]', { name: '"Write"' }]], t: { '["data","habits","habits",["b"]]': seen.t['["data","habits","habits",["b"]]']! }, seen: seen.seen };
    for (const [change, keep] of [[set("a", "Walk"), "Walk"], [cut("a"), undefined]] as const) {
      const here = merged(app, edit(start, "phone01", 3, change), part, NOW + 1e6).version;
      expect([name(here, "b"), name(here, "a")]).toEqual(["Write", keep]);
      const { version, asks } = join(here, theirs);
      expect([name(version, "a"), ...asks.map((c) => c.other)].join()).toContain("Swim");
      expect(asks.length).toBeGreaterThan(0);
    }
  });
  it("a deleted entry stays deleted, unless it was edited unseen: then it is whole again and asked", () => {
    const p = edit(start, "phone01", 1, cut("a"));
    expect(ids(join(p, edit(start, "tablet1", 2, add("t"))).version)).toEqual(["b", "t"]);
    for (const at of [-5, 5]) {
      const { version, asks } = join(p, edit(start, "tablet1", at, set("a", "Swim")));
      expect(asks.length).toBeGreaterThan(0);
      const a = list(version).find((r) => r.id === "a");
      if (a) expect(a).toEqual({ id: "a", name: "Swim", note: "x" });
      else expect(asks.some((c) => c.other === "Swim")).toBe(true);
    }
  });
  it("an entry deleted more than half a year ago stays deleted when a device comes back that still has it; one edited there meanwhile, or never seen here, stays", () => {
    const day = 864e5, had = edit(start, "phone01", 1, (l) => add("q")(add("p")(l))), late = (v: Version, w: Version) => merged(app, v, w, NOW + 400 * day);
    const gone = edit(had, "tablet1", day, (l) => cut("q")(cut("p")(l))), now = late(edit(gone, "tablet1", 300 * day, set("b", "Write")), gone).version; // the note of the delete is dropped by now
    expect(JSON.stringify(now.t)).not.toContain('["p"]'.replaceAll('"', '\\"'));
    const away = edit(edit(had, "phone01", 2, set("q", "Q")), "laptop1", 3, add("new"));
    for (const [x, y] of [[now, away], [away, now]] as const) expect(ids(late(x, y).version)).toEqual(["a", "b", "new", "q"]);
    expect(ids(late(now, had).version)).toEqual(["a", "b"]);
  });
  it("an old entry added without the lock stays: a device's clock can have been set back, and then its newest edit says nothing of that one", () => {
    const day = 864e5, bare0 = (v: Version, at: number, f: (l: Row[]) => Row[]) => { const x = edit(v, "laptop1", at, f); return { ...x, seen: Object.fromEntries(Object.entries(x.seen).map(([w, [stamp]]) => [w, [stamp, w] as [string, string]])) }; };
    const a = bare0(start, 0, set("b", "Read1")), low = bare0(start, -400 * day, add("new")), b: Version = { data: { habits: [...list(a), { id: "new", name: "new" }] }, t: { ...low.t, ...a.t }, seen: a.seen };
    for (const [x, y] of [[a, b], [b, a]] as const) expect(ids(join(x, y).version)).toEqual(["a", "b", "new"]);
  });
  it("an edit made over the other version replaces it, also with a clock far behind", () => {
    const p = edit(start, "phone01", 1000, set("a", "Walk")), t = edit(p, "tablet1", -5000, set("a", "Swim"));
    const { version, asks } = join(p, t);
    expect([name(version, "a"), asks]).toEqual(["Swim", []]);
  });
  it("both unlock at once, then one sets the old value again: that stands (attack A)", () => {
    const x = edit(start, "phone01", 1, set("a", "one")), y = edit(start, "tablet1", 2, set("a", "two")), onPhone = merged(app, x, y, NOW + 10).version, onTablet = merged(app, y, x, NOW + 20).version;
    const again = join(edit(onPhone, "phone01", 30, set("a", "one")), onTablet);
    expect([name(again.version, "a"), again.asks]).toEqual(["one", []]);
  });
  it("an entry added again after both know of its delete stays (attack A)", () => {
    const x = edit(start, "phone01", 1, add("p")), y = edit(x, "tablet1", 2, cut("p")), m = merged(app, x, y, NOW + 10).version;
    expect(ids(m)).toEqual(["a", "b"]);
    expect(ids(join(edit(m, "phone01", 30, add("p")), merged(app, y, x, NOW + 20).version).version)).toEqual(["a", "b", "p"]);
  });
  it("equal data with other times: the times of both are kept, so an older edit elsewhere can't win unasked", () => {
    const two = edit(start, "phone01", 3, set("a", "two")), back = edit(two, "phone01", 5, set("a", "Run"));
    const m = join(back, start);
    expect(equal(app, m.version, start)).toBe(false);
    const third = join(m.version, edit(start, "tablet1", 4, set("a", "three")));
    expect(name(third.version, "a")).toBe("Run");
    expect(third.asks).toHaveLength(1);
  });
  it("no times on either side: every entry stays, a field that differs is asked", () => {
    const { version, asks } = join(bare({ habits: [{ id: "a", name: "Run" }, { id: "p", name: "p" }] }), bare({ habits: [{ id: "a", name: "Swim" }, { id: "t", name: "t" }] }));
    expect(ids(version)).toEqual(["a", "p", "t"]);
    expect(asks.map((c) => [c.other, c.keep].sort())).toEqual([["Run", "Swim"]]);
  });
  it("two phones restored from one backup are two writers: the same field is asked", () => {
    const { asks } = join(noted(app, start, { habits: set("a", "Walk")(list(start)) }, { at: NOW + 1, writer: "aaaaaaa", device: "same" }), noted(app, start, { habits: set("a", "Swim")(list(start)) }, { at: NOW + 2, writer: "bbbbbbb", device: "same" }));
    expect(asks).toHaveLength(1);
  });
  it("three devices in every order come to the same, and then to rest", () => {
    const V = [edit(start, "phone01", 1, (l) => add("p")(set("a", "one")(l))), edit(start, "tablet1", 2, (l) => cut("b")(set("a", "two")(l))), edit(start, "laptop1", 3, add("l"))];
    const ends = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map(([i, j, k]) => merged(app, merged(app, V[i], V[j], NOW + 9).version, V[k], NOW + 9).version);
    for (const e of ends) {
      expect(ids(e)).toEqual(["a", "l", "p"]);
      expect(name(e, "a")).toBe("two");
      expect(equal(app, e, ends[0])).toBe(true);
      const again = merged(app, e, merged(app, V[2], V[0], NOW + 9).version, NOW + 99);
      expect([equal(app, again.version, e), again.asks]).toEqual([true, []]);
    }
  });
  it("what is on one device's screen is nobody's edit", () => {
    const { version, asks } = join(noted(app, start, { ...(start.data as object), draft: { name: "ha" } }, { at: NOW + 1, writer: "phone01", device: "p" }), noted(app, start, { ...(start.data as object), draft: { name: "ho" } }, { at: NOW + 2, writer: "tablet1", device: "t" }));
    expect((version.data as { draft: unknown }).draft).toEqual({ name: "ha" });
    expect(asks).toEqual([]);
  });
  it("a browser that is opened hundreds of times doesn't make it grow, and nothing is lost by that", () => {
    let v = start;
    for (let i = 0; i < 300; i++) v = noted(app, v, { habits: set("a", `n${i}`)(list(v)) }, { at: NOW + i, writer: `r${String(i).padStart(6, "0")}`, device: "browser" });
    expect(Object.keys(v.seen)).toHaveLength(20);
    const { version, asks } = join(v, edit(start, "phone01", 400, add("p")));
    expect([name(version, "a"), ids(version), asks]).toEqual(["n299", ["a", "b", "p"], []]);
    expect(equal(app, merged(app, version, v, NOW + 1e6).version, version)).toBe(true); // at rest
  });
  it("one browser alone, 25 starts, the same line edited in each: another device's older state brings no question", () => {
    const seenBy: Version[] = [start];
    for (let i = 0; i < 25; i++) seenBy.push(noted(app, seenBy.at(-1)!, { habits: set("a", `n${i}`)(list(seenBy.at(-1)!)) }, { at: NOW + i, writer: `r${String(i).padStart(6, "0")}`, device: "browser" }));
    for (const [n, had] of seenBy.entries()) for (const it of [had, edit(had, "phone01", 400, add("p"))]) { // as that device last had it, and with an entry of its own
      const { version, asks } = join(seenBy.at(-1)!, it);
      expect([n, asks, name(version, "a")]).toEqual([n, [], "n24"]);
    }
  });
  it("two tabs, or two browsers copied from one profile: the same line changed in both is asked, everything else stays", () => {
    const tab = (writer: string, at: number, f: (l: Row[]) => Row[]) => noted(app, start, { habits: f(list(start)) }, { at: NOW + at, writer, device: "browser" });
    const { version, asks } = join(tab("tab0001", 1, (l) => add("one")(set("a", "Walk")(l))), tab("tab0002", 2, (l) => add("two")(set("a", "Swim")(l))));
    expect([ids(version), name(version, "a"), asks.map((c) => [c.other, c.keep])]).toEqual([["a", "b", "one", "two"], "Swim", [["Walk", "Swim"]]]);
  });
  it("which tab is shown and what is half typed is no edit; a running timer and any entry is", () => {
    const was = { habits: [{ id: "a", name: "Run" }], ui: { tab: "day" } };
    const only = (now: object) => screenOnly(app, was, { ...was, ...now });
    expect([only({}), only({ ui: { tab: "stats" } }), only({ draft: { name: "ha" }, view: { x: 1 } }), only({ ui: { tab: "day", t0: 5 } }), only({ habits: [] }), only({ stats: { best: 3 } })]).toEqual([true, true, true, false, false, false]);
  });
  it("a device whose clock is years ahead: nothing it made is lost, and an edit made over it stands", () => {
    const far = edit(start, "phone01", 5e11, (l) => add("p")(set("a", "Walk")(l))), { version, asks } = join(far, edit(start, "tablet1", 2, (l) => add("t")(set("b", "Write")(l))));
    expect([ids(version), name(version, "a"), name(version, "b"), asks]).toEqual([["a", "b", "p", "t"], "Walk", "Write", []]);
    expect(name(join(edit(far, "tablet1", 3, set("a", "Swim")), far).version, "a")).toBe("Swim");
  });

});
