// @vitest-environment jsdom
// ADR 0132: a home widget's icon and title open its app; its buttons keep their own tap.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("expo-router", () => ({ router: { push } }));
const { WidgetView } = await import("@utopia/core/embed");
const { CATALOG_ID } = await import("@utopia/runtime/package");
const { library } = await import("@utopia/device/device");
const { baseCatalog } = await import("@utopia/core/baseCatalog");
const { parseV1 } = await import("./support/v1");

const water = parseV1({ name: "Water", description: "water", utopia: { v: 1, id: "water", widgets: [{ id: "w", title: "Glasses", sizes: ["m"], components: [{ id: "root", component: "Text", text: "five" }] }] }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, components: [{ id: "root", component: "Column", children: [] }] } }] });

describe("a widget's header", () => {
  it("is a named button that opens the app", async () => {
    library.install(water);
    render(<WidgetView app="water" widget="w" host="sys-home" catalogs={[baseCatalog()]} />);
    const open = screen.getByRole("button", { name: "Open Water" });
    expect(open.textContent).toContain("Water");
    await act(async () => void fireEvent.click(open));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/app/water"));
  });
});
