// @no-shell
// Second look at the built list (lane/KEYS 050edeaa3). A listed device here is a stolen phone before its removal, or after it towards a device that hasn't heard.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { randomBytes } from "@noble/curves/utils.js";
import { addRecovery, answer, approve, confirm, devices, enable, hasRecovery, joinAgain, listOf, matchFor, recover, requests, revoke, round, signer, typedBack, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { idOf, signed, type Card } from "@utopia/sync/members";
import { open, seal, setRoot, type Space } from "@utopia/runtime/session/sync";

const T = 1_800_000_000_000, DAY = 864e5, CODE = "attack2-second-aaaa-bbbb";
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
const id = (k: K) => k.s!.id, names = (k: K) => devices(k.s).map((d) => d.name).sort();
async function letIn(by: K, d: K, r: R) {
  await sync(d, r);
  const me = d.s!.next?.id ?? id(d);
  expect((await requests(by.s!, r.io)).map((q) => q.id)).toContain(me);
  await approve(by, r.io, me);
  await sync(d, r);
  confirm(d, matchFor(by.s!, me));
  expect(await sync(d, r)).toBe("on");
}
async function three() {
  const r = relay(), mac = dev("Mac"), phone = dev("Phone"), tablet = dev("Tablet");
  await enable(mac, CODE, r.io, "Mac");
  await letIn(mac, phone, r);
  await letIn(mac, tablet, r);
  for (const k of [mac, phone, tablet]) expect(await sync(k, r)).toBe("on");
  return { r, mac, phone, tablet };
}
type Entry = Record<string, unknown>;
type Book = Record<"first" | "notes" | "outs", Entry[]>;
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
/** Writes into the list's place of `k`'s content key, as anyone holding that key can. */
async function plant(r: R, k: K, more: Partial<Book>) {
  const of = (what: string, n: number) => hkdf(sha256, Buffer.from(k.s!.key!, "hex"), undefined, new TextEncoder().encode(`utopia/devices/v2/place/${what}`), n);
  const s: Space = { id: hex(of("id", 16)), key: of("key", 32) }, b = r.m.get(s.id)!;
  const v = open(s.key, b.blob!, s.id, b.rev) as { book: Book };
  expect(v.book, "the list's place was not found").toBeTruthy();
  const book = { ...v.book };
  for (const [n, all] of Object.entries(more) as [keyof Book, Entry[]][]) book[n] = [...book[n], ...all];
  expect(await r.io(s).put(b.rev, seal(s.key, { ...v, book }, s.id, b.rev + 1))).toBe(true);
}
const card = (k: K, of = k): Card => { const { id, name, pub, sign } = listOf(k.s!).get(of.s!.id)!; return { id, name, pub, sign }; };

describe("a removal that takes nobody off is still followed unasked", () => {
  it("cannot rename the devices, so that the next question names the wrong one", async () => {
    const { r, mac, phone, tablet } = await three();
    later(20 * DAY); // whom the Mac let in lately would go along with it
    const stay = [{ ...card(mac), name: "Phone" }, { ...card(phone), name: "Mac" }, card(tablet)];
    const out = signed(signer(phone.s)!, { kind: "out", by: id(phone), at: Date.now(), gone: [], stay, on: [] } as never) as unknown as Entry;
    await plant(r, mac, { outs: [out] });
    for (let i = 0; i < 2; i++) for (const k of [mac, tablet, phone]) { later(36e5); await sync(k, r); }
    expect(tablet.s!.book.outs.length, "the planted removal never arrived").toBeGreaterThan(0);
    await revoke(phone, r.io, id(mac)); // the thief removes the Mac
    later(36e5);
    await sync(phone, r);
    expect(await sync(tablet, r)).toBe("held");
    const q = tablet.s!.ask!.find((x) => x.by === id(phone))!;
    expect([q.name, q.gone.map((g) => g.name)]).toEqual(["Phone", ["Mac"]]);
  });
});

describe("a listed phone hides itself (point 4)", () => {
  it("cannot take itself off the Devices screen by saying it joined again as the tablet", async () => {
    const { r, mac, phone, tablet } = await three(), secret = signer(phone.s)!;
    const was = signed(secret, { kind: "move", by: id(phone), at: Date.now(), to: id(tablet) } as never);
    await plant(r, mac, { notes: [signed(secret, { kind: "in", by: id(phone), at: Date.now(), card: card(tablet), was } as never) as unknown as Entry] });
    await sync(mac, r);
    expect(names(mac)).toEqual(["Mac", "Phone", "Tablet"]);
  });
});

describe("the recovery key when a device that made it joins again (point 4)", () => {
  it("survives a later removal of another device", async () => {
    const { r, mac, phone, tablet } = await three();
    const printed = await addRecovery(tablet, r.io);
    expect(await typedBack(tablet, r.io, printed)).toBe(true);
    await sync(mac, r);
    joinAgain(tablet);
    await letIn(mac, tablet, r);
    await sync(mac, r);
    expect(hasRecovery(mac.s)).toBe(true);
    await revoke(mac, r.io, id(phone));
    expect(hasRecovery(mac.s), "gone without anyone removing the tablet").toBe(true);
    await expect(recover(dev("New"), printed, r.io, "New laptop")).resolves.toBe(CODE);
  });
  it("control: the same without joining again keeps it", async () => {
    const { r, mac, phone, tablet } = await three();
    const printed = await addRecovery(tablet, r.io);
    expect(await typedBack(tablet, r.io, printed)).toBe(true);
    await sync(mac, r);
    await revoke(mac, r.io, id(phone));
    expect(hasRecovery(mac.s)).toBe(true);
    await expect(recover(dev("New"), printed, r.io, "New laptop")).resolves.toBe(CODE);
  });
});

describe("the refinement: the question names whoever would fall off (point 1)", () => {
  it("what the removed phone lets in before the tablet hears is named, and gone after the yes", async () => {
    const { r, mac, phone, tablet } = await three(), pub = hex(ed25519.getPublicKey(randomBytes(32))), sign = hex(ed25519.getPublicKey(randomBytes(32)));
    const mole: Card = { id: idOf(pub, sign), name: "MacBook", pub, sign };
    const note = signed(signer(phone.s)!, { kind: "in", by: id(phone), at: Date.now(), card: mole } as never) as unknown as Entry;
    await revoke(mac, r.io, id(phone)); // the Mac never hears of the note
    await plant(r, tablet, { notes: [note] }); // the old place, whose key the phone keeps
    expect(await sync(tablet, r)).toBe("held");
    const q = tablet.s!.ask![0]!;
    expect(q.gone.map((g) => g.name).sort()).toEqual(["MacBook", "Phone"]);
    answer(tablet, q.by, true, q.outs);
    expect(await sync(tablet, r)).toBe("on");
    expect(names(tablet)).toEqual(["Mac", "Tablet"]);
  });
});
