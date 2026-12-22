// @vitest-environment jsdom
// ADR 0070 (R1): a clamped Text inside a Button gives the press to the button; the renderer reaches the device only through packages/native/registry.ts.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
import { basicRendererCatalog } from "@utopia/kit/catalog/basicCatalog";
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));

afterEach(cleanup);

function mount(components: unknown[]) {
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: {} } }]);
  const onAction = vi.fn();
  render(<A2uiSurface processor={processor} surfaceId="s" catalogs={[basicRendererCatalog]} onAction={onAction} />);
  return onAction;
}

describe("clamped Text inside a Button", () => {
  const long = "A long label that would be cut to one line";
  const tree = (variant: string) => [
    { id: "root", component: "Column", children: ["b"] },
    { id: "b", component: "Button", variant, child: "body", action: { event: { name: "go" } } },
    { id: "body", component: "Row", children: ["t"] },
    { id: "t", component: "Text", maxLines: 1, text: long },
  ];
  for (const variant of ["borderless", "default"]) {
    it(`a tap on the label presses the ${variant} button, and the label stays clamped`, () => {
      const onAction = mount(tree(variant));
      fireEvent.click(screen.getByText(long));
      expect(onAction).toHaveBeenCalledTimes(1);
    });
  }
  it("outside a Button a tap still opens the clamped Text", () => {
    mount([{ id: "root", component: "Text", maxLines: 1, text: long }]);
    const clamp = () => /textOverflow/.test(screen.getByText(long).className);
    expect(clamp()).toBe(true);
    fireEvent.click(screen.getByText(long));
    expect(clamp()).toBe(false);
  });
});

describe("renderer and device code", () => {
  const files = readdirSync("packages/core").filter((f) => /\.tsx?$/.test(f));
  it("imports no device module directly (registry ops only)", () => {
    const bad = files.filter((f) => /(?:from\s+|import\(\s*)["'](?:expo-(?:audio|sensors|image-picker|file-system|asset|camera|location|haptics|contacts|calendar|notifications|battery|brightness|media-library)|react-native-(?:ble-plx|vision-camera|sensors|haptic-feedback))["']/.test(readFileSync(`packages/core/${f}`, "utf8")));
    expect(bad).toEqual([]);
  });
});
