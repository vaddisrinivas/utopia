// @vitest-environment jsdom
// TextField `quickAdd`: Enter writes the typed line as fields to a path, then runs `onSubmit`. QR `kind` draws a barcode.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { CATALOG_ID } from "../packages/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

afterEach(cleanup);
const show = (components: Record<string, unknown>[], data: Record<string, unknown> = {}) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions: { added: [{ set: "/ui/ran", to: "yes" }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { q: "", ran: "", draft: {} }, ...data }, components: [{ id: "root", component: "Column", children: components.map((c) => String(c.id)) }, ...components] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return rt;
};

describe("TextField quickAdd", () => {
  it("Enter writes the line as the fields asked for, then runs onSubmit", () => {
    const rt = show([{ id: "f", component: "TextField", label: "Add", value: { "@path": "/ui/q" }, quickAdd: { "@path": "/ui/draft" }, quickFields: ["title", "tags", "priority"], onSubmit: { event: { name: "added" } } }]);
    const box = screen.getByLabelText("Add");
    fireEvent.change(box, { target: { value: "milk #shop !high" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(rt.read("/ui/draft")).toEqual({ title: "milk", tags: ["shop"], priority: 1 });
    expect(rt.read("/ui/ran")).toBe("yes");
  });
  it("without quickAdd Enter writes nothing", () => {
    const rt = show([{ id: "f", component: "TextField", label: "Add", value: { "@path": "/ui/q" } }]);
    fireEvent.change(screen.getByLabelText("Add"), { target: { value: "milk" } });
    fireEvent.keyDown(screen.getByLabelText("Add"), { key: "Enter" });
    expect(rt.read("/ui/draft")).toEqual({});
  });
});

describe("QR kind", () => {
  it("draws a code128 as SVG instead of a QR code", () => {
    show([{ id: "q", component: "QR", value: "ABC-123", kind: "code128" }]);
    expect(screen.getByTestId("svg").textContent).toMatch(/^<svg viewBox="0 0 \d+ \d+"/); // the stub shows the markup as text
  });
});
