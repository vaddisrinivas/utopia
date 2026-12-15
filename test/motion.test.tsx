// @vitest-environment jsdom
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { AccessibilityInfo } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { useReduceMotion } from "../src/renderer/motion";
import { CATALOG_ID } from "../packages/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false })); // Home's widgets reach the device library, whose lock imports expo; its entry starts Metro's hot reload in a window

const { loadAnimation } = vi.hoisted(() => { const destroy = vi.fn(); return { destroy, loadAnimation: vi.fn(() => ({ destroy })) }; });
vi.mock("lottie-web/build/player/lottie_light", () => ({ default: { loadAnimation } }));

let listener: (v: boolean) => void = () => undefined;
const system = (on: boolean) => {
  vi.stubGlobal("matchMedia", () => ({ matches: on })); // the hook only asks where a media query exists
  vi.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(on);
  vi.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((_: string, f: (v: boolean) => void) => { listener = f; return { remove: vi.fn() }; }) as never);
};
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("useReduceMotion", () => {
  it("starts from the system setting and follows reduceMotionChanged", async () => {
    system(true);
    const { result } = renderHook(() => useReduceMotion());
    await waitFor(() => expect(result.current).toBe(true));
    act(() => listener(false));
    expect(result.current).toBe(false);
  });
  it("is off when the system doesn't ask", async () => {
    system(false);
    const { result } = renderHook(() => useReduceMotion());
    await act(async () => undefined);
    expect(result.current).toBe(false);
  });
});

const show = (components: { id: string }[]) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", permissions: ["web"], hosts: ["a.test"] },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: {}, components: [{ id: "root", component: "Column", children: components.map((c) => c.id) }, ...components] } }],
  });
  return render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};
const lottie = { id: "l", component: "Lottie", url: "https://a.test/x.json", size: 100 };
const json = () => vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => ({ v: "5", layers: [] }) })));

describe("reduced motion in the kit", () => {
  it("Lottie still renders, but loads without autoplay or loop", async () => {
    system(true); json();
    show([lottie]);
    await waitFor(() => expect(loadAnimation).toHaveBeenLastCalledWith(expect.objectContaining({ autoplay: false, loop: false })));
  });
  it("Lottie plays and loops when the system doesn't ask", async () => {
    system(false); json();
    show([lottie]);
    await waitFor(() => expect(loadAnimation).toHaveBeenLastCalledWith(expect.objectContaining({ autoplay: true, loop: true })));
  });
  it("Confetti renders nothing moving when reduced", async () => {
    system(true);
    const { container } = show([{ id: "k", component: "Confetti", when: true } as { id: string }]);
    await act(async () => undefined);
    expect(container.querySelector("[style*='fixed']")).toBeNull();
  });
});

describe("visible", () => {
  it("hides any component when false, moving or not (a teacher-only part stays hidden from everyone else)", async () => {
    system(false);
    const v = show([{ id: "a", component: "Text", text: "secret", visible: false }, { id: "b", component: "Text", text: "shown", visible: true }, { id: "c", component: "Text", text: "plain" }] as never);
    await waitFor(() => expect(v.container.textContent).toContain("plain"));
    expect(v.container.textContent).toContain("shown");
    expect(v.container.textContent).not.toContain("secret");
  });
});
