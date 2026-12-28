// @vitest-environment jsdom
// @no-shell
// A list drawn row by row stops at 500 rows; it says how many there are (ADR 0201).
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { A2uiSurface, type RendererCatalog } from "@utopia/core/Surface";

const catalog: RendererCatalog = { id: BASIC_CATALOG_ID, components: { Column: ({ def, node }) => <>{node.children(def.children)}</>, Text: ({ def, node }) => <i>{node.string(def.text)}</i> } };
const drawn = (n: number) => {
  const p = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  p.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, dataModel: { rows: Array.from({ length: n }, (_, i) => ({ t: `row${i};` })) }, components: [{ id: "root", component: "Column", children: { componentId: "r", path: "/rows" } }, { id: "r", component: "Text", text: { "@path": "t" } }] } }] as never);
  return render(<A2uiSurface processor={p} surfaceId="s" locale="en" catalogs={[catalog]} />).container.textContent ?? "";
};
it("500 rows are all there, with nothing added", () => expect(drawn(500).endsWith("row499;")).toBe(true));
it("of 1,234 the last line says that 500 are shown", () => { const t = drawn(1234); expect(t).not.toContain("row500;"); expect(t.endsWith("row499;500 / 1,234")).toBe(true); });
