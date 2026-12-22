// @vitest-environment jsdom
// ADR 0106: Disclosure (B5).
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
const body = { id: "body", component: "Text", text: "Hidden words" };

describe("Disclosure", () => {
  const root = { id: "root", component: "Disclosure", title: "More", child: "body" };
  it("starts closed, opens on press, reports aria-expanded, closes again", async () => {
    await mount([root, body]);
    const head = screen.getByRole("button", { name: /More/ });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Hidden words")).toBeNull();
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Hidden words")).toBeTruthy();
    fireEvent.click(head);
    expect(screen.queryByText("Hidden words")).toBeNull();
  });
  it("with a bound open it writes the app's data", async () => {
    await mount([{ ...root, open: { "@path": "/open" } }, body], { open: false });
    fireEvent.click(screen.getByRole("button", { name: /More/ }));
    expect(await screen.findByText("Hidden words")).toBeTruthy();
  });
});
