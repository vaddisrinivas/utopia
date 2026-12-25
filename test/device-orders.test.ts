// @no-shell
// Which order between one's own devices counts (ADR 0172). Only calculated here: no relay, no clock.
import { describe, expect, it, vi } from "vitest";
import { keygen } from "@utopia/spec/sign";
import { answerWith, judge, lastWord, mayOrder, nextOrder, readEntries, settled, shown, turn, wordIn, type Order, type What } from "@utopia/device/orders";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 }); // in-memory, but slow on a busy Mac: every restart loads the app again

const people = Object.fromEntries(["A", "B", "C", "D"].map((id) => [id, keygen()]));
const cards = (ids = "ABCD") => new Map([...ids].map((id) => [id, { name: id, sign: people[id]!.key }]));
const on = (ids = "ABCD") => (id: string) => ids.includes(id);
let clock = 0;
const give = (by: string, to: string, what: What, all: Order[], more: Partial<Order> = {}) => nextOrder(all, { by: { id: by, name: by }, to, what, at: ++clock, ...more }, 0, people[by]!.secret);
const none = { question: false, no: {}, unlock: true, only: false, seen: 0 };
const at = (me: string, orders: Order[], more: object = {}, ids = "ABCD") => turn({ me, orders, answers: [], listed: on(ids), ...none, ...more });
const mixes = <T,>(x: T[]): T[][] => (x.length < 2 ? [x] : x.flatMap((y, i) => mixes([...x.slice(0, i), ...x.slice(i + 1)]).map((z) => [y, ...z])));

describe("which order counts", () => {
  it("lock, unlock, lock again: the same in every order of arrival, and a repeat changes nothing", () => {
    const l = give("A", "B", "lock", []), u = give("C", "B", "unlock", [l]), l2 = give("A", "B", "lock", [l, u]);
    for (const all of mixes([l, u])) expect(at("B", all).do).toBe("open");
    for (const all of mixes([l, u, l2])) expect(at("B", all)).toMatchObject({ do: "lock", order: { id: l2.id } });
    expect(at("B", readEntries([l, u, l, l], cards()).orders).do).toBe("open");
  });
  it("a lock and an unlock that don't know each other: locked", () => {
    const l = give("A", "B", "lock", []), l2 = give("A", "B", "lock", [l]), u = give("C", "B", "unlock", [l]);
    expect(at("B", [l, l2, u]).do).toBe("lock");
  });
  it("a removed giver counts for nothing", () => expect(at("B", [give("A", "B", "erase", [])], {}, "BCD").do).toBe("open"));
  it("a locked device can't answer back, with what it knows or with an empty list", () => {
    const l = give("A", "B", "lock", []), knowing = give("B", "A", "lock", [l]), silent = give("B", "A", "lock", []);
    expect(at("A", [l, knowing]).do).toBe("open");
    expect(at("B", [l, knowing]).do).toBe("lock");
    expect(at("A", [l, silent]).do).toBe("open");
  });
  it("what was ordered before the giver was locked still counts", () => {
    const o = give("B", "C", "lock", []), l = give("A", "B", "lock", [o]);
    expect(at("C", [o, l]).do).toBe("lock");
  });
  it("two that lock each other, and three in a ring: nobody is locked, and both are told", () => {
    const a = give("A", "B", "lock", []), b = give("B", "A", "lock", []);
    expect(at("A", [a, b])).toEqual({ do: "open", both: ["B"] });
    expect(at("B", [a, b])).toEqual({ do: "open", both: ["A"] });
    const ring = [give("A", "B", "erase", []), give("B", "C", "erase", []), give("C", "A", "erase", [])];
    for (const x of "ABC") expect(at(x, ring).do).toBe("open");
  });
  it("a number no higher than what it knows doesn't count", () => {
    const l = give("A", "B", "lock", []), bad = give("C", "B", "unlock", [l], { n: 1 });
    expect(judge([l, bad], on()).counts(bad)).toBe(false);
    expect(at("B", [l, bad]).do).toBe("lock");
  });
  it("an unlock by a locked device opens nothing, and nobody orders themselves", () => {
    const l = give("A", "B", "lock", []), k = give("A", "C", "lock", [l]), u = give("C", "B", "unlock", [l, k]), self = give("B", "B", "unlock", [l]);
    expect(at("B", [l, k, u, self]).do).toBe("lock");
    expect(mayOrder("B", "B", [], on())).toBe("self");
    expect(mayOrder("C", "B", [l, k], on())).toBe("locked");
    expect(mayOrder("A", "B", [l, k], on())).toBe("");
  });
});

