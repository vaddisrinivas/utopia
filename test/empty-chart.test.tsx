// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

afterEach(cleanup);

const show = (block: object) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", permissions: [], hosts: [], actions: {} },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows: [] }, components: [{ id: "root", component: "Column", children: ["b"] }, { id: "b", data: { "@path": "/rows" }, ...block }] } }],
  });
  expect(check(pkg)).toEqual([]);
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};

describe("an empty list is a sentence, not a bare axis", () => {
  it("a chart with no rows says there is nothing to chart", () => {
    show({ component: "Plot", variant: "line" });
    expect(screen.getByText("Nothing to chart yet")).toBeTruthy();
  });
  it("a timeline with no dated rows says nothing is scheduled", () => {
    show({ component: "TimeGrid", layout: "timeline" });
    expect(screen.getByText("Nothing scheduled in these days")).toBeTruthy();
  });
});
