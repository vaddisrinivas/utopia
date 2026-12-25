// @no-shell
// The built device list (ADR 0168, reports/KEYS/list-rule.md), attacked by a device that holds what a listed one holds and writes into the list's place itself.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { randomBytes } from "@noble/curves/utils.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { answer, approve, confirm, contentKeys, devices, enable, joinAgain, listOf, matchFor, requests, revoke, round, signer, waiting, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { first, hashOf, idOf, mark, nameKey, signed, type Card } from "@utopia/sync/members";
import { open, seal, setRoot, type Space } from "@utopia/runtime/session/sync";

const T = 1_800_000_000_000, DAY = 864e5, CODE = "attack2-built-aaaa-bbbb";
beforeEach(() => void (vi.useFakeTimers({ toFake: ["Date"], now: T }), setRoot(CODE)));
afterEach(() => void vi.useRealTimers());
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const relay = () => {
  const m = new Map<string, { rev: number; blob?: string }>();
  const io: Rooms = (s) => ({ get: async () => m.get(s.id) ?? { rev: 0 }, put: async (rev, blob) => (m.get(s.id)?.rev ?? 0) === rev && !!m.set(s.id, { rev: rev + 1, blob }) });
  return { m, io };
};
type R = ReturnType<typeof relay>;
type K = Keep & { s: State | null; name: string };
const dev = (name: string): K => { const k = { name, s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
const sync = (k: K, r: R) => round(k, CODE, r.io, k.name);
const id = (k: K) => k.s!.id, key = (k: K) => k.s!.key!, names = (k: K) => devices(k.s).map((d) => d.name).sort();
async function letIn(by: K, d: K, r: R) {
  await sync(d, r);
  const me = d.s!.next?.id ?? id(d);
  expect((await requests(by.s!, r.io)).map((q) => q.id)).toContain(me);
  await approve(by, r.io, me);
  await sync(d, r);
  confirm(d, matchFor(by.s!, me));
  expect(await sync(d, r)).toBe("on");
}
const yes = (k: K, by: K) => answer(k, id(by), true, k.s!.ask!.find((q) => q.by === id(by))!.outs);
async function three() {
  const r = relay(), mac = dev("Mac"), phone = dev("Phone"), tablet = dev("Tablet");
  await enable(mac, CODE, r.io, "Mac");
  await letIn(mac, phone, r);
  await letIn(mac, tablet, r);
  for (const k of [mac, phone, tablet]) expect(await sync(k, r)).toBe("on");
  return { r, mac, phone, tablet };
}

type Entry = Record<string, unknown>;
type Book = Record<"first" | "notes" | "outs" | "links" | "here", Entry[]>;
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
/** Writes into the list's place of `k`'s content key, as anyone holding that key can. */
async function plant(r: R, k: K, more: (book: Book) => Partial<Book>, at = key(k)) {
  const of = (what: string, n: number) => hkdf(sha256, Buffer.from(at, "hex"), undefined, new TextEncoder().encode(`utopia/devices/v2/place/${what}`), n);
  const s: Space = { id: hex(of("id", 16)), key: of("key", 32) }, b = r.m.get(s.id)!;
  const v = open(s.key, b.blob!, s.id, b.rev) as { book: Book };
  expect(v.book, "the list's place was not found").toBeTruthy();
  const add = more(v.book), book = { ...v.book };
  for (const [n, all] of Object.entries(add) as [keyof Book, Entry[]][]) book[n] = [...book[n], ...all];
  expect(await r.io(s).put(b.rev, seal(s.key, { ...v, book }, s.id, b.rev + 1))).toBe(true);
}
/** A card nobody's person has seen, with its signing secret. */
function sock(name = "sock") {
  const secret = randomBytes(32), sign = hex(ed25519.getPublicKey(secret)), pub = hex(x25519.getPublicKey(randomBytes(32)));
  return { secret: hex(secret), card: { id: idOf(pub, sign), name, pub, sign } as Card };
}
const note = (secret: string, by: string, card: Card) => signed(secret, { kind: "in", by, at: Date.now(), card } as never) as unknown as Entry;
const cardOf = (k: K): Card => { const { id, name, pub, sign } = listOf(k.s!).get(k.s!.id)!; return { id, name, pub, sign }; };

describe("a listed device that writes for itself", () => {
  it("cannot drop the others without anyone being asked: a removal that names nobody, with a short stays-list", async () => {
    const { r, mac, phone } = await three();
    const out = signed(signer(phone.s)!, { kind: "out", by: id(phone), at: Date.now(), gone: [], stay: [cardOf(phone)], on: [] } as never) as unknown as Entry;
    await plant(r, mac, () => ({ outs: [out] }));
    await sync(mac, r);
    expect(names(mac)).toEqual(["Mac", "Phone", "Tablet"]);
  });
  it("cannot make its own removal undeliverable: eleven helpers that let in fifty each", async () => {
    const { r, mac, phone, tablet } = await three(), notes: Entry[] = [];
    for (let i = 0; i < 11; i++) {
      const helper = sock(`h${i}`);
      notes.push(note(signer(phone.s)!, id(phone), helper.card));
      for (let j = 0; j < 50; j++) notes.push(note(helper.secret, helper.card.id, sock().card));
    }
    await plant(r, mac, () => ({ notes }));
    await sync(mac, r);
    expect(devices(mac.s).length, "the helpers were not taken in").toBeGreaterThan(500);
    await revoke(mac, r.io, id(phone));
    expect(await sync(tablet, r), "the tablet never hears of the removal").toBe("held");
    yes(tablet, mac);
    expect(await sync(tablet, r)).toBe("on");
    expect(key(tablet)).toBe(key(mac));
  }, 120000);
  it("cannot put everyone back on a key an earlier removed device holds", async () => {
    const { r, mac, phone, tablet } = await three(), laptop = dev("Laptop");
    await letIn(mac, laptop, r);
    await sync(tablet, r);
    await sync(phone, r);
    const before = key(mac);
    await revoke(mac, r.io, id(laptop));
    for (const k of [tablet, phone]) { await sync(k, r); yes(k, mac); expect(await sync(k, r)).toBe("on"); }
    const now = key(mac), f = mark(mac.s!.f), real = mac.s!.book.links.filter((l) => l.f === f).map(hashOf).sort()[0]!;
    let link: Entry, at = Date.now();
    do link = signed(signer(phone.s)!, { kind: "key", by: id(phone), at: at++, f, k: nameKey(Buffer.from(before, "hex")) } as never) as unknown as Entry;
    while (hashOf(link) >= real);
    await plant(r, mac, () => ({ links: [link] }));
    await sync(mac, r);
    expect(key(mac)).toBe(now);
  });
});

describe("fifty notes of one signer (N4)", () => {
  it("a copy of the Mac's keys floods; a laptop the real Mac then lets in can still be on with the others", async () => {
    const { r, mac, tablet } = await three(), laptop = dev("Laptop");
    await plant(r, mac, () => ({ notes: Array.from({ length: 60 }, () => note(signer(mac.s)!, id(mac), sock().card)) }));
    await sync(tablet, r); // sees the junk first
    await letIn(mac, laptop, r);
    await sync(tablet, r);
    expect(names(tablet), "the tablet now drops the Mac's honest note").not.toContain("Laptop");
    later(20 * DAY);
    await revoke(tablet, r.io, id(mac));
    joinAgain(laptop);
    await letIn(tablet, laptop, r);
    expect(contentKeys(laptop.s, CODE).map(hex)[0]).toBe(key(tablet));
  });
});

describe("what a removed device or the relay plays back", () => {
  async function removed() {
    const all = await three(), { r, mac, phone, tablet } = all, was = key(mac), old = mac.s!.book;
    await revoke(mac, r.io, id(phone));
    await sync(tablet, r);
    yes(tablet, mac);
    expect(await sync(tablet, r)).toBe("on");
    return { ...all, was, old };
  }
  it("N1 the old note and first entry for it: it stays out", async () => {
    const { r, mac, phone, old } = await removed();
    await plant(r, mac, () => ({ notes: old.notes as unknown as Entry[], first: old.first as unknown as Entry[] }));
    await sync(mac, r);
    expect(listOf(mac.s!).has(id(phone))).toBe(false);
  });
  it("N2 an entry proven with a key it had: nobody new is listed", async () => {
    const { r, mac, was } = await removed(), evil = sock("Evil");
    await plant(r, mac, () => ({ first: [first(Buffer.from(was, "hex"), evil.card, Date.now()) as unknown as Entry, first(Buffer.from(key(mac), "hex"), evil.card, Date.now()) as unknown as Entry] }));
    await sync(mac, r);
    expect(listOf(mac.s!).has(evil.card.id)).toBe(false);
  });
  it("N3, N4 helpers that let each other in, and a thousand notes of nobody: not listed, not kept", async () => {
    const { r, mac } = await removed(), a = sock("A"), b = sock("B"), kept = mac.s!.book.notes.length;
    const junk = Array.from({ length: 1000 }, () => note(a.secret, a.card.id, sock().card));
    await plant(r, mac, () => ({ notes: [note(a.secret, a.card.id, b.card), note(b.secret, b.card.id, a.card), ...junk] }));
    await sync(mac, r);
    expect(names(mac)).toEqual(["Mac", "Tablet"]);
    expect(mac.s!.book.notes.length).toBe(kept);
  });
  it("M12 a 'followed' written in the tablet's name: the tablet is still shown as waiting", async () => {
    const { r, mac, phone, tablet } = await three();
    await revoke(mac, r.io, id(phone));
    await plant(r, mac, () => ({ here: [signed(signer(phone.s)!, { kind: "here", by: id(tablet), at: Date.now() + DAY, f: mark(mac.s!.f) } as never) as unknown as Entry] }));
    await sync(mac, r);
    expect(waiting(mac.s).map((d) => d.name)).toEqual(["Tablet"]);
  });
});

describe("the other sentences", () => {
  it("N5 a laptop the remover never saw on its screen gets the new key from the remover, its inviter away", async () => {
    const { r, mac, phone, tablet } = await three(), laptop = dev("Laptop");
    await letIn(tablet, laptop, r);
    await revoke(mac, r.io, id(phone), Date.now(), undefined, [id(mac), id(phone), id(tablet)]);
    await sync(laptop, r);
    if (laptop.s!.ask) yes(laptop, mac);
    await sync(mac, r);
    await sync(laptop, r);
    // unseen by the remover's screen and let in by a device that stays
    expect(names(mac)).toEqual(["Laptop", "Mac", "Tablet"]);
    expect(key(laptop)).toBe(key(mac));
  });
  it("M4 after Join again is through, the old membership is gone: one tablet on the list", async () => {
    const { r, mac, tablet } = await three(), old = id(tablet);
    joinAgain(tablet);
    await letIn(mac, tablet, r);
    await sync(mac, r);
    expect(id(tablet)).not.toBe(old);
    expect(names(mac)).toEqual(["Mac", "Phone", "Tablet"]);
  });
});
