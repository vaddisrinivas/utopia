// @vitest-environment jsdom
// FAM3 (ADR 0083): a watch-width window gets the 48dp chip target; a car reads rows like a watch (one line, no sub text); the TV header sits on the content column.
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "../src/a2ui";

const car = vi.hoisted(() => ({ on: false, width: 390 }));
vi.mock("../src/shell/car", () => ({ readCar: () => ({ car: car.on, restricted: false, passenger: false }) }));
vi.mock("react-native", async (orig) => { const o = await orig<typeof import("react-native")>(); const at = () => ({ width: car.width, height: 720, scale: 1, fontScale: 1 }); return { ...o, useWindowDimensions: at, Dimensions: { ...o.Dimensions, get: at } }; });
afterEach(() => { vi.unstubAllGlobals(); cleanup(); vi.resetModules(); car.on = false; car.width = 390; });

const rows = [{ id: "a", name: "Alpha", note: "SUBTEXT" }];
async function mount() {
  const { A2uiSurface } = await import("../src/renderer/Surface");
  const { utopiaRendererCatalog } = await import("../src/renderer/utopiaCatalog");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("../packages/runtime/package");
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components: [{ id: "root", component: "List", children: { path: "/rows" }, item: { title: "name", meta: [{ field: "note", label: "Note" }] } }], dataModel: { rows } } }]);
  render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction: vi.fn() }));
}

describe("FAM3 shell", () => {
  it("minTarget is 48 in a watch-width window and smaller on a desktop", async () => {
    for (const [width, want] of [[360, 48], [1280, 44]] as const) {
      vi.resetModules();
      vi.stubGlobal("innerWidth", width);
      expect((await import("../src/renderer/theme")).theme.minTarget).toBe(want);
    }
  });
  it("a car shows the sub text no more than a watch does; a desktop shows it", async () => {
    await mount(); expect(await screen.findByText("Alpha")).toBeTruthy(); expect(screen.queryByText("SUBTEXT")).not.toBeNull(); cleanup(); vi.resetModules();
    car.on = true; await mount(); expect(await screen.findByText("Alpha")).toBeTruthy(); expect(screen.queryByText("SUBTEXT")).toBeNull();
  });
  it("the app frame's \"...\" glyph is sized for a TV remote's eye, not a pointer's", () => {
    const g = JSON.parse(readFileSync("apps/system/appframe.utopia.json", "utf8")).messages[0].createSurface.components.find((c: { id: string }) => c.id === "moreG");
    expect(g.size).toBeGreaterThanOrEqual(28);
  });
});
