// @vitest-environment jsdom
// Render-count pattern for the app route's bridge: a sync that changed nothing must not rebuild the app (gen) or redraw the frame (tick).
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";


for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { useApp } = await import("../src/shell/useApp");
afterEach(cleanup);

describe("app route bridge", () => {
  it.each(["notes", "money"])("%s: a sync that changed nothing leaves the app and its frame alone", async (id) => {
    library.install(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));
    library.grant(id);
    expect(changed.length).toBeGreaterThan(0);
    let renders = 0;
    const { result } = renderHook(() => (renders++, useApp(id)));
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
    expect(result.current.runtime).toBeTruthy();
    const { gen, tick } = result.current, was = renders;
    for (let i = 0; i < 3; i++) await act(async () => { changed.forEach((f) => f()); await new Promise((r) => setTimeout(r, 120)); });
    expect({ gen: result.current.gen - gen, tick: result.current.tick - tick, renders: renders - was }).toEqual({ gen: 0, tick: 0, renders: 0 });
  });
});
