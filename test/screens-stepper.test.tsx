// @vitest-environment jsdom
// A number field's + and - do what typing the number does: they run the field's action.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";

const { A2uiSurface } = await import("@utopia/core/Surface");
const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");

it("+ runs the field's action with the new number", async () => {
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] }), onAction = vi.fn();
  expect(processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, dataModel: { n: "2" }, components: [{ id: "root", component: "TextField", label: "Rate", variant: "number", value: { "@path": "/n" }, action: { event: { name: "convert" } } }] } }])).toEqual([]);
  render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction }));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Increase Rate" })));
  expect(onAction.mock.calls.map((c) => c[0].action)).toMatchObject([{ name: "convert", context: { value: "3" } }]);
});
