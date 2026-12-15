// @vitest-environment jsdom
// U2 per-app icon overrides: storage (glyph/emoji/image + colour), the fallback to the app's own icon, how resolveIcon
// picks, and that a changed icon shows (the app menu's Icon sets it: test/appframe.test.tsx).
import { act, cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "../packages/runtime/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });

const home = await import("../packages/device/home");
const { AppIcon } = await import("../src/shell/AppIcon");
const { iconOverride, iconOverrides, setIconOverride, clearIconOverride, resolveIcon, onHome } = home;

const notes: UtopiaPackage = parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")));
const ID = notes.utopia.id;

beforeEach(() => disk.clear());
afterEach(cleanup);

describe("icon override storage", () => {
  it("falls back to the app's own icon and colour when nothing is set", () => {
    expect(iconOverride(ID)).toBeUndefined();
    expect(resolveIcon(notes)).toEqual({ emoji: notes.utopia.icon, color: notes.utopia.color });
  });

  it("stores a glyph, an emoji or an image, and image wins over glyph wins over emoji", () => {
    setIconOverride(ID, { emoji: "🎧" });
    expect(resolveIcon(notes).emoji).toBe("🎧");
    setIconOverride(ID, { glyph: "star", emoji: "🎧" }); // glyph beats emoji
    expect(resolveIcon(notes)).toMatchObject({ glyph: "star" });
    expect(resolveIcon(notes).emoji).toBeUndefined();
    setIconOverride(ID, { image: "file:///pic.jpg", glyph: "star", emoji: "🎧" }); // image beats both
    expect(resolveIcon(notes)).toMatchObject({ image: "file:///pic.jpg" });
  });

  it("recolours, and the colour falls back to the app's own when not overridden", () => {
    setIconOverride(ID, { glyph: "star", color: "#112233" });
    expect(resolveIcon(notes).color).toBe("#112233");
    setIconOverride(ID, { glyph: "star" });
    expect(resolveIcon(notes).color).toBe(notes.utopia.color);
  });

  it("trims and caps an emoji, and an empty override clears the entry", () => {
    setIconOverride(ID, { emoji: "  🎧  " });
    expect(iconOverride(ID)?.emoji).toBe("🎧");
    setIconOverride(ID, {}); // nothing in it
    expect(iconOverride(ID)).toBeUndefined();
  });

  it("clearIconOverride removes just that app and keeps others", () => {
    setIconOverride(ID, { glyph: "star" });
    setIconOverride("habits", { emoji: "💪" });
    clearIconOverride(ID);
    expect(iconOverride(ID)).toBeUndefined();
    expect(iconOverrides()).toEqual({ habits: { emoji: "💪" } });
  });

  it("notifies home listeners on set and clear", () => {
    const heard = vi.fn(), off = onHome(heard);
    setIconOverride(ID, { glyph: "star" });
    clearIconOverride(ID);
    off();
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe("AppIcon", () => {
  it("AppIcon draws the app's icon (a name of the set, never its letters), then the override live after it changes", () => {
    render(<AppIcon app={notes} size={40} />);
    expect(screen.queryByText(notes.utopia.icon!)).toBeNull();
    act(() => setIconOverride(ID, { emoji: "🎧" }));
    expect(screen.getByText("🎧")).toBeTruthy();
  });
});
