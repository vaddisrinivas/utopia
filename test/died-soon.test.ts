// @vitest-environment jsdom
// Which start counts as one that died (ADR 0174): the version was in front, had run under a minute, and nobody left it or started it anew. The start after one: test/floor.test.tsx.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ id: "bad", state: "active", heard: [] as ((s: string) => void)[], reload: vi.fn(async () => undefined), downloading: false, answer: (_: object) => {}, fetched: vi.fn(async () => undefined), cured: vi.fn(async () => undefined) }));
vi.mock("expo-updates", () => ({ get latestContext() { return { isDownloading: phone.downloading }; }, checkForUpdateAsync: () => new Promise((r) => (phone.answer = r)), fetchUpdateAsync: phone.fetched, reloadAsync: phone.cured }));
vi.mock("expo", () => ({ reloadAppAsync: phone.reload, requireOptionalNativeModule: () => ({ isEnabled: true, isEmbeddedLaunch: false, runtimeVersion: "android-1", updateId: phone.id }) }));
vi.mock("react-native", async (o) => ({ ...(await o<object>()), AppState: { get currentState() { return phone.state; }, addEventListener: (_: string, f: (s: string) => void) => (phone.heard.push(f), { remove() {} }) } }));
const start = async () => { vi.resetModules(); phone.heard.length = 0; const u = await import("@utopia/native/updates"), { waiting } = await import("@utopia/util/floor"); return { ...u, waiting }; };
beforeEach(() => { localStorage.clear(); phone.id = "bad"; phone.state = "active"; vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

it("closed by itself within a minute: the next start waits, another version doesn't", async () => {
  expect((await start()).waiting()).toBe(false);
  const next = await start();
  expect(next.waiting()).toBe(true);
  next.goOn();
  expect([next.waiting(), (await start()).waiting()]).toEqual([false, false]);
  phone.id = "cure";
  expect((await start()).waiting()).toBe(false);
});
it("up for a minute, left by the person, or started anew on purpose: it ended well", async () => {
  await start(); vi.advanceTimersByTime(60_000);
  expect((await start()).waiting()).toBe(false);
  phone.heard.forEach((f) => f("inactive"));
  const again = await start();
  expect(again.waiting()).toBe(false);
  again.endedWell();
  expect((await start()).waiting()).toBe(false);
});
it("woken in the background and stopped by the phone: not a start anybody saw", async () => {
  phone.state = "background";
  await start();
  expect((await start()).waiting()).toBe(false);
});
it("after one that died the phone says background while it opens: it starts once more, and that start waits", async () => {
  await start();
  phone.state = "background";
  expect((await start()).waiting()).toBe(false); // nobody sees it yet: nothing is held up
  phone.heard.forEach((f) => f("inactive"));
  phone.heard.forEach((f) => f("active"));
  expect(phone.reload).toHaveBeenCalledTimes(1);
  const next = await start(); // still "background": a person did open it
  expect(next.waiting()).toBe(true);
  next.goOn();
  phone.heard.forEach((f) => f("active"));
  expect([phone.reload.mock.calls.length, next.waiting()]).toEqual([1, false]);
});
// Expo asks and downloads by itself at every start, and holds the app's own question back until that is done: on a slow line far longer than 3 seconds
it("the cure is already on its way: the start waits for it, however slow the line; without one it goes on after 3 seconds", async () => {
  await start();
  const slow = await start(), cure = slow.takeNewest(false);
  phone.downloading = true;
  await vi.advanceTimersByTimeAsync(40_000);
  expect(phone.cured).not.toHaveBeenCalled();
  phone.answer({ isAvailable: true, manifest: { id: "cure" } });
  expect(await cure).toBe(true);
  expect([phone.fetched.mock.calls.length, phone.cured.mock.calls.length]).toEqual([1, 1]);
  phone.downloading = false;
  await start();
  const none = (await start()).takeNewest(false);
  await vi.advanceTimersByTimeAsync(3000);
  expect(await none).toBe(false);
  await start();
  const stuck = (await start()).takeNewest(false);
  phone.downloading = true;
  await vi.advanceTimersByTimeAsync(200_000);
  expect(await stuck).toBe(false); // three minutes at most
});
