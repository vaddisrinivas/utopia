// @vitest-environment jsdom
// On a TV the arrows never reach the system header: the row with the app name and its menu is part of the page, after the app for focus, above it for the eye.
import { act, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { createContext, useContext, useEffect } from "react";
import { Platform } from "react-native";
import { expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const shown: boolean[] = [];
const Route = createContext({ id: "", top: true });
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
const navigation = { isFocused: () => true, addListener: () => () => {} }; // no event ever comes
vi.doMock("expo-router", () => ({
  router: { push: vi.fn(), replace: vi.fn(), canGoBack: () => false, canDismiss: () => false }, usePathname: () => "/",
  useLocalSearchParams: () => ({ id: useContext(Route).id }), useNavigation: () => navigation, useIsFocused: () => useContext(Route).top,
  useFocusEffect: (f: () => void) => useEffect(() => f(), [f]), Stack: { Screen: (p: { options?: { headerShown?: boolean } }) => { if (p.options) shown.push(p.options.headerShown !== false); return null; } },
}));
vi.doMock("react-native-safe-area-context", async () => { const { View } = await import("react-native"); return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }; });
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, get: () => 390 }); // a phone: sections go to the bottom bar
Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, get: () => 844 });
const { library } = await import("@utopia/device/device");
const { default: AppScreen } = await import("../src/app/app/[id]");

it.each([[true, false], [false, true]])("TV: %s, the system header: %s", async (tv, header) => {
  Object.defineProperty(Platform, "isTV", { configurable: true, get: () => tv });
  shown.length = 0;
  library.install(parsePackage(JSON.parse(readFileSync("apps/food.utopia.json", "utf8")))); library.grant("food");
  const { container, unmount } = render(<Route.Provider value={{ id: "food", top: true }}><AppScreen /></Route.Provider>);
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(shown.at(-1)).toBe(header);
  const menu = [...container.querySelectorAll("[aria-label]")].filter((b) => /^App menu|^More/.test(b.getAttribute("aria-label")!) && b.getAttribute("role") === "button");
  expect(menu).toHaveLength(tv ? 1 : 0); // in the page on a TV; elsewhere the header has it (mocked away here)
  unmount();
});
