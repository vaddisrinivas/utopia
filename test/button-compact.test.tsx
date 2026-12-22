// @vitest-environment jsdom
// ADR 0106: compact, pill and outlined Button (B6).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui/index";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: 400, height: 800, scale: 1, fontScale: 1 }) }));
afterEach(cleanup);

const mount = async (components: Record<string, unknown>[], dataModel: Record<string, unknown> = {}) => {
  const { A2uiSurface } = await import("@utopia/core/Surface");
  const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel } }]);
  return { errors, processor, view: render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog] })) };
};

describe("Button size, shape and variant", () => {
  const btn = (extra: Record<string, unknown>) => [{ id: "root", component: "Button", child: "t", action: { event: { name: "go" } }, ...extra }, { id: "t", component: "Text", text: "Go" }];
  const style = () => getComputedStyle(screen.getByRole("button", { name: /Go/ }));
  it("a normal Button keeps the 44 point minimum", async () => {
    await mount(btn({}));
    expect(style().minHeight).toBe("44px");
  });
  it("compact drops the minimum to 24, never lower", async () => {
    await mount(btn({ size: "compact" }));
    expect([style().minHeight, style().minWidth]).toEqual(["24px", "24px"]);
  });
  it("pill rounds the ends, outlined draws a line with no fill", async () => {
    await mount(btn({ shape: "pill", variant: "outlined" }));
    expect(parseInt(style().borderTopLeftRadius)).toBeGreaterThanOrEqual(100);
    expect(style().borderTopWidth).toBe("1px");
    expect(["transparent", "rgba(0, 0, 0, 0)"]).toContain(style().backgroundColor);
  });
});
