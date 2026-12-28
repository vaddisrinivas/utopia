// @vitest-environment jsdom
// A system app knows what it is asked to show before its first drawing: the phone's bottom bar never starts as the sidebar (a busy phone showed that for seconds).
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
vi.mock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/" }));
const { SysApp } = await import("../src/shell/sys"), { SYSTEM } = await import("../src/shell/sys/registry");
it("every read has the part and the path", async () => {
  const read = vi.spyOn(SYSTEM.navbar, "mount"), params = { part: "bottom", path: "/" };
  render(<SysApp id="navbar" params={params} />);
  await act(() => new Promise((r) => setTimeout(r, 20)));
  expect(read).toHaveBeenCalled();
  expect(read.mock.calls.map(([p]) => p)).toEqual(read.mock.calls.map(() => params));
});
