import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { acked, appLetters, assemble, LETTER, mergeData, outLetters, outbox, patched, diff, readSync, syncLetter, syncStatus, takeData, wipes } from "@utopia/runtime/watchSync";
import { fromWatch, toWatch } from "@utopia/device/watchsync";

/** ADR 0074, ADR 0069: how a watch and its phone join an app's data, queue what is unsent, and carry an app file in parts. */
const row = (id: string, o: object = {}) => ({ id, name: id, done: false, streak: 0, ...o });
const kv = () => { const m: Record<string, string> = {}; return { get: (k: string) => m[k] ?? null, set: (k: string, v: string) => void (m[k] = v), m }; };

describe("mergeData: three-way, down to the cell", () => {
  const base = { habits: [row("a"), row("b")], goal: 3 };
  it("takes what only one side changed, field by field", () => {
    const mine = { ...base, habits: [row("a", { done: true }), row("b")] }, theirs = { ...base, habits: [row("a", { name: "Stretch" }), row("b", { streak: 4 })] };
    const r = mergeData(base, mine, theirs, "mine");
    expect(r.data.habits).toEqual([row("a", { done: true, name: "Stretch" }), row("b", { streak: 4 })]);
    expect(r.clashes).toEqual([]);
  });
  it("joins new rows by id and applies a delete only the other side made", () => {
    const mine = { ...base, habits: [row("a"), row("b"), row("m")] }, theirs = { ...base, habits: [row("a"), row("t")] }; // they deleted b and added t; I added m
    expect((mergeData(base, mine, theirs, "mine").data.habits as { id: string }[]).map((x) => x.id)).toEqual(["a", "m", "t"]);
  });
  it("keeps the deleter's edit apart: a row I changed that they deleted stays, as a clash", () => {
    const r = mergeData(base, { ...base, habits: [row("a", { done: true }), row("b")] }, { ...base, habits: [row("b")] }, "mine");
    expect(r.clashes).toEqual([{ path: ["habits", "a"], mine: row("a", { done: true }), theirs: undefined }]);
    expect((r.data.habits as { id: string }[]).map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("a cell both changed: the winner stands, the other value is returned, both ends end equal", () => {
    const mine = { ...base, goal: 5 }, theirs = { ...base, goal: 7 };
    const onPhone = mergeData(base, mine, theirs, "mine"), onWatch = mergeData(base, theirs, mine, "theirs");
    expect(onPhone.data.goal).toBe(5);
    expect(onWatch.data.goal).toBe(5);
    expect(onPhone.clashes).toEqual([{ path: ["goal"], mine: 5, theirs: 7 }]);
    expect(onWatch.clashes).toEqual([{ path: ["goal"], mine: 7, theirs: 5 }]);
    expect(onWatch.base.goal).toBe(5); // agreed now: a later edit of it is one side's change again
  });
  it("with no base, a cell both have and differ is a clash; a cell one lacks is taken", () => {
    const r = mergeData(undefined, { goal: 1, a: 1 }, { goal: 2, b: 2 }, "mine");
    expect(r.data).toEqual({ goal: 1, a: 1, b: 2 });
    expect(r.clashes).toHaveLength(1);
  });
  it("leaves a device's own `$` notes out", () => {
    const r = mergeData({}, { x: 1, $conflicts: [1] }, { x: 1, $conflicts: [2], y: 2 }, "mine");
    expect(r.data).toEqual({ x: 1, y: 2 });
  });
  it("a change only I made is not undone by their old copy (the agreement stays until they take it)", () => {
    const first = mergeData(base, { ...base, goal: 9 }, base, "mine");
    expect(first.data.goal).toBe(9);
    expect(first.base.goal).toBe(3);
    expect(mergeData(first.base, first.data, base, "mine").data.goal).toBe(9);
  });
});

describe("outbox: changes made while unpaired are sent later, none lost", () => {
  it("keeps an app until its change is sent; a newer change stays", () => {
    const s = kv(), o = outbox(s);
    o.mark("habits");
    const [[, n]] = o.pending();
    o.mark("habits"); // changed again while the first was being sent
    o.sent("habits", n);
    expect(o.pending()).toEqual([["habits", 2]]);
    o.sent("habits", 2);
    expect(outbox(s).pending()).toEqual([]);
  });
  it("survives a restart (it lives in the device's store)", () => {
    const s = kv();
    outbox(s).mark("todo");
    expect(outbox(s).pending()).toEqual([["todo", 1]]);
  });
});

describe("letters", () => {
  it("a sync letter carries the app's data without `$` keys but for the watch's clashes, and refuses what will not fit", () => {
    const l = syncLetter("habits", { habits: [row("a")], $version: 2, $conflicts: [1] })!;
    expect(readSync(l)).toEqual({ app: "habits", data: JSON.stringify({ habits: [row("a")], $conflicts: [1] }) });
    expect(syncLetter("habits", { big: "x".repeat(LETTER) })).toBeNull();
    expect(readSync('{"v":2,"t":"sync","app":"a","data":"{}"}')).toBeNull();
    expect(readSync("nope")).toBeNull();
  });
  it("an app file travels in parts, each under a letter, and comes back whole in any order", () => {
    const file = JSON.stringify({ utopia: { id: "x" }, text: '"quoted" '.repeat(2000) }), letters = appLetters("x", file)!, s = kv();
    expect(letters.length).toBeGreaterThan(3);
    expect(Math.max(...letters.map((l) => JSON.stringify(l).length))).toBeLessThanOrEqual(LETTER);
    const done = [...letters].reverse().map((l) => assemble(s, l));
    expect(done.filter(Boolean)).toEqual(["x"]);
    expect(s.m["pkg:x"]).toBe(file);
  });
  it("ignores a damaged or out-of-range part", () => {
    const s = kv();
    expect(assemble(s, "x")).toBeNull();
    expect(assemble(s, JSON.stringify({ v: 1, t: "app", id: "x", rev: "r", i: 5, n: 2, part: "p" }))).toBeNull();
    expect(assemble(s, JSON.stringify({ v: 1, t: "app", id: "x", rev: "r", i: 0, n: 1, part: "p" }))).toBeNull(); // the sum does not match
  });
});

describe("the phone's end", () => {
  const phone = (data: Record<string, unknown> | undefined) => {
    const s = kv(), saved: Record<string, unknown>[] = [], found: unknown[] = [], backups: number[] = [];
    let d = data;
    return { backups, io: { data: () => d, save: (_: string, x: Record<string, unknown>) => { d = x; saved.push(x); }, get: s.get, set: s.set, keep: (c: unknown[]) => void found.push(...c), backup: () => void backups.push(1) }, saved, found, now: () => d, s };
  };
  it("joins the watch's data into the phone's, and keeps the watch's value of a field both changed as an open conflict", async () => {
    const { fromWatch } = await import("@utopia/device/watchsync");
    const was = { habits: [row("a"), row("b")] }, p = phone(was);
    expect(fromWatch(p.io, "habits", JSON.stringify(was), 1)).toBe(false); // the first exchange: the same
    p.io.save("habits", { habits: [row("a", { name: "Run" }), row("b")] }); // the phone renames a
    expect(fromWatch(p.io, "habits", JSON.stringify({ habits: [row("a"), row("b", { done: true })] }), 1)).toBe(true); // the watch ticked b: joined, and the watch lacks the rename
    expect(p.now()).toEqual({ habits: [row("a", { name: "Run" }), row("b", { done: true })] });
    expect(fromWatch(p.io, "habits", JSON.stringify({ habits: [row("a", { name: "Walk" }), row("b", { done: true })] }), 7)).toBe(true); // both renamed a
    expect(p.now()).toMatchObject({ habits: [{ id: "a", name: "Run" }, {}] });
    expect(p.found).toMatchObject([{ app: "habits", path: "habits/habits/a/name", other: "Walk", keep: "Run", gone: false, at: 7, row: '["data","habits","habits",["a"]]', cell: "name" }]); // at its cell, so either can be picked
  });
  it("asks about a clash again when it couldn't be kept: the watch's words aren't lost", async () => {
    const { fromWatch } = await import("@utopia/device/watchsync");
    const p = phone({ habits: [row("a")] }), keep = p.io.keep, walk = JSON.stringify({ habits: [row("a", { name: "Walk" })] });
    fromWatch(p.io, "habits", JSON.stringify({ habits: [row("a")] }), 1);
    p.io.save("habits", { habits: [row("a", { name: "Run" })] });
    p.io.keep = () => { throw new Error("full"); };
    expect(() => fromWatch(p.io, "habits", walk, 2)).toThrow("full");
    p.io.keep = keep;
    fromWatch(p.io, "habits", walk, 3); // the letter comes again
    expect(p.found).toMatchObject([{ path: "habits/habits/a/name", other: "Walk", keep: "Run" }]);
  });
  it("keeps a copy before the watch empties a table, so it can be restored", async () => {
    const { fromWatch } = await import("@utopia/device/watchsync");
    const was = { habits: [row("a"), row("b")] }, p = phone(was);
    fromWatch(p.io, "habits", JSON.stringify(was), 1);
    fromWatch(p.io, "habits", JSON.stringify({ habits: [] }), 2); // the watch deleted both
    expect(p.now()).toEqual({ habits: [] });
    expect(p.backups).toHaveLength(1);
  });
  it("ignores a letter for an app the phone has no data for, and damaged text", async () => {
    const { fromWatch } = await import("@utopia/device/watchsync");
    const p = phone(undefined);
    expect(fromWatch(p.io, "x", "{}")).toBe(false);
    expect(fromWatch(phone({ a: 1 }).io, "x", "nope")).toBe(false);
  });
  it("delivers an app file once per version", async () => {
    const { toDeliver } = await import("@utopia/device/watchsync");
    const a = { id: "x", file: JSON.stringify({ n: 1 }) };
    const first = toDeliver({}, [a]);
    expect(first.map((d) => d[0])).toEqual(["x"]);
    expect(toDeliver({ x: first[0][1] }, [a])).toEqual([]);
    expect(toDeliver({ x: first[0][1] }, [{ id: "x", file: JSON.stringify({ n: 2 }) }])).toHaveLength(1);
    expect(toDeliver({}, [{ id: "big", file: "x".repeat(300_000) }])).toEqual([]); // too many parts for a wrist
  });
});

describe("data too big for one letter", () => {
  // a 100 KB app: 600 rows, each with a note
  const big = (n = 600) => ({ items: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, note: "n".repeat(120), done: false })) });
  const sizeOf = (o: unknown) => JSON.stringify(o).length;

  it("diffs and patches changed cells only", () => {
    const a = big(5), b = JSON.parse(JSON.stringify(a));
    b.items[2].done = true; b.items.push({ id: "new", name: "x" }); b.items.splice(0, 1);
    const d = diff(a, b);
    expect(d).toEqual([[["items", "r0"]], [["items", "r2", "done"], true], [["items", "new"], { id: "new", name: "x" }]]);
    expect(JSON.stringify(patched(a, d))).toBe(JSON.stringify({ items: [...a.items.slice(1).map((r, i) => (i === 1 ? { ...r, done: true } : r)), { id: "new", name: "x" }] }));
  });

  it("syncs a 100 KB app's data both ways: parts, reassembled, acknowledged, and only the changed cells after the first", () => {
    expect(sizeOf(big())).toBeGreaterThan(100_000);
    const W = kv(), P = kv(), wq = outbox(W), pq = outbox(P);
    const send = (letters: string[], to: ReturnType<typeof kv>, base: unknown) => letters.map((l) => takeData(to, l, base)).find(Boolean) ?? null;
    // first send, watch to phone: everything (no agreement yet)
    let watch = big(), phoneBase: unknown = null, watchBase: unknown = null;
    wq.mark("x");
    const first = outLetters(W, "x", watch, watchBase, 1);
    expect(first.length).toBeGreaterThan(20);
    expect(Math.max(...first.map((l) => JSON.stringify(l).length))).toBeLessThanOrEqual(LETTER);
    expect(syncStatus(W, wq, "x")).toBe("Syncing…"); // parts out, no ack yet: never silent
    const got = send([...first].reverse().slice(0, 5), P, phoneBase); // a drop: only some arrive
    expect(got).toBeNull();
    const done = send(first, P, phoneBase)!; // resent in full: the parts kept from before finish it
    expect(JSON.parse(done.theirs!)).toEqual(watch);
    const m = mergeData(phoneBase, {}, JSON.parse(done.theirs!), "mine");
    let phone = m.data as ReturnType<typeof big>; phoneBase = m.base;
    expect(acked(W, wq, done.ack)).toBe(true);
    watchBase = watch;
    expect(wq.pending()).toEqual([]);
    expect(syncStatus(W, wq, "x")).toBe("");
    expect(send(first, P, phoneBase)!.theirs).toBeNull(); // a resend after the ack changes nothing and is acknowledged again

    // the phone changes two cells and adds a row: only those go back
    phone = { items: phone.items.map((r) => (r.id === "r7" ? { ...r, done: true } : r)).concat([{ id: "p1", name: "From phone", note: "", done: false }]) };
    pq.mark("x");
    const back = outLetters(P, "x", phone, phoneBase, 1);
    expect(back.length).toBeLessThan(3); // two cells, not 100 KB
    expect(syncStatus(P, pq, "x")).toBe("Syncing…");
    const got2 = send(back, W, watchBase)!;
    const merged = mergeData(watchBase, watch, JSON.parse(got2.theirs!), "theirs");
    watch = merged.data as typeof watch;
    expect(watch.items.find((r) => r.id === "r7")!.done).toBe(true);
    expect(watch.items.some((r) => r.id === "p1")).toBe(true);
    expect(watch.items).toHaveLength(601);
    expect(acked(P, pq, got2.ack)).toBe(true);
    expect(pq.pending()).toEqual([]);
  });

  it("an app full of emoji arrives whole in a store that keeps UTF-8, wherever the parts are cut", () => {
    const P = kv(), utf8 = { ...P, get: P.get, set: (k: string, v: string) => P.set(k, Buffer.from(v, "utf8").toString("utf8")) };
    for (const lead of ["", "a"]) {
      const file = JSON.stringify({ name: lead + "🏃".repeat(6000) }), parts = appLetters(`x${lead}`, file)!;
      expect(parts.length).toBeGreaterThan(3);
      expect(parts.map((l) => assemble(utf8, l)).at(-1)).toBe(`x${lead}`);
      expect(P.get(`pkg:x${lead}`)).toBe(file);
    }
  });

  it("when the receiver's agreement differs it says so, and the sender then sends everything", () => {
    const W = kv(), P = kv(), q = outbox(W);
    q.mark("x");
    const sender = big(), base = { items: sender.items.slice(0, 300) };
    const data = { items: sender.items.map((r) => (r.id === "r1" ? { ...r, done: true } : r)) };
    const patch = outLetters(W, "x", data, base, 1);
    const got = patch.map((l) => takeData(P, l, { items: [] })).find(Boolean)!; // the receiver's agreement is another
    expect(got.theirs).toBeNull();
    expect(JSON.parse(got.ack).ok).toBe(false);
    acked(W, q, got.ack);
    expect(q.pending()).toHaveLength(1); // still queued
    const all = outLetters(W, "x", data, base, 1);
    expect(all.length).toBeGreaterThan(patch.length);
    expect(JSON.parse(all.map((l) => takeData(P, l, { items: [] })).find(Boolean)!.theirs!)).toEqual(data);
  });

  it("notes a whole table taken away, so it can be kept first", () => {
    expect(wipes({ items: [{ id: 1 }], n: 1 }, { items: [], n: 1 })).toBe(true);
    expect(wipes({ items: [{ id: 1 }] }, { items: [{ id: 1 }] })).toBe(false);
    expect(wipes({ items: [] }, { items: [] })).toBe(false);
  });
});

