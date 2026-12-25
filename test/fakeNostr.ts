// Public Nostr relays in memory: several relays, each keeping replaceable events (kind 30078 per author + d; the newer created_at stands), which can
// be down (no connection), mute (connected, no answer), drop a publish,
// or break a tie in the same second by the lowest id (NIP-01) instead of by arrival. No network.
import type { Event, Filter } from "nostr-tools";
import type { Pool } from "@utopia/sync/nostr";

export const dTag = (e: Event) => e.tags.find((t) => t[0] === "d")![1];
export type FakeRelay = { url: string; events: Map<string, Event>; down: boolean; mute: boolean; byId: boolean; drop: (e: Event) => boolean };

export function fakeRelays(n = 2) {
  const list: FakeRelay[] = Array.from({ length: n }, (_, i) => ({ url: `wss://r${i}.test`, events: new Map(), down: false, mute: false, byId: false, drop: () => false }));
  const address = `nostr:${list.map((r) => r.url).join(",")}`;
  const at = (url: string) => list.find((r) => url.replace(/\/$/, "") === r.url)!;
  const match = (r: FakeRelay, f: Filter) => [...r.events.values()].filter((e) => f.authors!.includes(e.pubkey) && f["#d"]!.includes(dTag(e)));
  const pool = {
    querySync: async (urls: string[], f: Filter) => urls.map(at).filter((r) => !r.down && !r.mute).flatMap((r) => match(r, f)),
    ensureRelay: async (url: string) => {
      const r = at(url);
      if (r.down) throw new Error("connection failed");
      return {
        subscribe: (filters: Filter[], o: { onevent: (e: Event) => void; oneose: () => void }) => {
          if (!r.mute) queueMicrotask(() => (match(r, filters[0]).forEach(o.onevent), o.oneose()));
          return { close: () => undefined };
        },
      };
    },
    publish: (urls: string[], e: Event) => urls.map(async (u) => {
      const r = at(u);
      if (r.down) throw new Error("connection failed");
      if (r.drop(e)) return "dropped";
      const k = `${e.pubkey}:${dTag(e)}`, was = r.events.get(k);
      if (!was || was.created_at < e.created_at || (was.created_at === e.created_at && (!r.byId || e.id < was.id))) r.events.set(k, e);
      return "ok";
    }),
  } as unknown as Pool;
  return { pool, relays: list, address };
}