describe("what comes from the relay", () => {
  const l = give("A", "B", "lock", []);
  it("only what a listed device signed is an order", () => {
    const forged = { ...l, to: "C" }, foreign = nextOrder([], { by: { id: "A", name: "A" }, to: "B", what: "erase", at: 1 }, 0, keygen().secret);
    const got = readEntries([null, 7, {}, { v: 1, signature: "x" }, forged, foreign, { ...l, extra: 1 }, l], cards());
    expect(got.orders).toEqual([l]);
    expect(readEntries([l], cards("BCD")).orders).toEqual([]);
  });
  it("an answer counts only from the one the order is for, the newest one", () => {
    const mine = answerWith([], l, { did: "locked" }, "B", people.B!.secret, 1), later = answerWith([mine], l, { did: "opened" }, "B", people.B!.secret, 2), wrong = answerWith([], l, { did: "opened" }, "C", people.C!.secret, 3);
    expect(readEntries([l, later, mine, wrong], cards()).answers).toEqual([later]);
  });
  it("twenty orders of one device at most: a thief can't fill the list", () => {
    let all: Order[] = [];
    for (let i = 0; i < 60; i++) all = [...all, give("D", "C", "lock", all)];
    const got = readEntries([...all, l], cards()).orders;
    expect(got.filter((o) => o.by.id === "D")).toHaveLength(20);
    expect(got).toContainEqual(l);
  });
});

describe("an erase", () => {
  it("goes ahead without a second yes when nothing is open here", () => expect(at("B", [give("A", "B", "erase", [])]).do).toBe("erase"));
  it("only locks while an order of its own is unanswered that the giver didn't know; ordering again confirms it", () => {
    const own = give("B", "C", "lock", []), e = give("A", "B", "erase", []);
    expect(at("B", [own, e]).do).toBe("confirm");
    expect(at("B", [own, e], { answers: [answerWith([], own, { did: "locked" }, "C", people.C!.secret, 1)] }).do).toBe("erase");
    expect(at("B", [own, e, give("A", "B", "erase", [own, e])]).do).toBe("erase");
  });
  it("called off by an unlock that knows it, as long as it hasn't begun", () => { const e = give("A", "B", "erase", []); expect(at("B", [e, give("C", "B", "unlock", [e])]).do).toBe("open"); });
  it("with a device question open: locked, three seen days, then erased; No keeps it, but only while it is open", () => {
    const e = give("A", "B", "erase", []), q = { question: true };
    expect(at("B", [e], q)).toMatchObject({ do: "wait", days: 3 });
    expect(at("B", [e], { ...q, seen: 2 })).toMatchObject({ do: "wait", days: 1 });
    expect(at("B", [e], { ...q, seen: 3 }).do).toBe("erase");
    expect(at("B", [e], { ...q, seen: 9, unlock: false })).toMatchObject({ do: "stay", why: "unlock" });
    expect(at("B", [e], { ...q, seen: 9, only: true })).toMatchObject({ do: "stay", why: "only" });
    expect(at("B", [e], { ...q, seen: 9, no: { A: e.n } }).do).toBe("open");
    expect(at("B", [e], { no: { A: e.n } }).do).toBe("erase");
    expect(at("B", [e, give("A", "B", "erase", [e])], { ...q, no: { A: e.n } }).do).toBe("wait");
  });
});

