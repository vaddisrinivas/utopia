// @vitest-environment jsdom
// A lock turned on in another tab (web): the tab left open shows the lock screen, never the app's examples, and writes nothing over the sealed data.
import { act, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useIsFocused: () => true, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({ id: "habits" }), Stack: { Screen: () => null } }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("@utopia/runtime/startersLoad", async (orig) => ({ ...(await orig<object>()), loadStarters: async () => [habits], startersNow: () => [habits] }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => [habits] }));
vi.doMock("../src/shell/held", () => ({ heldView: () => ({}), startAnew: () => undefined, eraseAgain: () => undefined })); // the gate for a held device: not this test
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
Object.defineProperty(navigator, "credentials", { value: { create: async () => ({ rawId: new Uint8Array([7]).buffer }), get: async () => ({}) }, configurable: true });
(globalThis as Record<string, unknown>).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { relock } = await import("@utopia/sync/applock");
const { setPasskeyOn } = await import("@utopia/sync/webPasskey");
const { default: AppScreen } = await import("../src/app/app/[id]");
library.syncSoon = (() => undefined) as never;
const wait = (ms = 800) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const text = () => document.body.textContent!;

it("shows the lock screen once another tab locks the app", { timeout: 60_000 }, async () => {
  disk.set("utopia:sync", JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" }));
  library.install(habits);
  library.grant("habits");
  library.save("habits", { habits: [{ id: "a", name: "Water the ferns" }] } as never);
  setPasskeyOn(true);
  // The other tab: what it stores on locking, without this tab being told or holding the key.
  const before = new Map(disk);
  await library.setLock("habits", true);
  const other = new Map(disk);
  disk.clear();
  before.forEach((v, k) => disk.set(k, v));
  relock();
  render(<AppScreen />);
  await wait();
  expect(text()).toContain("Water the ferns");

  other.forEach((v, k) => disk.set(k, v));
  const sealed = disk.get("utopia:data:habits")!;
  await act(async () => changed.forEach((f) => f()));
  await wait();

  expect(text()).toContain("This app is locked.");
  for (const name of ["Drink water", "Read 20 pages"]) expect(text()).not.toContain(name);
  expect(text()).not.toContain("Water the ferns");
  expect(() => library.save("habits", { habits: [{ id: "s", name: "Drink water" }] } as never)).toThrow(/locked/); // nor may anything else in this tab
  expect(disk.get("utopia:data:habits")).toBe(sealed);
});
