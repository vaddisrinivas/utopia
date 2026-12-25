// One surface on the screen from a component list, for the kit's branch tests. KITDUMP=<file> also writes the drawn HTML, to compare a change.
import { act, cleanup, render } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { appendFileSync } from "node:fs";
import { vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";

const win = vi.hoisted(() => ({ width: 1200 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: win.width, height: 800, scale: 1, fontScale: 1 }) }));

export type Part = Record<string, unknown>;
export async function mount(components: Part[], data: unknown = {}, o: { width?: number; wrap?: (el: ReactNode) => ReactNode; name?: string } = {}) {
  cleanup();
  win.width = o.width ?? 1200;
  const { A2uiSurface } = await import("@utopia/core/Surface");
  const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  const errors = processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components, dataModel: data as Part } }]);
  const onAction = vi.fn();
  const el = createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction });
  const view = render(o.wrap ? o.wrap(el) : el);
  await act(async () => {});
  if (process.env.KITDUMP) appendFileSync(process.env.KITDUMP, `## ${o.name}\n${view.container.innerHTML.replace(/></g, ">\n<")}\n`);
  return { view, errors, onAction, html: () => view.container.innerHTML, model: () => processor };
}
export const txt = (id: string, text: unknown, more: Part = {}): Part => ({ id, component: "Text", text, ...more });
export const btn = (id: string, label: string, more: Part = {}): Part[] => [{ id, component: "Button", child: `${id}t`, action: { event: { name: id } }, ...more }, txt(`${id}t`, label)];