describe("what the giver reads", () => {
  it("erased with the system's search unanswered: the giver learns it, and the word stays a signed \"erased\" for a reader that doesn't know the field", () => {
    const e = give("A", "B", "erase", []), last = keygen(), a = answerWith([], e, { did: "erasing", box: { key: "0".repeat(64), sign: last.key } }, "B", people.B!.secret, 2);
    const word = wordIn(lastWord(last.secret, { order: e.id, at: 3, did: "erased", searchUnconfirmed: true }), a);
    expect(shown("B", [e], [a], on(), word && { [e.id]: word })).toMatchObject({ did: "erased", searchUnconfirmed: true });
  });
  it("never more than the device said itself", () => {
    const e = give("A", "B", "erase", []), say = (x: object) => shown("B", [e], [answerWith([], e, { did: "waits", ...x } as never, "B", people.B!.secret, 1)], on());
    expect(shown("B", [e], [], on())).toMatchObject({ what: "erase", did: "" });
    expect(say({ days: 2 })).toMatchObject({ did: "waits", days: 2 });
    const last = keygen(), a = answerWith([], e, { did: "erasing", box: { key: "0".repeat(64), sign: last.key } }, "B", people.B!.secret, 2), end = (x: object) => lastWord(last.secret, { order: e.id, at: 3, ...x } as never);
    const reads = (word: unknown) => { const s = wordIn(word, a); return shown("B", [e], [a], on(), s && { [e.id]: s })?.did; };
    expect(readEntries([e, a], cards()).answers).toEqual([a]);
    expect(reads(undefined)).toBe("erasing");
    expect(reads(end({ did: "left", left: ["keys"] }))).toBe("left");
    expect(reads(end({ did: "erased" }))).toBe("erased");
    expect(reads({ ...end({ did: "left" }), did: "erased" })).toBe("erasing");
    expect(reads(lastWord(keygen().secret, { order: e.id, at: 3, did: "erased" }))).toBe("erasing");
    expect(shown("C", [e], [], on())).toBeUndefined();
  });
});

const rand = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
/** Devices that order each other at random, each knowing only part. */
function history(r: () => number, ids: string[], length: number) {
  const all: Order[] = [], pick = () => ids[Math.floor(r() * ids.length)]!;
  for (let i = 0; i < length; i++) {
    const by = pick(), to = pick();
    if (by !== to) all.push(give(by, to, (["lock", "erase", "unlock"] as const)[Math.floor(r() * 3)]!, all.filter((o) => o.by.id === by || r() < 0.6)));
  }
  return all;
}
describe("one own device always stays usable", () => {
  it("in 1500 random histories, when all see the same", () => {
    const r = rand(5);
    for (let i = 0; i < 1500; i++) {
      const ids = ["A", "B", "C", "D"].slice(0, 2 + (i % 3)), all = history(r, ids, 2 + (i % 7));
      expect(ids.some((x) => at(x, all).do === "open"), JSON.stringify(all.map((o) => [o.by.id, o.what, o.to, o.n]))).toBe(true);
    }
  }, 240_000);
  it("and one is never erased, when the relay shows each a different part", () => {
    const r = rand(9);
    for (let i = 0; i < 1500; i++) {
      const ids = ["A", "B", "C", "D"].slice(0, 2 + (i % 3)), all = history(r, ids, 2 + (i % 6)), left = new Set(ids), mine = Object.fromEntries(ids.map((x) => [x, all.filter((o) => o.by.id === x)]));
      for (let step = 0; step < 14; step++) {
        const x = [...left][Math.floor(r() * left.size)]!;
        for (const o of all) if (r() < 0.4 && !mine[x]!.includes(o)) mine[x]!.push(o);
        const gone = all.filter((o) => !left.has(o.to) && o.what === "erase").map((o) => answerWith([], o, { did: "erasing", box: { key: "0".repeat(64), sign: "0".repeat(64) } }, o.to, people[o.to]!.secret, 1));
        if (at(x, mine[x]!, { answers: r() < 0.5 ? gone : [] }).do === "erase") left.delete(x);
      }
      expect(left.size, JSON.stringify(all.map((o) => [o.by.id, o.what, o.to, o.n]))).toBeGreaterThan(0);
    }
  }, 240_000);
});

describe("what is over can go", () => {
  it("after many locks and unlocks only what still matters stays, and nothing is judged differently", () => {
    let all: Order[] = [];
    for (let i = 0; i < 12; i++) all = [...all, give("A", "B", i % 2 ? "unlock" : "lock", all)];
    const lock = give("A", "C", "lock", all), full = [...all, lock], gone = settled(full, [], on());
    const left = full.filter((o) => !gone.has(o.id));
    expect(left).toContainEqual(lock);
    expect(left.length).toBeLessThan(4);
    for (const x of "ABC") expect(at(x, left).do).toBe(at(x, full).do);
  });
  it("a lock in force and an erase nobody confirmed never go; in random histories every device stays as it is", () => {
    const r = rand(3);
    for (let i = 0; i < 300; i++) {
      const ids = ["A", "B", "C"], all = history(r, ids, 14), gone = settled(all, [], on(), 0), left = all.filter((o) => !gone.has(o.id));
      for (const x of ids) expect(at(x, left).do).toBe(at(x, all).do);
    }
  }, 240_000);
});
