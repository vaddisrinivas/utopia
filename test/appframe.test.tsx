// @vitest-environment jsdom
// The app frame (apps/system/appframe.utopia.json): the ⋯ menu's Park, QR, Icon and Remove, the exit-code sheet of an app Utopia is locked to,
// the notes under the bar (picked up where you left off) and the screens for an app that can't open.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { setHardware } from "@utopia/runtime/descriptor";
import { newShare } from "@utopia/runtime/session/shared";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => false), canDismiss: vi.fn(() => false), dismissAll: vi.fn() }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.doMock("expo-router", () => ({
  router: nav, usePathname: () => "/", useLocalSearchParams: () => ({ id: "habits" }), useIsFocused: () => true, useNavigation: () => ({ isFocused: () => true, addListener: () => () => {} }),
  useFocusEffect: (f: () => void) => useEffect(() => f(), [f]),
  Stack: { Screen: ({ options }: { options: Record<string, unknown> }) => <>{(options.headerRight as (() => ReactNode) | undefined)?.()}</> },
}));
vi.doMock("react-native-safe-area-context", async () => { const { View } = await import("react-native"); return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }; });
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => [JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))] }));
const { library } = await import("@utopia/device/device");
const { lockTo, showAll } = await import("@utopia/device/lock");
const { stopSolo } = await import("@utopia/device/solo");
const { resumeOf, saveResume } = await import("@utopia/device/resume");
const { iconOverride } = await import("@utopia/device/home");
const { SysApp } = await import("../src/shell/sys");
const { default: AppScreen } = await import("../src/app/app/[id]");
const { Toasts } = await import("@utopia/core/ui");

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
beforeEach(() => { disk.clear(); vi.clearAllMocks(); library.install(habits); library.grant("habits"); });
afterEach(() => (cleanup(), showAll(), stopSolo(), setHardware({})));

describe("the ⋯ menu", () => {
  it("sits in the middle of the bar: its box is as high as its button, and the dots are in the middle of that", async () => {
    render(<AppScreen />);
    await settle();
    const menu = screen.getByRole("button", { name: "App menu" });
    let box: HTMLElement | null = menu;
    expect(getComputedStyle(menu.firstElementChild!).justifyContent).toBe("center");
    while (box && getComputedStyle(box).height !== "44px") box = box.parentElement; // it only has a set height there: the closed sheet's gap is not part of it
    expect(box?.contains(menu)).toBe(true);
  });

  it("parks the open app with a note and leaves it: it comes back parked", async () => {
    render(<><AppScreen /><Toasts /></>);
    await settle();
    press("App menu");
    press("Park with a note");
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Back at six" } });
    press("Park");
    await settle();
    expect(nav.replace).toHaveBeenCalledWith("/");
    expect(screen.getByText("Parked Habits")).toBeTruthy();
    expect(resumeOf("habits")).toMatchObject({ parked: true, note: "Back at six" });
  });

  it("QR code shows the link; Icon sets an emoji and Reset takes it away", async () => {
    setHardware({ name: "Asha's own phone" }); // people see the name from Settings, You, or the kind of device: never this one
    vi.spyOn(library, "syncShared").mockResolvedValue(false); // the open shared app polls its relay: none here
    const asked = vi.spyOn(library, "share").mockImplementation(async (id) => { const c = newShare("nostr", id); library.setShare(id, c); return c; }); // Habits is too big for a camera
    vi.spyOn(library, "shareSent").mockImplementation((id) => !!library.shareOf(id));
    render(<AppScreen />);
    await settle();
    press("App menu");
    press("QR code with my data");
    await settle();
    expect(screen.getByText(/Nothing has been sent yet/)).toBeTruthy(); // said first, in words
    expect(asked).not.toHaveBeenCalled();
    press("Start live share");
    await settle();
    expect(asked).toHaveBeenCalledWith("habits", "", "Web");
    expect(screen.queryByText(/Nothing has been sent yet/)).toBeNull();
    cleanup();
    asked.mockClear();
    library.setShare("habits", null);
    render(<AppScreen />);
    await settle();
    press("App menu");
    press("QR code");
    await settle();
    expect(asked).not.toHaveBeenCalled(); // no data was asked for, so none goes
    expect(screen.queryByRole("button", { name: "Share file" })).toBeNull(); // the QR view replaced the rows (the code itself is stubbed in tests)
    cleanup();
    render(<AppScreen />);
    await settle();
    press("App menu");
    press("Icon");
    fireEvent.change(screen.getByLabelText("Emoji"), { target: { value: "🎧" } });
    press("Use emoji");
    await settle();
    expect(iconOverride("habits")).toMatchObject({ emoji: "🎧" });
    press("Reset");
    await settle();
    expect(iconOverride("habits")).toBeUndefined();
  });

  it("Remove asks first, then removes and goes home", async () => {
    render(<AppScreen />);
    await settle();
    press("App menu");
    press("Remove");
    expect(library.get("habits")).not.toBeNull();
    press("Remove");
    await settle();
    expect(library.get("habits")).toBeNull();
    expect(nav.replace).toHaveBeenCalledWith("/");
  });
});

