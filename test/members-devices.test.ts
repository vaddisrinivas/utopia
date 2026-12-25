// @no-shell
// Removing one of your own devices holds for a device that was offline (ADR 0116): the new key also reaches it where the removed one cannot write.
import { describe, expect, it } from "vitest";
import { answer, confirm, devices, matchFor, approve, enable, requests, revoke, round, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";

type M = Map<string, { rev: number; blob?: string }>;
const rooms = (m: M): Rooms => (s) => ({ get: async () => m.get(s.id) ?? { rev: 0 }, put: async (rev, blob) => { const c = m.get(s.id) ?? { rev: 0 }; if (c.rev !== rev) return false; m.set(s.id, { rev: rev + 1, blob }); return true; } });
const keep = (): Keep & { v: State | null } => ({ v: null, get() { return this.v && structuredClone(this.v); }, set(s) { this.v = s && structuredClone(s); } });
const CODE = "aaaa-bbbb-cccc-dddd-eeee-ffff";

async function group(...names: string[]) {
  const relay: M = new Map(), io = rooms(relay), first = keep();
  await enable(first, CODE, io, names[0]);
  const rest = [];
  for (const n of names.slice(1)) {
    const k = keep();
    await round(k, CODE, io, n);
    const { id } = (await requests(first.get()!, io)).find((r) => r.name === n)!;
    await approve(first, io, id);
    await round(k, CODE, io, n);
    confirm(k, matchFor(first.get()!, id));
    rest.push(k);
  }
  for (const k of rest) await round(k, CODE, io, "x"); // everyone has the full list
  return { relay, io, keeps: [first, ...rest] };
}
/** What a removed device can still do with the code and its old key: rewrite everything it can address, from before it was removed. */
async function takeOver(relay: M, removed: Keep, victim: string, erase: boolean) {
  const side: M = new Map(relay);
  for (const [id, v] of side) side.set(id, { rev: v.rev });
  for (const [id, v] of relay) if (erase) relay.set(id, { rev: v.rev });
  await revoke(removed, rooms(side), victim);
  return side;
}

describe("removing one of your own devices", () => {
  it("an offline device takes the key of the device that removed, not the removed one's", async () => {
    const { relay, io, keeps: [a, b, c] } = await group("A", "B", "C");
    const before = new Map(relay);
    await revoke(a, io, c.v!.id); // b is offline
    // the removed device rebuilds the ring and join rooms, the only ones it can find from the code, and drops A
    const side = await takeOver(new Map(before), c, a.v!.id, false);
    for (const [id, v] of side) if (v.blob && before.has(id)) relay.set(id, v);
    expect(await round(b, CODE, io, "B")).toBe("held");
    const q = b.v!.ask!.find((x) => x.by === a.v!.id)!;
    expect(q.gone.map((g) => g.id)).toEqual([c.v!.id]);
    answer(b, q.by, true, q.outs);
    expect(await round(b, CODE, io, "B")).toBe("on");
    expect([b.v!.key === a.v!.key, b.v!.key === c.v!.key, devices(b.v).some((d) => d.id === c.v!.id)]).toEqual([true, false, false]);
  });

  it("two claims that each remove the other hold sync on the offline device instead of picking one", async () => {
    const { relay, io, keeps: [a, b, c] } = await group("A", "B", "C");
    const stale = c.get()!;
    await revoke(a, io, c.v!.id);
    const side = await takeOver(new Map(relay), { get: () => structuredClone(stale), set: (s) => c.set(s) }, a.v!.id, true);
    for (const [id, v] of side) if (v.blob) relay.set(id, v);
    const key = b.v!.key;
    expect(await round(b, CODE, io, "B")).toBe("held");
    expect(b.v!.key).toBe(key);
    await round(a, CODE, io, "A", Date.now() + 36e5); // looks after its boxes again
    expect(await round(b, CODE, io, "B")).toBe("held");
    expect(b.v!.ask!.map((x) => x.by).sort()).toEqual([a.v!.id, c.v!.id].sort());
    expect(b.v!.key).toBe(key);
  });
});
