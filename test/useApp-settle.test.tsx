// @vitest-environment jsdom
// Render-count pattern for the app route's bridge: a sync that changed nothing must not rebuild the app (gen) or redraw the frame (tick).
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";


for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { tell } = await import("@utopia/util/changes");
const { useApp } = await import("../src/shell/useApp");
const { loadStarters } = await import("@utopia/runtime/startersLoad");
const { loadTypes } = await import("@utopia/runtime/typefns");
afterEach(cleanup);

describe("app route bridge", () => {
  it.each(["notes", "money"])("%s: a sync that changed nothing leaves the app and its frame alone", async (id) => {
    library.install(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));
    library.grant(id);
    expect(changed.length).toBeGreaterThan(0);
    let renders = 0;
    const { result } = renderHook(() => (renders++, useApp(id)));
    const rest = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
    await act(async () => void (await Promise.all([loadStarters().catch(() => undefined), loadTypes(library.get(id)!)]))); // what the route loads has arrived, however busy the computer
    for (let quiet = 0, seen = renders; quiet < 3; seen = renders) { await rest(100); quiet = seen === renders ? quiet + 1 : 0; } // and nothing has redrawn for a while
    expect(result.current.runtime).toBeTruthy();
    const { gen, tick } = result.current, was = renders;
    for (let i = 0; i < 3; i++) await act(async () => { changed.forEach((f) => f()); await new Promise((r) => setTimeout(r, 120)); });
    expect({ gen: result.current.gen - gen, tick: result.current.tick - tick, renders: renders - was }).toEqual({ gen: 0, tick: 0, renders: 0 });
  });
  it("an app with its own page colours paints its whole screen; one without leaves the screen as it is", async () => {
    const look = { light: { bg: "#f5ecd7", text: "#1b1b1b" } }, app = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"));
    const header = async (l?: object) => {
      library.install(parsePackage({ ...app, utopia: { ...app.utopia, look: l } }));
      library.grant("notes");
      const { result } = renderHook(() => useApp("notes"));
      await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
      expect(result.current.runtime).toBeTruthy();
      cleanup();
      return result.current.header as { contentStyle?: object };
    };
    expect((await header(look)).contentStyle).toEqual({ backgroundColor: "#f5ecd7" });
    expect((await header()).contentStyle).toBeUndefined();
  });
  // The jump to the address's screen waits for the app's libraries; a rebuild before it (a grant, a save elsewhere) must not take "still on the first screen" for where the person was.
  it("an address with a screen opens that screen, also when the app is rebuilt before it got there", async () => {
    library.install(parsePackage(JSON.parse(readFileSync("apps/food.utopia.json", "utf8"))));
    library.grant("food");
    const { result } = renderHook(() => useApp("food", undefined, "recipes"));
    let v = 0; // only another version starts an open app again, once nobody wrote in it for a minute
    const again = () => { const now = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => now + 120_000); act(() => { library.install({ ...library.get("food")!, description: `v${++v}` }); tell(); }); vi.mocked(Date.now).mockRestore(); };
    const first = result.current.runtime!;
    expect(first.current).toBe("home"); // not there yet
    again();
    expect(result.current.runtime).not.toBe(first);
    await act(async () => void (await new Promise((r) => setTimeout(r, 1500))));
    expect(result.current.runtime!.stack).toEqual(["home", "recipes"]);
    await act(async () => void (await result.current.runtime!.run([{ go: "plan" }], {}))); // once there, a rebuild keeps where the person went
    const there = result.current.runtime;
    again();
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
    expect(result.current.runtime).not.toBe(there);
    expect(result.current.runtime!.stack).toEqual(["home", "recipes", "plan"]);
  });
});
