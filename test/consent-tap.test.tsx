// @vitest-environment jsdom
// The permission page stays open while the same app arrives again (a share or a sync join): it shows what is there now, so one tap on Allow is enough.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: () => true }, usePathname: () => "/app/tiny", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { SysApp } = await import("../src/shellui/sysHost");

const app = (grants = ["share"], text = "hi") => parsePackage({ spec: "2", name: "Tiny", description: "A fixture", utopia: { id: "tiny", permissions: { grants } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text }] } }] }, true);
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 50)));
const open = async () => { library.install(app()); render(<SysApp id="consent" params={{ id: "tiny" }} />); await screen.findByRole("button", { name: "Allow & open" }); await settle(); };
const tap = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await settle(); };
beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("Allow, with the page open while the app is installed again", () => {
  it("takes one tap when the asks are the same", async () => {
    await open();
    await act(async () => library.install(app(["share"], "newer")));
    await settle();
    await tap("Allow & open");
    expect(library.granted("tiny")).toBe(true);
  });
  it("shows the new asks before any tap can grant them", async () => {
    await open();
    expect(document.body.textContent).not.toMatch(/camera/i);
    await act(async () => library.install(app(["share", "camera"])));
    await settle();
    expect(library.granted("tiny")).toBe(false);
    expect(document.body.textContent).toMatch(/camera/i);
    await tap("Allow & open");
    expect(library.granted("tiny")).toBe(true);
  });
});
