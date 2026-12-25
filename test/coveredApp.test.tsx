// @vitest-environment jsdom
// Two links handled in one go open both apps at once: the first is covered before it was ever on top, so the router never sends it a blur event.
// Both then handed up their sections, each publish re-rendered the other, and React stopped it with "Maximum update depth exceeded".
import { act, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { createContext, useContext, useEffect } from "react";
import { expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const Route = createContext({ id: "", top: true });
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
const navigation = { isFocused: () => true, addListener: () => () => {} }; // no event ever comes
vi.doMock("expo-router", () => ({
  router: { push: vi.fn(), replace: vi.fn(), canGoBack: () => false, canDismiss: () => false }, usePathname: () => "/",
  useLocalSearchParams: () => ({ id: useContext(Route).id }), useNavigation: () => navigation, useIsFocused: () => useContext(Route).top,
  useFocusEffect: (f: () => void) => useEffect(() => f(), [f]), Stack: { Screen: () => null },
}));
vi.doMock("react-native-safe-area-context", async () => { const { View } = await import("react-native"); return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }; });
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, get: () => 390 }); // a phone: sections go to the bottom bar
Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, get: () => 844 });
const { library } = await import("@utopia/device/device");
const { default: AppScreen } = await import("../src/app/app/[id]");

it("an app opened and covered in one go leaves the sections to the app on top", async () => {
  for (const id of ["food", "money"]) { library.install(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")))); library.grant(id); }
  render(<>{["food", "money"].map((id) => <Route.Provider key={id} value={{ id, top: id === "money" }}><AppScreen /></Route.Provider>)}</>);
  await act(() => new Promise((r) => setTimeout(r, 50)));
  const tabs = new Set([...document.querySelectorAll("[role=tab]")].map((t) => t.getAttribute("aria-label")));
  expect(tabs).toContain("Budget");
  expect(tabs).not.toContain("Recipes");
});
