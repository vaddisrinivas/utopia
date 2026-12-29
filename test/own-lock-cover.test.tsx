// @vitest-environment jsdom
// What lies over a locked app: a blank while Utopia isn't in front, the lock screen on coming back, and the app with what was typed underneath once the check passed. A browser that can't check is never locked out by its own switch.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const h = vi.hoisted(() => ({ id: "", front: true, heard: new Set<(s: string) => void>() }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
const navigation = { isFocused: () => true, addListener: () => () => {} };
vi.doMock("expo-router", () => ({
  router: { push: vi.fn(), replace: vi.fn(), canGoBack: () => false, canDismiss: () => false }, usePathname: () => "/", useLocalSearchParams: () => ({ id: h.id }), useNavigation: () => navigation, useIsFocused: () => h.front,
  useFocusEffect: (f: () => void) => useEffect(() => f(), [f]), Stack: { Screen: () => null },
}));
vi.doMock("react-native-safe-area-context", async () => { const { View } = await import("react-native"); return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }; });
vi.doMock("react-native", async (orig) => ({ ...(await orig<object>()), TVFocusGuideView: undefined, AppState: { currentState: "active", addEventListener: (_: string, f: (s: string) => void) => (h.heard.add(f), { remove: () => void h.heard.delete(f) }) } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
Object.defineProperty(navigator, "credentials", { value: { create: async () => ({ rawId: new Uint8Array([7]).buffer }), get: async () => ({}) }, configurable: true });
(globalThis as Record<string, unknown>).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };
const { library } = await import("@utopia/device/device");
const { setOptionAsked } = await import("@utopia/device/ownLock");
const { coverAtStart, useCover } = await import("@utopia/native/useCover");
const { driver } = await import("@utopia/native/deviceModule");
const { optionsOf } = await import("@utopia/runtime/package");
const { isLocked, isShut, setOwnOpen } = await import("@utopia/runtime/shut");
const { setPasskeyOn } = await import("@utopia/sync/webPasskey");
const { default: AppScreen } = await import("../src/app/app/[id]");
library.syncSoon = (() => undefined) as never;

const app = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const settle = () => act(() => new Promise((r) => setTimeout(r, 40)));
const state = (s: string) => act(async () => h.heard.forEach((f) => f(s)));
const press = async (name: string | RegExp) => { await act(async () => void fireEvent.click(screen.getByRole("button", { name }))); await settle(); };
const seen = (text: string | RegExp) => screen.queryAllByText(text).some((e) => { for (let n: HTMLElement | null = e; n; n = n.parentElement) if (getComputedStyle(n).display === "none") return false; return true; });
const open = async (id: string, data: object) => { h.id = id; library.install(app(id)); library.grant(id); library.save(id, data as never); render(<AppScreen />); await settle(); };
beforeEach(() => { disk.clear(); setPasskeyOn(true); for (const id of ["cycle-period-tracker", "daily-journal"]) setOwnOpen(id, false); });
afterEach(cleanup);

it("a locked app waits behind the lock screen, and what was typed is there again after a trip to the background", async () => {
  await open("cycle-period-tracker", { settings: { lock: true }, periods: [], entries: [] });
  expect(seen("This app is locked.")).toBe(true); expect(seen("+ Period")).toBe(false);
  await press("Unlock"); expect(seen("This app is locked.")).toBe(false);
  await press("+ Period");
  const field = () => screen.getByLabelText<HTMLInputElement>("Note");
  await act(async () => void fireEvent.change(field(), { target: { value: "half a thought" } }));
  await state("background"); expect(isShut("cycle-period-tracker")).toBe(true); expect(seen("This app is locked.")).toBe(false); // only a blank for the app switcher's picture
  await state("active"); await settle(); expect(seen("This app is locked.")).toBe(true);
  await press("Unlock"); expect(seen("This app is locked.")).toBe(false); expect(field().value).toBe("half a thought");
});

it("an unlocked entry left on screen is covered after the background, its neighbours are not", async () => {
  const rows = [{ id: "a", headline: "Secret day", body: "Secret words", mood: 5, tags: [], date: "2026-12-20", locked: true }, { id: "b", headline: "Open day", body: "Open words", mood: 5, tags: [], date: "2026-12-21", locked: false }];
  await open("daily-journal", { entries: rows });
  const buttons = () => screen.getAllByRole("button", { name: /Secret day|Open day/ });
  await act(async () => void fireEvent.click(buttons()[0])); await settle(); expect(seen(/Open words/)).toBe(true);
  await state("background"); await state("active"); expect(seen("This app is locked.")).toBe(false); expect(seen(/Open words/)).toBe(true);
  cleanup(); disk.delete("utopia:resume:daily-journal");
  render(<AppScreen />); await settle();
  await act(async () => void fireEvent.click(buttons()[1])); await settle(); expect(seen(/Secret words/)).toBe(true);
  await state("background"); await state("active"); await settle(); expect([seen("This app is locked."), seen(/Secret words/)]).toEqual([true, false]);
  await press("Unlock"); expect([seen("This app is locked."), seen(/Secret words/)]).toEqual([false, true]);
});

it("asks by itself when the person comes to it, waits for a tap when it was shut under their hands", async () => {
  const id = "cycle-period-tracker"; library.install(app(id)); library.save(id, { settings: { lock: true } } as never);
  const c = renderHook(() => useCover(id, null)), now = () => c.result.current;
  expect(now()).toBe("auto");
  await act(async () => setOwnOpen(id, true)); expect(now()).toBe("");
  await act(async () => setOwnOpen(id, false)); expect(now()).toBe("tap");
  await act(async () => setOwnOpen(id, true)); await state("background"); expect(now()).toBe("blank");
  await state("active"); expect(now()).toBe("auto");
  await state("inactive"); expect(now()).toBe("auto"); // the Face ID sheet over it: not asked a second time
});

it("the phone is told to keep a locked app out of the app switcher while it is open, not as it is left", async () => {
  const told: boolean[] = [], was = driver.device; driver.device = () => ({ recents: (hide: boolean) => void told.push(hide) }) as never;
  try {
    await open("cycle-period-tracker", { settings: { lock: true }, periods: [], entries: [] }); expect(told.at(-1)).toBe(true);
    await press("Unlock"); expect(told.at(-1)).toBe(true); // open under the person's hands: its words are on screen
    cleanup(); expect(told.at(-1)).toBe(false);
    await open("cycle-period-tracker", { periods: [], entries: [] }); expect(told.at(-1)).toBe(false);
    cleanup(); disk.delete("utopia:resume:daily-journal");
    await open("daily-journal", { entries: [{ id: "a", headline: "Secret day", body: "Secret words", mood: 5, tags: [], date: "2026-12-20", locked: true }] }); expect(told.at(-1)).toBe(false);
    await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: /Secret day/ })[0])); await settle(); expect(told.at(-1)).toBe(true); // one locked entry on screen
  } finally { cleanup(); driver.device = was; }
  const kt = readFileSync("modules/utopia-device/android/src/main/java/expo/modules/utopiadevice/UtopiaDeviceModule.kt", "utf8");
  expect(kt).toMatch(/TIRAMISU\) activity\.setRecentsScreenshotEnabled\(!hidden\)\s+else if \(hidden\) activity\.window\.addFlags\(WindowManager\.LayoutParams\.FLAG_SECURE\)/);
});

