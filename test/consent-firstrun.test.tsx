// @vitest-environment jsdom
// The permission page as a newcomer reads it (W0001-005, 006, 045, 044, 013, 016) and Get as the one yes (017).
import { describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-crypto", () => ({}));
const router = { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: () => true };
vi.doMock("expo-router", () => ({ router }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const { asked, summary } = await import("../src/shell/Consent");
const { SYSTEM } = await import("../src/shell/sys");
type Pkg = Parameters<typeof asked>[0];
const app = (u: object) => ({ name: "Tiny", utopia: { id: "tiny", ...u } }) as unknown as Pkg;

describe("the permission page", () => {
  it("lists other apps once each, and no built-in tool as if it were an app", () => {
    const pkg = app({ uses: ["grocery-run/items", "data.filter", "util.barcode-scan"], reads: ["grocery-run.items"] });
    expect(asked(pkg).filter((l) => l.includes("Grocery Run"))).toHaveLength(1); // named in words (2c71575c6)
    expect(asked(pkg).join("|")).not.toContain("grocery-run");
    expect(asked(pkg).join("|")).not.toMatch(/data\.filter|barcode/);
    expect(summary(pkg).join("|")).toBe("Can also read these apps if you add them later: Grocery Run."); // not theirs, so not counted (WALK-consent)
  });
  it("names every device feature instead of counting 'more'", () => {
    expect(summary(app({ permissions: ["share"] })).join("|")).toBe("Share text");
    expect(summary(app({ permissions: ["camera", "web"], hosts: ["example.org"] })).join("|")).toBe("Uses your camera · Open web links · Load content from example.org");
  });
  it("says that a YouTube embed also connects to Google, and only once played", () => {
    const pkg = app({ hosts: ["youtube-nocookie.com"] });
    expect(asked(pkg).join("|")).toMatch(/Google/);
    expect(summary(pkg).join("|")).toMatch(/Google/);
  });
  it("has a way to say no that goes back and grants nothing", async () => {
    await SYSTEM.consent.load?.();
    expect(JSON.stringify(SYSTEM.consent.app)).toContain("sys.consent.notnow");
    await SYSTEM.consent.ops!.notnow({});
    expect(router.back).toHaveBeenCalled();
  });
});
