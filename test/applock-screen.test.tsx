// @vitest-environment jsdom
// A locked app's screen on the web (T6): without passkeys it says where it opens and its data stays sealed; with them, a passkey opens it.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Platform } from "react-native";
import { parsePackage } from "@utopia/runtime/package";

for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const cred = { create: vi.fn(async () => ({ rawId: new Uint8Array([7, 7, 7]).buffer })), get: vi.fn(async () => ({})) };
Object.defineProperty(navigator, "credentials", { value: cred, configurable: true });
(globalThis as Record<string, unknown>).PublicKeyCredential = { isUserVerifyingPlatformAuthenticatorAvailable: async () => true };
const { library } = await import("@utopia/device/device");
const { isShut, relock } = await import("@utopia/sync/applock");
const { setPasskeyOn } = await import("@utopia/sync/webPasskey");
const { LockedApp } = await import("../src/shell/LockedApp");

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const mine = { habits: [{ id: "a", name: "Morning run" }] };
const show = async () => { render(<LockedApp id="habits" />); await act(() => new Promise((r) => setTimeout(r, 20))); };
library.syncSoon = (() => undefined) as never;
beforeAll(async () => {
  disk.set("utopia:sync", JSON.stringify({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" })); // the web keeps the key only wrapped by it
  library.install(habits);
  library.save("habits", mine);
  setPasskeyOn(true);
  await library.setLock("habits", true);
  relock();
});

describe("a locked app on the web", () => {
  it("without passkeys: says to open it on the phone or Mac, offers no unlock, reads nothing", async () => {
    setPasskeyOn(false);
    await show();
    expect(screen.getByText("This app is locked. Open it on your phone or Mac.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Unlock" })).toBeNull();
    expect(library.data("habits")).toEqual({ $locked: true });
    expect(disk.get("utopia:data:habits")).not.toContain("Morning run");
  });

  it("on a phone without a screen lock: says to set one, not to go to a phone", async () => {
    const os = Platform.OS;
    try { Object.assign(Platform, { OS: "android" }); await show(); } finally { Object.assign(Platform, { OS: os }); }
    expect(screen.getByText("This app is locked. Set a screen lock on this device to open it here.")).toBeTruthy();
  });

  it("with passkeys on: Unlock asks for the passkey and opens it", async () => {
    setPasskeyOn(true);
    await show();
    expect(screen.getByText("This app is locked.")).toBeTruthy();
    cred.create.mockClear();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Unlock" })));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(cred.create).toHaveBeenCalled(); // the switch went off and forgot its passkey: the check makes one, asking for Touch ID or Hello
    expect(isShut("habits")).toBe(false);
    expect(library.data("habits")).toEqual(mine);
  });
});
