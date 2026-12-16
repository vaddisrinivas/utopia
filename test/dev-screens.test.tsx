// @vitest-environment jsdom
// The developer screens are JSON system apps (ADR 0079), present only in debug builds: design shows the tokens and components, eval its tiers and Run, debug replays the parity recordings.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", Stack: { Screen: () => null }, Redirect: () => null }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });
const { SysApp, SYSTEM } = await import("../src/shell/sys"), dev = await import("../src/shell/sys/dev");
Object.assign(SYSTEM, { design: dev.design, eval: dev.evalScreen, debug: dev.debugScreen }); // a debug build adds them through registry.ts (a require vitest cannot make)
afterEach(cleanup);

describe("developer screens", () => {
  it("are added by a debug build only (registry.ts folds them away otherwise)", async () => { const { readFileSync } = await import("node:fs"); expect(readFileSync("src/shell/sys/registry.ts", "utf8")).toMatch(/DEBUG \? DEV\(\)/); });
  it("design: every theme's tokens, the accents and the components", async () => {
    render(<SysApp id="design" />);
    expect(await screen.findByText("Themes")).toBeTruthy();
    expect((await screen.findAllByText("accent")).length).toBeGreaterThan(1);
    expect(screen.getByText("Components (in the theme you use now)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Danger" })).toBeTruthy();
  });
  it("eval: tiers and Run", async () => {
    render(<SysApp id="eval" />);
    expect(await screen.findByText(/^Tier 1:/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run" })).toBeTruthy();
  });
});
