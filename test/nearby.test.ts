// @no-shell
import { acceptPair, isMine, lanIo, lines, offerPair, sas, serve, splitAddr, tagOf, tagUuid, uuidTag, WINDOW, type Chan } from "@utopia/sync/nearby";
import * as crdt from "@utopia/runtime/session/crdt";
import { space, syncCrdt } from "@utopia/runtime/session/sync";

/** Two Chans joined like a socket, through JSON lines as the native side carries them. */
function pipe(): [Chan, Chan, string[]] {
  const wire: string[] = [];
  let a: ReturnType<typeof lines>, b: ReturnType<typeof lines>;
  a = lines((l) => (wire.push(l), queueMicrotask(() => b.push(l))), () => b.end(), 2000);
  b = lines((l) => (wire.push(l), queueMicrotask(() => a.push(l))), () => a.end(), 2000);
  return [a, b, wire];
}
const s = space("abcd-ef01-2345"), other = space("ffff-0000-1111");

describe("tags", () => {
  const now = 1_765_000_000_000;
  it("are recognised by your devices only, across the windows either side", () => {
    const t = tagOf(s.key, now);
    expect(t).toMatch(/^[0-9a-f]{32}$/);
    expect(isMine(s.key, t, now)).toBe(true);
    expect(isMine(s.key, t, now + WINDOW)).toBe(true);
    expect(isMine(s.key, t, now - WINDOW)).toBe(true);
    expect(isMine(s.key, t, now + 3 * WINDOW)).toBe(false);
    expect(isMine(other.key, t, now)).toBe(false);
    expect(isMine(s.key, "nope", now)).toBe(false);
    expect(isMine(s.key, t.slice(0, 12), now, true)).toBe(true); // Bluetooth: an iPhone has room for its start only
    expect(isMine(s.key, t.slice(0, 12), now)).toBe(false); // on the network the whole tag, always
    expect(isMine(other.key, t.slice(0, 12), now, true)).toBe(false);
    expect(isMine(s.key, t.slice(0, 31) + (t[31] === "0" ? "1" : "0"), now)).toBe(false);
  });
  it("look different each time, even in one window, and rotate with it", () => {
    const seen = new Set(Array.from({ length: 50 }, () => tagOf(s.key, now)));
    expect(seen.size).toBe(50);
    const n = new Uint8Array([1, 2, 3, 4]);
    expect(tagOf(s.key, now, n)).toBe(tagOf(s.key, now + 1, n));
    expect(tagOf(s.key, Math.floor(now / WINDOW) * WINDOW + WINDOW, n)).not.toBe(tagOf(s.key, now, n));
  });
  it("travel as a Bluetooth UUID and back", () => {
    const t = tagOf(s.key);
    expect(tagUuid(t)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(uuidTag(tagUuid(t).toUpperCase())).toBe(t);
  });
});

describe("pairing", () => {
  const secret = { relay: "nostr", code: "abcd-ef01-2345" };
  it("hands over the code only after the number is typed there and accepted here", async () => {
    const [a, b, wire] = pipe(), shown: string[] = [];
    let number = "";
    const [sent, got] = await Promise.all([
      offerPair(a, "Mac", () => secret, async (name) => { while (!number) await Promise.resolve(); return (shown.push(name), number); }),
      acceptPair(b, "Pixel", async (name, n) => (shown.push(name), (number = n), true)),
    ]);
    expect(sent).toBe(true);
    expect(got).toEqual(secret);
    expect(shown.sort()).toEqual(["Mac", "Pixel"]);
    expect(number).toMatch(/^\d{6}$/);
    expect(wire.join("\n")).not.toContain(secret.code); // sealed on the wire
  });
  it("sends nothing on a wrong number, a cancel or a no", async () => {
    for (const [typed, yes] of [["wrong", true], [null, true], ["right", false]] as const) {
      const [a, b, wire] = pipe();
      let number = "";
      const [sent, got] = await Promise.all([
        offerPair(a, "Mac", () => secret, async () => { while (!number) await Promise.resolve(); return typed === "right" ? number : typed && (number === "000000" ? "000001" : "000000"); }).catch(() => false),
        acceptPair(b, "Pixel", async (_, n) => ((number = n), yes)).catch(() => null),
      ]);
      expect(sent).toBe(false);
      expect(got).toBeNull();
      expect(wire.some((l) => l.includes('"code"'))).toBe(false);
    }
  });
  it("refuses a key that wasn't the one committed to", async () => {
    const [a, b] = pipe();
    a.send({ t: "hello", c: "00".repeat(32), n: "Mallory" });
    const got = acceptPair(b, "Pixel", async () => true);
    await a.recv();
    a.send({ t: "reveal", pk: "11".repeat(32) });
    await expect(got).rejects.toThrow(/changed its key/);
  });
  it("numbers are six digits and depend on every input", () => {
    const k = new Uint8Array(32), x = new Uint8Array(32).fill(1), y = new Uint8Array(32).fill(2);
    expect(sas(k, x, y)).toMatch(/^\d{6}$/);
    expect(sas(k, x, y)).not.toBe(sas(k, y, x));
  });
});

describe("LAN sync", () => {
  const snap = (notes: string[]) => ({ order: ["n"], apps: { n: { name: "Notes" } }, data: { n: { items: notes.map((id) => ({ id })) } } });
  const ids = (v: unknown) => (v as ReturnType<typeof snap>).data.n.items.map((x) => x.id).sort();
  /** A device's side: its store started from `base`, this device's `now` edits in. */
  const device = (base: unknown, now: unknown) => {
    const store = crdt.seed(base);
    crdt.edit(store, base, now);
    let tookFrom = "";
    return { store, side: { me: "dev", wire: () => crdt.wire(store), take: (t: unknown, p: string) => (crdt.take(store, t), (tookFrom = p)) }, tookFrom: () => tookFrom };
  };
  it("runs syncCrdt through the other device: both end with both sides' changes", async () => {
    const [a, b, wire] = pipe();
    const base = snap(["1"]), there = device(base, snap(["1", "b"]));
    void serve(b, s, there.side);
    const { io, peer } = await lanIo(a, s, "dev-a");
    expect(peer).toBe("dev");
    const mine = crdt.seed(base);
    crdt.edit(mine, base, snap(["1", "a"]));
    await syncCrdt(io, s, mine);
    const merged = crdt.snapshot(mine);
    expect(ids(merged)).toEqual(["1", "a", "b"]);
    expect(ids(crdt.snapshot(there.store))).toEqual(["1", "a", "b"]);
    expect(there.tookFrom()).toBe("dev-a");
    expect(wire.join("\n")).not.toMatch(/Notes|dev-a/); // sealed, the device ids too
    a.close();
  });
  it("keeps a change made on the serving device between its get and the put", async () => {
    const [a, b] = pipe();
    const base = snap(["1"]), there = device(base, base);
    void serve(b, s, there.side);
    const { io } = await lanIo(a, s, "a");
    const got = await io.get();
    crdt.edit(there.store, base, snap(["1", "late"]));
    const mine = crdt.seed(base);
    crdt.edit(mine, base, snap(["1", "a"]));
    const { seal } = await import("@utopia/runtime/session/sync");
    expect(await io.put(got.rev, seal(s.key, crdt.wire(mine), s.id, got.rev + 1))).toBe(true);
    expect(ids(crdt.snapshot(there.store))).toEqual(["1", "a", "late"]);
  });
  it("won't talk to a device with another code, and refuses a replayed put", async () => {
    const [a, b] = pipe();
    void serve(b, s, { me: "b", wire: () => snap([]), take: () => undefined });
    await expect(lanIo(a, other, "a")).rejects.toThrow();
    const [c, d] = pipe();
    let applied = 0;
    void serve(d, s, { me: "b", wire: () => snap([]), take: () => applied++ }, 100);
    const { io } = await lanIo(c, s, "a");
    const { seal } = await import("@utopia/runtime/session/sync");
    await io.get();
    expect(await io.put(50, seal(s.key, snap(["x"]), s.id, 51))).toBe(false); // another revision
    expect(await io.put(100, seal(other.key, snap(["x"]), s.id, 101))).toBe(false); // another key
    expect(applied).toBe(0);
  });
});

describe("splitAddr", () => {
  it("reads host:port, names and bracketed IPv6", () => {
    expect(splitAddr("192.168.1.5:4000")).toEqual({ host: "192.168.1.5", port: 4000 });
    expect(splitAddr("mac.tail1234.ts.net:51234")).toEqual({ host: "mac.tail1234.ts.net", port: 51234 });
    expect(splitAddr("[fe80::1]:9")).toEqual({ host: "fe80::1", port: 9 });
  });
  it("refuses anything else", () => {
    for (const a of ["", "host", "host:0", "host:70000", "a b:1", "::1:5"]) expect(splitAddr(a)).toBeNull();
  });
});
