// @vitest-environment jsdom
// A held device, from a real start of the shell (src/app/_layout.tsx) with a library in it: nothing of it starts, draws or opens; an erase starts there; "Erased" stays.
// And one widget that can't be drawn says so on its own card instead of taking the screen down.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const did = vi.hoisted(() => ({ reload: vi.fn(async () => undefined), erase: vi.fn(async (): Promise<string[]> => []), search: vi.fn(async () => undefined), started: [] as string[], updates: null as object | null, opening: null as Promise<void> | null }));
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), openStorage: () => did.opening }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-crypto", () => ({ getRandomValues: (a: Uint8Array) => a }));
vi.doMock("expo-system-ui", () => ({ setBackgroundColorAsync: async () => undefined }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: (m: string) => (m === "ExpoUpdates" ? did.updates : null), reloadAppAsync: did.reload }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null, setStatusBarStyle: () => undefined }));
vi.doMock("expo-router", () => ({
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: () => false, canDismiss: () => false }, usePathname: () => "/", useRootNavigationState: () => ({ key: "k" }), DefaultTheme: { colors: {} },
  ThemeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Stack: Object.assign(() => <div data-testid="screens" />, { Screen: () => null }),
}));
vi.doMock("react-native-safe-area-context", async () => { const { View } = await import("react-native"); return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }; });
vi.doMock("@utopia/native/storage", () => ({}));
vi.doMock("@utopia/native/erase", async () => ({ eraseAll: did.erase, clearSearch: did.search, goOnErasing: async () => undefined, cancelNotices: async () => undefined }));
for (const [m, name] of [["../packages/runner/flows", "flows"], ["../packages/native/widget", "widget"], ["../src/shell/voice", "voice"]] as const)
  vi.doMock(m, async (orig) => { const real = await orig<Record<string, unknown>>(); return { ...real, [`start${name[0].toUpperCase()}${name.slice(1)}`]: () => (did.started.push(name), () => undefined) }; });

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
/** A new start of the shell over what the device has saved. */
async function start(saved: Record<string, string> = {}) {
  vi.resetModules();
  Object.entries(saved).forEach(([k, v]) => localStorage.setItem(k, v));
  const { default: RootLayout } = await import("../src/app/_layout");
  render(<RootLayout />);
  await settle();
  return { library: (await import("@utopia/device/device")).library, manage: await import("@utopia/net/manage") };
}
const held = (h: object) => ({ "utopia:held": JSON.stringify({ by: "Asha's phone", at: 1, ...h }) });
beforeEach(() => { localStorage.clear(); did.started.length = 0; did.opening = null; did.updates = null; did.reload.mockClear(); did.search.mockClear(); did.erase.mockReset().mockResolvedValue([]); });
afterEach(async () => {
  cleanup();
  await (await import("../packages/runtime/startersLoad")).loadStarters(); // still loading when the modules reset, it would land in a registry with no library
  await settle();
  await vi.dynamicImportSettled(); // the tools the layout loads on the side
});

