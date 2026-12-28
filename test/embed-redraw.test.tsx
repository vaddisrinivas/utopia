// @vitest-environment jsdom
// ADR 0131: an embedded app keeps its runtime over a redraw, so what is typed in it stays. ADR 0129: a preview never borrows an installed app's permission.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { CATALOG_ID } = await import("@utopia/runtime/package");
const { library } = await import("@utopia/device/device");
const { parseV1 } = await import("./support/v1");

const make = (id: string, more: object, components: unknown[], dataModel: object = {}) => parseV1({ name: id, description: id, utopia: { v: 1, id, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] });
const run = (pkg: ReturnType<typeof make>) => new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
const form = make("form", { shares: ["note"] }, [{ id: "root", component: "Column", children: ["f"] }, { id: "f", component: "TextField", label: "Draft", value: { "@path": "/typed" } }], { typed: "", note: "" });
const board = make("board", { uses: ["form/note"] }, [{ id: "root", component: "Column", children: ["t", "e"] }, { id: "t", component: "Text", text: { "@path": "/n" } }, { id: "e", component: "Embed", app: "form", view: "f" }], { n: "one" });
const install = () => { localStorage.clear(); library.install(form); library.install(board); library.grant("board"); };

describe("an embedded view", () => {
  it("keeps what is typed in it when the screen around it redraws", () => {
    install();
    const view = render(<AppView runtime={run(board)} />);
    act(() => void fireEvent.change(screen.getByRole("textbox"), { target: { value: "half a line" } }));
    view.rerender(<AppView runtime={run(board)} />);
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("half a line");
  });
  it("is covered once the app it shows locks again, with nothing saved", async () => {
    install(); const { setOwnOpen } = await import("@utopia/runtime/shut");
    library.install({ ...form, utopia: { ...form.utopia, computed: { "/view/locked": { "@path": "/settings/lock" } } } } as never); library.save("form", { typed: "", note: "", settings: { lock: true } } as never);
    setOwnOpen("form", true); render(<AppView runtime={run(board)} />); expect(screen.queryByRole("textbox")).not.toBeNull();
    act(() => setOwnOpen("form", false)); expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("in a preview gets no permission of the installed app whose id the draft claims", () => {
    install();
    const host = make("sys-create", {}, [{ id: "root", component: "AppPreview", app: { "@path": "/draft" } }], { draft: JSON.stringify(board) });
    render(<AppView runtime={run(host)} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("board isn't allowed to show form")).toBeTruthy();
  });
});
