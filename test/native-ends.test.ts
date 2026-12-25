// Every device call ends: result, refusal, cancel or time limit, and leaves no listener behind. The table is the registry itself,
// so a new call that can wait forever fails here. Sensors and system screens are faked as never answering.
import { expect, it, vi } from "vitest";

const subs = vi.hoisted(() => ({ open: 0 }));
const auto = vi.hoisted(() => function auto(): Record<string, unknown> {
  const listen = () => (subs.open++, { remove: () => void subs.open-- });
  return new Proxy({} as Record<string, unknown>, { get: (t, k) => (typeof k !== "string" || k === "then" ? undefined : (t[k] ??= /^(add\w*Listener|on[A-Z])/.test(k) ? vi.fn(listen) : k === "createAudioPlayer" ? vi.fn(auto) : /^[A-Z]/.test(k) ? auto() : vi.fn(async () => ({ granted: true, status: "granted" })))) });
});
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default }, AppState: { currentState: "active", addEventListener: () => (subs.open++, { remove: () => void subs.open-- }) } }));
vi.mock("expo-audio", () => auto());
vi.mock("expo-battery", () => auto());
vi.mock("expo-brightness", () => auto());
vi.mock("expo-device", () => auto());
vi.mock("expo-keep-awake", () => auto());
vi.mock("expo-localization", () => auto());
vi.mock("expo-media-library", () => auto());
vi.mock("expo-network", () => auto());
vi.mock("expo-print", () => auto());
vi.mock("expo-calendar/legacy", () => auto());
vi.mock("expo-camera", () => auto());
vi.mock("expo-clipboard", () => auto());
vi.mock("expo-constants", () => auto());
vi.mock("expo-contacts/legacy", () => auto());
vi.mock("expo-local-authentication", () => auto());
vi.mock("expo-speech-recognition", () => auto());
vi.mock("expo-document-picker", () => auto());
vi.mock("expo-file-system", () => auto());
vi.mock("expo-haptics", () => auto());
vi.mock("expo-image-picker", () => auto());
vi.mock("expo-location", () => auto());
vi.mock("expo-notifications", () => auto());
vi.mock("expo-sensors", () => auto());
vi.mock("expo-sharing", () => auto());
vi.mock("expo-speech", () => auto());
vi.mock("expo-modules-core", () => auto());

const { natives } = await import("@utopia/native/registry");
const { native } = await import("@utopia/native/device");
const { release } = await import("@utopia/util/held");

const FULL = { text: "hi", uri: "https://example.com/a.png", url: "https://example.com/a.json", title: "T", lat: 1.5, lng: 2.25, seconds: 5, type: "steps", on: true, write: "x", keep: false };

it("every call, with and without arguments, has ended after 10 minutes and the screen closing", async () => {
  const realTimeout = setTimeout; // a lazy import takes real time, which the fake clock does not give
  vi.useFakeTimers();
  globalThis.fetch = vi.fn(async () => new Response('{"ok":true}')) as unknown as typeof fetch;
  const stuck: string[] = [];
  for (const kind of natives.keys()) for (const args of [undefined, FULL]) {
    let ended = false;
    void native(kind, args, "ends").then(() => (ended = true), () => (ended = true));
    for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(60_000);
    release("ends");
    for (let i = 0; i < 100 && !ended; i++) {
      await new Promise((r) => realTimeout(r, 50));
      await vi.advanceTimersByTimeAsync(60_000);
    }
    if (!ended) stuck.push(`${kind}${args ? " (args)" : ""}`);
  }
  expect(stuck).toEqual([]);
  expect(subs.open).toBe(0);
  vi.useRealTimers();
}, 60_000);

it("a sensor that never answers is let go at its limit and when the screen closes", async () => {
  vi.useFakeTimers();
  for (const kind of ["motion", "pressure", "dictate", "scan"]) {
    const call = native(kind, undefined, "ends").then(() => "ended", () => "ended");
    await vi.advanceTimersByTimeAsync(100);
    release("ends");
    await vi.advanceTimersByTimeAsync(100);
    expect([kind, await call, subs.open]).toEqual([kind, "ended", 0]);
  }
  vi.useRealTimers();
});