describe("a held device, from the start of the shell", () => {
  it("locked: the locked screen at once, and no screen, sidebar, widget, reminder or voice", async () => {
    await start(held({}));
    expect(await screen.findByText("This device is locked")).toBeTruthy();
    expect(screen.getByText("Locked from Asha's phone. Unlock it from any of your other devices.")).toBeTruthy();
    expect(screen.queryByTestId("screens")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(did.started).not.toContain("flows");
    expect(did.started).not.toContain("voice");
    expect(did.erase).not.toHaveBeenCalled();
  });
  it("unlocked again: the start it left out runs, by starting anew", async () => {
    const { manage } = await start(held({}));
    await act(async () => void manage.setHeld(null));
    await settle();
    expect(did.reload).toHaveBeenCalled();
  });
  it("a start after one that died: the waiting page stays until Utopia starts anew, never a Home that goes blank", async () => {
    vi.doMock("expo-network", () => ({ getNetworkStateAsync: async () => ({ isConnected: true }), NetworkStateType: {}, addNetworkStateListener: () => ({ remove: () => undefined }) }));
    vi.doMock("expo-updates", () => ({ checkForUpdateAsync: async () => ({ isAvailable: false }), latestContext: {} }));
    did.updates = { isEnabled: true, isEmbeddedLaunch: false, runtimeVersion: "1", updateId: "u1" };
    const seen: string[] = [], look = () => seen.push(screen.queryByTestId("screens") ? "Home" : (document.body.textContent ?? "").includes("Couldn't get") ? "failed" : "waits");
    did.reload.mockImplementationOnce(async () => { look(); return new Promise<undefined>(() => undefined); }); // as on a phone: it takes a while, and nothing comes back
    const eyes = new MutationObserver(look);
    eyes.observe(document.body, { childList: true, subtree: true, characterData: true });
    await start({ "utopia:up": "u1" });
    await vi.waitFor(() => expect(did.reload).toHaveBeenCalledTimes(1));
    await settle();
    look();
    eyes.disconnect();
    expect(screen.getByText("Getting Utopia ready")).toBeTruthy();
    expect([...new Set(seen)]).toEqual(["waits"]);
  });
  it("where starting anew fails, the shell opens", async () => {
    did.reload.mockRejectedValueOnce(new Error("no"));
    const { manage } = await start(held({}));
    await act(async () => void manage.setHeld(null));
    await settle();
    expect(screen.getByTestId("screens")).toBeTruthy();
  });
  it("locked while running: the shell goes at once", async () => {
    const { manage } = await start();
    expect(screen.getByTestId("screens")).toBeTruthy();
    await act(async () => void manage.setHeld({ by: "", at: 1 }));
    expect(screen.queryByTestId("screens")).toBeNull();
    expect(await screen.findByText("This device is locked")).toBeTruthy();
  });
  it("being erased: the erase starts from the start, not from an app screen", async () => {
    await start(held({ erase: true }));
    expect(did.erase).toHaveBeenCalledTimes(1);
    expect(did.reload).toHaveBeenCalled();
  });
  it("being erased on the web and the Mac: nothing is erased before the saved data and keys are open", async () => {
    let open = () => {};
    did.opening = new Promise<void>((r) => (open = r));
    await start(held({ erase: true }));
    expect(did.erase).not.toHaveBeenCalled();
    await act(async () => open());
    await settle();
    expect(did.erase).toHaveBeenCalledTimes(1);
  });
  it("a place that refuses is named, and the device never says Erased", async () => {
    did.erase.mockResolvedValue(["keys", "saved data"]);
    await start(held({ erase: true }));
    expect(await screen.findByText("Still here: keys, saved data. This device stays locked and tries again at the next start.")).toBeTruthy();
    expect(screen.queryByText("Erased")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(did.erase).toHaveBeenCalledTimes(2);
    cleanup();
    await start(); // closed and opened again: it tries by itself, and the button is still there
    expect(did.erase).toHaveBeenCalledTimes(3);
    did.erase.mockResolvedValue([]);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await settle();
    expect(did.erase).toHaveBeenCalledTimes(4);
    expect(did.reload).toHaveBeenCalled();
  });
  it("erased with the system's search unanswered: says only what is known, starting over is allowed, the start asks again", async () => {
    await start({ "utopia:erased": "1", "utopia:phonefind": '{"on":[],"held":"?"}' });
    expect(await screen.findByText("Your data here is erased.")).toBeTruthy();
    expect(screen.getByText("Whether Utopia's search entries are gone isn't confirmed.")).toBeTruthy();
    expect(screen.queryByText("Erased")).toBeNull();
    expect(did.search).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    await settle();
    expect(localStorage.getItem("utopia:phonefind")).toBe('{"on":[],"held":"?"}'); // kept: the next start asks again
  });
  it("erased: says so, puts no starter apps back, and stays until the person starts anew", async () => {
    const { library } = await start({ "utopia:erased": "1" });
    expect(await screen.findByText("Erased")).toBeTruthy();
    expect(screen.queryByTestId("screens")).toBeNull();
    expect(library.all()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    await settle();
    expect(localStorage.getItem("utopia:erased")).toBeNull();
    expect(did.reload).toHaveBeenCalled();
  });
});

describe("one widget that can't be drawn", () => {
  const app = (text: unknown) => ({ name: "Water", description: "water", utopia: { v: 1, id: "water", widgets: [{ id: "w", title: "Glasses", sizes: ["m"], components: [{ id: "root", component: "Text", text }] }] }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, components: [{ id: "root", component: "Column", children: [] }], dataModel: { glasses: "five" } } }] });
  const draw = async (shut: boolean) => {
    vi.resetModules();
    const { library } = await import("@utopia/device/device"), { setShutCheck } = await import("@utopia/runtime/shut"), { WidgetView } = await import("@utopia/core/embed"), { baseCatalog } = await import("@utopia/core/baseCatalog");
    await import("../src/shell/catalogs");
    library.install(parseV1(app({ "@path": "/glasses" })));
    setShutCheck(() => shut, () => shut);
    render(<WidgetView app="water" widget="w" host="sys-home" catalogs={[baseCatalog()]} />);
    await settle();
  };
  it("draws the app's own number", async () => {
    await draw(false);
    expect(screen.getByText("five")).toBeTruthy();
  });
  it("a locked app's widget says so on its own card, with no hold anywhere", async () => {
    await draw(true);
    expect(screen.getByText("This app is locked.")).toBeTruthy();
    expect(screen.queryByText("five")).toBeNull();
  });
});
