// A photo goes only when nothing names it and it has been seen so on two days the device was on, whatever the clock says.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ls } from "./backupWorld";

const files = new Map<string, unknown>(), name = (r: unknown) => decodeURIComponent(String(r).split("/__media/").pop()!);
vi.stubGlobal("caches", { open: async () => ({ match: async (r: unknown) => files.get(name(r)), put: async (r: unknown, v: unknown) => void files.set(name(r), v), delete: async (r: unknown) => files.delete(name(r)) }) });
vi.stubGlobal("location", { origin: "https://t.test" });
const { library } = await import("@utopia/device/device");
const media = await import("@utopia/device/mediaStore"), { sweep, mediaKey } = media;
const { parsePackage } = await import("@utopia/runtime/package");

const NOW = new Date(2026, 11, 23, 12).getTime(), DAY = 864e5, n = "f-habits-0123456789abcdef.jpg", file = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
const store = new Set<string>(), rm = async (x: string) => void store.delete(x), wait = () => new Promise((r) => setTimeout(r, 0));
/** The device is on at `at`: the day is seen, then a sync round looks at the names it knows. */
const round = async (at: number) => { vi.setSystemTime(at); library.daySeen(); await wait(); await sweep([n], rm); };
const here = () => [files.has(n), store.has(n)], names = (on: boolean) => library.save("habits", { habits: on ? [{ id: "a", name: "a", photo: `media:${n}` }] : [] });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW }); ls.clear(); files.clear(); store.clear();
  library.install(parsePackage(file)); library.daySeen();
  files.set(name(mediaKey(n)), {}); store.add(n);
  (media as { fresh?: Map<string, number> }).fresh?.set(n, NOW); // as 2.8.7 noted a photo just taken
});
afterEach(() => vi.useRealTimers());

it("taken in the minute the clock jumps ahead, before its app has saved it: still there, and after the clock is right again", async () => {
  await round(NOW + 1000);
  for (const at of [366 * DAY, 2000, 800 * DAY, 3000]) { await round(NOW + at); expect(here(), `${at}`).toEqual([true, true]); }
  names(true); await round(NOW + DAY); await round(NOW + 5 * DAY);
  expect(here()).toEqual([true, true]);
});
it("named by nothing: there the same day and the next, gone after", async () => {
  await round(NOW + 3600e3); expect(here()).toEqual([true, true]);
  await round(NOW + DAY); expect(here()).toEqual([true, true]);
  await round(NOW + 2 * DAY); expect(here()[0]).toBe(false);
  for (let i = 3; i < 6; i++) await round(NOW + i * DAY);
  expect(here()).toEqual([false, false]);
});
it("named again in between: the wait starts anew", async () => {
  await round(NOW); names(true); await round(NOW + DAY); names(false); ls.delete("utopia:history:habits");
  await round(NOW + 2 * DAY); await round(NOW + 3 * DAY); expect(here()).toEqual([true, true]);
});
it("the same file kept again after it was dropped: the wait starts anew", async () => {
  await round(NOW); await round(NOW + DAY); await round(NOW + 2 * DAY); files.set(name(mediaKey(n)), {}); media.taken(n); store.add(n);
  await round(NOW + 2 * DAY + 1000); expect(here()).toEqual([true, true]);
});
it("in a removed app: kept with it", async () => {
  names(true); library.remove("habits");
  for (let i = 0; i < 5; i++) await round(NOW + i * DAY);
  expect(here()).toEqual([true, true]);
});
it("a store that fails is asked again", async () => {
  await round(NOW); await round(NOW + DAY);
  vi.setSystemTime(NOW + 2 * DAY); ls.set("utopia:days", JSON.stringify({ day: "2026-12-25", n: 3, seen: { "2026-12-23": 1, "2026-12-24": 2, "2026-12-25": 3 } }));
  await expect(sweep([n], async () => { throw new Error("offline"); })).rejects.toThrow("offline");
  await sweep([n], rm); expect(store.has(n)).toBe(false);
});
