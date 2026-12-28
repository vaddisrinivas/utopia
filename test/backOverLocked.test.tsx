// @vitest-environment jsdom
// B-L2: Utopia held to one app (lock.ts). Android's Back stays inside while that app is in front, and works again on a screen that covers it (Settings).
import { act, renderHook } from "@testing-library/react";
import { useEffect, useSyncExternalStore } from "react";
import { View } from "react-native";
import { expect, it, vi } from "vitest";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";

const front = vi.hoisted(() => ({ on: true, heard: new Set<() => void>() }));
const backs = vi.hoisted(() => [] as (() => boolean)[]);
vi.mock("react-native", async (orig) => ({ TVFocusGuideView: undefined, ...(await orig<object>()), Platform: { OS: "android", select: (o: Record<string, unknown>) => o.android ?? o.default }, BackHandler: { addEventListener: (_: string, f: () => boolean) => (backs.push(f), { remove: () => void backs.splice(backs.indexOf(f), 1) }) } }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({ setNotificationHandler: () => undefined, addNotificationResponseReceivedListener: () => ({ remove: () => undefined }), setNotificationChannelAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
const focused = () => useSyncExternalStore((f) => (front.heard.add(f), () => void front.heard.delete(f)), () => front.on);
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => { const on = focused(); useEffect(() => (on ? f() : undefined), [f, on]); }, useNavigation: () => ({ isFocused: () => front.on, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { lockTo } = await import("@utopia/device/lock");
const { useApp } = await import("../src/shell/useApp");
const pkg = parseV1({ name: "T", description: "t", utopia: { v: 1, id: "kiosk" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { n: 0 }, components: [{ id: "root", component: "Text", text: "one" }] } }] });
/** What the phone does with the button: the newest listener first; true means someone kept it. */
const press = () => [...backs].reverse().some((f) => f());
const cover = (on: boolean) => act(async () => { front.on = !on; front.heard.forEach((f) => f()); await new Promise((r) => setTimeout(r, 50)); });

it("Back over the one app shown is kept in front of it, and free on a screen that covers it", async () => {
  library.install(pkg);
  lockTo("kiosk");
  renderHook(() => useApp("kiosk"));
  await cover(false);
  expect(press()).toBe(true); // on its first screen: no way out
  await cover(true);
  expect(press()).toBe(false); // Settings is in front: its own Back works
  await cover(false);
  expect(press()).toBe(true);
});

it("leaving the app's screen, by any Back, puts the phone's keyboard away", async () => {
  const { Keyboard } = await import("react-native"), away = vi.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
  library.install(pkg);
  const h = renderHook(() => useApp("kiosk"));
  await cover(false);
  expect(away).not.toHaveBeenCalled();
  await cover(true); // Home, or a screen over it
  expect(away).toHaveBeenCalledTimes(1);
  await cover(false); h.unmount(); // the top arrow takes the screen away at once
  expect(away).toHaveBeenCalledTimes(2);
});
