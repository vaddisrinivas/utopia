// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: 400, height: 800, scale: 1, fontScale: 1 }) }));
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "@utopia/a2ui/index";
import { A2uiSurface } from "@utopia/core/Surface";


// ADR 0106 A2: a heading's line height follows its font size, so a two-line heading in a tall script doesn't overlap.
async function px(variant: string) {
  const { basicRendererCatalog } = await import("@utopia/kit/catalog/basicCatalog");
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Text", text: "Heading", variant }], dataModel: {} } }]);
  const r = render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog] }));
  const el = [...r.container.querySelectorAll("div")].filter((d) => d.textContent === "Heading").pop() as HTMLElement;
  const out = { size: parseFloat(getComputedStyle(el).fontSize), line: parseFloat(getComputedStyle(el).lineHeight) };
  r.unmount();
  return out;
}

describe("heading line height", () => {
  it("h1 to h3 leave room for their own font size", async () => {
    for (const v of ["h1", "h2", "h3"]) {
      const { size, line } = await px(v);
      expect(line, v).toBeGreaterThanOrEqual(size * 1.3);
    }
  });
  it("a TV's and a larger text size's lines grow with the letters: nothing of g, p or y is cut off", async () => {
    const { setTextScale } = await import("@utopia/theme/theme"), usual = await px("body");
    try {
      setTextScale("largest");
      for (const v of ["body", "h1", "h2", "h3"]) { const { size, line } = await px(v); expect(line, v).toBeGreaterThanOrEqual(size * 1.3); }
      expect((await px("body")).size).toBeGreaterThan(usual.size);
    } finally { setTextScale(null); }
  });
  it("body text keeps its own line height", async () => {
    const { size, line } = await px("body");
    expect(line).toBeGreaterThanOrEqual(size);
  });
});
