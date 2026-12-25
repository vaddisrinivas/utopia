// @vitest-environment jsdom
// A heatmap is one picture with a summary, not an image for every day.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parseV1 } from "./support/v1";


describe("Heatmap for a screen reader", () => {
  it("is one image saying range, total and best day", () => {
    const rows = [{ id: "a", date: "2026-03-02" }, { id: "b", date: "2026-03-02" }, { id: "c", date: "2026-03-05" }];
    const pkg = parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows },
      components: [{ id: "root", component: "Column", children: ["h"] }, { id: "h", component: "Heatmap", data: { "@path": "/rows" }, weeks: 4, end: "2026-03-07" }] } }] });
    render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
    const images = screen.queryAllByRole("img");
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute("aria-label")).toMatch(/: 3 entries, most on 2026-03-02 \(2\)$/);
  });
});
