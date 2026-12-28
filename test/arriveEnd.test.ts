// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { Animated } from "react-native";
import { describe, expect, it, vi } from "vitest";
import { useIn } from "@utopia/core/motion";

// iOS Release: about 1 open in 5 left the arriving view at alpha 0 for good (native view dump), until the end value was also set from JS.
describe("an arrival animation", () => {
  it("sets its end value from JS once the native driver is done", () => {
    expect(readFileSync("packages/core/motion.ts", "utf8")).toMatch(/\.start\(\(\{ finished \}\) => \{ if \(finished\) v\.setValue\(\+on\); \}\)/);
  });
  // Discover went blank at its first redraw ("Paste link"): on an iPad every time, on an iPhone after a link to an app that isn't here.
  it.each([["never runs", undefined], ["is cut short", { finished: false }], ["ends", { finished: true }]])("is drawn visible by React itself when the native driver's fade %s", (_name, end) => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(Animated, "timing").mockReturnValue({ start: (done: (r: object) => void) => end && done(end), stop: () => undefined, reset: () => undefined } as never);
    const { result, unmount } = renderHook(() => useIn()), opacity = () => (result.current as { opacity: unknown }).opacity;
    expect(opacity()).toBeInstanceOf(Animated.Value); // it fades in
    act(() => void vi.advanceTimersByTime(1000));
    expect(opacity()).toBe(1);
    unmount();
    vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
});
