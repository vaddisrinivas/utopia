// @vitest-environment jsdom
// U4 home-screen customization: the layout store (grid size, labels, larger widgets, background, folder covers), its
// fallbacks when nothing (or junk) is stored, the live notify to the home listeners, and the mirror of a background
// colour into the appearance "wallpaper" accent key.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WALLPAPER_ACCENT_KEY } from "../src/renderer/theme";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null } }));

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });

const home = await import("../packages/device/home");
const { homeCustom, setHomeCustom, gridSize, gridMetrics, showLabels, bigWidgets, homeBackground, folderCover, setFolderCover, onHome } = home;
const KEY = "utopia:home-custom";

beforeEach(() => disk.clear());

describe("home customization storage and fallback", () => {
  it("defaults when nothing is stored", () => {
    expect(homeCustom()).toEqual({});
    expect(gridSize()).toBe("medium");
    expect(gridMetrics()).toEqual({ min: 112, icon: 56, cols: 4 });
    expect(showLabels()).toBe(true);
    expect(bigWidgets()).toBe(false);
    expect(homeBackground()).toBeUndefined();
  });

  it("falls back to defaults when the stored value is junk", () => {
    disk.set(KEY, "not json");
    expect(homeCustom()).toEqual({});
    disk.set(KEY, "[1,2]"); // an array, not an object
    expect(homeCustom()).toEqual({});
    expect(gridSize()).toBe("medium");
  });

  it("stores the grid size and maps it to metrics", () => {
    setHomeCustom({ size: "large" });
    expect(gridSize()).toBe("large");
    expect(gridMetrics()).toEqual({ min: 140, icon: 68, cols: 3 });
    setHomeCustom({ size: "small" });
    expect(gridMetrics().cols).toBe(5);
  });

  it("stores labels and larger-widget flags and merges patches", () => {
    setHomeCustom({ labels: false });
    expect(showLabels()).toBe(false);
    setHomeCustom({ bigWidgets: true }); // merge keeps labels:false
    expect(bigWidgets()).toBe(true);
    expect(showLabels()).toBe(false);
  });

  it("stores a background colour or image, and clears it", () => {
    setHomeCustom({ bg: { color: "#123456" } });
    expect(homeBackground()).toEqual({ color: "#123456" });
    setHomeCustom({ bg: { image: "file:///wall.jpg" } });
    expect(homeBackground()).toEqual({ image: "file:///wall.jpg" });
    setHomeCustom({ bg: undefined });
    expect(homeBackground()).toBeUndefined();
  });

  it("mirrors a background colour into the wallpaper-accent key, and removes it when cleared", () => {
    setHomeCustom({ bg: { color: "#abcdef" } });
    expect(disk.get(WALLPAPER_ACCENT_KEY)).toBe("#abcdef");
    setHomeCustom({ bg: undefined });
    expect(disk.get(WALLPAPER_ACCENT_KEY)).toBeUndefined();
    setHomeCustom({ bg: { image: "file:///wall.jpg" } }); // an image is not a sampleable colour
    expect(disk.get(WALLPAPER_ACCENT_KEY)).toBeUndefined();
  });

  it("sets and clears per-folder cover images without touching others", () => {
    setFolderCover("f1", "file:///a.jpg");
    setFolderCover("f2", "file:///b.jpg");
    expect(folderCover("f1")).toBe("file:///a.jpg");
    setFolderCover("f1"); // clear
    expect(folderCover("f1")).toBeUndefined();
    expect(folderCover("f2")).toBe("file:///b.jpg");
    setFolderCover("f2"); // last one gone: covers drops out of the stored object
    expect(homeCustom().covers).toBeUndefined();
  });

  it("notifies home listeners on every change", () => {
    const heard = vi.fn(), off = onHome(heard);
    setHomeCustom({ size: "large" });
    setFolderCover("f1", "file:///a.jpg");
    off();
    setHomeCustom({ labels: false }); // after off(): not heard
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
