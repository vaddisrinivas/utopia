// Live sync with no relay (SYNC2): two devices in one room sync through the Trystero-shaped port, only with the same code; plus passkey and NFC pairing helpers.
import { describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { space, syncCrdt } from "@utopia/runtime/session/sync";
import { prfKey } from "@utopia/sync/webPasskey";
import { asLink } from "@utopia/runtime/session/findcode";
import { fromNdef, liveSync, prfCode, roomOf, toNdef, trysteroMesh, type Room } from "@utopia/sync/peers";

/** A hub standing in for Trystero's signalling: rooms of fake peers that hear each other's actions. */
function hub() {
  const rooms = new Map<string, Map<string, { join(f: (id: string) => void): void; leave: (id: string) => void; recv: Map<string, (d: string, from: string) => void> }>>();
  return (id: string) => (_cfg: { appId: string }, name: string): Room => {
    const room = rooms.get(name) ?? rooms.set(name, new Map()).get(name)!, joinCbs: ((p: string) => void)[] = [], leaveCbs: ((p: string) => void)[] = [], recv = new Map<string, (d: string, from: string) => void>();
    const me = { join: (f: (p: string) => void) => joinCbs.push(f), leave: (p: string) => leaveCbs.forEach((f) => f(p)), recv, joinCbs };
    const peers = [...room.entries()];
    room.set(id, me as never);
    queueMicrotask(() => peers.forEach(([pid, p]) => { joinCbs.forEach((f) => f(pid)); (p as unknown as { joinCbs: ((x: string) => void)[] }).joinCbs.forEach((f) => f(id)); }));
    return {
      onPeerJoin: (f) => void joinCbs.push(f), onPeerLeave: (f) => void leaveCbs.push(f), leave: () => { room.delete(id); room.forEach((p) => p.leave(id)); },
      makeAction: (n) => [(d, to) => queueMicrotask(() => room.get(to!)?.recv.get(n)?.(d, id)), (f) => void recv.set(n, f)],
    };
  };
}
const snap = (ids: string[]) => ({ order: ["a"], apps: { a: { name: "A" } }, data: { a: { items: ids.map((id) => ({ id })) } }, signers: {} });
const ids = (s: ReturnType<typeof crdt.snapshot>) => ((s as { data: { a: { items: { id: string }[] } } }).data.a.items.map((i) => i.id)).sort();
const device = (name: string, items: string[]) => { const store = crdt.seed(snap(["1"])); crdt.edit(store, snap(["1"]), snap(items)); return { store, side: { me: name, wire: () => crdt.wire(store), take: (t: unknown) => crdt.take(store, t) } }; };
const sync = (d: ReturnType<typeof device>, s: ReturnType<typeof space>) => async (io: Parameters<typeof syncCrdt>[0]) => { await syncCrdt(io, s, d.store); };

describe("live sync over the mesh port", () => {
  it("two devices with the same code end with both sides' changes, and sync again after a poke", async () => {
    const s = space("abcd-ef01-2345"), joinRoom = hub(), a = device("a", ["1", "a"]), b = device("b", ["1", "b"]);
    const la = liveSync(trysteroMesh(joinRoom("pa"), "pa"), s, a.side, sync(a, s)), lb = liveSync(trysteroMesh(joinRoom("pz"), "pz"), s, b.side, sync(b, s));
    await new Promise((r) => setTimeout(r, 50));
    expect(ids(crdt.snapshot(a.store))).toEqual(["1", "a", "b"]);
    expect(ids(crdt.snapshot(b.store))).toEqual(["1", "a", "b"]);
    crdt.edit(b.store, crdt.snapshot(b.store), snap(["1", "a", "b", "late"]));
    await lb.poke();
    expect(ids(crdt.snapshot(a.store))).toContain("late");
    la.stop(); lb.stop();
  });
  it("a device with another code gets nothing, and the room name does not show the key", async () => {
    const s = space("abcd-ef01-2345"), other = space("ffff-0000-1111"), joinRoom = hub(), a = device("a", ["1", "a"]), x = device("x", ["1", "x"]);
    const la = liveSync(trysteroMesh(joinRoom("pa"), "pa"), s, a.side, sync(a, s)), lx = liveSync(trysteroMesh(joinRoom("pz"), "pz"), other, x.side, sync(x, other));
    expect(roomOf(s.key)).not.toBe(roomOf(other.key)); // two codes never meet in a room; a shared room would still be refused at the code proof
    await new Promise((r) => setTimeout(r, 50));
    expect(ids(crdt.snapshot(a.store))).toEqual(["1", "a"]);
    expect(la.peers() + lx.peers()).toBe(0);
    la.stop(); lx.stop();
  });
});

describe("pairing helpers", () => {
  it("a synced passkey gives the same sync code on every device, and another passkey another", () => {
    const out = new Uint8Array(32).fill(7), c = prfCode(prfKey(out));
    expect(c).toMatch(/^[0-9a-f]{4}(-[0-9a-f]{4}){5}$/);
    expect(prfCode(prfKey(new Uint8Array(32).fill(7)))).toBe(c);
    expect(prfCode(prfKey(new Uint8Array(32).fill(8)))).not.toBe(c);
  });
  it("an NFC tag carries the https link and reads back to the code; a foreign tag says what to do", () => {
    const code = `utopia-sync:${JSON.stringify({ relay: "nostr", code: "abcd-ef01" })}`, rec = toNdef(asLink(code, "apps.example.com"));
    expect(fromNdef([{ recordType: "mime", data: "x" }, rec])).toMatchObject({ kind: "sync", code, link: true });
    expect(() => fromNdef([{ recordType: "url", data: "https://example.com" }])).toThrow("no Utopia link");
  });
});
