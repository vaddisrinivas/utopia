// @vitest-environment jsdom
// A long legend name takes a second line instead of being cut.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parseV1 } from "./support/v1";


describe("Plot legend", () => {
  it("gives a long name two lines", () => {
    const name = "Household supplies and cleaning things";
    const pkg = parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows: [{ label: name, value: 3 }, { label: "Food", value: 5 }] },
      components: [{ id: "root", component: "Column", children: ["p"] }, { id: "p", component: "Plot", variant: "donut", data: { "@path": "/rows" } }] } }] });
    render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
    expect(screen.getByText(name).getAttribute("style")).toContain("line-clamp: 2");
  });
});
