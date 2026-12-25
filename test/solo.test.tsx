// @vitest-environment jsdom
// Shown as one app (packages/device/solo.ts): the switch, where home goes, the app's ⋯ menu (Open Utopia, Stop), the generated install manifest
// and the page wearing it, Settings, and that the kiosk lock (lock.ts) is a separate thing that keeps working as before.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => false), canDismiss: vi.fn(() => false), dismissAll: vi.fn() }));
const head = vi.hoisted(() => ({ options: {} as Record<string, unknown> })); // the app screen's Stack.Screen options
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.doMock("expo-router", () => ({
  router: nav, usePathname: () => "/", useLocalSearchParams: () => ({ id: "habits" }), useIsFocused: () => true, useNavigation: () => ({ isFocused: () => true, addListener: () => () => {} }),
  useFocusEffect: (f: () => void) => useEffect(() => f(), [f]),
  Stack: { Screen: ({ options }: { options: Record<string, unknown> }) => ((head.options = options), <>{(options.headerRight as (() => ReactNode) | undefined)?.()}</>) },
}));
vi.doMock("react-native-safe-area-context", async () => { const { View } = await import("react-native"); return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }; });
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { library } = await import("@utopia/device/device");
const solo = await import("@utopia/device/solo");
const { closeShell, onSolo, openShell, shellOpen, showAsOne, soloApp, soloLive, soloManifest, soloRoute, stopSolo, tint, wear } = solo;
const { hasCode, lockTo, lockedApp, pass, settingsOpen, showAll } = await import("@utopia/device/lock");
const { installKeys } = await import("../src/shell/keys");
const { introDue } = await import("../src/shell/Intro");
const { SysApp } = await import("../src/shell/sys");
const { default: AppScreen } = await import("../src/app/app/[id]");
const { default: Home } = await import("../src/app/index");
const { Toasts } = await import("@utopia/core/ui");

const load = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const habits = load("habits"), notes = load("notes");
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));
beforeEach(() => {
  disk.clear();
  vi.clearAllMocks();
  closeShell();
  [habits, notes].forEach((p) => (library.install(p), library.grant(p.utopia.id)));
});
afterEach(() => (cleanup(), showAll(), stopSolo()));

describe("show as one app: the switch", () => {
  it("keeps the app and a copy of its look on this device only, tells the shell, and stops", () => {
    const told = vi.fn(), off = onSolo(told);
    expect(soloApp()).toBeNull();
    showAsOne(habits);
    expect(soloApp()).toBe("habits");
    expect(JSON.parse(disk.get("utopia:solo")!)).toEqual({ app: "habits", name: habits.name, icon: habits.utopia.icon, color: habits.utopia.color });
    expect(told).toHaveBeenCalledTimes(1);
    showAsOne(habits); // nothing changed: no redraw
    expect(told).toHaveBeenCalledTimes(1);
    showAsOne({ ...habits, name: "Streaks" }); // renamed: the copy follows
    expect(solo.solo()?.name).toBe("Streaks");
    stopSolo();
    expect(soloApp()).toBeNull();
    expect(disk.has("utopia:solo")).toBe(false);
    off();
  });

  it("is off while the app isn't installed (removed; an Undo brings it back)", () => {
    showAsOne(habits);
    expect(soloLive(library.get)).toBe("habits");
    expect(soloLive(() => null)).toBeNull();
  });

  it("ignores a broken saved value", () => {
    disk.set("utopia:solo", "{nope");
    expect(soloApp()).toBeNull();
    disk.set("utopia:solo", JSON.stringify({ app: 7 }));
    expect(soloApp()).toBeNull();
  });
});

