// @vitest-environment jsdom
// Three count tiles on a phone stand side by side; when a label holds a word too long for a third of the screen they go two to a line, so no word breaks in the middle.
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
import { utopiaRendererCatalog } from "@utopia/kit/catalog/utopiaCatalog";
import { utopiaCatalogSpec } from "@utopia/runtime/package";

const env = vi.hoisted(() => ({ cls: "compact" }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("@utopia/core/layout", async (o) => ({ ...(await o<object>()), useWindowClass: () => env.cls }));
afterEach(() => { cleanup(); env.cls = "compact"; });

/** How many tiles stand on a line, for these labels and figures. */
function perLine(labels: string[], value = "3"): number {
  const p = new MessageProcessor({ catalogs: [basicCatalogSpec, utopiaCatalogSpec] });
  expect(p.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: utopiaCatalogSpec.id, dataModel: {}, components: [
    { id: "root", component: "Row", children: labels.map((_, i) => `t${i}`) }, ...labels.map((label, i) => ({ id: `t${i}`, component: "Stat", label, value })),
  ] } }])).toEqual([]);
  const { getByText } = render(<A2uiSurface processor={p} surfaceId="s" catalogs={[utopiaRendererCatalog]} onAction={() => undefined} />);
  let el: HTMLElement | null = getByText(labels[0]); while (el && !/%$/.test(getComputedStyle(el).flexBasis)) el = el.parentElement;
  const n = Math.round(100 / (parseFloat(getComputedStyle(el!).flexBasis) + 2)); cleanup(); return n;
}

it("on a phone a long word in a label takes two to a line, short ones three", () => {
  expect(perLine(["Readings", "This week", "Avg Systolic"])).toBe(3);
  expect(perLine(["Prescriptions", "Ordered", "Next 7 days"])).toBe(2);
  expect(perLine(["Shared", "This week", "Achievements"])).toBe(2);
  expect(perLine(["Readings", "This week", "Average"], "1,234,567")).toBe(2); // a long figure, as before
});
it("on a wide screen three stay side by side", () => { env.cls = "expanded"; expect(perLine(["Prescriptions", "Ordered", "Next 7 days"])).toBe(3); });
