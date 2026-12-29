// @vitest-environment jsdom
// A map's pictures come from openstreetmap.org, whose server then sees the area shown: an app that doesn't list the address asks the person first (src/shellui/maps.tsx).
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement, useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CATALOG_ID } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parseV1 as parsePackage } from "./support/v1";

vi.doMock("expo-image", async (orig) => ({ ...(await orig<object>()), Image: (p: { source: { uri: string; headers?: object } }) => createElement("img", { src: p.source.uri, "data-headers": JSON.stringify(p.source.headers) }) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("@utopia/runtime/startersLoad", async (orig) => ({ ...(await orig<object>()), loadStarters: async () => [] as unknown[], startersNow: () => [] as unknown[] }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => [] as unknown[] }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("../src/shell/host");
const { AppView } = await import("@utopia/core/AppView");
const { InWidget } = await import("@utopia/core/look");
const { library } = await import("@utopia/device/device");
const { useApp } = await import("../src/shell/useApp");

const app = (id: string, hosts: string[] = [], part: object = { component: "Map", lat: 48.85, lng: 2.35 }) => parsePackage({
  name: id, description: "t", utopia: { v: 1, id, permissions: ["web"], hosts, actions: {} },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, components: [{ id: "root", component: "Column", children: ["m"] }, { id: "m", ...part }] } }],
});
const TEXT = "The map's pictures come from openstreetmap.org, which then sees the area shown.", PLAIN = "The map isn't available in this app. Tap it to see it in the browser.";
const tiles = () => document.querySelectorAll("img").length, ask = () => screen.queryByRole("button", { name: "Show the map" });
/** The app as its own page runs it. */
const open = async (id: string) => {
  const r = renderHook(() => useApp(id));
  await act(async () => void (await new Promise((f) => setTimeout(f, 150))));
  render(<AppView runtime={r.result.current.runtime!} />);
};
const agent = (ua: string) => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);

beforeEach(() => { disk.clear(); for (const p of [app("one"), app("two"), app("lists", ["tile.openstreetmap.org"])]) { library.install(p); library.grant(p.utopia.id); } });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("nothing is asked of the server before the yes; then the pictures come, with no header of ours, and Hide takes it back", async () => {
  await open("one");
  expect(tiles()).toBe(0);
  expect(screen.getByText(TEXT)).toBeTruthy();
  fireEvent.click(ask()!);
  expect(tiles()).toBe(9);
  expect(document.querySelector("img")!.dataset.headers).toBeUndefined();
  expect(screen.getByText("© OpenStreetMap")).toBeTruthy();
  expect(screen.queryByText(TEXT)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Hide the map" }));
  expect(tiles()).toBe(0);
  expect(ask()).toBeTruthy();
});
it("a tap on the empty map opens nothing, and the button stands beside the map, not inside it", async () => {
  const went = vi.spyOn(window, "open").mockReturnValue(null);
  await open("one");
  const map = screen.getByLabelText("Map at 48.85, 2.35");
  fireEvent.click(map);
  expect(went).not.toHaveBeenCalled();
  expect(map.contains(ask())).toBe(false);
});
it("the yes is for that app alone, and goes with it", async () => {
  await open("one");
  fireEvent.click(ask()!);
  cleanup();
  await open("two");
  expect([tiles(), !!ask()]).toEqual([0, true]);
  cleanup();
  library.remove("one");
  library.install(app("one"));
  library.grant("one");
  await open("one");
  expect([tiles(), !!ask()]).toEqual([0, true]);
});
it("an app that lists the address shows its map as before, without a question", async () => {
  await open("lists");
  expect(tiles()).toBe(9);
  expect(screen.queryByRole("button", { name: /the map/ })).toBeNull();
});
it("an administrator's block wins over a yes and over the app's own list", async () => {
  await open("one");
  fireEvent.click(ask()!);
  cleanup();
  localStorage.setItem("utopia:policy", JSON.stringify({ hosts: ["example.com"] }));
  for (const id of ["one", "lists"]) {
    await open(id);
    expect([tiles(), !!ask()]).toEqual([0, false]);
    expect(screen.getByText("Map unavailable")).toBeTruthy();
    cleanup();
  }
});
it("a shared app, a widget, a preview and a run that isn't the app's own page never ask and load nothing", async () => {
  await open("one");
  fireEvent.click(ask()!);
  cleanup();
  const still = () => { expect([tiles(), !!ask()]).toEqual([0, false]); cleanup(); };
  render(<AppView runtime={new AppRuntime(library.get("one")!, undefined, {})} />); still();
  render(<AppView runtime={new AppRuntime(app("shows", [], { component: "AppPreview", app: JSON.stringify(app("lists", ["tile.openstreetmap.org"])) }), undefined, {})} />);
  expect(screen.getByLabelText("Map at 48.85, 2.35")).toBeTruthy(); still();
  render(<InWidget.Provider value={{ w: 100, h: 100 }}><AppView runtime={new AppRuntime(library.get("lists")!, undefined, {})} /></InWidget.Provider>); still();
  vi.spyOn(library, "shareOf").mockReturnValue({ relay: "", code: "c", app: "one", role: "owner", me: "m", key: "00".repeat(32), owner: "o" } as never);
  await open("one"); still();
});
it("a desktop app that can't say who it is loads nothing and says so; one that names Utopia asks", async () => {
  vi.stubGlobal("utopiaDesktop", {});
  agent("Mozilla/5.0 AppleWebKit/605.1.15 (KHTML, like Gecko)");
  for (const id of ["one", "lists"]) { await open(id); expect([tiles(), !!ask()]).toEqual([0, false]); expect(screen.getByText(PLAIN)).toBeTruthy(); cleanup(); }
  agent("Mozilla/5.0 AppleWebKit/605.1.15 (KHTML, like Gecko) Utopia/1.0");
  await open("one");
  expect(ask()).toBeTruthy();
});
