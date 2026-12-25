// @vitest-environment jsdom
// Settings › Backup (places, schedule, seal, restore from there) and Settings › Diagnostics' crash reports, as system apps.
import { fireEvent, render, screen, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
vi.doMock("@utopia/runtime/oauth", () => ({ signIn: vi.fn(), redirectUri: () => "" }));
vi.doMock("../src/shell/Intro", () => ({ showIntro: vi.fn() })); // Settings › Help's
const { SysApp } = await import("../src/shell/sys");
const { backup } = await import("../src/shell/sys/backup");
const { diagnostics } = await import("../src/shell/sys/diagnostics");
const { plan } = await import("@utopia/device/backups");
const { crashes, record } = await import("@utopia/device/crash");
const { check } = await import("@utopia/runtime/package");
const { Toasts } = await import("@utopia/core/ui");

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));
const press = async (name: string | RegExp, role = "button") => { fireEvent.click(screen.getByRole(role, { name })); await settle(); };
beforeEach(() => localStorage.clear());

describe("Settings › Backup and crash reports", () => {
  it("are valid packages", () => [backup, diagnostics].forEach((s) => expect(check(s.app, true)).toEqual([])));

  it("picks a place and a schedule; sealing is under More; an account asks to connect", async () => {
    render(<SysApp id="backup" />);
    await settle();
    expect(screen.getByText("No backup yet")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Encrypt with my sync code" })).toBeNull();
    await press("More");
    await press("Encrypt with my sync code", "checkbox");
    expect(plan().seal).toBe(true);
    await press("Back up to OneDrive", "radio");
    expect(plan().to).toBe("onedrive");
    expect(screen.getByRole("button", { name: "Connect OneDrive" })).toBeTruthy();
    expect(screen.getByLabelText(/Your OneDrive app's client id/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show backups there" })).toBeTruthy();
    await press("Weekly");
    expect(plan().every).toBe("week");
  });

  it("lists crash reports; opening one shows what would be sent; Forget drops it", async () => {
    record(new Error("boom"));
    record(new TypeError("bang"));
    render(<SysApp id="diagnostics" />);
    await settle();
    expect(screen.getByText(/nowhere to send them/)).toBeTruthy();
    await press("Crash report TypeError");
    expect(screen.getByText(/Seen 1 time/)).toBeTruthy();
    await press("Forget");
    expect(crashes().map((c) => c.name)).toEqual(["Error"]);
    record(new RangeError("x"));
    render(<Toasts />);
    await press("Refresh");
    expect(screen.getByText("Up to date")).toBeTruthy(); // the crawl's L7: it used to answer nothing
    await press("Forget all");
    expect(screen.getByText("No crashes.")).toBeTruthy();
  });
});
