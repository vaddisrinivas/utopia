// @vitest-environment jsdom
// Code older than its data writes nothing and says so (ADR 0174, packages/util/floor.ts); a lock or an erase still goes through.
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bolted, floorOf, READS, tooNew } from "@utopia/util/floor";
import { mirror } from "@utopia/sync/storage/kv";

const did = vi.hoisted(() => ({ reload: vi.fn(async () => undefined), erase: vi.fn(async (): Promise<string[]> => []), started: [] as string[], check: vi.fn(async () => ({ isAvailable: false })), fetch: vi.fn(async () => undefined), update: vi.fn(async () => undefined), enabled: true, native: null as null | { isEnabled: boolean; isEmbeddedLaunch: boolean; runtimeVersion: string } }));
vi.doMock("expo-network", () => ({ getNetworkStateAsync: async () => ({ type: "CELLULAR" }), NetworkStateType: { CELLULAR: "CELLULAR" } }));
vi.mock("expo-updates", () => ({ get isEnabled() { return did.enabled; }, checkForUpdateAsync: did.check, fetchUpdateAsync: did.fetch, reloadAsync: did.update }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-crypto", () => ({ getRandomValues: (a: Uint8Array) => a }));
vi.doMock("expo-system-ui", () => ({ setBackgroundColorAsync: async () => undefined }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: (n: string) => (n === "ExpoUpdates" ? did.native : null), reloadAppAsync: did.reload }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null, setStatusBarStyle: () => undefined }));
vi.doMock("expo-router", () => ({
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => false, canDismiss: () => false }, usePathname: () => "/", useRootNavigationState: () => ({ key: "k" }), DefaultTheme: { colors: {} },
  ThemeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Stack: Object.assign(() => <div data-testid="screens" />, { Screen: () => null }),
}));
vi.doMock("react-native-safe-area-context", async () => { const { View } = await import("react-native"); return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }; });
vi.doMock("@utopia/native/storage", () => ({}));
vi.doMock("@utopia/native/erase", async () => ({ eraseAll: did.erase, clearSearch: async () => undefined, goOnErasing: async () => undefined, cancelNotices: async () => undefined }));
for (const [m, name] of [["../packages/runner/flows", "flows"], ["../packages/native/widget", "widget"], ["../src/shell/voice", "voice"]] as const)
  vi.doMock(m, async (orig) => { const real = await orig<Record<string, unknown>>(); return { ...real, [`start${name[0].toUpperCase()}${name.slice(1)}`]: () => (did.started.push(name), () => undefined) }; });

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
const all = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).sort().map((k) => [k, localStorage.getItem(k)!]));
async function start(saved: Record<string, string>) {
  vi.resetModules();
  Object.entries(saved).forEach(([k, v]) => localStorage.setItem(k, v));
  const { default: RootLayout } = await import("../src/app/_layout");
  render(<RootLayout />);
  await settle();
}
beforeEach(() => { localStorage.clear(); did.started.length = 0; did.enabled = true; did.native = null; for (const f of [did.reload, did.erase, did.check, did.fetch, did.update]) f.mockClear(); });
afterEach(async () => {
  cleanup();
  await (await import("../packages/runtime/startersLoad")).loadStarters();
  await settle();
  await vi.dynamicImportSettled(); // the tools the layout loads on the side
});

