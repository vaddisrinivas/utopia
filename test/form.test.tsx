// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, requireNativeView: () => () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false })); // the iOS renderer path reaches expo-clipboard, which asks expo for a native view

const btn = (id: string, text: string, name: string, variant?: string) => [{ id, component: "Button", child: `${id}_t`, action: { event: { name } }, ...(variant && { variant }) }, { id: `${id}_t`, component: "Text", text }];
const form = (photo: string) => [
  { id: "root", component: "Column", children: ["h", "name", "body", "dict", "preview", "img", "prow", "save", "cancel"] },
  { id: "h", component: "Text", text: "## New entry" },
  { id: "name", component: "TextField", label: "Headline", value: { "@path": "/draft/name" } },
  { id: "body", component: "TextField", variant: "longText", label: "Entry (markdown)", placeholder: "**bold**, _italic_", value: { "@path": "/draft/body" } },
  ...btn("dict", "Dictate", "dictate"),
  { id: "preview", component: "Card", child: "pcol" }, { id: "pcol", component: "Column", children: ["pv"] }, { id: "pv", component: "Markdown", text: { "@path": "/draft/body" } },
  { id: "img", component: "Image", url: { "@path": "/draft/photo" } },
  { id: "prow", component: "Row", children: ["shot", "unshot"] },
  ...btn("shot", "Photo", "photo"), ...btn("unshot", "Remove photo", "unphoto", "borderless"),
  ...btn("save", "Save", "save", "primary"), ...btn("cancel", "Cancel", "cancel", "borderless"),
];
async function mount(photo: string, surfaceId = "add", components: object[] = form(photo)) {
  const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
  const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId, catalogId: CATALOG_ID, components, dataModel: { draft: { name: "", body: "", photo } } } }]);
  return render(createElement(A2uiSurface, { processor, surfaceId, catalogs: [utopiaRendererCatalog] }));
}

describe("shared add/edit form", () => {
  it("hides Remove photo and the empty preview, drops the markdown wording, keeps Save and Cancel", async () => {
    await mount("");
    expect(screen.queryByText("Remove photo")).toBeNull();
    expect(screen.getAllByText("Preview").length).toBe(1); // the editor's own toggle; the separate preview card is gone
    expect(screen.queryByText(/markdown/i)).toBeNull();
    expect(screen.queryByPlaceholderText(/bold/)).toBeNull();
    expect(screen.getByText("Entry")).not.toBeNull();
    expect(screen.getByLabelText("Dictate")).not.toBeNull(); // the mic sits on the field
    expect(screen.queryByText("Dictate")).toBeNull();
    expect(screen.queryByText("[[ ]]")).toBeNull(); // compact toolbar
    expect(screen.getByText("Save")).not.toBeNull();
    expect(screen.getByText("Cancel")).not.toBeNull();
  });
  it("shows Remove photo once there is a photo", async () => {
    await mount("data:image/png;base64,AA==");
    expect(screen.queryByText("Remove photo")).not.toBeNull();
  });
  it("Dictate stays when no field can carry the mic, and Unlock stays without a photo", async () => {
    const cs = form("").filter((x) => x.id !== "body").map((x) => (x.id === "root" ? { ...x, children: ["h", "name", "dict", "img", "open", "save"] } : x)) as object[];
    await mount("", "add", [...cs, ...btn("open", "Unlock", "unlock")]);
    expect([screen.queryByText("Dictate"), screen.queryByText("Unlock")]).not.toContain(null);
  });
  it("leaves other surfaces alone", async () => {
    await mount("", "home");
    expect(screen.queryByText("Remove photo")).not.toBeNull();
  });
  it("a picker with no options still shows, and a stored 0 reads as the placeholder", async () => {
    const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
    const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");
    const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, dataModel: { d: { n: 0, c: [] } }, components: [
      { id: "root", component: "Column", children: ["pick", "amt"] },
      { id: "pick", component: "ChoicePicker", label: "Category", displayStyle: "chips", options: [], value: { "@path": "/d/c" } },
      { id: "amt", component: "TextField", label: "Amount", variant: "number", placeholder: "0.00", value: { "@path": "/d/n" } }] } }]);
    render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog] }));
    expect(screen.getByText("None")).not.toBeNull();
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("");
  });
});
