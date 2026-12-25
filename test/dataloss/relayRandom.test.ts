// Seeded random rounds on the Nostr mailbox (ADR 0115): 2 to 4 devices writing together, killed between parts and head, silent and dead relays,
// lost publishes, lost parts and fast clocks. Once the relays answer again the space is readable, the devices agree, and no stored write is gone.
import { afterEach, expect, it, vi } from "vitest";
import type { Event } from "nostr-tools";
import * as crdt from "@utopia/runtime/session/crdt";
import { newCode, space2, syncCrdt } from "@utopia/runtime/session/sync";
import { nostrIo, type Pool } from "@utopia/sync/nostr";
import { dTag, fakeRelays } from "../fakeNostr";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const s = space2(newCode());
const random = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
type Lib = { order: string[]; apps: Record<string, unknown>; data: object };

it.each(Array.from({ length: 12 }, (_, i) => i + 1))("seed %i", async (seed) => {
  const r = random(seed * 7919), net = fakeRelays(3);
  net.relays.forEach((x) => (x.byId = true));
  let now = 1.8e12, skew = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now + skew);
  const device = () => {
    const disk = new Map<string, string>(), store = crdt.load(), fast = r() < 0.3 ? 120_000 : 0;
    let seen = 0, done = false;
    const d = {
      fast,
      use: () => { skew = fast; vi.stubGlobal("localStorage", { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) }); },
      sync: async (pool: Pool = net.pool) => {
        await syncCrdt(nostrIo(net.address, s, pool, 0, 5), s, store, { get: () => seen, set: (n) => (seen = Math.max(n, seen)), had: () => done });
        done = true;
      },
      names: () => Object.keys((crdt.snapshot(store) as Partial<Lib>).apps ?? {}).sort(),
      add: (name: string) => {
        const was = crdt.snapshot(store) as Partial<Lib>;
        crdt.edit(store, was as never, { order: [], data: {}, ...was, apps: { ...was.apps, [name]: { name, about: name.repeat(2500) } } } as never);
      },
    };
    return d;
  };
  // Each app is about 10 KB: from the third one on the blob travels in parts, and a seed stays a few seconds of signing
  const devices = Array.from({ length: 2 + Math.floor(r() * 3) }, device), stored: string[] = [];
  /** A writer killed at its n-th publish. */
  const killed = (n: number): Pool => ({ ...net.pool, publish: ((urls: string[], e: Event) => { if (n-- <= 0) throw new Error("app killed"); return net.pool.publish(urls, e); }) as Pool["publish"] });

  for (let step = 0; step < 14; step++) {
    now += 45_000;
    for (const x of net.relays) Object.assign(x, { down: r() < 0.15, mute: r() < 0.15, drop: r() < 0.1 ? () => true : () => false });
    if (r() < 0.15) { // a relay loses one part
      const x = net.relays[Math.floor(r() * 3)], part = [...x.events].find(([, e]) => dTag(e) !== s.id);
      if (part) x.events.delete(part[0]);
    }
    const together = devices.filter(() => r() < 0.5);
    await Promise.all(together.map(async (d, i) => {
      const name = `s${step}d${devices.indexOf(d)}`;
      d.add(name);
      if (!i) d.use();
      const kill = r() < 0.2;
      await d.sync(kill ? killed(Math.floor(r() * 4)) : net.pool).then(() => stored.push(name), () => undefined); // only a round that finished counts as stored
    }));
  }

  net.relays.forEach((x) => Object.assign(x, { down: false, mute: false, drop: () => false }));
  if (seed % 2) net.relays.forEach((x) => [...x.events].filter(([, e]) => dTag(e).endsWith(":0")).forEach(([k]) => x.events.delete(k))); // every other seed ends on a space nobody can read
  net.relays.forEach((x) => Object.assign(x, { down: false, mute: false, drop: () => false }));
  if (seed % 2) { const newcomer = device(); newcomer.use(); await expect(newcomer.sync()).rejects.toThrow(/reached every relay/); }
  for (let round = 0; round < 6; round++) for (const d of devices) { now += 45_000; d.use(); await d.sync().catch((e) => { if (round > 3) throw e; }); }
  const reader = device();
  reader.use();
  await reader.sync();
  expect(stored.length).toBeGreaterThan(0);
  expect(reader.names()).toEqual(expect.arrayContaining(stored));
  for (const d of devices) expect(d.names()).toEqual(reader.names());
}, 60_000);
