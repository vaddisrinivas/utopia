// @vitest-environment jsdom
// First-run intro: shown once per device, never on a link into an app or in one-app mode, and reachable again from Settings.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-local-authentication"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { Intro } = await import("../src/shell/Intro");
const { Welcome } = await import("../src/shell/settings/welcome");
const { lockTo, lockedApp, showAll } = await import("../src/utopia/lock");

/** A launch on a path, once the router is ready. */
const launch = async (path: string) => { render(<Intro path={path} ready locked={!!lockedApp()} />); await act(() => new Promise((r) => setTimeout(r, 20))); };
beforeEach(() => disk.clear());
afterEach(() => (cleanup(), showAll()));

describe("first-run intro", () => {
  it("shows three cards and a Start button on the first launch, and records it", async () => {
    await launch("/");
    for (const t of ["Welcome to Utopia", "Your apps, one place", "Your data stays here", "Make your own"]) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Start" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(disk.get("utopia:intro")).toBe("1"); // closing on screen is checked in a real browser (jsdom runs no fade-out)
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
    render(<><Intro path="/" ready={false} locked={false} /><Welcome /></>);
    expect(screen.queryByText("Welcome to Utopia")).toBeNull();
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Show the intro" })));
    expect(screen.getByText("Welcome to Utopia")).toBeTruthy();
  });
});
