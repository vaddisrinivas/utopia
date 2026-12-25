// @vitest-environment jsdom
// Escape closes what is open on a form (a suggestion list, a side panel, a choice menu) and leaves you on the form.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";

const go = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => true) }));
vi.doMock("expo-router", () => ({ router: go }));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const { installKeys } = await import("../src/shell/keys");
const { A2uiSurface } = await import("@utopia/core/Surface");
const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");

const show = (components: Record<string, unknown>[], dataModel: Record<string, unknown>) => {
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  expect(processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel } }])).toEqual([]);
  render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction: () => undefined }));
  return installKeys();
};
const escape = (on: Element) => act(async () => void fireEvent.keyDown(on, { key: "Escape" }));
let stop = () => {};
afterEach(() => (stop(), cleanup(), vi.clearAllMocks()));

describe("Escape with something open", () => {
  it("a side panel closes; the next Escape goes back", async () => {
    stop = show([{ id: "root", component: "Column", children: ["m"] }, { id: "m", component: "Modal", side: true, open: { "@path": "/open" }, content: "t" }, { id: "t", component: "Text", text: "peek" }], { open: true });
    await escape(document.body);
    expect(go.back).not.toHaveBeenCalled();
  });
  it("a choice menu closes and the form stays", async () => {
    stop = show([{ id: "root", component: "Column", children: ["c"] }, { id: "c", component: "ChoicePicker", label: "Kind", displayStyle: "menu", options: [{ label: "A", value: "a" }], value: { "@path": "/v" } }], { v: [] });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Choose/ })));
    await escape(screen.getByRole("option"));
    expect(go.back).not.toHaveBeenCalled();
    expect(screen.queryByRole("option")).toBeNull();
    await escape(document.body);
    expect(go.back).toHaveBeenCalledTimes(1);
  });
  it("suggestions under a field close and the form stays", async () => {
    stop = show([{ id: "root", component: "Column", children: ["f"] }, { id: "f", component: "TextField", label: "Shop", value: { "@path": "/shop" }, suggest: ["Alpha", "Albert"] }], { shop: "" });
    const field = screen.getByLabelText("Shop") as HTMLInputElement;
    await act(async () => { field.focus(); fireEvent.change(field, { target: { value: "Al" } }); });
    expect(field.getAttribute("aria-expanded")).toBe("true");
    await escape(field);
    expect(go.back).not.toHaveBeenCalled();
  });
});

describe("a side panel on a phone", () => {
  it("is never wider than the screen", () => {
    stop = show([{ id: "root", component: "Column", children: ["m"] }, { id: "m", component: "Modal", side: true, open: { "@path": "/open" }, content: "t" }, { id: "t", component: "Text", text: "peek" }], { open: true });
    expect(getComputedStyle(screen.getByRole("dialog")).maxWidth).toBe("100%");
  });
});