// Ask Utopia's engine is loaded by a 3 s timer the shell sets (src/shell/sys/chat.ts). A timer set after those fires after them: then its import is awaited.
afterAll(async () => { await new Promise((r) => setTimeout(r, 3000)); await vi.dynamicImportSettled(); });
describe("the form of the data", () => {
  it("missing is 1; anything that isn't a whole number is too new", () => {
    expect([floorOf(null), floorOf(undefined), floorOf("1"), floorOf("2")]).toEqual([1, 1, 1, 2]);
    for (const bad of ["", "0", "-1", "1.5", "two", "null"]) expect(tooNew(bad), bad).toBe(true);
    expect([tooNew(null), tooNew(String(READS)), tooNew(String(READS + 1))]).toEqual([false, false, true]);
  });
  it("over newer data every write is refused but what a lock or an erase writes", () => {
    expect(bolted("utopia:data:notes")).toBe(false);
    localStorage.setItem("utopia:floor", "99");
    for (const k of ["utopia:data:notes", "utopia:apps", "utopia:crdt", "theme"]) expect(bolted(k), k).toBe(true);
    for (const k of ["utopia:held", "utopia:orders", "utopia:packet", "utopia:lockNames", "utopia:erasing:shop", "utopia:stayOut", "utopia:erased", "utopia:wiped", "utopia:phonefind"]) expect(bolted(k), k).toBe(false);
  });
  it("the web's store refuses them too, and still removes", async () => {
    const real = new Map<string, string>([["utopia:floor", "99"], ["theme", "dark"]]);
    const store = await mirror({ get length() { return real.size; }, key: (i: number) => [...real.keys()][i] ?? null, getItem: (k: string) => real.get(k) ?? null, setItem: (k: string, v: string) => void real.set(k, v), removeItem: (k: string) => void real.delete(k), clear: () => real.clear() } as Storage);
    vi.stubGlobal("localStorage", store);
    store.setItem("theme", "light");
    store.setItem("utopia:data:notes", "{}");
    store.setItem("utopia:held", "{}");
    expect([store.getItem("theme"), store.getItem("utopia:data:notes"), store.getItem("utopia:held")]).toEqual(["dark", null, "{}"]);
    store.removeItem("theme");
    expect(store.getItem("theme")).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("a start over newer data", () => {
  it("says so and starts nothing: nothing drawn, run or written", async () => {
    await start({ "utopia:floor": "99", "utopia:apps": '["notes"]', "utopia:data:notes": '{"pages":[]}' });
    expect(screen.getByText("Your data here comes from a newer Utopia.")).toBeTruthy();
    expect(screen.getByText("It is safe. Update Utopia to open it.")).toBeTruthy();
    expect(screen.queryByTestId("screens")).toBeNull();
    expect(did.started).toEqual([]);
    expect([all()["utopia:floor"], all()["utopia:apps"], all()["utopia:data:notes"]]).toEqual(["99", '["notes"]', '{"pages":[]}']); // (this store has no bolt: the bolt has its own cases above)
  });
  it("takes a newer signed copy where one is offered", async () => {
    did.check.mockResolvedValueOnce({ isAvailable: true, manifest: { id: "n" } } as never);
    did.native = { isEnabled: true, isEmbeddedLaunch: false, runtimeVersion: "android-1" };
    await start({ "utopia:floor": "2" });
    await settle();
    expect([did.fetch.mock.calls.length, did.update.mock.calls.length]).toEqual([1, 1]);
  });
  it("a locked device is locked first; an erase still starts", async () => {
    await start({ "utopia:floor": "99", "utopia:held": JSON.stringify({ by: "Asha's phone", at: 1, erase: true }) });
    expect(did.erase).toHaveBeenCalledTimes(1);
  });
});

describe("the first start after an install", () => {
  const shell = (isEmbeddedLaunch: boolean) => ({ isEnabled: true, isEmbeddedLaunch, runtimeVersion: "android-1" });
  const DATA = { "utopia:apps": '["notes"]', "utopia:data:notes": '{"pages":[]}' };
  it("over its own copy it only fetches: nothing drawn, run or changed, and it says the data is safe", async () => {
    did.native = shell(true);
    await start(DATA);
    expect(screen.getByText("Getting Utopia ready")).toBeTruthy();
    expect(screen.getByText(/Your data is safe on this device/).textContent).toContain("about 50 MB");
    expect(screen.getByText("Try again")).toBeTruthy();
    const { heldView } = await import("../src/shell/held");
    expect([heldView({ state: "fetch" }).glyph, heldView({ state: "fetch", tick: "9" }).busy, heldView({ state: "fetch", failed: "?" }).busy, heldView({ state: "lock" }).glyph]).toEqual(["download", [{ name: "circle-slice-2" }], [], "lock-outline"]);
    expect(heldView({ state: "fetch", failed: "?", net: "none" }).text).toContain("No internet connection.");
    expect(screen.queryByTestId("screens")).toBeNull();
    expect(did.started).toEqual([]);
    expect([all()["utopia:apps"], all()["utopia:data:notes"], all()["utopia:fetched"]]).toEqual(['["notes"]', '{"pages":[]}', undefined]);
    expect((await import("@utopia/util/floor")).bolted("utopia:data:notes")).toBe(true);
  });
  it("takes the version that is there and starts it", async () => {
    did.native = shell(true);
    did.check.mockResolvedValueOnce({ isAvailable: true, manifest: { id: "a" } } as never);
    await start(DATA);
    expect([did.fetch.mock.calls.length, did.update.mock.calls.length]).toEqual([1, 1]);
  });
  it("under a downloaded version it opens and marks this shell; its own copy opens from then on", async () => {
    did.native = shell(false);
    await start(DATA);
    expect([screen.queryByText("Getting Utopia ready"), all()["utopia:fetched"]]).toEqual([null, "android-1"]);
    cleanup();
    await (await import("../packages/runtime/startersLoad")).loadStarters(); // its late timer runs while these modules still stand
    await settle();
    did.native = shell(true);
    await start({});
    expect(screen.queryByText("Getting Utopia ready")).toBeNull();
    expect(screen.getByTestId("screens")).toBeTruthy();
  });
});