describe("the app Utopia is locked to", () => {
  it("opens Settings only with the exit code", async () => {
    lockTo("habits", "2468");
    render(<><AppScreen /><Toasts /></>);
    await settle();
    expect(screen.queryByRole("button", { name: "App menu" })).toBeNull();
    press("Unlock");
    fireEvent.change(screen.getByLabelText("Exit code"), { target: { value: "1111" } });
    press("Open Settings");
    await settle();
    expect(screen.getByText("That code doesn't match.")).toBeTruthy();
    expect(nav.push).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Exit code"), { target: { value: "2468" } });
    press("Open Settings");
    await settle();
    expect(nav.push).toHaveBeenCalledWith("/settings");
    press("Unlock"); // back in the app, whoever holds the phone now: the code typed before is gone
    expect((screen.getByLabelText("Exit code") as HTMLInputElement).value).toBe("");
  });
});

it("the typed exit code is gone after every way that closes the menu", async () => {
  const { AppRuntime } = await import("@utopia/runtime/runtime"), file = JSON.parse(readFileSync("apps/system/appframe.utopia.json", "utf8")) as { utopia: { actions: object } }, app = parsePackage(structuredClone(file), true);
  const closing = Object.entries(file.utopia.actions).filter(([, ops]) => JSON.stringify(ops).includes('"path":"/menu/closed","value":true')).map(([name]) => name);
  expect(closing).toEqual(expect.arrayContaining(["close", "nav", "share", "exitPin"]));
  for (const name of closing) {
    const rt = new AppRuntime(app, undefined, { sys: () => ({}), native: async () => "", toast: () => undefined } as never), pin = () => (rt.data as { menu: { pin: string } }).menu.pin;
    rt.write("/menu/pin", "2468"); expect(pin()).toBe("2468");
    await rt.onAction({ action: { name, context: {} } } as never);
    expect([name, pin()]).toEqual([name, ""]);
  }
});

describe("the notes and the screens for an app that can't open", () => {
  it("picked up where you left off, with Start over", async () => {
    saveResume("habits", ["home", "log"], "Mid-entry");
    render(<SysApp id="appframe" params={{ id: "habits", part: "bar", picked: "1", note: "Mid-entry" }} />);
    await settle();
    expect(screen.getByText("Picked up where you left off: Mid-entry")).toBeTruthy();
    press("Start over");
    await settle();
    expect(resumeOf("habits")).toBeNull();
  });

  it("a damaged file says so and offers Discover; a failed open offers History", async () => {
    render(<SysApp id="appframe" params={{ id: "habits", part: "gate", gate: "gone" }} />);
    await settle();
    expect(screen.getByText("This app's file is missing or damaged")).toBeTruthy();
    press("Discover");
    expect(nav.push).toHaveBeenCalledWith("/discover");
    cleanup();
    render(<SysApp id="appframe" params={{ id: "habits", part: "gate", gate: "failed" }} />);
    await settle();
    press("History");
    expect(nav.push).toHaveBeenCalledWith("/history?id=habits");
  });

  it("a damaged file reads as no app at all, and its page still says so and offers to send the problem", async () => {
    const get = vi.spyOn(library, "get").mockReturnValue(null);
    render(<SysApp id="appframe" params={{ id: "habits", part: "gate", gate: "gone" }} />);
    await settle();
    get.mockRestore();
    expect(screen.getByText("This app's file is missing or damaged")).toBeTruthy();
    press("Send this problem");
    expect(nav.push).toHaveBeenCalledWith("/settings/report?from=app");
  });

  it("an id that isn't on this device is a not-found screen with a way home, not a blank page", async () => {
    render(<SysApp id="appframe" params={{ id: "no-such-app", part: "gate", gate: "missing" }} />);
    await settle();
    expect(screen.getByText("App not found.")).toBeTruthy();
    press("Go to Home");
    expect(nav.push).toHaveBeenCalledWith("/");
  });

  it("a removed app's address offers Restore, which brings it back (SHELL2-3)", async () => {
    library.remove("habits");
    render(<SysApp id="appframe" params={{ id: "habits", part: "gate", gate: "removed" }} />);
    await settle();
    expect(screen.getByText("Recently removed")).toBeTruthy();
    press("Restore");
    await vi.waitFor(() => expect([library.get("habits")?.utopia.id, library.trash().length]).toEqual(["habits", 0]));
  });
});
