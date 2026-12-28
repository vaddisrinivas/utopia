// @vitest-environment jsdom
// The welcome on a TV: nothing but its own choices takes the remote's focus (a scrim to press filled the screen and swallowed the arrows and OK), and Back answers it for good.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
vi.mock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
const { Intro } = await import("../src/shell/Intro"), { introDue } = await import("../src/shell/introState");
afterEach(() => { cleanup(); localStorage.clear(); });
const launch = async (tv: string) => { localStorage.setItem("utopia:tv", tv); render(<Intro path="/" ready locked={false} />); await act(() => new Promise((r) => setTimeout(r, 20))); await vi.waitFor(() => expect(screen.getByRole("button", { name: "Start fresh" })).toBeTruthy()); };
const back = () => act(async () => void fireEvent.keyUp(document, { key: "Escape" }));
it("on a TV only the choices can be pressed, and Back does not bring it back", async () => {
  await launch("1");
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  await back();
  expect(screen.queryByText("Welcome to Utopia")).toBeNull();
  expect(introDue("/", false)).toBe(false);
});
it("elsewhere the scrim closes it, and it asks again at the next start, as before", async () => {
  await launch("0");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Close" })));
  expect(screen.queryByText("Welcome to Utopia")).toBeNull();
  expect(introDue("/", false)).toBe(true);
});
