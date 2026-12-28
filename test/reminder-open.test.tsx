// @vitest-environment jsdom
// An app opened by a tapped reminder (/app/<id>?entry=…): it shows that entry, also when it is open already, and only after its lock.
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialData, parsePackage } from "@utopia/runtime/package";

const push = vi.fn();
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({ setNotificationHandler: () => undefined, addNotificationResponseReceivedListener: () => ({ remove: () => undefined }), setNotificationChannelAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock("react-native", async (orig) => ({ TVFocusGuideView: undefined, ...(await orig<object>()) }));
vi.doMock("@utopia/native/storage", () => ({})); // jsdom has a store of its own
Object.defineProperty(navigator, "credentials", { value: { create: async () => ({ rawId: new Uint8Array([7]).buffer }), get: async () => ({}) }, configurable: true });
(globalThis as Record<string, unknown>).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };
await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { relock, unlock } = await import("@utopia/sync/applock");
const { setPasskeyOn } = await import("@utopia/sync/webPasskey");
const { useApp } = await import("../src/shell/useApp");

const app = parsePackage(JSON.parse(readFileSync("apps/my-day.utopia.json", "utf8"))), bank = { id: "a1b2c3d4e5f60718", title: "Call the bank", done: false }, plants = { ...bank, id: "b1b2c3d4e5f60718", title: "Water the plants" };
library.syncSoon = (() => undefined) as never;
beforeEach(() => { localStorage.clear(); library.install(app); library.grant("my-day"); library.save("my-day", { ...initialData(app), tasks: [bank, plants] } as never); });
afterEach(cleanup);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 250))));
async function screen(entry?: string) {
  const h = renderHook(({ entry }: { entry?: string }) => useApp("my-day", undefined, undefined, entry), { initialProps: { entry } }); await settle();
  return { h, at: () => { const rt = h.result.current.runtime; return rt && [rt.stack.at(-1), (rt.data.draft as { title?: string } | undefined)?.title]; }, go: async (entry: string) => { h.rerender({ entry }); await settle(); } };
}
it("started by the tap, then tapped again while it is open, and once more for the same entry after Back", async () => {
  const s = await screen(`1:task-${bank.id}`); expect(s.at()).toEqual(["task", "Call the bank"]);
  await s.go(`2:task-${plants.id}`); expect(s.at()).toEqual(["task", "Water the plants"]);
  await act(async () => void (await s.h.result.current.runtime!.run([{ back: true }] as never, {}))); await settle(); expect(s.at()![0]).not.toBe("task");
  await s.go(`3:task-${plants.id}`); expect(s.at()).toEqual(["task", "Water the plants"]);
  expect(library.data("my-day")!.tasks).toMatchObject([bank, plants]); // looking changes no entry
});
it("an entry deleted meanwhile: the app opens on its first screen, without a word", async () => {
  const s = await screen("1:task-0000000000000000"), plain = (cleanup(), await screen()); expect(s.at()![0]).toBe(plain.at()![0]); expect(s.h.result.current.gate).toBe("");
});
it("a locked app: nothing of it runs before its check, then the entry is there", async () => {
  setPasskeyOn(true); library.setSync({ relay: "https://relay.example.test", code: library.vaultCode() }); await library.setLock("my-day", true); relock("my-day");
  const s = await screen(`1:task-${bank.id}`); expect(s.h.result.current.runtime).toBeNull();
  await act(async () => void (await unlock("my-day"))); await settle(); expect(s.at()).toEqual(["task", "Call the bank"]);
});