describe("show as one app: routing", () => {
  it("home goes to the app; Open Utopia lets home show until you're back in the app", () => {
    expect(soloRoute("/", null)).toBeNull(); // off: nothing moves
    expect(soloRoute("/", "habits")).toBe("/app/habits");
    openShell();
    expect(shellOpen()).toBe(true);
    expect(soloRoute("/", "habits")).toBeNull();
    closeShell(); // the layout does this when you're back at the app
    expect(soloRoute("/", "habits")).toBe("/app/habits");
  });

  it("links and every other screen work as usual", () => {
    for (const path of ["/open", "/app/notes", "/app/habits", "/settings", "/share", "/discover", "/inbox"]) expect(soloRoute(path, "habits")).toBeNull();
  });

  it("stopping closes the shell too", () => {
    showAsOne(habits);
    openShell();
    stopSolo();
    expect(shellOpen()).toBe(false);
  });

  it("the app's ⋯ menu has Open Utopia and Stop first, then the app's own items; its top bar wears the app's colour with no way home", async () => {
    showAsOne(habits);
    render(<><AppScreen /><Toasts /></>);
    await settle();
    expect(head.options.headerStyle).toEqual({ backgroundColor: tint(habits.utopia).bg });
    expect(head.options.headerTintColor).toBe(tint(habits.utopia).ink);
    expect((head.options.headerLeft as () => unknown)()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "App menu" }));
    const rows = [...document.querySelectorAll('[role="button"]')].map((b) => b.textContent);
    expect(rows.indexOf("Open Utopia")).toBeGreaterThan(-1);
    expect(rows.indexOf("Open Utopia")).toBeLessThan(rows.indexOf("Stop showing as one app"));
    expect(rows.indexOf("Stop showing as one app")).toBeLessThan(rows.indexOf("Park with a note"));
    fireEvent.click(screen.getByText("Open Utopia"));
    expect(shellOpen()).toBe(true);
    expect(nav.push).toHaveBeenCalledWith("/");
    expect(soloRoute("/", "habits")).toBeNull(); // so home shows
    fireEvent.click(screen.getByRole("button", { name: "App menu" }));
    fireEvent.click(screen.getByText("Stop showing as one app"));
    await settle();
    expect(soloApp()).toBeNull();
    expect(screen.getByText("Utopia shows all your apps again")).toBeTruthy();
    expect(head.options.headerStyle).toBeUndefined(); // the usual top bar again
  });

  it("home, opened from the menu, has a way back to the app", async () => {
    showAsOne(habits);
    openShell();
    render(<Home />);
    nav.canDismiss.mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: `Back to ${habits.name}` }));
    expect(nav.dismissAll).toHaveBeenCalled();
    cleanup();
    stopSolo();
    render(<Home />);
    expect(screen.queryByRole("button", { name: `Back to ${habits.name}` })).toBeNull();
  });

  it("keyboard shortcuts are off and the first-run intro doesn't show", () => {
    const stop = installKeys();
    showAsOne(habits);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, metaKey: true, bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(nav.push).not.toHaveBeenCalled();
    expect(nav.back).not.toHaveBeenCalled();
    expect(introDue("/", false)).toBe(false);
    stopSolo();
    expect(introDue("/", false)).toBe(true);
    stop();
  });
});

