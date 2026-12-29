// @vitest-environment jsdom
// First-run intro: Start fresh or I have another device; shown once per device, never on a link into an app or in one-app mode, and reachable again from Settings.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
let camera = { granted: false, canAskAgain: true };
vi.doMock("expo-camera", () => ({ Camera: { getCameraPermissionsAsync: async () => camera } }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-crypto", () => ({}));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn() } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { Intro, introWays, showIntro } = await import("../src/shell/Intro");
const { SysApp } = await import("../src/shell/sys");
const { library } = await import("@utopia/device/device");
const { lockTo, lockedApp, showAll } = await import("@utopia/device/lock");

/** A launch on a path, once the router is ready. */
const launch = async (path: string) => { render(<Intro path={path} ready locked={!!lockedApp()} />); await act(() => new Promise((r) => setTimeout(r, 20))); };
beforeEach(() => disk.clear());
afterEach(() => (cleanup(), showAll()));

describe("first-run intro", () => {
  it("offers Start fresh and I have another device on the first launch, and records it", async () => {
    await launch("/");
    expect(screen.getByText("Welcome to Utopia")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Start fresh" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "I have another device" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Start fresh" }));
    expect(disk.get("utopia:intro")).toBe("1"); // closing on screen is checked in a real browser (jsdom runs no fade-out)
  });

  it("pairs with another device: scan its code, or type it in the pair flow; Back returns", async () => {
    await launch("/");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I have another device" })));
    expect(screen.getByText("Bring your apps over")).toBeTruthy();
    expect(screen.getByRole("button", { name: "I have my sync code" })).toBeTruthy(); // typed in Storage's "All your devices" panel, tested with Settings
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Back" })));
    expect(screen.getByRole("button", { name: "Start fresh" })).toBeTruthy();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I have another device" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Scan the code" })));
    expect(push).toHaveBeenCalledWith("/scan");
  });

  it("lost every device: restore from your Google account, a backup, or the sync code", async () => {
    await launch("/");
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I lost my devices" })));
    expect(screen.getByText("Get everything back")).toBeTruthy();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "From my Google account" })));
    expect(push).toHaveBeenCalledWith("/settings/storage");
    showIntro();
    await act(() => new Promise((r) => setTimeout(r, 0)));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I lost my devices" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "From a backup file or folder" })));
    expect(push).toHaveBeenCalledWith("/settings/backup");
    showIntro();
    await act(() => new Promise((r) => setTimeout(r, 0)));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I lost my devices" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I have my sync code" })));
    expect(push).toHaveBeenLastCalledWith("/settings/storage?join=1"); // straight to the box for the code: the pair step asks for the other device, and there is none
  });

  it("Allow camera asks, and once it was refused for good opens the device's settings instead of doing nothing", async () => {
    const { camera: bridge } = await import("../src/shell/sys/scan"), { Linking } = await import("react-native"), ask = vi.fn(), settings = vi.fn(async () => undefined);
    Object.assign(Linking, { openSettings: settings });
    Object.assign(bridge, { granted: false, ask });
    render(<SysApp id="scan" />);
    const allow = async () => { await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Allow camera" }))); };
    await allow();
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    camera = { granted: false, canAskAgain: false };
    await allow();
    await vi.waitFor(() => expect(settings).toHaveBeenCalledOnce());
    expect(ask).toHaveBeenCalledOnce();
  });

  it("shows other ways in that register themselves (Sign in with Google)", async () => {
    const onPress = vi.fn();
    introWays.push({ label: "Sign in with Google", onPress });
    await launch("/");
    fireEvent.click(screen.getByRole("button", { name: "Sign in with Google" }));
    expect(onPress).toHaveBeenCalledOnce();
    introWays.length = 0;
  });

  it("stays due until a button answers it: a redraw (a new language) or a reload shows it again", async () => {
    await launch("/");
    cleanup(); // the screens start over, as they do for a new language or a reload
    await launch("/");
    expect(screen.getByText("Welcome to Utopia")).toBeTruthy();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I have another device" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I have my sync code" })));
    expect(push).toHaveBeenLastCalledWith("/settings/storage?join=1"); // going there is not having joined
    cleanup();
    await launch("/");
    fireEvent.click(screen.getByRole("button", { name: "Start fresh" }));
    cleanup();
    await launch("/");
    expect(screen.queryByText("Welcome to Utopia")).toBeNull();
  });

  it("is not shown on a device that already syncs", async () => {
    library.setSync({ relay: "nostr", code: "one two three four five six" });
    await launch("/");
    expect(screen.queryByText("Welcome to Utopia")).toBeNull();
    library.setSync(null);
  });

  it("the sync-code way opens one empty box for the code", async () => {
    render(<SysApp id="storage" params={{ join: "1" }} />);
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect((screen.getByRole("textbox", { name: "Sync code" }) as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("This device only")).toBeNull();
  });

  it("an empty WebDAV address can't be used: it would only say Not connected over the storage that is", async () => {
    render(<SysApp id="storage" />);
    await act(() => new Promise((r) => setTimeout(r, 20)));
    await act(async () => void fireEvent.click(screen.getByText("A folder")));
    await act(async () => void fireEvent.click(screen.getByText("More")));
    const use = () => screen.getByText("Use WebDAV").closest('[role="button"]')!;
    expect(use().getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(screen.getByRole("textbox", { name: "WebDAV address" }), { target: { value: "https://host.test/Utopia/" } });
    expect(use().getAttribute("aria-disabled")).not.toBe("true");
  });

  it("is not shown on a link straight into an app (or any page but home), and doesn't use up the one showing", async () => {
    for (const path of ["/app/habits", "/settings", "/discover"]) {
      await launch(path);
      expect(screen.queryByText("Welcome to Utopia")).toBeNull();
      cleanup();
    }
    await launch("/");
    expect(screen.getByText("Welcome to Utopia")).toBeTruthy();
  });

  it("is not shown in one-app mode", async () => {
    lockTo("habits");
    await launch("/");
    expect(screen.queryByText("Welcome to Utopia")).toBeNull();
    showAll();
    cleanup();
    await launch("/");
    expect(screen.getByText("Welcome to Utopia")).toBeTruthy(); // the lock never used it up
  });

  it("opens again from Settings", async () => {
    disk.set("utopia:intro", "1");
    render(<><Intro path="/" ready={false} locked={false} /><SysApp id="help" /></>);
    expect(screen.queryByText("Welcome to Utopia")).toBeNull();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Show the intro" })));
    expect(screen.getByText("Welcome to Utopia")).toBeTruthy();
  });
});
