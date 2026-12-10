// @vitest-environment jsdom
// First-run intro: Start fresh or I have another device; shown once per device, never on a link into an app or in one-app mode, and reachable again from Settings.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-local-authentication"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn() } }));
vi.doMock("../src/shell/settings/sync", () => ({ RelayPanel: () => <p>relay panel</p> })); // the pair flow, tested with Settings
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { Intro, introWays } = await import("../src/shell/Intro");
const { Help } = await import("../src/shell/settings/help");
const { lockTo, lockedApp, showAll } = await import("../src/utopia/lock");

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
    expect(screen.getByText("relay panel")).toBeTruthy();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Back" })));
    expect(screen.getByRole("button", { name: "Start fresh" })).toBeTruthy();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "I have another device" })));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Scan the code" })));
    expect(push).toHaveBeenCalledWith("/scan");
  });

  it("shows other ways in that register themselves (Sign in with Google)", async () => {
    const onPress = vi.fn();
    introWays.push({ label: "Sign in with Google", onPress });
    await launch("/");
    fireEvent.click(screen.getByRole("button", { name: "Sign in with Google" }));
    expect(onPress).toHaveBeenCalledOnce();
    introWays.length = 0;
  });

  it("shows once: the next launch skips it, however the first was closed", async () => {
    await launch("/");
    cleanup(); // closed without pressing Start
    await launch("/");
    expect(screen.queryByText("Welcome to Utopia")).toBeNull();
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
    render(<><Intro path="/" ready={false} locked={false} /><Help /></>);
    expect(screen.queryByText("Welcome to Utopia")).toBeNull();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Show the intro" })));
    expect(screen.getByText("Welcome to Utopia")).toBeTruthy();
  });
});