it("two screens of one locked app: one that goes leaves the other's words out of the switcher, one that lies under another says nothing", async () => {
  const told: boolean[] = [], was = driver.device, id = "cycle-period-tracker"; driver.device = () => ({ recents: (hide: boolean) => void told.push(hide) }) as never;
  library.install(app(id)); library.save(id, { settings: { lock: true } } as never);
  try {
    const under = renderHook(() => useCover(id, null)), over = renderHook(() => useCover(id, null));
    under.unmount(); expect(told.at(-1)).toBe(true); // it went after the new one came
    h.front = false; over.rerender(); expect(told.at(-1)).toBe(false); // covered, and no blur was ever told
  } finally { h.front = true; cleanup(); driver.device = was; }
});

it("a browser without a check can't turn the lock on; an app locked elsewhere says where it opens", async () => {
  const id = "cycle-period-tracker", p = app(id); library.install(p); library.save(id, { periods: [] } as never); setPasskeyOn(false);
  const f = optionsOf(app("course-progress")).find((x) => x.path === "/settings/lock")!;
  await expect(setOptionAsked(p, id, f, true)).rejects.toThrow(/set up/); expect(isLocked(id)).toBe(false);
  await open(id, { periods: [], entries: [] }); await press(/Lock/); expect(isLocked(id)).toBe(false);
  cleanup();
  await open(id, { settings: { lock: true }, periods: [], entries: [] });
  expect(seen("This app is locked. Open it on your phone or Mac.")).toBe(true); expect(screen.queryByRole("button", { name: "Unlock" })).toBeNull();
});

it("what the system draws over everything (a sheet, a full-screen 3D view) lies under the cover, and is there again after the check", async () => {
  const pkg = JSON.parse(readFileSync("apps/allergy-log.utopia.json", "utf8")), home = pkg.messages[0].createSurface.components;
  home.find((c: { id: string }) => c.id === "root").children.push("room");
  home.push({ id: "room", component: "Scene3D", width: 300, height: 200, vr: true, "@accessibility": { label: "Room" }, nodes: [{ id: "n", kind: "box", size: 1 }] });
  h.id = pkg.utopia.id; library.install(parsePackage(pkg)); library.grant(h.id); library.save(h.id, { settings: { lock: true }, entries: [] } as never); setOwnOpen(h.id, true);
  render(<AppScreen />); await settle();
  const top = () => [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]')].at(-1)?.textContent ?? "";
  for (const [opens, says] of [[/Avg Severity/, "How this was worked out"], ["Cardboard", "Exit"]] as const) {
    await press(opens); expect(top()).toContain(says);
    await state("inactive"); expect(top()).toBe(""); // the app switcher's picture
    await state("background"); await state("active"); await settle(); expect(top()).toContain("This app is locked."); expect(top()).not.toContain(says);
    await act(async () => void fireEvent.click(screen.getAllByText("Unlock").at(-1)!)); await settle(); expect(top()).toContain(says);
    if (opens !== "Cardboard") { await act(async () => void fireEvent.keyUp(document, { key: "Escape" })); await settle(); expect(top()).toBe(""); } // a full screen fades out: jsdom never says when
  }
});
it("at a start the phone is told that nothing is hidden: after a reload it may still hold the mark of a locked app. A locked app on screen by then stays hidden", async () => {
  const told: boolean[] = [], was = driver.device; driver.device = () => ({ recents: (hide: boolean) => void told.push(hide) }) as never;
  try {
    coverAtStart(); expect(told).toEqual([false]);
    await open("cycle-period-tracker", { settings: { lock: true }, periods: [], entries: [] });
    coverAtStart(); expect(told.at(-1)).toBe(true);
  } finally { driver.device = was; }
});
it("the start asks for it on Android", () => expect(readFileSync("src/shell/voice.ts", "utf8")).toMatch(/if \(isAndroid\(\)\) void import\("@utopia\/native\/useCover"\)\.then\(\(m\) => m\.coverAtStart\(\)\)/));
