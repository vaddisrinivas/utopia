// @no-shell
// What anyone signs about another device adds or ends it and changes nothing else of it (ADR 0168).
import { beforeEach, describe, expect, it } from "vitest";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { approve, confirm, devices, enable, listOf, matchFor, revoke, round, signer, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { signed, type Card } from "@utopia/sync/members";
import { open, seal, setRoot, type Space } from "@utopia/runtime/session/sync";

const CODE = "keys-door-test-aaaa-bbbb";
beforeEach(() => setRoot(CODE));
const relay = () => {
  const m = new Map<string, { rev: number; blob?: string }>();
  const io: Rooms = (s) => ({ get: async () => m.get(s.id) ?? { rev: 0 }, put: async (rev, blob) => (m.get(s.id)?.rev ?? 0) === rev && !!m.set(s.id, { rev: rev + 1, blob }) });
  return { m, io };
};
type R = ReturnType<typeof relay>;
type K = Keep & { s: State | null; name: string };
const dev = (name: string): K => { const k = { name, s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
const sync = (k: K, r: R) => round(k, CODE, r.io, k.name), id = (k: K) => k.s!.id, names = (k: K) => devices(k.s).map((d) => d.name).sort();
async function letIn(by: K, d: K, r: R) {
  await sync(d, r);
  await approve(by, r.io, id(d));
  await sync(d, r);
  confirm(d, matchFor(by.s!, id(d)));
  expect(await sync(d, r)).toBe("on");
}
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex"), key = (k: K) => Buffer.from(k.s!.key!, "hex");
/** Writes into the shared place, as anyone with the content key can. */
async function plant(r: R, k: K, more: Record<string, unknown[]>) {
  const of = (what: string, n: number) => hkdf(sha256, key(k), undefined, new TextEncoder().encode(`utopia/devices/v2/place/${what}`), n);
  const s: Space = { id: hex(of("id", 16)), key: of("key", 32) }, b = r.m.get(s.id) ?? { rev: 0 }, v = (b.blob ? open(s.key, b.blob, s.id, b.rev) : { book: {} }) as { book: Record<string, unknown[]> };
  const book = { ...v.book };
  for (const [n, all] of Object.entries(more)) book[n] = [...(book[n] ?? []), ...all];
  expect(await r.io(s).put(b.rev, seal(s.key, { ...v, book }, s.id, b.rev + 1))).toBe(true);
}
const card = (k: K, of: K): Card => { const { id: i, name, pub, sign } = listOf(k.s!).get(id(of))!; return { id: i, name, pub, sign }; };
async function three() {
  const r = relay(), mac = dev("Mac"), phone = dev("Phone"), tablet = dev("Tablet");
  await enable(mac, CODE, r.io, "Mac");
  await letIn(mac, phone, r); await letIn(mac, tablet, r);
  for (const k of [mac, phone, tablet]) expect(await sync(k, r)).toBe("on");
  return { r, mac, phone, tablet };
}
describe("a list made here", () => {
  it("a removal of someone nobody knows is followed and renames nobody", async () => {
    const { r, mac, phone, tablet } = await three(), stay = [{ ...card(mac, mac), name: "Phone" }, { ...card(mac, phone), name: "Mac" }, card(mac, tablet)];
    await plant(r, mac, { outs: [signed(signer(phone.s)!, { kind: "out", by: id(phone), at: Date.now(), gone: ["ab".repeat(16)], stay, on: [] } as never)] });
    for (let i = 0; i < 2; i++) for (const k of [mac, tablet]) await sync(k, r);
    const name = (k: K, of: K) => listOf(k.s!).get(id(of))!.name;
    expect([name(tablet, mac), name(tablet, phone), name(mac, mac)]).toEqual(["Mac", "Phone", "Mac"]);
  });
  it("a second note about a listed device doesn't change who let it in", async () => {
    const { r, mac, phone, tablet } = await three();
    await plant(r, mac, { notes: [mac, tablet].map((d) => signed(signer(phone.s)!, { kind: "in", by: id(phone), at: 1, card: { ...card(mac, d), name: "Phone 2" } } as never)) });
    for (const k of [mac, tablet, mac]) await sync(k, r);
    for (const k of [mac, tablet]) expect([listOf(k.s!).get(id(tablet))!.by, listOf(k.s!).get(id(mac))!.by, names(k)]).toEqual([id(mac), undefined, ["Mac", "Phone", "Tablet"]]);
    await revoke(mac, r.io, id(phone));
    expect(names(mac)).toEqual(["Mac", "Tablet"]);
  });
});
