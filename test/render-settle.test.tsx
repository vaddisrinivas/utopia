// @vitest-environment jsdom
// Render-count pattern: mount a screen, let it load, then assert the commit count stops growing over 5 s of timers (a flicker is a screen that keeps repainting with nothing changing).
import { Profiler, type ReactNode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { View } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@utopia/tools/register";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear() } });
class RO { constructor(private cb: (e: unknown[]) => void) {} observe(t: Element) { this.cb([{ target: t, contentRect: { width: 400, height: 800, x: 0, y: 0 }, borderBoxSize: [{ inlineSize: 400, blockSize: 800 }] }]); } unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;

const { SysApp } = await import("../src/shell/sys");
const { NavSlot } = await import("@utopia/core/shellFrames");
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function commits(ui: ReactNode, ready: string | RegExp) {
  let n = 0;
  render(<Profiler id="s" onRender={() => void n++}>{ui}</Profiler>);
  await screen.findAllByText(ready);
  await act(async () => void (await new Promise((r) => setTimeout(r, 400)))); // lazy loads settle
  const settled = n;
  vi.useFakeTimers();
  await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
  return { settled, after: n };
}

describe("screens settle", () => {
  it.each([["start", /Edit Home/], ["appearance", /./], ["language", /./], ["privacy", /./]] as const)("%s stops rendering once loaded", async (id, text) => {
    const { settled, after } = await commits(<SysApp id={id} />, text);
    expect(after - settled).toBeLessThanOrEqual(1);
  });
  it.each([[390], [1200]])("the nav frame at %ipx stops rendering once loaded", async (w) => {
    const rn = await import("react-native");
    vi.spyOn(rn.Dimensions, "get").mockReturnValue({ width: w, height: 800, scale: 1, fontScale: 1 });
    const { settled, after } = await commits(<NavSlot path="/"><View /></NavSlot>, /Home|Settings|Apps/);
    expect(after - settled).toBeLessThanOrEqual(1);
  });
});
