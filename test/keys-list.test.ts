// @no-shell
// The rule for the device list (ADR 0168), as calculations only: who is on it, what a removal made elsewhere asks, who goes along, what an erase order does.
import { describe, expect, it } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex as hex } from "@noble/hashes/utils.js";
import { shaHex } from "@utopia/util/hash";
import { answeredFor, behind, EMPTY, eraseStep, first, goesAlong, goneIn, hashOf, idOf, links, list, mark, questions, removal, shaped, signed, take, tops, type Answer, type Book, type Card, type Here, type Link, type Note, type Removal } from "@utopia/sync/members";

const T = 1_800_000_000_000, DAY = 864e5, K = new Uint8Array(32).fill(7);
type Who = Card & { secret: string };
const who = (name: string, rec?: true): Who => { const secret = shaHex(`secret ${name}`), pub = shaHex(`pub ${name}`), sign = hex(ed25519.getPublicKey(Uint8Array.from(Buffer.from(secret, "hex")))); return { id: idOf(pub, sign), name, pub, sign, secret, ...(rec && { rec }) }; };
const card = ({ secret: _s, ...c }: Who): Card => c;
const lets = (by: Who, d: Who, at = T): Note => signed<Note>(by.secret, { kind: d.rec ? "rec" : "in", by: by.id, at, card: card(d) } as never);
const outs = (by: Who, gone: Who[], stay: Who[], on: string[] = [], at = T): Removal => signed<Removal>(by.secret, { kind: "out", by: by.id, at, gone: gone.map((g) => g.id), stay: stay.map(card), on, ends: [] });
const book = (b: Partial<Book>): Book => ({ ...EMPTY, ...b });
const names = (b: Book, f: string[] = []) => [...list(b, f).values()].map((d) => d.name).sort();
const mac = who("Mac"), phone = who("Phone"), tablet = who("Tablet"), laptop = who("Laptop"), mole = who("Mole"), helper = who("Helper");
/** The Mac made the list and let the phone and the tablet in. */
const base = (more: Partial<Book> = {}) => book({ ...more, first: [first(K, card(mac), T)], notes: [lets(mac, phone), lets(mac, tablet), ...(more.notes ?? [])] });
const shuffled = <V,>(a: V[], rnd: () => number) => a.map((v) => [rnd(), v] as const).sort((x, y) => x[0] - y[0]).map(([, v]) => v);
const random = (n: number) => () => ((n = (n * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

describe("who is on the list", () => {
  it("N1 a removed device stays out, whatever note or stays-list names it", () => {
    const r1 = outs(mac, [phone], [mac, tablet]), r2 = outs(tablet, [laptop], [mac, tablet, phone]), b = base({ notes: [lets(tablet, phone, T + 9)], outs: [r1, r2] });
    expect(names(b, [hashOf(r1)])).toEqual(["Mac", "Tablet"]);
    expect(names(b, [r1, r2].map(hashOf))).toEqual(["Mac", "Tablet"]);
  });
  it("N2 an entry only the content key proves counts until the first removal, never after", () => {
    const late = first(K, card(mole), T), r = outs(mac, [phone], [mac, tablet]), b = base({ outs: [r] });
    expect(names(take(b, book({ first: [late] }), [], K))).toContain("Mole");
    expect(names(take(b, book({ first: [late] }), [hashOf(r)], K), [hashOf(r)])).toEqual(["Mac", "Tablet"]);
    expect(names(take(b, book({ first: [{ ...late, mac: "00" }] }), [], K))).not.toContain("Mole");
  });
  it("N3 two that let each other in don't hold each other up", () => {
    const r = outs(mac, [phone], [mac, tablet]), b = base({ notes: [lets(phone, mole), lets(mole, helper), lets(helper, mole)], outs: [r] });
    expect(names(b)).toContain("Helper");
    expect(names(b, [hashOf(r)])).toEqual(["Mac", "Tablet"]);
  });
  it("N4 of one signer 50 are taken in, never one that is here dropped; what counts for nobody can go", () => {
    const many = Array.from({ length: 70 }, (_, i) => lets(phone, who(`m${i}`))), had = base({ notes: [lets(phone, laptop)] }), full = take(had, book({ notes: many }), []);
    expect(full.notes.filter((n) => n.by === phone.id)).toHaveLength(50);
    expect(names(full)).toContain("Laptop");
    const r = outs(mac, [phone], [mac, tablet, laptop]), after = take({ ...full, outs: [r] }, EMPTY, [hashOf(r)]);
    expect(after.notes.filter((n) => n.by === phone.id)).toEqual([]);
    expect(names(after, [hashOf(r)])).toEqual(names({ ...full, outs: [r] }, [hashOf(r)]));
    expect(names(after, [hashOf(r)])).toEqual(["Laptop", "Mac", "Tablet"]);
  });
  it("two sides that only added are one list, also while an inviter is away", () => {
    const here = base({ notes: [lets(mac, laptop)] }), there = base({ notes: [lets(tablet, helper)] });
    expect(names(take(here, there, [], K))).toEqual(names(take(there, here, [], K)));
    expect(names(take(here, there, [], K))).toEqual(["Helper", "Laptop", "Mac", "Phone", "Tablet"]);
  });
  it("a note nobody listed signed, or one that was changed, counts for nobody", () => {
    const n = lets(mac, laptop);
    expect(names(take(base(), book({ notes: [lets(mole, helper), { ...n, at: T + 1 }] }), []))).toEqual(["Mac", "Phone", "Tablet"]);
  });
  it("the same notes and removals give the same list, in whatever order they came and whatever was cleared away", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rnd = random(seed), all = Array.from({ length: 7 }, (_, i) => who(`d${i}`)), pick = () => all[Math.floor(rnd() * all.length)]!;
      const notes = Array.from({ length: 9 }, () => lets(pick(), pick())), rs = Array.from({ length: 3 }, () => outs(pick(), [pick()], [pick(), pick()])), start = first(K, card(all[0]!), T);
      const f = rs.filter(() => rnd() < 0.6).map(hashOf), whole = book({ first: [start], notes, outs: rs }), want = names(whole, f);
      expect(names(book({ first: [start], notes: shuffled(notes, rnd), outs: shuffled(rs, rnd) }), shuffled(f, rnd))).toEqual(want);
      const out = goneIn(whole, f);
      expect(names({ ...whole, notes: notes.filter((n) => !out.has(n.by) && !(n.kind !== "typed" && out.has(n.card.id))) }, f)).toEqual(want);
      let b = book({ first: [start], outs: rs });
      for (const n of [...shuffled(notes, rnd), ...shuffled(notes, rnd), ...notes, ...notes]) b = take(b, book({ notes: [n] }), f, K); // one at a time, each again as every round brings it
      for (let i = 0; i < 9; i++) b = take(b, book({ notes }), f, K);
      expect(names(b, f)).toEqual(want);
    }
  });
  it("malformed is as if not there", () => {
    expect(shaped({ first: 1, notes: [null, { kind: "in" }], outs: "x", links: [{ v: 1 }], here: {} })).toEqual(EMPTY);
    expect(shaped("junk")).toEqual(EMPTY);
    const taken = { ...lets(mac, laptop), card: { ...card(laptop), sign: mole.sign } };
    expect(shaped({ notes: [taken] }).notes).toEqual([]); // an id names its keys
  });
});

describe("a removal made elsewhere", () => {
  const r = outs(mac, [phone], [mac, tablet]);
  it("is a question on every device, also the removed one; followed, it is none", () => {
    const b = base({ outs: [r] });
    expect(questions(b, [], tablet.id).ask).toEqual([{ by: mac.id, name: "Mac", gone: [{ id: phone.id, name: "Phone" }], at: T, me: false, outs: [hashOf(r)] }]);
    expect(questions(b, [], phone.id).ask[0]!.me).toBe(true);
    expect(questions(b, [hashOf(r)], tablet.id)).toEqual({ ask: [], quiet: [] });
  });
  it("M2 of devices this one no longer lists asks nothing", () => {
    const again = outs(tablet, [phone], [mac, tablet]), b = base({ outs: [r, again] });
    expect(questions(b, [hashOf(r)], mac.id)).toEqual({ ask: [], quiet: [hashOf(again)] });
  });
  it("by a device removed here asks nothing, nor by one it let in", () => {
    const b = base({ notes: [lets(phone, mole)], outs: [r, outs(phone, [mac], [phone, tablet]), outs(mole, [tablet], [phone])] });
    expect(questions(b, [hashOf(r)], mac.id)).toEqual({ ask: [], quiet: [] });
  });
  it("M7 names who signed the removal, not who came first after the split", () => {
    const b = base({ notes: [lets(mac, laptop)], outs: [outs(phone, [mac], [phone, tablet])] });
    expect(questions(b, [], tablet.id).ask.map((q) => q.name)).toEqual(["Phone"]);
  });
  it("M8 a no counts for the signer whatever it or its helpers add; a yes for what was shown", () => {
    const one = outs(phone, [mac], [phone, tablet]), two = outs(phone, [tablet], [phone], [], T + 1), three = outs(mole, [mac], [phone]), b = base({ notes: [lets(phone, mole)], outs: [one, two, three] });
    expect(questions(b, [], tablet.id, [phone.id]).ask.every((q) => q.no)).toBe(true);
    const shown = questions(base({ outs: [one] }), [], tablet.id).ask[0]!.outs;
    expect(questions(base({ outs: [one, two] }), shown, tablet.id).ask).toHaveLength(1);
  });
  it("S8 two removals by one device are one question, and so is what one was made on", () => {
    const next = outs(mac, [laptop], [mac, tablet], [hashOf(r)]), b = base({ notes: [lets(mac, laptop)], outs: [r, next] });
    const { ask } = questions(b, [], tablet.id);
    expect(ask).toHaveLength(1);
    expect(ask[0]!.gone.map((g) => g.name).sort()).toEqual(["Laptop", "Phone"]);
    expect(ask[0]!.outs).toEqual([r, next].map(hashOf).sort());
  });
  it("made on one signed by a device that is out by now: following it follows both, so all end with the same key", () => {
    const old = outs(tablet, [laptop], [mac, phone, tablet]), now = outs(mac, [tablet], [mac, phone], [hashOf(old)]), late = base({ notes: [lets(mac, laptop)] });
    const b = take(late, book({ outs: [now, old] }), [], K), q = questions(b, [], phone.id).ask.find((x) => x.by === mac.id)!;
    expect(mark(q.outs)).toBe(mark([old, now].map(hashOf)));
    expect(tops(b, q.outs)).toEqual([hashOf(now)]);
  });
  it("M9 another own device answers for a runner only when it is known 14 days, has no part in it and there is one version", () => {
    const yes = (by: Who) => signed<Answer>(by.secret, { kind: "yes", by: by.id, at: T, for: helper.id, outs: [hashOf(r)] }), b = (by: Who, more: Removal[] = []) => base({ notes: [lets(mac, helper), lets(mac, laptop)], outs: [outs(mac, [phone], [mac, tablet]), ...more], yes: [yes(by)] });
    const saw = { [tablet.id]: T - 20 * DAY, [laptop.id]: T - DAY, [mac.id]: T - 20 * DAY, [phone.id]: T - 20 * DAY };
    expect(answeredFor(b(tablet), [], helper.id, saw, T)).toEqual([hashOf(r)]);
    for (const by of [laptop, mac, phone, mole]) expect(answeredFor(b(by), [], helper.id, saw, T)).toEqual([]);
    expect(answeredFor(b(tablet, [outs(phone, [mac], [phone])]), [], helper.id, saw, T)).toEqual([]);
  });
});

describe("making a removal", () => {
  const saw = { [phone.id]: T - 90 * DAY, [tablet.id]: T - 90 * DAY, [laptop.id]: T - 30 * DAY, [mole.id]: T - DAY };
  it("S10 whom the lost one let in within 14 days goes along; an older one is named and stays; never the device in hand", () => {
    const b = base({ notes: [lets(phone, laptop), lets(phone, mole), lets(mole, helper)] });
    expect(goesAlong(list(b, []), mac.id, [phone.id], saw, T).map((d) => [d.name, d.ticked])).toEqual([["Laptop", false], ["Mole", true], ["Helper", true]]);
    expect(removal(b, [], mac.id, [phone.id], saw, T).stay.map((c) => c.name)).toEqual(["Mac", "Tablet", "Laptop"]);
    expect(removal(b, [], tablet.id, [mac.id], {}, T).stay.map((c) => c.name)).toEqual(["Tablet"]);
  });
  it("S10 one that wasn't on the screen goes in the same step, ticked or not", () => {
    const b = base({ notes: [lets(phone, laptop), lets(phone, mole)] }), cut = removal(b, [], mac.id, [phone.id], saw, T, [mac.id, phone.id, tablet.id, mole.id]);
    expect(cut.along.map((d) => d.name)).toEqual(["Laptop"]);
  });
  it("S12 the recovery key ends with a device that made it, knew it or typed it in, and one of unknown origin with any", () => {
    const rec = who("Recovery key", true), gone = (b: Book, id: string) => removal(b, [], mac.id, [id], saw, T).gone.includes(rec.id), typed = signed<Note>(phone.secret, { kind: "typed", by: phone.id, at: T, id: rec.id } as never);
    expect(gone(base({ notes: [lets(phone, rec)] }), phone.id)).toBe(true);
    expect(gone(base({ notes: [lets(mac, rec)] }), phone.id)).toBe(false);
    expect(gone(base({ notes: [lets(mac, rec), typed] }), phone.id)).toBe(true);
    expect(gone(base({ notes: [lets(mac, rec), lets(rec, laptop)] }), laptop.id)).toBe(true);
    const old = base();
    expect(gone({ ...old, first: [...old.first, first(K, card(rec), T)] }, phone.id)).toBe(true);
  });
  it("a recovery key lets a device in, and signs no key and no removal", () => {
    const rec = who("Recovery key", true), b = take(base({ notes: [lets(mac, rec)] }), book({ notes: [lets(rec, laptop), lets(rec, who("Second key", true))], outs: [outs(rec, [mac], [laptop])] }), []);
    expect(names(b)).toEqual(["Laptop", "Mac", "Phone", "Recovery key", "Tablet"]);
    expect(questions(b, [], tablet.id)).toEqual({ ask: [], quiet: [] });
  });
  it("two keys for the same removals: everyone takes the same one, and one of a removed device never", () => {
    const r = outs(mac, [phone], [mac, tablet]), f = [hashOf(r)], key = (by: Who, k: string) => signed<Link>(by.secret, { kind: "key", by: by.id, at: T, f: mark(f), k: shaHex(k) }), all = [key(mac, "a"), key(tablet, "b"), key(phone, "c")];
    const one = links(base({ outs: [r], links: all }), f, []), two = links(base({ outs: [r], links: [...all].reverse() }), f, []);
    expect(one).toEqual(two);
    expect(one).toHaveLength(2);
  });
  it("M12 names who hasn't said they follow", () => {
    const r = outs(mac, [phone], [mac, tablet, laptop]), f = [hashOf(r)], here = (by: Who, of: string[]) => signed<Here>(by.secret, { kind: "here", by: by.id, at: T, f: mark(of) });
    expect(behind(base({ notes: [lets(mac, laptop)], outs: [r], here: [here(tablet, f), here(laptop, [])] }), f, mac.id).map((d) => [d.name, d.at])).toEqual([["Laptop", T]]);
  });
});

it("S15 an erase order: locks, waits three days this device was on, and stays locked where nobody could have said no or the only copy may be", () => {
  const o = { listed: true, no: false, unlock: true, only: false, seen: 0 };
  expect(eraseStep(o)).toEqual({ do: "wait", days: 3 });
  expect(eraseStep({ ...o, seen: 2 })).toEqual({ do: "wait", days: 1 });
  expect(eraseStep({ ...o, seen: 3 })).toEqual({ do: "erase" });
  expect(eraseStep({ ...o, no: true, seen: 9 })).toEqual({ do: "ignore" });
  expect(eraseStep({ ...o, listed: false, seen: 9 })).toEqual({ do: "ignore" });
  expect(eraseStep({ ...o, unlock: false, seen: 9 })).toEqual({ do: "stay", why: "unlock" });
  expect(eraseStep({ ...o, only: true, seen: 9 })).toEqual({ do: "stay", why: "only" });
});
