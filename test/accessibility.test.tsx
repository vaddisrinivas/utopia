// @vitest-environment jsdom
// U5 accessibility: text-scale and high-contrast token resolution, and the reduce-motion gate (Settings choice over the OS).
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReduceMotion } from "../src/renderer/motion";
import { REDUCE_MOTION_KEY, TEXT_SCALES, boostContrast, contrast, palettes, pickFlag, pickReduceMotion, pickScale, scaleFactor } from "../src/renderer/theme";

describe("text scale", () => {
  it("falls back to default for nothing or junk, and keeps a known scale", () => {
    for (const bad of [null, undefined, "", "huge"]) expect(pickScale(bad)).toBe("default");
    expect([pickScale("small"), pickScale("largest")]).toEqual(["small", "largest"]);
  });
  it("default is a 1x multiplier and the scales grow in order", () => {
    expect(scaleFactor("default")).toBe(1);
    const fs = TEXT_SCALES.map(scaleFactor);
    expect(fs).toEqual([...fs].sort((a, b) => a - b)); // small < default < large < larger < largest
    expect(fs[0]).toBeLessThan(1);
    expect(fs[fs.length - 1]).toBeGreaterThan(1);
  });
});

describe("high contrast", () => {
  it("is a flag that only 'on' turns on", () => {
    expect([pickFlag("on"), pickFlag("off"), pickFlag(null), pickFlag("")]).toEqual([true, false, false, false]);
  });
  it("pushes text, muted and borders to a firmer ratio in both modes (hue kept)", () => {
    for (const mode of ["light", "dark"] as const) {
      const p = palettes[mode];
      const b = boostContrast(p, mode);
      expect(contrast(b.text, p.bg)).toBeGreaterThanOrEqual(contrast(p.text, p.bg)); // text at the extreme
      expect(contrast(b.muted, p.bg)).toBeGreaterThanOrEqual(7); // muted lifted to 7:1
      expect(contrast(b.border, p.surface)).toBeGreaterThanOrEqual(3); // borders become visible
      for (const v of [b.text, b.muted, b.border]) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

let listener: (v: boolean) => void = () => undefined;
const system = (on: boolean) => {
  vi.stubGlobal("matchMedia", () => ({ matches: on }));
  vi.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(on);
  vi.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((_: string, f: (v: boolean) => void) => { listener = f; return { remove: vi.fn() }; }) as never);
};
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("reduce-motion gate", () => {
  it("validates the saved choice", () => {
    for (const bad of [null, undefined, "", "always"]) expect(pickReduceMotion(bad)).toBe("system");
    expect([pickReduceMotion("on"), pickReduceMotion("off")]).toEqual(["on", "off"]);
  });
  it("'on' forces reduced motion even when the OS does not ask", async () => {
    system(false);
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    const { result } = renderHook(() => useReduceMotion());
    await act(async () => undefined);
    expect(result.current).toBe(true);
  });
  it("'off' disables reduced motion even when the OS asks, ignoring reduceMotionChanged", async () => {
    system(true);
    localStorage.setItem(REDUCE_MOTION_KEY, "off");
    const { result } = renderHook(() => useReduceMotion());
    await act(async () => undefined);
    expect(result.current).toBe(false);
    act(() => listener(true));
    expect(result.current).toBe(false);
  });
  it("'system' (nothing saved) follows the OS", async () => {
    system(true);
    const { result } = renderHook(() => useReduceMotion());
    await waitFor(() => expect(result.current).toBe(true));
    act(() => listener(false));
    expect(result.current).toBe(false);
  });
});
