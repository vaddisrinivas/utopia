// Buttons tapped fast on one phone: each tap is done, whichever widget or run it comes from, one on top of the other.
import { beforeEach, expect, it, vi } from "vitest";
import { CATALOG_ID } from "@utopia/runtime/package";

const store = new Map<string, string>(), hears: ((e: object) => void)[] = [];
let kept: Record<string, { k: string; at: number }[]> = {};
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) } }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
vi.mock("expo-widgets", () => ({ addUserInteractionListener: (f: (e: object) => void) => (hears.push(f), { remove: () => void hears.splice(hears.indexOf(f), 1) }) }));
vi.mock("@utopia/native/reminders", () => ({ tell: () => undefined }));
vi.mock("../packages/native/reminders", () => ({ tell: () => undefined }));
const asked: [string, unknown][] = [];
vi.mock("@utopia/device/device", async (orig) => ({ ...(await orig<object>()), native: async (kind: string, args: unknown) => { asked.push([kind, args]); await new Promise((ok) => setTimeout(ok, 5)); return kind === "device" ? `answer ${asked.length}` : undefined; } }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { library, screenSave } = await import("@utopia/device/device"), { AppRuntime } = await import("@utopia/runtime/runtime"), { runHeadless } = await import("@utopia/runner/headless"), { startActions } = await import("@utopia/native/actionWidget");

const n = () => (library.data("cups") as { n: number }).n, settle = () => new Promise((r) => setTimeout(r, 30));
beforeEach(() => {
  store.clear(); asked.length = 0; hears.length = 0; kept = { UtopiaActions: [], Utopia: [] };
  library.install({ name: "Cups", description: "Cups", utopia: { v: 1, id: "cups", actions: { more: [{ inc: "/n" }], slow: [{ inc: "/asked" }, { native: "device", into: "/seen" }, { inc: "/n" }], buzz: [{ inc: "/n" }, { native: "haptic", args: { n: { "@path": "/n" } } }], which: [{ native: "device", args: { of: { "@path": "/n" } }, into: "/seen" }, { inc: "/runs" }] } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { n: 0 }, components: [{ id: "root", component: "Text", text: "Cups" }] } }] } as never);
  library.grant("cups"); library.save("cups", { n: 5 });
  store.set("utopia:quick", JSON.stringify([{ key: "more", label: "More", ask: { do: "run", app: "cups", action: "more" } }]));
});
const start = () => ["UtopiaActions", "Utopia"].map((source) => startActions(() => undefined, async () => kept[source]!, source));
const say = (source: string, at: number) => [...hears].forEach((f) => f({ source, target: "more", timestamp: at }));

it("two quick taps on one widget, kept by it or told by their events only: both are done", async () => {
  const stop = start(), at = Date.now(); await settle();
  kept.Utopia = [{ k: "more", at }, { k: "more", at: at + 80 }]; say("Utopia", at + 5); say("Utopia", at + 85); await settle();
  expect(n()).toBe(7);
  kept.Utopia = []; say("Utopia", at + 1000); say("Utopia", at + 1080); await settle();
  expect(n()).toBe(9);
  stop.forEach((f) => f());
});

it("a tap on each of two widgets at the same moment: both are done", async () => {
  const stop = start(), at = Date.now(); await settle();
  say("UtopiaActions", at); say("Utopia", at + 1); await settle();
  expect(n()).toBe(7);
  stop.forEach((f) => f());
});

it("three runs at once from anywhere on this phone: each is done on top of the last", async () => {
  expect((await Promise.all([1, 2, 3].map(() => runHeadless("cups", "more")))).map((r) => r.ok)).toEqual([true, true, true]);
  expect(n()).toBe(8);
});

it("a run that waits for the device while others tap: all are done, and each run asks the device once", async () => {
  const runs = [runHeadless("cups", "slow"), runHeadless("cups", "more"), runHeadless("cups", "slow"), runHeadless("cups", "more")];
  library.save("cups", { ...library.data("cups")!, mine: "typed meanwhile" });
  expect((await Promise.all(runs)).map((r) => r.ok)).toEqual([true, true, true, true]);
  expect(library.data("cups")).toMatchObject({ n: 9, asked: 2, mine: "typed meanwhile" });
  expect(asked.length).toBe(2);
});

it("a tap that also buzzes, twice at once: two counts and two buzzes, not three", async () => {
  await Promise.all([runHeadless("cups", "buzz"), runHeadless("cups", "buzz")]);
  expect([n(), asked.length]).toEqual([7, 2]);
});

it("an answer about something that is different now isn't written as if it were about the new: the rest that was saved meanwhile stays", async () => {
  const run = runHeadless("cups", "which"); library.save("cups", { ...library.data("cups")!, n: 50 });
  expect((await run).ok).toBe(true);
  expect([library.data("cups"), asked]).toMatchObject([{ n: 50, runs: 1, seen: "answer 1" }, [["device", { of: 5 }]]]);
});

/** The open app as useApp.ts keeps it: its saves through `screenSave`, and what is saved elsewhere shown unless an action is going. */
function openApp() {
  let keep = screenSave("cups"), quiet = false;
  const rt = new AppRuntime(library.get("cups")!, library.data("cups"), { save: (d) => { if (!quiet && keep(d)) queueMicrotask(look); }, native: async () => { await settle(); return "answer"; } });
  const look = () => {
    if (rt.acting || JSON.stringify(library.data("cups")) === JSON.stringify(rt.data)) return;
    quiet = true; keep = screenSave("cups"); try { rt.take(library.data("cups")); } finally { quiet = false; }
  };
  return { rt, stop: library.onSave((id) => void (id === "cups" && queueMicrotask(look))) };
}

it.each([["at once", "more", 7, 0], ["that waits for the device", "slow", 7, 1]])("a tap in the open app %s, and a widget's at the same moment: both are done, whichever comes first", async (_, action, count, of) => {
  for (const widgetFirst of [true, false]) {
    library.save("cups", { n: 5 });
    const app = openApp(), taps = [() => runHeadless("cups", "more"), () => app.rt.call(action)];
    await Promise.all((widgetFirst ? taps : taps.reverse()).map((f) => f())); await settle();
    expect([n(), (library.data("cups") as { asked?: number }).asked ?? 0, (app.rt.data as { n: number }).n]).toEqual([count, of, count]);
    app.stop();
  }
});

it("an open app that never gets its answer doesn't hold a widget's tap for good", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  try {
    const rt = new AppRuntime(library.get("cups")!, library.data("cups"), { save: () => undefined, native: () => new Promise(() => undefined) });
    void rt.call("slow");
    const tap = runHeadless("cups", "more"); await vi.advanceTimersByTimeAsync(11_000);
    expect([(await tap).ok, n()]).toEqual([true, 6]);
  } finally { vi.useRealTimers(); }
});