describe("mergeData: a delete against an edit", () => {
  it("keeps the edit on both ends, whichever deleted, and says so", () => {
    const base = { l: [row("a"), row("b")] }, gone = { l: [row("b")] }, edited = { l: [row("a", { done: true }), row("b")] };
    for (const [phone, watch] of [[gone, edited], [edited, gone]]) {
      const p = mergeData(base, phone, watch, "mine"), w = mergeData(base, watch, phone, "theirs");
      for (const x of [p, w]) { expect(x.data.l).toEqual(expect.arrayContaining(edited.l)); expect(x.clashes).toHaveLength(1); }
      const later = mergeData(p.base, p.data, watch, "mine"); // the other end has not moved: still not a delete
      expect(later.data.l).toEqual(expect.arrayContaining(edited.l));
    }
  });
});

describe("mergeData: lists that repeat an id lose no row", () => {
  const r = (id: string | number, n?: string) => ({ id, n });
  const both = (b: unknown, m: unknown[], t: unknown[]) => {
    const phone = mergeData({ l: b }, { l: m }, { l: t }, "mine"), watch = mergeData({ l: b }, { l: t }, { l: m }, "theirs");
    expect(watch.data).toEqual(phone.data);
    const again = mergeData(phone.base, phone.data, phone.data, "mine");
    expect(again).toMatchObject({ data: phone.data, clashes: [] });
    return phone;
  };
  const held = (x: ReturnType<typeof mergeData>) => JSON.stringify([x.data, x.clashes]);
  const two = [r("a", "one"), r("a", "two")];
  it.each([
    ["both sides, both add", two, [...two, r("b")], [...two, r("c")]],
    ["one side only", [r("a", "one")], two, [r("a", "one"), r("c")]],
    ["in the base only", two, [r("a", "two"), r("b")], [r("a", "one"), r("c")]],
    ["one copy edited", two, [r("a", "edited"), r("a", "two")], [...two, r("c")]],
    ["one copy deleted", two, [r("a", "two"), r("b")], [...two, r("c")]],
    ["1 and \"1\"", [r(1, "one"), r("1", "two")], [r(1, "one"), r("1", "two"), r("b")], [r(1, "edited"), r("1", "two")]],
    ["a row without an id", two, [...two, { n: "bare" }], [...two, r("c")]],
  ])("%s", (_name, b, m, t) => {
    const x = both(b, m, t), seen = held(x), was = b.map((v) => JSON.stringify(v));
    for (const row of [...m, ...t]) if (!was.includes(JSON.stringify(row)) || (m.some((v) => JSON.stringify(v) === JSON.stringify(row)) && t.some((v) => JSON.stringify(v) === JSON.stringify(row)))) expect(seen).toContain(JSON.stringify(row));
  });
  it("any lists, repeated ids allowed: nothing new or still held by both is lost, and both ends agree", () => {
    const row = fc.record({ id: fc.constantFrom<string | number>("a", "b", 1, "1"), n: fc.constantFrom("x", "y", "z") }), list = fc.array(row, { maxLength: 4 });
    const key = (v: unknown) => JSON.stringify(v), sorted = (v: unknown) => (v as unknown[]).map(key).sort();
    fc.assert(fc.property(list, list, list, (b, m, t) => {
      const phone = mergeData({ l: b }, { l: m }, { l: t }, "mine"), watch = mergeData({ l: b }, { l: t }, { l: m }, "theirs");
      expect(sorted(watch.data.l)).toEqual(sorted(phone.data.l));
      const rows: string[] = [], walk = (v: unknown) => { if (v && typeof v === "object") { if ("id" in v) rows.push(key(v)); Object.values(v).forEach(walk); } };
      walk(phone.data); walk(phone.clashes);
      for (const c of phone.clashes) if (c.path.length === 3) for (const n of [c.mine, c.theirs]) rows.push(key({ id: c.path[1], n }), key({ id: Number(c.path[1]), n })); // two edits of one cell of one row
      const ms = m.map(key), ts = t.map(key), bs = b.map(key);
      for (const x of [...ms, ...ts]) if (!bs.includes(x) || (ms.includes(x) && ts.includes(x))) expect(rows).toContain(x);
    }), { numRuns: 2000 });
  });
});

describe("sample rows and the watch", () => {
  const sample = { id: "s1", text: "Sample", $demo: true }, mine = { id: "a", text: "milk" };
  const io = (data: Record<string, unknown>) => {
    const kv = new Map<string, string>(), box = { data };
    return { box, data: () => box.data, save: (_a: string, d: Record<string, unknown>) => void (box.data = d), get: (k: string) => kv.get(k) ?? null, set: (k: string, v: string) => void kv.set(k, v), backup: () => undefined, keep: () => undefined };
  };
  it("are never sent, and stay on the phone when the watch answers without them", () => {
    const phone = io({ list: [sample, mine] });
    expect(toWatch(phone, "todo", 1)!.letters.join("")).not.toContain("Sample");
    fromWatch(phone, "todo", JSON.stringify({ list: [mine, { id: "w", text: "eggs" }] }));
    fromWatch(phone, "todo", JSON.stringify({ list: [mine, { id: "w", text: "eggs" }, sample] }));
    expect((phone.box.data.list as { id: string }[]).map((r) => r.id)).toEqual(["s1", "a", "w"]);
  });
});
