// @vitest-environment jsdom
// Code older than its data writes nothing and says so (ADR 0174, packages/util/floor.ts); a lock or an erase still goes through.
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bolted, floorOf, READS, tooNew } from "@utopia/util/floor";
import { mirror } from "@utopia/sync/storage/kv";

const did = vi.hoisted(() => ({ reload: vi.fn(async () => undefined), erase: vi.fn(async (): Promise<string[]> => []), options: undefined as undefined | ((x: object) => { title?: string }), layout: undefined as undefined | ((x: object) => ReactNode), started: [] as string[], check: vi.fn(async () => ({ isAvailable: false })), fetch: vi.fn(async () => undefined), update: vi.fn(async () => undefined), enabled: true, native: null as null | { isEnabled: boolean; isEmbeddedLaunch: boolean; runtimeVersion: string; updateId?: string } }));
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
  Stack: Object.assign((p: { screenOptions: (x: object) => { title?: string }; screenLayout?: (x: object) => ReactNode }) => { did.options = p.screenOptions; did.layout = p.screenLayout; return <div data-testid="screens" />; }, { Screen: () => null }),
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

describe("a version that died soon after its last start", () => {
  beforeEach(() => void vi.stubGlobal("fetch", async () => new Response("", { status: 404 }))); // the shell opens and asks for its list of tools
  afterAll(() => void vi.unstubAllGlobals());
  const bad = { isEnabled: true, isEmbeddedLaunch: false, runtimeVersion: "android-1", updateId: "bad" }, UP = "utopia:up";
  it("runs nothing until the newer version is here, and starts that", async () => {
    did.native = bad;
    did.check.mockResolvedValueOnce({ isAvailable: true, manifest: { id: "cure" } } as never);
    did.fetch.mockReturnValueOnce(new Promise((ok) => setTimeout(ok, 60)));
    await start({ [UP]: "bad" });
    expect([!!screen.queryByText("Getting Utopia ready"), screen.queryByTestId("screens"), did.started]).toEqual([true, null, []]);
    await settle(); await settle();
    expect([did.update.mock.calls.length, all()[UP]]).toEqual([1, undefined]);
  });
  it("without a newer one it goes on by itself, and the start after that isn't held up", async () => {
    did.native = bad;
    await start({ [UP]: "bad" });
    await settle();
    expect([did.check.mock.calls.length, did.update.mock.calls.length, did.reload.mock.calls.length, all()[UP]]).toEqual([1, 0, 1, undefined]);
    cleanup();
    await start({});
    expect(screen.getByTestId("screens")).toBeTruthy();
  });
  it("another version than the one that died starts at once", async () => {
    did.native = { ...bad, updateId: "cure" };
    await start({ [UP]: "bad" });
    expect([screen.queryByText("Getting Utopia ready"), did.check.mock.calls.length]).toEqual([null, 0]);
  });
});

describe("keys of an earlier install (native/newInstall.ts leaves the mark)", () => {
  beforeEach(() => void vi.stubGlobal("fetch", async () => new Response("", { status: 404 })));
  afterAll(() => void vi.unstubAllGlobals());
  const code = JSON.stringify({ relay: "", code: "old-code" });
  const asks = async () => { (await import("@utopia/net/secrets")).setSecret("sync", code); await start({ "utopia:before": "1" }); (await import("@utopia/net/secrets")).setSecret("sync", code); };
  const press = async (name: string) => { screen.getByText(name).click(); await settle(); await settle(); };
  const left = async () => [(await import("@utopia/net/secrets")).secret("sync"), all()["utopia:before"], did.reload.mock.calls.length];
  it("asks before anything runs, and uses them when told to; the start after it isn't taken for one that follows a crash", async () => {
    did.native = { isEnabled: true, isEmbeddedLaunch: false, runtimeVersion: "android-1", updateId: "ok" };
    await asks();
    expect(all()["utopia:up"]).toBe("ok");
    expect([!!screen.getByText("Utopia was on this iPhone before."), screen.queryByTestId("screens"), did.started]).toEqual([true, null, []]);
    await press("Use what was here before");
    expect([...(await left()), all()["utopia:up"]]).toEqual([code, "0", 1, undefined]); // "0": never asked again
  });
  it("starts fresh only after saying what that costs", async () => {
    await asks();
    await press("Start fresh");
    expect(screen.getByText(/can never be opened again/)).toBeTruthy();
    expect(await left()).toEqual([code, "1", 0]);
    await press("Start fresh");
    expect(await left()).toEqual(["", undefined, 1]);
  });
});

it("a screen that has not named itself yet shows no route name in the top bar", async () => {
  await start({});
  expect(did.options!({ navigation: { canGoBack: () => true } }).title).toBe(""); // without one the router shows "app/[id]/index"
});

/** A page that fails when told to, drawn as the stack draws each screen. */
const Page = ({ bad }: { bad?: boolean }) => { if (bad) throw new Error("this page broke"); return <p>a good page</p>; };
const drawnAs = (route: object, bad?: boolean) => <>{did.layout?.({ route, children: <Page bad={bad} /> }) ?? <Page bad={bad} />}</>;
it("a screen that fails says so in its own place, offers a report, and is gone after another link (ADR 0201)", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await start({}); cleanup();
  const { rerender } = render(drawnAs({ name: "app/[id]/index", params: { id: "notes" } }, true));
  for (const name of ["Try again", "Home", "Send this problem"]) expect(screen.getByRole("button", { name }), name).toBeTruthy();
  expect(screen.getByText("this page broke")).toBeTruthy();
  rerender(drawnAs({ name: "app/[id]/index", params: { id: "money" } }));
  expect(screen.getByText("a good page")).toBeTruthy();
  quiet.mockRestore();
});
it("Home that fails is left to the last screen there is, which has the frozen way in (ADR 0076)", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await start({}); cleanup();
  expect(() => render(drawnAs({ name: "index" }, true))).toThrow("this page broke");
  vi.mocked(console.error).mockRestore();
});
it("Home on the last screen there is tries the layout again first, or the message would stay (ADR 0201)", async () => {
  await start({}); cleanup();
  const { ErrorBoundary } = await import("../src/app/_layout"), { router } = await import("expo-router"), did: string[] = [];
  vi.mocked(router.replace).mockImplementation(() => void did.push("home"));
  render(<ErrorBoundary error={new Error("the layout broke")} retry={async () => void did.push("again")} />);
  await act(async () => screen.getAllByRole("button", { name: "Home" })[0]!.click());
  expect(did).toEqual(["again", "home"]);
});
