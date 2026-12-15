// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { CATALOG_ID, KIT_COMPONENTS } from "../packages/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

const xmls = () => screen.queryAllByTestId("svg").map((e) => e.textContent ?? "");
vi.mock("moti", () => ({ AnimatePresence: ({ children }: { children: unknown }) => children, MotiView: ({ children, animate }: { children: unknown; animate: unknown }) => createElement("div", { "data-testid": "moti", "data-animate": JSON.stringify(animate) }, children as never) }));

afterEach(cleanup);

const show = (components: object[], hosts: string[] = [], data: object = {}) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", permissions: ["web"], hosts },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: data, components: [{ id: "root", component: "Column", children: components.map((_, i) => `c${i}`) }, ...components.map((c, i) => ({ id: `c${i}`, ...c }))] } }],
  });
  return render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};

describe("drawing components", () => {
  it("are in the catalog", () => expect(["Svg", "Skia", "Rive", "VegaChart"].every((n) => (KIT_COMPONENTS as readonly string[]).includes(n))).toBe(true));
  it("Svg binds values and cleans the markup", () => {
    show([{ component: "Svg", svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>x</script><text onclick="y()">{{n}}</text></svg>', values: { n: { "@path": "/n" } } }], [], { n: 42 });
    expect(xmls()[0]).toContain(">42<");
    expect(xmls()[0]).not.toMatch(/script|onclick/);
  });
  it("Svg says so when the text isn't SVG", () => {
    show([{ component: "Svg", svg: "hello" }]);
    expect(screen.getByText("Not SVG markup")).toBeTruthy();
  });
  it("VegaChart draws a bound spec to SVG, and says why when it can't", async () => {
    show([{ component: "VegaChart", spec: { mark: "bar", encoding: { x: { field: "a", type: "nominal" }, y: { field: "b", type: "quantitative" } } }, data: { "@path": "/rows" } }, { component: "VegaChart", spec: { data: { url: "https://x.test/a.json" } } }], [], { rows: [{ a: "A", b: 2 }] });
    await waitFor(() => expect(xmls().some((x) => x.startsWith("<svg"))).toBe(true));
    expect(screen.getByText(/Chart: data from https:\/\/x.test\/a.json isn't in this app's hosts/)).toBeTruthy();
  });
  it("Rive only loads from the app's hosts", () => {
    show([{ component: "Rive", url: "https://evil.test/a.riv" }]);
    expect(screen.getByText(/Animation blocked: evil.test/)).toBeTruthy();
  });
});

describe("animation props", () => {
  const text = { component: "Text", text: "Hi" };
  it("a component with none renders as before", () => {
    show([text]);
    expect(screen.queryByTestId("moti")).toBeNull();
    expect(screen.getByText("Hi")).toBeTruthy();
  });
  it("any component can take animate, with bound values", async () => {
    show([{ ...text, from: { opacity: 0 }, animate: { opacity: { "@path": "/o" } } }], [], { o: 1 });
    const box = await screen.findByTestId("moti");
    expect(box.getAttribute("data-animate")).toBe('{"opacity":1}');
    expect(screen.getByText("Hi")).toBeTruthy();
  });
  it("visible false removes it (after exit)", async () => {
    show([{ ...text, animate: { opacity: 1 }, visible: false }]);
    await waitFor(() => expect(screen.queryByText("Hi")).toBeNull());
  });
});
