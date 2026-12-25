// @no-shell
// An erased device keeps nothing: the log of outgoing requests is written a second after a request, so it must not land after the erase.
import { expect, it, vi } from "vitest";
import { netFetch } from "@utopia/net/fetch";
import { takePagesDown } from "@utopia/sync/publish";

it("writes no request log once the device is erased, neither the one waiting nor a later one", async () => {
  const disk = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) });
  vi.useFakeTimers();
  const get = netFetch("notes", { real: async () => new Response("ok") });
  await get("https://relay.example.test/a");
  disk.set("utopia:erased", "1"); // eraseAll, with the write still waiting
  await vi.advanceTimersByTimeAsync(1100);
  await get("https://relay.example.test/packet"); // the last packet, sent from the erased device
  await vi.advanceTimersByTimeAsync(1100);
  expect([...disk.keys()]).toEqual(["utopia:erased"]);
  disk.delete("utopia:erased"); // the person starts over: logging goes on, without what was before
  await get("https://relay.example.test/new");
  await vi.advanceTimersByTimeAsync(1100);
  expect(JSON.parse(disk.get("utopia:egress")!)).toHaveLength(1);
});

it("taking pages down does not fail where the store is gone by the time it runs", async () => {
  vi.stubGlobal("localStorage", undefined);
  await expect(takePagesDown()).resolves.toEqual([]);
  vi.unstubAllGlobals();
});
