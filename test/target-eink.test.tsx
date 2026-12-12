// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { contrast } from "../src/renderer/theme";

afterEach(() => { vi.resetModules(); localStorage.clear(); });
const withStore = (kv: Record<string, string>) => Object.entries(kv).forEach(([k, v]) => localStorage.setItem(k, v));

describe("minimum target size (U038)", () => {
  it("picks 44, 48 or 56; anything else is 44", async () => {
    const { pickTarget } = await import("../src/renderer/theme");
    expect([pickTarget("48"), pickTarget("56"), pickTarget("44"), pickTarget("99"), pickTarget(null), pickTarget("default")]).toEqual([48, 56, 44, 44, 44, 44]);
  });
  it("the theme carries the saved size, independent of the text scale", async () => {
    withStore({ "utopia:targetSize": "56", "utopia:textScale": "small" });
    const { theme } = await import("../src/renderer/theme");
    expect(theme.minTarget).toBe(56);
  });
});

describe("e-ink profile (U035)", () => {
  it("is off by default", async () => {
    const { theme } = await import("../src/renderer/theme");
    expect(theme.eink).toBe(false);
    expect(theme.minTarget).toBe(44);
  });
  it("one ink on one paper: no tints, every text pair at 7:1, targets at least 48", async () => {
    withStore({ "utopia:eink": "on" });
    const { theme, einkColors } = await import("../src/renderer/theme");
    const c = theme.color;
    expect(theme.eink).toBe(true);
    expect(new Set([c.bg, c.surface, c.raised]).size).toBe(1);
    expect(contrast(c.text, c.bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(c.muted, c.bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(c.accentText, c.accent)).toBeGreaterThanOrEqual(7);
    expect(contrast(c.border, c.surface)).toBeGreaterThanOrEqual(7);
    expect(c.accent).toBe(einkColors.accent);
    expect(theme.minTarget).toBeGreaterThanOrEqual(48);
  });
  it("implies reduced motion", async () => {
    withStore({ "utopia:eink": "on" });
    const { renderHook } = await import("@testing-library/react");
    const { useReduceMotion } = await import("../src/renderer/motion");
    expect(renderHook(() => useReduceMotion()).result.current).toBe(true);
  });
});
