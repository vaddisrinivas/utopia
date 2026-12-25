// A Nostr space nobody can read (ADR 0115): a device that has synced it before writes it again from its own store; a new or empty one never does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { newCode, Retryable, space2, syncCrdt } from "@utopia/runtime/session/sync";
import { nostrIo } from "@utopia/sync/nostr";
import { dTag, fakeRelays } from "../fakeNostr";

let now = 1.8e12;
beforeEach(() => void vi.spyOn(Date, "now").mockImplementation(() => now));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const s = space2(newCode());
type Net = ReturnType<typeof fakeRelays>;
/** One device: its own storage, store, highest revision seen, and whether a round ever finished. */
function device(net: Net, apps: string[] = []) {
  const disk = new Map<string, string>(), store = crdt.load();
  const lib = (names: string[]) => ({ order: names, apps: Object.fromEntries(names.map((a) => [a, { name: a, about: a.repeat(20_000) }])), data: {} });
  if (apps.length) crdt.edit(store, {}, lib(apps) as never);
  const d = {
    seen: 0, done: false, store,
    use: () => vi.stubGlobal("localStorage", { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) }),
    sync: async () => {
      d.use();
      await syncCrdt(nostrIo(net.address, s, net.pool, 0, 30), s, store, { get: () => d.seen, set: (n) => (d.seen = Math.max(n, d.seen)), had: () => d.done });
      d.done = true;
    },
    add: (name: string) => { const was = crdt.snapshot(store) as ReturnType<typeof lib>; crdt.edit(store, was as never, { ...was, apps: { ...was.apps, [name]: { name, about: name.repeat(20_000) } } } as never); },
    names: () => Object.keys((crdt.snapshot(store) as { apps?: object }).apps ?? {}).sort(),
  };
  return d;
}
/** Loses one part of what stands on every relay. */
const wedge = (net: Net) => net.relays.forEach((r) => [...r.events].filter(([, e]) => dTag(e).endsWith(":0")).forEach(([k]) => r.events.delete(k)));
const forget = (net: Net) => net.relays.forEach((r) => r.events.clear());
const snapshotOf = (net: Net) => net.relays.map((r) => [...r.events.values()].map((e) => e.id).sort());
/** `n` rounds a minute apart, each expected to wait. */
const waits = async (d: ReturnType<typeof device>, n: number) => {
  for (let i = 0; i < n; i++) { await expect(d.sync()).rejects.toBeInstanceOf(Retryable); now += 60_000; }
};
const settle = async (...all: ReturnType<typeof device>[]) => { for (let i = 0; i < 2; i++) for (const d of all) { await d.sync(); now += 1000; } };

describe.each([["a part is lost", wedge], ["the relays forgot the space", forget]] as const)("%s", (_name, broke) => {
  it("a device that synced before writes it again after a few spaced tries, not at once", async () => {
    const net = fakeRelays(), a = device(net, ["groceries"]);
    await a.sync();
    broke(net);
    for (let i = 0; i < 5; i++) await expect(a.sync()).rejects.toBeInstanceOf(Retryable); // tries in the same moment count once
    now += 60_000;
    await waits(a, 1);
    await a.sync();
    const fresh = device(net);
    await fresh.sync();
    expect(fresh.names()).toEqual(["groceries"]);
  });

  it("two devices recovering at once, one with older data: everything from both is kept", async () => {
    const net = fakeRelays(), a = device(net, ["groceries"]), b = device(net);
    await a.sync();
    await b.sync(); // b now holds the older data
    a.add("recipes");
    await a.sync();
    broke(net);
    await waits(a, 2);
    await waits(b, 2);
    a.use();
    await Promise.allSettled([a.sync(), b.sync()]);
    await settle(a, b);
    expect(a.names()).toEqual(["groceries", "recipes"]);
    expect(b.names()).toEqual(["groceries", "recipes"]);
  });

  it("the older device recovers alone: the newer one brings its data back and is not told to use a new code", async () => {
    const net = fakeRelays(), a = device(net, ["groceries"]), b = device(net);
    await a.sync();
    await b.sync();
    a.add("recipes");
    await a.sync();
    broke(net);
    await waits(b, 2);
    await b.sync();
    await settle(a, b);
    expect(b.names()).toEqual(["groceries", "recipes"]);
  });

  it.each([
    ["a new device with nothing", [], false],
    ["a new device with its own starter apps", ["starter"], false],
    ["a device whose first round never finished", ["starter"], true],
  ])("%s never writes it", async (_who, apps, sawRevision) => {
    const net = fakeRelays(), a = device(net, ["groceries"]), b = device(net, apps);
    await a.sync();
    if (sawRevision) b.seen = 1;
    broke(net);
    const before = snapshotOf(net);
    if (!sawRevision && broke === forget) return; // to a device that never saw it, a forgotten space is a first sync
    await waits(b, 5);
    expect(snapshotOf(net)).toEqual(before);
  });

  it("a device that synced before but holds nothing now never writes it", async () => {
    const net = fakeRelays(), a = device(net, ["groceries"]), b = device(net);
    await a.sync();
    b.seen = 1;
    b.done = true;
    broke(net);
    const before = snapshotOf(net);
    await waits(b, 5);
    expect(snapshotOf(net)).toEqual(before);
  });
});