describe("show as one app: what the page wears", () => {
  const icons = [{ src: "data:image/png;base64,AA", sizes: "192x192", type: "image/png", purpose: "any" }];
  it("makes an install manifest with the app's name, colour, icons and page, under Utopia's own id", () => {
    const s = { app: "habits", name: "Habits", icon: "🔥", color: "#f59e0b" };
    expect(soloManifest(s, "https://example.test/", icons)).toMatchObject({
      name: "Habits", short_name: "Habits", id: "https://example.test/", scope: "https://example.test/", start_url: "https://example.test/app/habits",
      display: "standalone", theme_color: "#f59e0b", icons,
    });
    expect(soloManifest({ ...s, app: "a b" }, "https://example.test/u/", icons).start_url).toBe("https://example.test/u/app/a%20b");
  });

  it("picks ink that reads on the colour, and Utopia's accent when the app has none", () => {
    expect(tint({ color: "#ffffff" }).ink).toBe("#000000");
    expect(tint({ color: "#1e3a8a" }).ink).toBe("#ffffff");
    expect(tint({ color: "#fff" }).bg).toBe("#ffffff");
    expect(tint({}).bg).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("wears the title, icons, Home Screen name, bar colour and manifest, and puts Utopia's back", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, fillText() {}, beginPath() {}, roundRect() {}, fill() {} } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA");
    document.head.innerHTML = '<meta name="theme-color" content="#000000"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-180.png"><meta name="apple-mobile-web-app-title" content="Utopia"><link rel="icon" href="/favicon.ico">';
    document.title = "Utopia";
    const q = (s: string, a: string) => document.head.querySelector(s)?.getAttribute(a);
    showAsOne(habits);
    wear(solo.solo(), true);
    expect(document.title).toBe(habits.name);
    expect(q('meta[name="theme-color"]', "content")).toBe(tint(habits.utopia).bg);
    expect(q('meta[name="apple-mobile-web-app-title"]', "content")).toBe(habits.name);
    expect(q('link[rel="apple-touch-icon"]', "href")).toBe("data:image/png;base64,AA");
    expect(q('link[rel="icon"]', "href")).toBe("data:image/png;base64,AA");
    const href = q('link[rel="manifest"]', "href")!;
    expect(href.startsWith("data:application/manifest+json,")).toBe(true);
    const m = JSON.parse(decodeURIComponent(href.slice(href.indexOf(",") + 1)));
    expect(m).toMatchObject({ name: habits.name, start_url: `${location.origin}/app/habits`, theme_color: tint(habits.utopia).bg });
    expect(m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`)).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
    wear(solo.solo(), false); // another screen: the bar is Utopia's, the rest stays the app's
    expect(q('meta[name="theme-color"]', "content")).not.toBe(tint(habits.utopia).bg);
    expect(document.title).toBe(habits.name);
    wear(null);
    expect(document.title).toBe("Utopia");
    expect(q('link[rel="manifest"]', "href")).toBe("/manifest.webmanifest");
    expect(q('link[rel="apple-touch-icon"]', "href")).toBe("/icon-180.png");
    expect(q('link[rel="icon"]', "href")).toBe("/favicon.ico");
    expect(q('meta[name="apple-mobile-web-app-title"]', "content")).toBe("Utopia");
    vi.restoreAllMocks();
  });
});

describe("Settings › Show as one app (system app apps/system/solo.utopia.json)", () => {
  it("picks an app and opens it; Stop turns it off", async () => {
    render(<><SysApp id="solo" /><Toasts /></>);
    await settle();
    expect(screen.getByText(/Not a lock/)).toBeTruthy();
    expect(screen.getByText(/This device only/)).toBeTruthy();
    expect(screen.queryByText(/keeps its name and picture/)).toBeNull(); // under More until it's opened
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    await settle();
    expect(screen.getByText(/keeps its name and picture/)).toBeTruthy(); // where it can't change things (the web's wording; phones say the icon, name and splash stay Utopia's)
    fireEvent.change(screen.getByLabelText("Find an app to show Utopia as"), { target: { value: habits.name } });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: habits.name }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: `Show as ${habits.name}` }));
    await settle();
    expect(soloApp()).toBe("habits");
    expect(nav.replace).toHaveBeenCalledWith("/app/habits");
    cleanup();
    render(<><SysApp id="solo" /><Toasts /></>);
    await settle();
    expect(screen.getByText(`Showing as ${habits.name}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await settle();
    expect(soloApp()).toBeNull();
    expect(screen.getByText("Utopia shows all your apps again")).toBeTruthy();
    expect(screen.queryByText(/^Showing as/)).toBeNull();
  });

  it("marks apps of their own and adds one to the launcher, showing the steps", async () => {
    render(<SysApp id="solo" />);
    await settle();
    fireEvent.change(screen.getByLabelText("Find an app to add to your launcher"), { target: { value: notes.name } });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: `+ ${notes.name}` }));
    await settle();
    expect(solo.isChild("notes")).toBe(true);
    expect(screen.getByRole("button", { name: `✓ ${notes.name}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Add to this device: ${notes.name}` }));
    await settle();
    expect(screen.getByText(`Install ${notes.name} as its own app`)).toBeTruthy(); // the web, with no install prompt: the steps to do it
    expect(screen.getByText(/Add to Home Screen\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `✓ ${notes.name}` }));
    await settle();
    expect(solo.isChild("notes")).toBe(false);
  });
});

describe("kiosk mode (lock.ts) is a separate thing, untouched", () => {
  it("neither changes the other", async () => {
    lockTo("notes", "2468");
    showAsOne(habits);
    expect(lockedApp()).toBe("notes");
    expect(hasCode()).toBe(true);
    expect(settingsOpen()).toBe(false);
    stopSolo();
    expect(lockedApp()).toBe("notes");
    expect(await pass("2468")).toBe(true);
    showAsOne(habits);
    showAll();
    expect(soloApp()).toBe("habits");
    expect(disk.has("utopia:lock")).toBe(false);
  });

  it("the locked app keeps its gear and no menu, even when it's also the one shown", async () => {
    showAsOne(habits);
    lockTo("habits");
    render(<AppScreen />);
    await settle();
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "App menu" })).toBeNull();
    expect(head.options.headerStyle).toBeUndefined();
  });
});
