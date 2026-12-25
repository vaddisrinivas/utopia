// @vitest-environment jsdom
// ADR 0130: a screen the router keeps but does not show (display: none on web) gets no shortcut keys.
import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { CATALOG_ID } = await import("@utopia/runtime/package");
const { parseV1 } = await import("./support/v1");

// jsdom has no checkVisibility: the part of it that matters here
Object.assign(HTMLElement.prototype, { checkVisibility(this: HTMLElement) { for (let e: HTMLElement | null = this; e; e = e.parentElement) if (e.style.display === "none") return false; return true; } });
const app = (id: string) => new AppRuntime(parseV1({ name: id, description: id, utopia: { v: 1, id, keys: { "ctrl+e": { action: "add", label: "Add" } }, actions: { add: [{ set: "/ui/ran", to: "yes" }] } }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { ran: "" } }, components: [{ id: "root", component: "Column", children: [] }] } }] }), undefined, { save: () => undefined, native: async () => undefined });
const ran = (r: ReturnType<typeof app>) => (r.data as { ui: { ran: string } }).ui.ran;

describe("shortcut keys", () => {
  it("run in the app on screen and not in a hidden one", async () => {
    const under = app("under"), top = app("top");
    render(<div style={{ display: "none" }}><AppView runtime={under} /></div>);
    render(<AppView runtime={top} />);
    await act(async () => void fireEvent.keyDown(window, { key: "e", ctrlKey: true }));
    expect([ran(under), ran(top)]).toEqual(["", "yes"]);
  });
});
