// @vitest-environment jsdom
// Open over an embedded app can be seen, and opens the app in place where there are no windows, as on a phone (ADR 0201).
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const push = vi.fn();
const openWindow = vi.hoisted(() => vi.fn(async () => false));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, Platform: { OS: "web", select: (o: Record<string, unknown>) => o.web ?? o.default }, requireNativeModule: () => ({}), requireNativeView: () => () => null, isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined }));
vi.mock("expo-router", () => ({ router: { push } }));
vi.mock("@utopia/core/windows", () => ({ openWindow }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { CATALOG_ID } = await import("@utopia/runtime/package");
const { library } = await import("@utopia/device/device"), { parseV1 } = await import("./support/v1");
const make = (id: string, more: object, components: unknown[], dataModel: object = {}) => parseV1({ name: id, description: id, utopia: { v: 1, id, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] });

beforeEach(() => {
  push.mockClear(); localStorage.clear();
  library.install(make("form", { shares: ["note"] }, [{ id: "root", component: "Text", text: "in the form" }], { note: "" }));
  const board = make("board", { uses: ["form/note"] }, [{ id: "root", component: "Embed", app: "form" }]);
  library.install(board); library.grant("board");
  render(<AppView runtime={new AppRuntime(board, undefined, { save: () => undefined, native: async () => undefined })} />);
});
const tap = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: "Open form" })));
it("has a mark, and opens the app here when no window opened", async () => {
  expect(screen.getByRole("button", { name: "Open form" }).childElementCount).toBe(1);
  await tap();
  await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/app/form"));
});
it("stays where it is when a window opened", async () => {
  openWindow.mockResolvedValueOnce(true);
  await tap();
  await act(() => new Promise((r) => setTimeout(r, 30)));
  expect(push).not.toHaveBeenCalled();
});
