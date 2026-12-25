// @vitest-environment jsdom
// A countdown nobody started (`to` still empty) shows only its label; a text that is no date still says so.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

const show = (to: string) => render(<AppView runtime={new AppRuntime(parseV1({ name: "T", description: "d", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { to }, components: [{ id: "root", component: "Column", children: ["cd"] }, { id: "cd", component: "Countdown", label: "Rest", to: { "@path": "/to" } }] } }] }), undefined, {})} />);

describe("Countdown without a time", () => {
  it("says nothing about a date", async () => {
    show("");
    await screen.findByText("Rest");
    expect(screen.queryByText("No date")).toBeNull();
  });
  it("still says so for a text that is no date", async () => {
    show("soonish");
    await screen.findByText("No date");
  });
});
