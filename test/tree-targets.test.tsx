// @vitest-environment jsdom
// The page tree: its buttons are finger-sized, a page without sub-pages has no toggle button, and each toggle says which page it opens.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "@utopia/blocks/notionCatalog";
import "./stubs/layout";
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 }); // in-memory, but slow on a busy Mac: every restart loads the app again
// loaded while the file is collected: under load the first case spent its whole limit on these
const [{ A2uiSurface }, { utopiaRendererCatalog }, { utopiaCatalogSpec }] = await Promise.all([import("@utopia/core/Surface"), import("@utopia/kit/catalog/utopiaCatalog"), import("@utopia/runtime/package")]);
const mount = async (components: unknown[], dataModel: unknown) => {
  const spec = { ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) };
  const processor = new MessageProcessor({ catalogs: [spec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components, dataModel } }] as never);
  expect(errors ?? []).toEqual([]);
  await act(async () => { render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }] })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  return { write: (pages: unknown) => void processor.process([{ version: "1.0", updateDataModel: { surfaceId: "s", path: "/pages", value: pages } }] as never), data: () => processor.getSurface("s")!.data as Record<string, any> };
};

const pages = [{ id: "a", title: "Trip" }, { id: "b", title: "Packing", parent: "a" }, { id: "c", title: "Ideas" }];
const show = () => mount([{ id: "root", component: "Tree", list: "/pages" }], { pages });

describe("page tree", () => {
  it("has one toggle, named for its page, and no button for a page without sub-pages", async () => {
    await show();
    await screen.findByRole("button", { name: "Close toggle Trip" });
    expect(screen.queryByRole("button", { name: /No sub-pages/ })).toBeNull();
  });
  it("a tag filter ends when no page has the tag any more", async () => {
    const tagged = [{ id: "a", title: "Trip", tags: ["x"] }, { id: "c", title: "Ideas" }], v = await mount([{ id: "root", component: "Tree", list: "/pages" }], { pages: tagged });
    await act(async () => void fireEvent.click(await screen.findByRole("button", { name: "Tag: x" })));
    expect(screen.queryByRole("button", { name: "Ideas" })).toBeNull();
    await act(async () => v.write([{ id: "a", title: "Trip" }, { id: "c", title: "Ideas" }]));
    expect(screen.queryByRole("button", { name: "Ideas" })).not.toBeNull();
  });
  it("its buttons are at least 44 high", async () => {
    await show();
    for (const name of ["Trip", "Close toggle Trip"]) expect(parseInt((await screen.findByRole("button", { name })).style.minHeight)).toBeGreaterThanOrEqual(44);
  });
});
